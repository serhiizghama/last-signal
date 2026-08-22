import type { GameConfig } from '@last-signal/game-core';
import { settlementsAllowed } from '@last-signal/game-core';

export type SettleBlockReason =
  | { kind: 'settlementCapReached' }
  | { kind: 'influenceNotReached'; current: number; threshold: number }
  | { kind: 'notEnoughSettlers'; required: number; available: number };

export interface SettleEligibility {
  canFound: boolean;
  block?: SettleBlockReason;
}

/**
 * Whether — and why not — the account can found a new settlement right now (§13/§17, M3e.6):
 * "Influence has reached the next threshold (`settlementsAllowed` vs the account's current
 * settlement count) and the settlement has at least `config.settle.settlersRequired` Settlers
 * at home." Both gates are real, orthogonal, and reported separately — never a single generic
 * "can't found yet" — plus a third case the brief's own two-gate description folds into the
 * first but this codebase's tests want distinguished: the account has already hit
 * `config.influence.maxSettlements`, where no amount of further Influence would ever help
 * (`InfluencePanel`'s own pre-M3e.6 `atCap` case, made into its own block reason here rather
 * than a generic "not enough Influence" the player could misread as "almost there").
 *
 * `totalInfluence`/`settlementCount` must be the ACCOUNT's totals across every settlement it
 * owns, not one settlement's own `SettlementStateView.influence` — `calcInfluence` is a sum
 * over every settlement's buildings (M1 §7), and `MovementsService.sendMovement`'s own real
 * gate check (§13, "checked twice") sums across `accountModel`'s full settlement list, not one
 * document's view. `SettlementGate` computes both from the already-loaded settlement list
 * before this function is called — see its own comment for why the per-settlement wire view
 * cannot be reused for this purpose in a multi-settlement account.
 */
export function computeSettleEligibility(
  config: GameConfig,
  totalInfluence: number,
  settlementCount: number,
  settlersAtHome: number,
): SettleEligibility {
  if (settlementCount >= config.influence.maxSettlements) {
    return { canFound: false, block: { kind: 'settlementCapReached' } };
  }

  const allowed = settlementsAllowed(config, totalInfluence);
  if (allowed <= settlementCount) {
    // The threshold that unlocks the (settlementCount + 1)-th settlement — a plain config
    // array lookup, not a re-derived formula (the same style `InfluencePanel` already used
    // pre-M3e.6 for its own "next threshold" display). Safe: `settlementCount` is strictly
    // below `maxSettlements` here (the cap branch above already returned otherwise), and
    // `settlementThresholds` has exactly `maxSettlements - 1` entries.
    const threshold = config.influence.settlementThresholds[settlementCount - 1];
    return {
      canFound: false,
      block: { kind: 'influenceNotReached', current: totalInfluence, threshold: threshold ?? 0 },
    };
  }

  if (settlersAtHome < config.settle.settlersRequired) {
    return {
      canFound: false,
      block: {
        kind: 'notEnoughSettlers',
        required: config.settle.settlersRequired,
        available: settlersAtHome,
      },
    };
  }

  return { canFound: true };
}
