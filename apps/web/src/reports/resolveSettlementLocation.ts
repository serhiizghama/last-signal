import type { MapView } from '../api/types';

/** What's resolvable about a settlement id from the already-cached `GET /api/map` view — every field `null` when the id itself is `null`/`undefined` (the server's own defensive "contingent not found" fallback, §18) or the settlement isn't in the cached view. */
export interface ResolvedSettlementLocation {
  name: string | null;
  ownerName: string | null;
  x: number | null;
  y: number | null;
}

const UNRESOLVED: ResolvedSettlementLocation = { name: null, ownerName: null, x: null, y: null };

/**
 * Resolves a settlement id to its public name/owner/coordinates via `useMapQuery`'s cached
 * `GET /api/map` view — the same "public info anyway" resolution `ScoutDetectedReportBody`
 * established for §8, generalized here for §15's contingent-origin breakdowns: `defense`'s
 * `stationedLosses`, `starvation`'s `killedStationed`, and `supportLoss`'s `hostSettlementId`.
 * `GET /api/map` lists every settlement in the world, unfiltered (`MapService.getMapView`), so
 * this never needs a second, ownership-scoped lookup regardless of whose settlement it is.
 */
export function resolveSettlementLocation(
  mapView: MapView | undefined,
  settlementId: string | null | undefined,
): ResolvedSettlementLocation {
  if (!settlementId) {
    return UNRESOLVED;
  }
  const settlement = mapView?.settlements.find((s) => s.id === settlementId);
  if (!settlement) {
    return UNRESOLVED;
  }
  return {
    name: settlement.name,
    ownerName: settlement.ownerName,
    x: settlement.x,
    y: settlement.y,
  };
}
