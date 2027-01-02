import { EDGE_DELTAS, EDGE_DIRS, OPPOSITE_EDGE } from '@flatov/sim';
import type {
  CameraRot,
  EdgeDir,
  EdgeFeature,
  FloorIndex,
  FogState,
  MapGrid,
  RaidState,
  Tile,
} from '@flatov/sim';
import {
  resolveEffectiveFloor,
  rotateEdgeDirForCamera,
  rotateTileXY,
  unrotateTileXY,
} from '../../engine/projection';
import type { FloorViewMode } from '../../engine/projection';

export type MinimapCellKind = 'unexplored' | 'void' | 'shrouded' | 'visible';

export type MinimapMarkerKind =
  | 'operator'
  | 'operator_active'
  | 'enemy_patrol'
  | 'enemy_investigate'
  | 'enemy_combat'
  | 'boss'
  | 'extract_open'
  | 'extract_locked'
  | 'power_off'
  | 'power_on'
  | 'intel'
  | 'container'
  | 'stair_up'
  | 'stair_down'
  | 'smoke';

export interface MinimapCell {
  mx: number;
  my: number;
  worldX: number;
  worldY: number;
  kind: MinimapCellKind;
  wallN: boolean;
  wallE: boolean;
  wallS: boolean;
  wallW: boolean;
  hasLockedDoor: boolean;
}

export interface MinimapMarker {
  mx: number;
  my: number;
  kind: MinimapMarkerKind;
  color: string;
  onCurrentFloor: boolean;
  label?: string;
}

export interface MinimapSnapshot {
  width: number;
  height: number;
  floor: FloorIndex;
  northDir: EdgeDir;
  visibleEnemyCount: number;
  cells: MinimapCell[];
  markers: MinimapMarker[];
}

function toFloorIndex(z: number): FloorIndex {
  return z >= 1 ? 1 : 0;
}

function getFog(state: RaidState, x: number, y: number, z: FloorIndex): FogState {
  return state.fog[z]?.[y]?.[x] ?? 'UNEXPLORED';
}

function getTile(map: MapGrid, x: number, y: number, z: FloorIndex): Tile | undefined {
  if (z < 0 || z >= map.floors || y < 0 || y >= map.height || x < 0 || x >= map.width) {
    return undefined;
  }
  return map.tiles[z]?.[y]?.[x];
}

function resolveEdgeFeature(map: MapGrid, tile: Tile, dir: EdgeDir): EdgeFeature {
  const own = tile.edges[dir];
  const delta = EDGE_DELTAS[dir];
  const neighbor = getTile(map, tile.pos.x + delta.x, tile.pos.y + delta.y, toFloorIndex(tile.pos.z));
  const opp = neighbor?.edges[OPPOSITE_EDGE[dir]];
  if (!opp || opp === 'open') return own;
  if (own === 'open') return opp;
  const prio = (f: EdgeFeature): number => {
    switch (f) {
      case 'wall':
        return 8;
      case 'door_locked':
        return 7;
      case 'door_closed':
        return 6;
      case 'door_breached':
        return 5;
      case 'door_open':
        return 4;
      case 'window':
        return 3;
      case 'high_cover':
        return 2;
      case 'low_cover':
        return 1;
      default:
        return 0;
    }
  };
  return prio(opp) > prio(own) ? opp : own;
}

function isBlockingWall(feature: EdgeFeature): boolean {
  return feature === 'wall' || feature === 'door_closed' || feature === 'door_locked';
}

/**
 * Returns which minimap edge points toward world North under the given camera rotation.
 */
export function getMinimapNorthDir(cameraRot: CameraRot): EdgeDir {
  switch (cameraRot) {
    case 0:
      return 'N';
    case 1:
      return 'E';
    case 2:
      return 'S';
    case 3:
      return 'W';
  }
}

/**
 * Rotates a world tile coordinate into minimap grid space aligned with camera rotation.
 */
export function worldToMinimapXY(
  x: number,
  y: number,
  mapW: number,
  mapH: number,
  cameraRot: CameraRot
): { mx: number; my: number; gridW: number; gridH: number } {
  const { rx, ry } = rotateTileXY(x, y, mapW, mapH, cameraRot);
  const swapped = cameraRot === 1 || cameraRot === 3;
  return {
    mx: rx,
    my: ry,
    gridW: swapped ? mapH : mapW,
    gridH: swapped ? mapW : mapH,
  };
}

/**
 * Inverse-projects a minimap grid coordinate back into clamped world tile coordinates.
 */
export function minimapXYToWorld(
  mx: number,
  my: number,
  mapW: number,
  mapH: number,
  cameraRot: CameraRot
): { x: number; y: number } {
  const { x, y } = unrotateTileXY(mx, my, mapW, mapH, cameraRot);
  return {
    x: Math.max(0, Math.min(mapW - 1, Math.round(x))),
    y: Math.max(0, Math.min(mapH - 1, Math.round(y))),
  };
}

/**
 * Builds a pure, Fog-of-War-safe snapshot of the tactical raid map for the minimap canvas.
 */
export function buildMinimapSnapshot(
  state: RaidState,
  floorMode: FloorViewMode,
  cameraRot: CameraRot
): MinimapSnapshot {
  const { map } = state;
  const { width: mapW, height: mapH } = map;
  const activeOp =
    state.operators.find((op) => op.id === state.activeOperatorId && op.status === 'ACTIVE') ??
    state.operators.find((op) => op.status === 'ACTIVE') ??
    null;
  const selectedZ = activeOp ? toFloorIndex(activeOp.pos.z) : 0;
  const floor = resolveEffectiveFloor(floorMode, selectedZ);
  const swapped = cameraRot === 1 || cameraRot === 3;
  const gridW = swapped ? mapH : mapW;
  const gridH = swapped ? mapW : mapH;

  const cells: MinimapCell[] = [];
  const markers: MinimapMarker[] = [];

  for (let y = 0; y < mapH; y++) {
    for (let x = 0; x < mapW; x++) {
      const tile = getTile(map, x, y, floor);
      const { mx, my } = worldToMinimapXY(x, y, mapW, mapH, cameraRot);
      if (!tile || !tile.hasFloor) {
        cells.push({
          mx,
          my,
          worldX: x,
          worldY: y,
          kind: 'void',
          wallN: false,
          wallE: false,
          wallS: false,
          wallW: false,
          hasLockedDoor: false,
        });
        continue;
      }

      const fog = getFog(state, x, y, floor);
      if (fog === 'UNEXPLORED') {
        cells.push({
          mx,
          my,
          worldX: x,
          worldY: y,
          kind: 'unexplored',
          wallN: false,
          wallE: false,
          wallS: false,
          wallW: false,
          hasLockedDoor: false,
        });
        continue;
      }

      let wallN = false;
      let wallE = false;
      let wallS = false;
      let wallW = false;
      let hasLockedDoor = false;

      for (const worldDir of EDGE_DIRS) {
        const feature = resolveEdgeFeature(map, tile, worldDir);
        if (feature === 'door_locked') {
          hasLockedDoor = true;
        }
        if (!isBlockingWall(feature)) continue;
        const mDir = rotateEdgeDirForCamera(worldDir, cameraRot);
        if (mDir === 'N') wallN = true;
        else if (mDir === 'E') wallE = true;
        else if (mDir === 'S') wallS = true;
        else wallW = true;
      }

      cells.push({
        mx,
        my,
        worldX: x,
        worldY: y,
        kind: fog === 'VISIBLE' ? 'visible' : 'shrouded',
        wallN,
        wallE,
        wallS,
        wallW,
        hasLockedDoor,
      });

      if (tile.stairTo) {
        const goingUp = tile.stairTo.z > tile.pos.z;
        markers.push({
          mx,
          my,
          kind: goingUp ? 'stair_up' : 'stair_down',
          color: goingUp ? '#7dd3fc' : '#f5b951',
          onCurrentFloor: true,
        });
      }
    }
  }

  // Active smoke clouds on current floor
  if (state.smokeClouds) {
    for (const cloud of state.smokeClouds) {
      for (const t of cloud.tiles) {
        if (toFloorIndex(t.z) !== floor) continue;
        if (getFog(state, t.x, t.y, floor) === 'UNEXPLORED') continue;
        const { mx, my } = worldToMinimapXY(t.x, t.y, mapW, mapH, cameraRot);
        markers.push({
          mx,
          my,
          kind: 'smoke',
          color: 'rgba(203, 213, 225, 0.55)',
          onCurrentFloor: true,
        });
      }
    }
  }

  // Extracts are always shown so the squad can orient toward extraction
  for (const ex of state.extracts) {
    const isOpen = ex.status === 'OPEN';
    for (const t of ex.tiles) {
      const { mx, my } = worldToMinimapXY(t.x, t.y, mapW, mapH, cameraRot);
      markers.push({
        mx,
        my,
        kind: isOpen ? 'extract_open' : 'extract_locked',
        color: isOpen ? '#3fb950' : '#22d3ee',
        onCurrentFloor: toFloorIndex(t.z) === floor,
      });
    }
  }

  // Explored power switch
  const pw = state.powerSwitch;
  if (getFog(state, pw.pos.x, pw.pos.y, toFloorIndex(pw.pos.z)) !== 'UNEXPLORED') {
    const { mx, my } = worldToMinimapXY(pw.pos.x, pw.pos.y, mapW, mapH, cameraRot);
    markers.push({
      mx,
      my,
      kind: pw.activated ? 'power_on' : 'power_off',
      color: pw.activated ? '#3fb950' : '#ff7b24',
      onCurrentFloor: toFloorIndex(pw.pos.z) === floor,
    });
  }

  // Explored unsearched containers & intel objectives
  for (const container of state.containers) {
    const cz = toFloorIndex(container.pos.z);
    if (getFog(state, container.pos.x, container.pos.y, cz) === 'UNEXPLORED') continue;
    const hasIntel =
      container.kind === 'intel_desk' ||
      container.items.some((item) => item.defId === 'val_intel_folder');
    if (container.searched && !hasIntel) continue;
    const { mx, my } = worldToMinimapXY(container.pos.x, container.pos.y, mapW, mapH, cameraRot);
    markers.push({
      mx,
      my,
      kind: hasIntel ? 'intel' : 'container',
      color: hasIntel ? '#f5c451' : '#94a3b8',
      onCurrentFloor: cz === floor,
    });
  }

  // Operators (always visible; off-floor rendered as hollow ring)
  for (const op of state.operators) {
    if (op.status !== 'ACTIVE') continue;
    const { mx, my } = worldToMinimapXY(op.pos.x, op.pos.y, mapW, mapH, cameraRot);
    const isActive = op.id === activeOp?.id;
    markers.push({
      mx,
      my,
      kind: isActive ? 'operator_active' : 'operator',
      color: isActive ? '#58a6ff' : '#2dd4bf',
      onCurrentFloor: toFloorIndex(op.pos.z) === floor,
    });
  }

  // Enemies: STRICTLY Fog-of-War visible only
  let visibleEnemyCount = 0;
  for (const enemy of state.enemies) {
    if (enemy.status !== 'ACTIVE') continue;
    const ez = toFloorIndex(enemy.pos.z);
    if (getFog(state, enemy.pos.x, enemy.pos.y, ez) !== 'VISIBLE') continue;
    visibleEnemyCount += 1;
    const { mx, my } = worldToMinimapXY(enemy.pos.x, enemy.pos.y, mapW, mapH, cameraRot);
    const kind: MinimapMarkerKind = enemy.isBoss
      ? 'boss'
      : enemy.aiState === 'COMBAT'
        ? 'enemy_combat'
        : enemy.aiState === 'INVESTIGATING'
          ? 'enemy_investigate'
          : 'enemy_patrol';
    const color = enemy.isBoss
      ? '#f5c451'
      : enemy.aiState === 'COMBAT'
        ? '#ef4444'
        : enemy.aiState === 'INVESTIGATING'
          ? '#f59e0b'
          : '#fb923c';
    markers.push({
      mx,
      my,
      kind,
      color,
      onCurrentFloor: ez === floor,
    });
  }

  return {
    width: gridW,
    height: gridH,
    floor,
    northDir: getMinimapNorthDir(cameraRot),
    visibleEnemyCount,
    cells,
    markers,
  };
}
