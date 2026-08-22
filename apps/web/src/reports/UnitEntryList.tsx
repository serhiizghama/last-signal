import type { ReactElement } from 'react';
import type { UnitType } from '@last-signal/game-core';
import { useTranslation } from 'react-i18next';

import type { MovementUnitEntry } from '../api/types';

/**
 * Shared unit-count list rendering for the M3e.5 report bodies (`raid`/`assault`/`defense`/
 * `supportLoss`/`oasisRaid`/`starvation`) — the exact `{{name}} ×{{count}}` shape
 * `ScoutReportBody`'s own private `UnitEntryList`/`PlainUnitEntryList` established (M2c.3),
 * pulled into its own module here because M3e.5 needs it in six more files rather than one.
 * `ScoutReportBody` deliberately keeps its own original copy untouched — migrating a working,
 * already-tested M2 file wasn't worth the churn for this step.
 */
export function UnitEntryList({
  entries,
  labelKey,
}: {
  entries: readonly MovementUnitEntry[];
  labelKey: 'detail.scout.sentLabel' | 'detail.scout.survivorsLabel' | 'detail.scout.lossesLabel';
}): ReactElement {
  const { t } = useTranslation('reports');
  const { t: tUnits } = useTranslation('units');
  return (
    <ul className="report-detail__units">
      {entries.map((entry) => (
        <li key={entry.unitType}>
          {t(labelKey, { name: tUnits(`${entry.unitType as UnitType}.name`), count: entry.count })}
        </li>
      ))}
    </ul>
  );
}

/** Plain `{{name}} ×{{count}}` entries, no verb prefix — for lists whose own heading already gives the context a verb prefix would otherwise redundantly repeat. */
export function PlainUnitEntryList({
  entries,
}: {
  entries: readonly MovementUnitEntry[];
}): ReactElement {
  const { t } = useTranslation('reports');
  const { t: tUnits } = useTranslation('units');
  return (
    <ul className="report-detail__units">
      {entries.map((entry) => (
        <li key={entry.unitType}>
          {t('detail.scout.troopsEntry', {
            name: tUnits(`${entry.unitType as UnitType}.name`),
            count: entry.count,
          })}
        </li>
      ))}
    </ul>
  );
}
