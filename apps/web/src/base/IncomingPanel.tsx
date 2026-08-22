import type { ReactElement } from 'react';
import type { BuildingType, UnitType } from '@last-signal/game-core';
import { formatDuration } from '@last-signal/game-core';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { ErrorPanel, LoadingPanel } from '../components/StatusPanels';
import { useRefetchOnExpiry } from '../hooks/useRefetchOnExpiry';
import { useCountdown } from '../hooks/useServerClock';
import { useIncomingRealtime } from '../realtime/useIncomingRealtime';
import type { IncomingMovementRow } from './useIncomingQuery';
import { INCOMING_QUERY_KEY, useIncomingQuery } from './useIncomingQuery';

interface IncomingRowProps {
  movement: IncomingMovementRow;
}

/**
 * One inbound movement, rendered at EXACTLY the detail its own `detailTier` carries — never
 * more. This is the whole security property §12 exists for, restated client-side: the server
 * already omits any field a tier doesn't allow (`toIncomingMovementView`'s own comment), so
 * this component only has to render what's present and must never paper over an absent field
 * with a placeholder that reads like real information (no "unknown army of ? units" — that
 * would look like a count the defender doesn't actually have).
 *
 * `hostile` is the one non-optional discriminator (present at every tier, including
 * `existence` — see `IncomingMovementView`'s own comment) — support is always visible at
 * `full` regardless of tower level (§8/§12), so it never needs its own tier branch here.
 */
function IncomingRow({ movement }: IncomingRowProps): ReactElement {
  const { t } = useTranslation('map');
  const { t: tMilitary } = useTranslation('military');
  const { t: tUnits } = useTranslation('units');
  const { t: tBuildings } = useTranslation('buildings');
  const queryClient = useQueryClient();

  const remainingMs = useCountdown(movement.serverTime, movement.arriveAt);
  const boundaryReached = remainingMs === 0;

  // The M1c boundary lesson (`docs/PROGRESS.md`): the countdown clamping at zero is not the
  // same event as the server having actually applied `movementArrive` — without a refetch this
  // row would freeze at "00:00" forever instead of dropping off (arrived) or, for a landed
  // attack against a still-standing target, simply leaving the list once the movement is no
  // longer `outbound`. `watchKey` folds in `arriveAt` so a re-sent/rescheduled movement with
  // the same id re-arms the guard, mirroring `MovementRow`'s own convention.
  useRefetchOnExpiry<IncomingMovementRow>(
    queryClient,
    boundaryReached,
    `${movement.id}:${movement.arriveAt}`,
    INCOMING_QUERY_KEY,
    (m) => m.id === movement.id,
  );

  return (
    <li className="incoming-row" data-hostile={movement.hostile}>
      <div className="incoming-row__main">
        <span className="incoming-row__badge">
          {t(movement.hostile ? 'incoming.hostileBadge' : 'incoming.friendlyBadge')}
        </span>
        <span className="incoming-row__countdown">
          {t('incoming.arrivesIn', { duration: formatDuration(remainingMs ?? 0) })}
        </span>
        <span className="incoming-row__origin">
          {t('incoming.from', {
            name: movement.ownerName,
            x: movement.origin.x,
            y: movement.origin.y,
          })}
        </span>
      </div>

      {/* `existence` tier (§12, incl. tower level 0): nothing beyond the above is known — say
          so explicitly rather than silently rendering nothing, which would read as "this app
          forgot to show something" instead of "the Radio Tower doesn't unlock this yet". */}
      {movement.detailTier === 'existence' && (
        <p className="incoming-row__note">{t('incoming.detailUnknown')}</p>
      )}

      {/* `kind` tier and up. Never rendered alongside `units` below — `full` tier replaces the
          bare count with the actual composition rather than showing both. */}
      {movement.type !== undefined && (
        <p className="incoming-row__type">
          {tMilitary(`movementType.${movement.type}`, { defaultValue: movement.type })}
        </p>
      )}
      {movement.unitCount !== undefined && movement.units === undefined && (
        <p className="incoming-row__count">
          {t('incoming.unitCount', { count: movement.unitCount })}
        </p>
      )}

      {/* `full` tier only. */}
      {movement.units !== undefined && (
        <ul className="incoming-row__units">
          {/* `unitType`/`siegeTarget` ride the wire as plain strings (same convention as
              `SettlementTroopView`/`MovementView.siegeTarget` — see those types' own
              comments) — cast here, never re-validated, since both only ever come from the
              server's own catalogue. */}
          {movement.units.map((u) => (
            <li key={u.unitType}>
              {tUnits(`${u.unitType as UnitType}.name`)} ×{u.count}
            </li>
          ))}
        </ul>
      )}
      {movement.siegeTarget !== undefined && (
        <p className="incoming-row__siege">
          {t('incoming.siegeTarget', {
            name: tBuildings(`${movement.siegeTarget as BuildingType}.name`),
          })}
        </p>
      )}
    </li>
  );
}

/**
 * The Base screen's incoming panel (§17/§12, M3e.4): inbound attacks and inbound support,
 * live-countdown, at whatever detail the TARGET settlement's own Radio Tower unlocks — the
 * server already resolved and gated every field (`GET /api/movements/incoming`, M3c.8), this
 * component only renders exactly what arrived (see `IncomingRow`'s own comment).
 *
 * Unlike `MovementsOverlay` (which renders nothing when the caller has no open movements),
 * this panel is ALWAYS visible on the Base screen with an explicit empty state — an incoming
 * panel that silently disappears when there's nothing coming is indistinguishable from one
 * that's broken, and §12's whole point is a warning a player can rely on being there to check.
 *
 * Refreshes on `useIncomingRealtime`'s `incomingAttack` push (M3e.1) in addition to the
 * ordinary per-row countdown-boundary refetch above — so a freshly-sent attack shows up
 * without the player having to leave and re-enter the Base screen.
 */
export function IncomingPanel(): ReactElement {
  const { t } = useTranslation('map');
  const query = useIncomingQuery();
  // Destructured into a plain local rather than read as `query.data` at each use site: TS's
  // narrowing of a property access does not reliably survive into the `.map()` callback below,
  // but a genuine local `const` narrows correctly everywhere it's read.
  const { data } = query;
  useIncomingRealtime();

  return (
    <section className="panel incoming-panel">
      <h3 className="screen__subtitle">{t('incoming.title')}</h3>

      {query.isPending && <LoadingPanel />}
      {query.isError && <ErrorPanel error={query.error} onRetry={() => void query.refetch()} />}

      {data && data.length === 0 && <p className="screen__description">{t('incoming.empty')}</p>}

      {data && data.length > 0 && (
        <ul className="incoming-panel__list">
          {data.map((movement) => (
            <IncomingRow key={movement.id} movement={movement} />
          ))}
        </ul>
      )}
    </section>
  );
}
