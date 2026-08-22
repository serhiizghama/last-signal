import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import { fetchMarketOffers } from '../api/endpoints';
import type { TradeOfferBoardView } from '../api/types';

export const MARKET_OFFERS_QUERY_KEY = ['market', 'offers'] as const;

/**
 * The offer board (§14, M3e.6): every open offer, newest first, flagged by the caller's own
 * ownership. A modest `staleTime` mirrors `useIncomingQuery`/`useMovementsQuery`'s own
 * rationale — `OfferBoard` explicitly invalidates this key after every create/cancel/accept
 * mutation succeeds, so polling on top of that would be redundant; it just needs to stay
 * reasonably fresh across ordinary tab switches for offers OTHER accounts posted or accepted.
 */
const MARKET_OFFERS_STALE_TIME_MS = 30_000;

export function useMarketOffersQuery(): UseQueryResult<TradeOfferBoardView> {
  return useQuery({
    queryKey: MARKET_OFFERS_QUERY_KEY,
    queryFn: ({ signal }) => fetchMarketOffers(signal),
    staleTime: MARKET_OFFERS_STALE_TIME_MS,
  });
}
