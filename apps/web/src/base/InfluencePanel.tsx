import type { ReactElement } from 'react';
import { DEFAULT_CONFIG, settlementsAllowed } from '@last-signal/game-core';
import { useTranslation } from 'react-i18next';

import type { SettleBlockReason } from './settleEligibility';
import { computeSettleEligibility } from './settleEligibility';

interface InfluencePanelProps {
  /**
   * The ACCOUNT's total Influence across every settlement it owns (`calcInfluence`, summed by
   * the caller — `SettlementGate`'s own comment explains why this cannot be one settlement's
   * own `SettlementStateView.influence`, which under-counts the moment an account owns more
   * than one settlement). Drives BOTH the "X of Y" progress text and `computeSettleEligibility`'s
   * gate — Influence is an account-level threshold (M1 §7, §13), so the per-settlement figure
   * has no meaning for either. An earlier version of this panel kept two separate numbers
   * (the per-settlement one for display, this one for the gate); that let the panel show "45
   * of 90" right next to an enabled Found button for a two-settlement account, which is
   * exactly the kind of contradiction a player reports as a bug — see
   * `apps/server/src/settlements/settlements.view.ts`'s own comment on
   * `SettlementStateView.influence` for the fuller account of why that field can't serve this
   * purpose.
   */
  totalInfluence: number;
  /** How many settlements the account already owns. */
  settlementCount: number;
  /** Settlers physically at THIS settlement right now — a settle convoy departs from here. */
  settlersAtHome: number;
  /** Arms the settle flow (§13/§17, M3e.6): switches to the Map tab with legal tiles marked. */
  onFound: () => void;
}

function useSettleBlockReasonText(block: SettleBlockReason | undefined): string | undefined {
  const { t } = useTranslation('military');
  if (!block) {
    return undefined;
  }
  switch (block.kind) {
    case 'settlementCapReached':
      return t('settle.blockedCap');
    case 'influenceNotReached':
      return t('settle.blockedInfluence', { current: block.current, threshold: block.threshold });
    case 'notEnoughSettlers':
      return t('settle.blockedSettlers', { required: block.required, available: block.available });
  }
}

/**
 * Influence progress (M2 §9's display) plus, since M3e.6, the founding action itself (§13):
 * "the display becomes a button once the threshold and 3 Settlers exist." Both gates
 * (`computeSettleEligibility`) are reported separately when either is missing — never a single
 * generic "can't found yet" — because a player blocked by Influence and a player blocked by
 * Settlers need to do completely different things next. The gate itself stays enforced
 * server-side (§13: "checked twice"); this panel's job is only to not offer a doomed send.
 */
export function InfluencePanel({
  totalInfluence,
  settlementCount,
  settlersAtHome,
  onFound,
}: InfluencePanelProps): ReactElement {
  const { t } = useTranslation();
  const { t: tMilitary } = useTranslation('military');
  const allowed = settlementsAllowed(DEFAULT_CONFIG, totalInfluence);
  const atCap = allowed >= DEFAULT_CONFIG.influence.maxSettlements;
  const nextThreshold = DEFAULT_CONFIG.influence.settlementThresholds.find(
    (threshold) => totalInfluence < threshold,
  );

  const eligibility = computeSettleEligibility(
    DEFAULT_CONFIG,
    totalInfluence,
    settlementCount,
    settlersAtHome,
  );
  const blockText = useSettleBlockReasonText(eligibility.block);

  return (
    <section className="panel influence-panel" aria-label={t('base.influenceTitle')}>
      <h3 className="screen__subtitle">{t('base.influenceTitle')}</h3>
      {atCap || nextThreshold === undefined ? (
        <p className="influence-panel__progress">
          {t('base.influenceCapped', { value: totalInfluence })}
        </p>
      ) : (
        <p className="influence-panel__progress">
          {t('base.influenceProgress', { current: totalInfluence, threshold: nextThreshold })}
        </p>
      )}

      {eligibility.canFound ? (
        <button type="button" className="button button--primary" onClick={onFound}>
          {tMilitary('settle.foundAction')}
        </button>
      ) : (
        blockText && <p className="influence-panel__reason">{blockText}</p>
      )}
    </section>
  );
}
