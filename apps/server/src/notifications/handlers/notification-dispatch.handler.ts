import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Model, Types } from 'mongoose';

import { NotificationDispatchStateService } from '../notification-dispatch-state.service';
import type { EventHandler } from '../../scheduler/event-handler.interface';
import type { GameEventDocument } from '../../schemas/event.schema';
import type { NotificationDocument } from '../../schemas/notification.schema';
import { Notification } from '../../schemas/notification.schema';
import { EventSchedulerService } from '../../scheduler/event-scheduler.service';
import {
  NOTIFICATION_DISPATCH_BATCH_SIZE,
  NOTIFICATION_DISPATCH_EVENT_TYPE,
  NOTIFICATION_DISPATCH_INTERVAL_MS,
} from '../notifications.constants';
import { InAppNotificationProvider } from '../providers/in-app-notification.provider';
import { TelegramNotificationProvider } from '../providers/telegram-notification.provider';
import type { NotificationProvider } from '../providers/notification-provider.interface';

// The dispatcher (§16, Deliverable 3): drains undelivered outbox rows through every
// registered `NotificationProvider`, oldest first, and stamps `deliveredAt`/`provider` once a
// row has been handed to all of them.
//
// **How this is driven — the choice the brief asks to justify against the alternatives.**
// Three shapes were on the table:
//   1. A `GameEvent`, exactly like `StarvationTickHandler`'s hourly tick or
//      `TrainingCompleteHandler`'s chained per-unit event — the shape this class uses.
//   2. A hook appended directly to `SchedulerService.runOnce()`'s own tick, bypassing the
//      `EventHandler`/`GameEvent` machinery entirely.
//   3. A MongoDB change stream on `notifications`, mirroring `ReportsRealtimePublisher`.
// (2) is rejected because it would make `scheduler/` — a module with zero knowledge of any
// specific feature today — directly aware of `notifications/`, the same layering `EventHandler`
// exists to avoid for every other feature; it also buys nothing (1) doesn't already give for
// free, since both ultimately ride the same 1s poll loop. (3) is rejected because a change
// stream only ever fires once per underlying insert — it has no notion of "retry this row
// later", so it cannot satisfy the brief's own row-level requirement ("a provider throwing
// must not strand the whole drain — isolate per row, log, leave the row undelivered for the
// next pass"): once a row's insert event has been delivered to the stream listener, a
// provider failure on it has no "next pass" to be picked up on again, short of bolting a
// second, poll-based retry sweep on top anyway — at which point the change stream is no
// longer the actual correctness mechanism, just an unnecessary low-latency nudge on top of
// one. (1) needs no new infrastructure (the plan's own constraint) — `GameEvent`/
// `EventHandlerRegistry`/`SchedulerService` already exist and already claim events strictly
// one at a time on a single process — so this handler gets "at most one drain in flight" for
// free, the same guarantee every other handler in this codebase already relies on, with zero
// new moving parts.
//
// **Lazily armed, not a heartbeat — the M3 acceptance-run fix.** This event used to
// reschedule itself unconditionally, forever, regardless of whether there was ever anything
// to deliver — measured on a real instance at ~30/minute, ~43,000/day, ~900,000 over one
// 3-week round (`docs/M3_DESIGN_DECISIONS.md` §7's round length; `docs/PROGRESS.md`'s M3
// acceptance-run entry has the exact figures), on the plan's 1-core/2GB VPS target, and it
// contradicted this project's own "nothing ticks in the background outside the scheduler's
// single poll loop" rule (§4/`docs/CONCURRENCY_PLAYBOOK.md`) for the exact reason §4 invokes
// it: real notification volume is a handful per player per hour, nothing like a per-2-second
// cadence. `NotificationDispatchStateService` is the fix — the same lazy-scheduling shape §4
// already established for `starvationTick`: `NotificationsService.enqueue` arms exactly one
// pending dispatch event per "was idle, now isn't" transition, and `handle` below only
// reschedules a follow-up when it actually leaves work behind, releasing the claim otherwise
// so an idle world costs nothing at all until the next enqueue re-arms it. See that class's
// own header comment for the full concurrency analysis (the tracking-state choice, what
// happens when two enqueues race, and the one narrow failure mode this design accepts by
// choice — an occasional redundant dispatch event, never a permanently stranded row).
// Interval: `NOTIFICATION_DISPATCH_INTERVAL_MS` (2s) — now only ever relevant WHILE actively
// draining a backlog; see that constant's own comment.
//
// **This means §16's own justification for the `ReportsRealtimePublisher` resume fix — "the
// notification dispatcher makes push delivery load-bearing" — does not describe THIS
// dispatcher.** Delivery here never depends on any change stream staying alive; it depends
// only on the scheduler's poll loop, which this file already argued (above) is the more
// robust choice specifically because a change stream can't satisfy the row-level retry
// requirement. The resume fix still stands on its own merits (it closes a real, independent
// gap for `reportArrived`) — see that class's own comment for the corrected framing.
//
// **A player who is offline.** §16 does not ask for store-and-forward beyond the outbox row
// itself existing, and this handler doesn't attempt any — `InAppNotificationProvider.deliver`
// is fire-and-forget (see that class's own comment): a WS push to a disconnected account's
// empty room is not an error, just wasted (but cheap) work, and the row is still marked
// delivered. The durable outbox row is what makes that acceptable: the notification's
// *existence* is never lost, only this one delivery attempt's liveness — no different from
// `ReportsRealtimePublisher`'s own accepted gap for `reportArrived`.
//
// **At-least-once, idempotent at the row level, crash-safe.** `handle` runs inside the same
// transaction as its own `done` mark (`SchedulerService.dispatch`) — a crash before commit
// rolls both back, so a row this tick marked `deliveredAt` either lands durably marked or not
// at all; there is no partially-committed state to recover from. What is NOT
// transactional is the provider calls themselves: if the transaction's underlying commit
// retries internally (a `TransientTransactionError`, which `session.withTransaction` retries
// by re-running this whole callback), or if the process crashes between a provider call
// succeeding and this transaction committing, a provider can be invoked again for the same
// row on the next attempt. This is the accepted, explicitly-scoped cost of "at-least-once,
// idempotent at the row level" (the brief's own words): the ROW is never double-marked or
// lost, but an individual provider call (an extra WS emit, an extra stub log line) can
// duplicate — harmless for both of M3's providers, and exactly the same class of cost this
// codebase already accepts elsewhere (`ReportsRealtimePublisher`'s reconnect can re-deliver a
// change event it already pushed once).
@Injectable()
export class NotificationDispatchHandler implements EventHandler {
  readonly type = NOTIFICATION_DISPATCH_EVENT_TYPE;
  readonly supportedPayloadVersions = [1];

  private readonly logger = new Logger(NotificationDispatchHandler.name);

  // Fixed, constructor-injected list — mirrors `MovementArriveHandler`'s own "concrete
  // classes injected directly, collected into a plain array/map at construction" convention
  // (see that class's own comment) rather than a generic multi-provider DI token: M3 ships
  // exactly two providers and both always run for every row (§16 names no per-provider
  // toggle, only per-kind ones), so there is nothing a more general registration mechanism
  // would buy here.
  private readonly providers: readonly NotificationProvider[];

  constructor(
    @InjectModel(Notification.name) private readonly notificationModel: Model<NotificationDocument>,
    @Inject(EventSchedulerService) private readonly eventScheduler: EventSchedulerService,
    @Inject(NotificationDispatchStateService)
    private readonly dispatchState: NotificationDispatchStateService,
    @Inject(InAppNotificationProvider) inAppProvider: InAppNotificationProvider,
    @Inject(TelegramNotificationProvider) telegramProvider: TelegramNotificationProvider,
  ) {
    this.providers = [inAppProvider, telegramProvider];
  }

  async handle(event: GameEventDocument, session: ClientSession): Promise<void> {
    // `deliveredAt: null` (not `{ $exists: false }`) matches every undelivered row regardless
    // of when it was written — `null` on an always-present field once this schema changed,
    // and MongoDB's equality-to-null semantics also match the "field absent entirely" shape
    // any row written before that change still has — while ALSO being the exact predicate
    // `NotificationSchema`'s partial index is built on (see that index's own comment for why
    // the previous `$exists: false` form could never build an index at all). Query and index
    // must stay textually identical or this scan silently stops being covered.
    const rows = await this.notificationModel
      .find({ deliveredAt: null }, null, { session })
      .sort({ createdAt: 1 })
      .limit(NOTIFICATION_DISPATCH_BATCH_SIZE);

    for (const row of rows) {
      try {
        const deliveredThrough: string[] = [];
        for (const provider of this.providers) {
          await provider.deliver({
            id: String(row._id),
            accountId: row.accountId,
            kind: row.kind,
            payload: row.payload,
            createdAt: row.createdAt,
          });
          deliveredThrough.push(provider.name);
        }
        // `event.dueAt`, never `Date.now()` (§18's determinism rule — applies to every
        // handler, not only combat ones). Guarded by the same `deliveredAt: null` this row
        // was selected by, so a row already stamped by a — structurally impossible under this
        // project's single-process scheduler, but cheap to guard anyway — concurrent drain is
        // never re-stamped.
        await this.notificationModel.updateOne(
          { _id: row._id, deliveredAt: null },
          { $set: { deliveredAt: event.dueAt, provider: deliveredThrough } },
          { session },
        );
      } catch (error) {
        // Isolated to this one row (the brief's own requirement): logged, left undelivered,
        // and the loop moves on — a bad row (or a transient provider failure) must never
        // strand every other row queued behind it.
        this.logger.error(
          `NotificationDispatchHandler: delivering notification ${String(row._id)} ` +
            `(kind="${row.kind}") failed — left undelivered for the next pass`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }

    // Whether to reschedule at all is decided by a fresh, direct query for remaining work —
    // deliberately NOT `rows.length < NOTIFICATION_DISPATCH_BATCH_SIZE`, because a batch can
    // come back short of full and STILL leave rows behind (a provider threw on one of them,
    // above, and that row is still `deliveredAt: null`). `rows.length === BATCH_SIZE` is only
    // used below to pick WHEN the follow-up runs, not WHETHER one is needed at all.
    const remaining = await this.notificationModel.exists({ deliveredAt: null }).session(session);

    if (!remaining) {
      // Outbox empty: release the claim so `NotificationDispatchStateService.ensureScheduled`
      // knows to arm a fresh event next time anything is enqueued, instead of trusting a
      // heartbeat that no longer exists. This is the terminal state `StarvationTickHandler`'s
      // hourly tick already has and this handler never used to.
      await this.dispatchState.advance(event._id as Types.ObjectId, null, session);
      return;
    }

    // A full batch schedules the next tick at the SAME `dueAt` (still immediately claimable
    // by `SchedulerService.runOnce`'s own claim-loop within this very tick — see the class
    // comment) rather than waiting a full interval, so a backlog (e.g. after downtime) drains
    // across consecutive claims instead of trickling out one interval at a time. Anything
    // short of a full batch that still left work behind (the per-row-failure case above) waits
    // the normal interval instead, so a row that keeps failing doesn't hot-loop the scheduler.
    const nextDueAt =
      rows.length === NOTIFICATION_DISPATCH_BATCH_SIZE
        ? event.dueAt
        : event.dueAt + NOTIFICATION_DISPATCH_INTERVAL_MS;
    const next = await this.eventScheduler.scheduleEvent(
      { type: NOTIFICATION_DISPATCH_EVENT_TYPE, dueAt: nextDueAt, payload: {} },
      session,
    );
    // Hands the singleton's claim forward to `next` — guarded on "still points at the event I
    // am currently processing" (`NotificationDispatchStateService.advance`'s own comment), so
    // this can never clobber a claim something else has already moved on from.
    await this.dispatchState.advance(
      event._id as Types.ObjectId,
      next._id as Types.ObjectId,
      session,
    );
  }
}
