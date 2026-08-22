import type { ReactElement } from 'react';
import type { BuildingType } from '@last-signal/game-core';
import { RESOURCE_KINDS, floorForDisplay } from '@last-signal/game-core';
import { useTranslation } from 'react-i18next';

import { useMapQuery } from '../map/useMapQuery';
import { resolveSettlementLocation } from './resolveSettlementLocation';
import { PlainUnitEntryList, UnitEntryList } from './UnitEntryList';
import type { DefensePayload } from './reportPayload';

interface DefenseReportBodyProps {
  payload: DefensePayload;
}

const RU_LOCALE = 'ru-RU';

/**
 * The defender's `defense` counter-report (§5/§6/§7/§15): the same battle as the attacker's
 * `raid`/`assault` report, seen from the other side — who attacked, the home garrison's own
 * losses/survivors, which *stationed* (foreign) contingents also took losses (named by owner,
 * §15), what was looted, and the target's wall/siege outcome. Never written for a
 * missing-target turn-around (there is no defender to counter-report to when nobody was home),
 * so unlike `RaidAssaultReportBody`/`OasisRaidReportBody` this is always the one, full shape.
 */
export function DefenseReportBody({ payload }: DefenseReportBodyProps): ReactElement {
  const { t } = useTranslation('reports');
  const { t: tBuildings } = useTranslation('buildings');
  const { t: tResources } = useTranslation('resources');
  const { t: tMilitary } = useTranslation('military');
  const mapQuery = useMapQuery();

  const hasSiege = payload.wallLevelBefore !== undefined && payload.wallLevelAfter !== undefined;
  const siegeTargetIsBuilding = hasSiege && payload.siegeTarget !== 'wall';

  return (
    <div className="report-detail__body">
      <h3 className="screen__subtitle">{t('detail.defense.title')}</h3>
      <p className="tile-sheet__row">{t('target', payload.target)}</p>
      <p className="tile-sheet__note">
        {t(
          payload.attackerPrevailed
            ? 'detail.defense.attackerPrevailed'
            : 'detail.defense.defenderPrevailed',
        )}
      </p>

      <p className="tile-sheet__row">{t('detail.defense.attackerArmyTitle')}</p>
      <PlainUnitEntryList entries={payload.attacker.sent} />
      {payload.attacker.losses.length > 0 && (
        <UnitEntryList entries={payload.attacker.losses} labelKey="detail.scout.lossesLabel" />
      )}

      <p className="tile-sheet__row">{t('detail.defense.homeGarrisonTitle')}</p>
      <UnitEntryList entries={payload.home.survivors} labelKey="detail.scout.survivorsLabel" />
      {payload.home.losses.length > 0 ? (
        <UnitEntryList entries={payload.home.losses} labelKey="detail.scout.lossesLabel" />
      ) : (
        <p className="tile-sheet__note">{t('detail.scout.noLosses')}</p>
      )}

      {payload.stationedLosses.length > 0 && (
        <div className="report-detail__intel">
          <h4 className="screen__subtitle">{t('detail.defense.stationedLossesTitle')}</h4>
          <ul className="report-detail__units">
            {payload.stationedLosses.map((loss, index) => {
              const origin = resolveSettlementLocation(mapQuery.data, loss.fromSettlementId);
              return (
                <li key={`${loss.ownerAccountId ?? 'unknown'}-${index}`}>
                  <p className="tile-sheet__row">
                    {tMilitary('overview.contingentOwner', {
                      name: origin.ownerName ?? t('unknown'),
                    })}
                  </p>
                  <PlainUnitEntryList entries={loss.losses} />
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {hasSiege && (
        <div className="report-detail__intel">
          <h4 className="screen__subtitle">{t('detail.raidAssault.siegeTitle')}</h4>
          <p className="tile-sheet__row">
            {t('detail.raidAssault.siegeWallChange', {
              before: payload.wallLevelBefore,
              after: payload.wallLevelAfter,
            })}
          </p>
          {siegeTargetIsBuilding && (
            <p className="tile-sheet__row">
              {t('detail.raidAssault.siegeTargetChange', {
                name: tBuildings(`${payload.siegeTarget as BuildingType}.name`),
                before: payload.targetLevelBefore,
                after: payload.targetLevelAfter,
              })}
            </p>
          )}
        </div>
      )}

      <div className="report-detail__intel">
        <h4 className="screen__subtitle">{t('detail.defense.lootTakenTitle')}</h4>
        <ul className="report-detail__resources">
          {RESOURCE_KINDS.map((kind) => (
            <li key={kind}>
              {tResources(kind)}:{' '}
              {floorForDisplay(payload.lootTaken[kind]).toLocaleString(RU_LOCALE)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
