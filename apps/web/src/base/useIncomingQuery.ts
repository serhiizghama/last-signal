import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import { fetchIncomingMovements } from '../api/endpoints';
import type { IncomingMovementView } from '../api/types';

export const INCOMING_QUERY_KEY = ['movements', 'incoming'] as const;

/**
 * The wire `IncomingMovementView` (`api/types.ts`) has no `serverTime` of its own — the server
 * puts it once, at the top of `IncomingMovementsView`, not per-item (unlike `MovementView`,
 * which already carries `serverTime` on every entry). `useRefetchOnExpiry`'s shared contract
 * is "the query CACHE is a plain `T[]`" (it calls `queryClient.getQueryData<T[]>(queryKey)`
 * directly, bypassing any `select`), so this hook folds the top-level `serverTime` onto every
 * row before it's cached — the one adaptation needed to reuse that hook unchanged rather than
 * widening its contract for one caller.
 */
export interface IncomingMovementRow extends IncomingMovementView {
  serverTime: number;
}

/**
 * `GET /api/movements/incoming` (M3c.8/M3e.4, §12): everything currently inbound to any of the
 * caller's own settlements, at whatever detail their own Radio Tower unlocks. A modest
 * `staleTime` mirrors `useMovementsQuery`'s own rationale — the panel's live countdowns tick
 * independent of refetching (`useCountdown`), and `IncomingPanel` explicitly invalidates this
 * key once a row's countdown reaches zero or `useIncomingRealtime` sees a fresh
 * `incomingAttack` notification, so polling on top of that would be redundant.
 */
const INCOMING_STALE_TIME_MS = 30_000;

export function useIncomingQuery(): UseQueryResult<IncomingMovementRow[]> {
  return useQuery({
    queryKey: INCOMING_QUERY_KEY,
    queryFn: async ({ signal }) => {
      const view = await fetchIncomingMovements(signal);
      return view.movements.map((movement) => ({ ...movement, serverTime: view.serverTime }));
    },
    staleTime: INCOMING_STALE_TIME_MS,
  });
}
