// Fixed, distinct ports for each integration spec's own `MongoMemoryReplSet` — one port per
// spec, listed here so no two files can ever be handed the same number.
//
// Why this exists (and why NOT a single shared replica set): the original bug was our own 15
// spec files each calling `MongoMemoryReplSet.create()` in parallel Vitest workers.
// `mongodb-memory-server` picks a random free port and only binds it a moment later
// (check-then-bind), so with 15 instances starting at once, two occasionally drew the SAME
// port — observed verbatim: `StdoutInstanceError: Port "58878" already in use`, which failed
// whichever spec lost the race. A single shared replica set (tried first) removed that
// self-collision, but traded it for something worse: one primary now had to serve 15 files'
// transactions, change streams and connection pools at once, and under real machine load that
// concentration measurably increased the suite's flakiness (whole files' `beforeAll` blowing
// up) rather than reducing it — see the M3c.x-style evidence trail this fix's own PROGRESS
// entry documents. Pinning each spec's port instead removes the SELF-collision by construction
// (two of our own instances can never draw the same number) while keeping every spec's own,
// separate `mongod` — the per-file isolation that turned out to be load-bearing.
//
// Band: 41000–41014, picked well outside the OS ephemeral port range (Linux/macOS both start
// their ephemeral range at 32768+ or higher, but typically well above 41015 in practice; this
// band is also far from any well-known service port) so a transient outbound connection can't
// collide with it either. Claim the next free number below when adding a new integration
// spec's own replica set — never reuse one already listed here.
export const MONGO_REPL_SET_PORT = {
  database: 41000,
  health: 41001,
  auth: 41002,
  settlementCreation: 41003,
  settlements: 41004,
  scheduler: 41005,
  world: 41006,
  realtime: 41007,
  movements: 41008,
  map: 41009,
  accounts: 41010,
  market: 41011,
  npcSeeder: 41012,
  notifications: 41013,
  reports: 41014,
} as const;
