import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { ClientSession, Model } from 'mongoose';

import type { GameEventDocument } from '../../schemas/event.schema';
import { GameEvent } from '../../schemas/event.schema';
import { EventSchedulerService } from '../event-scheduler.service';
import type { EventHandler } from '../event-handler.interface';
import {
  EVENT_PRUNE_DONE_RETENTION_MS,
  EVENT_PRUNE_EVENT_TYPE,
  EVENT_PRUNE_FAILED_RETENTION_MS,
  EVENT_PRUNE_INTERVAL_MS,
} from '../scheduler.constants';

// Housekeeping for the scheduler's own `events` collection — independent of, and pre-dating,
// the `notificationDispatch` heartbeat defect the same M3 acceptance run surfaced
// (`NotificationDispatchHandler`'s own comment): THAT fix stops one event type from being
// created ~30x/minute forever; THIS handler is what actually reclaims the space every event
// type has already been leaving behind unboundedly since M1, once it reaches a terminal state
// (`done`/`failed`) and the scheduler itself has no further use for the document
// (`SchedulerService.dispatch` never reads a finished event again — only an operator,
// debugging by hand, ever does).
//
// A self-rescheduling `GameEvent`, exactly like `StarvationTickHandler`/
// `NotificationDispatchHandler` — the "no new infrastructure" constraint means the `events`
// collection stays the only scheduler even for pruning ITSELF, rather than reaching for a
// native MongoDB TTL index. TTL indexes only ever expire documents by a genuine BSON `Date`
// field; every timestamp `GameEvent` carries (`createdAt`/`updatedAt`/`dueAt`) is a plain
// epoch-ms `Number` — deliberately, so every handler in this codebase can do plain
// arithmetic/comparison against `event.dueAt` without ever touching a `Date` object — and
// bolting a second, `Date`-typed field onto this schema purely so a TTL index has something
// to key off would be a second, independently-ticking expiry mechanism sitting beside the one
// every other line of this file already relies on, for the sole benefit of using a MongoDB
// feature this codebase has otherwise never needed.
//
// Interval: `EVENT_PRUNE_INTERVAL_MS` (1 hour) — unlike the defect the rest of this milestone
// fixes, this really is a "never stops" heartbeat by design: housekeeping this collection is
// inherently periodic work with no "done, nothing left to schedule" terminal state the way a
// lazily-armed dispatch tick has one (see `NotificationDispatchHandler`'s own comment for why
// THAT one gets an event-driven redesign and this one doesn't). The overhead is 24 events/day
// — six orders of magnitude below the ~43,000/day the notification dispatcher used to
// generate — and not worth chasing a lazy-scheduling scheme for.
@Injectable()
export class EventPruneHandler implements EventHandler {
  readonly type = EVENT_PRUNE_EVENT_TYPE;
  readonly supportedPayloadVersions = [1];

  constructor(
    @InjectModel(GameEvent.name) private readonly eventModel: Model<GameEventDocument>,
    private readonly eventScheduler: EventSchedulerService,
  ) {}

  async handle(event: GameEventDocument, session: ClientSession): Promise<void> {
    // `event.dueAt`, never `Date.now()` (§18's determinism rule applies to every handler,
    // including this one — "when exactly old junk gets swept" is not itself a
    // replay-sensitive game outcome, but consistency costs nothing here and keeps this
    // handler from being the one exception to a rule every other handler in this codebase
    // follows without exception).
    const doneCutoff = event.dueAt - EVENT_PRUNE_DONE_RETENTION_MS;
    const failedCutoff = event.dueAt - EVENT_PRUNE_FAILED_RETENTION_MS;

    await this.eventModel.deleteMany(
      {
        // Excludes this very event defensively. It cannot actually match either arm below
        // regardless — `SchedulerService.dispatch` only marks an event `done` AFTER `handle`
        // returns, in the same transaction, so this event is still `processing` at this point
        // in its own lifecycle — but that timing guarantee lives in a different file, so this
        // stays explicit rather than relying on it silently.
        _id: { $ne: event._id },
        $or: [
          { status: 'done', updatedAt: { $lte: doneCutoff } },
          { status: 'failed', updatedAt: { $lte: failedCutoff } },
        ],
      },
      { session },
    );

    await this.eventScheduler.scheduleEvent(
      { type: EVENT_PRUNE_EVENT_TYPE, dueAt: event.dueAt + EVENT_PRUNE_INTERVAL_MS, payload: {} },
      session,
    );
  }
}
