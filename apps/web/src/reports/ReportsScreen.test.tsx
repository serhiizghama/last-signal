import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { io } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MapView, ReportsPageView, ReportView } from '../api/types';
import reportsRu from '../i18n/locales/ru/reports.json';
import { resetSocketForTests } from '../realtime/socketClient';
import { useReportsRealtime } from '../realtime/useReportsRealtime';
import { ReportDetail } from './ReportDetail';
import type {
  BuildingDestroyedPayload,
  DefensePayload,
  OasisRaidBattlePayload,
  OasisRaidTargetNotFoundPayload,
  RaidAssaultBattlePayload,
  RaidAssaultTargetNotFoundPayload,
  ScoutCombatPayload,
  ScoutDetectedPayload,
  ScoutTargetNotFoundPayload,
  SettleFailedPayload,
  SettleFailureReason,
  SettleFoundedPayload,
  StarvationOwnerPayload,
  StarvationSupporterPayload,
  SupportLossPayload,
  TradePayload,
} from './reportPayload';
import { ReportsScreen } from './ReportsScreen';

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

function emptyPage(overrides: Partial<ReportsPageView> = {}): ReportsPageView {
  return { reports: [], nextCursor: null, unreadCount: 0, serverTime: 0, ...overrides };
}

function scoutCombatPayload(overrides: Partial<ScoutCombatPayload> = {}): ScoutCombatPayload {
  return {
    movementId: 'move-1',
    fromSettlementId: 'set-own',
    toSettlementId: 'set-npc',
    target: { x: 3, y: -2 },
    atkPts: 10,
    defPts: 4,
    lossFraction: 0.2,
    losses: [{ unitType: 'lookout', count: 1 }],
    survivors: [{ unitType: 'lookout', count: 4 }],
    intel: {
      tier: 'base',
      resources: { scrap: 123, fuel: 45, electronics: 6, food: 789 },
      storageCaps: { scrap: 1000, fuel: 1000, electronics: 1000, food: 1000 },
      troops: [{ unitType: 'lookout', count: 2 }],
    },
    ...overrides,
  };
}

function scoutDetectedPayload(overrides: Partial<ScoutDetectedPayload> = {}): ScoutDetectedPayload {
  return {
    movementId: 'move-2',
    attackerSettlementId: 'set-npc',
    attackerAccountId: 'acc-npc',
    at: 5_000,
    ...overrides,
  };
}

function targetNotFoundPayload(
  overrides: Partial<ScoutTargetNotFoundPayload> = {},
): ScoutTargetNotFoundPayload {
  return {
    movementId: 'move-3',
    fromSettlementId: 'set-own',
    target: { x: 9, y: 9 },
    reason: 'targetNotFound',
    ...overrides,
  };
}

// The §0 loot row's own worked numbers (`docs/M3_DESIGN_DECISIONS.md`) — 93 surviving Brutes
// vs a Torcher-20 defence behind a Hidden Cache L5, reused verbatim rather than inventing a
// fresh set of army numbers, so a reader who knows that table can sanity-check this fixture at
// a glance.
function raidAssaultBattlePayload(
  overrides: Partial<RaidAssaultBattlePayload> = {},
): RaidAssaultBattlePayload {
  return {
    movementId: 'move-raid-1',
    fromSettlementId: 'set-own',
    toSettlementId: 'set-npc',
    target: { x: 3, y: -2 },
    kind: 'raid',
    attacker: {
      sent: [{ unitType: 'brute', count: 100 }],
      losses: [{ unitType: 'brute', count: 7 }],
      survivors: [{ unitType: 'brute', count: 93 }],
    },
    defenderLosses: [{ unitType: 'torcher', count: 19 }],
    atkPts: 4000,
    defPts: 700,
    x: 0.073208,
    attackerLossFraction: 0.068214,
    defenderLossFraction: 0.931786,
    wallFactor: 1,
    defenderWallLevel: 0,
    attackerPrevailed: true,
    lootCapacity: 5580,
    loot: { scrap: 2335.7, fuel: 535.7, electronics: 0, food: 1335.7 },
    lootCapacityBound: false,
    hiddenCacheProtection: 664.3,
    ...overrides,
  };
}

function raidAssaultTargetNotFoundPayload(
  overrides: Partial<RaidAssaultTargetNotFoundPayload> = {},
): RaidAssaultTargetNotFoundPayload {
  return {
    movementId: 'move-raid-2',
    fromSettlementId: 'set-own',
    target: { x: 5, y: 5 },
    reason: 'targetNotFound',
    ...overrides,
  };
}

function defensePayload(overrides: Partial<DefensePayload> = {}): DefensePayload {
  return {
    movementId: 'move-def-1',
    fromSettlementId: 'set-npc',
    toSettlementId: 'set-own',
    attackerAccountId: 'acc-npc',
    target: { x: 1, y: 1 },
    kind: 'assault',
    attacker: {
      sent: [{ unitType: 'brute', count: 50 }],
      losses: [{ unitType: 'brute', count: 50 }],
      survivors: [],
    },
    home: {
      losses: [{ unitType: 'torcher', count: 5 }],
      survivors: [{ unitType: 'torcher', count: 15 }],
    },
    stationedLosses: [
      {
        ownerAccountId: 'acc-npc',
        fromSettlementId: 'set-npc',
        losses: [{ unitType: 'torcher', count: 2 }],
      },
    ],
    lootTaken: { scrap: 0, fuel: 0, electronics: 0, food: 0 },
    atkPts: 2000,
    defPts: 2500,
    x: 1,
    attackerLossFraction: 1,
    defenderLossFraction: 0.1,
    wallFactor: 1,
    defenderWallLevel: 5,
    attackerPrevailed: false,
    ...overrides,
  };
}

function supportLossPayload(overrides: Partial<SupportLossPayload> = {}): SupportLossPayload {
  return {
    movementId: 'move-sup-1',
    hostSettlementId: 'set-npc',
    at: 12_000,
    losses: [{ unitType: 'torcher', count: 3 }],
    ...overrides,
  };
}

function oasisRaidBattlePayload(
  overrides: Partial<OasisRaidBattlePayload> = {},
): OasisRaidBattlePayload {
  return {
    movementId: 'move-oasis-1',
    fromSettlementId: 'set-own',
    toOasisId: 'oasis-1',
    target: { x: 7, y: 7 },
    kind: 'raid',
    attacker: {
      sent: [{ unitType: 'brute', count: 20 }],
      losses: [{ unitType: 'brute', count: 2 }],
      survivors: [{ unitType: 'brute', count: 18 }],
    },
    defendersMet: [{ unitType: 'feralDog', count: 15 }],
    defenderLosses: [{ unitType: 'feralDog', count: 15 }],
    atkPts: 800,
    defPts: 375,
    x: 0.3,
    attackerLossFraction: 0.1,
    defenderLossFraction: 1,
    wallFactor: 1,
    defenderWallLevel: 0,
    attackerPrevailed: true,
    lootCapacity: 1080,
    lootCapacityBound: false,
    foodTaken: 900,
    ...overrides,
  };
}

function oasisRaidTargetNotFoundPayload(
  overrides: Partial<OasisRaidTargetNotFoundPayload> = {},
): OasisRaidTargetNotFoundPayload {
  return {
    movementId: 'move-oasis-2',
    fromSettlementId: 'set-own',
    target: { x: 8, y: 8 },
    reason: 'targetNotFound',
    ...overrides,
  };
}

function buildingDestroyedPayload(
  overrides: Partial<BuildingDestroyedPayload> = {},
): BuildingDestroyedPayload {
  return {
    movementId: 'move-bd-1',
    fromSettlementId: 'set-npc',
    toSettlementId: 'set-own',
    wallLevelBefore: 10,
    wallLevelAfter: 7,
    siegeTarget: 'warehouse',
    targetLevelBefore: 5,
    targetLevelAfter: 4,
    storageClamped: { scrap: 120, fuel: 0, electronics: 0, food: 0 },
    ...overrides,
  };
}

function starvationOwnerPayload(
  overrides: Partial<StarvationOwnerPayload> = {},
): StarvationOwnerPayload {
  return {
    settlementId: 'set-own',
    at: 20_000,
    killedTroops: [{ unitType: 'lookout', count: 1 }],
    killedStationed: [
      {
        ownerAccountId: 'acc-npc',
        fromSettlementId: 'set-npc',
        troops: [{ unitType: 'torcher', count: 2 }],
      },
    ],
    ...overrides,
  };
}

function starvationSupporterPayload(
  overrides: Partial<StarvationSupporterPayload> = {},
): StarvationSupporterPayload {
  return {
    settlementId: 'set-npc',
    fromSettlementId: 'set-own',
    at: 21_000,
    killedTroops: [{ unitType: 'torcher', count: 4 }],
    ...overrides,
  };
}

function settleFoundedPayload(overrides: Partial<SettleFoundedPayload> = {}): SettleFoundedPayload {
  return {
    movementId: 'move-settle-1',
    fromSettlementId: 'set-own',
    target: { x: 20, y: 20 },
    founded: true,
    newSettlementId: 'set-new',
    ...overrides,
  };
}

function settleFailedPayload(
  reason: SettleFailureReason,
  overrides: Partial<SettleFailedPayload> = {},
): SettleFailedPayload {
  return {
    movementId: 'move-settle-2',
    fromSettlementId: 'set-own',
    target: { x: 21, y: 21 },
    founded: false,
    reason,
    ...overrides,
  };
}

function tradePayload(overrides: Partial<TradePayload> = {}): TradePayload {
  return {
    tradeOfferId: 'offer-1',
    merchantsFreed: false,
    ...overrides,
  };
}

function reportFixture(overrides: Partial<ReportView> = {}): ReportView {
  return {
    id: 'rep-1',
    type: 'scout',
    read: false,
    createdAt: 1_000,
    payload: scoutCombatPayload() as unknown as Record<string, unknown>,
    serverTime: 2_000,
    ...overrides,
  };
}

const MAP_VIEW: MapView = {
  world: { seed: 'reports-test-seed', roundNumber: 1, act: 1, serverTime: 0 },
  settlements: [
    {
      id: 'set-npc',
      x: 3,
      y: -2,
      name: 'Форпост',
      ownerAccountId: 'acc-npc',
      ownerName: 'Странник',
      ownerFaction: 'engineers',
      ownerSide: 'silence',
    },
    // The `settle` report's own `newSettlementId` (M3e.5) — a freshly founded settlement is
    // ordinary public map data the instant it exists (§5), so `SettleReportBody` resolves its
    // name the same way `ScoutDetectedReportBody` resolves an attacker's.
    {
      id: 'set-new',
      x: 20,
      y: 20,
      name: 'Форт-Юг',
      ownerAccountId: 'acc-own',
      ownerName: 'Игрок',
      ownerFaction: 'raiders',
      ownerSide: 'beacon',
    },
  ],
  oases: [],
};

type RouteHandler = () => Response;
type PageSource = () => ReportsPageView;

function stubReportsFetch(
  routes: Record<string, RouteHandler>,
  listPage: PageSource,
  unreadPage: PageSource,
): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const key = `${method} ${url}`;
    const route = routes[key];
    if (route) {
      return Promise.resolve(route());
    }
    if (method === 'GET' && url === '/api/reports') {
      return Promise.resolve(jsonResponse(listPage()));
    }
    if (method === 'GET' && url === '/api/reports?limit=1') {
      return Promise.resolve(jsonResponse(unreadPage()));
    }
    if (method === 'GET' && url === '/api/map') {
      return Promise.resolve(jsonResponse(MAP_VIEW));
    }
    return Promise.reject(new Error(`Unhandled request: ${key}`));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderReportsScreen(
  routes: Record<string, RouteHandler> = {},
  listPage: PageSource = emptyPage,
  unreadPage: PageSource = listPage,
): { fetchMock: ReturnType<typeof vi.fn>; queryClient: QueryClient } & ReturnType<typeof render> {
  const fetchMock = stubReportsFetch(routes, listPage, unreadPage);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper(): ReactElement {
    return (
      <QueryClientProvider client={queryClient}>
        <ReportsScreen onNavigateTab={vi.fn()} />
      </QueryClientProvider>
    );
  }
  return { ...render(<Wrapper />), fetchMock, queryClient };
}

/** Only the live-update test needs the realtime subscription — mirrors production's `SettlementGate`, which mounts `useReportsRealtime` alongside whichever screen is active. */
function renderReportsScreenWithRealtime(
  routes: Record<string, RouteHandler>,
  listPage: PageSource,
  unreadPage: PageSource,
): { fetchMock: ReturnType<typeof vi.fn>; queryClient: QueryClient } & ReturnType<typeof render> {
  const fetchMock = stubReportsFetch(routes, listPage, unreadPage);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Harness(): ReactElement {
    useReportsRealtime();
    return <ReportsScreen onNavigateTab={vi.fn()} />;
  }
  function Wrapper(): ReactElement {
    return (
      <QueryClientProvider client={queryClient}>
        <Harness />
      </QueryClientProvider>
    );
  }
  return { ...render(<Wrapper />), fetchMock, queryClient };
}

function reportsNavButton(): HTMLElement {
  return screen.getByRole('button', { name: new RegExp(reportsRu.title) });
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetSocketForTests();
});

describe('ReportsScreen — list', () => {
  it('renders reports newest-first with unread state visually distinct, and load more requests the next page with the returned cursor', async () => {
    const page1: ReportsPageView = {
      reports: [
        reportFixture({
          id: 'rep-new',
          type: 'scoutDetected',
          read: false,
          createdAt: 2_000,
          payload: scoutDetectedPayload() as unknown as Record<string, unknown>,
        }),
        reportFixture({ id: 'rep-old', type: 'scout', read: true, createdAt: 1_000 }),
      ],
      nextCursor: 'cursor-abc',
      unreadCount: 1,
      serverTime: 0,
    };
    const page2: ReportsPageView = {
      reports: [
        reportFixture({
          id: 'rep-oldest',
          type: 'scoutFailed',
          read: true,
          createdAt: 500,
          payload: targetNotFoundPayload() as unknown as Record<string, unknown>,
        }),
      ],
      nextCursor: null,
      unreadCount: 1,
      serverTime: 0,
    };

    const { container, fetchMock } = renderReportsScreen(
      { 'GET /api/reports?cursor=cursor-abc': () => jsonResponse(page2) },
      () => page1,
    );

    await screen.findByText(reportsRu.list.scoutDetected);
    const rows = () => Array.from(container.querySelectorAll('.report-row'));
    // Newest first: the detected report (createdAt 2000) before the older scout report (1000).
    expect(rows()[0]).toHaveTextContent(reportsRu.list.scoutDetected);
    expect(rows()[1]).toHaveTextContent(reportsRu.list.scout);
    expect(rows()[0]).toHaveClass('report-row--unread');
    expect(rows()[1]).not.toHaveClass('report-row--unread');

    expect(screen.queryByText(reportsRu.list.scoutFailed)).not.toBeInTheDocument();

    fireEvent.click(screen.getByText(reportsRu.loadMore));

    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([url]) => url === '/api/reports?cursor=cursor-abc')).toBe(
        true,
      );
    });

    expect(await screen.findByText(reportsRu.list.scoutFailed)).toBeInTheDocument();
    // No further cursor: the affordance disappears once the last page is loaded.
    expect(screen.queryByText(reportsRu.loadMore)).not.toBeInTheDocument();
  });

  it('shows the empty state when the account has no reports', async () => {
    renderReportsScreen();
    expect(await screen.findByText(reportsRu.empty)).toBeInTheDocument();
  });
});

describe('ReportsScreen — read-on-open and the unread badge', () => {
  it('opening an unread report calls GET /api/reports/:id and the unread badge drops accordingly', async () => {
    let read = false;
    const currentReport = (): ReportView =>
      reportFixture({ id: 'rep-1', type: 'scout', read, createdAt: 1_000 });
    const page = (): ReportsPageView => ({
      reports: [currentReport()],
      nextCursor: null,
      unreadCount: read ? 0 : 1,
      serverTime: 0,
    });

    const { fetchMock } = renderReportsScreen(
      {
        'GET /api/reports/rep-1': () => {
          read = true;
          return jsonResponse({ ...currentReport(), read: true });
        },
      },
      page,
    );

    await screen.findByText(reportsRu.list.scout);
    expect(within(reportsNavButton()).getByText('1')).toBeInTheDocument();

    const row = screen.getByText(reportsRu.list.scout).closest('button');
    expect(row).toHaveClass('report-row--unread');
    fireEvent.click(row as HTMLElement);

    await waitFor(() => {
      expect(fetchMock.mock.calls.some(([url]) => url === '/api/reports/rep-1')).toBe(true);
    });

    expect(await screen.findByText(reportsRu.detail.scout.title)).toBeInTheDocument();
    await waitFor(() => {
      expect(within(reportsNavButton()).queryByText('1')).not.toBeInTheDocument();
    });
  });

  it('does not re-request an already-read report on open', async () => {
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [reportFixture({ id: 'rep-1', type: 'scout', read: true })],
        unreadCount: 0,
      });
    const { fetchMock } = renderReportsScreen({}, page);

    fireEvent.click(await screen.findByText(reportsRu.list.scout));
    expect(await screen.findByText(reportsRu.detail.scout.title)).toBeInTheDocument();

    expect(fetchMock.mock.calls.some(([url]) => url === '/api/reports/rep-1')).toBe(false);
  });
});

describe('ReportsScreen — report detail per type', () => {
  it('renders a scout report at base tier: sent/survivors/losses, resources/storage/troops always, and the explicit tier-unavailable message with no building list', async () => {
    const payload = scoutCombatPayload();
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-1',
            type: 'scout',
            read: false,
            payload: payload as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    const { container } = renderReportsScreen(
      { 'GET /api/reports/rep-1': () => jsonResponse({ ...reportFixture(), read: true }) },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.scout));
    await screen.findByText(reportsRu.detail.scout.title);

    const detail = container.querySelector('.report-detail') as HTMLElement;
    expect(detail.textContent).toContain('Дозорный ×4'); // survivors (4)
    expect(detail.textContent).toContain('Дозорный ×1'); // losses (1)
    expect(detail.textContent).toContain('Дозорный ×5'); // sent = losses(1) + survivors(4)

    const resources = container.querySelector('.report-detail__resources');
    expect(resources?.textContent).toContain('Металлолом');
    expect(resources?.textContent).toContain((123).toLocaleString('ru-RU'));
    expect(resources?.textContent).toContain((1000).toLocaleString('ru-RU'));

    expect(
      within(detail).getByText(reportsRu.detail.scout.buildingsUnavailable),
    ).toBeInTheDocument();
    expect(container.querySelector('.report-detail__buildings')).not.toBeInTheDocument();
  });

  it('renders a scout report at buildings tier with the full building list', async () => {
    const payload = scoutCombatPayload({
      intel: {
        tier: 'buildings',
        resources: { scrap: 10, fuel: 10, electronics: 10, food: 10 },
        storageCaps: { scrap: 500, fuel: 500, electronics: 500, food: 500 },
        troops: [],
        buildings: [
          { type: 'commandCenter', level: 3 },
          { type: 'warehouse', level: 2 },
        ],
      },
    });
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-1',
            type: 'scout',
            read: false,
            payload: payload as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    const { container } = renderReportsScreen(
      { 'GET /api/reports/rep-1': () => jsonResponse({ ...reportFixture(), read: true }) },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.scout));
    await screen.findByText(reportsRu.detail.scout.title);

    const detail = container.querySelector('.report-detail') as HTMLElement;
    expect(
      within(detail).queryByText(reportsRu.detail.scout.buildingsUnavailable),
    ).not.toBeInTheDocument();
    const buildings = container.querySelector('.report-detail__buildings');
    expect(buildings?.textContent).toContain('Штаб');
    expect(buildings?.textContent).toContain('Ур. 3');
    expect(buildings?.textContent).toContain('Склад');
    expect(buildings?.textContent).toContain('Ур. 2');
    expect(within(detail).getByText(reportsRu.detail.scout.noTroops)).toBeInTheDocument();
  });

  it('renders a scoutFailed report, distinguishing all-scouts-dead from target-not-found', async () => {
    const deadPayload = scoutCombatPayload({
      survivors: [],
      losses: [{ unitType: 'lookout', count: 3 }],
      intel: { tier: 'none' },
      reason: 'allScoutsDead',
    });
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-dead',
            type: 'scoutFailed',
            read: false,
            createdAt: 1_000,
            payload: deadPayload as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    const { container } = renderReportsScreen(
      { 'GET /api/reports/rep-dead': () => jsonResponse({ ...reportFixture(), read: true }) },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.scoutFailed));
    expect(await screen.findByText(reportsRu.detail.scoutFailed.allScoutsDead)).toBeInTheDocument();
    expect(screen.queryByText(reportsRu.detail.scoutFailed.targetNotFound)).not.toBeInTheDocument();
    expect(container.querySelector('.report-detail')?.textContent).toContain('Дозорный ×3');
  });

  it('renders a scoutFailed report for the target-not-found case with no combat detail', async () => {
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-gone',
            type: 'scoutFailed',
            read: false,
            createdAt: 1_000,
            payload: targetNotFoundPayload() as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    renderReportsScreen(
      { 'GET /api/reports/rep-gone': () => jsonResponse({ ...reportFixture(), read: true }) },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.scoutFailed));
    expect(
      await screen.findByText(reportsRu.detail.scoutFailed.targetNotFound),
    ).toBeInTheDocument();
    expect(screen.queryByText(reportsRu.detail.scoutFailed.allScoutsDead)).not.toBeInTheDocument();
    expect(screen.getByText('Цель: 9:9')).toBeInTheDocument();
  });

  it('renders a scoutDetected report naming the attacking settlement and owner via the public map data', async () => {
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-detected',
            type: 'scoutDetected',
            read: false,
            createdAt: 1_000,
            payload: scoutDetectedPayload() as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    renderReportsScreen(
      { 'GET /api/reports/rep-detected': () => jsonResponse({ ...reportFixture(), read: true }) },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.scoutDetected));
    await screen.findByText(reportsRu.detail.scoutDetected.title);

    expect(screen.getByText(/Форпост/)).toBeInTheDocument();
    expect(screen.getByText(/Странник/)).toBeInTheDocument();
  });
});

describe('ReportsScreen — M3e.5 report bodies', () => {
  it('renders an assault report (attacker side) with a siege pass and loot still in transit — no lootDelivered/lootLost yet, and no zero standing in for "delivered"', async () => {
    const payload = raidAssaultBattlePayload({
      kind: 'assault',
      wallLevelBefore: 10,
      wallLevelAfter: 7,
      siegeTarget: 'warehouse',
      targetLevelBefore: 5,
      targetLevelAfter: 4,
      wallPointsSpent: 68.28,
      wallPointsDiscarded: 11.72,
      buildingPointsSpent: 0,
      buildingPointsDiscarded: 0,
    });
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-assault',
            type: 'assault',
            read: false,
            payload: payload as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    const { container } = renderReportsScreen(
      { 'GET /api/reports/rep-assault': () => jsonResponse({ ...reportFixture(), read: true }) },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.assault));
    await screen.findByText(reportsRu.detail.raidAssault.titleAssault);

    const detail = container.querySelector('.report-detail') as HTMLElement;
    expect(detail.textContent).toContain('Громила ×100'); // sent
    expect(detail.textContent).toContain('Громила ×93'); // survivors
    expect(detail.textContent).toContain('Громила ×7'); // losses
    expect(detail.textContent).toContain('Поджигатель ×19'); // defender losses

    expect(detail.textContent).toContain('Стена: ур. 10 → ур. 7');
    expect(detail.textContent).toContain('Склад: ур. 5 → ур. 4');

    const loot = container.querySelector('.report-detail__resources') as HTMLElement;
    expect(loot.textContent).toContain(Math.floor(2335.7).toLocaleString('ru-RU'));

    // Not home yet: no delivered/lost section, and definitely no "0" standing in for it.
    expect(
      screen.queryByText(reportsRu.detail.raidAssault.lootDeliveredTitle),
    ).not.toBeInTheDocument();
    expect(screen.getByText(reportsRu.detail.raidAssault.lootPending)).toBeInTheDocument();
  });

  it('renders a raid report (attacker side) once the return leg has landed, with lootDelivered and lootLost', async () => {
    const payload = raidAssaultBattlePayload({
      lootDelivered: { scrap: 2000, fuel: 535.7, electronics: 0, food: 1335.7 },
      lootLost: { scrap: 335.7, fuel: 0, electronics: 0, food: 0 },
    });
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-raid',
            type: 'raid',
            read: false,
            payload: payload as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    const { container } = renderReportsScreen(
      { 'GET /api/reports/rep-raid': () => jsonResponse({ ...reportFixture(), read: true }) },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.raid));
    await screen.findByText(reportsRu.detail.raidAssault.titleRaid);

    expect(screen.getByText(reportsRu.detail.raidAssault.lootDeliveredTitle)).toBeInTheDocument();
    const detail = container.querySelector('.report-detail') as HTMLElement;
    expect(detail.textContent).toContain((2000).toLocaleString('ru-RU'));
    expect(detail.textContent).toContain(Math.floor(335.7).toLocaleString('ru-RU'));
    // No siege ran (raid): the plain wall-level line, not a wall-change line.
    expect(detail.textContent).toContain('Уровень стены цели: 0');
  });

  it('renders a raid report whose target vanished before arrival', async () => {
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-raid-gone',
            type: 'raid',
            read: false,
            payload: raidAssaultTargetNotFoundPayload() as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    renderReportsScreen(
      { 'GET /api/reports/rep-raid-gone': () => jsonResponse({ ...reportFixture(), read: true }) },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.raid));
    expect(
      await screen.findByText(reportsRu.detail.raidAssault.targetNotFound),
    ).toBeInTheDocument();
  });

  it("renders a defense report: attacker army, home garrison, and a named stationed contingent's losses", async () => {
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-defense',
            type: 'defense',
            read: false,
            payload: defensePayload() as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    const { container } = renderReportsScreen(
      { 'GET /api/reports/rep-defense': () => jsonResponse({ ...reportFixture(), read: true }) },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.defense));
    await screen.findByText(reportsRu.detail.defense.title);

    const detail = container.querySelector('.report-detail') as HTMLElement;
    expect(detail.textContent).toContain('Громила ×50'); // attacker's army
    expect(detail.textContent).toContain('Поджигатель ×15'); // home survivors
    expect(detail.textContent).toContain('Поджигатель ×5'); // home losses
    // The stationed contingent's owner, resolved via the public map data (same convention as
    // `scoutDetected`) — `set-npc`'s owner in `MAP_VIEW` is "Странник".
    expect(detail.textContent).toContain('Странник');
    expect(screen.getByText(reportsRu.detail.defense.defenderPrevailed)).toBeInTheDocument();
  });

  it('renders a supportLoss report naming the host settlement', async () => {
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-suploss',
            type: 'supportLoss',
            read: false,
            payload: supportLossPayload() as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    renderReportsScreen(
      { 'GET /api/reports/rep-suploss': () => jsonResponse({ ...reportFixture(), read: true }) },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.supportLoss));
    await screen.findByText(reportsRu.detail.supportLoss.title);
    expect(screen.getByText(/Форпост/)).toBeInTheDocument();
    expect(screen.getByText('Поджигатель ×3')).toBeInTheDocument();
  });

  it('renders an oasisRaid report: army, garrison met, and Food taken', async () => {
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-oasis',
            type: 'oasisRaid',
            read: false,
            payload: oasisRaidBattlePayload({
              lootDelivered: { scrap: 0, fuel: 0, electronics: 0, food: 850 },
              lootLost: { scrap: 0, fuel: 0, electronics: 0, food: 50 },
            }) as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    const { container } = renderReportsScreen(
      { 'GET /api/reports/rep-oasis': () => jsonResponse({ ...reportFixture(), read: true }) },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.oasisRaid));
    await screen.findByText(reportsRu.detail.oasisRaid.title);

    const detail = container.querySelector('.report-detail') as HTMLElement;
    expect(detail.textContent).toContain('Одичавший пёс ×15');
    expect(detail.textContent).toContain((900).toLocaleString('ru-RU')); // foodTaken
    expect(detail.textContent).toContain((850).toLocaleString('ru-RU')); // delivered
    expect(detail.textContent).toContain((50).toLocaleString('ru-RU')); // lost
  });

  it('renders an oasisRaid report whose oasis vanished before arrival', async () => {
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-oasis-gone',
            type: 'oasisRaid',
            read: false,
            payload: oasisRaidTargetNotFoundPayload() as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    renderReportsScreen(
      { 'GET /api/reports/rep-oasis-gone': () => jsonResponse({ ...reportFixture(), read: true }) },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.oasisRaid));
    expect(await screen.findByText(reportsRu.detail.oasisRaid.targetNotFound)).toBeInTheDocument();
  });

  it('renders a buildingDestroyed report with wall/target level before-after and the storage clamp', async () => {
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-bd',
            type: 'buildingDestroyed',
            read: false,
            payload: buildingDestroyedPayload() as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    const { container } = renderReportsScreen(
      { 'GET /api/reports/rep-bd': () => jsonResponse({ ...reportFixture(), read: true }) },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.buildingDestroyed));
    await screen.findByText(reportsRu.detail.buildingDestroyed.title);

    const detail = container.querySelector('.report-detail') as HTMLElement;
    expect(detail.textContent).toContain('Стена: ур. 10 → ур. 7');
    expect(detail.textContent).toContain('Склад: ур. 5 → ур. 4');
    expect(detail.textContent).toContain((120).toLocaleString('ru-RU'));
  });

  it('renders a buildingDestroyed report with an untouched storage cap as "no storage loss", not a zero', async () => {
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-bd-2',
            type: 'buildingDestroyed',
            read: false,
            payload: buildingDestroyedPayload({
              siegeTarget: 'barracks',
              storageClamped: { scrap: 0, fuel: 0, electronics: 0, food: 0 },
            }) as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    renderReportsScreen(
      { 'GET /api/reports/rep-bd-2': () => jsonResponse({ ...reportFixture(), read: true }) },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.buildingDestroyed));
    expect(
      await screen.findByText(reportsRu.detail.buildingDestroyed.noStorageLoss),
    ).toBeInTheDocument();
  });

  it('renders a starvation report for the settlement owner, with the stationed contingent named', async () => {
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-starve-owner',
            type: 'starvation',
            read: false,
            payload: starvationOwnerPayload() as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    const { container } = renderReportsScreen(
      {
        'GET /api/reports/rep-starve-owner': () => jsonResponse({ ...reportFixture(), read: true }),
      },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.starvation));
    await screen.findByText(reportsRu.detail.starvation.title);

    const detail = container.querySelector('.report-detail') as HTMLElement;
    expect(detail.textContent).toContain('Дозорный ×1');
    expect(detail.textContent).toContain('Странник');
    expect(detail.textContent).toContain('Поджигатель ×2');
  });

  it('renders a starvation report for a supporter, naming the host settlement', async () => {
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-starve-sup',
            type: 'starvation',
            read: false,
            payload: starvationSupporterPayload() as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    renderReportsScreen(
      { 'GET /api/reports/rep-starve-sup': () => jsonResponse({ ...reportFixture(), read: true }) },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.starvation));
    await screen.findByText(reportsRu.detail.starvation.title);
    expect(screen.getByText(/Форпост/)).toBeInTheDocument();
    expect(screen.getByText('Поджигатель ×4')).toBeInTheDocument();
  });

  it('renders a settle report on success, naming the new settlement', async () => {
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-settle-ok',
            type: 'settle',
            read: false,
            payload: settleFoundedPayload() as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    renderReportsScreen(
      { 'GET /api/reports/rep-settle-ok': () => jsonResponse({ ...reportFixture(), read: true }) },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.settle));
    expect(await screen.findByText(/Форт-Юг/)).toBeInTheDocument();
  });

  it('renders each settle failure reason with its own distinct explanation', async () => {
    const reasons: SettleFailureReason[] = [
      'tileOccupied',
      'tileNotSettleable',
      'settlementLimitReached',
    ];
    for (const reason of reasons) {
      const page = (): ReportsPageView =>
        emptyPage({
          reports: [
            reportFixture({
              id: `rep-settle-${reason}`,
              type: 'settle',
              read: false,
              payload: settleFailedPayload(reason) as unknown as Record<string, unknown>,
            }),
          ],
          unreadCount: 1,
        });

      const { unmount } = renderReportsScreen(
        {
          [`GET /api/reports/rep-settle-${reason}`]: () =>
            jsonResponse({ ...reportFixture(), read: true }),
        },
        page,
      );

      fireEvent.click(await screen.findByText(reportsRu.list.settle));
      expect(await screen.findByText(reportsRu.detail.settle.reason[reason])).toBeInTheDocument();
      // Each reason's text is genuinely distinct from the other two.
      for (const other of reasons.filter((r) => r !== reason)) {
        expect(screen.queryByText(reportsRu.detail.settle.reason[other])).not.toBeInTheDocument();
      }
      unmount();
    }
  });

  it('renders a trade report with only the delivery half present (merchants still in transit)', async () => {
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-trade-half1',
            type: 'trade',
            read: false,
            payload: tradePayload({
              resourcesDelivered: { scrap: 400, fuel: 0, electronics: 0, food: 0 },
              resourcesLost: { scrap: 0, fuel: 0, electronics: 0, food: 0 },
              merchantsFreed: false,
            }) as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    renderReportsScreen(
      {
        'GET /api/reports/rep-trade-half1': () => jsonResponse({ ...reportFixture(), read: true }),
      },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.trade));
    await screen.findByText(reportsRu.detail.trade.title);
    expect(screen.getByText((400).toLocaleString('ru-RU'), { exact: false })).toBeInTheDocument();
    expect(screen.getByText(reportsRu.detail.trade.noLost)).toBeInTheDocument();
    expect(screen.getByText(reportsRu.detail.trade.merchantsPending)).toBeInTheDocument();
  });

  it('renders a trade report with only the merchants-freed half present (delivery not landed yet)', async () => {
    const page = (): ReportsPageView =>
      emptyPage({
        reports: [
          reportFixture({
            id: 'rep-trade-half2',
            type: 'trade',
            read: false,
            payload: tradePayload({ merchantsFreed: true }) as unknown as Record<string, unknown>,
          }),
        ],
        unreadCount: 1,
      });

    renderReportsScreen(
      {
        'GET /api/reports/rep-trade-half2': () => jsonResponse({ ...reportFixture(), read: true }),
      },
      page,
    );

    fireEvent.click(await screen.findByText(reportsRu.list.trade));
    await screen.findByText(reportsRu.detail.trade.title);
    expect(screen.getByText(reportsRu.detail.trade.pendingDelivery)).toBeInTheDocument();
    expect(screen.getByText(reportsRu.detail.trade.merchantsFreed)).toBeInTheDocument();
    // No fabricated resource numbers for the half that hasn't happened yet.
    expect(screen.queryByText(reportsRu.detail.trade.deliveredTitle)).not.toBeInTheDocument();
  });
});

describe('ReportDetail — unrecognised report type', () => {
  it('degrades to just the back button rather than crashing, for a type this client build does not know', () => {
    const report: ReportView = {
      id: 'rep-unknown',
      type: 'aFutureReportType' as ReportView['type'],
      read: true,
      createdAt: 1_000,
      payload: { anything: 'goes' },
      serverTime: 2_000,
    };

    render(<ReportDetail report={report} onClose={vi.fn()} />);

    expect(screen.getByText(reportsRu.backToList)).toBeInTheDocument();
    expect(document.querySelector('.report-detail__body')).not.toBeInTheDocument();
  });
});

describe('ReportsScreen — live updates', () => {
  it('a reportArrived push refreshes the list and the unread badge without a reload', async () => {
    let currentPage: ReportsPageView = emptyPage();

    const { fetchMock } = renderReportsScreenWithRealtime(
      {},
      () => currentPage,
      () => currentPage,
    );

    await screen.findByText(reportsRu.empty);
    expect(within(reportsNavButton()).queryByText('1')).not.toBeInTheDocument();

    // Simulates the server side effect: a new report has actually been written, so the next
    // fetch of either endpoint reflects it — exactly what `reportArrived` is a hint to go get.
    currentPage = emptyPage({
      reports: [reportFixture({ id: 'rep-fresh', type: 'scout', read: false, createdAt: 9_000 })],
      unreadCount: 1,
    });

    const socket = vi.mocked(io).mock.results.at(-1)?.value as {
      __emitServerEvent: (event: string, payload?: unknown) => void;
    };
    socket.__emitServerEvent('reportArrived', { id: 'rep-fresh', type: 'scout', createdAt: 9_000 });

    expect(await screen.findByText(reportsRu.list.scout)).toBeInTheDocument();
    await waitFor(() => {
      expect(within(reportsNavButton()).getByText('1')).toBeInTheDocument();
    });

    // Proves this happened via a fresh fetch (the invalidation), not a page reload — the
    // component tree stays mounted throughout and the browser's `fetch` was actually called
    // again.
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/reports').length).toBeGreaterThan(
      1,
    );
  });
});
