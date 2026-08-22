import type { ReactElement } from 'react';
import { useState } from 'react';
import { DEFAULT_CONFIG, calcInfluence } from '@last-signal/game-core';
import { useQuery } from '@tanstack/react-query';

import { ApiError } from '../api/client';
import { fetchMe, fetchMySettlements } from '../api/endpoints';
import type { AccountView } from '../api/types';
import { BaseScreen } from '../base/BaseScreen';
import type { NavTab } from '../base/BottomNav';
import { SETTLEMENTS_MINE_KEY } from '../base/settlementCache';
import { toBuildingLevels } from '../base/settlementSelectors';
import { ErrorPanel, LoadingPanel } from '../components/StatusPanels';
import { MapScreen } from '../map/MapScreen';
import { MarketScreen } from '../market/MarketScreen';
import { useReportsRealtime } from '../realtime/useReportsRealtime';
import { ReportsScreen } from '../reports/ReportsScreen';
import { UnitsScreen } from '../units/UnitsScreen';
import { CreateSettlementScreen } from './CreateSettlementScreen';
import { RegisterScreen } from './RegisterScreen';
import { WelcomeScreen } from './WelcomeScreen';

const NOT_AUTHENTICATED_KEY = 'errors.auth.notAuthenticated';

/**
 * The onboarding state machine: guest login -> register with a faction -> create a
 * settlement -> placeholder base screen. Each step is driven by what the server actually
 * knows about the account (never local-only state), so a returning player lands on the
 * right screen even after a refresh.
 */
export function Onboarding(): ReactElement {
  const meQuery = useQuery({
    queryKey: ['me'],
    queryFn: ({ signal }) => fetchMe(signal),
  });

  if (meQuery.isPending) {
    return <LoadingPanel />;
  }

  if (meQuery.isError) {
    if (meQuery.error instanceof ApiError && meQuery.error.key === NOT_AUTHENTICATED_KEY) {
      return <WelcomeScreen />;
    }
    return <ErrorPanel error={meQuery.error} onRetry={() => void meQuery.refetch()} />;
  }

  if (!meQuery.data.faction) {
    return <RegisterScreen />;
  }

  return <SettlementGate account={meQuery.data} />;
}

interface SettlementGateProps {
  account: AccountView;
}

function SettlementGate({ account }: SettlementGateProps): ReactElement {
  const settlementsQuery = useQuery({
    queryKey: SETTLEMENTS_MINE_KEY,
    queryFn: ({ signal }) => fetchMySettlements(signal),
  });
  // Screen switching without a router (M2c.1): the app is a single mobile-first shell, so the
  // active bottom-nav tab is just local state lifted to the one place that hosts every screen
  // able to show it, not URL state.
  const [activeTab, setActiveTab] = useState<NavTab>('base');
  // Settle mode (§13/§17, M3e.6): armed by `InfluencePanel`'s found-settlement action on the
  // Base screen, consumed by `MapScreen`'s legal-tile marking and `SettleForm`. Lives here,
  // not inside either screen, for the identical reason `activeTab` does — arming it needs to
  // ALSO switch the active tab to `map`, which only the component that owns both can do.
  const [settleMode, setSettleMode] = useState(false);

  // Mounted once per authenticated session, unconditionally (before the early returns below,
  // per the Rules of Hooks) — `SettlementGate` itself never remounts when `activeTab` changes,
  // only its returned screen does, so the shared socket subscription persists across tab
  // switches instead of churning on every click (M2c.3, see that hook's own comment).
  useReportsRealtime();

  if (settlementsQuery.isPending) {
    return <LoadingPanel />;
  }

  if (settlementsQuery.isError) {
    return (
      <ErrorPanel error={settlementsQuery.error} onRetry={() => void settlementsQuery.refetch()} />
    );
  }

  const firstSettlement = settlementsQuery.data[0];
  if (!firstSettlement) {
    return <CreateSettlementScreen />;
  }

  if (activeTab === 'map') {
    return (
      <MapScreen
        account={account}
        settlement={firstSettlement}
        onNavigateTab={setActiveTab}
        settleMode={settleMode}
        onExitSettleMode={() => setSettleMode(false)}
      />
    );
  }

  if (activeTab === 'reports') {
    return <ReportsScreen onNavigateTab={setActiveTab} />;
  }

  if (activeTab === 'units') {
    return (
      <UnitsScreen settlement={firstSettlement} account={account} onNavigateTab={setActiveTab} />
    );
  }

  if (activeTab === 'market') {
    return (
      <MarketScreen settlement={firstSettlement} account={account} onNavigateTab={setActiveTab} />
    );
  }

  // The ACCOUNT's total Influence/settlement count (§13/§17, M3e.6) — summed across every
  // settlement in `settlementsQuery.data`, never `firstSettlement.influence` alone
  // (`SettlementStateView.influence` is one settlement's own `calcInfluence`, which
  // under-counts the real gate the moment an account owns more than one — see
  // `computeSettleEligibility`'s own comment). `SettlementGate` is the one place that already
  // holds the full settlement list, so it is the one place that can compute this correctly.
  const totalInfluence = calcInfluence(
    DEFAULT_CONFIG,
    settlementsQuery.data.map((s) => toBuildingLevels(s.buildings)),
  );

  return (
    <BaseScreen
      settlement={firstSettlement}
      account={account}
      onNavigateTab={setActiveTab}
      totalInfluence={totalInfluence}
      settlementCount={settlementsQuery.data.length}
      onEnterSettleMode={() => {
        setSettleMode(true);
        setActiveTab('map');
      }}
    />
  );
}
