import type { GameConfig, Resources } from '@last-signal/game-core';
import {
  calcInfluence,
  calcNetFoodPerHour,
  calcNetRates,
  calcStorageCaps,
  merchantsFromMarketLevel,
} from '@last-signal/game-core';

import type { SettlementDocument } from '../schemas/settlement.schema';
import {
  currentLevelOf,
  stationedContingentKey,
  toBuildingLevels,
  upkeepTroopsOf,
} from './settlements.util';

// Mongoose (sub)documents are not plain objects — spreading one (`{ ...doc.resources.values }`)
// pulls in Mongoose's own internal bookkeeping properties (which circularly reference the
// connection) alongside the schema fields, and `res.json()` then throws trying to serialize
// it. Reading each named field individually (a getter access, which Mongoose documents
// support fine) and building a genuine object literal avoids that entirely.
function toPlainResources(values: Resources): Resources {
  return {
    scrap: values.scrap,
    fuel: values.fuel,
    electronics: values.electronics,
    food: values.food,
  };
}

export interface SettlementBuildingView {
  id: string;
  type: string;
  level: number;
  slot: number;
}

export interface SettlementBuildQueueItemView {
  id: string;
  type: string;
  targetLevel: number;
  cost: Resources;
  enqueuedAt: number;
  startedAt: number | null;
  completesAt: number | null;
}

export interface SettlementTroopView {
  unitType: string;
  count: number;
}

// A foreign contingent stationed here as support (M3 §3/§8) — wire shape for
// `Settlement.stationedTroops`. `ownerAccountId`/`fromSettlementId` ride as strings, same
// convention as every other id on the wire (see `accountId: String(doc.accountId)` elsewhere
// in this file's sibling views) — kept alongside the names below, not replaced by them,
// because `MovementsService.recallSupport`/`.evictSupport` are keyed by these exact raw ids.
//
// `ownerName`/`fromSettlementName`/`fromSettlementX`/`fromSettlementY` close the debt M3e.2
// recorded: without them the client had nothing to render but the raw ids themselves, which
// is not shippable UI, and the M3e.4 evict/recall affordances need to name a contingent's
// owner anyway. Resolved by the SERVICE (`SettlementsService.resolveStationedContingentNames`),
// never here — this file stays a pure, DB-free reshape (see `buildSettlementStateView`'s own
// header comment) — following `MapService.getMapView`'s established "batched queries joined
// in memory" pattern for owner names, not an N+1 or a `$lookup`.
export interface SettlementStationedContingentView {
  ownerAccountId: string;
  ownerName: string;
  fromSettlementId: string;
  fromSettlementName: string;
  fromSettlementX: number;
  fromSettlementY: number;
  troops: SettlementTroopView[];
}

// One contingent's resolved names, keyed by `stationedContingentKey` (`settlements.util.ts`)
// — the same merge key that already identifies a contingent on the document identifies its
// resolved names here. Built once per view build by the service (see that method's own
// comment) and passed into `buildSettlementStateView` below, which only stitches it on.
export interface StationedContingentNames {
  ownerName: string;
  fromSettlementName: string;
  fromSettlementX: number;
  fromSettlementY: number;
}

// Wire shape for a `trainUnits` order — everything the client needs to render "next unit
// in MM:SS, N of M remaining" against `serverTime` (`totalCount - remainingCount` already
// delivered, `nextCompletesAt` the next unit's countdown target). `eventId` is deliberately
// not exposed, same as `SettlementBuildQueueItemView` omits it — it's the scheduler's own
// bookkeeping, not client-facing state.
export interface SettlementTrainingQueueItemView {
  id: string;
  unitType: string;
  totalCount: number;
  remainingCount: number;
  unitTrainTimeMs: number;
  startedAt: number;
  nextCompletesAt: number;
  cost: Resources;
}

// The client's countdowns are driven from `serverTime` + `completesAt`, run locally, and
// never trust the client's own clock — that's why `serverTime` rides along on every
// response instead of the client computing "now" itself.
export interface SettlementStateView {
  id: string;
  name: string;
  x: number;
  y: number;
  buildings: SettlementBuildingView[];
  resources: { values: Resources; lastCalcAt: number };
  // Gross hourly rates for scrap/fuel/electronics, net (production minus upkeep) for food —
  // exactly what `calcNetRates` returns; matches what `settleResources` actually applies.
  ratesPerHour: Resources;
  // Same number as `ratesPerHour.food`, surfaced explicitly since the Food gate (§4) is a
  // first-class concept the client always needs to show, not an incidental field to dig out.
  netFoodPerHour: number;
  storageCaps: Resources;
  buildQueue: SettlementBuildQueueItemView[];
  // Home troops (M2b §6/§7) — `[]` until the first `trainUnits` order completes. Only what
  // is physically at home right now — what a send command can draw from, what a scout-vs-scout
  // defence roll uses. Folded, together with `awayTroops`/`stationedTroops` below, into
  // `ratesPerHour.food`/`netFoodPerHour` via `upkeepTroopsOf`; surfaced separately too since
  // the client needs the raw counts for its own UI (unit list, scout-count for the send-scout
  // flow).
  troops: SettlementTroopView[];
  // Own units currently in transit — any movement, any leg (M3 §3). This settlement still
  // pays their Food (`upkeepTroopsOf`), which is the whole reason this list exists: see
  // `Settlement.awayTroops`'s schema comment for the exploit it closes.
  awayTroops: SettlementTroopView[];
  // Foreign contingents stationed here as support (M3 §3/§8) — this settlement (the host)
  // pays their Food too, and this view is how the HOST sees them (owner/origin names
  // resolved, per `SettlementStationedContingentView`'s own comment). The OWNER'S side of the
  // same relationship — "my own contingents stationed at someone else's settlement" — is a
  // deliberately separate, ownership-asymmetric view: `GET /api/movements/stationed`
  // (`MovementsService.listStationed`, M3e.4), since the settlement view here is
  // ownership-checked against the host and an owner cannot read it for a settlement they
  // don't own.
  stationedTroops: SettlementStationedContingentView[];
  trainingQueue: SettlementTrainingQueueItemView[];
  // **THIS SETTLEMENT'S OWN Influence only** — `calcInfluence` applied to just its own
  // `buildings` (see `buildSettlementStateView`'s own comment below), NOT the account-wide
  // total M1 §7/§13 actually gate on. That real gate — `settlementsAllowed` vs. how many
  // settlements the account owns — sums `calcInfluence` across EVERY settlement the account
  // owns (`MovementsService.sendMovement`'s §13 check, `SettlementsService.createSettlement`'s
  // own check) and is deliberately NOT computed here: this view has no access to an account's
  // other settlements, and inventing a second, ad-hoc cross-document read just for this one
  // field would be exactly the kind of aggregation this file's own header comment says it
  // must not do (a pure, DB-free reshape). For a single-settlement account (still the common
  // case) this number and the real gate happen to agree, which is precisely why the mismatch
  // went unnoticed until M3e.6's settle-founding UI needed the real, account-wide number and
  // had to compute it client-side instead of trusting this field. Any future multi-settlement
  // UI that needs the real gate must sum this account's settlements itself, the way
  // `MovementsService`/`SettlementsService` already do — never read this field as a proxy for
  // it.
  influence: number;
  // The Market's own merchant accounting (§14, M3d.4 — the M3e Market tab's own need):
  // `merchantsTotal` is `merchantsFromMarketLevel(config, marketLevel)`, 0 with no Market
  // built (`merchantsFromMarketLevel`'s own level-0 case). `merchantsBusy` is the raw
  // `Settlement.busyMerchants` counter — see that field's schema comment for what occupies
  // it (an accepted trade leg, M3d.3, or a world-exchange trip, M3d.4). Free merchants
  // (`merchantsTotal - merchantsBusy`) is not precomputed into a third field: unlike
  // `ratesPerHour`/`netFoodPerHour` above, it is not itself a `game-core` formula, just a
  // subtraction of the two already-derived numbers below, which the client (or a future
  // command) can do itself from these two.
  merchantsTotal: number;
  merchantsBusy: number;
  serverTime: number;
}

// Pure reshape of a persisted (already-settled) settlement document into the wire view
// model. Every derived number goes through the matching game-core formula — nothing here
// is computed by hand. `stationedNames` is likewise passed in already resolved (see
// `SettlementStationedContingentView`'s own comment) rather than looked up here — this
// function has no database dependency and must stay that way.
export function buildSettlementStateView(
  config: GameConfig,
  doc: SettlementDocument,
  now: number,
  stationedNames: ReadonlyMap<string, StationedContingentNames>,
): SettlementStateView {
  const buildings = toBuildingLevels(doc.buildings);
  // Real troops, not the `[]` default `calcNetRates`/`calcNetFoodPerHour` fall back to —
  // see those functions' own comments (`packages/game-core/src/economy/resources.ts`,
  // `formulas/buildings.ts`) on why omitting this silently understates Food upkeep. Union of
  // all three troop lists (M3a.4, §3), not `troops` alone — see `upkeepTroopsOf`'s comment.
  const troops = upkeepTroopsOf(doc);

  return {
    id: String(doc._id),
    name: doc.name,
    x: doc.x,
    y: doc.y,
    buildings: doc.buildings.map((b) => ({ id: b.id, type: b.type, level: b.level, slot: b.slot })),
    resources: {
      values: toPlainResources(doc.resources.values),
      lastCalcAt: doc.resources.lastCalcAt,
    },
    ratesPerHour: calcNetRates(config, buildings, troops),
    netFoodPerHour: calcNetFoodPerHour(config, buildings, troops),
    storageCaps: calcStorageCaps(config, buildings),
    buildQueue: doc.buildQueue.map((item) => ({
      id: item.id,
      type: item.type,
      targetLevel: item.targetLevel,
      cost: toPlainResources(item.cost),
      enqueuedAt: item.enqueuedAt,
      startedAt: item.startedAt,
      completesAt: item.completesAt,
    })),
    troops: doc.troops.map((t) => ({ unitType: t.unitType, count: t.count })),
    awayTroops: doc.awayTroops.map((t) => ({ unitType: t.unitType, count: t.count })),
    stationedTroops: doc.stationedTroops.map((contingent) => {
      const names = stationedNames.get(
        stationedContingentKey(contingent.ownerAccountId, contingent.fromSettlementId),
      );
      return {
        ownerAccountId: String(contingent.ownerAccountId),
        // Falls back to the raw id when the caller's resolution map has no entry for this
        // exact key — defensive only (every caller builds `stationedNames` from this same
        // document's `stationedTroops`, so a miss should never happen in practice), mirroring
        // `resolveStationedContingentNames`'s own "never fail the read over one stale row"
        // fallback rather than introducing a second, differently-worded one here.
        ownerName: names?.ownerName ?? String(contingent.ownerAccountId),
        fromSettlementId: String(contingent.fromSettlementId),
        fromSettlementName: names?.fromSettlementName ?? String(contingent.fromSettlementId),
        fromSettlementX: names?.fromSettlementX ?? 0,
        fromSettlementY: names?.fromSettlementY ?? 0,
        troops: contingent.troops.map((t) => ({ unitType: t.unitType, count: t.count })),
      };
    }),
    trainingQueue: doc.trainingQueue.map((item) => ({
      id: item.id,
      unitType: item.unitType,
      totalCount: item.totalCount,
      remainingCount: item.remainingCount,
      unitTrainTimeMs: item.unitTrainTimeMs,
      startedAt: item.startedAt,
      nextCompletesAt: item.nextCompletesAt,
      cost: toPlainResources(item.cost),
    })),
    // This settlement's own Influence only — see `SettlementStateView.influence`'s own
    // comment above for why this is deliberately NOT the account-wide sum M1 §7/§13's real
    // gate uses, and stale since M3d.1 made multi-settlement accounts real (this comment
    // used to say otherwise; it didn't age well).
    influence: calcInfluence(config, [buildings]),
    // Every derived number here goes through the matching `game-core` formula — nothing is
    // computed by hand (this view's own established convention, see this function's header
    // comment): `merchantsTotal` from `merchantsFromMarketLevel`, `merchantsBusy` straight off
    // the document (it is already a raw counter, not a derived one — see its schema comment).
    merchantsTotal: merchantsFromMarketLevel(config, currentLevelOf(buildings, 'market')),
    merchantsBusy: doc.busyMerchants,
    serverTime: now,
  };
}
