import type { ChangeEvent, FormEvent, ReactElement } from 'react';
import { useState } from 'react';
import type { ResourceKind } from '@last-signal/game-core';
import { DEFAULT_CONFIG, RESOURCE_KINDS, weightedResourceValue } from '@last-signal/game-core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { createOffer } from '../api/endpoints';
import type { AccountView, SettlementStateView } from '../api/types';
import { SETTLEMENTS_MINE_KEY } from '../base/settlementCache';
import { levelOf, toBuildingLevels } from '../base/settlementSelectors';
import { ErrorPanel } from '../components/StatusPanels';
import { computeOfferBlockReason } from './offerEligibility';
import { useOfferBlockReasonText } from './useMarketBlockReasonText';
import { MARKET_OFFERS_QUERY_KEY } from './useMarketOffersQuery';

interface CreateOfferFormProps {
  settlement: SettlementStateView;
  account: AccountView;
}

function clampAmount(raw: string): number {
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * The post-an-offer form (§14/§17, M3e.6). The ratio guard is enforced with the SAME function
 * the server uses (`isOfferRatioLegal`, via `computeOfferBlockReason` — never a re-derived
 * comparison), and it runs on every keystroke: the player sees why an offer is illegal (or
 * would cost more than they have) BEFORE they submit, not after a round trip. `giveValue`/
 * `wantValue` are always shown, legal or not, so the ratio's own arithmetic is visible rather
 * than only its verdict.
 *
 * The one line that exists purely because a player would otherwise report it as a bug (owner
 * decision E, "Owner decisions during M3d", `docs/PROGRESS.md`): posting an offer deducts
 * `give` immediately but reserves no merchants at all — those are only occupied once someone
 * accepts. Decision F's sibling note (what happens to an open offer at expiry) belongs on the
 * board next to the offer itself, not here — see `OfferBoard`'s own comment.
 */
export function CreateOfferForm({ settlement, account }: CreateOfferFormProps): ReactElement {
  const { t } = useTranslation('market');
  const { t: tCommon } = useTranslation();
  const { t: tResources } = useTranslation('resources');
  const queryClient = useQueryClient();

  const [giveResource, setGiveResource] = useState<ResourceKind>('scrap');
  const [giveAmount, setGiveAmount] = useState(1);
  const [wantResource, setWantResource] = useState<ResourceKind>('fuel');
  const [wantAmount, setWantAmount] = useState(1);

  const marketLevel = levelOf(toBuildingLevels(settlement.buildings), 'market');
  const give = { resource: giveResource, amount: giveAmount };
  const want = { resource: wantResource, amount: wantAmount };

  const giveValue = weightedResourceValue(DEFAULT_CONFIG, giveResource, Math.max(0, giveAmount));
  const wantValue = weightedResourceValue(DEFAULT_CONFIG, wantResource, Math.max(0, wantAmount));

  const block = computeOfferBlockReason(
    DEFAULT_CONFIG,
    marketLevel,
    account.faction,
    settlement.resources.values,
    give,
    want,
  );
  const blockText = useOfferBlockReasonText(block);

  const createMutation = useMutation({
    mutationFn: () => createOffer({ fromSettlementId: settlement.id, give, want }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: MARKET_OFFERS_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: SETTLEMENTS_MINE_KEY });
      setGiveAmount(1);
      setWantAmount(1);
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (block) {
      return;
    }
    createMutation.mutate();
  }

  return (
    <form className="panel market-create-offer" onSubmit={handleSubmit}>
      <h3 className="screen__subtitle">{t('createOffer.title')}</h3>
      <p className="screen__description">{t('createOffer.merchantNote')}</p>

      <div className="market-create-offer__side">
        <label className="field">
          <span className="field__label">{t('createOffer.giveLabel')}</span>
          <select
            className="field__input"
            value={giveResource}
            onChange={(event: ChangeEvent<HTMLSelectElement>) =>
              setGiveResource(event.target.value as ResourceKind)
            }
          >
            {RESOURCE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {tResources(kind)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field__label">{t('createOffer.giveAmountLabel')}</span>
          <input
            className="field__input"
            type="number"
            inputMode="numeric"
            min={1}
            value={giveAmount}
            onChange={(event) => setGiveAmount(clampAmount(event.target.value))}
          />
        </label>
      </div>

      <div className="market-create-offer__side">
        <label className="field">
          <span className="field__label">{t('createOffer.wantLabel')}</span>
          <select
            className="field__input"
            value={wantResource}
            onChange={(event: ChangeEvent<HTMLSelectElement>) =>
              setWantResource(event.target.value as ResourceKind)
            }
          >
            {RESOURCE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {tResources(kind)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field__label">{t('createOffer.wantAmountLabel')}</span>
          <input
            className="field__input"
            type="number"
            inputMode="numeric"
            min={1}
            value={wantAmount}
            onChange={(event) => setWantAmount(clampAmount(event.target.value))}
          />
        </label>
      </div>

      {/* §14's whole ratio guard, made visible rather than only enforced: the weighted value
          of each side and the legal range, always shown, so the player can see WHY an offer is
          (or isn't) inside `1/maxOfferRatio <= give/want <= maxOfferRatio`. */}
      <p className="market-create-offer__ratio">
        {t('createOffer.ratioPreview', {
          giveValue: giveValue.toLocaleString('ru-RU'),
          wantValue: wantValue.toLocaleString('ru-RU'),
          maxRatio: DEFAULT_CONFIG.market.maxOfferRatio,
        })}
      </p>

      {createMutation.isError && <ErrorPanel error={createMutation.error} />}
      {blockText && <p className="market-create-offer__reason">{blockText}</p>}

      <button
        type="submit"
        className="button button--primary"
        disabled={block !== undefined || createMutation.isPending}
      >
        {createMutation.isPending ? tCommon('actions.submitting') : t('createOffer.submit')}
      </button>
    </form>
  );
}
