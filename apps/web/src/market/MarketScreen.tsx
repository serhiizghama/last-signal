import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';

import type { AccountView, SettlementStateView } from '../api/types';
import type { NavTab } from '../base/BottomNav';
import { BottomNav } from '../base/BottomNav';
import { CreateOfferForm } from './CreateOfferForm';
import { ExchangeForm } from './ExchangeForm';
import { OfferBoard } from './OfferBoard';

interface MarketScreenProps {
  settlement: SettlementStateView;
  account: AccountView;
  onNavigateTab: (tab: NavTab) => void;
}

/**
 * The Market tab (M3e.6, §17): "own offers, the offer board with the ratio guard, the exchange
 * form with its spread shown before confirming, and merchant availability." No server changes
 * were needed — every endpoint and formula already existed (M3d.2-M3d.4). Mirrors
 * `UnitsScreen`'s own top-level shape: a thin arrangement of self-contained sections, each
 * owning its own query/mutations, over the already-loaded `settlement`.
 */
export function MarketScreen({
  settlement,
  account,
  onNavigateTab,
}: MarketScreenProps): ReactElement {
  const { t } = useTranslation('market');

  return (
    <div className="market-screen">
      <header className="panel screen">
        <h2 className="screen__title">{t('screen.title')}</h2>
      </header>

      <CreateOfferForm settlement={settlement} account={account} />

      <OfferBoard settlement={settlement} account={account} />

      <ExchangeForm settlement={settlement} account={account} />

      <BottomNav active="market" onNavigate={onNavigateTab} />
    </div>
  );
}
