import { describe, expect, it } from 'vitest';
import {
  CHUNK_SIZE,
  EDGE_DIRS,
  MACRO_GRID_SIZE,
  MAP_FLOORS,
  MAP_HEIGHT,
  MAP_WIDTH,
  isWithinNoiseRadius,
} from '../src/index';
import {
  ALL_CHUNKS,
  BUNKER_CENTRAL_CHUNKS,
  BUNKER_PERIMETER_CHUNKS,
  CENTRAL_CHUNKS,
  CLINIC_CENTRAL_CHUNKS,
  CLINIC_PERIMETER_CHUNKS,
  OPPOSITE_DIR,
  PERIMETER_CHUNKS,
  buildSmokeTileKeySet,
  computeFogOfWar,
  createEmptyFog,
  edgeBlocksLos,
  edgeBlocksMovement,
  edgeStep,
  findPath,
  generateRaidMap,
  getDirectionalCover,
  getMoveStepApCost,
  getReachableTiles,
  hasHighGround,
  hasLineOfSight,
  posKey,
  resolveEffectiveCover,
  rotateChunkLocalPos,
  rotateEdgeDir,
  setMirroredEdge,
  validateChunkDef,
  validateEdgeSymmetry,
} from '../src/map/index';
import type { ChunkDef, CustomChunkEntry, EdgeFeature, MapGrid, Tile, Vec3 } from '../src/index';

function makeEmptyTestMap(width = 8, height = 8, floors = 2): MapGrid {
  const tiles: Tile[][][] = [];
  for (let z = 0; z < floors; z++) {
    const layer: Tile[][] = [];
    for (let y = 0; y < height; y++) {
      const row: Tile[] = [];
      for (let x = 0; x < width; x++) {
        row.push({
          pos: { x, y, z },
          walkable: z === 0,
          hasFloor: z === 0,
          surface: z === 0 ? 'concrete' : 'void',
          edges: { N: 'open', E: 'open', S: 'open', W: 'open' },
        });
      }
      layer.push(row);
    }
    tiles.push(layer);
  }
  return { width, height, floors, tiles };
}

function edgePassableForBfs(feature: EdgeFeature, allowLocked = false): boolean {
  return (
    feature === 'open' ||
    feature === 'door_open' ||
    feature === 'door_breached' ||
    feature === 'door_closed' ||
    (allowLocked && feature === 'door_locked')
  );
}

function runIndependentBfs(map: MapGrid, start: Vec3, allowLocked = false): Set<string> {
  const seen = new Set<string>();
  const q: Vec3[] = [start];
  seen.add(posKey(start));
  let head = 0;
  while (head < q.length) {
    const cur = q[head++]!;
    const tile = map.tiles[cur.z]?.[cur.y]?.[cur.x];
    if (!tile) continue;
    for (const dir of EDGE_DIRS) {
      if (!edgePassableForBfs(tile.edges[dir], allowLocked)) continue;
      const nxt = edgeStep(cur, dir);
      const nt = map.tiles[nxt.z]?.[nxt.y]?.[nxt.x];
      if (!nt || !nt.walkable || !nt.hasFloor) continue;
      if (!edgePassableForBfs(nt.edges[OPPOSITE_DIR[dir]], allowLocked)) continue;
      const k = posKey(nxt);
      if (!seen.has(k)) {
        seen.add(k);
        q.push(nxt);
      }
    }
    if (tile.stairTo) {
      const st = map.tiles[tile.stairTo.z]?.[tile.stairTo.y]?.[tile.stairTo.x];
      if (st && st.walkable && st.hasFloor) {
        const k = posKey(tile.stairTo);
        if (!seen.has(k)) {
          seen.add(k);
          q.push(tile.stairTo);
        }
      }
    }
  }
  return seen;
}

describe('chunk definitions', () => {
  it('defines 3 central 2-story landmarks and 8 rotatable perimeter POIs', () => {
    expect(CENTRAL_CHUNKS.length).toBe(3);
    expect(PERIMETER_CHUNKS.length).toBe(8);
    expect(CLINIC_CENTRAL_CHUNKS.length).toBe(2);
    expect(CLINIC_PERIMETER_CHUNKS.length).toBe(8);
    expect(BUNKER_CENTRAL_CHUNKS.length).toBe(2);
    expect(BUNKER_PERIMETER_CHUNKS.length).toBe(8);
    expect(ALL_CHUNKS.length).toBe(21);

    for (const chunk of BUNKER_CENTRAL_CHUNKS) {
      expect((chunk.lockedDoorAnchors ?? []).length).toBeGreaterThanOrEqual(1);
      const bosses = (chunk.patrolAnchors ?? []).filter((p) => p.isBoss || p.archetype === 'boss');
      const raiders = (chunk.patrolAnchors ?? []).filter((p) => p.archetype === 'raider');
      expect(bosses.length).toBe(1);
      expect(raiders.length).toBe(4);
    }

    for (const chunk of CENTRAL_CHUNKS) {
      expect(chunk.width).toBe(CHUNK_SIZE);
      expect(chunk.height).toBe(CHUNK_SIZE);
      expect(chunk.floors).toBe(MAP_FLOORS);
      expect(chunk.intelAnchor?.z).toBe(1);
      expect(chunk.bossAnchor?.z).toBe(1);
      const stairTiles = (chunk.tiles ?? []).filter((t) => t.stairToLocal !== undefined);
      expect(stairTiles.length).toBeGreaterThanOrEqual(4); // >=2 bidirectional pairs
      const voids = (chunk.tiles ?? []).filter(
        (t) => t.localPos.z === 1 && t.hasFloor === false
      );
      expect(voids.length).toBeGreaterThan(0);
      const bosses = (chunk.patrolAnchors ?? []).filter((p) => p.isBoss || p.archetype === 'boss');
      const raiders = (chunk.patrolAnchors ?? []).filter((p) => p.archetype === 'raider');
      expect(bosses.length).toBe(1);
      expect(raiders.length).toBe(2);
    }

    for (const chunk of ALL_CHUNKS) {
      const tileOverrides = new Map<string, Tile['walkable']>();
      for (const ov of chunk.tiles ?? []) {
        if (ov.walkable !== undefined) {
          tileOverrides.set(`${ov.localPos.x},${ov.localPos.y},${ov.localPos.z}`, ov.walkable);
        }
      }
      const sockets: Vec3[] = [
        { x: 3, y: 0, z: 0 },
        { x: 4, y: 0, z: 0 },
        { x: 3, y: 7, z: 0 },
        { x: 4, y: 7, z: 0 },
        { x: 0, y: 3, z: 0 },
        { x: 0, y: 4, z: 0 },
        { x: 7, y: 3, z: 0 },
        { x: 7, y: 4, z: 0 },
      ];
      for (const s of sockets) {
        expect(tileOverrides.get(`${s.x},${s.y},${s.z}`) ?? true).toBe(true);
      }
      // Verify outer seams remain completely open for clean stitching across all rotations.
      for (const edge of chunk.edges ?? []) {
        const isOuter =
          (edge.localY === 0 && edge.dir === 'N') ||
          (edge.localY === 7 && edge.dir === 'S') ||
          (edge.localX === 0 && edge.dir === 'W') ||
          (edge.localX === 7 && edge.dir === 'E');
        expect(isOuter).toBe(false);
      }
    }
  });
});

describe('edge mirroring and rotation helpers', () => {
  it('mirrors edges bidirectionally and validates symmetry', () => {
    const map = makeEmptyTestMap(4, 4, 1);
    setMirroredEdge(map, { x: 1, y: 1, z: 0 }, 'E', 'wall');
    expect(map.tiles[0]![1]![1]!.edges.E).toBe('wall');
    expect(map.tiles[0]![1]![2]!.edges.W).toBe('wall');

    setMirroredEdge(map, { x: 1, y: 1, z: 0 }, 'N', 'door_closed');
    expect(map.tiles[0]![1]![1]!.edges.N).toBe('door_closed');
    expect(map.tiles[0]![0]![1]!.edges.S).toBe('door_closed');

    // Outer edge updates target without throwing.
    setMirroredEdge(map, { x: 0, y: 0, z: 0 }, 'W', 'high_cover');
    expect(map.tiles[0]![0]![0]!.edges.W).toBe('high_cover');
    expect(validateEdgeSymmetry(map).ok).toBe(true);

    // Manually breaking one side must be caught.
    map.tiles[0]![1]![2]!.edges.W = 'open';
    const check = validateEdgeSymmetry(map);
    expect(check.ok).toBe(false);
    expect(check.errors.length).toBe(2);
  });

  it('rotates local positions and edge directions cleanly across 0/90/180/270', () => {
    expect(rotateEdgeDir('N', 1)).toBe('E');
    expect(rotateEdgeDir('E', 1)).toBe('S');
    expect(rotateEdgeDir('S', 1)).toBe('W');
    expect(rotateEdgeDir('W', 1)).toBe('N');
    expect(rotateEdgeDir('N', 2)).toBe('S');
    expect(rotateEdgeDir('N', 3)).toBe('W');

    const p0 = { x: 2, y: 1, z: 1 };
    const p1 = rotateChunkLocalPos(p0, 1);
    const p2 = rotateChunkLocalPos(p0, 2);
    const p3 = rotateChunkLocalPos(p0, 3);
    expect(p1).toEqual({ x: 6, y: 2, z: 1 });
    expect(p2).toEqual({ x: 5, y: 6, z: 1 });
    expect(p3).toEqual({ x: 1, y: 5, z: 1 });
    expect(rotateChunkLocalPos(p3, 1)).toEqual(p0);

    // Road socket indices {3, 4} remain invariant under rotation.
    expect(rotateChunkLocalPos({ x: 3, y: 0, z: 0 }, 1)).toEqual({ x: 7, y: 3, z: 0 });
    expect(rotateChunkLocalPos({ x: 4, y: 0, z: 0 }, 1)).toEqual({ x: 7, y: 4, z: 0 });
  });
});

describe('procedural map generation (1000 seeds)', () => {
  it('generates identical maps deterministically for identical seeds', () => {
    const a = generateRaidMap('FLATOV-1042');
    const b = generateRaidMap('FLATOV-1042');
    const c = generateRaidMap('FLATOV-1043');

    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(c));
  });

  it('passes symmetry, placement constraints, and 100% 3D BFS reachability across 1000 seeds', () => {
    for (let i = 0; i < 1000; i++) {
      const gen = generateRaidMap(`seed-${i}`);
      const { map, spawnTiles, extracts, powerSwitch, containerSpawns, enemySpawns } = gen;

      expect(map.width).toBe(MAP_WIDTH);
      expect(map.height).toBe(MAP_HEIGHT);
      expect(map.floors).toBe(MAP_FLOORS);

      const sym = validateEdgeSymmetry(map);
      if (!sym.ok) {
        throw new Error(`seed-${i} failed symmetry: ${sym.errors[0]}`);
      }

      expect(spawnTiles.length).toBeGreaterThanOrEqual(4);
      const alwaysExt = extracts.find((e) => e.kind === 'always');
      const condExt = extracts.find((e) => e.kind === 'conditional');
      expect(alwaysExt?.status).toBe('OPEN');
      expect(alwaysExt?.tiles.length).toBe(4);
      expect(condExt?.status).toBe('LOCKED');
      expect(condExt?.tiles.length).toBe(4);

      // Spawn and Always-Open Extract lie in diagonally opposite corner chunks.
      const spawnChunkX = Math.floor(spawnTiles[0]!.x / CHUNK_SIZE);
      const spawnChunkY = Math.floor(spawnTiles[0]!.y / CHUNK_SIZE);
      const alwaysChunkX = Math.floor(alwaysExt!.tiles[0]!.x / CHUNK_SIZE);
      const alwaysChunkY = Math.floor(alwaysExt!.tiles[0]!.y / CHUNK_SIZE);
      expect(alwaysChunkX).toBe(MACRO_GRID_SIZE - 1 - spawnChunkX);
      expect(alwaysChunkY).toBe(MACRO_GRID_SIZE - 1 - spawnChunkY);

      // Power switch must be >= 8 Euclidean (and therefore >= 8 Manhattan) tiles from Conditional Extract.
      let minEuclidSq = Number.MAX_SAFE_INTEGER;
      let minManhattan = Number.MAX_SAFE_INTEGER;
      for (const et of condExt!.tiles) {
        const dx = powerSwitch.pos.x - et.x;
        const dy = powerSwitch.pos.y - et.y;
        minEuclidSq = Math.min(minEuclidSq, dx * dx + dy * dy);
        minManhattan = Math.min(minManhattan, Math.abs(dx) + Math.abs(dy));
      }
      expect(minEuclidSq).toBeGreaterThanOrEqual(64);
      expect(minManhattan).toBeGreaterThanOrEqual(8);

      // Enemy counts: 1 Boss + 2 Raiders + 8..10 Scavs.
      const bosses = enemySpawns.filter((e) => e.archetype === 'boss');
      const raiders = enemySpawns.filter((e) => e.archetype === 'raider');
      const scavs = enemySpawns.filter((e) => e.archetype === 'scav');
      expect(bosses.length).toBe(1);
      expect(raiders.length).toBe(2);
      expect(scavs.length).toBeGreaterThanOrEqual(8);
      expect(scavs.length).toBeLessThanOrEqual(10);

      // Boss and Raiders sit on central 2F Landmark chunk (2, 2).
      const centerMacro = Math.floor(MACRO_GRID_SIZE / 2);
      for (const e of [...bosses, ...raiders]) {
        expect(Math.floor(e.pos.x / CHUNK_SIZE)).toBe(centerMacro);
        expect(Math.floor(e.pos.y / CHUNK_SIZE)).toBe(centerMacro);
      }

      // Intel desk exists on z=1 with guaranteed val_intel_folder.
      const intelDesk = containerSpawns.find((c) => c.isIntelDesk);
      expect(intelDesk).toBeDefined();
      expect(intelDesk!.pos.z).toBe(1);
      expect(intelDesk!.kind).toBe('intel_desk');
      expect(intelDesk!.guaranteedItemDefIds).toContain('val_intel_folder');

      // Dual independent 3D BFS reachability: non-key spawns without keys; vault containers only with keys.
      expect(gen.lockedDoors.length).toBeGreaterThanOrEqual(1);
      const reachableUnlocked = runIndependentBfs(map, spawnTiles[0]!, false);
      const reachableWithKeys = runIndependentBfs(map, spawnTiles[0]!, true);
      for (const sp of spawnTiles) {
        expect(reachableUnlocked.has(posKey(sp))).toBe(true);
      }
      expect(reachableUnlocked.has(posKey(intelDesk!.pos))).toBe(true);
      expect(reachableUnlocked.has(posKey(powerSwitch.pos))).toBe(true);
      for (const t of alwaysExt!.tiles) {
        expect(reachableUnlocked.has(posKey(t))).toBe(true);
      }
      for (const t of condExt!.tiles) {
        expect(reachableUnlocked.has(posKey(t))).toBe(true);
      }
      for (const c of containerSpawns) {
        if (c.requiresKey) {
          expect(reachableUnlocked.has(posKey(c.pos))).toBe(false);
          expect(reachableWithKeys.has(posKey(c.pos))).toBe(true);
        } else {
          expect(reachableUnlocked.has(posKey(c.pos))).toBe(true);
        }
      }
      for (const e of enemySpawns) {
        expect(reachableUnlocked.has(posKey(e.pos))).toBe(true);
      }
    }
  });
});

describe('3D supercover line of sight', () => {
  it('blocks walls and closed doors while allowing windows, cover, and open/breached doors', () => {
    expect(edgeBlocksLos('wall')).toBe(true);
    expect(edgeBlocksLos('door_closed')).toBe(true);
    expect(edgeBlocksLos('door_locked')).toBe(true);
    expect(edgeBlocksMovement('door_locked')).toBe(true);
    expect(edgeBlocksLos('window')).toBe(false);
    expect(edgeBlocksLos('low_cover')).toBe(false);
    expect(edgeBlocksLos('high_cover')).toBe(false);
    expect(edgeBlocksLos('door_open')).toBe(false);
    expect(edgeBlocksLos('door_breached')).toBe(false);
    expect(edgeBlocksLos('open')).toBe(false);

    const lockedMap = makeEmptyTestMap(4, 3, 2);
    // Seal off (2,1,0) on N/E/S and lock its W door so the only route is through door_locked.
    setMirroredEdge(lockedMap, { x: 2, y: 1, z: 0 }, 'N', 'wall');
    setMirroredEdge(lockedMap, { x: 2, y: 1, z: 0 }, 'E', 'wall');
    setMirroredEdge(lockedMap, { x: 2, y: 1, z: 0 }, 'S', 'wall');
    setMirroredEdge(lockedMap, { x: 1, y: 1, z: 0 }, 'E', 'door_locked');
    expect(
      findPath(lockedMap, { x: 0, y: 1, z: 0 }, { x: 2, y: 1, z: 0 }, { allowClosedDoors: true })
    ).toBeNull();

    const features: Array<{ feature: EdgeFeature; expected: boolean }> = [
      { feature: 'wall', expected: false },
      { feature: 'door_closed', expected: false },
      { feature: 'window', expected: true },
      { feature: 'low_cover', expected: true },
      { feature: 'high_cover', expected: true },
      { feature: 'door_open', expected: true },
      { feature: 'door_breached', expected: true },
      { feature: 'open', expected: true },
    ];

    for (const tc of features) {
      const map = makeEmptyTestMap(6, 6, 2);
      setMirroredEdge(map, { x: 2, y: 2, z: 0 }, 'E', tc.feature);
      expect(hasLineOfSight(map, { x: 1, y: 2, z: 0 }, { x: 4, y: 2, z: 0 })).toBe(tc.expected);
      expect(hasLineOfSight(map, { x: 4, y: 2, z: 0 }, { x: 1, y: 2, z: 0 })).toBe(tc.expected);
    }
  });

  it('blocks vertical LoS through solid z=1 floors and allows LoS across open courtyard voids', () => {
    const map = makeEmptyTestMap(6, 6, 2);
    // Balcony at (1, 1, 1) with solid floor; courtyard at (2..4, 1, 1) is open void.
    map.tiles[1]![1]![1]!.hasFloor = true;
    map.tiles[1]![1]![1]!.walkable = true;
    map.tiles[1]![1]![1]!.surface = 'metal';
    setMirroredEdge(map, { x: 1, y: 1, z: 1 }, 'E', 'low_cover');

    // Exact 2-axis tie over balcony railing (1,1,1) <-> (2,1,0) over open void.
    expect(hasLineOfSight(map, { x: 1, y: 1, z: 1 }, { x: 2, y: 1, z: 0 })).toBe(true);
    expect(hasLineOfSight(map, { x: 2, y: 1, z: 0 }, { x: 1, y: 1, z: 1 })).toBe(true);

    // Deeper courtyard shot (1,1,1) <-> (4,1,0).
    expect(hasLineOfSight(map, { x: 1, y: 1, z: 1 }, { x: 4, y: 1, z: 0 })).toBe(true);
    expect(hasLineOfSight(map, { x: 4, y: 1, z: 0 }, { x: 1, y: 1, z: 1 })).toBe(true);

    // Directly underneath solid floor slab (1,1,1) <-> (1,1,0) MUST be blocked.
    expect(hasLineOfSight(map, { x: 1, y: 1, z: 1 }, { x: 1, y: 1, z: 0 })).toBe(false);
    expect(hasLineOfSight(map, { x: 1, y: 1, z: 0 }, { x: 1, y: 1, z: 1 })).toBe(false);

    // Solid ceiling over (2,1,1) blocks (1,1,1) <-> (2,1,0).
    map.tiles[1]![1]![2]!.hasFloor = true;
    expect(hasLineOfSight(map, { x: 1, y: 1, z: 1 }, { x: 2, y: 1, z: 0 })).toBe(false);
    expect(hasLineOfSight(map, { x: 2, y: 1, z: 0 }, { x: 1, y: 1, z: 1 })).toBe(false);
  });

  it('blocks unbroken wall corners while preserving symmetric diagonal LoS', () => {
    const map = makeEmptyTestMap(8, 8, 2);
    // Solid continuous wall along x = 3.5.
    for (let y = 0; y < 8; y++) {
      setMirroredEdge(map, { x: 3, y, z: 0 }, 'E', 'wall');
    }
    // Exact diagonal crossing the unbroken wall vertex.
    expect(hasLineOfSight(map, { x: 2, y: 2, z: 0 }, { x: 5, y: 5, z: 0 })).toBe(false);
    expect(hasLineOfSight(map, { x: 5, y: 5, z: 0 }, { x: 2, y: 2, z: 0 })).toBe(false);

    // Break open doorway at y=3 allows corner lean peeking diagonally.
    setMirroredEdge(map, { x: 3, y: 3, z: 0 }, 'E', 'open');
    expect(hasLineOfSight(map, { x: 3, y: 2, z: 0 }, { x: 4, y: 3, z: 0 })).toBe(true);
    expect(hasLineOfSight(map, { x: 4, y: 3, z: 0 }, { x: 3, y: 2, z: 0 })).toBe(true);
  });
});

describe('directional cover, high ground, and fog of war', () => {
  it('evaluates directional cover and flanking accurately', () => {
    const map = makeEmptyTestMap(8, 8, 2);
    setMirroredEdge(map, { x: 3, y: 3, z: 0 }, 'E', 'low_cover');
    expect(getDirectionalCover(map, { x: 3, y: 3, z: 0 }, { x: 6, y: 3, z: 0 })).toBe('HALF');
    // Flanking from West gives NONE.
    expect(getDirectionalCover(map, { x: 3, y: 3, z: 0 }, { x: 0, y: 3, z: 0 })).toBe('NONE');
    // Flanking from North gives NONE.
    expect(getDirectionalCover(map, { x: 3, y: 3, z: 0 }, { x: 3, y: 0, z: 0 })).toBe('NONE');

    setMirroredEdge(map, { x: 3, y: 3, z: 0 }, 'E', 'window');
    expect(getDirectionalCover(map, { x: 3, y: 3, z: 0 }, { x: 6, y: 3, z: 0 })).toBe('HALF');

    setMirroredEdge(map, { x: 3, y: 3, z: 0 }, 'E', 'high_cover');
    expect(getDirectionalCover(map, { x: 3, y: 3, z: 0 }, { x: 6, y: 3, z: 0 })).toBe('FULL');

    setMirroredEdge(map, { x: 3, y: 3, z: 0 }, 'E', 'wall');
    expect(getDirectionalCover(map, { x: 3, y: 3, z: 0 }, { x: 6, y: 3, z: 0 })).toBe('FULL');

    setMirroredEdge(map, { x: 3, y: 3, z: 0 }, 'E', 'door_open');
    expect(getDirectionalCover(map, { x: 3, y: 3, z: 0 }, { x: 6, y: 3, z: 0 })).toBe('NONE');
  });

  it('applies high-ground FULL -> HALF downgrade except uphill solid wall ledges', () => {
    const map = makeEmptyTestMap(8, 8, 2);
    expect(hasHighGround({ x: 0, y: 0, z: 1 }, { x: 3, y: 0, z: 0 })).toBe(true);
    expect(hasHighGround({ x: 0, y: 0, z: 0 }, { x: 3, y: 0, z: 0 })).toBe(false);
    expect(hasHighGround({ x: 0, y: 0, z: 0 }, { x: 3, y: 0, z: 1 })).toBe(false);

    // Defender behind high_cover facing elevated attacker across courtyard -> FULL downgrades to HALF.
    setMirroredEdge(map, { x: 4, y: 3, z: 0 }, 'W', 'high_cover');
    expect(resolveEffectiveCover(map, { x: 1, y: 3, z: 1 }, { x: 4, y: 3, z: 0 })).toBe('HALF');
    // Same-floor attacker still sees FULL cover.
    expect(resolveEffectiveCover(map, { x: 1, y: 3, z: 0 }, { x: 4, y: 3, z: 0 })).toBe('FULL');

    // Solid wall directly beneath an uphill solid floor slab retains FULL cover.
    setMirroredEdge(map, { x: 4, y: 3, z: 0 }, 'W', 'wall');
    map.tiles[1]![3]![3]!.hasFloor = true;
    expect(resolveEffectiveCover(map, { x: 1, y: 3, z: 1 }, { x: 4, y: 3, z: 0 })).toBe('FULL');

    // Removing the uphill solid floor slab downgrades it to HALF.
    map.tiles[1]![3]![3]!.hasFloor = false;
    expect(resolveEffectiveCover(map, { x: 1, y: 3, z: 1 }, { x: 4, y: 3, z: 0 })).toBe('HALF');
  });

  it('transitions 3-state fog of war without mutating previous state', () => {
    const map = makeEmptyTestMap(10, 10, 2);
    setMirroredEdge(map, { x: 3, y: 2, z: 0 }, 'E', 'wall');

    const fog0 = createEmptyFog(map.width, map.height, map.floors);
    expect(fog0[0]![0]![0]).toBe('UNEXPLORED');

    const fog1 = computeFogOfWar(map, fog0, [{ pos: { x: 2, y: 2, z: 0 }, visionRange: 4 }]);
    expect(fog0[0]![2]![2]).toBe('UNEXPLORED'); // Immutable
    expect(fog1[0]![2]![2]).toBe('VISIBLE');
    expect(fog1[0]![2]![3]).toBe('VISIBLE');
    expect(fog1[0]![2]![4]).toBe('UNEXPLORED'); // Blocked by wall at (3,2).E
    expect(fog1[0]![9]![9]).toBe('UNEXPLORED'); // Out of vision range

    // Move observer far away; previously visible tiles become SHROUDED.
    const fog2 = computeFogOfWar(map, fog1, [{ pos: { x: 8, y: 8, z: 0 }, visionRange: 3 }]);
    expect(fog2[0]![2]![2]).toBe('SHROUDED');
    expect(fog2[0]![2]![3]).toBe('SHROUDED');
    expect(fog2[0]![8]![8]).toBe('VISIBLE');
    expect(fog2[0]![2]![4]).toBe('UNEXPLORED');
  });
});

describe('pathfinding and locked AP costs', () => {
  it('enforces exact movement edge blocking and AP cost rules', () => {
    expect(edgeBlocksMovement('wall')).toBe(true);
    expect(edgeBlocksMovement('high_cover')).toBe(true);
    expect(edgeBlocksMovement('low_cover')).toBe(true);
    expect(edgeBlocksMovement('window')).toBe(true);
    expect(edgeBlocksMovement('door_closed')).toBe(true);
    expect(edgeBlocksMovement('open')).toBe(false);
    expect(edgeBlocksMovement('door_open')).toBe(false);
    expect(edgeBlocksMovement('door_breached')).toBe(false);

    const a: Tile = {
      pos: { x: 1, y: 1, z: 0 },
      walkable: true,
      hasFloor: true,
      surface: 'concrete',
      edges: { N: 'open', E: 'open', S: 'open', W: 'open' },
      stairTo: { x: 1, y: 0, z: 1 },
    };
    const ortho: Tile = { ...a, pos: { x: 2, y: 1, z: 0 }, stairTo: undefined };
    const diag: Tile = { ...a, pos: { x: 2, y: 2, z: 0 }, stairTo: undefined };
    const stair: Tile = { ...a, pos: { x: 1, y: 0, z: 1 }, stairTo: { x: 1, y: 1, z: 0 } };

    expect(getMoveStepApCost(a, ortho)).toBe(2);
    expect(getMoveStepApCost(a, diag)).toBe(3);
    expect(getMoveStepApCost(a, stair)).toBe(3);

    // Blacked legs penalty suppressed by analgesia.
    expect(getMoveStepApCost(a, ortho, { blackedLegs: true })).toBe(3);
    expect(getMoveStepApCost(a, diag, { blackedLegs: true })).toBe(4);
    expect(getMoveStepApCost(a, ortho, { blackedLegs: true, analgesiaActive: true })).toBe(2);

    // Sprint costs and blocking rules.
    expect(getMoveStepApCost(a, ortho, { sprint: true })).toBe(1);
    expect(getMoveStepApCost(a, diag, { sprint: true })).toBe(2);
    expect(getMoveStepApCost(a, ortho, { sprint: true, overweight: true })).toBeNull();
    expect(getMoveStepApCost(a, ortho, { sprint: true, fracturedLegs: true })).toBeNull();
    expect(getMoveStepApCost(a, ortho, { sprint: true, blackedLegs: true })).toBeNull();
    expect(
      getMoveStepApCost(a, ortho, { sprint: true, fracturedLegs: true, analgesiaActive: true })
    ).toBe(1);
    expect(
      getMoveStepApCost(a, ortho, { sprint: true, blackedLegs: true, analgesiaActive: true })
    ).toBe(1);
    // Overweight blocks sprint even under analgesia.
    expect(
      getMoveStepApCost(a, ortho, { sprint: true, overweight: true, analgesiaActive: true })
    ).toBeNull();
  });

  it('prevents diagonal corner cutting when either shared corner edge is blocked', () => {
    const map = makeEmptyTestMap(4, 4, 1);
    // Block E edge of (1,1) only: diagonal (1,1) -> (2,2) must be forced orthogonally through (1,2) -> (2,2) costing 4 AP.
    setMirroredEdge(map, { x: 1, y: 1, z: 0 }, 'E', 'low_cover');
    const res = findPath(map, { x: 1, y: 1, z: 0 }, { x: 2, y: 2, z: 0 });
    expect(res).not.toBeNull();
    expect(res!.totalAp).toBe(4);
    expect(res!.path).toEqual([
      { x: 1, y: 1, z: 0 },
      { x: 1, y: 2, z: 0 },
      { x: 2, y: 2, z: 0 },
    ]);
  });

  it('finds deterministic 3D stair paths, respects occupied tiles and closed doors, and matches reachability', () => {
    const map = makeEmptyTestMap(6, 6, 2);
    map.tiles[1]![2]![2]!.walkable = true;
    map.tiles[1]![2]![2]!.hasFloor = true;
    map.tiles[1]![2]![3]!.walkable = true;
    map.tiles[1]![2]![3]!.hasFloor = true;
    map.tiles[0]![2]![1]!.stairTo = { x: 2, y: 2, z: 1 };
    map.tiles[1]![2]![2]!.stairTo = { x: 1, y: 2, z: 0 };

    setMirroredEdge(map, { x: 0, y: 2, z: 0 }, 'E', 'door_closed');

    // Closed door blocks by default; allowClosedDoors lets A* path through.
    expect(findPath(map, { x: 0, y: 2, z: 0 }, { x: 3, y: 2, z: 1 }, { occupiedKeys: new Set([posKey({ x: 0, y: 1, z: 0 }), posKey({ x: 0, y: 3, z: 0 })]) })).toBeNull();

    const throughDoor = findPath(
      map,
      { x: 0, y: 2, z: 0 },
      { x: 3, y: 2, z: 1 },
      { allowClosedDoors: true }
    );
    expect(throughDoor).not.toBeNull();
    // (0,2,0) -> (1,2,0) [2] -> stair (2,2,1) [3] -> (3,2,1) [2] = 7 AP
    expect(throughDoor!.totalAp).toBe(7);
    expect(throughDoor!.path).toEqual([
      { x: 0, y: 2, z: 0 },
      { x: 1, y: 2, z: 0 },
      { x: 2, y: 2, z: 1 },
      { x: 3, y: 2, z: 1 },
    ]);

    const reachable = getReachableTiles(map, { x: 0, y: 2, z: 0 }, 7, { allowClosedDoors: true });
    const goalReach = reachable.find((r) => posKey(r.pos) === posKey({ x: 3, y: 2, z: 1 }));
    expect(goalReach).toBeDefined();
    expect(goalReach!.apCost).toBe(7);
    expect(goalReach!.path).toEqual(throughDoor!.path);

    // Occupied stair top blocks reaching z=1.
    const blocked = findPath(
      map,
      { x: 0, y: 2, z: 0 },
      { x: 3, y: 2, z: 1 },
      { allowClosedDoors: true, occupiedKeys: new Set([posKey({ x: 2, y: 2, z: 1 })]) }
    );
    expect(blocked).toBeNull();
  });

  it('applies walkApDiscount to walking and stairs when not overweight and keeps A* exact', () => {
    const a: Tile = {
      pos: { x: 1, y: 1, z: 0 },
      walkable: true,
      hasFloor: true,
      surface: 'concrete',
      edges: { N: 'open', E: 'open', S: 'open', W: 'open' },
      stairTo: { x: 1, y: 1, z: 1 },
    };
    const ortho: Tile = { ...a, pos: { x: 2, y: 1, z: 0 }, stairTo: undefined };
    const diag: Tile = { ...a, pos: { x: 2, y: 2, z: 0 }, stairTo: undefined };
    const stair: Tile = { ...a, pos: { x: 1, y: 1, z: 1 }, stairTo: { x: 1, y: 1, z: 0 } };

    expect(getMoveStepApCost(a, ortho, { walkApDiscount: 1 })).toBe(1);
    expect(getMoveStepApCost(a, diag, { walkApDiscount: 1 })).toBe(2);
    expect(getMoveStepApCost(a, stair, { walkApDiscount: 1 })).toBe(2);

    // Overweight disables walkApDiscount.
    expect(getMoveStepApCost(a, ortho, { walkApDiscount: 1, overweight: true })).toBe(2);
    expect(getMoveStepApCost(a, diag, { walkApDiscount: 1, overweight: true })).toBe(3);

    // Blacked legs penalty still stacks, and analgesia suppresses it.
    expect(getMoveStepApCost(a, ortho, { walkApDiscount: 1, blackedLegs: true })).toBe(2);
    expect(
      getMoveStepApCost(a, ortho, {
        walkApDiscount: 1,
        blackedLegs: true,
        analgesiaActive: true,
      })
    ).toBe(1);

    const map = makeEmptyTestMap(6, 6, 2);
    map.tiles[1]![2]![2]!.walkable = true;
    map.tiles[1]![2]![2]!.hasFloor = true;
    map.tiles[1]![2]![3]!.walkable = true;
    map.tiles[1]![2]![3]!.hasFloor = true;
    map.tiles[0]![2]![1]!.stairTo = { x: 2, y: 2, z: 1 };
    map.tiles[1]![2]![2]!.stairTo = { x: 1, y: 2, z: 0 };
    setMirroredEdge(map, { x: 0, y: 2, z: 0 }, 'E', 'door_closed');

    // (0,2,0) -> (1,2,0) [1] -> stair (2,2,1) [2] -> (3,2,1) [1] = 4 AP
    const discounted = findPath(
      map,
      { x: 0, y: 2, z: 0 },
      { x: 3, y: 2, z: 1 },
      { allowClosedDoors: true, walkApDiscount: 1 }
    );
    expect(discounted).not.toBeNull();
    expect(discounted!.totalAp).toBe(4);
    expect(discounted!.path).toEqual([
      { x: 0, y: 2, z: 0 },
      { x: 1, y: 2, z: 0 },
      { x: 2, y: 2, z: 1 },
      { x: 3, y: 2, z: 1 },
    ]);

    const reachable = getReachableTiles(map, { x: 0, y: 2, z: 0 }, 4, {
      allowClosedDoors: true,
      walkApDiscount: 1,
    });
    const goalReach = reachable.find((r) => posKey(r.pos) === posKey({ x: 3, y: 2, z: 1 }));
    expect(goalReach).toBeDefined();
    expect(goalReach!.apCost).toBe(4);
    expect(goalReach!.path).toEqual(discounted!.path);
  });
});

describe('smoke LoS blocking', () => {
  it('blocks LoS through smoke beyond 1 tile while permitting adjacent point-blank sight', () => {
    const map = makeEmptyTestMap(8, 8, 1);
    const smokeKeys = buildSmokeTileKeySet([
      {
        id: 'smoke_1',
        center: { x: 3, y: 2, z: 0 },
        tiles: [
          { x: 3, y: 2, z: 0 },
          { x: 2, y: 2, z: 0 },
          { x: 4, y: 2, z: 0 },
          { x: 3, y: 1, z: 0 },
          { x: 3, y: 3, z: 0 },
        ],
        turnsRemaining: 3,
      },
    ]);

    // Far sight line through smoke is blocked
    expect(
      hasLineOfSight(map, { x: 0, y: 2, z: 0 }, { x: 6, y: 2, z: 0 }, smokeKeys)
    ).toBe(false);
    // Clear bypass line outside smoke stays visible
    expect(
      hasLineOfSight(map, { x: 0, y: 6, z: 0 }, { x: 6, y: 6, z: 0 }, smokeKeys)
    ).toBe(true);
    // Adjacent same-floor sight (Chebyshev <= 1) bypasses smoke
    expect(
      hasLineOfSight(map, { x: 2, y: 2, z: 0 }, { x: 3, y: 2, z: 0 }, smokeKeys)
    ).toBe(true);

    // Fog of war hides tiles behind smoke
    const fog = computeFogOfWar(
      map,
      createEmptyFog(map),
      [{ pos: { x: 0, y: 2, z: 0 }, visionRange: 10 }],
      smokeKeys
    );
    expect(fog[0]![2]![6]).toBe('UNEXPLORED');
    expect(fog[0]![2]![1]).toBe('VISIBLE');
  });
});

describe('clinic and bunker zone map generation', () => {
  it('deterministically generates playable Clinic maps with valid symmetry, dual-BFS reachability, and elevated bio-sample across 100 seeds', () => {
    for (let i = 0; i < 100; i++) {
      const seed = `CLINIC-${String(i).padStart(3, '0')}`;
      const a = generateRaidMap(seed, 'clinic');
      if (i < 3) {
        const b = generateRaidMap(seed, 'clinic');
        expect(a).toEqual(b);
      }
      expect(a.map.width).toBe(MAP_WIDTH);
      expect(a.map.height).toBe(MAP_HEIGHT);
      expect(a.map.floors).toBe(MAP_FLOORS);
      expect(validateEdgeSymmetry(a.map).ok).toBe(true);
      expect(a.lockedDoors.length).toBeGreaterThanOrEqual(1);

      const reachUnlocked = runIndependentBfs(a.map, a.spawnTiles[0]!, false);
      const reachWithKeys = runIndependentBfs(a.map, a.spawnTiles[0]!, true);
      const intelSpawn = a.containerSpawns.find((c) => c.kind === 'intel_desk');
      expect(intelSpawn).toBeDefined();
      expect(intelSpawn!.pos.z).toBe(1);
      expect(reachUnlocked.has(posKey(intelSpawn!.pos))).toBe(true);
      expect(reachUnlocked.has(posKey(a.powerSwitch.pos))).toBe(true);
      for (const ext of a.extracts) {
        expect(ext.tiles.length).toBeGreaterThan(0);
        for (const tile of ext.tiles) {
          expect(reachUnlocked.has(posKey(tile))).toBe(true);
        }
      }
      for (const c of a.containerSpawns) {
        if (c.requiresKey) {
          expect(reachUnlocked.has(posKey(c.pos))).toBe(false);
          expect(reachWithKeys.has(posKey(c.pos))).toBe(true);
        } else {
          expect(reachUnlocked.has(posKey(c.pos))).toBe(true);
        }
      }

      // Enemy composition: 1 boss, 3 raiders, 7-9 scavs
      const bosses = a.enemySpawns.filter((e) => e.archetype === 'boss');
      const raiders = a.enemySpawns.filter((e) => e.archetype === 'raider');
      const scavs = a.enemySpawns.filter((e) => e.archetype === 'scav');
      expect(bosses.length).toBe(1);
      expect(raiders.length).toBe(3);
      expect(scavs.length).toBeGreaterThanOrEqual(7);
      expect(scavs.length).toBeLessThanOrEqual(9);
    }
  });

  it('deterministically generates playable Bunker Tier 3 maps with dual-BFS vault rooms, encrypted drive, and Commandant Gromov across 100 seeds', () => {
    for (let i = 0; i < 100; i++) {
      const seed = `BUNKER-${String(i).padStart(3, '0')}`;
      const a = generateRaidMap(seed, 'bunker');
      if (i < 3) {
        const b = generateRaidMap(seed, 'bunker');
        expect(a).toEqual(b);
      }
      expect(a.map.width).toBe(MAP_WIDTH);
      expect(a.map.height).toBe(MAP_HEIGHT);
      expect(a.map.floors).toBe(MAP_FLOORS);
      expect(validateEdgeSymmetry(a.map).ok).toBe(true);
      expect(a.lockedDoors.length).toBeGreaterThanOrEqual(1);
      expect(a.lockedDoors[0]!.keyDefId).toBe('key_bunker_armory');

      const reachUnlocked = runIndependentBfs(a.map, a.spawnTiles[0]!, false);
      const reachWithKeys = runIndependentBfs(a.map, a.spawnTiles[0]!, true);
      const intelSpawn = a.containerSpawns.find((c) => c.isIntelDesk);
      expect(intelSpawn).toBeDefined();
      expect(intelSpawn!.pos.z).toBe(1);
      expect(intelSpawn!.guaranteedItemDefIds).toContain('val_encrypted_drive');
      expect(reachUnlocked.has(posKey(intelSpawn!.pos))).toBe(true);
      expect(reachUnlocked.has(posKey(a.powerSwitch.pos))).toBe(true);
      for (const ext of a.extracts) {
        expect(ext.tiles.length).toBeGreaterThan(0);
        for (const tile of ext.tiles) {
          expect(reachUnlocked.has(posKey(tile))).toBe(true);
        }
      }
      for (const c of a.containerSpawns) {
        if (c.requiresKey) {
          expect(reachUnlocked.has(posKey(c.pos))).toBe(false);
          expect(reachWithKeys.has(posKey(c.pos))).toBe(true);
        } else {
          expect(reachUnlocked.has(posKey(c.pos))).toBe(true);
        }
      }
      for (const e of a.enemySpawns) {
        expect(reachUnlocked.has(posKey(e.pos))).toBe(true);
      }

      // Enemy composition: 1 boss (boss_bunker_juggernaut), 4 raiders, 7-9 scavs
      const bosses = a.enemySpawns.filter((e) => e.archetype === 'boss');
      const raiders = a.enemySpawns.filter((e) => e.archetype === 'raider');
      const scavs = a.enemySpawns.filter((e) => e.archetype === 'scav');
      expect(bosses.length).toBe(1);
      expect(bosses[0]!.templateId).toBe('boss_bunker_juggernaut');
      expect(raiders.length).toBe(4);
      expect(scavs.length).toBeGreaterThanOrEqual(7);
      expect(scavs.length).toBeLessThanOrEqual(9);
    }
  });

  it('localizes unsuppressed rifle noise on 40x40 maps so spawn fights do not alert the central (2,2) boss', () => {
    const gen = generateRaidMap('NOISE-LOC-40', 'depot');
    const boss = gen.enemySpawns.find((e) => e.archetype === 'boss');
    expect(boss).toBeDefined();
    expect(isWithinNoiseRadius(gen.spawnTiles[0]!, boss!.pos, 14)).toBe(false);
  });

  it('validateChunkDef rejects non-open outer seam edges, asymmetric interior edges, and broken stairs', () => {
    const base: ChunkDef = {
      id: 'test_val',
      name: 'Test Val',
      kind: 'yard',
      width: CHUNK_SIZE,
      height: CHUNK_SIZE,
      floors: MAP_FLOORS,
      tiles: [],
      edges: [],
    };
    expect(validateChunkDef(base, 'perimeter').ok).toBe(true);

    const badSeam: ChunkDef = {
      ...base,
      edges: [{ localX: 0, localY: 2, z: 0, dir: 'W', feature: 'wall' }],
    };
    const seamRes = validateChunkDef(badSeam, 'perimeter');
    expect(seamRes.ok).toBe(false);
    expect(seamRes.errors.some((e) => e.toLowerCase().includes('outer seam'))).toBe(true);

    const badAsym: ChunkDef = {
      ...base,
      edges: [{ localX: 3, localY: 3, z: 0, dir: 'E', feature: 'wall' }],
    };
    const asymRes = validateChunkDef(badAsym, 'perimeter');
    expect(asymRes.ok).toBe(false);
    expect(asymRes.errors.some((e) => e.toLowerCase().includes('asymmetric'))).toBe(true);

    const badStair: ChunkDef = {
      ...base,
      tiles: [
        {
          localPos: { x: 2, y: 2, z: 0 },
          walkable: true,
          hasFloor: true,
          surface: 'metal',
          stairToLocal: { x: 2, y: 2, z: 1 },
        },
        {
          localPos: { x: 2, y: 2, z: 1 },
          walkable: true,
          hasFloor: true,
          surface: 'metal',
        },
      ],
    };
    const stairRes = validateChunkDef(badStair, 'perimeter');
    expect(stairRes.ok).toBe(false);
    expect(stairRes.errors.some((e) => e.toLowerCase().includes('reciprocal'))).toBe(true);
  });

  it('generateRaidMap honors custom chunk override, addition, and forceIncludeChunkId', () => {
    const markerRoom = 'CUSTOM_TEST_MARKER_ROOM';
    const overrideBase = JSON.parse(JSON.stringify(CENTRAL_CHUNKS[0]!)) as ChunkDef;
    overrideBase.tiles = [
      ...(overrideBase.tiles ?? []),
      {
        localPos: { x: 3, y: 3, z: 0 },
        walkable: true,
        hasFloor: true,
        surface: 'concrete',
        roomLabel: markerRoom,
      },
    ];
    const overrideEntry: CustomChunkEntry = {
      chunk: overrideBase,
      zones: ['depot'],
      role: 'central',
      enabled: true,
    };
    const genOverride = generateRaidMap('CUSTOM-OV-1', 'depot', {
      customChunks: [overrideEntry],
      forceIncludeChunkId: overrideBase.id,
    });
    let foundOverrideRoom = false;
    for (let y = 0; y < genOverride.map.height; y++) {
      for (let x = 0; x < genOverride.map.width; x++) {
        if (genOverride.map.tiles[0]![y]![x]!.roomLabel === markerRoom) {
          foundOverrideRoom = true;
        }
      }
    }
    expect(foundOverrideRoom).toBe(true);

    const addedRoom = 'CUSTOM_PERIMETER_POI_ROOM';
    const addedChunk: ChunkDef = {
      id: 'custom_test_poi',
      name: 'Custom Test POI',
      kind: 'yard',
      width: CHUNK_SIZE,
      height: CHUNK_SIZE,
      floors: MAP_FLOORS,
      tiles: [
        {
          localPos: { x: 4, y: 4, z: 0 },
          walkable: true,
          hasFloor: true,
          surface: 'concrete',
          roomLabel: addedRoom,
        },
      ],
      edges: [],
      containerAnchors: [
        { localPos: { x: 3, y: 3, z: 0 }, kind: 'crate', label: 'Custom Studio Crate', lootTier: 2 },
      ],
    };
    const addedEntry: CustomChunkEntry = {
      chunk: addedChunk,
      zones: ['depot'],
      role: 'perimeter',
      enabled: true,
    };
    const genAdded = generateRaidMap('CUSTOM-ADD-1', 'depot', {
      customChunks: [addedEntry],
      forceIncludeChunkId: addedChunk.id,
    });
    let foundAddedRoom = false;
    for (let y = 0; y < genAdded.map.height; y++) {
      for (let x = 0; x < genAdded.map.width; x++) {
        if (genAdded.map.tiles[0]![y]![x]!.roomLabel === addedRoom) {
          foundAddedRoom = true;
        }
      }
    }
    expect(foundAddedRoom).toBe(true);
    expect(validateEdgeSymmetry(genAdded.map).ok).toBe(true);
  });
});
