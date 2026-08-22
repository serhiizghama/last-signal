// Env var names + defaults for the scheduler worker, read through
// ConfigService so tests/deploys can override without code changes.
export const SCHEDULER_ENABLED_KEY = 'SCHEDULER_ENABLED';
export const SCHEDULER_POLL_INTERVAL_MS_KEY = 'SCHEDULER_POLL_INTERVAL_MS';
export const SCHEDULER_LEASE_TIMEOUT_MS_KEY = 'SCHEDULER_LEASE_TIMEOUT_MS';
export const SCHEDULER_MAX_ATTEMPTS_KEY = 'SCHEDULER_MAX_ATTEMPTS';

// Load is ~0.2 events/sec, so a 1s poll is ample — see the design record's
// "Scheduler failure semantics" section.
export const DEFAULT_SCHEDULER_ENABLED = true;
export const DEFAULT_POLL_INTERVAL_MS = 1_000;
export const DEFAULT_LEASE_TIMEOUT_MS = 60_000;
export const DEFAULT_MAX_ATTEMPTS = 3;

// `EventPruneHandler`'s own event type — housekeeping for the `events` collection itself,
// independent of any one feature (see that class's own comment for why this lives in
// `scheduler/`, not e.g. `notifications/`, even though the M3 acceptance run that surfaced
// the need for it was a `notificationDispatch` defect).
export const EVENT_PRUNE_EVENT_TYPE = 'eventPrune';

// Hourly: cheap enough (one indexed `deleteMany`, see `GameEventSchema`'s `{status,
// updatedAt}` index) that there's no reason to space it out further, and frequent enough that
// `EVENT_PRUNE_DONE_RETENTION_MS` below actually bounds the collection's steady-state size to
// a couple of hours' worth of traffic rather than one sweep's worth.
export const EVENT_PRUNE_INTERVAL_MS = 60 * 60 * 1_000;

// `done` events have no forensic value once the scheduler itself is finished with them
// (`SchedulerService.dispatch` never reads a `done` event again) — an hour is generous "what
// just happened" visibility for an operator watching a live incident, without letting
// routine, successful traffic (this project's whole simulation, at steady state) accumulate
// for the life of a round.
export const EVENT_PRUNE_DONE_RETENTION_MS = 60 * 60 * 1_000;

// `failed` events are the ONLY durable trail a dead-lettered event leaves behind
// (`SchedulerService.recordFailure`: `lastError`/`attempts` are where an operator finds out
// what actually went wrong, and nothing else in this codebase records that information) —
// kept for 30 days, comfortably past this project's ~3-week round length
// (`docs/M3_DESIGN_DECISIONS.md` §7), so an operator investigating anything that happened
// during a round can still find it after the round ends. Deliberately far longer than the
// `done` retention above: `failed` is the rare, structurally-unexpected case every handler
// contract in this codebase is written to avoid in the first place (`EventHandler`'s own doc
// comment), so a generous window here almost never actually costs meaningful collection size
// — unlike `done`, which is this project's entire routine simulation traffic.
export const EVENT_PRUNE_FAILED_RETENTION_MS = 30 * 24 * 60 * 60 * 1_000;
