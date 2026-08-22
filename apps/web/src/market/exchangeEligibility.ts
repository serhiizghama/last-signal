import type { Faction, GameConfig, ResourceKind, Resources } from '@last-signal/game-core';
import { canAfford, emptyResources, merchantsNeededFor } from '@last-signal/game-core';

export type ExchangeBlockReason =
  | { kind: 'noMarket' }
  | { kind: 'noFaction' }
  | { kind: 'sameResource' }
  | { kind: 'invalidAmount' }
  | { kind: 'insufficientResources'; resource: ResourceKind; required: number; available: number }
  | { kind: 'notEnoughMerchants'; required: number; available: number };

/**
 * Whether — and why not — the world exchange (§14, M3d.4) can convert `amount` of `from` into
 * `to` right now, mirroring `MarketService.startExchange`'s own pipeline, in the same order: a
 * built Market, a faction, `from !== to`, a positive integer amount, affordability of `from`,
 * then this settlement's own free merchants against `merchantsNeededFor`. `unknownResource` is
 * structurally unreachable here for the identical reason `computeOfferBlockReason` records —
 * `ExchangeForm`'s two resource pickers are `<select>` elements bound to `RESOURCE_KINDS`.
 */
export function computeExchangeBlockReason(
  config: GameConfig,
  marketLevel: number,
  faction: Faction | undefined,
  available: Resources,
  merchantsFree: number,
  from: ResourceKind,
  to: ResourceKind,
  amount: number,
): ExchangeBlockReason | undefined {
  if (marketLevel < 1) {
    return { kind: 'noMarket' };
  }
  if (!faction) {
    return { kind: 'noFaction' };
  }
  if (from === to) {
    return { kind: 'sameResource' };
  }
  if (!Number.isInteger(amount) || amount <= 0) {
    return { kind: 'invalidAmount' };
  }

  const cost = emptyResources();
  cost[from] = amount;
  if (!canAfford(available, cost)) {
    return {
      kind: 'insufficientResources',
      resource: from,
      required: amount,
      available: available[from],
    };
  }

  const needed = merchantsNeededFor(config, faction, amount);
  if (merchantsFree < needed) {
    return { kind: 'notEnoughMerchants', required: needed, available: merchantsFree };
  }

  return undefined;
}
