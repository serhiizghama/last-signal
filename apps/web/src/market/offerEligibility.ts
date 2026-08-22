import type {
  Faction,
  GameConfig,
  OfferSide,
  ResourceKind,
  Resources,
} from '@last-signal/game-core';
import {
  canAfford,
  emptyResources,
  isOfferRatioLegal,
  weightedResourceValue,
} from '@last-signal/game-core';

export type OfferBlockReason =
  | { kind: 'noMarket' }
  | { kind: 'noFaction' }
  | { kind: 'sameResource' }
  | { kind: 'invalidAmount'; side: 'give' | 'want' }
  | { kind: 'ratioOutOfRange'; giveValue: number; wantValue: number; maxOfferRatio: number }
  | { kind: 'insufficientResources'; resource: ResourceKind; required: number; available: number };

/**
 * Whether — and why not — `give`/`want` can be posted as an offer right now, mirroring
 * `MarketService.createOffer`'s own validation pipeline (§14) in the SAME order: a built
 * Market, a faction, the two sides naming different resources, positive-integer amounts, the
 * ratio cap (`isOfferRatioLegal`, never re-derived), and affordability of `give` last — the
 * same "affordability last, since it's the only check the player can't fix except by changing
 * numbers already validated above" convention every command DTO in this codebase follows.
 *
 * **`unknownResource` has no branch here.** `CreateOfferForm`'s resource pickers are `<select>`
 * elements bound to `RESOURCE_KINDS`, so an unrecognised resource string can never reach this
 * function through the actual UI — structurally unreachable, the same reasoning M3e.2 recorded
 * for `wrongFaction` on the (pre-filtered) Units tab roster. It is still a real server
 * rejection and is still covered by reusing `errors.market.unknownResource` verbatim if it
 * were ever to surface from a stale response.
 */
export function computeOfferBlockReason(
  config: GameConfig,
  marketLevel: number,
  faction: Faction | undefined,
  available: Resources,
  give: OfferSide,
  want: OfferSide,
): OfferBlockReason | undefined {
  if (marketLevel < 1) {
    return { kind: 'noMarket' };
  }
  if (!faction) {
    return { kind: 'noFaction' };
  }
  if (give.resource === want.resource) {
    return { kind: 'sameResource' };
  }
  if (!Number.isInteger(give.amount) || give.amount <= 0) {
    return { kind: 'invalidAmount', side: 'give' };
  }
  if (!Number.isInteger(want.amount) || want.amount <= 0) {
    return { kind: 'invalidAmount', side: 'want' };
  }
  if (!isOfferRatioLegal(config, give, want)) {
    return {
      kind: 'ratioOutOfRange',
      giveValue: weightedResourceValue(config, give.resource, give.amount),
      wantValue: weightedResourceValue(config, want.resource, want.amount),
      maxOfferRatio: config.market.maxOfferRatio,
    };
  }

  const cost = emptyResources();
  cost[give.resource] = give.amount;
  if (!canAfford(available, cost)) {
    return {
      kind: 'insufficientResources',
      resource: give.resource,
      required: give.amount,
      available: available[give.resource],
    };
  }

  return undefined;
}
