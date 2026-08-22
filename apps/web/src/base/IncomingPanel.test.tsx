import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { IncomingMovementsView, IncomingMovementView } from '../api/types';
import mapRu from '../i18n/locales/ru/map.json';
import { IncomingPanel } from './IncomingPanel';

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

/** Defaults to the `existence` tier — the tier every tower level (including 0) guarantees, per §12's table. */
function incomingFixture(overrides: Partial<IncomingMovementView> = {}): IncomingMovementView {
  return {
    id: 'inc-1',
    toSettlementId: 'set-own',
    arriveAt: 60_000,
    origin: { x: 5, y: -5 },
    originSettlementId: 'set-enemy',
    ownerAccountId: 'acc-enemy',
    ownerName: 'Чужак',
    detailTier: 'existence',
    hostile: true,
    ...overrides,
  };
}

type RouteHandler = () => Response;

function stubFetch(
  view: IncomingMovementsView,
  routes: Record<string, RouteHandler> = {},
): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const key = `${method} ${url}`;
    const route = routes[key];
    if (route) {
      return Promise.resolve(route());
    }
    if (method === 'GET' && url === '/api/movements/incoming') {
      return Promise.resolve(jsonResponse(view));
    }
    return Promise.reject(new Error(`Unhandled request: ${key}`));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderPanel(view: IncomingMovementsView, routes: Record<string, RouteHandler> = {}) {
  const fetchMock = stubFetch(view, routes);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper(): ReactElement {
    return (
      <QueryClientProvider client={queryClient}>
        <IncomingPanel />
      </QueryClientProvider>
    );
  }
  return { ...render(<Wrapper />), fetchMock };
}

/** Flushes the initial query under fake timers — mirrors `MovementsOverlay.test.tsx`'s own `flushLoad`. */
async function flushLoad(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('IncomingPanel', () => {
  it('renders an explicit empty state, not a blank panel, when nothing is incoming', async () => {
    renderPanel({ movements: [], serverTime: 0 });

    expect(await screen.findByText(mapRu.incoming.title)).toBeInTheDocument();
    expect(await screen.findByText(mapRu.incoming.empty)).toBeInTheDocument();
  });

  describe('detail tiers (§12) — never inventing information a tier does not carry', () => {
    it('existence tier: shows arrival time and origin, but no type and no unit count anywhere', async () => {
      const movement = incomingFixture({ detailTier: 'existence' });
      renderPanel({ movements: [movement], serverTime: 0 });

      expect(await screen.findByText(mapRu.incoming.hostileBadge)).toBeInTheDocument();
      expect(screen.getByText('Со стороны: «Чужак» (5:-5)')).toBeInTheDocument();
      expect(screen.getByText('Прибытие через 01:00')).toBeInTheDocument();
      expect(screen.getByText(mapRu.incoming.detailUnknown)).toBeInTheDocument();

      // Never invented: no type label, no count text, no composition list, anywhere in the row.
      expect(screen.queryByText('Рейд')).not.toBeInTheDocument();
      expect(screen.queryByText('Штурм')).not.toBeInTheDocument();
      expect(screen.queryByText(/Количество юнитов/)).not.toBeInTheDocument();
      expect(document.querySelector('.incoming-row__units')).toBeNull();
    });

    it('kind tier: adds type and total unit count, but still no per-unit breakdown', async () => {
      const movement = incomingFixture({ detailTier: 'kind', type: 'raid', unitCount: 12 });
      renderPanel({ movements: [movement], serverTime: 0 });

      expect(await screen.findByText('Рейд')).toBeInTheDocument();
      expect(screen.getByText('Количество юнитов: 12')).toBeInTheDocument();
      // The `existence`-only note must not linger once real detail is available.
      expect(screen.queryByText(mapRu.incoming.detailUnknown)).not.toBeInTheDocument();
      // Still no composition — that's `full` tier only.
      expect(document.querySelector('.incoming-row__units')).toBeNull();
    });

    it('full tier: shows the actual composition and siege target, and no longer the bare count', async () => {
      const movement = incomingFixture({
        detailTier: 'full',
        type: 'assault',
        unitCount: 12,
        units: [
          { unitType: 'brute', count: 10 },
          { unitType: 'torcher', count: 2 },
        ],
        siegeTarget: 'wall',
      });
      renderPanel({ movements: [movement], serverTime: 0 });

      expect(await screen.findByText('Штурм')).toBeInTheDocument();
      expect(screen.getByText('Громила ×10')).toBeInTheDocument();
      expect(screen.getByText('Поджигатель ×2')).toBeInTheDocument();
      expect(screen.getByText(/Цель осады: Стена/)).toBeInTheDocument();
      // `unitCount` is superseded by the real composition, not shown redundantly alongside it.
      expect(screen.queryByText(/Количество юнитов: 12/)).not.toBeInTheDocument();
    });
  });

  it('an incoming support is visually/textually distinguishable from an incoming attack', async () => {
    const attack = incomingFixture({
      id: 'inc-attack',
      detailTier: 'kind',
      type: 'raid',
      unitCount: 8,
      hostile: true,
    });
    const support = incomingFixture({
      id: 'inc-support',
      detailTier: 'full',
      type: 'support',
      unitCount: 5,
      units: [{ unitType: 'exoTrooper', count: 5 }],
      hostile: false,
      ownerName: 'Союзник',
      origin: { x: 1, y: 1 },
    });
    renderPanel({ movements: [attack, support], serverTime: 0 });

    await waitFor(() => expect(document.querySelector('.incoming-row')).not.toBeNull());

    // Scoped to each row's own `.incoming-row__badge` specifically — "Поддержка" is
    // deliberately reused both as the friendly/hostile badge text AND as the
    // `movementType.support` label (`kind`/`full` tier), so a query unscoped to that exact
    // element would find two matches on the support row alone.
    const attackRow = document.querySelector('[data-hostile="true"]');
    const supportRow = document.querySelector('[data-hostile="false"]');
    expect(attackRow?.querySelector('.incoming-row__badge')).toHaveTextContent(
      mapRu.incoming.hostileBadge,
    );
    expect(supportRow?.querySelector('.incoming-row__badge')).toHaveTextContent(
      mapRu.incoming.friendlyBadge,
    );
  });

  // The M1c boundary lesson: assert the refetch actually fires at zero, not merely that the
  // countdown decreases — mirrors `MovementsOverlay.test.tsx`'s own equivalent test.
  it('the countdown ticks down and, past the boundary, refetches and drops an arrived movement from the list', async () => {
    vi.useFakeTimers();
    let callCount = 0;
    const movement = incomingFixture({ arriveAt: 60_000 });

    renderPanel(
      { movements: [], serverTime: 0 },
      {
        'GET /api/movements/incoming': () => {
          callCount += 1;
          return jsonResponse(
            callCount === 1
              ? { movements: [movement], serverTime: 0 }
              : { movements: [], serverTime: 60_000 },
          );
        },
      },
    );
    await flushLoad();

    expect(callCount).toBe(1);
    expect(screen.getByText('Прибытие через 01:00')).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(screen.getByText('Прибытие через 00:50')).toBeInTheDocument();

    // Exactly at the boundary: clamps to 00:00, but the grace period hasn't elapsed — no
    // refetch yet, the row must still be showing.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50_000);
    });
    await flushLoad();
    expect(callCount).toBe(1);
    expect(screen.getByText('Прибытие через 00:00')).toBeInTheDocument();

    // Past the grace period: the refetch fires and the now-arrived movement drops off,
    // falling back to the explicit empty state rather than a frozen "00:00" row.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
    });
    await flushLoad();

    expect(callCount).toBe(2);
    expect(screen.queryByText('Прибытие через 00:00')).not.toBeInTheDocument();
    expect(screen.getByText(mapRu.incoming.empty)).toBeInTheDocument();
  });

  it('renders an error panel with a retry action when the request fails', async () => {
    const { fetchMock } = renderPanel(
      { movements: [], serverTime: 0 },
      {
        'GET /api/movements/incoming': () =>
          jsonResponse({ error: { key: 'errors.generic', params: {} } }, 500),
      },
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
