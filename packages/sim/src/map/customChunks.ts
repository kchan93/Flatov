import { EDGE_DELTAS, OPPOSITE_EDGE } from '../types/common';
import type { EdgeDir, FloorIndex, RaidZoneId, Vec3 } from '../types/common';
import { CHUNK_SIZE, MAP_FLOORS } from '../types/map';
import type {
  ChunkDef,
  ChunkEdgeOverride,
  ChunkSlotRole,
  CustomChunkEntry,
  EdgeFeature,
} from '../types/map';
import {
  BUNKER_CENTRAL_CHUNKS,
  BUNKER_PERIMETER_CHUNKS,
  CENTRAL_CHUNKS,
  CLINIC_CENTRAL_CHUNKS,
  CLINIC_PERIMETER_CHUNKS,
  PERIMETER_CHUNKS,
} from './chunks';

export interface ChunkValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

function inLocalBounds(x: number, y: number, z: number): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    Number.isInteger(z) &&
    x >= 0 &&
    x < CHUNK_SIZE &&
    y >= 0 &&
    y < CHUNK_SIZE &&
    z >= 0 &&
    z < MAP_FLOORS
  );
}

function edgeKey(x: number, y: number, z: number, dir: EdgeDir): string {
  return `${x},${y},${z}:${dir}`;
}

function isOuterSeamEdge(x: number, y: number, dir: EdgeDir): boolean {
  return (
    (y === 0 && dir === 'N') ||
    (y === CHUNK_SIZE - 1 && dir === 'S') ||
    (x === 0 && dir === 'W') ||
    (x === CHUNK_SIZE - 1 && dir === 'E')
  );
}

/**
 * Validates a reusable 8x8x2 ChunkDef against seam, symmetry, stair, and role invariants.
 */
export function validateChunkDef(chunk: ChunkDef, role: ChunkSlotRole): ChunkValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!chunk || typeof chunk !== 'object') {
    return { ok: false, errors: ['Chunk definition must be an object.'], warnings };
  }
  if (!chunk.id || typeof chunk.id !== 'string' || !chunk.id.trim()) {
    errors.push('Chunk ID must be a non-empty string.');
  }
  if (chunk.width !== CHUNK_SIZE || chunk.height !== CHUNK_SIZE || chunk.floors !== MAP_FLOORS) {
    errors.push(`Chunk dimensions must be ${CHUNK_SIZE}x${CHUNK_SIZE}x${MAP_FLOORS}.`);
  }

  const tileState = new Map<
    string,
    { walkable: boolean; hasFloor: boolean; stairToLocal?: Vec3 }
  >();
  for (let z = 0; z < MAP_FLOORS; z++) {
    for (let y = 0; y < CHUNK_SIZE; y++) {
      for (let x = 0; x < CHUNK_SIZE; x++) {
        tileState.set(`${x},${y},${z}`, { walkable: z === 0, hasFloor: z === 0 });
      }
    }
  }

  if (chunk.tiles) {
    for (let i = 0; i < chunk.tiles.length; i++) {
      const ov = chunk.tiles[i]!;
      const p = ov.localPos;
      if (!p || !inLocalBounds(p.x, p.y, p.z)) {
        errors.push(`Tile override #${i} out of bounds: (${p?.x},${p?.y},${p?.z}).`);
        continue;
      }
      const key = `${p.x},${p.y},${p.z}`;
      const prev = tileState.get(key)!;
      tileState.set(key, {
        walkable: ov.walkable !== undefined ? ov.walkable : prev.walkable,
        hasFloor: ov.hasFloor !== undefined ? ov.hasFloor : prev.hasFloor,
        stairToLocal: ov.stairToLocal !== undefined ? ov.stairToLocal : prev.stairToLocal,
      });
    }
  }

  let z0WalkableCount = 0;
  for (let y = 0; y < CHUNK_SIZE; y++) {
    for (let x = 0; x < CHUNK_SIZE; x++) {
      const t = tileState.get(`${x},${y},0`)!;
      if (t.walkable && t.hasFloor) z0WalkableCount++;
    }
  }
  if (z0WalkableCount === 0) {
    errors.push('Ground floor (1F) must have at least one walkable tile.');
  }

  // Validate stairs are inside bounds and bidirectionally linked
  for (const [key, t] of tileState.entries()) {
    if (!t.stairToLocal) continue;
    const target = t.stairToLocal;
    if (!inLocalBounds(target.x, target.y, target.z)) {
      errors.push(`Stair at (${key}) points out of bounds to (${target.x},${target.y},${target.z}).`);
      continue;
    }
    const targetState = tileState.get(`${target.x},${target.y},${target.z}`);
    if (!targetState || !targetState.walkable || !targetState.hasFloor) {
      errors.push(`Stair target (${target.x},${target.y},${target.z}) is not walkable.`);
    }
    const [sx, sy, sz] = key.split(',').map(Number);
    if (sz === target.z) {
      errors.push(`Stair at (${key}) must connect to the opposite floor.`);
    } else if (
      !targetState?.stairToLocal ||
      targetState.stairToLocal.x !== sx ||
      targetState.stairToLocal.y !== sy ||
      targetState.stairToLocal.z !== sz
    ) {
      errors.push(`Stair at (${key}) is missing a reciprocal link from (${target.x},${target.y},${target.z}).`);
    }
  }

  // Validate outer seam openness and internal edge symmetry
  const edgeMap = new Map<string, EdgeFeature>();
  if (chunk.edges) {
    for (let i = 0; i < chunk.edges.length; i++) {
      const ev: ChunkEdgeOverride = chunk.edges[i]!;
      if (!inLocalBounds(ev.localX, ev.localY, ev.z)) {
        errors.push(`Edge #${i} out of bounds: (${ev.localX},${ev.localY},${ev.z}:${ev.dir}).`);
        continue;
      }
      if (isOuterSeamEdge(ev.localX, ev.localY, ev.dir) && ev.feature !== 'open') {
        errors.push(
          `Outer seam edge (${ev.localX},${ev.localY},${ev.z}:${ev.dir}) must remain 'open' so rotated chunks stitch cleanly.`
        );
      }
      edgeMap.set(edgeKey(ev.localX, ev.localY, ev.z, ev.dir), ev.feature);
    }
  }

  for (const [k, feat] of edgeMap.entries()) {
    const [coord, dirRaw] = k.split(':') as [string, EdgeDir];
    const [x, y, z] = coord.split(',').map(Number) as [number, number, FloorIndex];
    const delta = EDGE_DELTAS[dirRaw];
    const nx = x + delta.x;
    const ny = y + delta.y;
    if (!inLocalBounds(nx, ny, z)) continue;
    const opp = OPPOSITE_EDGE[dirRaw];
    const oppFeat = edgeMap.get(edgeKey(nx, ny, z, opp)) ?? 'open';
    if (oppFeat !== feat) {
      errors.push(
        `Asymmetric edge (${x},${y},${z}:${dirRaw}=${feat}) vs (${nx},${ny},${z}:${opp}=${oppFeat}).`
      );
    }
  }

  // Validate anchors stay inside chunk bounds
  const checkAnchor = (label: string, p: Vec3 | undefined): void => {
    if (!p) return;
    if (!inLocalBounds(p.x, p.y, p.z)) {
      errors.push(`${label} out of bounds: (${p.x},${p.y},${p.z}).`);
    }
  };

  chunk.spawnAnchors?.forEach((p, idx) => checkAnchor(`Spawn anchor #${idx}`, p));
  checkAnchor('Switch anchor', chunk.switchAnchor);
  checkAnchor('Intel anchor', chunk.intelAnchor);
  checkAnchor('Boss anchor', chunk.bossAnchor);
  chunk.containerAnchors?.forEach((c, idx) => checkAnchor(`Container "${c.label}" #${idx}`, c.localPos));
  chunk.lockedDoorAnchors?.forEach((ld, idx) => {
    checkAnchor(`Locked door "${ld.label}" #${idx}`, ld.localPos);
    if (inLocalBounds(ld.localPos.x, ld.localPos.y, ld.localPos.z) && isOuterSeamEdge(ld.localPos.x, ld.localPos.y, ld.dir)) {
      errors.push(`Locked door "${ld.label}" cannot sit on an outer chunk seam.`);
    }
  });
  chunk.patrolAnchors?.forEach((pa, idx) => {
    checkAnchor(`Patrol anchor #${idx}`, pa.localPos);
    pa.patrolWaypoints?.forEach((wp, wIdx) => checkAnchor(`Patrol #${idx} waypoint #${wIdx}`, wp));
  });

  if (role === 'central') {
    const hasIntelDesk = Boolean(
      chunk.containerAnchors?.some((c) => c.kind === 'intel_desk' && c.localPos.z === 1)
    );
    if (!hasIntelDesk) {
      errors.push('Central 2F landmarks require at least one intel_desk container on 2F (z=1).');
    }
    const bossCount =
      chunk.patrolAnchors?.filter((p) => p.isBoss || p.archetype === 'boss').length ?? 0;
    if (bossCount < 1) {
      errors.push('Central 2F landmarks require at least one boss patrol anchor.');
    }
    const raiderCount =
      chunk.patrolAnchors?.filter((p) => !p.isBoss && p.archetype === 'raider').length ?? 0;
    if (raiderCount < 2) {
      warnings.push(`Only ${raiderCount} raider anchor(s) placed; Depot needs 2, Clinic 3, Bunker 4.`);
    } else if (raiderCount < 4) {
      warnings.push(`${raiderCount} raider anchor(s) placed; Bunker Tier 3 expects 4 raiders.`);
    }
  } else {
    if (!chunk.containerAnchors || chunk.containerAnchors.length === 0) {
      warnings.push('No loot containers placed in this perimeter chunk.');
    }
    if (!chunk.patrolAnchors || chunk.patrolAnchors.length === 0) {
      warnings.push('No patrol anchors placed in this perimeter chunk.');
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Resolves the active central and perimeter chunk pools for a zone after applying valid
 * custom chunk overrides (matching ID replaces built-in) and additions.
 */
export function resolveZoneChunkPools(
  zoneId: RaidZoneId,
  customChunks?: readonly CustomChunkEntry[]
): { centralPool: ChunkDef[]; perimeterPool: ChunkDef[] } {
  const centralPool: ChunkDef[] = (
    zoneId === 'bunker'
      ? BUNKER_CENTRAL_CHUNKS
      : zoneId === 'clinic'
        ? CLINIC_CENTRAL_CHUNKS
        : CENTRAL_CHUNKS
  ).slice();
  const perimeterPool: ChunkDef[] = (
    zoneId === 'bunker'
      ? BUNKER_PERIMETER_CHUNKS
      : zoneId === 'clinic'
        ? CLINIC_PERIMETER_CHUNKS
        : PERIMETER_CHUNKS
  ).slice();

  if (!customChunks || customChunks.length === 0) {
    return { centralPool, perimeterPool };
  }

  for (let i = 0; i < customChunks.length; i++) {
    const entry = customChunks[i];
    if (!entry || !entry.enabled) continue;
    if (!validateChunkDef(entry.chunk, entry.role).ok) continue;

    const targetPool = entry.role === 'central' ? centralPool : perimeterPool;
    const existingIdx = targetPool.findIndex((c) => c.id === entry.chunk.id);
    if (existingIdx >= 0) {
      if (entry.zones.length === 0 || entry.zones.includes(zoneId)) {
        targetPool[existingIdx] = entry.chunk;
      }
    } else if (entry.zones.includes(zoneId)) {
      targetPool.push(entry.chunk);
    }
  }

  return { centralPool, perimeterPool };
}

const VALID_ZONES = new Set<RaidZoneId>(['depot', 'clinic', 'bunker']);

/**
 * Safely filters persisted/imported JSON into valid CustomChunkEntry records without throwing.
 */
export function sanitizeCustomChunkEntries(raw: unknown): CustomChunkEntry[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: CustomChunkEntry[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<CustomChunkEntry>;
    const role: ChunkSlotRole = rec.role === 'central' ? 'central' : 'perimeter';
    if (!rec.chunk || typeof rec.chunk !== 'object') continue;
    if (!rec.chunk.id || typeof rec.chunk.id !== 'string') continue;
    if (seenIds.has(rec.chunk.id)) continue;
    const zonesRaw = Array.isArray(rec.zones) ? rec.zones : [];
    const zones = zonesRaw.filter((z): z is RaidZoneId => typeof z === 'string' && VALID_ZONES.has(z as RaidZoneId));
    if (zones.length === 0) {
      zones.push('depot');
    }
    const validation = validateChunkDef(rec.chunk as ChunkDef, role);
    if (!validation.ok) continue;
    seenIds.add(rec.chunk.id);
    out.push({
      chunk: rec.chunk as ChunkDef,
      zones,
      role,
      enabled: rec.enabled !== false,
    });
  }
  return out;
}

/**
 * Formats a ChunkDef as paste-ready TypeScript source for packages/sim/src/map/chunks.ts.
 */
export function serializeChunkToTypeScript(chunk: ChunkDef): string {
  const safeIdent = chunk.id
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/^([0-9])/, '_$1')
    .toUpperCase();
  const json = JSON.stringify(chunk, null, 2);
  return `export const CHUNK_${safeIdent}: ChunkDef = ${json};\n`;
}
