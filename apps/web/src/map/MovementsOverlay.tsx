import type { ReactElement } from 'react';
import type { UnitType } from '@last-signal/game-core';
import { DEFAULT_CONFIG, formatDuration } from '@last-signal/game-core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { cancelMovement, recallContingent } from '../api/endpoints';
import type {
  MovementUnitEntry,
  MovementView,
  SettlementStateView,
  StationedContingentSummaryView,
} from '../api/types';
import { SETTLEMENTS_MINE_KEY } from '../base/settlementCache';
import { ErrorPanel } from '../components/StatusPanels';
import { useRefetchOnExpiry } from '../hooks/useRefetchOnExpiry';
import { useCountdown } from '../hooks/useServerClock';
import { MOVEMENTS_QUERY_KEY, useMovementsQuery } from './useMovementsQuery';
import { STATIONED_QUERY_KEY, useStationedQuery } from './useStationedQuery';

/** The merge key one contingent is identified by everywhere a recall targets it — mirrors `stationedContingentKey` server-side and `contingentKey` in `ArmyOverview.tsx`'s own host-side row. */
function stationedRowKey(
  summary: Pick<StationedContingentSummaryView, 'hostSettlementId' | 'fromSettlementId'>,
): string {
  return `${summary.hostSettlementId}:${summary.fromSettlementId}`;
}

interface StationedContingentRowProps {
  summary: StationedContingentSummaryView;
  onRecall: () => void;
  isRecalling: boolean;
}

/** One of the caller's own contingents stationed elsewhere (§8) — no countdown (it stays until recalled or evicted, indefinitely), just where it is and the one action available on it. */
function StationedContingentRow({
  summary,
  onRecall,
  isRecalling,
}: StationedContingentRowProps): ReactElement {
  const { t } = useTranslation('map');
  const { t: tCommon } = useTranslation();

  return (
    <li className="movement-row">
      <div className="movement-row__main">
        <span className="movement-row__target">
          {t('movements.stationedAt', {
            name: summary.hostSettlementName,
            x: summary.hostX,
            y: summary.hostY,
          })}
        </span>
      </div>
      <button type="button" className="button" disabled={isRecalling} onClick={onRecall}>
        {isRecalling ? tCommon('actions.submitting') : t('movements.recall')}
      </button>
    </li>
  );
}

interface UnitListProps {
  units: readonly MovementUnitEntry[];
}

/** `unitType` is cast to `UnitType`, same convention as `settlementSelectors.ts`'s `toTroopCounts`: it only ever comes from the server, which only ever writes real unit types. */
function UnitList({ units }: UnitListProps): ReactElement {
  const { t: tUnits } = useTranslation('units');
  const label = units
    .map((u) => `${tUnits(`${u.unitType as UnitType}.name`)} ×${u.count}`)
    .join(', ');
  return <span className="movement-row__units">{label}</span>;
}

interface MovementRowProps {
  movement: MovementView;
  serverTime: number | undefined;
  onCancel: (movementId: string) => void;
  isCancelling: boolean;
}

function MovementRow({
  movement,
  serverTime,
  onCancel,
  isCancelling,
}: MovementRowProps): ReactElement {
  const { t } = useTranslation('map');
  const { t: tCommon } = useTranslation();
  const queryClient = useQueryClient();

  const isReturning = movement.status === 'returning';
  const dueAt = isReturning ? (movement.returnAt ?? undefined) : movement.arriveAt;
  const remainingMs = useCountdown(serverTime, dueAt);
  const boundaryReached = remainingMs === 0;

  // The boundary fix (found in review, same class as the training-UI defect): the countdown
  // clamping at zero is not the same event as the server actually having applied
  // `movementArrive`/`movementReturn` — without this the row froze showing a stale phase
  // forever. `watchKey` folds in `movement.status` because the *same* movement id expires
  // twice (outbound's arrival, then returning's own return) — status is exactly what changes
  // between those two expiries, so it re-arms the guard for the second one.
  const watchKey = `${movement.id}:${movement.status}`;
  useRefetchOnExpiry<MovementView>(
    queryClient,
    boundaryReached,
    watchKey,
    MOVEMENTS_QUERY_KEY,
    (m) => m.id === movement.id && m.status === movement.status,
  );

  // Troops are only credited back to `settlements.troops` on the returning -> done transition
  // (§6's `movementReturn`) — refresh the settlement then too, so the player sees their
  // returned scouts without a reload, but never on the outbound -> returning transition (a
  // wasted round trip, since nothing about `troops` changes at arrival). There's no
  // settlement-shaped signal here to tell "troops credited yet" apart from "not yet" the way
  // a queue-item id can, so `isUnresolved` always reports resolved after the one grace-period
  // refetch `useRefetchOnExpiry` already does — reusing its timing rather than forking a
  // second retry loop just for a single best-effort refresh.
  useRefetchOnExpiry<SettlementStateView>(
    queryClient,
    isReturning && boundaryReached,
    watchKey,
    SETTLEMENTS_MINE_KEY,
    () => false,
  );

  // The 90s recall window (§6, `config.movement.cancelWindowMs`) is a client-side
  // plausibility check only — the server is the authority and rejects a late cancel with its
  // own i18n key (`errors.movement.cancelWindowExpired`) if this clock has drifted.
  const cancelWindowRemainingMs = useCountdown(
    serverTime,
    movement.status === 'outbound'
      ? movement.departAt + DEFAULT_CONFIG.movement.cancelWindowMs
      : undefined,
  );
  const canCancel =
    movement.status === 'outbound' &&
    cancelWindowRemainingMs !== undefined &&
    cancelWindowRemainingMs > 0;

  const unitsToShow = isReturning ? movement.survivors : movement.units;

  return (
    <li className="movement-row" data-status={movement.status}>
      <div className="movement-row__main">
        <span className="movement-row__status">
          {isReturning ? t('movements.returningStatus') : t('movements.outboundStatus')}
        </span>
        <span className="movement-row__target">
          {t('movements.target', { x: movement.target.x, y: movement.target.y })}
        </span>
        <span className="movement-row__countdown">
          {isReturning
            ? t('movements.homeIn', { duration: formatDuration(remainingMs ?? 0) })
            : t('movements.arrivesIn', { duration: formatDuration(remainingMs ?? 0) })}
        </span>
        <UnitList units={unitsToShow} />
      </div>

      {canCancel && (
        <button
          type="button"
          className="button"
          disabled={isCancelling}
          onClick={() => onCancel(movement.id)}
        >
          {isCancelling ? tCommon('actions.submitting') : t('movements.cancel')}
        </button>
      )}
    </li>
  );
}

/**
 * The Map tab's own-movements overlay (§5/§6/§11): outbound and returning movements with live
 * countdowns anchored to the server clock, units aboard, and a cancel action while a movement
 * is still inside its recall window. `done` movements are filtered out of THIS list — they
 * have nothing left to show or act on (arrival and return both already resolved) — so the
 * list never grows into a completed-movement history; that's the Reports tab's job (M2c.3),
 * not this screen's.
 *
 * A second section (M3e.4, §8) surfaces the owner's OWN recall action for a support
 * contingent stationed elsewhere, driven by `GET /api/movements/stationed`
 * (`useStationedQuery`) — the ownership-scoped sibling of the settlement view's own
 * `stationedTroops` field (that one is scoped to the HOST, this one to the OWNER, see
 * `StationedContingentSummaryView`'s own comment for why they can't be the same view).
 * Queried live off `Settlement.stationedTroops` rather than derived from movement history, so
 * a contingent that's already been recalled or evicted simply isn't in the list — no risk of
 * a phantom row offering to recall something that's already gone. Renders nothing (not even
 * an empty panel) once the caller has neither an open movement nor a stationed contingent, so
 * the Map tab stays uncluttered for the common case.
 */
export function MovementsOverlay(): ReactElement | null {
  const { t } = useTranslation('map');
  const query = useMovementsQuery();
  const stationedQuery = useStationedQuery();
  const queryClient = useQueryClient();

  const cancelMutation = useMutation({
    mutationFn: (movementId: string) => cancelMovement(movementId),
    onSuccess: (updated) => {
      queryClient.setQueryData<MovementView[]>(MOVEMENTS_QUERY_KEY, (old) =>
        old ? old.map((m) => (m.id === updated.id ? updated : m)) : [updated],
      );
    },
  });

  // §3/§8: recalling raises the ORIGIN's own upkeep (the units re-enter `awayTroops`, which
  // still pays this settlement's Food) — invalidate rather than patch by hand, same
  // convention `AttackForm`'s own movement-command mutation already uses, since the response
  // here is a `MovementView`, not a settlement snapshot. `STATIONED_QUERY_KEY` is invalidated
  // too, alongside it: that's what makes the just-recalled row disappear (its contingent is
  // now genuinely gone from `Settlement.stationedTroops`, not merely assumed gone).
  const recallMutation = useMutation({
    mutationFn: (summary: StationedContingentSummaryView) =>
      recallContingent({
        hostSettlementId: summary.hostSettlementId,
        fromSettlementId: summary.fromSettlementId,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: SETTLEMENTS_MINE_KEY });
      void queryClient.invalidateQueries({ queryKey: STATIONED_QUERY_KEY });
    },
  });

  if (!query.data) {
    return null;
  }

  const movements = query.data.filter((m) => m.status !== 'done');
  const stationed = stationedQuery.data?.contingents ?? [];
  if (movements.length === 0 && stationed.length === 0) {
    return null;
  }

  const serverTime = movements[0]?.serverTime;

  return (
    <>
      {movements.length > 0 && (
        <section className="panel movements-overlay">
          <h3 className="screen__subtitle">{t('movements.title')}</h3>

          {cancelMutation.isError && <ErrorPanel error={cancelMutation.error} />}

          <ul className="movements-overlay__list">
            {movements.map((movement) => (
              <MovementRow
                key={movement.id}
                movement={movement}
                serverTime={serverTime}
                onCancel={(movementId) => cancelMutation.mutate(movementId)}
                isCancelling={cancelMutation.isPending && cancelMutation.variables === movement.id}
              />
            ))}
          </ul>
        </section>
      )}

      {stationed.length > 0 && (
        <section className="panel movements-overlay movements-overlay--stationed">
          <h3 className="screen__subtitle">{t('movements.stationedTitle')}</h3>

          {recallMutation.isError && <ErrorPanel error={recallMutation.error} />}

          <ul className="movements-overlay__list">
            {stationed.map((summary) => (
              <StationedContingentRow
                key={stationedRowKey(summary)}
                summary={summary}
                onRecall={() => recallMutation.mutate(summary)}
                isRecalling={
                  recallMutation.isPending &&
                  recallMutation.variables !== undefined &&
                  stationedRowKey(recallMutation.variables) === stationedRowKey(summary)
                }
              />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
