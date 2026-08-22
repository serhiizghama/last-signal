import type { FormEvent, ReactElement } from 'react';
import { useState } from 'react';
import type { ResourceKind } from '@last-signal/game-core';
import {
  DEFAULT_CONFIG,
  RESOURCE_KINDS,
  exchangeOutput,
  floorForDisplay,
  formatDuration,
  weightedResourceValue,
} from '@last-signal/game-core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { startExchange } from '../api/endpoints';
import type { AccountView, MarketExchangeView, SettlementStateView } from '../api/types';
import { SETTLEMENTS_MINE_KEY } from '../base/settlementCache';
import { levelOf, toBuildingLevels } from '../base/settlementSelectors';
import { ErrorPanel } from '../components/StatusPanels';
import { useRefetchOnExpiry } from '../hooks/useRefetchOnExpiry';
import { useCountdown } from '../hooks/useServerClock';
import { computeExchangeBlockReason } from './exchangeEligibility';
import { freeMerchants } from './marketSelectors';
import { useExchangeBlockReasonText } from './useMarketBlockReasonText';
import { MARKET_EXCHANGES_QUERY_KEY, useMarketExchangesQuery } from './useMarketExchangesQuery';

function clampAmount(raw: string): number {
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

interface PendingExchangeRowProps {
  exchange: MarketExchangeView;
}

/**
 * One in-progress exchange's live countdown (§14/§17: "show an in-progress exchange with a
 * live countdown ... reusing M1c's countdown patterns and `useRefetchOnExpiry`"), read from
 * `GET /api/market/exchanges` (M3e.6) — a real, reloadable query. An earlier delivery held
 * the `startExchange` mutation's own response in component state instead, because no `GET`
 * existed at the time; that gap has been closed (`MarketService.listExchanges`), so this now
 * follows the exact same pattern `OfferBoard`'s own per-offer countdown already uses:
 * `isUnresolved` is "this exchange's id is still in the cached list" — once the server
 * completes it, the list no longer contains it (`listExchanges` only ever returns `pending`
 * ones), so the very next successful refetch resolves it by construction, no extra "is this
 * one done yet" field needed.
 */
function PendingExchangeRow({ exchange }: PendingExchangeRowProps): ReactElement {
  const { t } = useTranslation('market');
  const { t: tResources } = useTranslation('resources');
  const queryClient = useQueryClient();
  const remainingMs = useCountdown(exchange.serverTime, exchange.completesAt);

  useRefetchOnExpiry<MarketExchangeView>(
    queryClient,
    remainingMs === 0,
    exchange.id,
    MARKET_EXCHANGES_QUERY_KEY,
    (e) => e.id === exchange.id,
  );

  return (
    <li className="market-exchange-form__pending">
      <p className="screen__description">
        {t('exchangeForm.pending', {
          amount: exchange.amount.toLocaleString('ru-RU'),
          from: tResources(exchange.from),
          output: floorForDisplay(exchange.output).toLocaleString('ru-RU'),
          to: tResources(exchange.to),
        })}
      </p>
      {remainingMs !== undefined && (
        <p className="screen__description">
          {t('exchangeForm.completesIn', { duration: formatDuration(remainingMs) })}
        </p>
      )}
    </li>
  );
}

interface ExchangeFormProps {
  settlement: SettlementStateView;
  account: AccountView;
}

/**
 * The world exchange form (§14/§17, M3e.6): "the exchange form with its spread shown before
 * confirming". The output is `exchangeOutput` verbatim (never re-derived), and the spread's
 * cost is shown in the same weighted-value terms that function's own doc comment derives it
 * in: what goes in is worth `amount * valueWeights[from]`, what comes out is worth
 * `output * valueWeights[to]`, and the difference between them is exactly
 * `market.exchangeSpread` of the input's weighted value, every time. §14's whole anti-abuse
 * argument is that this loss is unavoidable and visible — that is why the exchange needs no
 * cap or cooldown — so it is shown here, not left for the player to notice after the fact.
 */
export function ExchangeForm({ settlement, account }: ExchangeFormProps): ReactElement {
  const { t } = useTranslation('market');
  const { t: tCommon } = useTranslation();
  const { t: tResources } = useTranslation('resources');
  const queryClient = useQueryClient();
  const exchangesQuery = useMarketExchangesQuery();

  const [from, setFrom] = useState<ResourceKind>('scrap');
  const [to, setTo] = useState<ResourceKind>('fuel');
  const [amount, setAmount] = useState(1);

  const marketLevel = levelOf(toBuildingLevels(settlement.buildings), 'market');
  const merchantsFree = freeMerchants(settlement);
  const safeAmount = Math.max(0, amount);
  const output = exchangeOutput(DEFAULT_CONFIG, from, to, safeAmount);
  const inputValue = weightedResourceValue(DEFAULT_CONFIG, from, safeAmount);
  const outputValue = weightedResourceValue(DEFAULT_CONFIG, to, output);
  const spreadLossValue = inputValue - outputValue;

  const block = computeExchangeBlockReason(
    DEFAULT_CONFIG,
    marketLevel,
    account.faction,
    settlement.resources.values,
    merchantsFree,
    from,
    to,
    amount,
  );
  const blockText = useExchangeBlockReasonText(block);

  const exchangeMutation = useMutation({
    mutationFn: () => startExchange({ fromSettlementId: settlement.id, from, to, amount }),
    onSuccess: () => {
      // Both queries pick up the immediate effect (§14: merchants occupied and `from`
      // deducted at start, not at completion) — the new exchange itself needs the list
      // re-fetched, and the settlement's own merchant-availability line needs a fresh
      // `merchantsBusy` right away rather than waiting for the exchange's own countdown.
      void queryClient.invalidateQueries({ queryKey: MARKET_EXCHANGES_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: SETTLEMENTS_MINE_KEY });
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (block) {
      return;
    }
    exchangeMutation.mutate();
  }

  return (
    <section className="panel market-exchange-form">
      <h3 className="screen__subtitle">{t('exchangeForm.title')}</h3>
      <p className="screen__description">
        {t('exchangeForm.merchantAvailability', {
          free: merchantsFree,
          total: settlement.merchantsTotal,
        })}
      </p>

      <form onSubmit={handleSubmit}>
        <label className="field">
          <span className="field__label">{t('exchangeForm.fromLabel')}</span>
          <select
            className="field__input"
            value={from}
            onChange={(event) => setFrom(event.target.value as ResourceKind)}
          >
            {RESOURCE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {tResources(kind)}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span className="field__label">{t('exchangeForm.toLabel')}</span>
          <select
            className="field__input"
            value={to}
            onChange={(event) => setTo(event.target.value as ResourceKind)}
          >
            {RESOURCE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {tResources(kind)}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span className="field__label">{t('exchangeForm.amountLabel')}</span>
          <input
            className="field__input"
            type="number"
            inputMode="numeric"
            min={1}
            value={amount}
            onChange={(event) => setAmount(clampAmount(event.target.value))}
          />
        </label>

        <p className="market-exchange-form__preview">
          {t('exchangeForm.outputPreview', {
            output: floorForDisplay(output).toLocaleString('ru-RU'),
            to: tResources(to),
          })}
        </p>
        <p className="market-exchange-form__spread">
          {t('exchangeForm.spreadLoss', {
            percent: Math.round(DEFAULT_CONFIG.market.exchangeSpread * 100),
            lossValue: floorForDisplay(spreadLossValue).toLocaleString('ru-RU'),
          })}
        </p>

        {exchangeMutation.isError && <ErrorPanel error={exchangeMutation.error} />}
        {blockText && <p className="market-exchange-form__reason">{blockText}</p>}

        <button
          type="submit"
          className="button button--primary"
          disabled={block !== undefined || exchangeMutation.isPending}
        >
          {exchangeMutation.isPending ? tCommon('actions.submitting') : t('exchangeForm.submit')}
        </button>
      </form>

      {exchangesQuery.isError && (
        <ErrorPanel error={exchangesQuery.error} onRetry={() => void exchangesQuery.refetch()} />
      )}

      {exchangesQuery.data && exchangesQuery.data.length > 0 && (
        <ul className="market-exchange-form__pending-list">
          {exchangesQuery.data.map((exchange) => (
            <PendingExchangeRow key={exchange.id} exchange={exchange} />
          ))}
        </ul>
      )}
    </section>
  );
}
