import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import { fetchMarketExchanges } from '../api/endpoints';
import type { MarketExchangeView } from '../api/types';

export const MARKET_EXCHANGES_QUERY_KEY = ['market', 'exchanges'] as const;

/**
 * The caller's own in-progress exchanges (§14, M3e.6) — a real, reloadable query, replacing
 * the earlier `ExchangeForm`-local-state workaround the brief flagged. A modest `staleTime`
 * mirrors `useMarketOffersQuery`'s own rationale: a successful `startExchange` and the
 * countdown's own `useRefetchOnExpiry` both explicitly invalidate this key, so polling on top
 * of that would be redundant.
 *
 * Cached as a plain `MarketExchangeView[]`, not the wire's `{exchanges, serverTime}` envelope
 * — `useRefetchOnExpiry`'s shared contract reads the query cache directly as a `T[]`
 * (bypassing `select`, same as `useMarketOffersQuery`'s own board array), so the wrapper is
 * unwrapped here in `queryFn`, the identical adaptation `useIncomingQuery` makes for the same
 * reason. Unlike that view, `MarketExchangeView` already carries its own per-item
 * `serverTime` (`toMarketExchangeView` sets it on every entry, not once at the top), so
 * nothing needs folding onto each row here.
 */
const MARKET_EXCHANGES_STALE_TIME_MS = 30_000;

export function useMarketExchangesQuery(): UseQueryResult<MarketExchangeView[]> {
  return useQuery({
    queryKey: MARKET_EXCHANGES_QUERY_KEY,
    queryFn: async ({ signal }) => {
      const view = await fetchMarketExchanges(signal);
      return view.exchanges;
    },
    staleTime: MARKET_EXCHANGES_STALE_TIME_MS,
  });
}
