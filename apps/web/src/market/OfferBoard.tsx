import type { ReactElement } from 'react';
import { DEFAULT_CONFIG, formatDuration } from '@last-signal/game-core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { acceptOffer, cancelOffer } from '../api/endpoints';
import type { AccountView, SettlementStateView, TradeOfferBoardEntryView } from '../api/types';
import { SETTLEMENTS_MINE_KEY } from '../base/settlementCache';
import { ErrorPanel } from '../components/StatusPanels';
import { useCountdown } from '../hooks/useServerClock';
import { useRefetchOnExpiry } from '../hooks/useRefetchOnExpiry';
import { computeAcceptBlockReason } from './marketSelectors';
import { useAcceptBlockReasonText } from './useMarketBlockReasonText';
import { MARKET_OFFERS_QUERY_KEY, useMarketOffersQuery } from './useMarketOffersQuery';

interface OfferRowProps {
  offer: TradeOfferBoardEntryView;
  settlement: SettlementStateView;
  account: AccountView;
  onCancel: (id: string) => void;
  isCancelling: boolean;
  onAccept: (id: string) => void;
  isAccepting: boolean;
}

function OfferRow({
  offer,
  settlement,
  account,
  onCancel,
  isCancelling,
  onAccept,
  isAccepting,
}: OfferRowProps): ReactElement {
  const { t } = useTranslation('market');
  const { t: tCommon } = useTranslation();
  const { t: tResources } = useTranslation('resources');
  const queryClient = useQueryClient();

  const remainingMs = useCountdown(offer.serverTime, offer.expiresAt);
  // An expired-but-still-`open` offer means the scheduler hasn't run
  // `TradeOfferExpireHandler` yet — refetch (bounded retry, `useRefetchOnExpiry`'s own
  // grace period) so the board picks up the expiry (and this settlement's refund) without
  // the player having to reload, the identical pattern `BuildQueueList` uses for a build
  // item's own countdown.
  useRefetchOnExpiry<TradeOfferBoardEntryView>(
    queryClient,
    remainingMs === 0,
    offer.id,
    MARKET_OFFERS_QUERY_KEY,
    (o) => o.id === offer.id,
  );

  const acceptBlock = offer.mine
    ? undefined
    : computeAcceptBlockReason(DEFAULT_CONFIG, account.faction, settlement, offer.want);
  const acceptBlockText = useAcceptBlockReasonText(acceptBlock);

  return (
    <li className="market-offer-board__row" data-offer-id={offer.id} data-mine={offer.mine}>
      <p className="market-offer-board__trade">
        {t('board.trade', {
          giveAmount: offer.give.amount.toLocaleString('ru-RU'),
          giveResource: tResources(offer.give.resource),
          wantAmount: offer.want.amount.toLocaleString('ru-RU'),
          wantResource: tResources(offer.want.resource),
        })}
      </p>
      <p className="screen__description">
        {t('board.origin', {
          coords: `${offer.origin.x}:${offer.origin.y}`,
          owner: offer.ownerName,
        })}
      </p>
      {remainingMs !== undefined && (
        <p className="screen__description">
          {t('board.expiresIn', { duration: formatDuration(remainingMs) })}
        </p>
      )}

      {offer.mine ? (
        <>
          <p className="market-offer-board__mine-badge">{t('board.mineBadge')}</p>
          {/* Owner decision F, where it belongs: right next to the offer it applies to,
              not buried in the create form (`CreateOfferForm`'s own comment). */}
          <p className="screen__description">{t('board.expiryRefundNote')}</p>
          <button
            type="button"
            className="button"
            disabled={isCancelling}
            onClick={() => onCancel(offer.id)}
          >
            {isCancelling ? tCommon('actions.submitting') : t('board.cancel')}
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className="button button--primary"
            disabled={acceptBlock !== undefined || isAccepting}
            onClick={() => onAccept(offer.id)}
          >
            {isAccepting ? tCommon('actions.submitting') : t('board.accept')}
          </button>
          {acceptBlockText && <p className="market-offer-board__reason">{acceptBlockText}</p>}
        </>
      )}
    </li>
  );
}

interface OfferBoardProps {
  settlement: SettlementStateView;
  account: AccountView;
}

/**
 * The offer board (§14/§17, M3e.6): "own offers, the offer board with the ratio guard ...".
 * One list, not two — every open offer, each already flagged `mine` by the server
 * (`TradeOfferBoardEntryView`) — rather than a separate "my offers" section: Accept renders
 * ONLY on someone else's offer, Cancel ONLY on the caller's own, the same "never merely
 * disable an illegal action, don't offer it at all" convention `TileInfoSheet` established for
 * movement types. `ownOffer` therefore never needs its own client-side check — it is
 * structurally unreachable, exactly like `computeAcceptBlockReason`'s own comment records.
 */
export function OfferBoard({ settlement, account }: OfferBoardProps): ReactElement {
  const { t } = useTranslation('market');
  const queryClient = useQueryClient();
  const offersQuery = useMarketOffersQuery();

  const cancelMutation = useMutation({
    mutationFn: (id: string) => cancelOffer(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: MARKET_OFFERS_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: SETTLEMENTS_MINE_KEY });
    },
  });

  const acceptMutation = useMutation({
    mutationFn: (id: string) => acceptOffer(id, { fromSettlementId: settlement.id }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: MARKET_OFFERS_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: SETTLEMENTS_MINE_KEY });
    },
  });

  return (
    <section className="panel market-offer-board">
      <h3 className="screen__subtitle">{t('board.title')}</h3>

      {offersQuery.isPending && <p className="screen__description">{t('board.loading')}</p>}
      {offersQuery.isError && (
        <ErrorPanel error={offersQuery.error} onRetry={() => void offersQuery.refetch()} />
      )}
      {cancelMutation.isError && <ErrorPanel error={cancelMutation.error} />}
      {acceptMutation.isError && <ErrorPanel error={acceptMutation.error} />}

      {offersQuery.data && offersQuery.data.offers.length === 0 && (
        <p className="screen__description">{t('board.empty')}</p>
      )}

      {offersQuery.data && offersQuery.data.offers.length > 0 && (
        <ul className="market-offer-board__list">
          {offersQuery.data.offers.map((offer) => (
            <OfferRow
              key={offer.id}
              offer={offer}
              settlement={settlement}
              account={account}
              onCancel={(id) => cancelMutation.mutate(id)}
              isCancelling={cancelMutation.isPending && cancelMutation.variables === offer.id}
              onAccept={(id) => acceptMutation.mutate(id)}
              isAccepting={acceptMutation.isPending && acceptMutation.variables === offer.id}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
