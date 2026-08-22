import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Tile } from '@last-signal/game-core';
import {
  DEFAULT_CONFIG,
  canTerrainHostSettlement,
  isSettleable,
  terrainAt,
} from '@last-signal/game-core';

import type { AccountView, MapView, MovementView, SettlementStateView } from '../api/types';
import mapRu from '../i18n/locales/ru/map.json';
import { MapScreen } from './MapScreen';

// Mirrors `AttackForm.test.tsx`'s own fixture/render-harness conventions (each file in this
// directory keeps its own copy, per that file's own comment) — scoped to M3e.6's settle flow
// (§13/§17) so it doesn't grow `MapScreen.test.tsx`/`AttackForm.test.tsx` further.

const ACCOUNT: AccountView = {
  id: 'acc-own',
  name: 'Скиталец',
  isGuest: false,
  faction: 'raiders',
  side: 'beacon',
  contribution: 0,
  medals: [],
  createdAt: 0,
};

const WORLD_SEED = 'settle-flow-test-seed';
const OWN_TILE: Tile = { x: 0, y: 0 };

/**
 * Every tile at EXACTLY Chebyshev `distance` from `center` — an expanding-ring scan (rather
 * than a flat square scan) so the first match found is the CLOSEST one satisfying the
 * predicate, not merely the first one encountered in row-major order. This matters here
 * because the fixture tiles below must land inside the Map screen's own culled viewport
 * range (`computeVisibleTileRange`, roughly ±7 tiles around the fallback 360×480 viewport at
 * 1x zoom) — a flat scan up to a generous radius can "find" a legal tile far outside that
 * range and the test would never see a `.map-tile` for it at all.
 */
function ringTiles(center: Tile, distance: number): Tile[] {
  if (distance === 0) {
    return [center];
  }
  const tiles: Tile[] = [];
  for (let dx = -distance; dx <= distance; dx += 1) {
    tiles.push({ x: center.x + dx, y: center.y - distance });
    tiles.push({ x: center.x + dx, y: center.y + distance });
  }
  for (let dy = -distance + 1; dy <= distance - 1; dy += 1) {
    tiles.push({ x: center.x - distance, y: center.y + dy });
    tiles.push({ x: center.x + distance, y: center.y + dy });
  }
  return tiles;
}

function isHostableTerrain(tile: Tile): boolean {
  return canTerrainHostSettlement(terrainAt(DEFAULT_CONFIG, WORLD_SEED, tile.x, tile.y));
}

function findAtDistance(
  center: Tile,
  minD: number,
  maxD: number,
  predicate: (tile: Tile) => boolean,
): Tile | undefined {
  for (let distance = minD; distance <= maxD; distance += 1) {
    const found = ringTiles(center, distance).find(predicate);
    if (found) {
      return found;
    }
  }
  return undefined;
}

const { minDistance } = DEFAULT_CONFIG.map.settlement;
// Comfortably inside the ~±7-tile visible range at the fallback viewport/1x zoom, and well
// clear of the map's own edge (`DEFAULT_CONFIG.map.radius`, 30).
const VIEWPORT_SAFE_RADIUS = 6;

// The CLOSEST tile at or beyond `minDistance` with hostable terrain — legal per `isSettleable`
// for exactly the reason §13 states it: on-grid, non-toxic, far enough from every existing
// settlement.
const LEGAL_TILE = findAtDistance(OWN_TILE, minDistance, VIEWPORT_SAFE_RADIUS, isHostableTerrain);
if (!LEGAL_TILE) {
  throw new Error(
    'SettleFlow.test.tsx: no legal tile found near the own settlement — widen VIEWPORT_SAFE_RADIUS',
  );
}

// The CLOSEST tile strictly inside `minDistance` (and not the settlement's own tile) with
// otherwise-hostable terrain — illegal per `isSettleable` for the distance rule alone,
// isolating the "too close to an existing settlement" case from the terrain rule.
const TOO_CLOSE_TILE = findAtDistance(OWN_TILE, 1, minDistance - 1, isHostableTerrain);
if (!TOO_CLOSE_TILE) {
  throw new Error('SettleFlow.test.tsx: no too-close tile found near the own settlement');
}

// Sanity: both fixtures actually exercise the rule they claim to, against `isSettleable`
// itself — never trusted by construction alone.
function isSettleableAt(tile: Tile): boolean {
  return isSettleable(DEFAULT_CONFIG, {
    tile,
    terrain: terrainAt(DEFAULT_CONFIG, WORLD_SEED, tile.x, tile.y),
    isOasis: false,
    existingSettlements: [OWN_TILE],
  });
}
if (!isSettleableAt(LEGAL_TILE)) {
  throw new Error('SettleFlow.test.tsx: LEGAL_TILE is not actually legal per isSettleable');
}
if (isSettleableAt(TOO_CLOSE_TILE)) {
  throw new Error('SettleFlow.test.tsx: TOO_CLOSE_TILE is not actually illegal per isSettleable');
}

function settlementFixture(overrides: Partial<SettlementStateView> = {}): SettlementStateView {
  return {
    id: 'set-own',
    name: 'Форт Скитальца',
    x: OWN_TILE.x,
    y: OWN_TILE.y,
    buildings: [],
    resources: { values: { scrap: 0, fuel: 0, electronics: 0, food: 0 }, lastCalcAt: 0 },
    ratesPerHour: { scrap: 0, fuel: 0, electronics: 0, food: 0 },
    netFoodPerHour: 0,
    storageCaps: { scrap: 0, fuel: 0, electronics: 0, food: 0 },
    buildQueue: [],
    troops: [],
    awayTroops: [],
    stationedTroops: [],
    trainingQueue: [],
    influence: 0,
    merchantsTotal: 0,
    merchantsBusy: 0,
    serverTime: 0,
    ...overrides,
  };
}

function mapViewFixture(overrides: Partial<MapView> = {}): MapView {
  return {
    world: { seed: WORLD_SEED, roundNumber: 1, act: 1, serverTime: 0 },
    settlements: [
      {
        id: 'set-own',
        x: OWN_TILE.x,
        y: OWN_TILE.y,
        name: 'Форт Скитальца',
        ownerAccountId: ACCOUNT.id,
        ownerName: ACCOUNT.name,
        ownerFaction: 'raiders',
        ownerSide: 'beacon',
      },
    ],
    oases: [],
    ...overrides,
  };
}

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

type RouteHandler = () => Response;

function stubMapFetch(
  mapView: MapView,
  routes: Record<string, RouteHandler> = {},
): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const key = `${method} ${url}`;
    const route = routes[key];
    if (route) {
      return Promise.resolve(route());
    }
    if (method === 'GET' && url === '/api/map') {
      return Promise.resolve(jsonResponse(mapView));
    }
    if (method === 'GET' && url === '/api/movements/mine') {
      return Promise.resolve(jsonResponse([] satisfies MovementView[]));
    }
    if (method === 'GET' && url === '/api/movements/stationed') {
      return Promise.resolve(jsonResponse({ contingents: [] }));
    }
    if (method === 'GET' && url.startsWith('/api/reports')) {
      return Promise.resolve(
        jsonResponse({ reports: [], nextCursor: null, unreadCount: 0, serverTime: 0 }),
      );
    }
    return Promise.reject(new Error(`Unhandled request: ${key}`));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderMapScreen(
  mapView: MapView,
  settlement: SettlementStateView,
  settleMode: boolean,
  routes: Record<string, RouteHandler> = {},
) {
  const fetchMock = stubMapFetch(mapView, routes);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onExitSettleMode = vi.fn();
  function Wrapper(): ReactElement {
    return (
      <QueryClientProvider client={queryClient}>
        <MapScreen
          account={ACCOUNT}
          settlement={settlement}
          onNavigateTab={vi.fn()}
          settleMode={settleMode}
          onExitSettleMode={onExitSettleMode}
        />
      </QueryClientProvider>
    );
  }
  return { ...render(<Wrapper />), fetchMock, onExitSettleMode };
}

function tileAt(container: HTMLElement, tile: Tile): HTMLElement {
  const el = container.querySelector(`.map-tile[data-x="${tile.x}"][data-y="${tile.y}"]`);
  if (!el) {
    throw new Error(`No .map-tile at ${tile.x}:${tile.y}`);
  }
  return el as HTMLElement;
}

function settleMarkerAt(container: HTMLElement, tile: Tile): Element | null {
  return container.querySelector(
    `.map-marker--settle-legal[data-x="${tile.x}"][data-y="${tile.y}"]`,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SettleOverlay — marking legal tiles on the map (§13/§17)', () => {
  it('marks a legal tile, never marks a too-close-to-an-existing-settlement tile, and marks nothing at all when settle mode is off', async () => {
    const { container, rerender } = renderMapScreen(mapViewFixture(), settlementFixture(), true);
    await screen.findByText('Раунд 1, акт 1');

    expect(settleMarkerAt(container, LEGAL_TILE)).not.toBeNull();
    expect(settleMarkerAt(container, TOO_CLOSE_TILE)).toBeNull();
    // The settlement's own tile is never marked either — occupied tiles are skipped outright
    // (`SettleOverlay`'s own comment).
    expect(settleMarkerAt(container, OWN_TILE)).toBeNull();

    // Settle mode off: the overlay isn't even mounted, so nothing is marked anywhere,
    // including the tile that was legal a moment ago.
    rerender(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MapScreen
          account={ACCOUNT}
          settlement={settlementFixture()}
          onNavigateTab={vi.fn()}
          settleMode={false}
          onExitSettleMode={vi.fn()}
        />
      </QueryClientProvider>,
    );
    expect(container.querySelector('.map-marker--settle-legal')).toBeNull();
  });

  it('tapping the too-close tile shows the reused tileNotSettleable reason, not a confirm form', async () => {
    const { container } = renderMapScreen(mapViewFixture(), settlementFixture(), true);
    await screen.findByText('Раунд 1, акт 1');

    fireEvent.click(tileAt(container, TOO_CLOSE_TILE));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('На этой клетке нельзя основать поселение.');
    expect(screen.queryByText(mapRu.settle.confirm)).not.toBeInTheDocument();
  });
});

describe('SettleForm — sending the convoy (§13/§17)', () => {
  it('tapping a legal tile and confirming sends exactly 3 Settlers via POST /api/movements with type "settle"', async () => {
    const settlement = settlementFixture({ troops: [{ unitType: 'settler', count: 3 }] });
    const { container, fetchMock, onExitSettleMode } = renderMapScreen(
      mapViewFixture(),
      settlement,
      true,
      {
        'POST /api/movements': () =>
          jsonResponse({
            id: 'move-settle',
            type: 'settle',
            fromSettlementId: settlement.id,
            target: LEGAL_TILE,
            units: [{ unitType: 'settler', count: 3 }],
            survivors: [],
            departAt: 0,
            arriveAt: 60_000,
            returnAt: null,
            status: 'outbound',
            serverTime: 0,
          } satisfies MovementView),
      },
    );
    await screen.findByText('Раунд 1, акт 1');

    fireEvent.click(tileAt(container, LEGAL_TILE));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByText(mapRu.settle.confirm));

    await act(async () => {
      await Promise.resolve();
    });

    const call = fetchMock.mock.calls.find(
      ([url, init]) =>
        url === '/api/movements' && (init as RequestInit | undefined)?.method === 'POST',
    );
    expect(call).toBeDefined();
    expect(parseBody(call?.[1] as RequestInit)).toEqual({
      type: 'settle',
      fromSettlementId: settlement.id,
      target: LEGAL_TILE,
      units: [{ unitType: 'settler', count: 3 }],
    });

    // The sheet closes AND settle mode turns off — `SettleForm`'s own completion callback,
    // distinct from the plain-dismiss `onClose` every other form in this sheet uses.
    expect(onExitSettleMode).toHaveBeenCalledTimes(1);
  });

  it('sends exactly the configured requirement even when more Settlers are at home', async () => {
    const settlersRequired = DEFAULT_CONFIG.settle.settlersRequired;
    const settlement = settlementFixture({
      troops: [{ unitType: 'settler', count: settlersRequired + 5 }],
    });
    const { container, fetchMock } = renderMapScreen(mapViewFixture(), settlement, true, {
      'POST /api/movements': () =>
        jsonResponse({
          id: 'move-settle',
          type: 'settle',
          fromSettlementId: settlement.id,
          target: LEGAL_TILE,
          units: [{ unitType: 'settler', count: settlersRequired }],
          survivors: [],
          departAt: 0,
          arriveAt: 60_000,
          returnAt: null,
          status: 'outbound',
          serverTime: 0,
        } satisfies MovementView),
    });
    await screen.findByText('Раунд 1, акт 1');

    fireEvent.click(tileAt(container, LEGAL_TILE));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByText(mapRu.settle.confirm));

    await act(async () => {
      await Promise.resolve();
    });

    const call = fetchMock.mock.calls.find(
      ([url, init]) =>
        url === '/api/movements' && (init as RequestInit | undefined)?.method === 'POST',
    );
    expect(call).toBeDefined();
    const body = parseBody(call?.[1] as RequestInit);
    expect(body.units).toEqual([{ unitType: 'settler', count: settlersRequired }]);
  });
});
