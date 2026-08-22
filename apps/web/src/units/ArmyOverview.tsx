import type { ReactElement } from 'react';
import type { UnitType } from '@last-signal/game-core';
import { DEFAULT_CONFIG, calcTroopFoodUpkeepPerHour } from '@last-signal/game-core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { evictContingent } from '../api/endpoints';
import type {
  SettlementStateView,
  SettlementStationedContingentView,
  SettlementTroopView,
} from '../api/types';
import { SETTLEMENTS_MINE_KEY } from '../base/settlementCache';
import { toTroopCounts } from '../base/settlementSelectors';
import { ErrorPanel } from '../components/StatusPanels';

/** The merge key a contingent is identified by everywhere — the host's document, the recall/evict commands, and this component's own "which row is mid-mutation" tracking (mirrors `settlements.util.ts`'s server-side `stationedContingentKey`). */
function contingentKey(
  c: Pick<SettlementStationedContingentView, 'ownerAccountId' | 'fromSettlementId'>,
): string {
  return `${c.ownerAccountId}:${c.fromSettlementId}`;
}

interface TroopGroupListProps {
  troops: readonly SettlementTroopView[];
}

/** A group's unit breakdown — same `.troop-list` markup `HomeTroopsList` (`TrainingSection`) already renders, so home/away/stationed read as one visual family with the rest of the app. */
function TroopGroupList({ troops }: TroopGroupListProps): ReactElement {
  const { t } = useTranslation('military');
  const { t: tUnits } = useTranslation('units');

  if (troops.length === 0) {
    return <p className="screen__description">{t('overview.empty')}</p>;
  }

  return (
    <ul className="troop-list">
      {troops.map((troop) => (
        <li key={troop.unitType} className="troop-list__item">
          <span className="troop-list__name">{tUnits(`${troop.unitType as UnitType}.name`)}</span>
          <span className="troop-list__count">{troop.count.toLocaleString('ru-RU')}</span>
        </li>
      ))}
    </ul>
  );
}

interface ContingentRowProps {
  contingent: SettlementStationedContingentView;
  onEvict: () => void;
  isEvicting: boolean;
}

/**
 * One foreign contingent, tagged with its owner and origin (§3/§8) — named now (M3e.2's own
 * debt, closed here: `ownerName`/`fromSettlementName`/`X`/`Y` resolved server-side, see
 * `SettlementStationedContingentView`'s own comment), not raw ObjectIds. Each pays its own
 * Food line so the host can see exactly what a given guest costs, and carries the evict
 * button (§3's mitigation for the support-griefing edge) right where that cost is visible —
 * the host's only lever against a guest that's eating their Food.
 */
function ContingentRow({ contingent, onEvict, isEvicting }: ContingentRowProps): ReactElement {
  const { t } = useTranslation('military');
  const { t: tCommon } = useTranslation();
  const foodPerHour = calcTroopFoodUpkeepPerHour(DEFAULT_CONFIG, toTroopCounts(contingent.troops));

  return (
    <li className="army-overview__contingent">
      <p className="screen__description">
        {t('overview.contingentOwner', { name: contingent.ownerName })}
      </p>
      <p className="screen__description">
        {t('overview.contingentFrom', {
          name: contingent.fromSettlementName,
          x: contingent.fromSettlementX,
          y: contingent.fromSettlementY,
        })}
      </p>
      <TroopGroupList troops={contingent.troops} />
      <span className="army-overview__food">
        {t('overview.foodCost', { amount: foodPerHour.toLocaleString('ru-RU') })}
      </span>
      <button type="button" className="button" disabled={isEvicting} onClick={onEvict}>
        {isEvicting ? tCommon('actions.submitting') : t('overview.evict')}
      </button>
    </li>
  );
}

interface ArmyOverviewProps {
  settlement: SettlementStateView;
}

/**
 * The visible answer to §3 (M3 design record): three troop lists — `troops` (home),
 * `awayTroops` (marching, any leg), `stationedTroops` (foreign contingents this settlement
 * hosts) — each with its own Food cost, plus the settlement's `netFoodPerHour`. Every Food
 * number comes from `game-core`'s `calcTroopFoodUpkeepPerHour` against the catalogue, never
 * computed by hand, so a rebalance of any unit's upkeep changes this display for free.
 *
 * The explanatory line exists because §3's rule reads as a bug otherwise: a marching army
 * still costs this settlement Food (§3's M2 exploit fix — sending troops away must not zero
 * out upkeep), and a hosted ally's contingent is fed by the *host*, not by whoever sent it.
 * Both facts are surprising the first time a player hits them, so they are spelled out here
 * rather than left for the player to reverse-engineer from a falling Food rate.
 */
export function ArmyOverview({ settlement }: ArmyOverviewProps): ReactElement {
  const { t } = useTranslation('military');
  const queryClient = useQueryClient();

  const homeTroops = toTroopCounts(settlement.troops);
  const awayTroops = toTroopCounts(settlement.awayTroops);
  const stationedTroopsFlat = settlement.stationedTroops.flatMap((c) => c.troops);
  const stationedTroops = toTroopCounts(stationedTroopsFlat);

  const homeFoodPerHour = calcTroopFoodUpkeepPerHour(DEFAULT_CONFIG, homeTroops);
  const awayFoodPerHour = calcTroopFoodUpkeepPerHour(DEFAULT_CONFIG, awayTroops);
  const stationedFoodPerHour = calcTroopFoodUpkeepPerHour(DEFAULT_CONFIG, stationedTroops);

  // §3/§8: the host's own eviction lever. The response is a `MovementView` (the freshly
  // created returning movement), not a settlement snapshot — same "invalidate rather than
  // patch by hand" convention `AttackForm`/`MovementsOverlay` already use for their own
  // movement-command mutations — so the evicted contingent (and the Food it was costing)
  // simply disappears the next time this settlement is fetched.
  const evictMutation = useMutation({
    mutationFn: (contingent: SettlementStationedContingentView) =>
      evictContingent({
        hostSettlementId: settlement.id,
        ownerAccountId: contingent.ownerAccountId,
        fromSettlementId: contingent.fromSettlementId,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: SETTLEMENTS_MINE_KEY });
    },
  });

  return (
    <section className="panel army-overview">
      <h3 className="screen__subtitle">{t('overview.title')}</h3>
      <p className="screen__description">{t('overview.explanation')}</p>

      <div className="army-overview__group" data-group="home">
        <h4>{t('overview.home')}</h4>
        <TroopGroupList troops={settlement.troops} />
        <span className="army-overview__food army-overview__food--total">
          {t('overview.foodCost', { amount: homeFoodPerHour.toLocaleString('ru-RU') })}
        </span>
      </div>

      <div className="army-overview__group" data-group="away">
        <h4>{t('overview.away')}</h4>
        <TroopGroupList troops={settlement.awayTroops} />
        <span className="army-overview__food army-overview__food--total">
          {t('overview.foodCost', { amount: awayFoodPerHour.toLocaleString('ru-RU') })}
        </span>
      </div>

      <div className="army-overview__group" data-group="stationed">
        <h4>{t('overview.stationed')}</h4>
        {settlement.stationedTroops.length === 0 ? (
          <p className="screen__description">{t('overview.empty')}</p>
        ) : (
          <ul className="army-overview__contingents">
            {settlement.stationedTroops.map((contingent) => (
              <ContingentRow
                key={contingentKey(contingent)}
                contingent={contingent}
                onEvict={() => evictMutation.mutate(contingent)}
                isEvicting={
                  evictMutation.isPending &&
                  evictMutation.variables !== undefined &&
                  contingentKey(evictMutation.variables) === contingentKey(contingent)
                }
              />
            ))}
          </ul>
        )}
        {evictMutation.isError && <ErrorPanel error={evictMutation.error} />}
        <span className="army-overview__food army-overview__food--total">
          {t('overview.foodCost', { amount: stationedFoodPerHour.toLocaleString('ru-RU') })}
        </span>
      </div>

      <p className="army-overview__net">
        {t('overview.netFood', { amount: settlement.netFoodPerHour.toLocaleString('ru-RU') })}
      </p>
    </section>
  );
}
