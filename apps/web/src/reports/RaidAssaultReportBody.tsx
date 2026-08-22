import type { ReactElement } from 'react';
import type { BuildingType } from '@last-signal/game-core';
import { RESOURCE_KINDS, floorForDisplay } from '@last-signal/game-core';
import { useTranslation } from 'react-i18next';

import { PlainUnitEntryList, UnitEntryList } from './UnitEntryList';
import type { RaidAssaultPayload } from './reportPayload';
import { isRaidAssaultTargetNotFound } from './reportPayload';

interface RaidAssaultReportBodyProps {
  payload: RaidAssaultPayload;
  /** The report's own `type` — `'raid'` or `'assault'`. Passed separately rather than read off
   * `payload.kind`, because `payload.kind` only exists on the battle variant: the
   * target-not-found turn-around still needs to title itself correctly (§9), and the report's
   * own `type` is the one thing both variants share (`ReportView.type`). */
  type: 'raid' | 'assault';
}

const RU_LOCALE = 'ru-RU';

/**
 * The attacker's own `raid`/`assault` report (§5/§6/§7/§9/§15): both armies, the defender's
 * total losses, the target's wall level (before/after when a siege pass ran), loot taken —
 * and, once the army's own return leg lands, what actually made it home.
 *
 * **The loot two-stage rule, rendered carefully (§6).** `payload.loot` (taken at arrival) is
 * always present the moment this report exists; `payload.lootDelivered`/`payload.lootLost`
 * only exist once the return leg has actually credited/clamped them at home. A report opened
 * while the army is still marching back must not show a delivered/lost section at all — not
 * even one full of zeros, which would read as "arrived home with nothing" rather than the true
 * "hasn't arrived yet" — so presence, not a numeric comparison, gates that section.
 */
export function RaidAssaultReportBody({ payload, type }: RaidAssaultReportBodyProps): ReactElement {
  const { t } = useTranslation('reports');
  const { t: tBuildings } = useTranslation('buildings');
  const { t: tResources } = useTranslation('resources');

  const title = t(
    type === 'assault' ? 'detail.raidAssault.titleAssault' : 'detail.raidAssault.titleRaid',
  );

  if (isRaidAssaultTargetNotFound(payload)) {
    return (
      <div className="report-detail__body">
        <h3 className="screen__subtitle">{title}</h3>
        <p className="tile-sheet__row">{t('target', payload.target)}</p>
        <p className="tile-sheet__note">{t('detail.raidAssault.targetNotFound')}</p>
      </div>
    );
  }

  const hasSiege = payload.wallLevelBefore !== undefined && payload.wallLevelAfter !== undefined;
  const siegeTargetIsBuilding = hasSiege && payload.siegeTarget !== 'wall';
  const anyLootTaken = RESOURCE_KINDS.some((kind) => payload.loot[kind] > 0);
  const hasReturnLeg = payload.lootDelivered !== undefined && payload.lootLost !== undefined;
  const anyLootLost = hasReturnLeg && RESOURCE_KINDS.some((kind) => payload.lootLost![kind] > 0);

  return (
    <div className="report-detail__body">
      <h3 className="screen__subtitle">{title}</h3>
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

      <p className="tile-sheet__row">{t('detail.raidAssault.defenderLossesTitle')}</p>
      {payload.defenderLosses.length > 0 ? (
        <PlainUnitEntryList entries={payload.defenderLosses} />
      ) : (
        <p className="tile-sheet__note">{t('detail.raidAssault.noDefenderLosses')}</p>
      )}

      {hasSiege ? (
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
      ) : (
        <p className="tile-sheet__row">
          {t('detail.raidAssault.wallLevel', { level: payload.defenderWallLevel })}
        </p>
      )}

      <div className="report-detail__intel">
        <h4 className="screen__subtitle">{t('detail.raidAssault.lootTitle')}</h4>
        <p className="tile-sheet__row">
          {t('detail.raidAssault.lootCapacity', {
            capacity: floorForDisplay(payload.lootCapacity).toLocaleString(RU_LOCALE),
          })}
        </p>
        <ul className="report-detail__resources">
          {RESOURCE_KINDS.map((kind) => (
            <li key={kind}>
              {tResources(kind)}: {floorForDisplay(payload.loot[kind]).toLocaleString(RU_LOCALE)}
            </li>
          ))}
        </ul>
        {payload.lootCapacityBound && (
          <p className="tile-sheet__note">{t('detail.raidAssault.lootCapacityBound')}</p>
        )}
        {payload.hiddenCacheProtection > 0 && (
          <p className="tile-sheet__note">
            {t('detail.raidAssault.hiddenCacheProtection', {
              amount: floorForDisplay(payload.hiddenCacheProtection).toLocaleString(RU_LOCALE),
            })}
          </p>
        )}

        {hasReturnLeg ? (
          <>
            <p className="tile-sheet__row">{t('detail.raidAssault.lootDeliveredTitle')}</p>
            <ul className="report-detail__resources">
              {RESOURCE_KINDS.map((kind) => (
                <li key={kind}>
                  {tResources(kind)}:{' '}
                  {floorForDisplay(payload.lootDelivered![kind]).toLocaleString(RU_LOCALE)}
                </li>
              ))}
            </ul>
            {anyLootLost ? (
              <ul className="report-detail__resources">
                {RESOURCE_KINDS.filter((kind) => payload.lootLost![kind] > 0).map((kind) => (
                  <li key={kind}>
                    {tResources(kind)}:{' '}
                    {floorForDisplay(payload.lootLost![kind]).toLocaleString(RU_LOCALE)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="tile-sheet__note">{t('detail.raidAssault.noLootLost')}</p>
            )}
          </>
        ) : (
          anyLootTaken && <p className="tile-sheet__note">{t('detail.raidAssault.lootPending')}</p>
        )}
      </div>
    </div>
  );
}
