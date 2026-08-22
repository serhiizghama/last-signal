import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';

import type { AccountView, SettlementStateView } from '../api/types';
import type { NavTab } from './BottomNav';
import { BottomNav } from './BottomNav';
import { BuildQueueList } from './BuildQueueList';
import { BuildingList } from './BuildingList';
import { IncomingPanel } from './IncomingPanel';
import { InfluencePanel } from './InfluencePanel';
import { ResourceBar } from './ResourceBar';
import { useLiveResources } from './useLiveResources';

interface BaseScreenProps {
  settlement: SettlementStateView;
  account: AccountView;
  onNavigateTab: (tab: NavTab) => void;
  /** The account's total Influence across every settlement it owns — see `SettlementGate`'s own comment on why this is computed there, not from `settlement.influence` alone. */
  totalInfluence: number;
  /** How many settlements the account already owns. */
  settlementCount: number;
  /** Arms the settle flow and switches to the Map tab (§13/§17, M3e.6) — owned by `SettlementGate`, the one place both tabs are switched between. */
  onEnterSettleMode: () => void;
}

/**
 * The real base screen (replaces the M1c.1 placeholder): live resources, the incoming panel
 * (§12/§17, M3e.4 — inbound attacks and support, tiered by this settlement's own Radio Tower),
 * the building list with build actions, the build queue with countdowns, and the bottom nav
 * shell. A player can grow their settlement end to end from here.
 */
export function BaseScreen({
  settlement,
  account,
  onNavigateTab,
  totalInfluence,
  settlementCount,
  onEnterSettleMode,
}: BaseScreenProps): ReactElement {
  const { t } = useTranslation();
  const live = useLiveResources(settlement);
  const settlersAtHome =
    settlement.troops.find((troop) => troop.unitType === 'settler')?.count ?? 0;

  return (
    <div className="base-screen">
      <header className="panel screen">
        <h2 className="screen__title">{settlement.name}</h2>
        <p className="screen__description">
          {t('base.coordinates', { x: settlement.x, y: settlement.y })}
          {account.faction && <> · {t(`factions.${account.faction}.name`)}</>}
        </p>
      </header>

      <ResourceBar settlement={settlement} live={live} />

      <IncomingPanel />

      <InfluencePanel
        totalInfluence={totalInfluence}
        settlementCount={settlementCount}
        settlersAtHome={settlersAtHome}
        onFound={onEnterSettleMode}
      />

      <BuildQueueList settlement={settlement} />

      <BuildingList settlement={settlement} live={live} account={account} />

      <BottomNav active="base" onNavigate={onNavigateTab} />
    </div>
  );
}
