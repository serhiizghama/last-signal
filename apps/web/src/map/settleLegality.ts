import type { GameConfig, Tile } from '@last-signal/game-core';
import { isSettleable, terrainAt } from '@last-signal/game-core';

import type { MapView } from '../api/types';

/**
 * Whether `tile` may host a new settlement (§13, M3e.6) — `isSettleable` verbatim, the SAME
 * function `MovementsService.sendMovement`/`SettleArrivalResolver` both check (§13: "the gate
 * is checked twice ... against the *existing* functions"), never a re-derived comparison.
 * `terrain` comes from `terrainAt` against the already-loaded map's own seed (M2 §2: terrain
 * is never shipped on the wire, every client derives it identically), and `isOasis`/
 * `existingSettlements` come straight off the already-loaded `MapView` — no second fetch.
 *
 * Deliberately the ONLY legality signal the settle UI exposes (`SettleOverlay`'s marking,
 * `SettleForm`'s gate) — an illegal tile's reason is never broken down into terrain vs.
 * distance vs. occupied in the client's own words; it shows the server's own
 * `errors.movement.tileNotSettleable` verbatim instead (§13's own send-time rejection for
 * every one of those sub-cases), the same "never a parallel wording the client invented"
 * convention `AttackForm`'s protected-target case already established.
 */
export function isTileLegalForSettle(
  config: GameConfig,
  mapView: Pick<MapView, 'settlements' | 'oases'>,
  seed: string,
  tile: Tile,
): boolean {
  return isSettleable(config, {
    tile,
    terrain: terrainAt(config, seed, tile.x, tile.y),
    isOasis: mapView.oases.some((oasis) => oasis.x === tile.x && oasis.y === tile.y),
    existingSettlements: mapView.settlements,
  });
}
