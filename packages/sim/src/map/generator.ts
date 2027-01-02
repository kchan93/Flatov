import { listEnemyTemplatesByArchetype } from '../data/enemies';
import { getRaidZoneDef } from '../data/zones';
import { createRng, nextRange } from '../rng';
import type { RngState } from '../rng';
import { EDGE_DELTAS, EDGE_DIRS, OPPOSITE_EDGE } from '../types/common';
import type { CameraRot, EdgeDir, ItemDefId, RaidZoneId, Vec3 } from '../types/common';
import { CHUNK_SIZE, MACRO_GRID_SIZE, MAP_FLOORS, MAP_HEIGHT, MAP_WIDTH } from '../types/map';
import type {
  ChunkDef,
  ContainerKind,
  EdgeFeature,
  ExtractZone,
  GenerateRaidMapOptions,
  LockedDoorRecord,
  MapGrid,
  PowerSwitch,
  Tile,
} from '../types/map';
import type { EnemyArchetype } from '../types/unit';
import { resolveZoneChunkPools } from './customChunks';
import { posKey } from './pathfinding';

export const OPPOSITE_DIR: Readonly<Record<EdgeDir, EdgeDir>> = OPPOSITE_EDGE;

const DIR_ORDER_CW: readonly EdgeDir[] = ['N', 'E', 'S', 'W'];
const MIN_SWITCH_TO_EXTRACT_DIST_SQ = 64; // Euclidean >= 8 hard minimum
const PREFERRED_SWITCH_TO_EXTRACT_DIST_SQ = 144; // Euclidean >= 12 preferred on 40x40
const MIN_SCAV_DIST_FROM_SPAWN_SQ = 100; // Euclidean >= 10 tiles from squad spawn
const MAX_GENERATION_ATTEMPTS = 64;

export interface GeneratedContainerSpawn {
  id: string;
  pos: Vec3;
  kind: ContainerKind;
  label: string;
  lootTier: 1 | 2 | 3 | 4;
  guaranteedItemDefIds: ItemDefId[];
  isIntelDesk: boolean;
  requiresKey?: boolean;
  chunkId: string;
}

export interface GeneratedEnemySpawn {
  templateId: string;
  archetype: EnemyArchetype;
  isBoss: boolean;
  pos: Vec3;
  patrolWaypoints: Vec3[];
  chunkId: string;
}

export interface GeneratedRaidMap {
  map: MapGrid;
  spawnTiles: Vec3[];
  extracts: ExtractZone[];
  powerSwitch: PowerSwitch;
  containerSpawns: GeneratedContainerSpawn[];
  lockedDoors: LockedDoorRecord[];
  enemySpawns: GeneratedEnemySpawn[];
  rngAfterGen: RngState;
  attemptNonce: number;
}

export interface EdgeSymmetryCheckResult {
  ok: boolean;
  errors: string[];
}

export function edgeStep(pos: Vec3, dir: EdgeDir): Vec3 {
  const delta = EDGE_DELTAS[dir];
  return { x: pos.x + delta.x, y: pos.y + delta.y, z: pos.z };
}

/**
 * Computes a canonical order-independent key for a shared interior door edge
 * so both adjacent tiles resolve to the same locked door record.
 */
export function getCanonicalDoorEdgeKey(pos: Vec3, dir: EdgeDir): string {
  const opp = edgeStep(pos, dir);
  const oppDir = OPPOSITE_DIR[dir];
  const aKey = `${pos.x},${pos.y},${pos.z}:${dir}`;
  const bKey = `${opp.x},${opp.y},${opp.z}:${oppDir}`;
  const cmp =
    pos.z !== opp.z
      ? pos.z - opp.z
      : pos.y !== opp.y
        ? pos.y - opp.y
        : pos.x !== opp.x
          ? pos.x - opp.x
          : dir < oppDir
            ? -1
            : 1;
  return cmp <= 0 ? aKey : bKey;
}

export function findLockedDoorRecord(
  lockedDoors: readonly LockedDoorRecord[] | undefined,
  pos: Vec3,
  dir: EdgeDir
): LockedDoorRecord | undefined {
  if (!lockedDoors || lockedDoors.length === 0) {
    return undefined;
  }
  const targetKey = getCanonicalDoorEdgeKey(pos, dir);
  for (let i = 0; i < lockedDoors.length; i++) {
    const rec = lockedDoors[i];
    if (!rec) continue;
    if (getCanonicalDoorEdgeKey(rec.pos, rec.dir) === targetKey) {
      return rec;
    }
  }
  return undefined;
}

function inBounds(map: MapGrid, pos: Vec3): boolean {
  return (
    pos.x >= 0 &&
    pos.x < map.width &&
    pos.y >= 0 &&
    pos.y < map.height &&
    pos.z >= 0 &&
    pos.z < map.floors
  );
}

/**
 * Single source of truth for mirrored edge updates.
 * Updates `(x, y, z)[dir]` and the neighbor tile's opposite edge (`N<->S`, `E<->W`) if in bounds.
 */
export function setMirroredEdge(
  map: MapGrid,
  pos: Vec3,
  dir: EdgeDir,
  feature: EdgeFeature
): void {
  const tile = map.tiles[pos.z]?.[pos.y]?.[pos.x];
  if (!tile) return;
  tile.edges[dir] = feature;

  const next = edgeStep(pos, dir);
  const neighbor = map.tiles[next.z]?.[next.y]?.[next.x];
  if (neighbor) {
    neighbor.edges[OPPOSITE_DIR[dir]] = feature;
  }
}

/**
 * Rotates a local chunk coordinate clockwise by `rot * 90` degrees inside a `size x size` chunk.
 */
export function rotateChunkLocalPos(pos: Vec3, rot: CameraRot, size: number = CHUNK_SIZE): Vec3 {
  const last = size - 1;
  if (rot === 0) return { x: pos.x, y: pos.y, z: pos.z };
  if (rot === 1) return { x: last - pos.y, y: pos.x, z: pos.z };
  if (rot === 2) return { x: last - pos.x, y: last - pos.y, z: pos.z };
  return { x: pos.y, y: last - pos.x, z: pos.z };
}

/**
 * Rotates an edge direction clockwise by `rot * 90` degrees.
 */
export function rotateEdgeDir(dir: EdgeDir, rot: CameraRot): EdgeDir {
  const idx = DIR_ORDER_CW.indexOf(dir);
  return DIR_ORDER_CW[(idx + rot) & 3]!;
}

/**
 * Asserts that every shared interior edge matches its neighbor's opposite edge across all floors.
 */
export function validateEdgeSymmetry(map: MapGrid): EdgeSymmetryCheckResult {
  const errors: string[] = [];
  for (let z = 0; z < map.floors; z++) {
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const tile = map.tiles[z]?.[y]?.[x];
        if (!tile) continue;
        for (let d = 0; d < EDGE_DIRS.length; d++) {
          const dir = EDGE_DIRS[d]!;
          const next = edgeStep({ x, y, z }, dir);
          if (!inBounds(map, next)) continue;
          const neighbor = map.tiles[next.z]?.[next.y]?.[next.x];
          if (!neighbor) continue;
          const opp = OPPOSITE_DIR[dir];
          if (tile.edges[dir] !== neighbor.edges[opp]) {
            errors.push(
              `Asymmetric edge at (${x},${y},${z}).${dir}=${tile.edges[dir]} vs (${next.x},${next.y},${next.z}).${opp}=${neighbor.edges[opp]}`
            );
          }
        }
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

function createBaseMap(): MapGrid {
  const tiles: Tile[][][] = [];
  for (let z = 0; z < MAP_FLOORS; z++) {
    const layer: Tile[][] = [];
    for (let y = 0; y < MAP_HEIGHT; y++) {
      const row: Tile[] = [];
      for (let x = 0; x < MAP_WIDTH; x++) {
        row.push({
          pos: { x, y, z },
          walkable: z === 0,
          hasFloor: z === 0,
          surface: z === 0 ? 'dirt' : 'void',
          edges: { N: 'open', E: 'open', S: 'open', W: 'open' },
        });
      }
      layer.push(row);
    }
    tiles.push(layer);
  }
  return { width: MAP_WIDTH, height: MAP_HEIGHT, floors: MAP_FLOORS, tiles };
}

function shuffleWithRng<T>(items: readonly T[], rng: RngState): { list: T[]; next: RngState } {
  const arr = items.slice();
  let cur = rng;
  for (let i = arr.length - 1; i > 0; i--) {
    const step = nextRange(cur, 0, i);
    cur = step.next;
    const j = step.value;
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return { list: arr, next: cur };
}

function localToWorld(local: Vec3, rot: CameraRot, macroX: number, macroY: number): Vec3 {
  const rotated = rotateChunkLocalPos(local, rot, CHUNK_SIZE);
  return {
    x: macroX * CHUNK_SIZE + rotated.x,
    y: macroY * CHUNK_SIZE + rotated.y,
    z: rotated.z,
  };
}

function stampChunk(
  map: MapGrid,
  chunk: ChunkDef,
  rot: CameraRot,
  macroX: number,
  macroY: number
): void {
  const baseX = macroX * CHUNK_SIZE;
  const baseY = macroY * CHUNK_SIZE;

  for (let z = 0; z < MAP_FLOORS; z++) {
    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const tile = map.tiles[z]?.[baseY + ly]?.[baseX + lx];
        if (tile) {
          tile.chunkId = chunk.id;
        }
      }
    }
  }

  if (chunk.tiles) {
    for (let i = 0; i < chunk.tiles.length; i++) {
      const ov = chunk.tiles[i]!;
      const wp = localToWorld(ov.localPos, rot, macroX, macroY);
      const tile = map.tiles[wp.z]?.[wp.y]?.[wp.x];
      if (!tile) continue;
      if (ov.walkable !== undefined) tile.walkable = ov.walkable;
      if (ov.hasFloor !== undefined) tile.hasFloor = ov.hasFloor;
      if (ov.surface !== undefined) tile.surface = ov.surface;
      if (ov.roomLabel !== undefined) tile.roomLabel = ov.roomLabel;
      if (ov.stairToLocal !== undefined) {
        tile.stairTo = localToWorld(ov.stairToLocal, rot, macroX, macroY);
      }
    }
  }

  if (chunk.edges) {
    for (let i = 0; i < chunk.edges.length; i++) {
      const ov = chunk.edges[i]!;
      const wp = localToWorld({ x: ov.localX, y: ov.localY, z: ov.z }, rot, macroX, macroY);
      const wDir = rotateEdgeDir(ov.dir, rot);
      setMirroredEdge(map, wp, wDir, ov.feature);
    }
  }
}

function sealOuterPerimeter(map: MapGrid): void {
  for (let z = 0; z < map.floors; z++) {
    for (let x = 0; x < map.width; x++) {
      const north = map.tiles[z]?.[0]?.[x];
      if (north && (z === 0 || north.hasFloor)) {
        setMirroredEdge(map, north.pos, 'N', 'wall');
      }
      const south = map.tiles[z]?.[map.height - 1]?.[x];
      if (south && (z === 0 || south.hasFloor)) {
        setMirroredEdge(map, south.pos, 'S', 'wall');
      }
    }
    for (let y = 0; y < map.height; y++) {
      const west = map.tiles[z]?.[y]?.[0];
      if (west && (z === 0 || west.hasFloor)) {
        setMirroredEdge(map, west.pos, 'W', 'wall');
      }
      const east = map.tiles[z]?.[y]?.[map.width - 1];
      if (east && (z === 0 || east.hasFloor)) {
        setMirroredEdge(map, east.pos, 'E', 'wall');
      }
    }
  }
}

function edgeOpenForWalking(feature: EdgeFeature): boolean {
  return feature === 'open' || feature === 'door_open' || feature === 'door_breached';
}

function edgeOpenForBfs(feature: EdgeFeature, allowLockedDoors = false): boolean {
  if (allowLockedDoors && feature === 'door_locked') {
    return true;
  }
  return (
    feature === 'open' ||
    feature === 'door_open' ||
    feature === 'door_breached' ||
    feature === 'door_closed'
  );
}

function isCleanPad2x2(
  map: MapGrid,
  x0: number,
  y0: number,
  blockedKeys: ReadonlySet<string>,
  requireNoStairs: boolean
): boolean {
  const t00 = map.tiles[0]?.[y0]?.[x0];
  const t10 = map.tiles[0]?.[y0]?.[x0 + 1];
  const t01 = map.tiles[0]?.[y0 + 1]?.[x0];
  const t11 = map.tiles[0]?.[y0 + 1]?.[x0 + 1];
  if (!t00 || !t10 || !t01 || !t11) return false;

  const group = [t00, t10, t01, t11];
  for (let i = 0; i < group.length; i++) {
    const t = group[i]!;
    if (!t.walkable || !t.hasFloor) return false;
    if (blockedKeys.has(posKey(t.pos))) return false;
    if (requireNoStairs && t.stairTo) return false;
  }

  return (
    edgeOpenForWalking(t00.edges.E) &&
    edgeOpenForWalking(t00.edges.S) &&
    edgeOpenForWalking(t10.edges.S) &&
    edgeOpenForWalking(t01.edges.E)
  );
}

function findPad2x2InChunk(
  map: MapGrid,
  macroX: number,
  macroY: number,
  preferOuterX: number,
  preferOuterY: number,
  blockedKeys: ReadonlySet<string>
): Vec3[] | null {
  const baseX = macroX * CHUNK_SIZE;
  const baseY = macroY * CHUNK_SIZE;
  let best: { tiles: Vec3[]; score: number } | null = null;

  for (let ly = 0; ly < CHUNK_SIZE - 1; ly++) {
    for (let lx = 0; lx < CHUNK_SIZE - 1; lx++) {
      const wx = baseX + lx;
      const wy = baseY + ly;
      if (!isCleanPad2x2(map, wx, wy, blockedKeys, true)) continue;
      // Pure integer *2 scaled scoring biased toward outer world corner and central (3..4,3..4) pad.
      const cx2 = wx * 2 + 1;
      const cy2 = wy * 2 + 1;
      const distOuter = Math.abs(cx2 - preferOuterX * 2) + Math.abs(cy2 - preferOuterY * 2);
      const centerBonus = lx === 3 && ly === 3 ? -4 : 0;
      const score = distOuter + centerBonus;
      if (!best || score < best.score) {
        best = {
          score,
          tiles: [
            { x: wx, y: wy, z: 0 },
            { x: wx + 1, y: wy, z: 0 },
            { x: wx, y: wy + 1, z: 0 },
            { x: wx + 1, y: wy + 1, z: 0 },
          ],
        };
      }
    }
  }

  return best ? best.tiles : null;
}

function selectSpawnTiles(
  map: MapGrid,
  chunk: ChunkDef,
  rot: CameraRot,
  macroX: number,
  macroY: number,
  blockedKeys: ReadonlySet<string>
): Vec3[] {
  if (chunk.spawnAnchors && chunk.spawnAnchors.length >= 4) {
    const worldAnchors = chunk.spawnAnchors.map((a) => localToWorld(a, rot, macroX, macroY));
    let minX = worldAnchors[0]!.x;
    let minY = worldAnchors[0]!.y;
    let maxX = minX;
    let maxY = minY;
    for (let i = 1; i < worldAnchors.length; i++) {
      const p = worldAnchors[i]!;
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    if (
      worldAnchors.length === 4 &&
      maxX - minX === 1 &&
      maxY - minY === 1 &&
      isCleanPad2x2(map, minX, minY, blockedKeys, true)
    ) {
      return worldAnchors;
    }
  }

  const preferOuterX = macroX === 0 ? 1 : MAP_WIDTH - 2;
  const preferOuterY = macroY === 0 ? 1 : MAP_HEIGHT - 2;
  const pad = findPad2x2InChunk(map, macroX, macroY, preferOuterX, preferOuterY, blockedKeys);
  if (pad) return pad;

  // Ultimate fallback: central intersection (3..4, 3..4) of the spawn chunk.
  const bx = macroX * CHUNK_SIZE + 3;
  const by = macroY * CHUNK_SIZE + 3;
  return [
    { x: bx, y: by, z: 0 },
    { x: bx + 1, y: by, z: 0 },
    { x: bx, y: by + 1, z: 0 },
    { x: bx + 1, y: by + 1, z: 0 },
  ];
}

function minDistSqToTiles(pos: Vec3, tiles: readonly Vec3[]): number {
  let minSq = Number.MAX_SAFE_INTEGER;
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i]!;
    const dx = pos.x - t.x;
    const dy = pos.y - t.y;
    const sq = dx * dx + dy * dy;
    if (sq < minSq) minSq = sq;
  }
  return minSq;
}

/**
 * 3D BFS reachability treating closed doors and linked stairs as traversable.
 * Orthogonal-only + stairs guarantees even stricter connectivity than diagonal A*.
 */
function bfsReachableSet(
  map: MapGrid,
  origin: Vec3,
  allowLockedDoors = false
): Set<string> {
  const visited = new Set<string>();
  const originTile = map.tiles[origin.z]?.[origin.y]?.[origin.x];
  if (!originTile || !originTile.walkable || !originTile.hasFloor) {
    return visited;
  }

  const queue: Vec3[] = [{ x: origin.x, y: origin.y, z: origin.z }];
  visited.add(posKey(origin));

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++]!;
    const curTile = map.tiles[cur.z]?.[cur.y]?.[cur.x];
    if (!curTile) continue;

    for (let d = 0; d < EDGE_DIRS.length; d++) {
      const dir = EDGE_DIRS[d]!;
      if (!edgeOpenForBfs(curTile.edges[dir], allowLockedDoors)) continue;
      const next = edgeStep(cur, dir);
      if (!inBounds(map, next)) continue;
      const nextTile = map.tiles[next.z]?.[next.y]?.[next.x];
      if (!nextTile || !nextTile.walkable || !nextTile.hasFloor) continue;
      if (!edgeOpenForBfs(nextTile.edges[OPPOSITE_DIR[dir]], allowLockedDoors)) continue;
      const k = posKey(next);
      if (visited.has(k)) continue;
      visited.add(k);
      queue.push(next);
    }

    if (curTile.stairTo && inBounds(map, curTile.stairTo)) {
      const st = curTile.stairTo;
      const stTile = map.tiles[st.z]?.[st.y]?.[st.x];
      if (stTile && stTile.walkable && stTile.hasFloor) {
        const k = posKey(st);
        if (!visited.has(k)) {
          visited.add(k);
          queue.push({ x: st.x, y: st.y, z: st.z });
        }
      }
    }
  }

  return visited;
}

interface PlacedChunk {
  macroX: number;
  macroY: number;
  chunk: ChunkDef;
  rot: CameraRot;
}

function tryGenerateAttempt(
  seedStr: string,
  nonce: number,
  zoneId: RaidZoneId,
  options?: GenerateRaidMapOptions
): GeneratedRaidMap | null {
  const attemptSeed = nonce === 0 ? seedStr : `${seedStr}#${nonce}`;
  let rng = createRng(attemptSeed);
  const zoneDef = getRaidZoneDef(zoneId);
  const { centralPool, perimeterPool } = resolveZoneChunkPools(zoneId, options?.customChunks);
  if (centralPool.length === 0 || perimeterPool.length === 0) {
    return null;
  }

  const centerMacro = Math.floor(MACRO_GRID_SIZE / 2); // 2
  const lastMacro = MACRO_GRID_SIZE - 1; // 4

  const forcedId = options?.forceIncludeChunkId;
  const forcedCentral = forcedId ? centralPool.find((c) => c.id === forcedId) : undefined;
  let centralChunk: ChunkDef;
  if (forcedCentral) {
    centralChunk = forcedCentral;
  } else {
    const centralPick = nextRange(rng, 0, centralPool.length - 1);
    rng = centralPick.next;
    centralChunk = centralPool[centralPick.value]!;
  }

  const corners: readonly { x: number; y: number }[] = [
    { x: 0, y: 0 },
    { x: lastMacro, y: 0 },
    { x: 0, y: lastMacro },
    { x: lastMacro, y: lastMacro },
  ];
  const spawnCornerPick = nextRange(rng, 0, corners.length - 1);
  rng = spawnCornerPick.next;
  const spawnCorner = corners[spawnCornerPick.value]!;
  const alwaysCorner = { x: lastMacro - spawnCorner.x, y: lastMacro - spawnCorner.y };

  // Conditional extract placed in one of the other corners or outer edge midpoints adjacent to Always-Open Extract.
  const condCandidates: readonly { x: number; y: number }[] = [
    { x: lastMacro - spawnCorner.x, y: spawnCorner.y },
    { x: spawnCorner.x, y: lastMacro - spawnCorner.y },
    { x: alwaysCorner.x, y: centerMacro },
    { x: centerMacro, y: alwaysCorner.y },
  ];
  const condPick = nextRange(rng, 0, condCandidates.length - 1);
  rng = condPick.next;
  const condSlot = condCandidates[condPick.value]!;

  const outerSlots: Array<{ x: number; y: number }> = [];
  for (let my = 0; my < MACRO_GRID_SIZE; my++) {
    for (let mx = 0; mx < MACRO_GRID_SIZE; mx++) {
      if (mx === centerMacro && my === centerMacro) continue;
      outerSlots.push({ x: mx, y: my });
    }
  }

  // Assign perimeter chunks across all 24 outer slots, minimizing adjacent duplicates
  const assignedChunkIds = new Map<string, ChunkDef>();
  let deck: ChunkDef[] = [];
  const nextChunkFromDeck = (mx: number, my: number): ChunkDef => {
    if (deck.length === 0) {
      const sh = shuffleWithRng(perimeterPool, rng);
      rng = sh.next;
      deck = sh.list;
    }
    const neighborIds = new Set<string>();
    const dirs: Array<[number, number]> = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ];
    for (const [dx, dy] of dirs) {
      const n = assignedChunkIds.get(`${mx + dx},${my + dy}`);
      if (n) neighborIds.add(n.id);
    }
    let pickIdx = deck.findIndex((c) => !neighborIds.has(c.id));
    if (pickIdx < 0) pickIdx = 0;
    const chosen = deck.splice(pickIdx, 1)[0]!;
    return chosen;
  };

  // If testing a specific perimeter chunk, place it near the player's inner approach slot
  const forcedPerim = forcedId ? perimeterPool.find((c) => c.id === forcedId) : undefined;
  let forcedSlotKey: string | null = null;
  if (forcedPerim) {
    const approachDx = spawnCorner.x < centerMacro ? 1 : -1;
    const approachDy = spawnCorner.y < centerMacro ? 1 : -1;
    const fx = spawnCorner.x + approachDx;
    const fy = spawnCorner.y + approachDy;
    forcedSlotKey = `${fx},${fy}`;
    assignedChunkIds.set(forcedSlotKey, forcedPerim);
  }

  const placedChunks: PlacedChunk[] = [];
  const slotMap = new Map<string, PlacedChunk>();

  const centralPlaced: PlacedChunk = {
    macroX: centerMacro,
    macroY: centerMacro,
    chunk: centralChunk,
    rot: 0,
  };
  placedChunks.push(centralPlaced);
  slotMap.set(`${centerMacro},${centerMacro}`, centralPlaced);

  for (let i = 0; i < outerSlots.length; i++) {
    const slot = outerSlots[i]!;
    const key = `${slot.x},${slot.y}`;
    const rotPick = nextRange(rng, 0, 3);
    rng = rotPick.next;
    const chosenChunk =
      forcedSlotKey === key && forcedPerim ? forcedPerim : nextChunkFromDeck(slot.x, slot.y);
    assignedChunkIds.set(key, chosenChunk);
    const placed: PlacedChunk = {
      macroX: slot.x,
      macroY: slot.y,
      chunk: chosenChunk,
      rot: rotPick.value as CameraRot,
    };
    placedChunks.push(placed);
    slotMap.set(key, placed);
  }

  const map = createBaseMap();
  for (let i = 0; i < placedChunks.length; i++) {
    const p = placedChunks[i]!;
    stampChunk(map, p.chunk, p.rot, p.macroX, p.macroY);
  }
  sealOuterPerimeter(map);

  if (!validateEdgeSymmetry(map).ok) {
    return null;
  }

  // Collect container positions first so spawn tiles and extract pads never overlap containers.
  const containerKeys = new Set<string>();
  const containerSpawns: GeneratedContainerSpawn[] = [];
  let containerSeq = 0;

  for (let i = 0; i < placedChunks.length; i++) {
    const p = placedChunks[i]!;
    if (!p.chunk.containerAnchors) continue;
    for (let j = 0; j < p.chunk.containerAnchors.length; j++) {
      const anchor = p.chunk.containerAnchors[j]!;
      const wp = localToWorld(anchor.localPos, p.rot, p.macroX, p.macroY);
      const key = posKey(wp);
      if (containerKeys.has(key)) continue;
      containerKeys.add(key);

      const isIntelDesk =
        anchor.kind === 'intel_desk' ||
        (p.chunk.intelAnchor !== undefined &&
          anchor.localPos.x === p.chunk.intelAnchor.x &&
          anchor.localPos.y === p.chunk.intelAnchor.y &&
          anchor.localPos.z === p.chunk.intelAnchor.z);

      const guaranteed: ItemDefId[] = anchor.guaranteedItemDefIds
        ? anchor.guaranteedItemDefIds.slice()
        : isIntelDesk
          ? [zoneDef.objectiveItemDefId]
          : [];

      const spawn: GeneratedContainerSpawn = {
        id: `ctr_${containerSeq++}`,
        pos: wp,
        kind: anchor.kind,
        label: anchor.label,
        lootTier: anchor.lootTier ?? (isIntelDesk ? 4 : 2),
        guaranteedItemDefIds: guaranteed,
        isIntelDesk,
        chunkId: p.chunk.id,
      };
      if (anchor.requiresKey) {
        spawn.requiresKey = true;
      }
      containerSpawns.push(spawn);
    }
  }

  const lockedDoors: LockedDoorRecord[] = [];
  const seenLockedKeys = new Set<string>();
  for (let i = 0; i < placedChunks.length; i++) {
    const p = placedChunks[i]!;
    if (!p.chunk.lockedDoorAnchors) continue;
    for (let j = 0; j < p.chunk.lockedDoorAnchors.length; j++) {
      const anchor = p.chunk.lockedDoorAnchors[j]!;
      const wp = localToWorld(anchor.localPos, p.rot, p.macroX, p.macroY);
      const wDir = rotateEdgeDir(anchor.dir, p.rot);
      const canonical = getCanonicalDoorEdgeKey(wp, wDir);
      if (seenLockedKeys.has(canonical)) continue;
      seenLockedKeys.add(canonical);
      lockedDoors.push({
        pos: wp,
        dir: wDir,
        keyDefId: anchor.keyDefId,
        label: anchor.label,
      });
    }
  }

  const spawnPlaced = slotMap.get(`${spawnCorner.x},${spawnCorner.y}`)!;
  const spawnTiles = selectSpawnTiles(
    map,
    spawnPlaced.chunk,
    spawnPlaced.rot,
    spawnPlaced.macroX,
    spawnPlaced.macroY,
    containerKeys
  );
  const spawnKeys = new Set(spawnTiles.map(posKey));

  const alwaysOuterX = alwaysCorner.x === 0 ? 1 : MAP_WIDTH - 2;
  const alwaysOuterY = alwaysCorner.y === 0 ? 1 : MAP_HEIGHT - 2;
  const alwaysTiles = findPad2x2InChunk(
    map,
    alwaysCorner.x,
    alwaysCorner.y,
    alwaysOuterX,
    alwaysOuterY,
    new Set([...containerKeys, ...spawnKeys])
  );
  if (!alwaysTiles) return null;

  const condOuterX = condSlot.x === 0 ? 1 : condSlot.x === lastMacro ? MAP_WIDTH - 2 : MAP_WIDTH / 2;
  const condOuterY = condSlot.y === 0 ? 1 : condSlot.y === lastMacro ? MAP_HEIGHT - 2 : MAP_HEIGHT / 2;
  const occupiedForCond = new Set([
    ...containerKeys,
    ...spawnKeys,
    ...alwaysTiles.map(posKey),
  ]);
  const condTiles = findPad2x2InChunk(
    map,
    condSlot.x,
    condSlot.y,
    condOuterX,
    condOuterY,
    occupiedForCond
  );
  if (!condTiles) return null;

  const extracts: ExtractZone[] = [
    {
      id: 'ext_always',
      name: zoneDef.alwaysExtractName,
      tiles: alwaysTiles,
      status: 'OPEN',
      kind: 'always',
    },
    {
      id: 'ext_conditional',
      name: zoneDef.conditionalExtractName,
      tiles: condTiles,
      status: 'LOCKED',
      kind: 'conditional',
    },
  ];

  const extractKeys = new Set<string>([
    ...alwaysTiles.map(posKey),
    ...condTiles.map(posKey),
  ]);

  // Select Power Switch: prefer >= 12 Euclidean from Conditional Extract on 40x40, fallback >= 8.
  const preferredSwitchCandidates: Vec3[] = [];
  const minSwitchCandidates: Vec3[] = [];
  for (let i = 0; i < placedChunks.length; i++) {
    const p = placedChunks[i]!;
    if (p.macroX === centerMacro && p.macroY === centerMacro) continue;
    if (p.macroX === spawnCorner.x && p.macroY === spawnCorner.y) continue;
    if (p.macroX === condSlot.x && p.macroY === condSlot.y) continue;
    if (!p.chunk.switchAnchor) continue;
    const wp = localToWorld(p.chunk.switchAnchor, p.rot, p.macroX, p.macroY);
    const k = posKey(wp);
    if (containerKeys.has(k) || spawnKeys.has(k) || extractKeys.has(k)) continue;
    const tile = map.tiles[wp.z]?.[wp.y]?.[wp.x];
    if (!tile || !tile.walkable || !tile.hasFloor || tile.stairTo) continue;
    const distSq = minDistSqToTiles(wp, condTiles);
    if (distSq >= PREFERRED_SWITCH_TO_EXTRACT_DIST_SQ) {
      preferredSwitchCandidates.push(wp);
    } else if (distSq >= MIN_SWITCH_TO_EXTRACT_DIST_SQ) {
      minSwitchCandidates.push(wp);
    }
  }

  let switchPos: Vec3 | null = null;
  const chosenSwitchPool =
    preferredSwitchCandidates.length > 0 ? preferredSwitchCandidates : minSwitchCandidates;
  if (chosenSwitchPool.length > 0) {
    const shuffledSw = shuffleWithRng(chosenSwitchPool, rng);
    rng = shuffledSw.next;
    switchPos = shuffledSw.list[0]!;
  } else {
    const fallbackSw: Vec3[] = [];
    for (let i = 0; i < placedChunks.length; i++) {
      const p = placedChunks[i]!;
      if (p.macroX === centerMacro && p.macroY === centerMacro) continue;
      if (p.macroX === spawnCorner.x && p.macroY === spawnCorner.y) continue;
      if (p.macroX === condSlot.x && p.macroY === condSlot.y) continue;
      if (p.macroX === alwaysCorner.x && p.macroY === alwaysCorner.y) continue;
      const bx = p.macroX * CHUNK_SIZE;
      const by = p.macroY * CHUNK_SIZE;
      for (let ly = 1; ly < CHUNK_SIZE - 1; ly++) {
        for (let lx = 1; lx < CHUNK_SIZE - 1; lx++) {
          const wp = { x: bx + lx, y: by + ly, z: 0 };
          const k = posKey(wp);
          if (containerKeys.has(k) || spawnKeys.has(k) || extractKeys.has(k)) continue;
          const tile = map.tiles[0]?.[wp.y]?.[wp.x];
          if (!tile || !tile.walkable || !tile.hasFloor || tile.stairTo) continue;
          if (minDistSqToTiles(wp, condTiles) >= MIN_SWITCH_TO_EXTRACT_DIST_SQ) {
            fallbackSw.push(wp);
          }
        }
      }
    }
    if (fallbackSw.length === 0) return null;
    const swPick = nextRange(rng, 0, fallbackSw.length - 1);
    rng = swPick.next;
    switchPos = fallbackSw[swPick.value]!;
  }

  const powerSwitch: PowerSwitch = {
    id: 'pwr_switch_1',
    pos: switchPos,
    activated: false,
    label: zoneDef.powerSwitchLabel,
  };
  const switchKey = posKey(switchPos);

  // Enemy spawns: 1 Boss + zoneDef.raiderCount Raiders on central 2F landmark (2,2), plus scavs spread across perimeter chunks.
  const allBossTemplates = listEnemyTemplatesByArchetype('boss');
  const zoneBossTemplates =
    zoneId === 'bunker'
      ? allBossTemplates.filter((t) => t.id === 'boss_bunker_juggernaut')
      : allBossTemplates.filter((t) => t.id !== 'boss_bunker_juggernaut');
  const bossTemplates = zoneBossTemplates.length > 0 ? zoneBossTemplates : allBossTemplates;
  const raiderTemplates = listEnemyTemplatesByArchetype('raider');
  const scavTemplates = listEnemyTemplatesByArchetype('scav');

  const enemySpawns: GeneratedEnemySpawn[] = [];
  const usedEnemyKeys = new Set<string>();

  if (centralChunk.patrolAnchors) {
    for (let i = 0; i < centralChunk.patrolAnchors.length; i++) {
      const anchor = centralChunk.patrolAnchors[i]!;
      const wp = localToWorld(anchor.localPos, 0, centerMacro, centerMacro);
      const k = posKey(wp);
      if (usedEnemyKeys.has(k)) continue;
      const tile = map.tiles[wp.z]?.[wp.y]?.[wp.x];
      if (!tile || !tile.walkable || !tile.hasFloor) continue;

      const isBoss = Boolean(anchor.isBoss || anchor.archetype === 'boss');
      const pool = isBoss ? bossTemplates : raiderTemplates;
      const tplPick = nextRange(rng, 0, pool.length - 1);
      rng = tplPick.next;
      const tpl = pool[tplPick.value]!;

      const waypoints = (anchor.patrolWaypoints ?? [anchor.localPos])
        .map((pt) => localToWorld(pt, 0, centerMacro, centerMacro))
        .filter((pt) => {
          const wt = map.tiles[pt.z]?.[pt.y]?.[pt.x];
          return Boolean(wt && wt.walkable && wt.hasFloor);
        });

      usedEnemyKeys.add(k);
      enemySpawns.push({
        templateId: tpl.id,
        archetype: isBoss ? 'boss' : 'raider',
        isBoss,
        pos: wp,
        patrolWaypoints: waypoints.length > 0 ? waypoints : [wp],
        chunkId: centralChunk.id,
      });
    }
  }

  // Group scav candidates by macro-slot so we place at most 1 scav per sector before allowing duplicates
  const scavBySlot = new Map<string, Array<{ pos: Vec3; waypoints: Vec3[]; chunkId: string }>>();
  for (let i = 0; i < placedChunks.length; i++) {
    const p = placedChunks[i]!;
    if (p.macroX === centerMacro && p.macroY === centerMacro) continue;
    if (p.macroX === spawnCorner.x && p.macroY === spawnCorner.y) continue;
    if (!p.chunk.patrolAnchors) continue;

    const slotKey = `${p.macroX},${p.macroY}`;
    const bucket: Array<{ pos: Vec3; waypoints: Vec3[]; chunkId: string }> = [];
    for (let j = 0; j < p.chunk.patrolAnchors.length; j++) {
      const anchor = p.chunk.patrolAnchors[j]!;
      const wp = localToWorld(anchor.localPos, p.rot, p.macroX, p.macroY);
      const k = posKey(wp);
      if (spawnKeys.has(k) || extractKeys.has(k) || k === switchKey || containerKeys.has(k)) {
        continue;
      }
      if (minDistSqToTiles(wp, spawnTiles) < MIN_SCAV_DIST_FROM_SPAWN_SQ) {
        continue;
      }
      const tile = map.tiles[wp.z]?.[wp.y]?.[wp.x];
      if (!tile || !tile.walkable || !tile.hasFloor) continue;

      const waypoints = (anchor.patrolWaypoints ?? [anchor.localPos])
        .map((pt) => localToWorld(pt, p.rot, p.macroX, p.macroY))
        .filter((pt) => {
          const wt = map.tiles[pt.z]?.[pt.y]?.[pt.x];
          return Boolean(wt && wt.walkable && wt.hasFloor);
        });

      bucket.push({
        pos: wp,
        waypoints: waypoints.length > 0 ? waypoints : [wp],
        chunkId: p.chunk.id,
      });
    }
    if (bucket.length > 0) {
      scavBySlot.set(slotKey, bucket);
    }
  }

  const scavCountPick = nextRange(rng, zoneDef.scavMin, zoneDef.scavMax);
  rng = scavCountPick.next;
  const targetScavCount = scavCountPick.value;

  const slotKeysShuffled = shuffleWithRng(Array.from(scavBySlot.keys()), rng);
  rng = slotKeysShuffled.next;

  const firstPassCandidates: Array<{ pos: Vec3; waypoints: Vec3[]; chunkId: string }> = [];
  const overflowCandidates: Array<{ pos: Vec3; waypoints: Vec3[]; chunkId: string }> = [];
  for (const sKey of slotKeysShuffled.list) {
    const shBucket = shuffleWithRng(scavBySlot.get(sKey)!, rng);
    rng = shBucket.next;
    firstPassCandidates.push(shBucket.list[0]!);
    for (let j = 1; j < shBucket.list.length; j++) {
      overflowCandidates.push(shBucket.list[j]!);
    }
  }

  const orderedScavPool = [...firstPassCandidates, ...overflowCandidates];
  let scavsPlaced = 0;
  for (let i = 0; i < orderedScavPool.length && scavsPlaced < targetScavCount; i++) {
    const cand = orderedScavPool[i]!;
    const k = posKey(cand.pos);
    if (usedEnemyKeys.has(k)) continue;

    const tplPick = nextRange(rng, 0, scavTemplates.length - 1);
    rng = tplPick.next;
    const tpl = scavTemplates[tplPick.value]!;

    usedEnemyKeys.add(k);
    enemySpawns.push({
      templateId: tpl.id,
      archetype: 'scav',
      isBoss: false,
      pos: cand.pos,
      patrolWaypoints: cand.waypoints,
      chunkId: cand.chunkId,
    });
    scavsPlaced++;
  }

  // Validate counts and 3D reachability from spawnTiles[0].
  const bossCount = enemySpawns.filter((e) => e.archetype === 'boss').length;
  const raiderCount = enemySpawns.filter((e) => e.archetype === 'raider').length;
  if (
    bossCount !== 1 ||
    raiderCount !== zoneDef.raiderCount ||
    scavsPlaced < zoneDef.scavMin ||
    scavsPlaced > zoneDef.scavMax
  ) {
    return null;
  }

  const intelDesk = containerSpawns.find((c) => c.isIntelDesk && c.pos.z === 1);
  if (!intelDesk) return null;

  const reachableUnlocked = bfsReachableSet(map, spawnTiles[0]!, false);
  const reachableWithKeys = bfsReachableSet(map, spawnTiles[0]!, true);

  for (let i = 0; i < spawnTiles.length; i++) {
    if (!reachableUnlocked.has(posKey(spawnTiles[i]!))) return null;
  }
  if (!reachableUnlocked.has(posKey(intelDesk.pos))) return null;
  if (!reachableUnlocked.has(posKey(powerSwitch.pos))) return null;
  for (let i = 0; i < alwaysTiles.length; i++) {
    if (!reachableUnlocked.has(posKey(alwaysTiles[i]!))) return null;
  }
  for (let i = 0; i < condTiles.length; i++) {
    if (!reachableUnlocked.has(posKey(condTiles[i]!))) return null;
  }
  for (let i = 0; i < containerSpawns.length; i++) {
    const c = containerSpawns[i]!;
    const ck = posKey(c.pos);
    if (c.requiresKey) {
      if (!reachableWithKeys.has(ck) || reachableUnlocked.has(ck)) return null;
    } else {
      if (!reachableUnlocked.has(ck)) return null;
    }
  }
  for (let i = 0; i < lockedDoors.length; i++) {
    const ld = lockedDoors[i]!;
    const tile = map.tiles[ld.pos.z]?.[ld.pos.y]?.[ld.pos.x];
    if (!tile || tile.edges[ld.dir] !== 'door_locked') return null;
    const opp = edgeStep(ld.pos, ld.dir);
    if (!reachableUnlocked.has(posKey(ld.pos)) && !reachableUnlocked.has(posKey(opp))) {
      return null;
    }
  }
  for (let i = 0; i < enemySpawns.length; i++) {
    if (!reachableUnlocked.has(posKey(enemySpawns[i]!.pos))) return null;
  }

  return {
    map,
    spawnTiles,
    extracts,
    powerSwitch,
    containerSpawns,
    lockedDoors,
    enemySpawns,
    rngAfterGen: rng,
    attemptNonce: nonce,
  };
}

/**
 * Generates a deterministic 40x40x2 raid map by stitching 1 central 2-story Landmark chunk
 * with 24 rotated perimeter POI chunks across a 5x5 macro-grid, validating edge symmetry and 3D BFS reachability.
 */
export function generateRaidMap(
  seedStr: string,
  zoneId: RaidZoneId = 'depot',
  options?: GenerateRaidMapOptions
): GeneratedRaidMap {
  for (let nonce = 0; nonce < MAX_GENERATION_ATTEMPTS; nonce++) {
    const attempt = tryGenerateAttempt(seedStr, nonce, zoneId, options);
    if (attempt) {
      return attempt;
    }
  }
  throw new Error(
    `Failed to generate valid ${zoneId} raid map for seed "${seedStr}" within ${MAX_GENERATION_ATTEMPTS} attempts`
  );
}
