import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BuildingLevels } from '@last-signal/game-core';
import {
  DEFAULT_CONFIG,
  calcNetFoodPerHour,
  calcNetRates,
  calcStorageCaps,
  exchangeOutput,
  floorForDisplay,
  isOfferRatioLegal,
  merchantsFromMarketLevel,
  merchantsNeededFor,
  weightedResourceValue,
} from '@last-signal/game-core';

import type {
  AccountView,
  SettlementBuildingView,
  SettlementStateView,
  TradeOfferBoardEntryView,
} from '../api/types';
import errorsRu from '../i18n/locales/ru/errors.json';
import marketRu from '../i18n/locales/ru/market.json';
import resourcesRu from '../i18n/locales/ru/resources.json';
import { Onboarding } from '../onboarding/Onboarding';

// Mirrors `UnitsScreen.test.tsx`'s own harness conventions (each screen test file keeps its
// own copy, per that file's own precedent) — rendered through the full `Onboarding` chain
// rather than `MarketScreen` directly, because the exchange countdown's refetch targets the
// REAL `settlements/mine` query `SettlementGate` owns; a `MarketScreen` rendered standalone
// with a fixed `settlement` prop would have nothing for that invalidation to actually refetch.

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

function parseBody(init: RequestInit | undefined): Record<string, unknown> {
  return init?.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : {};
}

const ACCOUNT: AccountView = {
  id: 'acc-1',
  name: 'Скиталец',
  isGuest: false,
  faction: 'raiders',
  contribution: 0,
  medals: [],
  createdAt: 0,
};

// A built Market (level 2) plus a Command Center — enough for `CreateOfferForm`/`ExchangeForm`
// to be enabled (`marketLevel >= 1`) without the Food gate tripping at zero troops (mirrors
// `UnitsScreen.test.tsx`'s own `ALL_BUILDINGS`+Greenhouse rationale).
const MARKET_BUILDINGS: SettlementBuildingView[] = [
  { id: 'b-cc', type: 'commandCenter', level: 1, slot: 0 },
  { id: 'b-mk', type: 'market', level: 2, slot: 1 },
  { id: 'b-gf', type: 'greenhouseFarm', level: 1, slot: 2 },
];

const AMPLE_RESOURCES = {
  scrap: 1_000_000,
  fuel: 1_000_000,
  electronics: 1_000_000,
  food: 1_000_000,
};

function settlementFixture(overrides: Partial<SettlementStateView> = {}): SettlementStateView {
  const buildings = overrides.buildings ?? MARKET_BUILDINGS;
  const levels: BuildingLevels = buildings.map((b) => ({ type: b.type, level: b.level }));
  const marketLevel = levels.find((b) => b.type === 'market')?.level ?? 0;
  return {
    id: 'set-1',
    name: 'Форт Скитальца',
    x: 12,
    y: 34,
    buildings,
    resources: { values: AMPLE_RESOURCES, lastCalcAt: 0 },
    ratesPerHour: calcNetRates(DEFAULT_CONFIG, levels, []),
    netFoodPerHour: calcNetFoodPerHour(DEFAULT_CONFIG, levels, []),
    storageCaps: calcStorageCaps(DEFAULT_CONFIG, levels),
    buildQueue: [],
    troops: [],
    awayTroops: [],
    stationedTroops: [],
    trainingQueue: [],
    influence: 0,
    merchantsTotal: merchantsFromMarketLevel(DEFAULT_CONFIG, marketLevel),
    merchantsBusy: 0,
    serverTime: 0,
    ...overrides,
  };
}

function offerFixture(overrides: Partial<TradeOfferBoardEntryView> = {}): TradeOfferBoardEntryView {
  return {
    id: 'offer-1',
    fromSettlementId: 'set-other',
    give: { resource: 'scrap', amount: 100 },
    want: { resource: 'fuel', amount: 50 },
    merchantsNeeded: 1,
    status: 'open',
    createdAt: 0,
    expiresAt: 172_800_000,
    serverTime: 0,
    mine: false,
    origin: { x: 5, y: 5 },
    ownerName: 'Чужак',
    ...overrides,
  };
}

type RouteHandler = () => Response;

function stubFetch(
  settlement: SettlementStateView,
  routes: Record<string, RouteHandler> = {},
  account: AccountView = ACCOUNT,
): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const key = `${method} ${url}`;
    const route = routes[key];
    if (route) {
      return Promise.resolve(route());
    }
    if (method === 'GET' && url === '/api/auth/me') {
      return Promise.resolve(jsonResponse(account));
    }
    if (method === 'GET' && url === '/api/settlements/mine') {
      return Promise.resolve(jsonResponse([settlement]));
    }
    if (method === 'GET' && url.startsWith('/api/reports')) {
      return Promise.resolve(
        jsonResponse({ reports: [], nextCursor: null, unreadCount: 0, serverTime: 0 }),
      );
    }
    if (method === 'GET' && url === '/api/movements/incoming') {
      return Promise.resolve(jsonResponse({ movements: [], serverTime: 0 }));
    }
    if (method === 'GET' && url === '/api/market/offers') {
      return Promise.resolve(jsonResponse({ offers: [], serverTime: 0 }));
    }
    if (method === 'GET' && url === '/api/market/exchanges') {
      return Promise.resolve(jsonResponse({ exchanges: [], serverTime: 0 }));
    }
    return Promise.reject(new Error(`Unhandled request: ${key}`));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function flushLoad(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }
}

async function advanceTime(totalMs: number, stepMs = 500): Promise<void> {
  let remaining = totalMs;
  while (remaining > 0) {
    const step = Math.min(stepMs, remaining);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(step);
    });
    remaining -= step;
  }
}

async function renderMarket(
  settlement: SettlementStateView,
  routes: Record<string, RouteHandler> = {},
  account: AccountView = ACCOUNT,
) {
  const fetchMock = stubFetch(settlement, routes, account);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper(): ReactElement {
    return (
      <QueryClientProvider client={queryClient}>
        <Onboarding />
      </QueryClientProvider>
    );
  }
  const result = render(<Wrapper />);
  await flushLoad();
  fireEvent.click(screen.getByRole('button', { name: 'Рынок' }));
  await flushLoad();
  return { ...result, fetchMock };
}

function offerRow(id: string): HTMLElement {
  const row = document.querySelector(`[data-offer-id="${id}"]`);
  if (!row) {
    throw new Error(`No offer row for "${id}"`);
  }
  return row as HTMLElement;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('OfferBoard — listing and ownership (§14)', () => {
  it("lists open offers, marks the caller's own, and offers Accept only on others'", async () => {
    const mine = offerFixture({ id: 'offer-mine', mine: true, fromSettlementId: 'set-1' });
    const theirs = offerFixture({ id: 'offer-theirs', mine: false });
    await renderMarket(settlementFixture(), {
      'GET /api/market/offers': () => jsonResponse({ offers: [mine, theirs], serverTime: 0 }),
    });

    const mineRow = offerRow('offer-mine');
    expect(
      within(mineRow).getByText(
        marketRu.board.trade
          .replace('{{giveAmount}}', '100')
          .replace('{{giveResource}}', resourcesRu.scrap)
          .replace('{{wantAmount}}', '50')
          .replace('{{wantResource}}', resourcesRu.fuel),
      ),
    ).toBeInTheDocument();
    expect(within(mineRow).getByText(marketRu.board.mineBadge)).toBeInTheDocument();
    expect(within(mineRow).getByText(marketRu.board.cancel)).toBeInTheDocument();
    expect(within(mineRow).queryByText(marketRu.board.accept)).not.toBeInTheDocument();

    const theirsRow = offerRow('offer-theirs');
    expect(within(theirsRow).getByText(marketRu.board.accept)).toBeInTheDocument();
    expect(within(theirsRow).queryByText(marketRu.board.cancel)).not.toBeInTheDocument();
    expect(within(theirsRow).queryByText(marketRu.board.mineBadge)).not.toBeInTheDocument();
  });

  it('cancelling posts to the cancel endpoint and the offer disappears once the board refetches', async () => {
    const mine = offerFixture({ id: 'offer-mine', mine: true, fromSettlementId: 'set-1' });
    let offersCallCount = 0;
    const { fetchMock } = await renderMarket(settlementFixture(), {
      'GET /api/market/offers': () => {
        offersCallCount += 1;
        return jsonResponse({ offers: offersCallCount === 1 ? [mine] : [], serverTime: 0 });
      },
      'POST /api/market/offers/offer-mine/cancel': () =>
        jsonResponse({
          offer: { ...mine, status: 'cancelled' },
          refunded: 100,
          lost: 0,
        }),
    });

    fireEvent.click(within(offerRow('offer-mine')).getByText(marketRu.board.cancel));
    await flushLoad();

    const call = fetchMock.mock.calls.find(
      ([url, init]) =>
        url === '/api/market/offers/offer-mine/cancel' &&
        (init as RequestInit | undefined)?.method === 'POST',
    );
    expect(call).toBeDefined();
    expect(document.querySelector('[data-offer-id="offer-mine"]')).toBeNull();
  });
});

describe('CreateOfferForm — the ratio guard (§14)', () => {
  it('refuses an offer outside the ratio cap BEFORE submission, at the exact configured boundary', async () => {
    // scrap and fuel share weight 1 in `valueWeights`, so the raw amount ratio IS the
    // weighted-value ratio — the cleanest possible boundary case. Both amounts are derived
    // from `config.market.maxOfferRatio` itself, not hardcoded, so a retune of the cap would
    // move this test's boundary along with it.
    const { maxOfferRatio } = DEFAULT_CONFIG.market;
    const base = 100;
    const legalGive = { resource: 'scrap' as const, amount: base * maxOfferRatio };
    const legalWant = { resource: 'fuel' as const, amount: base }; // ratio == maxOfferRatio exactly
    const illegalGive = { resource: 'scrap' as const, amount: base * maxOfferRatio + 1 };
    const illegalWant = { resource: 'fuel' as const, amount: base }; // ratio just above maxOfferRatio
    expect(isOfferRatioLegal(DEFAULT_CONFIG, legalGive, legalWant)).toBe(true);
    expect(isOfferRatioLegal(DEFAULT_CONFIG, illegalGive, illegalWant)).toBe(false);

    await renderMarket(settlementFixture());

    fireEvent.change(screen.getByLabelText(marketRu.createOffer.giveAmountLabel), {
      target: { value: String(illegalGive.amount) },
    });
    fireEvent.change(screen.getByLabelText(marketRu.createOffer.wantAmountLabel), {
      target: { value: String(illegalWant.amount) },
    });
    expect(screen.getByText(errorsRu.market.ratioOutOfRange)).toBeInTheDocument();
    expect(screen.getByText(marketRu.createOffer.submit)).toBeDisabled();

    fireEvent.change(screen.getByLabelText(marketRu.createOffer.giveAmountLabel), {
      target: { value: String(legalGive.amount) },
    });
    fireEvent.change(screen.getByLabelText(marketRu.createOffer.wantAmountLabel), {
      target: { value: String(legalWant.amount) },
    });
    expect(screen.queryByText(errorsRu.market.ratioOutOfRange)).not.toBeInTheDocument();
    expect(screen.getByText(marketRu.createOffer.submit)).not.toBeDisabled();
  });

  it('submitting a legal offer posts {fromSettlementId, give, want} to the create-offer endpoint', async () => {
    const settlement = settlementFixture();
    const { fetchMock } = await renderMarket(settlement, {
      'POST /api/market/offers': () =>
        jsonResponse({
          id: 'offer-new',
          fromSettlementId: settlement.id,
          give: { resource: 'scrap', amount: 200 },
          want: { resource: 'fuel', amount: 100 },
          merchantsNeeded: 1,
          status: 'open',
          createdAt: 0,
          expiresAt: 172_800_000,
          serverTime: 0,
        }),
    });

    fireEvent.change(screen.getByLabelText(marketRu.createOffer.giveAmountLabel), {
      target: { value: '200' },
    });
    fireEvent.change(screen.getByLabelText(marketRu.createOffer.wantAmountLabel), {
      target: { value: '100' },
    });
    fireEvent.click(screen.getByText(marketRu.createOffer.submit));
    await flushLoad();

    const call = fetchMock.mock.calls.find(
      ([url, init]) =>
        url === '/api/market/offers' && (init as RequestInit | undefined)?.method === 'POST',
    );
    expect(call).toBeDefined();
    expect(parseBody(call?.[1] as RequestInit)).toEqual({
      fromSettlementId: settlement.id,
      give: { resource: 'scrap', amount: 200 },
      want: { resource: 'fuel', amount: 100 },
    });
  });
});

describe('ExchangeForm — output, spread, and merchant availability (§14)', () => {
  it('shows the output and the spread loss matching exchangeOutput, and both update as the amount changes', async () => {
    await renderMarket(settlementFixture());

    fireEvent.change(screen.getByLabelText(marketRu.exchangeForm.toLabel), {
      target: { value: 'electronics' },
    });
    fireEvent.change(screen.getByLabelText(marketRu.exchangeForm.amountLabel), {
      target: { value: '100' },
    });

    const output100 = exchangeOutput(DEFAULT_CONFIG, 'scrap', 'electronics', 100);
    const loss100 =
      weightedResourceValue(DEFAULT_CONFIG, 'scrap', 100) -
      weightedResourceValue(DEFAULT_CONFIG, 'electronics', output100);
    expect(
      screen.getByText(
        marketRu.exchangeForm.outputPreview
          .replace('{{output}}', floorForDisplay(output100).toLocaleString('ru-RU'))
          .replace('{{to}}', resourcesRu.electronics),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        marketRu.exchangeForm.spreadLoss
          .replace('{{percent}}', String(Math.round(DEFAULT_CONFIG.market.exchangeSpread * 100)))
          .replace('{{lossValue}}', floorForDisplay(loss100).toLocaleString('ru-RU')),
      ),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(marketRu.exchangeForm.amountLabel), {
      target: { value: '200' },
    });
    const output200 = exchangeOutput(DEFAULT_CONFIG, 'scrap', 'electronics', 200);
    expect(output200).not.toBe(output100);
    expect(
      screen.getByText(
        marketRu.exchangeForm.outputPreview
          .replace('{{output}}', floorForDisplay(output200).toLocaleString('ru-RU'))
          .replace('{{to}}', resourcesRu.electronics),
      ),
    ).toBeInTheDocument();
  });

  it('free merchants render as merchantsTotal - merchantsBusy, and an amount needing more merchants than are free surfaces notEnoughMerchants', async () => {
    const settlement = settlementFixture({ merchantsTotal: 1, merchantsBusy: 0 });
    await renderMarket(settlement);

    expect(
      screen.getByText(
        marketRu.exchangeForm.merchantAvailability
          .replace('{{free}}', '1')
          .replace('{{total}}', '1'),
      ),
    ).toBeInTheDocument();

    // Raiders carry 1000/merchant (`merchant.capacityByFaction`) — an amount just over that
    // needs a second merchant, which this settlement (free: 1) does not have.
    const amount = DEFAULT_CONFIG.merchant.capacityByFaction.raiders + 1;
    const needed = merchantsNeededFor(DEFAULT_CONFIG, 'raiders', amount);
    expect(needed).toBeGreaterThan(1);

    fireEvent.change(screen.getByLabelText(marketRu.exchangeForm.amountLabel), {
      target: { value: String(amount) },
    });

    expect(screen.getByText(errorsRu.market.notEnoughMerchants)).toBeInTheDocument();
    expect(screen.getByText(marketRu.exchangeForm.submit)).toBeDisabled();
  });

  it('starting an exchange renders a live countdown that, exactly at zero, triggers a refetch of GET /api/market/exchanges — not just a decreasing timer', async () => {
    const settlement = settlementFixture({ merchantsTotal: 5, merchantsBusy: 0 });
    const output = exchangeOutput(DEFAULT_CONFIG, 'scrap', 'fuel', 10);
    const pendingExchange = {
      id: 'exchange-1',
      settlementId: settlement.id,
      from: 'scrap',
      to: 'fuel',
      amount: 10,
      output,
      merchantsOccupied: 1,
      status: 'pending',
      startedAt: 0,
      completesAt: 60_000,
      serverTime: 0,
    };

    // `GET /api/market/exchanges` (M3e.6's real, reloadable query — replacing the earlier
    // component-state workaround): empty at initial load, lists the exchange once the
    // successful `startExchange` invalidates it, and goes empty again once the countdown's
    // OWN refetch lands past the server's completion — `listExchanges` never returns a
    // `completed` row, so "gone from the list" IS "resolved", exactly like `OfferBoard`'s own
    // per-offer countdown.
    let exchangesCallCount = 0;
    await renderMarket(settlement, {
      'GET /api/market/exchanges': () => {
        exchangesCallCount += 1;
        return jsonResponse({
          exchanges:
            exchangesCallCount === 1 ? [] : exchangesCallCount === 2 ? [pendingExchange] : [],
          serverTime: exchangesCallCount <= 2 ? 0 : 65_000,
        });
      },
      'POST /api/market/exchange': () => jsonResponse(pendingExchange),
    });

    fireEvent.change(screen.getByLabelText(marketRu.exchangeForm.amountLabel), {
      target: { value: '10' },
    });
    fireEvent.click(screen.getByText(marketRu.exchangeForm.submit));
    await flushLoad();

    expect(
      screen.getByText(marketRu.exchangeForm.completesIn.replace('{{duration}}', '01:00')),
    ).toBeInTheDocument();
    expect(exchangesCallCount).toBe(2);

    // The slope: the countdown visibly decreases.
    await advanceTime(1_000);
    expect(
      screen.getByText(marketRu.exchangeForm.completesIn.replace('{{duration}}', '00:59')),
    ).toBeInTheDocument();

    // Well short of the boundary: no refetch yet.
    await advanceTime(57_000);
    await flushLoad();
    expect(exchangesCallCount).toBe(2);

    // The boundary: crossing zero plus the grace period triggers the countdown's own refetch
    // — the standing M1c/M3e lesson is to assert exactly this transition, not merely that the
    // number on screen was decreasing.
    await advanceTime(4_000);
    await flushLoad();
    expect(exchangesCallCount).toBe(3);
    expect(document.querySelector('.market-exchange-form__pending')).toBeNull();
  });
});
