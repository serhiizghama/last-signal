import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import { fetchStationedContingents } from '../api/endpoints';
import type { StationedContingentsView } from '../api/types';

export const STATIONED_QUERY_KEY = ['movements', 'stationed'] as const;

const STATIONED_STALE_TIME_MS = 30_000;

/**
 * `GET /api/movements/stationed` (M3e.4, §8): the caller's OWN contingents currently
 * stationed at someone else's settlement, queried live off `Settlement.stationedTroops`.
 * Replaces an earlier client-side derivation from `done` support movements, which could keep
 * offering "recall" on a contingent already recalled or evicted — this endpoint's response
 * simply no longer contains a contingent once it's actually gone, so `MovementsOverlay`
 * invalidates this key on a successful recall (alongside `SETTLEMENTS_MINE_KEY` for the Food
 * effect) and the row disappears by construction rather than by a guess.
 */
export function useStationedQuery(): UseQueryResult<StationedContingentsView> {
  return useQuery({
    queryKey: STATIONED_QUERY_KEY,
    queryFn: ({ signal }) => fetchStationedContingents(signal),
    staleTime: STATIONED_STALE_TIME_MS,
  });
}
