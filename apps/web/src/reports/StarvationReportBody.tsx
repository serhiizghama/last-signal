import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';

import { useMapQuery } from '../map/useMapQuery';
import { formatReportTime } from './formatReportTime';
import { resolveSettlementLocation } from './resolveSettlementLocation';
import { PlainUnitEntryList } from './UnitEntryList';
import type { StarvationPayload } from './reportPayload';
import { isStarvationSupporterPayload } from './reportPayload';

interface StarvationReportBodyProps {
  payload: StarvationPayload;
}

/**
 * A `starvation` report (§4/§15): units lost, per type, to an hourly starvation tick. Two
 * variants share this `type`, addressed to different recipients — distinguished by
 * `fromSettlementId` (only ever present on a supporter's own report, never on the settlement
 * owner's): the owner sees their own home losses plus a per-contingent breakdown of any guest
 * losses (§4: "guests first"); a supporter sees only their own contingent's losses, named by
 * the host settlement they were stationed at — the same "their own contingent's losses only"
 * rule `supportLoss` already follows for battle casualties.
 */
export function StarvationReportBody({ payload }: StarvationReportBodyProps): ReactElement {
  const { t } = useTranslation('reports');
  const { t: tMilitary } = useTranslation('military');
  const mapQuery = useMapQuery();
  const unknown = t('unknown');

  if (isStarvationSupporterPayload(payload)) {
    const host = resolveSettlementLocation(mapQuery.data, payload.settlementId);
    return (
      <div className="report-detail__body">
        <h3 className="screen__subtitle">{t('detail.starvation.title')}</h3>
        <p className="tile-sheet__row">
          {t('detail.starvation.supporterBody', {
            settlement: host.name ?? unknown,
            time: formatReportTime(payload.at),
          })}
        </p>
        <PlainUnitEntryList entries={payload.killedTroops} />
      </div>
    );
  }

  return (
    <div className="report-detail__body">
      <h3 className="screen__subtitle">{t('detail.starvation.title')}</h3>
      <p className="tile-sheet__row">
        {t('detail.starvation.ownerBody', { time: formatReportTime(payload.at) })}
      </p>
      {payload.killedTroops.length > 0 ? (
        <PlainUnitEntryList entries={payload.killedTroops} />
      ) : (
        <p className="tile-sheet__note">{t('detail.starvation.noOwnLosses')}</p>
      )}

      {payload.killedStationed.length > 0 && (
        <div className="report-detail__intel">
          <h4 className="screen__subtitle">{t('detail.starvation.stationedTitle')}</h4>
          <ul className="report-detail__units">
            {payload.killedStationed.map((contingent, index) => {
              const origin = resolveSettlementLocation(mapQuery.data, contingent.fromSettlementId);
              return (
                <li key={`${contingent.ownerAccountId ?? 'unknown'}-${index}`}>
                  <p className="tile-sheet__row">
                    {tMilitary('overview.contingentOwner', { name: origin.ownerName ?? unknown })}
                  </p>
                  <PlainUnitEntryList entries={contingent.troops} />
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
