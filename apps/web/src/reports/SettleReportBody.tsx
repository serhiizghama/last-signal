import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';

import { useMapQuery } from '../map/useMapQuery';
import { resolveSettlementLocation } from './resolveSettlementLocation';
import type { SettleFailureReason, SettlePayload } from './reportPayload';

interface SettleReportBodyProps {
  payload: SettlePayload;
}

/**
 * A literal lookup, not a templated `t(`detail.settle.reason.${reason}`)` — this project's
 * `t()` is typed against the actual RU resource shape (`i18next.d.ts`), so a dynamically built
 * key string would widen to plain `string` and fail that compile-time check. Same convention
 * `ReportsList.tsx`'s own `REPORT_TYPE_LABEL_KEY` uses for the identical reason.
 */
const REASON_KEY: Record<
  SettleFailureReason,
  | 'detail.settle.reason.tileOccupied'
  | 'detail.settle.reason.tileNotSettleable'
  | 'detail.settle.reason.settlementLimitReached'
> = {
  tileOccupied: 'detail.settle.reason.tileOccupied',
  tileNotSettleable: 'detail.settle.reason.tileNotSettleable',
  settlementLimitReached: 'detail.settle.reason.settlementLimitReached',
};

/**
 * A `settle` report (§13/§15): "founded (with the new settlement id) or the failure reason".
 * `payload.founded` is a real discriminant present on both variants (`SettleArrivalResolver`
 * always sets it), so this narrows on it directly with no type-guard helper. Each failure
 * `reason` gets its own distinct Russian sentence — never a generic "founding failed" line —
 * since the three checks that can fail (§13) mean genuinely different things to the player: a
 * lost race, a tile that stopped qualifying, or an Influence threshold the account no longer
 * clears.
 */
export function SettleReportBody({ payload }: SettleReportBodyProps): ReactElement {
  const { t } = useTranslation('reports');
  const mapQuery = useMapQuery();

  if (payload.founded) {
    // The new settlement is already public map data the instant it exists (§5/M2a.6) — named
    // here via the same map-view resolution `ScoutDetectedReportBody` established, falling
    // back to the bare coordinates (still genuinely useful — that's where it is) rather than an
    // "unknown" placeholder when the cached map view hasn't picked it up yet.
    const founded = resolveSettlementLocation(mapQuery.data, payload.newSettlementId);
    return (
      <div className="report-detail__body">
        <h3 className="screen__subtitle">{t('detail.settle.title')}</h3>
        <p className="tile-sheet__note">
          {founded.name
            ? t('detail.settle.foundedNamed', { name: founded.name, ...payload.target })
            : t('detail.settle.founded', payload.target)}
        </p>
      </div>
    );
  }

  return (
    <div className="report-detail__body">
      <h3 className="screen__subtitle">{t('detail.settle.title')}</h3>
      <p className="tile-sheet__row">{t('target', payload.target)}</p>
      <p className="tile-sheet__note">{t('detail.settle.failed')}</p>
      <p className="tile-sheet__note">{t(REASON_KEY[payload.reason])}</p>
    </div>
  );
}
