import { OPPOSITE_EDGE } from '../types/common';
import type { EdgeDir, Vec3 } from '../types/common';
import type { EdgeFeature, MapGrid, Tile } from '../types/map';

export interface MoveCostOptions {
  sprint?: boolean;
  overweight?: boolean;
  fracturedLegs?: boolean;
  blackedLegs?: boolean;
  analgesiaActive?: boolean;
  allowClosedDoors?: boolean;
  occupiedKeys?: ReadonlySet<string>;
  walkApDiscount?: number;
}

export interface PathResult {
  path: Vec3[];
  totalAp: number;
}

export interface ReachableTile {
  pos: Vec3;
  apCost: number;
  path: Vec3[];
}

export const STAIR_AP_COST = 3;
export const WALK_ORTHO_AP_COST = 2;
export const WALK_DIAG_AP_COST = 3;
export const SPRINT_ORTHO_AP_COST = 1;
export const SPRINT_DIAG_AP_COST = 2;

export function posKey(pos: Vec3): string {
  return `${pos.x},${pos.y},${pos.z}`;
}

function samePos(a: Vec3, b: Vec3): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

function inBounds(map: MapGrid, x: number, y: number, z: number): boolean {
  return x >= 0 && x < map.width && y >= 0 && y < map.height && z >= 0 && z < map.floors;
}

function getTile(map: MapGrid, x: number, y: number, z: number): Tile | undefined {
  return map.tiles[z]?.[y]?.[x];
}

function tileIndex(map: MapGrid, pos: Vec3): number {
  return (pos.z * map.height + pos.y) * map.width + pos.x;
}

/**
 * Returns true if the given edge feature blocks stepping directly across it.
 */
export function edgeBlocksMovement(feature: EdgeFeature): boolean {
  return (
    feature === 'wall' ||
    feature === 'high_cover' ||
    feature === 'low_cover' ||
    feature === 'window' ||
    feature === 'door_closed' ||
    feature === 'door_locked'
  );
}

function isEdgeBlocked(feature: EdgeFeature, allowClosedDoors: boolean): boolean {
  if (allowClosedDoors && feature === 'door_closed') {
    return false;
  }
  return edgeBlocksMovement(feature);
}

function isSprintAllowed(opts?: MoveCostOptions): boolean {
  if (opts?.overweight) {
    return false;
  }
  if ((opts?.fracturedLegs || opts?.blackedLegs) && !opts?.analgesiaActive) {
    return false;
  }
  return true;
}

/**
 * Returns exact locked AP cost for a single move step, or null if the step is illegal.
 * Accepts full Tiles or minimal `{ pos, stairTo }` references.
 */
export function getMoveStepApCost(
  from: Pick<Tile, 'pos' | 'stairTo'>,
  to: Pick<Tile, 'pos' | 'stairTo'>,
  opts?: MoveCostOptions
): number | null {
  const sprint = Boolean(opts?.sprint);
  const analgesia = Boolean(opts?.analgesiaActive);

  if (sprint && !isSprintAllowed(opts)) {
    return null;
  }

  const strideDiscount = !opts?.overweight
    ? Math.max(0, Math.trunc(opts?.walkApDiscount ?? 0))
    : 0;

  if (from.stairTo && samePos(from.stairTo, to.pos)) {
    return Math.max(1, STAIR_AP_COST - strideDiscount);
  }

  if (from.pos.z !== to.pos.z) {
    return null;
  }

  const dx = Math.abs(to.pos.x - from.pos.x);
  const dy = Math.abs(to.pos.y - from.pos.y);
  if ((dx === 0 && dy === 0) || dx > 1 || dy > 1) {
    return null;
  }

  const isDiag = dx === 1 && dy === 1;
  if (sprint) {
    return isDiag ? SPRINT_DIAG_AP_COST : SPRINT_ORTHO_AP_COST;
  }

  const base = Math.max(1, (isDiag ? WALK_DIAG_AP_COST : WALK_ORTHO_AP_COST) - strideDiscount);
  const legPenalty = opts?.blackedLegs && !analgesia ? 1 : 0;
  return base + legPenalty;
}

function orthoDir(dx: number, dy: number): EdgeDir {
  if (dx === 1) return 'E';
  if (dx === -1) return 'W';
  if (dy === 1) return 'S';
  return 'N';
}

function canTraverseEdgeStep(
  map: MapGrid,
  fromTile: Tile,
  toTile: Tile,
  allowClosedDoors: boolean
): boolean {
  if (!toTile.walkable || !toTile.hasFloor) {
    return false;
  }

  if (fromTile.stairTo && samePos(fromTile.stairTo, toTile.pos)) {
    return true;
  }

  if (fromTile.pos.z !== toTile.pos.z) {
    return false;
  }

  const dx = toTile.pos.x - fromTile.pos.x;
  const dy = toTile.pos.y - fromTile.pos.y;

  if (Math.abs(dx) + Math.abs(dy) === 1) {
    const dir = orthoDir(dx, dy);
    const outEdge = fromTile.edges[dir];
    const inEdge = toTile.edges[OPPOSITE_EDGE[dir]];
    return !isEdgeBlocked(outEdge, allowClosedDoors) && !isEdgeBlocked(inEdge, allowClosedDoors);
  }

  if (Math.abs(dx) === 1 && Math.abs(dy) === 1) {
    const dirX: EdgeDir = dx > 0 ? 'E' : 'W';
    const dirY: EdgeDir = dy > 0 ? 'S' : 'N';
    const cornerX = getTile(map, toTile.pos.x, fromTile.pos.y, fromTile.pos.z);
    const cornerY = getTile(map, fromTile.pos.x, toTile.pos.y, fromTile.pos.z);
    if (!cornerX || !cornerY) return false;
    if (!cornerX.walkable || !cornerX.hasFloor || !cornerY.walkable || !cornerY.hasFloor) {
      return false;
    }

    // Strict diagonal corner-cutting prevention: block if EITHER orthogonal corner path is blocked.
    const path1Blocked =
      isEdgeBlocked(fromTile.edges[dirX], allowClosedDoors) ||
      isEdgeBlocked(cornerX.edges[OPPOSITE_EDGE[dirX]], allowClosedDoors) ||
      isEdgeBlocked(cornerX.edges[dirY], allowClosedDoors) ||
      isEdgeBlocked(toTile.edges[OPPOSITE_EDGE[dirY]], allowClosedDoors);

    const path2Blocked =
      isEdgeBlocked(fromTile.edges[dirY], allowClosedDoors) ||
      isEdgeBlocked(cornerY.edges[OPPOSITE_EDGE[dirY]], allowClosedDoors) ||
      isEdgeBlocked(cornerY.edges[dirX], allowClosedDoors) ||
      isEdgeBlocked(toTile.edges[OPPOSITE_EDGE[dirX]], allowClosedDoors);

    return !path1Blocked && !path2Blocked;
  }

  return false;
}

const NEIGHBOR_OFFSETS: readonly { dx: number; dy: number }[] = [
  { dx: 0, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: 1, dy: -1 },
  { dx: 1, dy: 1 },
  { dx: -1, dy: 1 },
  { dx: -1, dy: -1 },
];

function collectNeighborTiles(
  map: MapGrid,
  fromTile: Tile,
  opts?: MoveCostOptions
): Array<{ tile: Tile; apCost: number }> {
  const results: Array<{ tile: Tile; apCost: number }> = [];
  const allowClosedDoors = Boolean(opts?.allowClosedDoors);
  const occupied = opts?.occupiedKeys;

  for (let i = 0; i < NEIGHBOR_OFFSETS.length; i++) {
    const off = NEIGHBOR_OFFSETS[i]!;
    const nx = fromTile.pos.x + off.dx;
    const ny = fromTile.pos.y + off.dy;
    const nz = fromTile.pos.z;
    if (!inBounds(map, nx, ny, nz)) continue;
    const toTile = getTile(map, nx, ny, nz);
    if (!toTile) continue;
    if (occupied && occupied.has(posKey(toTile.pos))) continue;
    if (!canTraverseEdgeStep(map, fromTile, toTile, allowClosedDoors)) continue;
    const apCost = getMoveStepApCost(fromTile, toTile, opts);
    if (apCost !== null) {
      results.push({ tile: toTile, apCost });
    }
  }

  if (fromTile.stairTo) {
    const st = fromTile.stairTo;
    if (inBounds(map, st.x, st.y, st.z)) {
      const toTile = getTile(map, st.x, st.y, st.z);
      if (toTile && (!occupied || !occupied.has(posKey(toTile.pos)))) {
        if (canTraverseEdgeStep(map, fromTile, toTile, allowClosedDoors)) {
          const apCost = getMoveStepApCost(fromTile, toTile, opts);
          if (apCost !== null) {
            results.push({ tile: toTile, apCost });
          }
        }
      }
    }
  }

  return results;
}

function heuristicAp(a: Vec3, b: Vec3, opts?: MoveCostOptions): number {
  const strideDiscount = !opts?.overweight
    ? Math.max(0, Math.trunc(opts?.walkApDiscount ?? 0))
    : 0;
  const dz = Math.abs(b.z - a.z);
  if (dz > 0) {
    // Stairs may shift horizontal position by 1 tile, so floor-change lower bound stays strictly admissible.
    return dz * Math.max(1, STAIR_AP_COST - strideDiscount);
  }
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  const dMin = Math.min(dx, dy);
  const dMax = Math.max(dx, dy);
  if (opts?.sprint) {
    return dMin * SPRINT_DIAG_AP_COST + (dMax - dMin) * SPRINT_ORTHO_AP_COST;
  }
  const legPenalty = opts?.blackedLegs && !opts?.analgesiaActive ? 1 : 0;
  const walkDiag = Math.max(1, WALK_DIAG_AP_COST - strideDiscount) + legPenalty;
  const walkOrtho = Math.max(1, WALK_ORTHO_AP_COST - strideDiscount) + legPenalty;
  return dMin * walkDiag + (dMax - dMin) * walkOrtho;
}

interface HeapNode {
  pos: Vec3;
  key: string;
  idx: number;
  g: number;
  f: number;
  h: number;
}

function compareNodes(a: HeapNode, b: HeapNode): number {
  if (a.f !== b.f) return a.f - b.f;
  if (a.h !== b.h) return a.h - b.h;
  return a.idx - b.idx;
}

function heapPush(heap: HeapNode[], node: HeapNode): void {
  heap.push(node);
  let i = heap.length - 1;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (compareNodes(heap[i]!, heap[parent]!) >= 0) break;
    const tmp = heap[i]!;
    heap[i] = heap[parent]!;
    heap[parent] = tmp;
    i = parent;
  }
}

function heapPop(heap: HeapNode[]): HeapNode {
  const top = heap[0]!;
  const last = heap.pop()!;
  if (heap.length > 0) {
    heap[0] = last;
    let i = 0;
    const len = heap.length;
    while (true) {
      const left = i * 2 + 1;
      const right = left + 1;
      let smallest = i;
      if (left < len && compareNodes(heap[left]!, heap[smallest]!) < 0) {
        smallest = left;
      }
      if (right < len && compareNodes(heap[right]!, heap[smallest]!) < 0) {
        smallest = right;
      }
      if (smallest === i) break;
      const tmp = heap[i]!;
      heap[i] = heap[smallest]!;
      heap[smallest] = tmp;
      i = smallest;
    }
  }
  return top;
}

function reconstructPath(
  cameFrom: Map<string, Vec3>,
  end: Vec3
): Vec3[] {
  const path: Vec3[] = [{ x: end.x, y: end.y, z: end.z }];
  let curKey = posKey(end);
  while (true) {
    const prev = cameFrom.get(curKey);
    if (!prev) break;
    path.push({ x: prev.x, y: prev.y, z: prev.z });
    curKey = posKey(prev);
  }
  path.reverse();
  return path;
}

/**
 * Deterministic 3D A* across (x, y, z) and stairs.
 * Returns `{ path: [start, ..., goal], totalAp }` or null when unreachable.
 * Ties break strictly by lowest `(f, h, (z * height + y) * width + x)`.
 */
export function findPath(
  map: MapGrid,
  start: Vec3,
  goal: Vec3,
  opts?: MoveCostOptions
): PathResult | null {
  if (!inBounds(map, start.x, start.y, start.z) || !inBounds(map, goal.x, goal.y, goal.z)) {
    return null;
  }
  const startTile = getTile(map, start.x, start.y, start.z);
  const goalTile = getTile(map, goal.x, goal.y, goal.z);
  if (!startTile || !goalTile || !startTile.walkable || !startTile.hasFloor || !goalTile.walkable || !goalTile.hasFloor) {
    return null;
  }
  if (samePos(start, goal)) {
    return { path: [{ x: start.x, y: start.y, z: start.z }], totalAp: 0 };
  }
  if (opts?.sprint && !isSprintAllowed(opts)) {
    return null;
  }
  if (opts?.occupiedKeys?.has(posKey(goal))) {
    return null;
  }

  const startKey = posKey(start);
  const goalKey = posKey(goal);
  const gScore = new Map<string, number>();
  const cameFrom = new Map<string, Vec3>();
  const closed = new Set<string>();
  const open: HeapNode[] = [];

  const h0 = heuristicAp(start, goal, opts);
  gScore.set(startKey, 0);
  heapPush(open, {
    pos: { x: start.x, y: start.y, z: start.z },
    key: startKey,
    idx: tileIndex(map, start),
    g: 0,
    f: h0,
    h: h0,
  });

  while (open.length > 0) {
    const cur = heapPop(open);
    if (closed.has(cur.key)) continue;
    if (cur.key === goalKey) {
      return {
        path: reconstructPath(cameFrom, cur.pos),
        totalAp: cur.g,
      };
    }
    closed.add(cur.key);

    const curTile = getTile(map, cur.pos.x, cur.pos.y, cur.pos.z);
    if (!curTile) continue;

    const neighbors = collectNeighborTiles(map, curTile, opts);
    for (let i = 0; i < neighbors.length; i++) {
      const next = neighbors[i]!;
      const nextKey = posKey(next.tile.pos);
      if (closed.has(nextKey)) continue;

      const tentativeG = cur.g + next.apCost;
      const existingG = gScore.get(nextKey);
      if (existingG !== undefined && tentativeG >= existingG) {
        continue;
      }

      gScore.set(nextKey, tentativeG);
      cameFrom.set(nextKey, cur.pos);
      const h = heuristicAp(next.tile.pos, goal, opts);
      heapPush(open, {
        pos: { x: next.tile.pos.x, y: next.tile.pos.y, z: next.tile.pos.z },
        key: nextKey,
        idx: tileIndex(map, next.tile.pos),
        g: tentativeG,
        f: tentativeG + h,
        h,
      });
    }
  }

  return null;
}

/**
 * Deterministic 3D Dijkstra flood fill returning reachable tiles within `maxAp`,
 * their minimum AP costs, and reconstructed paths `[start, ..., pos]`.
 * Sorted deterministically by `(apCost, z, y, x)`.
 */
export function getReachableTiles(
  map: MapGrid,
  start: Vec3,
  maxAp: number,
  opts?: MoveCostOptions
): ReachableTile[] {
  if (!inBounds(map, start.x, start.y, start.z) || maxAp < 0) {
    return [];
  }
  const startTile = getTile(map, start.x, start.y, start.z);
  if (!startTile || !startTile.walkable || !startTile.hasFloor) {
    return [];
  }

  const startKey = posKey(start);
  const startEntry: ReachableTile = {
    pos: { x: start.x, y: start.y, z: start.z },
    apCost: 0,
    path: [{ x: start.x, y: start.y, z: start.z }],
  };

  if (maxAp === 0 || (opts?.sprint && !isSprintAllowed(opts))) {
    return [startEntry];
  }

  const dist = new Map<string, number>();
  const cameFrom = new Map<string, Vec3>();
  const visited = new Set<string>();
  const pq: HeapNode[] = [];
  const results: ReachableTile[] = [];

  dist.set(startKey, 0);
  heapPush(pq, {
    pos: { x: start.x, y: start.y, z: start.z },
    key: startKey,
    idx: tileIndex(map, start),
    g: 0,
    f: 0,
    h: 0,
  });

  while (pq.length > 0) {
    const cur = heapPop(pq);
    if (visited.has(cur.key)) continue;
    visited.add(cur.key);

    results.push({
      pos: { x: cur.pos.x, y: cur.pos.y, z: cur.pos.z },
      apCost: cur.g,
      path: reconstructPath(cameFrom, cur.pos),
    });

    const curTile = getTile(map, cur.pos.x, cur.pos.y, cur.pos.z);
    if (!curTile) continue;

    const neighbors = collectNeighborTiles(map, curTile, opts);
    for (let i = 0; i < neighbors.length; i++) {
      const next = neighbors[i]!;
      const nextCost = cur.g + next.apCost;
      if (nextCost > maxAp) continue;
      const nextKey = posKey(next.tile.pos);
      if (visited.has(nextKey)) continue;

      const prevBest = dist.get(nextKey);
      if (prevBest !== undefined && nextCost >= prevBest) continue;

      dist.set(nextKey, nextCost);
      cameFrom.set(nextKey, cur.pos);
      heapPush(pq, {
        pos: { x: next.tile.pos.x, y: next.tile.pos.y, z: next.tile.pos.z },
        key: nextKey,
        idx: tileIndex(map, next.tile.pos),
        g: nextCost,
        f: nextCost,
        h: 0,
      });
    }
  }

  results.sort((a, b) => {
    if (a.apCost !== b.apCost) return a.apCost - b.apCost;
    if (a.pos.z !== b.pos.z) return a.pos.z - b.pos.z;
    if (a.pos.y !== b.pos.y) return a.pos.y - b.pos.y;
    return a.pos.x - b.pos.x;
  });

  return results;
}
