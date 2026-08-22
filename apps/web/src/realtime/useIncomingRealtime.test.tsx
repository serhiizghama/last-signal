import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { io } from 'socket.io-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { INCOMING_QUERY_KEY } from '../base/useIncomingQuery';
import { resetSocketForTests } from './socketClient';
import { useIncomingRealtime } from './useIncomingRealtime';

// Same fake socket, same mock, as `useReportsRealtime.test.tsx` — see that file's own comment.
interface FakeSocket {
  on: ReturnType<typeof vi.fn>;
  off: ReturnType<typeof vi.fn>;
  __emitServerEvent: (event: string, payload?: unknown) => void;
}

function latestFakeSocket(): FakeSocket {
  const socket = vi.mocked(io).mock.results.at(-1)?.value as FakeSocket | undefined;
  if (!socket) {
    throw new Error('io() was never called — useIncomingRealtime did not mount its socket');
  }
  return socket;
}

function Harness(): null {
  useIncomingRealtime();
  return null;
}

function renderHarness(queryClient: QueryClient): ReturnType<typeof render> {
  function Wrapper(): ReactElement {
    return (
      <QueryClientProvider client={queryClient}>
        <Harness />
      </QueryClientProvider>
    );
  }
  return render(<Wrapper />);
}

afterEach(() => {
  resetSocketForTests();
  vi.clearAllMocks();
});

describe('useIncomingRealtime', () => {
  it('invalidates the incoming-movements query when a notification push with kind "incomingAttack" arrives', async () => {
    const queryClient = new QueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    renderHarness(queryClient);

    const socket = latestFakeSocket();
    expect(socket.on).toHaveBeenCalledWith('notification', expect.any(Function));

    socket.__emitServerEvent('notification', {
      id: 'notif-1',
      kind: 'incomingAttack',
      payload: {},
      createdAt: 0,
    });

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: INCOMING_QUERY_KEY });
    });
  });

  // Every other notification kind (§16: buildComplete, trainingComplete, battleReportArrived,
  // troopsStarving, settlementFounded) is irrelevant to this panel — asserted so a future kind
  // can't silently start over-invalidating this query.
  it('ignores a notification push whose kind is not "incomingAttack"', async () => {
    const queryClient = new QueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    renderHarness(queryClient);
    const socket = latestFakeSocket();

    socket.__emitServerEvent('notification', {
      id: 'notif-2',
      kind: 'buildComplete',
      payload: {},
      createdAt: 0,
    });

    // Nothing to await on for a negative assertion — a microtask flush is enough to let any
    // (wrongly fired) invalidate call land before this checks it never did.
    await Promise.resolve();
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it('cleans up its listeners on unmount', () => {
    const queryClient = new QueryClient();
    const { unmount } = renderHarness(queryClient);

    const socket = latestFakeSocket();
    unmount();

    expect(socket.off).toHaveBeenCalledWith('notification', expect.any(Function));
  });

  it('does not throw when the connection fails (connect_error)', () => {
    const queryClient = new QueryClient();
    renderHarness(queryClient);
    const socket = latestFakeSocket();

    expect(() => {
      socket.__emitServerEvent('connect_error', new Error('handshake rejected'));
    }).not.toThrow();
  });
});
