import type {
  BuildingType,
  IncomingDetailTier,
  ResourceKind,
  Resources,
} from '@last-signal/game-core';

/**
 * Mirrors the server's `Faction`/`Side` literal unions (see
 * `apps/server/src/schemas/account.schema.ts`). Defined locally rather than imported: the
 * web app must not depend on server code (same rationale as `HealthResponse` in
 * `useHealth.ts`).
 */
export type Faction = 'raiders' | 'engineers' | 'nomads';
export type Side = 'beacon' | 'silence';

export const FACTIONS: readonly Faction[] = ['raiders', 'engineers', 'nomads'];

/** Wire shape returned by `POST /api/auth/guest`, `GET /api/auth/me`, `POST /api/accounts/register`. */
export interface AccountView {
  id: string;
  name: string;
  isGuest: boolean;
  faction?: Faction;
  side?: Side;
  contribution: number;
  medals: string[];
  createdAt: number;
}

export interface RegisterInput {
  name: string;
  faction: Faction;
  side?: Side;
}

export interface SettlementBuildingView {
  id: string;
  type: BuildingType;
  level: number;
  slot: number;
}

export interface SettlementBuildQueueItemView {
  id: string;
  type: BuildingType;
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

/**
 * Mirrors `SettlementStationedContingentView` in `apps/server/src/settlements/settlements.view.ts`.
 * `ownerName`/`fromSettlementName`/`fromSettlementX`/`fromSettlementY` (M3e.4) close the M3e.2
 * debt: the raw ids alone were not shippable UI. Both stay on the wire — the ids are what
 * `recallSupport`/`evictSupport` are keyed by, the names are what `ArmyOverview` renders.
 */
export interface SettlementStationedContingentView {
  ownerAccountId: string;
  ownerName: string;
  fromSettlementId: string;
  fromSettlementName: string;
  fromSettlementX: number;
  fromSettlementY: number;
  troops: SettlementTroopView[];
}

/** Mirrors `SettlementTrainingQueueItemView` in `apps/server/src/settlements/settlements.view.ts`. */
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

/**
 * Mirrors `SettlementStateView` in `apps/server/src/settlements/settlements.view.ts`.
 * `serverTime` rides along on every response so client countdowns anchor on the server's
 * clock (see `useServerClock`), never the browser's wall clock.
 */
export interface SettlementStateView {
  id: string;
  name: string;
  x: number;
  y: number;
  buildings: SettlementBuildingView[];
  resources: { values: Resources; lastCalcAt: number };
  ratesPerHour: Resources;
  netFoodPerHour: number;
  storageCaps: Resources;
  buildQueue: SettlementBuildQueueItemView[];
  /** Home troops only — what's physically at this settlement right now. */
  troops: SettlementTroopView[];
  /** Own units currently in transit (any movement, any leg) — still eats this settlement's Food. */
  awayTroops: SettlementTroopView[];
  /** Foreign contingents stationed here as support — this settlement (the host) pays their Food too. */
  stationedTroops: SettlementStationedContingentView[];
  trainingQueue: SettlementTrainingQueueItemView[];
  influence: number;
  // The Market's own merchant accounting (§14, M3d.4/M3e.6) — mirrors
  // `SettlementStateView.merchantsTotal`/`.merchantsBusy` in
  // `apps/server/src/settlements/settlements.view.ts` exactly, including that file's own
  // rationale: `merchantsTotal` is `merchantsFromMarketLevel(config, marketLevel)` (0 with no
  // Market built), `merchantsBusy` is the raw occupied count. Free merchants
  // (`merchantsTotal - merchantsBusy`) is deliberately NOT a third field here either — the
  // Market tab computes it itself, the same "not a `game-core` formula, just a subtraction of
  // two already-derived numbers" reasoning the server view already recorded.
  merchantsTotal: number;
  merchantsBusy: number;
  serverTime: number;
}

/** The one oasis type that exists so far (M2 §2: "no tiers in v1, Food-flavoured only"). */
export type OasisType = 'farm';

/** Mirrors `MapWorldView` in `apps/server/src/map/map.view.ts`. */
export interface MapWorldView {
  seed: string;
  roundNumber: number;
  act: number;
  serverTime: number;
}

/**
 * Mirrors `MapSettlementView` in `apps/server/src/map/map.view.ts` — public fields only (§5).
 * `protectedUntil` (M3c.8, §11/§19.8) is the one deliberate exception to "public fields only":
 * present exclusively while beginner protection is still actually in effect, so the map and
 * the tile sheet can show a protection badge and disable hostile actions before anyone builds
 * an army for a target the server will reject — never derived from anything else client-side.
 */
export interface MapSettlementView {
  id: string;
  x: number;
  y: number;
  name: string;
  ownerAccountId: string;
  ownerName: string;
  ownerFaction?: Faction;
  ownerSide?: Side;
  protectedUntil?: number;
}

/** Mirrors `MapOasisView` in `apps/server/src/map/map.view.ts`. Terrain never appears here — the client derives it from `world.seed` via `terrainAt`. */
export interface MapOasisView {
  x: number;
  y: number;
  type: OasisType;
}

/** Mirrors `MapView` in `apps/server/src/map/map.view.ts` — the full `GET /api/map` response. */
export interface MapView {
  world: MapWorldView;
  settlements: MapSettlementView[];
  oases: MapOasisView[];
}

/**
 * Mirrors `UnitCountEntry` in `apps/server/src/movements/movements.util.ts`. `unitType` stays
 * a plain `string` on the wire (same rationale as `SettlementTroopView`) — callers that need
 * the `game-core` `UnitType` union cast it, exactly like `settlementSelectors.ts`'s
 * `toTroopCounts` does for `SettlementTroopView`.
 */
export interface MovementUnitEntry {
  unitType: string;
  count: number;
}

/** Mirrors `MovementStatus` in `apps/server/src/schemas/movement.schema.ts`. */
export type MovementStatus = 'outbound' | 'returning' | 'done' | 'cancelled';

/**
 * Mirrors `MovementView` in `apps/server/src/movements/movements.view.ts`. `serverTime` rides
 * along on every response, same convention as `SettlementStateView` — client countdowns
 * (`useServerClock`) anchor on it, never the browser's own clock.
 */
export interface MovementView {
  id: string;
  type: string;
  fromSettlementId: string;
  // Exactly one of these two is ever present (M3c.7a: a movement now targets a settlement OR
  // a farm oasis — `docs/M3_DESIGN_DECISIONS.md` §9/§10) — mirrors the server's own
  // `MovementView.toSettlementId`/`.toOasisId` (`apps/server/src/movements/movements.view.ts`),
  // which stopped always sending `toSettlementId` for exactly this reason.
  toSettlementId?: string;
  toOasisId?: string;
  target: { x: number; y: number };
  units: MovementUnitEntry[];
  survivors: MovementUnitEntry[];
  departAt: number;
  arriveAt: number;
  returnAt: number | null;
  status: MovementStatus;
  serverTime: number;
}

/**
 * Mirrors `IncomingMovementView` in `apps/server/src/movements/movements.view.ts` (M3c.8/M3e.4,
 * §12). Every field beyond the base set is genuinely OPTIONAL, not merely absent-when-zero —
 * the server never sends `type`/`unitCount` below the `kind` tier and never sends
 * `units`/`siegeTarget` below `full`. The panel that renders this (`IncomingPanel`) must
 * render exactly what arrived and never invent a placeholder for a field this tier didn't
 * unlock — see that component's own comment.
 */
export interface IncomingMovementView {
  id: string;
  toSettlementId: string;
  arriveAt: number;
  origin: { x: number; y: number };
  originSettlementId: string;
  ownerAccountId: string;
  ownerName: string;
  detailTier: IncomingDetailTier;
  /** `raid`/`assault` are hostile; `support` is not (it is help, §8) — its own boolean since `type` itself may not be present yet at the `existence` tier. */
  hostile: boolean;
  type?: string;
  unitCount?: number;
  units?: MovementUnitEntry[];
  siegeTarget?: string;
}

/** Mirrors `IncomingMovementsView` — the `GET /api/movements/incoming` response (M3c.8). */
export interface IncomingMovementsView {
  movements: IncomingMovementView[];
  serverTime: number;
}

/**
 * Mirrors `StationedContingentSummaryView` in `apps/server/src/movements/movements.view.ts`
 * (M3e.4, §8) — the caller's OWN contingents stationed at someone ELSE's settlement, the
 * ownership-asymmetric sibling of `SettlementStationedContingentView` (which is the HOST's
 * own view of the same troops). Queried live off `Settlement.stationedTroops`, so a
 * contingent that's been recalled or evicted simply isn't in the response — no client-side
 * dedup or staleness handling needed, unlike deriving this from movement history would.
 */
export interface StationedContingentSummaryView {
  hostSettlementId: string;
  hostSettlementName: string;
  hostX: number;
  hostY: number;
  hostOwnerAccountId: string;
  hostOwnerName: string;
  fromSettlementId: string;
  fromSettlementName: string;
  troops: MovementUnitEntry[];
}

/** Mirrors `StationedContingentsView` — the `GET /api/movements/stationed` response (M3e.4). */
export interface StationedContingentsView {
  contingents: StationedContingentSummaryView[];
}

/** Mirrors `SendScoutsDto` — the body `POST /api/movements` expects (§6). M2 ships exactly one movement type. */
export interface SendScoutsInput {
  type: 'scout';
  fromSettlementId: string;
  target: { x: number; y: number };
  units: MovementUnitEntry[];
}

/**
 * Mirrors `SendMovementDto` for the four player-initiated movement types this widens to (§9):
 * `raid`, `assault`, `support` (M3e.3's attack form) and `settle` (M3e.6's settle flow, §13).
 * `scout` keeps its own narrower `SendScoutsInput` (M2c.2, unchanged) — `ScoutForm` never sends
 * a `siegeTarget` and always sends exactly the caller's faction scout type, so widening that
 * interface for this form's sake would only add an always-absent field to every existing scout
 * call site. `siegeTarget` is only ever present when `type === 'assault'` and the army actually
 * includes a siege unit (§7/§9) — `AttackForm` is the one caller and owns leaving it out
 * otherwise, exactly as `MovementsService.sendMovement` itself only ever persists it in that
 * same case. A `settle` send never carries one either (a Settler convoy has no siege units) —
 * `SettleForm` simply never sets it, the same way `ScoutForm` never does.
 */
export interface SendMovementInput {
  type: 'raid' | 'assault' | 'support' | 'settle';
  fromSettlementId: string;
  target: { x: number; y: number };
  units: MovementUnitEntry[];
  siegeTarget?: string;
}

/**
 * Mirrors `ReportType` in `apps/server/src/schemas/report.schema.ts`. M2c.3 shipped the first
 * three; M3e.5 widens this to the full eleven §15 names — `raid`/`assault` share one payload
 * shape (`reportPayload.ts`'s `RaidAssaultPayload`) and differ only by this literal.
 */
export type ReportType =
  | 'scout'
  | 'scoutFailed'
  | 'scoutDetected'
  | 'starvation'
  | 'raid'
  | 'assault'
  | 'defense'
  | 'supportLoss'
  | 'oasisRaid'
  | 'buildingDestroyed'
  | 'settle'
  | 'trade';

/**
 * Mirrors `ReportView` in `apps/server/src/reports/reports.view.ts`. `payload` stays a loose
 * bag of ids/numbers on the wire, exactly as the server ships it (§8/M1 §15: "the server ships
 * keys/ids, the client renders prose") — `reports/reportPayload.ts` narrows it per `type` for
 * rendering.
 */
export interface ReportView {
  id: string;
  type: ReportType;
  read: boolean;
  createdAt: number;
  payload: Record<string, unknown>;
  serverTime: number;
}

/** Mirrors `ReportsPageView` in `apps/server/src/reports/reports.view.ts` — the `GET /api/reports` response. */
export interface ReportsPageView {
  reports: ReportView[];
  nextCursor: string | null;
  unreadCount: number;
  serverTime: number;
}

/** Mirrors `TradeOfferSideView`/`Status` in `apps/server/src/market/market.view.ts` (§14, M3e.6). */
export type TradeOfferStatus = 'open' | 'accepted' | 'cancelled' | 'expired';

export interface TradeOfferSideView {
  resource: ResourceKind;
  amount: number;
}

/**
 * Mirrors `TradeOfferView` in `apps/server/src/market/market.view.ts`. `serverTime` rides
 * along on every response, same convention as every other countdown-bearing view — the
 * client's countdown to `expiresAt` is driven from it, never the browser's own clock.
 */
export interface TradeOfferView {
  id: string;
  fromSettlementId: string;
  give: TradeOfferSideView;
  want: TradeOfferSideView;
  merchantsNeeded: number;
  status: TradeOfferStatus;
  createdAt: number;
  expiresAt: number;
  serverTime: number;
}

/**
 * Mirrors `TradeOfferBoardEntryView` — the board (`GET /api/market/offers`, §14) widens the
 * plain offer view with exactly what the client needs to render it without a second round
 * trip: whether it's the caller's own, the origin settlement's coordinates, and the owner's
 * display name.
 */
export interface TradeOfferBoardEntryView extends TradeOfferView {
  mine: boolean;
  origin: { x: number; y: number };
  ownerName: string;
}

/** Mirrors `TradeOfferBoardView` — the `GET /api/market/offers` response. */
export interface TradeOfferBoardView {
  offers: TradeOfferBoardEntryView[];
  serverTime: number;
}

/**
 * Mirrors `TradeOfferCancelView` — the `POST /api/market/offers/:id/cancel` response.
 * `refunded`/`lost` are bare numbers (an offer's `give` names exactly one resource), not a
 * four-resource bundle — see owner decision F (`docs/PROGRESS.md`): expiry/cancel refunds
 * 100%, clamped to storage, with any overflow lost, and this is what tells the player which
 * happened.
 */
export interface TradeOfferCancelView {
  offer: TradeOfferView;
  refunded: number;
  lost: number;
}

/**
 * Mirrors `TradeAcceptView` — the `POST /api/market/offers/:id/accept` response. The two
 * movement ids are named by DIRECTION, not by "mine"/"theirs" — see the server view's own
 * comment for why.
 */
export interface TradeAcceptView {
  offer: TradeOfferView;
  offererToAccepterMovementId: string;
  accepterToOffererMovementId: string;
}

/** Mirrors `MarketExchangeStatus` in `apps/server/src/schemas/market-exchange.schema.ts`. */
export type MarketExchangeStatus = 'pending' | 'completed';

/**
 * Mirrors `MarketExchangeView` in `apps/server/src/market/market.view.ts` (§14, M3d.4). Like
 * `TradeOfferView`, the client's countdown to `completesAt` is driven from `serverTime`, run
 * locally, never the client's own clock.
 */
export interface MarketExchangeView {
  id: string;
  settlementId: string;
  from: ResourceKind;
  to: ResourceKind;
  amount: number;
  output: number;
  merchantsOccupied: number;
  status: MarketExchangeStatus;
  startedAt: number;
  completesAt: number;
  serverTime: number;
}

/**
 * Mirrors `MarketExchangesView` — the `GET /api/market/exchanges` response (M3e.6): every
 * PENDING exchange the caller's account owns. Added specifically so the Market tab's
 * in-progress countdown survives a tab switch or a reload, replacing an earlier
 * component-state-only workaround — see `ExchangeForm`'s own comment for that history.
 */
export interface MarketExchangesView {
  exchanges: MarketExchangeView[];
  serverTime: number;
}
