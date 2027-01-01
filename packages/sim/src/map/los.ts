import { EDGE_DELTAS } from '../types/common';
import type { EdgeDir, Vec3 } from '../types/common';
import type { CoverLevel, EdgeFeature, FogState, MapGrid, Tile } from '../types/map';

const Z_SCALE = 1000;
const HALF_Z_SCALE = 500;

function inBounds(map: MapGrid, x: number, y: number, z: number): boolean {
  return x >= 0 && x < map.width && y >= 0 && y < map.height && z >= 0 && z < map.floors;
}

function getTile(map: MapGrid, x: number, y: number, z: number): Tile | undefined {
  return map.tiles[z]?.[y]?.[x];
}

/**
 * Returns true if the given edge blocks line of sight.
 * Solid walls and closed doors block LoS; windows, cover props, and open/breached doors allow LoS.
 */
export function edgeBlocksLos(feature: EdgeFeature): boolean {
  return feature === 'wall' || feature === 'door_closed' || feature === 'door_locked';
}

function edgeBlockedForAxis(map: MapGrid, x: number, y: number, z: number, axis: 0 | 1 | 2, step: number): boolean {
  if (axis === 0) {
    const tile = getTile(map, x, y, z);
    if (!tile) return true;
    const dir: EdgeDir = step > 0 ? 'E' : 'W';
    return edgeBlocksLos(tile.edges[dir]);
  }
  if (axis === 1) {
    const tile = getTile(map, x, y, z);
    if (!tile) return true;
    const dir: EdgeDir = step > 0 ? 'S' : 'N';
    return edgeBlocksLos(tile.edges[dir]);
  }
  const upperZ = step > 0 ? z + 1 : z;
  const upperTile = getTile(map, x, y, upperZ);
  // Solid ceiling/floor slab on the upper tile blocks vertical LoS; open void lets LoS pass.
  return !upperTile || upperTile.hasFloor;
}

/**
 * Compares two non-negative rational numbers n1/d1 vs n2/d2 using pure integer cross multiplication.
 * A zero denominator represents +Infinity.
 */
function cmpRational(n1: number, d1: number, n2: number, d2: number): number {
  if (d1 === 0 && d2 === 0) return 0;
  if (d1 === 0) return 1;
  if (d2 === 0) return -1;
  const lhs = n1 * d2;
  const rhs = n2 * d1;
  if (lhs < rhs) return -1;
  if (lhs > rhs) return 1;
  return 0;
}

/**
 * Returns true if at least one monotone ordering of the tied axes crosses from (x, y, z)
 * without hitting a blocking edge or solid floor slab.
 * Guarantees exact symmetry and allows balcony-edge downward LoS over open courtyards.
 */
function canCrossTiedAxes(
  map: MapGrid,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  axes: readonly (0 | 1 | 2)[]
): boolean {
  if (axes.length === 1) {
    const a = axes[0]!;
    const step = a === 0 ? sx : a === 1 ? sy : sz;
    return !edgeBlockedForAxis(map, x, y, z, a, step);
  }
  if (axes.length === 2) {
    const a = axes[0]!;
    const b = axes[1]!;
    const sa = a === 0 ? sx : a === 1 ? sy : sz;
    const sb = b === 0 ? sx : b === 1 ? sy : sz;

    const aThenB =
      !edgeBlockedForAxis(map, x, y, z, a, sa) &&
      !edgeBlockedForAxis(
        map,
        x + (a === 0 ? sa : 0),
        y + (a === 1 ? sa : 0),
        z + (a === 2 ? sa : 0),
        b,
        sb
      );
    if (aThenB) return true;

    const bThenA =
      !edgeBlockedForAxis(map, x, y, z, b, sb) &&
      !edgeBlockedForAxis(
        map,
        x + (b === 0 ? sb : 0),
        y + (b === 1 ? sb : 0),
        z + (b === 2 ? sb : 0),
        a,
        sa
      );
    return bThenA;
  }

  // 3-axis corner tie: check all 6 monotone permutations.
  for (let i = 0; i < 3; i++) {
    const a = axes[i]!;
    const sa = a === 0 ? sx : a === 1 ? sy : sz;
    if (edgeBlockedForAxis(map, x, y, z, a, sa)) continue;
    const x1 = x + (a === 0 ? sa : 0);
    const y1 = y + (a === 1 ? sa : 0);
    const z1 = z + (a === 2 ? sa : 0);
    const rem: (0 | 1 | 2)[] = [];
    for (let j = 0; j < 3; j++) {
      if (j !== i) rem.push(axes[j]!);
    }
    if (canCrossTiedAxes(map, x1, y1, z1, sx, sy, sz, rem)) {
      return true;
    }
  }
  return false;
}

/**
 * Builds a deterministic lookup Set of `"x,y,z"` tile keys covered by active smoke clouds.
 */
export function buildSmokeTileKeySet(
  smokeClouds?: ReadonlyArray<{ tiles: readonly Vec3[] }>
): Set<string> {
  const keys = new Set<string>();
  if (!smokeClouds || smokeClouds.length === 0) {
    return keys;
  }
  for (let i = 0; i < smokeClouds.length; i++) {
    const cloud = smokeClouds[i];
    if (!cloud) continue;
    for (let j = 0; j < cloud.tiles.length; j++) {
      const t = cloud.tiles[j];
      if (!t) continue;
      keys.add(`${t.x},${t.y},${t.z}`);
    }
  }
  return keys;
}

/**
 * Exact integer 3D supercover raycast with Z scaled by 1000 (zero floating-point drift).
 * When `blockedTileKeys` (e.g. smoke clouds) is provided, smoke blocks LoS except for
 * same-floor point-blank adjacent tiles (Chebyshev distance <= 1).
 */
export function hasLineOfSight(
  map: MapGrid,
  from: Vec3,
  to: Vec3,
  blockedTileKeys?: ReadonlySet<string>
): boolean {
  if (!inBounds(map, from.x, from.y, from.z) || !inBounds(map, to.x, to.y, to.z)) {
    return false;
  }
  if (from.x === to.x && from.y === to.y && from.z === to.z) {
    return true;
  }

  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;

  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  const adz = Math.abs(dz);

  const checkSmoke =
    blockedTileKeys !== undefined &&
    blockedTileKeys.size > 0 &&
    !(dz === 0 && adx <= 1 && ady <= 1);

  if (
    checkSmoke &&
    (blockedTileKeys.has(`${from.x},${from.y},${from.z}`) ||
      blockedTileKeys.has(`${to.x},${to.y},${to.z}`))
  ) {
    return false;
  }

  const sx = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const sy = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const sz = dz > 0 ? 1 : dz < 0 ? -1 : 0;

  let x = from.x;
  let y = from.y;
  let z = from.z;

  // Parametric boundary crossings t = num / den in [0, 1].
  // X and Y cross tile boundaries at (2k - 1) / (2 * |d|).
  // Z is scaled by 1000 so floor/ceiling slabs lie at (2k - 1) * 500 / (|dz| * 1000).
  let kx = 1;
  let ky = 1;
  let kz = 1;

  const denX = adx * 2;
  const denY = ady * 2;
  const denZ = adz * Z_SCALE;

  while (x !== to.x || y !== to.y || z !== to.z) {
    const activeX = kx <= adx;
    const activeY = ky <= ady;
    const activeZ = kz <= adz;

    const numX = activeX ? kx * 2 - 1 : 0;
    const dX = activeX ? denX : 0;
    const numY = activeY ? ky * 2 - 1 : 0;
    const dY = activeY ? denY : 0;
    const numZ = activeZ ? (kz * 2 - 1) * HALF_Z_SCALE : 0;
    const dZ = activeZ ? denZ : 0;

    let minNum = numX;
    let minDen = dX;
    const cmpY = cmpRational(numY, dY, minNum, minDen);
    if (cmpY < 0) {
      minNum = numY;
      minDen = dY;
    }
    const cmpZ = cmpRational(numZ, dZ, minNum, minDen);
    if (cmpZ < 0) {
      minNum = numZ;
      minDen = dZ;
    }

    if (minDen === 0) {
      break;
    }

    const tiedAxes: (0 | 1 | 2)[] = [];
    if (cmpRational(numX, dX, minNum, minDen) === 0) tiedAxes.push(0);
    if (cmpRational(numY, dY, minNum, minDen) === 0) tiedAxes.push(1);
    if (cmpRational(numZ, dZ, minNum, minDen) === 0) tiedAxes.push(2);

    if (!canCrossTiedAxes(map, x, y, z, sx, sy, sz, tiedAxes)) {
      return false;
    }

    for (let i = 0; i < tiedAxes.length; i++) {
      const axis = tiedAxes[i]!;
      if (axis === 0) {
        x += sx;
        kx++;
      } else if (axis === 1) {
        y += sy;
        ky++;
      } else {
        z += sz;
        kz++;
      }
    }

    if (checkSmoke && (x !== to.x || y !== to.y || z !== to.z)) {
      if (blockedTileKeys.has(`${x},${y},${z}`)) {
        return false;
      }
    }
  }

  return true;
}

function coverRank(level: CoverLevel): number {
  if (level === 'FULL') return 2;
  if (level === 'HALF') return 1;
  return 0;
}

function edgeToCoverLevel(feature: EdgeFeature): CoverLevel {
  if (
    feature === 'wall' ||
    feature === 'high_cover' ||
    feature === 'door_closed' ||
    feature === 'door_locked'
  ) {
    return 'FULL';
  }
  if (feature === 'low_cover' || feature === 'window') {
    return 'HALF';
  }
  return 'NONE';
}

function maxCover(a: CoverLevel, b: CoverLevel): CoverLevel {
  return coverRank(b) > coverRank(a) ? b : a;
}

function getFacingCoverDirs(dx: number, dy: number): EdgeDir[] {
  const dirs: EdgeDir[] = [];
  if (dx === 0 && dy === 0) return dirs;

  const adx = Math.abs(dx);
  const ady = Math.abs(dy);

  // Include an axis when it faces the incoming shot within ~63 degrees (avoids giving cover to flanked angles).
  if (dx !== 0 && adx * 2 >= ady) {
    dirs.push(dx > 0 ? 'E' : 'W');
  }
  if (dy !== 0 && ady * 2 >= adx) {
    dirs.push(dy > 0 ? 'S' : 'N');
  }
  return dirs;
}

function getDirectEdgeCover(tile: Tile, dx: number, dy: number): { level: CoverLevel; dirs: EdgeDir[] } {
  const dirs = getFacingCoverDirs(dx, dy);
  let best: CoverLevel = 'NONE';
  for (let i = 0; i < dirs.length; i++) {
    const dir = dirs[i]!;
    best = maxCover(best, edgeToCoverLevel(tile.edges[dir]));
  }
  return { level: best, dirs };
}

/**
 * Evaluates directional cover on `targetPos` against an incoming shot from `attackerPos`.
 * Checks facing edges (`low_cover`/`window` = HALF, `high_cover`/`wall`/`door_closed` = FULL),
 * plus adjacent corner leaning when the target's direct facing edge is open and flanked at an angle.
 */
export function getDirectionalCover(map: MapGrid, targetPos: Vec3, attackerPos: Vec3): CoverLevel {
  const tile = getTile(map, targetPos.x, targetPos.y, targetPos.z);
  if (!tile) return 'NONE';

  const dx = attackerPos.x - targetPos.x;
  const dy = attackerPos.y - targetPos.y;
  if (dx === 0 && dy === 0) return 'NONE';

  const direct = getDirectEdgeCover(tile, dx, dy);
  if (direct.level === 'FULL') {
    return 'FULL';
  }

  let best: CoverLevel = direct.level;

  // Leaning check: for angled shots where target sits beside an open doorway/corner pillar,
  // allow stepping-out lean cover if the orthogonal side edge is open and the adjacent tile carries cover facing the shot.
  if (dx !== 0 && dy !== 0 && Math.abs(dx) !== 0 && Math.abs(dy) !== 0) {
    const primaryDir: EdgeDir =
      Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'E' : 'W') : dy > 0 ? 'S' : 'N';
    if (tile.edges[primaryDir] === 'open') {
      const leanDir: EdgeDir =
        primaryDir === 'E' || primaryDir === 'W'
          ? dy > 0
            ? 'S'
            : 'N'
          : dx > 0
            ? 'E'
            : 'W';
      // Only lean into an open adjacent corner; never lean across a solid dividing wall.
      if (tile.edges[leanDir] === 'open') {
        const delta = EDGE_DELTAS[leanDir];
        const leanTile = getTile(map, targetPos.x + delta.x, targetPos.y + delta.y, targetPos.z);
        if (leanTile && leanTile.walkable) {
          const leanCover = edgeToCoverLevel(leanTile.edges[primaryDir]);
          // Leaning around a corner only grants cover if the shooter is at a substantial angle (not straight-on flank).
          const major = Math.max(Math.abs(dx), Math.abs(dy));
          const minor = Math.min(Math.abs(dx), Math.abs(dy));
          if (minor * 2 >= major && leanCover !== 'NONE') {
            best = maxCover(best, leanCover);
          }
        }
      }
    }
  }

  return best;
}

/**
 * Returns true if the attacker occupies a strictly higher floor than the defender.
 */
export function hasHighGround(attackerPos: Vec3, defenderPos: Vec3): boolean {
  return attackerPos.z > defenderPos.z;
}

/**
 * Resolves effective cover including High-Ground downgrade:
 * High ground downgrades FULL cover to HALF unless the defender's FULL cover edge
 * is a solid wall sitting directly beneath an uphill solid floor slab toward the attacker.
 */
export function resolveEffectiveCover(
  map: MapGrid,
  attackerPos: Vec3,
  defenderPos: Vec3
): CoverLevel {
  const baseCover = getDirectionalCover(map, defenderPos, attackerPos);
  if (baseCover !== 'FULL' || !hasHighGround(attackerPos, defenderPos)) {
    return baseCover;
  }

  const tile = getTile(map, defenderPos.x, defenderPos.y, defenderPos.z);
  if (!tile) return 'NONE';

  const dx = attackerPos.x - defenderPos.x;
  const dy = attackerPos.y - defenderPos.y;
  const dirs = getFacingCoverDirs(dx, dy);

  for (let i = 0; i < dirs.length; i++) {
    const dir = dirs[i]!;
    if (tile.edges[dir] !== 'wall') continue;
    const delta = EDGE_DELTAS[dir];
    const uphillTile = getTile(map, defenderPos.x + delta.x, defenderPos.y + delta.y, attackerPos.z);
    if (uphillTile && uphillTile.hasFloor) {
      return 'FULL';
    }
  }

  return 'HALF';
}

/**
 * Allocates a fresh 3D fog grid filled with 'UNEXPLORED'.
 * Indexed strictly as `fog[z][y][x]`.
 */
export function createEmptyFog(width: number, height: number, floors: number): FogState[][][] {
  const fog: FogState[][][] = [];
  for (let z = 0; z < floors; z++) {
    const layer: FogState[][] = [];
    for (let y = 0; y < height; y++) {
      const row: FogState[] = [];
      for (let x = 0; x < width; x++) {
        row.push('UNEXPLORED');
      }
      layer.push(row);
    }
    fog.push(layer);
  }
  return fog;
}

/**
 * Computes updated 3-state fog of war without mutating `prevFog`.
 * Previously VISIBLE tiles transition to SHROUDED unless currently seen by an observer.
 */
export function computeFogOfWar(
  map: MapGrid,
  prevFog: FogState[][][],
  observers: ReadonlyArray<{ pos: Vec3; visionRange: number }>,
  blockedTileKeys?: ReadonlySet<string>
): FogState[][][] {
  const fog = createEmptyFog(map.width, map.height, map.floors);

  for (let z = 0; z < map.floors; z++) {
    const dstLayer = fog[z]!;
    const srcLayer = prevFog[z];
    for (let y = 0; y < map.height; y++) {
      const dstRow = dstLayer[y]!;
      const srcRow = srcLayer?.[y];
      for (let x = 0; x < map.width; x++) {
        const prev = srcRow?.[x];
        if (prev === 'VISIBLE' || prev === 'SHROUDED') {
          dstRow[x] = 'SHROUDED';
        }
      }
    }
  }

  for (let i = 0; i < observers.length; i++) {
    const obs = observers[i]!;
    const range = Math.max(0, Math.floor(obs.visionRange));
    const rangeSq = range * range;

    if (inBounds(map, obs.pos.x, obs.pos.y, obs.pos.z)) {
      fog[obs.pos.z]![obs.pos.y]![obs.pos.x] = 'VISIBLE';
    }

    const minX = Math.max(0, obs.pos.x - range);
    const maxX = Math.min(map.width - 1, obs.pos.x + range);
    const minY = Math.max(0, obs.pos.y - range);
    const maxY = Math.min(map.height - 1, obs.pos.y + range);

    for (let z = 0; z < map.floors; z++) {
      const dz = z - obs.pos.z;
      const dzSq = dz * dz;
      if (dzSq > rangeSq) continue;
      const dstLayer = fog[z]!;

      for (let y = minY; y <= maxY; y++) {
        const dy = y - obs.pos.y;
        const dyzSq = dy * dy + dzSq;
        if (dyzSq > rangeSq) continue;
        const dstRow = dstLayer[y]!;

        for (let x = minX; x <= maxX; x++) {
          if (dstRow[x] === 'VISIBLE') continue;
          const dx = x - obs.pos.x;
          if (dx * dx + dyzSq > rangeSq) continue;
          if (hasLineOfSight(map, obs.pos, { x, y, z }, blockedTileKeys)) {
            dstRow[x] = 'VISIBLE';
          }
        }
      }
    }
  }

  return fog;
}
