import type { BattleKind, BuildingLevels, Resources } from '@last-signal/game-core';

import type { MovementUnitEntry } from '../api/types';

/**
 * Mirrors `ScoutingIntel` (`packages/game-core/src/scouting/resolve.ts`) as it appears on the
 * wire inside a `scout`/`scoutFailed` report's `payload.intel` — written verbatim by
 * `MovementArriveHandler.handle` (`apps/server/src/movements/handlers/movement-arrive.handler.ts`).
 * `'none'` never actually reaches `ScoutReportBody` (a `scout` report only exists when at
 * least one intel tier was granted — `intel.tier === 'none'` is exactly what makes the server
 * write a `scoutFailed` report instead), but is included here anyway so this type mirrors the
 * server's own union completely rather than silently narrowing it.
 */
export type ScoutIntelPayload =
  | { tier: 'none' }
  | { tier: 'base'; resources: Resources; storageCaps: Resources; troops: MovementUnitEntry[] }
  | {
      tier: 'buildings';
      resources: Resources;
      storageCaps: Resources;
      troops: MovementUnitEntry[];
      buildings: BuildingLevels;
    };

/**
 * `payload` shape for a `scout` report and the combat-caused `scoutFailed` variant
 * (`reason: 'allScoutsDead'`) — both written by `MovementArriveHandler.handle`. `reason` is
 * only ever present when `intel.tier === 'none'` (see that handler's own comment on why the
 * report `type` is derived from the exact same condition).
 */
export interface ScoutCombatPayload {
  movementId: string;
  fromSettlementId: string;
  toSettlementId: string;
  target: { x: number; y: number };
  atkPts: number;
  defPts: number;
  lossFraction: number;
  losses: MovementUnitEntry[];
  survivors: MovementUnitEntry[];
  intel: ScoutIntelPayload;
  reason?: 'allScoutsDead';
}

/**
 * `payload` shape for the M2-defensive `scoutFailed` variant (`reason: 'targetNotFound'`) —
 * written by `MovementArriveHandler.resolveMissingTarget`. Deliberately carries none of
 * `ScoutCombatPayload`'s combat/intel fields: nobody fought, so there is nothing to report
 * beyond where the scouts were headed.
 */
export interface ScoutTargetNotFoundPayload {
  movementId: string;
  fromSettlementId: string;
  target: { x: number; y: number };
  reason: 'targetNotFound';
}

export type ScoutFailedPayload = ScoutCombatPayload | ScoutTargetNotFoundPayload;

export function isTargetNotFoundPayload(
  payload: ScoutFailedPayload,
): payload is ScoutTargetNotFoundPayload {
  return payload.reason === 'targetNotFound';
}

/**
 * `payload` shape for a `scoutDetected` counter-report — written by `MovementArriveHandler`'s
 * defender branch. Names the attacker's settlement/account by id only, nothing about what
 * intel they gathered (§8) — `ScoutDetectedReportBody` resolves the ids into a name via the
 * public map data.
 */
export interface ScoutDetectedPayload {
  movementId: string;
  attackerSettlementId: string;
  attackerAccountId: string;
  at: number;
}

/**
 * One side's own army summary — `{sent, losses, survivors}` — shared verbatim between the
 * attacker's `raid`/`assault`/`oasisRaid` report and the defender's `defense` counter-report
 * (`BattleArrivalResolver.writeReports`'s own `attackerSummary`, reused for both).
 */
export interface BattleArmySummary {
  sent: MovementUnitEntry[];
  losses: MovementUnitEntry[];
  survivors: MovementUnitEntry[];
}

/**
 * The §7 siege pass's own numbers — present on a `raid`/`assault`/`defense` report only when
 * an assault actually ran a siege pass, i.e. `movement.type === 'assault'` and the surviving
 * army named a `siegeTarget` at send (§9). Absent for every raid (siege units may never join
 * one, §1) and for a siege-less assault — mirrors `BattleArrivalResolver.writeReports`'s own
 * `siegeReportFields` spread (`{}` whenever `siegeOutcome` is `null`), field for field. All
 * optional together: the server only ever writes every one of them at once, or none.
 */
export interface SiegeReportFields {
  wallLevelBefore?: number;
  wallLevelAfter?: number;
  /** `'wall'` or a `BuildingType` — stays a plain string on the wire, same convention as `MovementView.siegeTarget`. */
  siegeTarget?: string;
  targetLevelBefore?: number;
  targetLevelAfter?: number;
  wallPointsSpent?: number;
  wallPointsDiscarded?: number;
  buildingPointsSpent?: number;
  buildingPointsDiscarded?: number;
}

/**
 * `payload` shape for the attacker's own `raid`/`assault` report — written by
 * `BattleArrivalResolver.writeReports` at arrival, and widened **in place** by
 * `MovementReturnHandler` once the army's own return leg lands home
 * (`lootDelivered`/`lootLost`, set only when `movement.loot` was actually present, i.e. the
 * raid took something and the attacker had survivors to carry it).
 *
 * **Why `lootDelivered`/`lootLost` are optional, not just absent-means-zero (§6).** Loot moves
 * in two stages: taken at arrival (`loot`/`lootCapacityBound`/`hiddenCacheProtection` — always
 * present the instant this report exists, because `resolveLoot` runs inside the same arrival
 * transaction), then delivered/lost only later, once the army physically arrives home. A
 * report opened while the army is still marching back legitimately has no
 * `lootDelivered`/`lootLost` at all yet — that is "not home yet", not "arrived with nothing" —
 * so a renderer must check presence, never default a missing value to `0` (a real zero-loot
 * delivery and "hasn't returned" would otherwise be visually identical, which is exactly the
 * bug this comment exists to prevent — see `RaidAssaultReportBody`'s own comment).
 */
export interface RaidAssaultBattlePayload extends SiegeReportFields {
  movementId: string;
  fromSettlementId: string;
  toSettlementId: string;
  target: { x: number; y: number };
  kind: BattleKind;
  attacker: BattleArmySummary;
  /** The defender's total losses, merged across every contingent (home + every stationed one). */
  defenderLosses: MovementUnitEntry[];
  atkPts: number;
  defPts: number;
  x: number;
  attackerLossFraction: number;
  defenderLossFraction: number;
  wallFactor: number;
  defenderWallLevel: number;
  attackerPrevailed: boolean;
  lootCapacity: number;
  /** What was actually taken at arrival — always present once a battle happened (§6). */
  loot: Resources;
  lootCapacityBound: boolean;
  hiddenCacheProtection: number;
  lootDelivered?: Resources;
  lootLost?: Resources;
}

/**
 * `payload` shape for the §9 "target vanished before arrival" turn-around
 * (`BattleArrivalResolver.resolveMissingTarget`) — no battle happened, so none of
 * `RaidAssaultBattlePayload`'s combat/loot fields exist, only where the army was headed.
 */
export interface RaidAssaultTargetNotFoundPayload {
  movementId: string;
  fromSettlementId: string;
  target: { x: number; y: number };
  reason: 'targetNotFound';
}

export type RaidAssaultPayload = RaidAssaultBattlePayload | RaidAssaultTargetNotFoundPayload;

/** `reason` only ever exists on the target-not-found variant — the same `in`-based narrowing `isTargetNotFoundPayload` above uses conceptually, spelled with `in` here since the battle variant never declares the field at all (not even as `undefined`). */
export function isRaidAssaultTargetNotFound(
  payload: RaidAssaultPayload,
): payload is RaidAssaultTargetNotFoundPayload {
  return 'reason' in payload;
}

/**
 * `payload` shape for the defender's `defense` counter-report — the same battle as the
 * attacker's `raid`/`assault` report, from the other side (`BattleArrivalResolver.writeReports`).
 * Only ever the full-battle shape: a `defense` report is never written for a missing-target
 * turn-around (there is no defender to counter-report to when nobody was home to be attacked).
 */
export interface DefenseStationedLoss {
  ownerAccountId: string | null;
  fromSettlementId: string | null;
  losses: MovementUnitEntry[];
}

export interface DefensePayload extends SiegeReportFields {
  movementId: string;
  fromSettlementId: string;
  toSettlementId: string;
  attackerAccountId: string;
  target: { x: number; y: number };
  kind: BattleKind;
  attacker: BattleArmySummary;
  home: { losses: MovementUnitEntry[]; survivors: MovementUnitEntry[] };
  /** Which stationed (foreign) contingents took losses, by real owner/origin ids — §15. */
  stationedLosses: DefenseStationedLoss[];
  /** What the attacker took — no capacity-bound flag or Hidden Cache number here, those are the attacker's own loot internals, not the defender's (§6). */
  lootTaken: Resources;
  atkPts: number;
  defPts: number;
  x: number;
  attackerLossFraction: number;
  defenderLossFraction: number;
  wallFactor: number;
  defenderWallLevel: number;
  attackerPrevailed: boolean;
}

/**
 * `payload` shape for a `supportLoss` report — written by `BattleArrivalResolver.writeReports`
 * to each supporter whose own stationed contingent took casualties. "Their own contingent's
 * losses only" (§15): no host losses, no battle internals — the leanest report in this module.
 */
export interface SupportLossPayload {
  movementId: string;
  hostSettlementId: string;
  at: number;
  losses: MovementUnitEntry[];
}

/**
 * `payload` shape for an `oasisRaid` report — the oasis-target sibling of
 * `RaidAssaultBattlePayload`, written by `OasisBattleArrivalResolver.writeReport`. Structurally
 * the same battle shape, thinned per §10: `defendersMet` instead of a defender army split into
 * home/stationed (an oasis has exactly one, undifferentiated garrison), `foodTaken` instead of
 * a full `Resources` loot bag (an oasis loots Food only), and `defenderWallLevel` is always 0
 * (an oasis has no Wall). `lootDelivered`/`lootLost` are widened in place by
 * `MovementReturnHandler` on return, exactly like the settlement-side report — see
 * `RaidAssaultBattlePayload`'s own comment on why they are optional, not zero-defaulted.
 */
export interface OasisRaidBattlePayload {
  movementId: string;
  fromSettlementId: string;
  toOasisId: string;
  target: { x: number; y: number };
  kind: BattleKind;
  attacker: BattleArmySummary;
  /** The garrison composition as met at arrival, before this battle's own effect. */
  defendersMet: MovementUnitEntry[];
  defenderLosses: MovementUnitEntry[];
  atkPts: number;
  defPts: number;
  x: number;
  attackerLossFraction: number;
  defenderLossFraction: number;
  wallFactor: number;
  defenderWallLevel: number;
  attackerPrevailed: boolean;
  lootCapacity: number;
  lootCapacityBound: boolean;
  foodTaken: number;
  lootDelivered?: Resources;
  lootLost?: Resources;
}

/** `payload` shape for an `oasisRaid` turn-around when the oasis itself vanished before arrival — `OasisBattleArrivalResolver.resolveMissingTarget`. Oases are never deleted in v1; defended anyway, same convention as every other resolver's missing-target branch. */
export interface OasisRaidTargetNotFoundPayload {
  movementId: string;
  fromSettlementId: string;
  target: { x: number; y: number };
  reason: 'targetNotFound';
}

export type OasisRaidPayload = OasisRaidBattlePayload | OasisRaidTargetNotFoundPayload;

export function isOasisRaidTargetNotFound(
  payload: OasisRaidPayload,
): payload is OasisRaidTargetNotFoundPayload {
  return 'reason' in payload;
}

/**
 * `payload` shape for a `buildingDestroyed` report — written by
 * `BattleArrivalResolver.writeReports` to the defender, only when the siege pass actually
 * changed a level (§7/§15). `siegeTarget` stays a plain string on the wire, same convention as
 * `SiegeReportFields.siegeTarget` — it is `'wall'` or a real `BuildingType`, and `'wall'` is
 * itself a legal key in the `buildings` i18n namespace (the Wall building), so no special case
 * is needed to render either.
 */
export interface BuildingDestroyedPayload {
  movementId: string;
  fromSettlementId: string;
  toSettlementId: string;
  wallLevelBefore: number;
  wallLevelAfter: number;
  siegeTarget: string;
  targetLevelBefore: number;
  targetLevelAfter: number;
  /** Per resource, how much the post-destruction storage clamp destroyed (§7). */
  storageClamped: Resources;
}

/**
 * `payload` shape for a `starvation` report — written by `StarvationTickHandler.writeReports`.
 * Two variants share one `type`, addressed to different recipients (§4/§15): the settlement
 * owner's own report additionally breaks down which *stationed* (guest) contingents were
 * killed, by real owner/origin ids; a supporter's report — distinguished by carrying
 * `fromSettlementId`, which the owner's report never does — covers only their own contingent's
 * losses, per §15's "their own contingent's losses only" rule (the same one `supportLoss`
 * follows for battle losses).
 */
export interface StarvationStationedLoss {
  ownerAccountId: string | null;
  fromSettlementId: string | null;
  troops: MovementUnitEntry[];
}

export interface StarvationOwnerPayload {
  settlementId: string;
  at: number;
  killedTroops: MovementUnitEntry[];
  killedStationed: StarvationStationedLoss[];
}

export interface StarvationSupporterPayload {
  settlementId: string;
  fromSettlementId: string;
  at: number;
  killedTroops: MovementUnitEntry[];
}

export type StarvationPayload = StarvationOwnerPayload | StarvationSupporterPayload;

export function isStarvationSupporterPayload(
  payload: StarvationPayload,
): payload is StarvationSupporterPayload {
  return 'fromSettlementId' in payload;
}

/**
 * `payload` shape for a `settle` report — written by `SettleArrivalResolver.writeReport`,
 * addressed to the sender. `founded` is the discriminant §15 asks for ("founded ... or the
 * failure reason"): `true` always pairs with `newSettlementId`, `false` always pairs with
 * `reason`, and the two never coexist — narrow on `founded` directly, no helper needed.
 */
export interface SettleFoundedPayload {
  movementId: string;
  fromSettlementId: string;
  target: { x: number; y: number };
  founded: true;
  newSettlementId: string;
}

/** The three ways a `settle` arrival can fail (§13), re-checked fresh at arrival rather than trusted from send time. */
export type SettleFailureReason = 'tileOccupied' | 'tileNotSettleable' | 'settlementLimitReached';

export interface SettleFailedPayload {
  movementId: string;
  fromSettlementId: string;
  target: { x: number; y: number };
  founded: false;
  reason: SettleFailureReason;
}

export type SettlePayload = SettleFoundedPayload | SettleFailedPayload;

/**
 * `payload` shape for a `trade` report — jointly written and updated in place by **two**
 * independent movements' handlers (`TradeArrivalResolver`/`MovementReturnHandler`'s shared
 * `(accountId, type: 'trade', payload.tradeOfferId)` upsert — see either's own file comment
 * for the full allocation reasoning). `merchantsFreed` is the only field guaranteed present
 * from the very first write (`$setOnInsert` always supplies it as `false`); every other field
 * arrives only once whichever write is responsible for it has actually happened, and the two
 * halves are written independently, in either order — a report may legitimately be read with
 * only one half present, and a renderer must show exactly that half, not invent the other.
 */
export interface TradePayload {
  tradeOfferId: string;
  merchantsFreed: boolean;
  fromSettlementId?: string;
  toSettlementId?: string;
  resourcesDelivered?: Resources;
  resourcesLost?: Resources;
  /** Present instead of `resourcesDelivered`/`resourcesLost` when this leg's own destination vanished before arrival (`TradeArrivalResolver.resolveMissingTarget`) — the cargo rides home on the ordinary return leg instead. */
  reason?: 'targetNotFound';
  target?: { x: number; y: number };
}

/**
 * The `{x, y}` target of a `scout`/`scoutFailed` report's payload, for the list row preview —
 * `scoutDetected` never carries one (§8: it names the attacker, not a location), so callers
 * get `undefined` rather than a bad cast. Reads defensively off the loose wire `payload`
 * rather than assuming a specific report type, since the list renders all three uniformly.
 */
export function reportTargetFromPayload(
  payload: Record<string, unknown>,
): { x: number; y: number } | undefined {
  const target = payload['target'];
  if (
    typeof target === 'object' &&
    target !== null &&
    typeof (target as { x: unknown }).x === 'number' &&
    typeof (target as { y: unknown }).y === 'number'
  ) {
    return target as { x: number; y: number };
  }
  return undefined;
}

/**
 * Sums duplicate `unitType` entries across one or more unit lists, e.g. a report's `losses`
 * and `survivors` combined back into "what was sent". A small local copy rather than an
 * import from the server — same "one small helper, not a cross-module dependency" convention
 * `apps/server/src/movements/movements.util.ts`'s own `mergeUnitCounts` comment describes (and
 * the web app cannot import server code at all regardless).
 */
export function mergeUnitEntries(...lists: MovementUnitEntry[][]): MovementUnitEntry[] {
  const byType = new Map<string, number>();
  for (const list of lists) {
    for (const { unitType, count } of list) {
      byType.set(unitType, (byType.get(unitType) ?? 0) + count);
    }
  }
  return [...byType.entries()].map(([unitType, count]) => ({ unitType, count }));
}
