import type { ReactElement } from 'react';
import { floorForDisplay } from '@last-signal/game-core';
import { useTranslation } from 'react-i18next';

import { PlainUnitEntryList, UnitEntryList } from './UnitEntryList';
import type { OasisRaidPayload } from './reportPayload';
import { isOasisRaidTargetNotFound } from './reportPayload';

interface OasisRaidReportBodyProps {
  payload: OasisRaidPayload;
}

const RU_LOCALE = 'ru-RU';

/**
 * The attacker's `oasisRaid` report (§10/§15) — the oasis-target sibling of
 * `RaidAssaultReportBody`, thinned exactly the way `OasisBattleArrivalResolver` thins the
 * battle itself: one undifferentiated garrison (`defendersMet`) instead of a home/stationed
 * split, Food-only loot (`foodTaken`) instead of a four-resource bag, no wall, no siege. Loot
 * still arrives in two stages (§6) — `lootDelivered`/`lootLost` only exist once the army's own
 * return leg has landed — so the same presence-gated rendering `RaidAssaultReportBody` uses
 * applies here verbatim; see that component's own comment for why a missing pair is never
 * shown as zero.
 */
export function OasisRaidReportBody({ payload }: OasisRaidReportBodyProps): ReactElement {
  const { t } = useTranslation('reports');

  if (isOasisRaidTargetNotFound(payload)) {
    return (
      <div className="report-detail__body">
        <h3 className="screen__subtitle">{t('detail.oasisRaid.title')}</h3>
        <p className="tile-sheet__row">{t('target', payload.target)}</p>
        <p className="tile-sheet__note">{t('detail.oasisRaid.targetNotFound')}</p>
      </div>
    );
  }

  const hasReturnLeg = payload.lootDelivered !== undefined && payload.lootLost !== undefined;

  return (
    <div className="report-detail__body">
      <h3 className="screen__subtitle">{t('detail.oasisRaid.title')}</h3>
      <p className="tile-sheet__row">{t('target', payload.target)}</p>
      <p className="tile-sheet__note">
        {t(
          payload.attackerPrevailed
            ? 'detail.raidAssault.prevailed'
            : 'detail.raidAssault.repelled',
        )}
      </p>

      <p className="tile-sheet__row">{t('detail.raidAssault.yourArmyTitle')}</p>
      <UnitEntryList entries={payload.attacker.sent} labelKey="detail.scout.sentLabel" />
      <UnitEntryList entries={payload.attacker.survivors} labelKey="detail.scout.survivorsLabel" />
      {payload.attacker.losses.length > 0 ? (
        <UnitEntryList entries={payload.attacker.losses} labelKey="detail.scout.lossesLabel" />
      ) : (
        <p className="tile-sheet__note">{t('detail.scout.noLosses')}</p>
      )}

      <p className="tile-sheet__row">{t('detail.oasisRaid.defendersMetTitle')}</p>
      <PlainUnitEntryList entries={payload.defendersMet} />
      {payload.defenderLosses.length > 0 && (
        <>
          <p className="tile-sheet__row">{t('detail.raidAssault.defenderLossesTitle')}</p>
          <PlainUnitEntryList entries={payload.defenderLosses} />
        </>
      )}

      <div className="report-detail__intel">
        <h4 className="screen__subtitle">{t('detail.raidAssault.lootTitle')}</h4>
        <p className="tile-sheet__row">
          {t('detail.oasisRaid.foodTaken', {
            amount: floorForDisplay(payload.foodTaken).toLocaleString(RU_LOCALE),
          })}
        </p>
        {payload.lootCapacityBound && (
          <p className="tile-sheet__note">{t('detail.raidAssault.lootCapacityBound')}</p>
        )}

        {hasReturnLeg ? (
          <>
            <p className="tile-sheet__row">
              {t('detail.oasisRaid.foodDelivered', {
                amount: floorForDisplay(payload.lootDelivered!.food).toLocaleString(RU_LOCALE),
              })}
            </p>
            {payload.lootLost!.food > 0 ? (
              <p className="tile-sheet__row">
                {t('detail.oasisRaid.foodLost', {
                  amount: floorForDisplay(payload.lootLost!.food).toLocaleString(RU_LOCALE),
                })}
              </p>
            ) : (
              <p className="tile-sheet__note">{t('detail.raidAssault.noLootLost')}</p>
            )}
          </>
        ) : (
          payload.foodTaken > 0 && (
            <p className="tile-sheet__note">{t('detail.raidAssault.lootPending')}</p>
          )
        )}
      </div>
    </div>
  );
}
