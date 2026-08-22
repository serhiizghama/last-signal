import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';

import { useMapQuery } from '../map/useMapQuery';
import { formatReportTime } from './formatReportTime';
import { resolveSettlementLocation } from './resolveSettlementLocation';
import { PlainUnitEntryList } from './UnitEntryList';
import type { SupportLossPayload } from './reportPayload';

interface SupportLossReportBodyProps {
  payload: SupportLossPayload;
}

/**
 * A `supportLoss` report (§8/§15): a supporter's own stationed contingent took casualties in a
 * battle fought at someone else's settlement. "Their own contingent's losses only" — no host
 * losses, no battle internals, the leanest of the eleven report bodies. The host settlement is
 * named via the public map data, the same resolution `ScoutDetectedReportBody` established.
 */
export function SupportLossReportBody({ payload }: SupportLossReportBodyProps): ReactElement {
  const { t } = useTranslation('reports');
  const mapQuery = useMapQuery();

  const host = resolveSettlementLocation(mapQuery.data, payload.hostSettlementId);
  const unknown = t('unknown');

  return (
    <div className="report-detail__body">
      <h3 className="screen__subtitle">{t('detail.supportLoss.title')}</h3>
      <p className="tile-sheet__row">
        {t('detail.supportLoss.body', {
          settlement: host.name ?? unknown,
          time: formatReportTime(payload.at),
        })}
      </p>
      <PlainUnitEntryList entries={payload.losses} />
    </div>
  );
}
