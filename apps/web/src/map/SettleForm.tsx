import type { FormEvent, ReactElement } from 'react';
import {
  DEFAULT_CONFIG,
  chebyshevDistance,
  formatDuration,
  slowestTroopSpeed,
  travelTimeMs,
} from '@last-signal/game-core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { sendMovement } from '../api/endpoints';
import { SETTLEMENTS_MINE_KEY } from '../base/settlementCache';
import { ErrorPanel } from '../components/StatusPanels';
import type { Tile as ApiTile } from './mapGeometry';
import { MOVEMENTS_QUERY_KEY } from './useMovementsQuery';

interface SettleFormProps {
  fromSettlementId: string;
  origin: ApiTile;
  target: ApiTile;
  /** Settlers physically at `fromSettlementId` right now (`settlement.troops`) — a convoy departs from here, never from the tile it's founding. */
  settlersAtHome: number;
  /** `isTileLegalForSettle` verbatim, computed by the caller (`TileInfoSheet`) against the already-loaded map — never re-derived here. */
  isLegal: boolean;
  /** Called once the convoy is sent — the sheet closes AND settle mode turns off, same pattern `AttackForm`/`ScoutForm` use for `onSent`, but this one owns exiting settle mode too (`MapScreen`'s own comment). */
  onSent: () => void;
}

/**
 * The settle-convoy confirm form (§13/§17, M3e.6): only ever rendered by `TileInfoSheet` for a
 * tile `classifyTile` already resolved as `empty` while settle mode is active. Sends EXACTLY
 * `config.settle.settlersRequired` Settlers — never `settlersAtHome`'s full count, even when
 * the settlement has more than three at home — because `MovementsService.sendMovement`
 * rejects a `settle` army whose Settler count is anything but exactly this many
 * (`errors.movement.settleRequiresSettlers`). No siege target, no unit picker: a settle army
 * has exactly one composition, unlike `AttackForm`'s.
 *
 * §13 is explicit that the gate is checked TWICE — again at arrival, against whatever the
 * settlement's Influence and the target tile look like by then. This form (and the legal-tile
 * marking that gates it) can only ever pre-check the send-time snapshot; a tile that reads
 * legal here can still turn the convoy around at arrival with a `settle` report explaining
 * why (a building destroyed mid-flight dropping Influence below the threshold, or a race with
 * another convoy onto the same tile). Nothing in this UI implies the send-time check is a
 * guarantee.
 */
export function SettleForm({
  fromSettlementId,
  origin,
  target,
  settlersAtHome,
  isLegal,
  onSent,
}: SettleFormProps): ReactElement {
  const { t } = useTranslation('map');
  const { t: tCommon } = useTranslation();
  const { t: tErrors } = useTranslation('errors');
  const queryClient = useQueryClient();

  const settlersRequired = DEFAULT_CONFIG.settle.settlersRequired;
  const hasEnoughSettlers = settlersAtHome >= settlersRequired;

  const distance = chebyshevDistance(origin, target);
  const speed = slowestTroopSpeed(DEFAULT_CONFIG, [
    { unitType: 'settler', count: settlersRequired },
  ]);
  const travelMs = travelTimeMs(DEFAULT_CONFIG, distance, speed);

  const sendMutation = useMutation({
    mutationFn: () =>
      sendMovement({
        type: 'settle',
        fromSettlementId,
        target,
        units: [{ unitType: 'settler', count: settlersRequired }],
      }),
    onSuccess: () => {
      // Same rationale as every other movement-send form here: the response is a
      // `MovementView`, not a settlement snapshot, so both caches are invalidated rather than
      // patched by hand.
      void queryClient.invalidateQueries({ queryKey: MOVEMENTS_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: SETTLEMENTS_MINE_KEY });
      onSent();
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!isLegal || !hasEnoughSettlers) {
      return;
    }
    sendMutation.mutate();
  }

  if (!isLegal) {
    return (
      <div className="tile-sheet__settle">
        {/* §13: reuses the server's own `errors.movement.tileNotSettleable` key verbatim —
            every sub-reason (terrain, too close to an existing settlement) collapses to this
            one wording, exactly as a rejected send would show. */}
        <p className="tile-sheet__reason">{tErrors('movement.tileNotSettleable')}</p>
      </div>
    );
  }

  if (!hasEnoughSettlers) {
    return (
      <div className="tile-sheet__settle">
        <button type="button" className="button button--primary" disabled>
          {t('settle.action')}
        </button>
        {/* Defensive: `InfluencePanel`'s own gate already requires this before the player can
            enter settle mode at all, but the settlement's Settler count can change (lost to a
            starvation tick or an attack) while the player is still browsing the map. Reuses
            the server's own key verbatim, same convention as every other reason in this file. */}
        <p className="tile-sheet__reason">
          {tErrors('movement.settleRequiresSettlers', {
            required: settlersRequired,
            supplied: settlersAtHome,
          })}
        </p>
      </div>
    );
  }

  return (
    <form className="tile-sheet__settle" onSubmit={handleSubmit}>
      <p className="tile-sheet__note">{t('settle.legalNote', { count: settlersRequired })}</p>
      <p className="tile-sheet__travel-time">
        {t('settle.travelTime', { duration: formatDuration(travelMs) })}
      </p>

      {sendMutation.isError && <ErrorPanel error={sendMutation.error} />}

      <button type="submit" className="button button--primary" disabled={sendMutation.isPending}>
        {sendMutation.isPending ? tCommon('actions.submitting') : t('settle.confirm')}
      </button>
    </form>
  );
}
