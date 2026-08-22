import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Model, Types } from 'mongoose';

import { isDuplicateKeyError } from '../database/mongo-errors.util';
import { EventSchedulerService } from '../scheduler/event-scheduler.service';
import type { GameEventDocument } from '../schemas/event.schema';
import { GameEvent } from '../schemas/event.schema';
import type { NotificationDispatchStateDocument } from '../schemas/notification-dispatch-state.schema';
import { NotificationDispatchState } from '../schemas/notification-dispatch-state.schema';
import {
  NOTIFICATION_DISPATCH_EVENT_TYPE,
  NOTIFICATION_DISPATCH_STATE_KEY,
} from './notifications.constants';

// The M3e.1 heartbeat-defect fix (`docs/PROGRESS.md`'s M3 acceptance-run entry: the
// dispatcher used to reschedule itself unconditionally every 2s, ~43,000 pointless events/
// day on a real instance): "ensure exactly one `notificationDispatch` event is pending,
// don't tick unconditionally" — the same lazy-scheduling shape §4 already established for
// `starvationTick` (`SettlementsService.ensureStarvationSchedule` +
// `Settlement.pendingStarvationEventId`).
//
// **The tracking-state choice, and why it isn't `pendingStarvationEventId`'s own shape.**
// `ensureStarvationSchedule` stores its pending-event pointer ON the settlement document the
// tick belongs to, version-guarded together with the exact resource/troop state that decides
// whether starvation applies at all — one document, one optimistic-concurrency guard, and the
// two can never disagree because they are the same write. A notification dispatch has no such
// owner: it drains EVERY account's outbox in one pass, so there is no single settlement/
// account document to hang the pointer off. Three shapes were on the table:
//   1. A tiny singleton document (this file) — one row, `pendingEventId: ObjectId | null`,
//      matched by a fixed key exactly like `World` (`world.schema.ts`'s own "singleton
//      document, matched by a fixed filter, uniqueness enforced by a unique index"
//      convention) and its own `npcsSeededAt` conditional-claim field
//      (`NpcSeederService.claimAndInsert`'s `findOneAndUpdate({ key, npcsSeededAt: null }, ...)`
//      — the exact CAS shape this class's `ensureScheduled` below copies verbatim).
//   2. An indexed query at enqueue time — "does a `due`/`processing` `notificationDispatch`
//      event already exist?" — with no document backing the answer at all.
//   3. A MongoDB unique index directly on `GameEvent{type, status}` — rejected outright:
//      `status` changes over an event's own lifetime (`due` → `processing` → `done`/`failed`),
//      so a unique index scoped to it would have to be partial AND updated in lockstep with
//      every status transition `SchedulerService` already performs for entirely unrelated
//      reasons (lease sweeps, retries) — coupling scheduler-engine code to one event type's
//      bookkeeping, exactly the layering `EventHandler` exists to avoid
//      (`NotificationDispatchHandler`'s own class comment makes the identical argument against
//      option (2) in ITS list, for a hook off `SchedulerService`).
// (1) over (2): a plain query has no atomicity of its own — "check, then maybe insert" is a
// classic TOCTOU unless the check and the write are the same guarded operation. A singleton
// document gives that operation somewhere to live: `findOneAndUpdate` on ONE document, guarded
// by the value this call itself just read, is the exact "optimistic-concurrency guard" idiom
// `docs/CONCURRENCY_PLAYBOOK.md` §1 documents for every other cross-transaction race in this
// codebase (`Settlement.version`, `Movement.version`, `World.key`'s unique index). Reusing it
// here means this class needs no new concurrency primitive, just the established one applied
// to a new singleton.
//
// **Correctness under concurrent enqueues from two different transactions (the case the brief
// specifically calls out).** `ensureScheduled` runs inside the CALLER's own transaction
// (`NotificationsService.enqueue` takes a `session`, opens none of its own — see that class's
// header comment), so two different commands enqueueing at the same moment are two different,
// concurrent MongoDB transactions, both possibly reading this singleton's `pendingEventId` as
// `null` before either commits. What happens next is exactly what
// `docs/CONCURRENCY_PLAYBOOK.md` §1 already describes for `Settlement.version`:
//   - If the two transactions' writes to this ONE document genuinely overlap in time, WiredTiger
//     raises a `WriteConflict` (a `TransientTransactionError`) on whichever loses — the MongoDB
//     driver's own `session.withTransaction` (used by every caller of `enqueue`, transitively,
//     at its own command boundary) retries that transaction's ENTIRE callback transparently.
//     On retry it re-reads this singleton fresh, sees the winner's committed
//     `pendingEventId`, and (via the liveness check below) simply does nothing — safe, no
//     duplicate, no drop.
//   - If instead the two run sequentially close enough that the loser's read predates the
//     winner's commit but its OWN write happens after, the loser's `findOneAndUpdate` filter
//     (guarded on the exact `pendingEventId` value it read) matches zero documents — no
//     exception, just a failed conditional update. This function's answer, deliberately: do
//     NOT throw, do NOT retry, just stop — the `GameEvent` this call already created
//     (unclaimed, since the CAS lost) is simply abandoned. It becomes exactly the class of
//     extra, harmless dispatch tick `NotificationDispatchHandler`'s own comment already accepts
//     for its unclaimed-drain case: it will still be picked up and run by
//     `SchedulerService.runOnce()` like any other due event, find the outbox already covered
//     by the winner's event (or genuinely empty), and quietly not reschedule. **This is the
//     one failure mode this design accepts, by choice: an occasional redundant dispatch event
//     that finds nothing to do, never a row that sits undelivered forever** — the brief's own
//     stated preference, and the same direction `NotificationDispatchHandler`'s per-row
//     provider-isolation already fails toward.
//
// **The liveness check, and why `pendingEventId != null` alone is not enough to trust.** A
// dispatch event that finishes cleanly always clears or advances this pointer itself, in the
// same transaction as its own `done` mark (see `advance` below) — but an event that instead
// dead-letters (`SchedulerService.recordFailure`, after `SCHEDULER_MAX_ATTEMPTS` throwing
// attempts) never reaches that code at all: its transaction never committed a `done` mark OR
// a pointer update, so the singleton is left pointing at an event that will now sit `failed`
// forever. Left unchecked, that is a PERMANENT deadlock — worse than the defect this file
// fixes, since nothing would ever arm a dispatch event again for the lifetime of the process.
// (`EventPruneHandler`, `scheduler/handlers/event-prune.handler.ts`, makes this concretely
// worse over time by design: it eventually deletes that `failed` event outright, which would
// otherwise leave the pointer referencing a document that no longer exists at all.)
// `ensureScheduled` closes this by never trusting a non-null pointer at face value: it looks
// the referenced event up and only treats it as "genuinely still pending" if its status is
// still `due` or `processing`; `done`, `failed`, or simply gone (pruned) are all treated
// identically to `null` and fall through to reclaiming the slot. The cost is one extra
// indexed-by-`_id` lookup, paid only on the (uncommon) non-null branch.
@Injectable()
export class NotificationDispatchStateService {
  constructor(
    @InjectModel(NotificationDispatchState.name)
    private readonly stateModel: Model<NotificationDispatchStateDocument>,
    @InjectModel(GameEvent.name) private readonly eventModel: Model<GameEventDocument>,
    private readonly eventScheduler: EventSchedulerService,
  ) {}

  // Called by `NotificationsService.enqueue`, right after it writes the outbox row, inside
  // that same transaction/session. `now` is the caller's own notion of "now" — `event.dueAt`
  // from a handler (§18's determinism rule: never `Date.now()` inside a handler's call
  // stack), or a real wall-clock reading from an ordinary command — never read from inside
  // this method, exactly like `EventSchedulerService.scheduleEvent`/
  // `SettlementsService.ensureStarvationSchedule` take it as a parameter rather than sampling
  // the clock themselves.
  async ensureScheduled(now: number, session: ClientSession): Promise<void> {
    const state = await this.stateModel.findOne(
      { key: NOTIFICATION_DISPATCH_STATE_KEY },
      'pendingEventId',
      { session },
    );
    const currentId = state?.pendingEventId ?? null;

    if (currentId != null) {
      // The liveness check — see this class's own header comment for why a non-null pointer
      // alone is not proof anything is actually still pending.
      const pending = await this.eventModel.findById(currentId, 'status', { session });
      if (pending && (pending.status === 'due' || pending.status === 'processing')) {
        return;
      }
    }

    const event = await this.eventScheduler.scheduleEvent(
      { type: NOTIFICATION_DISPATCH_EVENT_TYPE, dueAt: now, payload: {} },
      session,
    );

    try {
      // `upsert: true` covers the very first call this singleton ever sees (no document yet
      // at all, so `state` above was `null` and `currentId` is `null`) — the filter's
      // equality conditions (`key`, `pendingEventId: null`) plus `$set` together define the
      // inserted document. A genuine race on THAT first-ever insert (two transactions both
      // upserting the same not-yet-existing `key`) cannot land as a silent double-insert
      // either, because `key` carries a unique index (mirrors `World.key`) — the loser gets a
      // duplicate-key error, caught below and treated exactly like a lost CAS: this call's
      // own `event` is simply abandoned, unclaimed.
      await this.stateModel.findOneAndUpdate(
        { key: NOTIFICATION_DISPATCH_STATE_KEY, pendingEventId: currentId },
        { $set: { pendingEventId: event._id } },
        { session, upsert: true },
      );
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
    }
  }

  // Called by `NotificationDispatchHandler.handle`, once per drain, to either hand the claim
  // forward to a freshly-scheduled follow-up event (`nextEventId` non-null: the batch was
  // full, or a provider error left rows behind) or release it (`nextEventId: null`: the
  // outbox is empty, nothing left to do). Guarded on "the singleton still points at the event
  // I am currently processing" rather than a blind `$set`, so a defensive/unexpected write
  // ordering can never clobber a claim that something else has already moved on from —
  // consistent with every version-guarded write in this codebase never overwriting state it
  // didn't itself just read.
  async advance(
    currentEventId: Types.ObjectId,
    nextEventId: Types.ObjectId | null,
    session: ClientSession,
  ): Promise<void> {
    await this.stateModel.updateOne(
      { key: NOTIFICATION_DISPATCH_STATE_KEY, pendingEventId: currentEventId },
      { $set: { pendingEventId: nextEventId } },
      { session },
    );
  }
}
