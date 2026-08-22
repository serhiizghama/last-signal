// The `NotificationDispatchHandler` event type (`NotificationDispatchHandler`'s own comment
// explains why a self-rescheduling `GameEvent`, not a change stream or a hook off
// `SchedulerService`, drives the drain loop).
export const NOTIFICATION_DISPATCH_EVENT_TYPE = 'notificationDispatch';

// The fixed singleton-document key `NotificationDispatchStateService` matches on — mirrors
// `WORLD_SINGLETON_KEY` (`world/world.constants.ts`): a feature-module constant, not a schema
// default, so both the arm side (`NotificationsService.enqueue`) and the release/advance side
// (`NotificationDispatchHandler`) stay pinned to the exact same value.
export const NOTIFICATION_DISPATCH_STATE_KEY = 'notificationDispatch';

// Once the dispatcher is actually draining a backlog (more undelivered rows than one batch
// can hold — see `NOTIFICATION_DISPATCH_BATCH_SIZE`), this is the pause between one
// less-than-full drain and the next, so a stubborn per-row failure doesn't hot-loop the
// scheduler while it waits for whatever made that row fail to clear. Short enough that an
// in-app push still feels live (§16/§20's acceptance bullet: "an in-app notification fires")
// once there IS a backlog. Deliberately NOT the cost of an idle world any more — that used to
// be true back when this event resembled a heartbeat that ticked unconditionally forever
// (`docs/PROGRESS.md`'s M3 acceptance-run entry: ~43,000 pointless events/day measured on a
// real instance); `NotificationDispatchStateService.ensureScheduled` is what makes an idle
// world cost nothing at all now — see that class's own comment.
export const NOTIFICATION_DISPATCH_INTERVAL_MS = 2_000;

// Bounds how many undelivered rows one dispatch tick reads/writes, so a backlog (e.g. after
// downtime) can never turn a single tick's transaction into an unbounded one. At this
// project's scale (§19.14: "load is ~0.2 events/sec") a backlog this large would mean the
// dispatcher was down for a long time; draining it over a handful of back-to-back ticks
// (each one reschedules immediately once it is full — see `NotificationDispatchHandler`) is
// an acceptable tradeoff for keeping every single tick's transaction small and fast.
export const NOTIFICATION_DISPATCH_BATCH_SIZE = 200;
