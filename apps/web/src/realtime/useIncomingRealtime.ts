import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { INCOMING_QUERY_KEY } from '../base/useIncomingQuery';
import { getSocket } from './socketClient';

/** The one field this hook actually reads off a `notification` push — see `InAppNotificationProvider`'s own comment for the full `{id, kind, payload, createdAt}` shape. */
interface NotificationPush {
  kind: string;
}

/**
 * The incoming panel's own live-update seam (§12/§16, M3e.1's `incomingAttack` trigger):
 * reuses `useReportsRealtime`'s exact pattern — subscribe the ONE shared socket (`getSocket`),
 * invalidate a query on the matching push, never a second socket client — just a different
 * event name and an extra `kind` filter. `notification` (not `reportArrived`) is a DIFFERENT
 * WS event carrying every notification kind M3e.1 built (§16), so this only reacts to the one
 * that changes what this panel shows; `buildComplete`/`trainingComplete`/etc. pushes are
 * simply ignored here, the same way `reportArrived` is irrelevant to this panel.
 *
 * Never throws and never blocks on the socket actually connecting — same accepted gap
 * `useReportsRealtime` already has (a dead socket just means the panel falls back to its
 * ordinary `staleTime`-driven/manual refetch, not a broken screen).
 */
export function useIncomingRealtime(): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    const socket = getSocket();

    function handleNotification(payload: NotificationPush): void {
      if (payload.kind === 'incomingAttack') {
        void queryClient.invalidateQueries({ queryKey: INCOMING_QUERY_KEY });
      }
    }

    // Intentionally silent — see this function's own comment above.
    function handleConnectError(): void {}

    socket.on('notification', handleNotification);
    socket.on('connect_error', handleConnectError);

    return () => {
      socket.off('notification', handleNotification);
      socket.off('connect_error', handleConnectError);
    };
  }, [queryClient]);
}
