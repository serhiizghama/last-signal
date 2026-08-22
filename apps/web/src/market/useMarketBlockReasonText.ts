import { useTranslation } from 'react-i18next';

import type { AcceptBlockReason } from './marketSelectors';
import type { ExchangeBlockReason } from './exchangeEligibility';
import type { OfferBlockReason } from './offerEligibility';

// None of `errors.market.*`'s strings carry `{{}}` placeholders (unlike, say,
// `errors.movement.settleRequiresSettlers`) — every one reads as a complete sentence on its
// own, so every branch below is a literal `tErrors('market.<key>')` call, never a templated
// `t(`market.${kind}`)`: this project types `t()` against the actual RU resource shape (see
// `i18n/i18next.d.ts`), and a templated key fails that compile-time check — the same literal-
// lookup convention `useTrainBlockReasonText`/`SettleReportBody`'s `REASON_KEY` already
// established.

/** Reused by `CreateOfferForm` — mirrors `MarketService.createOffer`'s own rejection keys verbatim (§14). */
export function useOfferBlockReasonText(block: OfferBlockReason | undefined): string | undefined {
  const { t: tErrors } = useTranslation('errors');
  if (!block) {
    return undefined;
  }
  switch (block.kind) {
    case 'noMarket':
      return tErrors('market.noMarket');
    case 'noFaction':
      return tErrors('market.noFaction');
    case 'sameResource':
      return tErrors('market.sameResource');
    case 'invalidAmount':
      return tErrors('market.invalidAmount');
    case 'ratioOutOfRange':
      return tErrors('market.ratioOutOfRange');
    case 'insufficientResources':
      return tErrors('market.insufficientResources');
  }
}

/** Reused by `OfferBoard`'s Accept button — mirrors `MarketService.acceptOffer`'s own ACCEPTER-side rejection keys verbatim (§14). */
export function useAcceptBlockReasonText(block: AcceptBlockReason | undefined): string | undefined {
  const { t: tErrors } = useTranslation('errors');
  if (!block) {
    return undefined;
  }
  switch (block.kind) {
    case 'noFaction':
      return tErrors('market.noFaction');
    case 'insufficientResources':
      return tErrors('market.insufficientResources');
    case 'notEnoughMerchants':
      return tErrors('market.notEnoughMerchants');
  }
}

/** Reused by `ExchangeForm` — mirrors `MarketService.startExchange`'s own rejection keys verbatim (§14). */
export function useExchangeBlockReasonText(
  block: ExchangeBlockReason | undefined,
): string | undefined {
  const { t: tErrors } = useTranslation('errors');
  if (!block) {
    return undefined;
  }
  switch (block.kind) {
    case 'noMarket':
      return tErrors('market.noMarket');
    case 'noFaction':
      return tErrors('market.noFaction');
    case 'sameResource':
      return tErrors('market.sameResource');
    case 'invalidAmount':
      return tErrors('market.invalidAmount');
    case 'insufficientResources':
      return tErrors('market.insufficientResources');
    case 'notEnoughMerchants':
      return tErrors('market.notEnoughMerchants');
  }
}
