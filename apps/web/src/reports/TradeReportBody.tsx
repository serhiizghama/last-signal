import type { ReactElement } from 'react';
import { RESOURCE_KINDS, floorForDisplay } from '@last-signal/game-core';
import { useTranslation } from 'react-i18next';

import type { TradePayload } from './reportPayload';

interface TradeReportBodyProps {
  payload: TradePayload;
}

const RU_LOCALE = 'ru-RU';

/**
 * A `trade` report (§14/§15) — jointly written by two independent movements' handlers
 * (`TradeArrivalResolver`/`MovementReturnHandler`, see either's own file comment for the full
 * allocation reasoning) and updated in place as each half of the story lands. Renders
 * **whichever half exists**, never inventing the other: `resourcesDelivered`/`resourcesLost`
 * (or `reason: 'targetNotFound'`) come from the delivery leg's own arrival; `merchantsFreed`
 * comes from this account's own leg's return, independently. Neither implies the other has
 * happened yet.
 */
export function TradeReportBody({ payload }: TradeReportBodyProps): ReactElement {
  const { t } = useTranslation('reports');
  const { t: tResources } = useTranslation('resources');

  const delivered = payload.resourcesDelivered;
  const lost = payload.resourcesLost;
  const anyLost = lost !== undefined && RESOURCE_KINDS.some((kind) => lost[kind] > 0);

  return (
    <div className="report-detail__body">
      <h3 className="screen__subtitle">{t('detail.trade.title')}</h3>

      {delivered ? (
        <div className="report-detail__intel">
          <h4 className="screen__subtitle">{t('detail.trade.deliveredTitle')}</h4>
          <ul className="report-detail__resources">
            {RESOURCE_KINDS.map((kind) => (
              <li key={kind}>
                {tResources(kind)}: {floorForDisplay(delivered[kind]).toLocaleString(RU_LOCALE)}
              </li>
            ))}
          </ul>
          {anyLost ? (
            <ul className="report-detail__resources">
              {RESOURCE_KINDS.filter((kind) => lost![kind] > 0).map((kind) => (
                <li key={kind}>
                  {tResources(kind)}: {floorForDisplay(lost![kind]).toLocaleString(RU_LOCALE)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="tile-sheet__note">{t('detail.trade.noLost')}</p>
          )}
        </div>
      ) : payload.reason === 'targetNotFound' ? (
        <p className="tile-sheet__note">{t('detail.trade.targetNotFound')}</p>
      ) : (
        <p className="tile-sheet__note">{t('detail.trade.pendingDelivery')}</p>
      )}

      <p className="tile-sheet__row">
        {t(
          payload.merchantsFreed ? 'detail.trade.merchantsFreed' : 'detail.trade.merchantsPending',
        )}
      </p>
    </div>
  );
}
