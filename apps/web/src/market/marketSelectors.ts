import type { Faction, GameConfig, OfferSide, ResourceKind } from '@last-signal/game-core';
import { canAfford, emptyResources, merchantsNeededFor } from '@last-signal/game-core';

import type { SettlementStateView } from '../api/types';

/**
 * Free merchants at `settlement` right now (§14, M3e.6). Deliberately not a `game-core`
 * formula, same reasoning `SettlementStateView.merchantsBusy`'s own comment records
 * server-side: it is a plain subtraction of two numbers the server already derived
 * (`merchantsTotal` from `merchantsFromMarketLevel`, `merchantsBusy` the raw occupied count),
 * not a hidden game-balance rule this client would otherwise be duplicating.
 */
export function freeMerchants(settlement: SettlementStateView): number {
  return settlement.merchantsTotal - settlement.merchantsBusy;
}

export type AcceptBlockReason =
  | { kind: 'noFaction' }
  | { kind: 'insufficientResources'; resource: ResourceKind; required: number; available: number }
  | { kind: 'notEnoughMerchants'; required: number; available: number };

/**
 * Why (if at all) the caller cannot accept `offer` from `settlement` right now — mirrors
 * `MarketService.acceptOffer`'s own ACCEPTER-side checks, in the same order (faction, then
 * affordability of `want`, then this settlement's own free merchants against
 * `merchantsNeededFor`). `ownOffer` needs no branch here: the board never renders an Accept
 * button on the caller's own offer at all (`OfferBoard`'s own convention, mirroring
 * `TileInfoSheet`'s "never merely disable an illegal option, don't offer it at all"), so it is
 * structurally unreachable through this form — exactly like `unknownResource` for
 * `computeOfferBlockReason`.
 *
 * **What this can never check:** the OFFERER's own free merchants (`offer.merchantsNeeded`
 * against a settlement this account cannot read) — the board carries no such field (§14: an
 * offer's board entry exposes origin coordinates and an owner name, not their merchant
 * accounting). A rejection on that side surfaces the server's own
 * `errors.market.notEnoughMerchants` key verbatim, same convention as every other
 * cannot-precompute-it-client-side gate in this codebase.
 */
export function computeAcceptBlockReason(
  config: GameConfig,
  faction: Faction | undefined,
  settlement: SettlementStateView,
  want: OfferSide,
): AcceptBlockReason | undefined {
  if (!faction) {
    return { kind: 'noFaction' };
  }

  const cost = emptyResources();
  cost[want.resource] = want.amount;
  if (!canAfford(settlement.resources.values, cost)) {
    return {
      kind: 'insufficientResources',
      resource: want.resource,
      required: want.amount,
      available: settlement.resources.values[want.resource],
    };
  }

  const needed = merchantsNeededFor(config, faction, want.amount);
  const free = freeMerchants(settlement);
  if (free < needed) {
    return { kind: 'notEnoughMerchants', required: needed, available: free };
  }

  return undefined;
}
