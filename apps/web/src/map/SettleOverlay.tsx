import type { ReactElement } from 'react';
import { useMemo } from 'react';
import type { GameConfig } from '@last-signal/game-core';

import type { MapView } from '../api/types';
import type { Tile, TileRange, ViewportSizePx } from './mapGeometry';
import { tileTopLeftPx } from './mapGeometry';
import { isTileLegalForSettle } from './settleLegality';

interface SettleOverlayProps {
  config: GameConfig;
  mapView: MapView;
  range: TileRange;
  center: Tile;
  tileSizePx: number;
  viewport: ViewportSizePx;
}

/**
 * Marks every legal empty tile inside the culled `range` (§13/§17: "the map marks legal
 * tiles") — drawn on top of `MapGrid`/`MapMarkers` at the same tile coordinates via the same
 * `tileTopLeftPx` projection, the identical layering convention `MapMarkers` already uses.
 * `MapScreen` only mounts this while settle mode is armed, so an ordinary map visit pays
 * nothing for it — computing `isTileLegalForSettle` for every visible tile is cheap at the
 * culled range's size (the same tile count `MapGrid` already renders every frame) but there is
 * no reason to pay it when nobody is trying to found a settlement.
 *
 * A tile already carrying a settlement or oasis marker is skipped outright rather than run
 * through `isTileLegalForSettle` — that function would reject it anyway (a settlement sits at
 * Chebyshev distance 0 from itself, an oasis via its own `isOasis` flag), but skipping avoids
 * computing `terrainAt` for a tile `MapMarkers` already drew something on.
 */
export function SettleOverlay({
  config,
  mapView,
  range,
  center,
  tileSizePx,
  viewport,
}: SettleOverlayProps): ReactElement {
  const legalTiles = useMemo<Tile[]>(() => {
    const occupied = new Set<string>();
    for (const settlement of mapView.settlements) {
      occupied.add(`${settlement.x}:${settlement.y}`);
    }
    for (const oasis of mapView.oases) {
      occupied.add(`${oasis.x}:${oasis.y}`);
    }

    const tiles: Tile[] = [];
    for (let y = range.minY; y <= range.maxY; y += 1) {
      for (let x = range.minX; x <= range.maxX; x += 1) {
        if (occupied.has(`${x}:${y}`)) {
          continue;
        }
        if (isTileLegalForSettle(config, mapView, mapView.world.seed, { x, y })) {
          tiles.push({ x, y });
        }
      }
    }
    return tiles;
  }, [config, mapView, range.minX, range.maxX, range.minY, range.maxY]);

  return (
    <>
      {legalTiles.map((tile) => {
        const { left, top } = tileTopLeftPx(tile, center, tileSizePx, viewport);
        return (
          <div
            key={`settle-legal:${tile.x}:${tile.y}`}
            className="map-marker map-marker--settle-legal"
            style={{ left, top, width: tileSizePx, height: tileSizePx }}
            data-x={tile.x}
            data-y={tile.y}
            data-marker="settle-legal"
          />
        );
      })}
    </>
  );
}
