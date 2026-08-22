import type { ReactElement } from 'react';
import type { BuildingType } from '@last-signal/game-core';
import { RESOURCE_KINDS, floorForDisplay } from '@last-signal/game-core';
import { useTranslation } from 'react-i18next';

import type { BuildingDestroyedPayload } from './reportPayload';

interface BuildingDestroyedReportBodyProps {
  payload: BuildingDestroyedPayload;
}

const RU_LOCALE = 'ru-RU';

/**
 * A `buildingDestroyed` report (§7/§15): written to the defender only when a siege pass
 * actually changed a level — the wall, the named target, or (in the ordinary case) both, since
 * §7 breaches the wall first and only spends leftover points on the named target once it's
 * down. `siegeTarget` doubles as `'wall'`'s own building-namespace key (the Wall building is
 * itself a real `BuildingType`, §7), so the wall's own before/after is rendered the same way
 * as any other building's, not as a special case — the only asymmetry is that a *second*,
 * distinct target line only makes sense when the named target isn't the wall itself.
 */
export function BuildingDestroyedReportBody({
  payload,
}: BuildingDestroyedReportBodyProps): ReactElement {
  const { t } = useTranslation('reports');
  const { t: tBuildings } = useTranslation('buildings');
  const { t: tResources } = useTranslation('resources');

  const wallChanged = payload.wallLevelBefore !== payload.wallLevelAfter;
  const targetIsBuilding = payload.siegeTarget !== 'wall';
  const targetChanged = targetIsBuilding && payload.targetLevelBefore !== payload.targetLevelAfter;
  const anyClamped = RESOURCE_KINDS.some((kind) => payload.storageClamped[kind] > 0);

  return (
    <div className="report-detail__body">
      <h3 className="screen__subtitle">{t('detail.buildingDestroyed.title')}</h3>

      {wallChanged && (
        <p className="tile-sheet__row">
          {t('detail.raidAssault.siegeTargetChange', {
            name: tBuildings('wall.name'),
            before: payload.wallLevelBefore,
            after: payload.wallLevelAfter,
          })}
        </p>
      )}
      {targetChanged && (
        <p className="tile-sheet__row">
          {t('detail.raidAssault.siegeTargetChange', {
            name: tBuildings(`${payload.siegeTarget as BuildingType}.name`),
            before: payload.targetLevelBefore,
            after: payload.targetLevelAfter,
          })}
        </p>
      )}

      <div className="report-detail__intel">
        <h4 className="screen__subtitle">{t('detail.buildingDestroyed.storageTitle')}</h4>
        {anyClamped ? (
          <ul className="report-detail__resources">
            {RESOURCE_KINDS.filter((kind) => payload.storageClamped[kind] > 0).map((kind) => (
              <li key={kind}>
                {tResources(kind)}:{' '}
                {floorForDisplay(payload.storageClamped[kind]).toLocaleString(RU_LOCALE)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="tile-sheet__note">{t('detail.buildingDestroyed.noStorageLoss')}</p>
        )}
      </div>
    </div>
  );
}
