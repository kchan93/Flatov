import { EDGE_DIRS } from '@flatov/sim';
import type { CameraRot, EdgeDir, FloorIndex, MapGrid, Vec3 } from '@flatov/sim';

export const ISO_TILE_W = 64;
export const ISO_TILE_H = 32;
export const FLOOR_HEIGHT_PX = 58;
export const WALL_HEIGHT_PX = 42;
export const LOW_COVER_HEIGHT_PX = 16;
export const HIGH_COVER_HEIGHT_PX = 32;

const HALF_TILE_W = ISO_TILE_W / 2;
const HALF_TILE_H = ISO_TILE_H / 2;

export type FloorViewMode = 'F1' | 'F2' | 'AUTO';

export interface RotatedTileXY {
  rx: number;
  ry: number;
}

export interface ScreenPoint {
  sx: number;
  sy: number;
}

export interface WorldPointOnFloor {
  x: number;
  y: number;
  z: FloorIndex;
}

/**
 * Normalizes a camera rotation integer into the exact 0..3 clockwise step range.
 */
export function normalizeCameraRot(rot: number): CameraRot {
  const mod = ((Math.trunc(rot) % 4) + 4) % 4;
  return mod as CameraRot;
}

/**
 * Rotates world grid coordinates (x, y) clockwise in 90-degree increments around the map bounds.
 * Supports fractional coordinates for smooth unit interpolation.
 */
export function rotateTileXY(
  x: number,
  y: number,
  mapW: number,
  mapH: number,
  rot: CameraRot
): RotatedTileXY {
  switch (rot) {
    case 0:
      return { rx: x, ry: y };
    case 1:
      return { rx: mapH - 1 - y, ry: x };
    case 2:
      return { rx: mapW - 1 - x, ry: mapH - 1 - y };
    case 3:
      return { rx: y, ry: mapW - 1 - x };
  }
}

/**
 * Exact inverse of `rotateTileXY`.
 */
export function unrotateTileXY(
  rx: number,
  ry: number,
  mapW: number,
  mapH: number,
  rot: CameraRot
): { x: number; y: number } {
  switch (rot) {
    case 0:
      return { x: rx, y: ry };
    case 1:
      return { x: ry, y: mapH - 1 - rx };
    case 2:
      return { x: mapW - 1 - rx, y: mapH - 1 - ry };
    case 3:
      return { x: mapW - 1 - ry, y: rx };
  }
}

/**
 * Maps a world edge direction into camera-space direction so foreground walls
 * always correspond to rotated `'S'` (front-left) and `'E'` (front-right).
 */
export function rotateEdgeDirForCamera(dir: EdgeDir, rot: CameraRot): EdgeDir {
  const index = EDGE_DIRS.indexOf(dir);
  const rotatedIndex = (index + rot) % 4;
  return EDGE_DIRS[rotatedIndex] ?? dir;
}

/**
 * Exact inverse of `rotateEdgeDirForCamera`.
 */
export function unrotateEdgeDirFromCamera(camDir: EdgeDir, rot: CameraRot): EdgeDir {
  const index = EDGE_DIRS.indexOf(camDir);
  const worldIndex = (index + (4 - rot)) % 4;
  return EDGE_DIRS[worldIndex] ?? camDir;
}

/**
 * Returns true when the given world edge lies on the foreground side facing the camera
 * (rotated `'S'` or `'E'`).
 */
export function isFrontFacingWallEdge(dir: EdgeDir, rot: CameraRot): boolean {
  const camDir = rotateEdgeDirForCamera(dir, rot);
  return camDir === 'S' || camDir === 'E';
}

/**
 * Projects a world coordinate (tile center at integer x, y on floor z) into unscaled isometric screen space.
 */
export function worldToScreen(
  pos: Vec3,
  mapW: number,
  mapH: number,
  rot: CameraRot
): ScreenPoint {
  const { rx, ry } = rotateTileXY(pos.x, pos.y, mapW, mapH, rot);
  const sx = (rx - ry) * HALF_TILE_W;
  const sy = (rx + ry) * HALF_TILE_H - pos.z * FLOOR_HEIGHT_PX;
  return { sx, sy };
}

/**
 * Unprojects an isometric screen-space coordinate onto a specific floor plane `z`.
 */
export function screenToWorldOnFloor(
  sx: number,
  sy: number,
  z: FloorIndex,
  mapW: number,
  mapH: number,
  rot: CameraRot
): WorldPointOnFloor {
  const syAdj = sy + z * FLOOR_HEIGHT_PX;
  const u = sx / HALF_TILE_W;
  const v = syAdj / HALF_TILE_H;
  const rx = (u + v) * 0.5;
  const ry = (v - u) * 0.5;
  const { x, y } = unrotateTileXY(rx, ry, mapW, mapH, rot);
  return { x, y, z };
}

/**
 * Resolves which floor is currently focused given the floor slicer mode and selected operator floor.
 */
export function resolveEffectiveFloor(mode: FloorViewMode, selectedZ: FloorIndex): FloorIndex {
  if (mode === 'F1') {
    return 0;
  }
  if (mode === 'F2') {
    return 1;
  }
  return selectedZ;
}

function getMapTile(map: MapGrid, x: number, y: number, z: FloorIndex) {
  if (z < 0 || z >= map.floors || y < 0 || y >= map.height || x < 0 || x >= map.width) {
    return undefined;
  }
  return map.tiles[z]?.[y]?.[x];
}

/**
 * Ray-picks an isometric screen-space point strictly against the visible active floor(s).
 * When `F2` or `AUTO` shows `z=1`, checks `z=1` tiles with `hasFloor === true` first before
 * falling back to `z=0` tiles.
 */
export function screenToTile(
  sx: number,
  sy: number,
  map: MapGrid,
  mode: FloorViewMode,
  selectedZ: FloorIndex,
  rot: CameraRot
): Vec3 | null {
  const effectiveFloor = resolveEffectiveFloor(mode, selectedZ);
  if (effectiveFloor === 1 && map.floors > 1) {
    const upper = screenToWorldOnFloor(sx, sy, 1, map.width, map.height, rot);
    const tx = Math.round(upper.x);
    const ty = Math.round(upper.y);
    const tile = getMapTile(map, tx, ty, 1);
    if (tile && tile.hasFloor) {
      return { x: tx, y: ty, z: 1 };
    }
  }

  const ground = screenToWorldOnFloor(sx, sy, 0, map.width, map.height, rot);
  const gx = Math.round(ground.x);
  const gy = Math.round(ground.y);
  const groundTile = getMapTile(map, gx, gy, 0);
  if (groundTile && groundTile.hasFloor) {
    return { x: gx, y: gy, z: 0 };
  }

  return null;
}

/**
 * Locked deterministic painter's depth key: `(rx + ry) * 16 + pos.z * 8 + subLayer`.
 */
export function getPainterSortKey(
  pos: Vec3,
  mapW: number,
  mapH: number,
  rot: CameraRot,
  subLayer = 0
): number {
  const { rx, ry } = rotateTileXY(pos.x, pos.y, mapW, mapH, rot);
  return (rx + ry) * 16 + pos.z * 8 + subLayer;
}

/**
 * Computes the isometric diamond vertices (N, E, S, W) centered at `(sx, sy)`.
 */
export function getTileDiamondVertices(sx: number, sy: number): number[] {
  return [
    sx,
    sy - HALF_TILE_H,
    sx + HALF_TILE_W,
    sy,
    sx,
    sy + HALF_TILE_H,
    sx - HALF_TILE_W,
    sy,
  ];
}

/**
 * Returns the two screen-space endpoint offsets for a tile edge in camera space.
 */
export function getCameraEdgeEndpoints(camDir: EdgeDir): {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
} {
  switch (camDir) {
    case 'N':
      return { x1: 0, y1: -HALF_TILE_H, x2: HALF_TILE_W, y2: 0 };
    case 'E':
      return { x1: HALF_TILE_W, y1: 0, x2: 0, y2: HALF_TILE_H };
    case 'S':
      return { x1: 0, y1: HALF_TILE_H, x2: -HALF_TILE_W, y2: 0 };
    case 'W':
      return { x1: -HALF_TILE_W, y1: 0, x2: 0, y2: -HALF_TILE_H };
  }
}

/**
 * Converts a continuous isometric world delta into camera-aligned screen vector (useful for facing wedges).
 */
export function rotateFacingForCamera(
  dx: number,
  dy: number,
  rot: CameraRot
): { rdx: number; rdy: number } {
  switch (rot) {
    case 0:
      return { rdx: dx, rdy: dy };
    case 1:
      return { rdx: -dy, rdy: dx };
    case 2:
      return { rdx: -dx, rdy: -dy };
    case 3:
      return { rdx: dy, rdy: -dx };
  }
}
