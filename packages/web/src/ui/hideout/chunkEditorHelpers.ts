import {
  BUNKER_CENTRAL_CHUNKS,
  BUNKER_PERIMETER_CHUNKS,
  CENTRAL_CHUNKS,
  CHUNK_SIZE,
  CLINIC_CENTRAL_CHUNKS,
  CLINIC_PERIMETER_CHUNKS,
  EDGE_DELTAS,
  MAP_FLOORS,
  OPPOSITE_EDGE,
  PERIMETER_CHUNKS,
} from '@flatov/sim';
import type {
  ChunkContainerAnchor,
  ChunkDef,
  ChunkEdgeOverride,
  ChunkLockedDoorAnchor,
  ChunkPatrolAnchor,
  ChunkSlotRole,
  ChunkTileOverride,
  EdgeDir,
  EdgeFeature,
  FloorIndex,
  ItemDefId,
  RaidZoneId,
  TileSurface,
  Vec3,
} from '@flatov/sim';

export type AnchorToolKind =
  | 'crate'
  | 'medcase'
  | 'safe'
  | 'safe_vault'
  | 'intel_desk'
  | 'power_switch'
  | 'spawn'
  | 'scav'
  | 'raider'
  | 'boss'
  | 'erase';

export function isOuterChunkSeam(x: number, y: number, dir: EdgeDir): boolean {
  return (
    (y === 0 && dir === 'N') ||
    (y === CHUNK_SIZE - 1 && dir === 'S') ||
    (x === 0 && dir === 'W') ||
    (x === CHUNK_SIZE - 1 && dir === 'E')
  );
}

export function getDefaultKeyForZone(zoneId: RaidZoneId): ItemDefId {
  if (zoneId === 'bunker') return 'key_bunker_armory';
  if (zoneId === 'clinic') return 'key_clinic_lab';
  return 'key_depot_vault';
}

export function getDefaultZonesForBuiltInChunk(chunkId: string): {
  role: ChunkSlotRole;
  zones: RaidZoneId[];
} {
  const zones: RaidZoneId[] = [];
  let role: ChunkSlotRole = 'perimeter';

  if (CENTRAL_CHUNKS.some((c) => c.id === chunkId)) {
    role = 'central';
    zones.push('depot');
  }
  if (CLINIC_CENTRAL_CHUNKS.some((c) => c.id === chunkId)) {
    role = 'central';
    zones.push('clinic');
  }
  if (BUNKER_CENTRAL_CHUNKS.some((c) => c.id === chunkId)) {
    role = 'central';
    zones.push('bunker');
  }
  if (role === 'perimeter') {
    if (PERIMETER_CHUNKS.some((c) => c.id === chunkId)) zones.push('depot');
    if (CLINIC_PERIMETER_CHUNKS.some((c) => c.id === chunkId)) zones.push('clinic');
    if (BUNKER_PERIMETER_CHUNKS.some((c) => c.id === chunkId)) zones.push('bunker');
  }
  if (zones.length === 0) {
    zones.push('depot');
  }
  return { role, zones };
}

export function cloneChunkDef(chunk: ChunkDef, newId?: string, newName?: string): ChunkDef {
  const copy = JSON.parse(JSON.stringify(chunk)) as ChunkDef;
  if (newId !== undefined) copy.id = newId;
  if (newName !== undefined) copy.name = newName;
  return copy;
}

function sameVec3(a: Vec3, b: Vec3): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

function upsertEdgeOverride(
  edges: ChunkEdgeOverride[],
  x: number,
  y: number,
  z: FloorIndex,
  dir: EdgeDir,
  feature: EdgeFeature
): void {
  const idx = edges.findIndex((e) => e.localX === x && e.localY === y && e.z === z && e.dir === dir);
  if (feature === 'open') {
    if (idx >= 0) edges.splice(idx, 1);
    return;
  }
  const next: ChunkEdgeOverride = { localX: x, localY: y, z, dir, feature };
  if (idx >= 0) {
    edges[idx] = next;
  } else {
    edges.push(next);
  }
}

export function getChunkTileAt(
  chunk: ChunkDef,
  x: number,
  y: number,
  z: FloorIndex
): { walkable: boolean; hasFloor: boolean; surface: TileSurface; stairToLocal?: Vec3; roomLabel?: string } {
  const ov = chunk.tiles?.find(
    (t) => t.localPos.x === x && t.localPos.y === y && t.localPos.z === z
  );
  if (ov) {
    return {
      walkable: ov.walkable ?? (z === 0),
      hasFloor: ov.hasFloor ?? (z === 0),
      surface: ov.surface ?? (z === 0 ? 'dirt' : 'void'),
      ...(ov.stairToLocal ? { stairToLocal: ov.stairToLocal } : {}),
      ...(ov.roomLabel ? { roomLabel: ov.roomLabel } : {}),
    };
  }
  return {
    walkable: z === 0,
    hasFloor: z === 0,
    surface: z === 0 ? 'dirt' : 'void',
  };
}

export function setChunkTileSurface(
  chunk: ChunkDef,
  x: number,
  y: number,
  z: FloorIndex,
  surface: TileSurface
): ChunkDef {
  if (x < 0 || x >= CHUNK_SIZE || y < 0 || y >= CHUNK_SIZE || z < 0 || z >= MAP_FLOORS) {
    return chunk;
  }
  const next = cloneChunkDef(chunk);
  const tiles: ChunkTileOverride[] = next.tiles ? next.tiles.slice() : [];
  const existingIdx = tiles.findIndex(
    (t) => t.localPos.x === x && t.localPos.y === y && t.localPos.z === z
  );
  const isVoid = surface === 'void';
  const prev = existingIdx >= 0 ? tiles[existingIdx]! : undefined;

  // If clearing a stair tile to void, remove both halves of the stair link
  if (isVoid && prev?.stairToLocal) {
    const partner = prev.stairToLocal;
    const pIdx = tiles.findIndex(
      (t) =>
        t.localPos.x === partner.x &&
        t.localPos.y === partner.y &&
        t.localPos.z === partner.z
    );
    if (pIdx >= 0) {
      const pCopy = { ...tiles[pIdx]! };
      delete pCopy.stairToLocal;
      tiles[pIdx] = pCopy;
    }
  }

  const updated: ChunkTileOverride = {
    localPos: { x, y, z },
    walkable: !isVoid,
    hasFloor: !isVoid,
    surface,
    ...(prev?.roomLabel ? { roomLabel: prev.roomLabel } : {}),
    ...(!isVoid && prev?.stairToLocal ? { stairToLocal: prev.stairToLocal } : {}),
  };

  if (existingIdx >= 0) {
    tiles[existingIdx] = updated;
  } else {
    tiles.push(updated);
  }
  next.tiles = tiles;
  return next;
}

export function getChunkEdgeAt(
  chunk: ChunkDef,
  x: number,
  y: number,
  z: FloorIndex,
  dir: EdgeDir
): EdgeFeature {
  const ov = chunk.edges?.find(
    (e) => e.localX === x && e.localY === y && e.z === z && e.dir === dir
  );
  return ov ? ov.feature : 'open';
}

export function setChunkMirroredEdge(
  chunk: ChunkDef,
  x: number,
  y: number,
  z: FloorIndex,
  dir: EdgeDir,
  feature: EdgeFeature,
  lockKeyDefId: ItemDefId = 'key_depot_vault'
): ChunkDef {
  if (x < 0 || x >= CHUNK_SIZE || y < 0 || y >= CHUNK_SIZE || z < 0 || z >= MAP_FLOORS) {
    return chunk;
  }
  if (isOuterChunkSeam(x, y, dir)) {
    return chunk;
  }
  const delta = EDGE_DELTAS[dir];
  const nx = x + delta.x;
  const ny = y + delta.y;
  if (nx < 0 || nx >= CHUNK_SIZE || ny < 0 || ny >= CHUNK_SIZE) {
    return chunk;
  }
  const opp = OPPOSITE_EDGE[dir];

  const next = cloneChunkDef(chunk);
  const edges: ChunkEdgeOverride[] = next.edges ? next.edges.slice() : [];
  upsertEdgeOverride(edges, x, y, z, dir, feature);
  upsertEdgeOverride(edges, nx, ny, z, opp, feature);
  next.edges = edges;

  const matchesEdge = (ld: ChunkLockedDoorAnchor): boolean => {
    const sameSide = ld.localPos.x === x && ld.localPos.y === y && ld.localPos.z === z && ld.dir === dir;
    const oppSide = ld.localPos.x === nx && ld.localPos.y === ny && ld.localPos.z === z && ld.dir === opp;
    return sameSide || oppSide;
  };

  let lockedDoors: ChunkLockedDoorAnchor[] = next.lockedDoorAnchors ? next.lockedDoorAnchors.slice() : [];
  if (feature === 'door_locked') {
    if (!lockedDoors.some(matchesEdge)) {
      lockedDoors.push({
        localPos: { x, y, z },
        dir,
        keyDefId: lockKeyDefId,
        label: 'Locked Vault Door',
      });
    }
  } else {
    lockedDoors = lockedDoors.filter((ld) => !matchesEdge(ld));
  }
  if (lockedDoors.length > 0) {
    next.lockedDoorAnchors = lockedDoors;
  } else {
    delete next.lockedDoorAnchors;
  }
  return next;
}

export function toggleChunkStairsAt(chunk: ChunkDef, x: number, y: number): ChunkDef {
  if (x < 0 || x >= CHUNK_SIZE || y < 0 || y >= CHUNK_SIZE) {
    return chunk;
  }
  const next = cloneChunkDef(chunk);
  const tiles: ChunkTileOverride[] = next.tiles ? next.tiles.slice() : [];
  const f0Idx = tiles.findIndex((t) => t.localPos.x === x && t.localPos.y === y && t.localPos.z === 0);
  const f1Idx = tiles.findIndex((t) => t.localPos.x === x && t.localPos.y === y && t.localPos.z === 1);
  const hasStair = Boolean(f0Idx >= 0 && tiles[f0Idx]!.stairToLocal);

  if (hasStair) {
    if (f0Idx >= 0) {
      const c0 = { ...tiles[f0Idx]! };
      delete c0.stairToLocal;
      tiles[f0Idx] = c0;
    }
    if (f1Idx >= 0) {
      const c1 = { ...tiles[f1Idx]! };
      delete c1.stairToLocal;
      tiles[f1Idx] = c1;
    }
  } else {
    const t0: ChunkTileOverride = {
      localPos: { x, y, z: 0 },
      walkable: true,
      hasFloor: true,
      surface: 'metal',
      stairToLocal: { x, y, z: 1 },
    };
    const t1: ChunkTileOverride = {
      localPos: { x, y, z: 1 },
      walkable: true,
      hasFloor: true,
      surface: 'metal',
      stairToLocal: { x, y, z: 0 },
    };
    if (f0Idx >= 0) tiles[f0Idx] = t0;
    else tiles.push(t0);
    if (f1Idx >= 0) tiles[f1Idx] = t1;
    else tiles.push(t1);
  }
  next.tiles = tiles;
  return next;
}

export function applyChunkAnchorTool(
  chunk: ChunkDef,
  x: number,
  y: number,
  z: FloorIndex,
  tool: AnchorToolKind
): ChunkDef {
  if (x < 0 || x >= CHUNK_SIZE || y < 0 || y >= CHUNK_SIZE || z < 0 || z >= MAP_FLOORS) {
    return chunk;
  }
  const pos: Vec3 = { x, y, z };
  const next = cloneChunkDef(chunk);

  // Ensure tile is walkable when placing any anchor
  if (tool !== 'erase') {
    const tileInfo = getChunkTileAt(next, x, y, z);
    if (!tileInfo.hasFloor || !tileInfo.walkable) {
      const fixed = setChunkTileSurface(next, x, y, z, z === 0 ? 'concrete' : 'tile');
      next.tiles = fixed.tiles;
    }
  }

  let containers: ChunkContainerAnchor[] = next.containerAnchors ? next.containerAnchors.slice() : [];
  let patrols: ChunkPatrolAnchor[] = next.patrolAnchors ? next.patrolAnchors.slice() : [];
  let spawns: Vec3[] = next.spawnAnchors ? next.spawnAnchors.slice() : [];

  // Remove any existing anchor at this exact tile when erasing or replacing
  if (tool === 'erase') {
    containers = containers.filter((c) => !sameVec3(c.localPos, pos));
    patrols = patrols.filter((p) => !sameVec3(p.localPos, pos));
    spawns = spawns.filter((s) => !sameVec3(s, pos));
    if (next.switchAnchor && sameVec3(next.switchAnchor, pos)) delete next.switchAnchor;
    if (next.intelAnchor && sameVec3(next.intelAnchor, pos)) delete next.intelAnchor;
    if (next.bossAnchor && sameVec3(next.bossAnchor, pos)) delete next.bossAnchor;
  } else if (tool === 'power_switch') {
    next.switchAnchor = pos;
  } else if (tool === 'spawn') {
    if (!spawns.some((s) => sameVec3(s, pos))) {
      spawns.push(pos);
    }
  } else if (tool === 'crate' || tool === 'medcase' || tool === 'safe' || tool === 'safe_vault' || tool === 'intel_desk') {
    containers = containers.filter((c) => !sameVec3(c.localPos, pos));
    if (tool === 'crate') {
      containers.push({ localPos: pos, kind: 'crate', label: 'Supply Crate', lootTier: 2 });
    } else if (tool === 'medcase') {
      containers.push({ localPos: pos, kind: 'medcase', label: 'Medcase', lootTier: 2 });
    } else if (tool === 'safe') {
      containers.push({ localPos: pos, kind: 'safe', label: 'Office Safe', lootTier: 3 });
    } else if (tool === 'safe_vault') {
      containers.push({
        localPos: pos,
        kind: 'safe',
        label: 'Vault Safe',
        lootTier: 4,
        requiresKey: true,
      });
    } else {
      containers.push({ localPos: pos, kind: 'intel_desk', label: 'Objective Desk', lootTier: 4 });
      next.intelAnchor = pos;
    }
  } else if (tool === 'scav' || tool === 'raider' || tool === 'boss') {
    patrols = patrols.filter((p) => !sameVec3(p.localPos, pos));
    patrols.push({
      localPos: pos,
      archetype: tool,
      ...(tool === 'boss' ? { isBoss: true } : {}),
      patrolWaypoints: [pos],
    });
    if (tool === 'boss') {
      next.bossAnchor = pos;
    }
  }

  if (containers.length > 0) next.containerAnchors = containers;
  else delete next.containerAnchors;
  if (patrols.length > 0) next.patrolAnchors = patrols;
  else delete next.patrolAnchors;
  if (spawns.length > 0) next.spawnAnchors = spawns;
  else delete next.spawnAnchors;

  return next;
}

/**
 * Generates a valid starter 8x8x2 ChunkDef ready to tweak in Map Studio or test in a raid.
 */
export function createStarterChunk(
  role: ChunkSlotRole,
  id: string,
  name: string,
  zoneId: RaidZoneId = 'depot'
): ChunkDef {
  let chunk: ChunkDef = {
    id,
    name,
    kind: role === 'central' ? 'office' : 'yard',
    width: CHUNK_SIZE,
    height: CHUNK_SIZE,
    floors: MAP_FLOORS,
    tiles: [],
    edges: [],
  };

  if (role === 'perimeter') {
    for (let y = 1; y <= 6; y++) {
      for (let x = 1; x <= 6; x++) {
        chunk = setChunkTileSurface(chunk, x, y, 0, x >= 2 && x <= 5 && y >= 2 && y <= 5 ? 'concrete' : 'dirt');
      }
    }
    chunk = setChunkMirroredEdge(chunk, 2, 2, 0, 'N', 'low_cover');
    chunk = setChunkMirroredEdge(chunk, 3, 2, 0, 'N', 'low_cover');
    chunk = setChunkMirroredEdge(chunk, 4, 5, 0, 'S', 'high_cover');
    chunk = applyChunkAnchorTool(chunk, 3, 3, 0, 'crate');
    chunk = applyChunkAnchorTool(chunk, 5, 4, 0, 'scav');
    chunk.switchAnchor = { x: 2, y: 5, z: 0 };
    return chunk;
  }

  // Central 2-story landmark with stairs, intel desk, locked vault, boss, and 4 raiders
  const keyDefId = getDefaultKeyForZone(zoneId);
  for (let y = 1; y <= 6; y++) {
    for (let x = 1; x <= 6; x++) {
      chunk = setChunkTileSurface(chunk, x, y, 0, 'concrete');
      chunk = setChunkTileSurface(chunk, x, y, 1, 'tile');
    }
  }
  // Outer building walls (still inside chunk boundary so chunk seams stay open!)
  for (let x = 1; x <= 6; x++) {
    if (x !== 3) chunk = setChunkMirroredEdge(chunk, x, 1, 0, 'N', 'wall');
    if (x !== 4) chunk = setChunkMirroredEdge(chunk, x, 6, 0, 'S', 'wall');
    chunk = setChunkMirroredEdge(chunk, x, 1, 1, 'N', 'wall');
    chunk = setChunkMirroredEdge(chunk, x, 6, 1, 'S', 'wall');
  }
  for (let y = 1; y <= 6; y++) {
    if (y !== 3) chunk = setChunkMirroredEdge(chunk, 1, y, 0, 'W', 'wall');
    if (y !== 4) chunk = setChunkMirroredEdge(chunk, 6, y, 0, 'E', 'wall');
    chunk = setChunkMirroredEdge(chunk, 1, y, 1, 'W', 'wall');
    chunk = setChunkMirroredEdge(chunk, 6, y, 1, 'E', 'wall');
  }
  chunk = setChunkMirroredEdge(chunk, 3, 1, 0, 'N', 'door_closed');
  chunk = setChunkMirroredEdge(chunk, 4, 6, 0, 'S', 'door_closed');
  chunk = setChunkMirroredEdge(chunk, 1, 3, 0, 'W', 'door_open');
  chunk = setChunkMirroredEdge(chunk, 6, 4, 0, 'E', 'door_open');

  // Locked 2F vault room at (6, 1, 1) with door on (5, 1, 1).E
  chunk = setChunkMirroredEdge(chunk, 6, 1, 1, 'S', 'wall');
  chunk = setChunkMirroredEdge(chunk, 5, 1, 1, 'E', 'door_locked', keyDefId);

  // Linked stairs (1, 6, 0) <-> (1, 6, 1)
  chunk = toggleChunkStairsAt(chunk, 1, 6);

  // Required anchors
  chunk = applyChunkAnchorTool(chunk, 6, 1, 1, 'safe_vault');
  chunk = applyChunkAnchorTool(chunk, 2, 2, 1, 'intel_desk');
  chunk = applyChunkAnchorTool(chunk, 5, 3, 0, 'crate');
  chunk = applyChunkAnchorTool(chunk, 3, 2, 1, 'boss');
  chunk = applyChunkAnchorTool(chunk, 2, 4, 1, 'raider');
  chunk = applyChunkAnchorTool(chunk, 4, 4, 1, 'raider');
  chunk = applyChunkAnchorTool(chunk, 4, 2, 0, 'raider');
  chunk = applyChunkAnchorTool(chunk, 2, 2, 0, 'raider');

  return chunk;
}
