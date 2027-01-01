import { OPPOSITE_EDGE } from '../types/common';
import type { EdgeDir, FloorIndex, Vec3 } from '../types/common';
import { CHUNK_SIZE, MAP_FLOORS } from '../types/map';
import type {
  ChunkContainerAnchor,
  ChunkDef,
  ChunkEdgeOverride,
  ChunkKind,
  ChunkLockedDoorAnchor,
  ChunkPatrolAnchor,
  ChunkTileOverride,
  EdgeFeature,
  TileSurface,
} from '../types/map';

interface ChunkBuilder {
  setTile(
    x: number,
    y: number,
    z: FloorIndex,
    opts: {
      walkable?: boolean;
      hasFloor?: boolean;
      surface?: TileSurface;
      stairToLocal?: Vec3;
      roomLabel?: string;
    }
  ): void;
  setVoid(x: number, y: number, z?: FloorIndex): void;
  fillFloor(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    z: FloorIndex,
    surface: TileSurface,
    roomLabel?: string
  ): void;
  setEdge(x: number, y: number, z: FloorIndex, dir: EdgeDir, feature: EdgeFeature): void;
  addStairs(a: Vec3, b: Vec3): void;
  encloseRect(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    z: FloorIndex,
    wallFeature?: EdgeFeature
  ): void;
  build(meta: {
    id: string;
    name: string;
    kind: ChunkKind;
    spawnAnchors?: Vec3[];
    switchAnchor?: Vec3;
    intelAnchor?: Vec3;
    containerAnchors?: ChunkContainerAnchor[];
    lockedDoorAnchors?: ChunkLockedDoorAnchor[];
    patrolAnchors?: ChunkPatrolAnchor[];
    bossAnchor?: Vec3;
    tags?: string[];
  }): ChunkDef;
}

const DIR_DELTAS: Record<EdgeDir, { dx: number; dy: number }> = {
  N: { dx: 0, dy: -1 },
  E: { dx: 1, dy: 0 },
  S: { dx: 0, dy: 1 },
  W: { dx: -1, dy: 0 },
};

function tileMapKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

function edgeMapKey(x: number, y: number, z: number, dir: EdgeDir): string {
  return `${x},${y},${z}:${dir}`;
}

function inChunkBounds(x: number, y: number): boolean {
  return x >= 0 && x < CHUNK_SIZE && y >= 0 && y < CHUNK_SIZE;
}

function createChunkBuilder(): ChunkBuilder {
  const tileMap = new Map<string, ChunkTileOverride>();
  const edgeMap = new Map<string, ChunkEdgeOverride>();

  const setTile: ChunkBuilder['setTile'] = (x, y, z, opts) => {
    if (!inChunkBounds(x, y)) {
      throw new RangeError(`Chunk tile out of bounds: (${x},${y},${z})`);
    }
    const key = tileMapKey(x, y, z);
    const prev = tileMap.get(key);
    tileMap.set(key, {
      ...prev,
      ...opts,
      localPos: { x, y, z },
    });
  };

  const setVoid: ChunkBuilder['setVoid'] = (x, y, z = 1) => {
    setTile(x, y, z, { walkable: false, hasFloor: false, surface: 'void' });
  };

  const fillFloor: ChunkBuilder['fillFloor'] = (x0, y0, x1, y1, z, surface, roomLabel) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const opts: {
          walkable: boolean;
          hasFloor: boolean;
          surface: TileSurface;
          roomLabel?: string;
        } = { walkable: true, hasFloor: true, surface };
        if (roomLabel !== undefined) {
          opts.roomLabel = roomLabel;
        }
        setTile(x, y, z, opts);
      }
    }
  };

  const setEdge: ChunkBuilder['setEdge'] = (x, y, z, dir, feature) => {
    if (!inChunkBounds(x, y)) {
      throw new RangeError(`Chunk edge out of bounds: (${x},${y},${z},${dir})`);
    }
    const delta = DIR_DELTAS[dir];
    const nx = x + delta.dx;
    const ny = y + delta.dy;
    // Outer chunk boundary seams must stay open so rotated chunks always stitch cleanly.
    if (!inChunkBounds(nx, ny)) {
      throw new RangeError(
        `Chunk edge (${x},${y},${z},${dir}) crosses outer seam; keep chunk borders open`
      );
    }
    edgeMap.set(edgeMapKey(x, y, z, dir), { localX: x, localY: y, z, dir, feature });
    edgeMap.set(edgeMapKey(nx, ny, z, OPPOSITE_EDGE[dir]), {
      localX: nx,
      localY: ny,
      z,
      dir: OPPOSITE_EDGE[dir],
      feature,
    });
  };

  const addStairs: ChunkBuilder['addStairs'] = (a, b) => {
    setTile(a.x, a.y, a.z as FloorIndex, {
      walkable: true,
      hasFloor: true,
      surface: 'metal',
      stairToLocal: { x: b.x, y: b.y, z: b.z },
    });
    setTile(b.x, b.y, b.z as FloorIndex, {
      walkable: true,
      hasFloor: true,
      surface: 'metal',
      stairToLocal: { x: a.x, y: a.y, z: a.z },
    });
  };

  const encloseRect: ChunkBuilder['encloseRect'] = (x0, y0, x1, y1, z, wallFeature = 'wall') => {
    for (let x = x0; x <= x1; x++) {
      if (y0 > 0) setEdge(x, y0, z, 'N', wallFeature);
      if (y1 < CHUNK_SIZE - 1) setEdge(x, y1, z, 'S', wallFeature);
    }
    for (let y = y0; y <= y1; y++) {
      if (x0 > 0) setEdge(x0, y, z, 'W', wallFeature);
      if (x1 < CHUNK_SIZE - 1) setEdge(x1, y, z, 'E', wallFeature);
    }
  };

  return {
    setTile,
    setVoid,
    fillFloor,
    setEdge,
    addStairs,
    encloseRect,
    build(meta) {
      const def: ChunkDef = {
        id: meta.id,
        name: meta.name,
        kind: meta.kind,
        width: CHUNK_SIZE,
        height: CHUNK_SIZE,
        floors: MAP_FLOORS,
        tiles: Array.from(tileMap.values()),
        edges: Array.from(edgeMap.values()),
      };
      if (meta.spawnAnchors) def.spawnAnchors = meta.spawnAnchors;
      if (meta.switchAnchor) def.switchAnchor = meta.switchAnchor;
      if (meta.intelAnchor) def.intelAnchor = meta.intelAnchor;
      if (meta.containerAnchors) def.containerAnchors = meta.containerAnchors;
      if (meta.lockedDoorAnchors) def.lockedDoorAnchors = meta.lockedDoorAnchors;
      if (meta.patrolAnchors) def.patrolAnchors = meta.patrolAnchors;
      if (meta.bossAnchor) def.bossAnchor = meta.bossAnchor;
      if (meta.tags) def.tags = meta.tags;
      return def;
    },
  };
}

function paintCrossroadApron(b: ChunkBuilder, surface: TileSurface = 'asphalt'): void {
  b.fillFloor(0, 0, 7, 7, 0, 'dirt');
  for (let i = 0; i < CHUNK_SIZE; i++) {
    b.setTile(3, i, 0, { surface });
    b.setTile(4, i, 0, { surface });
    b.setTile(i, 3, 0, { surface });
    b.setTile(i, 4, 0, { surface });
  }
}

function buildWarehouseOffice(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'asphalt');
  b.fillFloor(1, 1, 6, 6, 0, 'concrete', 'Warehouse Ground');
  b.fillFloor(3, 3, 4, 4, 0, 'tile', 'Central Atrium');

  // Ground floor shell with doors and windows.
  b.encloseRect(1, 1, 6, 6, 0, 'wall');
  b.setEdge(3, 1, 0, 'N', 'door_closed');
  b.setEdge(4, 1, 0, 'N', 'door_open');
  b.setEdge(3, 6, 0, 'S', 'door_open');
  b.setEdge(4, 6, 0, 'S', 'door_closed');
  b.setEdge(1, 3, 0, 'W', 'door_closed');
  b.setEdge(1, 4, 0, 'W', 'door_open');
  b.setEdge(6, 3, 0, 'E', 'door_open');
  b.setEdge(6, 4, 0, 'E', 'door_closed');
  b.setEdge(2, 1, 0, 'N', 'window');
  b.setEdge(5, 1, 0, 'N', 'window');
  b.setEdge(2, 6, 0, 'S', 'window');
  b.setEdge(5, 6, 0, 'S', 'window');
  b.setEdge(1, 2, 0, 'W', 'window');
  b.setEdge(1, 5, 0, 'W', 'window');
  b.setEdge(6, 2, 0, 'E', 'window');
  b.setEdge(6, 5, 0, 'E', 'window');

  // Interior ground cover around the central atrium.
  b.setEdge(2, 3, 0, 'E', 'low_cover');
  b.setEdge(5, 4, 0, 'W', 'low_cover');
  b.setEdge(3, 2, 0, 'S', 'low_cover');
  b.setEdge(4, 5, 0, 'N', 'low_cover');
  b.setEdge(2, 2, 0, 'E', 'high_cover');
  b.setEdge(5, 5, 0, 'W', 'high_cover');

  // Second floor footprint around open 2x2 atrium and 2 stairwell openings.
  b.fillFloor(1, 1, 6, 6, 1, 'wood', 'Warehouse 2F');
  b.setVoid(3, 3, 1);
  b.setVoid(4, 3, 1);
  b.setVoid(3, 4, 1);
  b.setVoid(4, 4, 1);
  b.setVoid(1, 2, 1);
  b.setVoid(6, 5, 1);

  b.encloseRect(1, 1, 6, 6, 1, 'wall');
  // Clear walls adjacent to stairwell void openings so only real exterior walls stay solid.
  b.setEdge(1, 2, 1, 'W', 'open');
  b.setEdge(1, 2, 1, 'N', 'open');
  b.setEdge(1, 2, 1, 'S', 'open');
  b.setEdge(1, 2, 1, 'E', 'low_cover');
  b.setEdge(6, 5, 1, 'E', 'open');
  b.setEdge(6, 5, 1, 'S', 'open');
  b.setEdge(6, 5, 1, 'N', 'open');
  b.setEdge(6, 5, 1, 'W', 'low_cover');

  // 2F exterior sniper windows.
  b.setEdge(2, 1, 1, 'N', 'window');
  b.setEdge(4, 1, 1, 'N', 'window');
  b.setEdge(5, 1, 1, 'N', 'window');
  b.setEdge(2, 6, 1, 'S', 'window');
  b.setEdge(4, 6, 1, 'S', 'window');
  b.setEdge(5, 6, 1, 'S', 'window');
  b.setEdge(1, 4, 1, 'W', 'window');
  b.setEdge(6, 3, 1, 'E', 'window');

  // Atrium railings (half cover overlooking ground courtyard).
  b.setEdge(3, 2, 1, 'S', 'low_cover');
  b.setEdge(4, 2, 1, 'S', 'low_cover');
  b.setEdge(3, 5, 1, 'N', 'low_cover');
  b.setEdge(4, 5, 1, 'N', 'low_cover');
  b.setEdge(2, 3, 1, 'E', 'low_cover');
  b.setEdge(2, 4, 1, 'E', 'low_cover');
  b.setEdge(5, 3, 1, 'W', 'low_cover');
  b.setEdge(5, 4, 1, 'W', 'low_cover');

  // Command office partition and vault safe room.
  b.setTile(3, 1, 1, { roomLabel: 'Command Office' });
  b.setTile(4, 1, 1, { roomLabel: 'Command Office' });
  b.setTile(5, 1, 1, { roomLabel: 'Command Office' });
  b.setTile(6, 1, 1, { roomLabel: 'Vault Room' });
  b.setEdge(3, 1, 1, 'W', 'door_closed');
  b.setEdge(3, 2, 1, 'W', 'wall');
  b.setEdge(5, 1, 1, 'E', 'door_locked');
  b.setEdge(6, 1, 1, 'S', 'wall');
  b.setEdge(5, 2, 1, 'E', 'wall');

  // Two staircase pairs linking z=0 <-> z=1.
  b.addStairs({ x: 1, y: 2, z: 0 }, { x: 1, y: 1, z: 1 });
  b.addStairs({ x: 6, y: 5, z: 0 }, { x: 6, y: 6, z: 1 });

  return b.build({
    id: 'landmark_warehouse_office',
    name: 'Warehouse Office',
    kind: 'warehouse',
    intelAnchor: { x: 4, y: 1, z: 1 },
    bossAnchor: { x: 4, y: 2, z: 1 },
    containerAnchors: [
      {
        localPos: { x: 4, y: 1, z: 1 },
        kind: 'intel_desk',
        label: '2F Command Intel Desk',
        lootTier: 4,
        guaranteedItemDefIds: ['val_intel_folder'],
      },
      {
        localPos: { x: 6, y: 1, z: 1 },
        kind: 'safe',
        label: 'Manager Safe',
        lootTier: 4,
        requiresKey: true,
      },
      { localPos: { x: 1, y: 6, z: 1 }, kind: 'medcase', label: 'Office Medcase', lootTier: 3 },
      { localPos: { x: 5, y: 6, z: 1 }, kind: 'crate', label: '2F Supply Crate', lootTier: 3 },
      { localPos: { x: 2, y: 5, z: 0 }, kind: 'crate', label: 'Lobby Crate', lootTier: 2 },
      { localPos: { x: 5, y: 2, z: 0 }, kind: 'medcase', label: 'First Aid Box', lootTier: 2 },
    ],
    lockedDoorAnchors: [
      {
        localPos: { x: 5, y: 1, z: 1 },
        dir: 'E',
        keyDefId: 'key_depot_vault',
        label: 'Depot Vault Door',
      },
    ],
    patrolAnchors: [
      {
        localPos: { x: 4, y: 2, z: 1 },
        archetype: 'boss',
        isBoss: true,
        patrolWaypoints: [
          { x: 4, y: 2, z: 1 },
          { x: 3, y: 2, z: 1 },
        ],
      },
      {
        localPos: { x: 2, y: 4, z: 1 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 2, y: 4, z: 1 },
          { x: 2, y: 3, z: 1 },
        ],
      },
      {
        localPos: { x: 5, y: 4, z: 1 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 5, y: 4, z: 1 },
          { x: 5, y: 3, z: 1 },
        ],
      },
    ],
    tags: ['landmark', 'central', 'two_story'],
  });
}

function buildCheckpointAdmin(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'asphalt');
  b.fillFloor(1, 1, 6, 6, 0, 'tile', 'Admin Ground');
  b.fillFloor(3, 2, 4, 3, 0, 'concrete', 'Admin Courtyard');

  b.encloseRect(1, 1, 6, 6, 0, 'wall');
  b.setEdge(3, 1, 0, 'N', 'door_closed');
  b.setEdge(4, 1, 0, 'N', 'door_open');
  b.setEdge(3, 6, 0, 'S', 'door_open');
  b.setEdge(4, 6, 0, 'S', 'door_closed');
  b.setEdge(1, 3, 0, 'W', 'door_closed');
  b.setEdge(1, 4, 0, 'W', 'door_open');
  b.setEdge(6, 3, 0, 'E', 'door_open');
  b.setEdge(6, 4, 0, 'E', 'door_closed');
  b.setEdge(2, 1, 0, 'N', 'window');
  b.setEdge(5, 1, 0, 'N', 'window');
  b.setEdge(2, 6, 0, 'S', 'window');
  b.setEdge(5, 6, 0, 'S', 'window');
  b.setEdge(1, 2, 0, 'W', 'window');
  b.setEdge(1, 5, 0, 'W', 'window');
  b.setEdge(6, 2, 0, 'E', 'window');
  b.setEdge(6, 5, 0, 'E', 'window');

  // Interior reception cover and dividers.
  b.setEdge(2, 3, 0, 'S', 'low_cover');
  b.setEdge(5, 3, 0, 'N', 'low_cover');
  b.setEdge(4, 4, 0, 'W', 'low_cover');
  b.setEdge(2, 2, 0, 'E', 'high_cover');
  b.setEdge(5, 4, 0, 'S', 'high_cover');

  // 2F wing encircling open courtyard (3..4, 2..3) and stairwell voids (1,6) & (6,4).
  b.fillFloor(1, 1, 6, 6, 1, 'wood', 'Admin 2F');
  b.setVoid(3, 2, 1);
  b.setVoid(4, 2, 1);
  b.setVoid(3, 3, 1);
  b.setVoid(4, 3, 1);
  b.setVoid(1, 6, 1);
  b.setVoid(6, 4, 1);

  b.encloseRect(1, 1, 6, 6, 1, 'wall');
  b.setEdge(1, 6, 1, 'W', 'open');
  b.setEdge(1, 6, 1, 'S', 'open');
  b.setEdge(1, 6, 1, 'N', 'low_cover');
  b.setEdge(1, 6, 1, 'E', 'open');
  b.setEdge(6, 4, 1, 'E', 'open');
  b.setEdge(6, 4, 1, 'N', 'low_cover');
  b.setEdge(6, 4, 1, 'W', 'low_cover');
  b.setEdge(6, 4, 1, 'S', 'open');

  b.setEdge(2, 1, 1, 'N', 'window');
  b.setEdge(3, 1, 1, 'N', 'window');
  b.setEdge(5, 1, 1, 'N', 'window');
  b.setEdge(1, 3, 1, 'W', 'window');
  b.setEdge(1, 4, 1, 'W', 'window');
  b.setEdge(6, 2, 1, 'E', 'window');
  b.setEdge(3, 6, 1, 'S', 'window');
  b.setEdge(5, 6, 1, 'S', 'window');

  // Courtyard overlook railings.
  b.setEdge(3, 1, 1, 'S', 'low_cover');
  b.setEdge(4, 1, 1, 'S', 'low_cover');
  b.setEdge(3, 4, 1, 'N', 'low_cover');
  b.setEdge(4, 4, 1, 'N', 'low_cover');
  b.setEdge(2, 2, 1, 'E', 'low_cover');
  b.setEdge(2, 3, 1, 'E', 'low_cover');
  b.setEdge(5, 2, 1, 'W', 'low_cover');
  b.setEdge(5, 3, 1, 'W', 'low_cover');

  // Interior office doors & locked vault.
  b.setTile(3, 1, 1, { roomLabel: 'Director Suite' });
  b.setTile(4, 1, 1, { roomLabel: 'Director Suite' });
  b.setTile(6, 1, 1, { roomLabel: 'Admin Vault' });
  b.setEdge(5, 1, 1, 'E', 'door_locked');
  b.setEdge(6, 1, 1, 'S', 'wall');
  b.setEdge(2, 4, 1, 'S', 'door_closed');
  b.setEdge(4, 4, 1, 'E', 'door_closed');

  b.addStairs({ x: 1, y: 6, z: 0 }, { x: 2, y: 6, z: 1 });
  b.addStairs({ x: 6, y: 4, z: 0 }, { x: 6, y: 5, z: 1 });

  return b.build({
    id: 'landmark_checkpoint_admin',
    name: 'Checkpoint Admin',
    kind: 'office',
    intelAnchor: { x: 3, y: 1, z: 1 },
    bossAnchor: { x: 4, y: 1, z: 1 },
    containerAnchors: [
      {
        localPos: { x: 3, y: 1, z: 1 },
        kind: 'intel_desk',
        label: 'Director Intel Desk',
        lootTier: 4,
        guaranteedItemDefIds: ['val_intel_folder'],
      },
      {
        localPos: { x: 6, y: 1, z: 1 },
        kind: 'safe',
        label: 'Admin Safe',
        lootTier: 4,
        requiresKey: true,
      },
      { localPos: { x: 2, y: 4, z: 1 }, kind: 'medcase', label: 'Clinic Cabinet', lootTier: 3 },
      { localPos: { x: 2, y: 2, z: 0 }, kind: 'crate', label: 'Records Crate', lootTier: 2 },
      { localPos: { x: 5, y: 2, z: 0 }, kind: 'crate', label: 'Evidence Crate', lootTier: 3 },
    ],
    lockedDoorAnchors: [
      {
        localPos: { x: 5, y: 1, z: 1 },
        dir: 'E',
        keyDefId: 'key_depot_vault',
        label: 'Admin Vault Door',
      },
    ],
    patrolAnchors: [
      {
        localPos: { x: 4, y: 1, z: 1 },
        archetype: 'boss',
        isBoss: true,
        patrolWaypoints: [
          { x: 4, y: 1, z: 1 },
          { x: 5, y: 1, z: 1 },
        ],
      },
      {
        localPos: { x: 2, y: 3, z: 1 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 2, y: 3, z: 1 },
          { x: 2, y: 2, z: 1 },
        ],
      },
      {
        localPos: { x: 5, y: 3, z: 1 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 5, y: 3, z: 1 },
          { x: 5, y: 2, z: 1 },
        ],
      },
    ],
    tags: ['landmark', 'central', 'two_story'],
  });
}

function buildSecurityDepot(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'asphalt');
  b.fillFloor(1, 1, 6, 6, 0, 'concrete', 'Depot Bay');
  b.fillFloor(3, 3, 4, 5, 0, 'metal', 'Vehicle Alley');

  b.encloseRect(1, 1, 6, 6, 0, 'wall');
  b.setEdge(3, 1, 0, 'N', 'door_closed');
  b.setEdge(4, 1, 0, 'N', 'door_open');
  b.setEdge(3, 6, 0, 'S', 'door_open');
  b.setEdge(4, 6, 0, 'S', 'door_closed');
  b.setEdge(1, 3, 0, 'W', 'door_closed');
  b.setEdge(1, 4, 0, 'W', 'door_open');
  b.setEdge(6, 3, 0, 'E', 'door_open');
  b.setEdge(6, 4, 0, 'E', 'door_closed');
  b.setEdge(2, 1, 0, 'N', 'window');
  b.setEdge(5, 1, 0, 'N', 'window');
  b.setEdge(2, 6, 0, 'S', 'window');
  b.setEdge(5, 6, 0, 'S', 'window');
  b.setEdge(1, 2, 0, 'W', 'window');
  b.setEdge(6, 5, 0, 'E', 'window');

  // Bay low cover flanking the vehicle alley.
  b.setEdge(2, 3, 0, 'E', 'low_cover');
  b.setEdge(5, 3, 0, 'W', 'low_cover');
  b.setEdge(2, 5, 0, 'E', 'low_cover');
  b.setEdge(5, 5, 0, 'W', 'low_cover');
  b.setEdge(2, 2, 0, 'S', 'low_cover');
  b.setEdge(5, 2, 0, 'S', 'low_cover');

  // 2F twin catwalks bridged across the North Vault (y=1..2) and South Skybridge (y=6).
  b.fillFloor(1, 1, 6, 6, 1, 'metal', 'Depot Catwalk');
  for (let y = 3; y <= 5; y++) {
    b.setVoid(3, y, 1);
    b.setVoid(4, y, 1);
  }
  b.setVoid(1, 5, 1);
  b.setVoid(6, 2, 1);

  b.encloseRect(1, 1, 6, 6, 1, 'wall');
  b.setEdge(1, 5, 1, 'W', 'open');
  b.setEdge(1, 5, 1, 'S', 'low_cover');
  b.setEdge(1, 5, 1, 'E', 'low_cover');
  b.setEdge(1, 5, 1, 'N', 'open');
  b.setEdge(6, 2, 1, 'E', 'open');
  b.setEdge(6, 2, 1, 'N', 'low_cover');
  b.setEdge(6, 2, 1, 'W', 'low_cover');
  b.setEdge(6, 2, 1, 'S', 'open');

  // Vault partitions & bay overlook railings.
  b.setTile(3, 1, 1, { roomLabel: 'North Vault' });
  b.setTile(4, 1, 1, { roomLabel: 'North Vault' });
  b.setTile(5, 1, 1, { roomLabel: 'North Vault' });
  b.setTile(6, 1, 1, { roomLabel: 'Armory Vault' });
  b.setEdge(5, 1, 1, 'E', 'door_locked');
  b.setEdge(6, 1, 1, 'S', 'wall');
  b.setEdge(2, 2, 1, 'S', 'door_closed');
  b.setEdge(5, 2, 1, 'S', 'door_closed');
  b.setEdge(3, 2, 1, 'S', 'low_cover');
  b.setEdge(4, 2, 1, 'S', 'low_cover');

  for (let y = 3; y <= 5; y++) {
    b.setEdge(2, y, 1, 'E', 'low_cover');
    b.setEdge(5, y, 1, 'W', 'low_cover');
  }
  b.setEdge(3, 6, 1, 'N', 'low_cover');
  b.setEdge(4, 6, 1, 'N', 'low_cover');

  b.setEdge(2, 1, 1, 'N', 'window');
  b.setEdge(5, 1, 1, 'N', 'window');
  b.setEdge(1, 3, 1, 'W', 'window');
  b.setEdge(6, 4, 1, 'E', 'window');
  b.setEdge(2, 6, 1, 'S', 'window');
  b.setEdge(5, 6, 1, 'S', 'window');

  b.addStairs({ x: 1, y: 5, z: 0 }, { x: 1, y: 4, z: 1 });
  b.addStairs({ x: 6, y: 2, z: 0 }, { x: 6, y: 3, z: 1 });

  return b.build({
    id: 'landmark_security_depot',
    name: 'Security Depot',
    kind: 'warehouse',
    intelAnchor: { x: 3, y: 1, z: 1 },
    bossAnchor: { x: 4, y: 2, z: 1 },
    containerAnchors: [
      {
        localPos: { x: 3, y: 1, z: 1 },
        kind: 'intel_desk',
        label: 'Vault Intel Terminal',
        lootTier: 4,
        guaranteedItemDefIds: ['val_intel_folder'],
      },
      {
        localPos: { x: 6, y: 1, z: 1 },
        kind: 'safe',
        label: 'Armory Safe',
        lootTier: 4,
        requiresKey: true,
      },
      { localPos: { x: 5, y: 6, z: 1 }, kind: 'medcase', label: 'Catwalk Medcase', lootTier: 3 },
      { localPos: { x: 2, y: 5, z: 0 }, kind: 'crate', label: 'West Bay Crate', lootTier: 3 },
      { localPos: { x: 5, y: 5, z: 0 }, kind: 'crate', label: 'East Bay Crate', lootTier: 2 },
    ],
    lockedDoorAnchors: [
      {
        localPos: { x: 5, y: 1, z: 1 },
        dir: 'E',
        keyDefId: 'key_depot_vault',
        label: 'Depot Armory Door',
      },
    ],
    patrolAnchors: [
      {
        localPos: { x: 4, y: 2, z: 1 },
        archetype: 'boss',
        isBoss: true,
        patrolWaypoints: [
          { x: 4, y: 2, z: 1 },
          { x: 3, y: 2, z: 1 },
        ],
      },
      {
        localPos: { x: 2, y: 4, z: 1 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 2, y: 4, z: 1 },
          { x: 2, y: 3, z: 1 },
        ],
      },
      {
        localPos: { x: 5, y: 4, z: 1 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 5, y: 4, z: 1 },
          { x: 5, y: 3, z: 1 },
        ],
      },
    ],
    tags: ['landmark', 'central', 'two_story'],
  });
}

function buildMotorPool(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'asphalt');
  b.fillFloor(1, 5, 2, 6, 0, 'concrete', 'Garage Office');
  b.encloseRect(1, 5, 2, 6, 0, 'wall');
  b.setEdge(2, 5, 0, 'N', 'door_closed');
  b.setEdge(2, 5, 0, 'E', 'window');
  b.setEdge(1, 5, 0, 'N', 'window');

  // Yard vehicle barriers and sandbags keeping central intersection (3..4, 3..4) completely clear.
  b.setEdge(5, 1, 0, 'S', 'high_cover');
  b.setEdge(6, 1, 0, 'S', 'high_cover');
  b.setEdge(1, 2, 0, 'N', 'low_cover');
  b.setEdge(2, 2, 0, 'N', 'low_cover');
  b.setEdge(5, 6, 0, 'N', 'low_cover');
  b.setEdge(6, 5, 0, 'W', 'high_cover');

  return b.build({
    id: 'poi_motor_pool',
    name: 'Motor Pool',
    kind: 'yard',
    spawnAnchors: [
      { x: 5, y: 2, z: 0 },
      { x: 6, y: 2, z: 0 },
      { x: 5, y: 3, z: 0 },
      { x: 6, y: 3, z: 0 },
    ],
    containerAnchors: [
      { localPos: { x: 1, y: 6, z: 0 }, kind: 'crate', label: 'Tool Crate', lootTier: 2 },
      { localPos: { x: 6, y: 1, z: 0 }, kind: 'crate', label: 'Parts Crate', lootTier: 2 },
    ],
    patrolAnchors: [
      {
        localPos: { x: 2, y: 1, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 2, y: 1, z: 0 },
          { x: 5, y: 2, z: 0 },
        ],
      },
      {
        localPos: { x: 6, y: 6, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 6, y: 6, z: 0 },
          { x: 5, y: 5, z: 0 },
        ],
      },
    ],
    tags: ['perimeter', 'yard'],
  });
}

function buildGuardhouse(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'asphalt');
  b.fillFloor(1, 1, 2, 2, 0, 'concrete', 'Guardhouse');
  b.encloseRect(1, 1, 2, 2, 0, 'wall');
  b.setEdge(2, 2, 0, 'E', 'door_closed');
  b.setEdge(2, 1, 0, 'E', 'window');
  b.setEdge(1, 2, 0, 'S', 'window');

  // Optional 2F sniper lookout roof over the guardhouse.
  b.fillFloor(1, 1, 2, 2, 1, 'metal', 'Guardhouse Roof');
  b.encloseRect(1, 1, 2, 2, 1, 'low_cover');
  b.setEdge(2, 2, 1, 'S', 'open');
  b.addStairs({ x: 2, y: 3, z: 0 }, { x: 2, y: 2, z: 1 });

  // Outer road chicane cover.
  b.setEdge(5, 5, 0, 'N', 'low_cover');
  b.setEdge(6, 5, 0, 'N', 'low_cover');
  b.setEdge(5, 6, 0, 'W', 'high_cover');
  b.setEdge(5, 2, 0, 'S', 'low_cover');

  return b.build({
    id: 'poi_guardhouse',
    name: 'Guardhouse',
    kind: 'power',
    switchAnchor: { x: 1, y: 1, z: 0 },
    spawnAnchors: [
      { x: 5, y: 1, z: 0 },
      { x: 6, y: 1, z: 0 },
      { x: 5, y: 2, z: 0 },
      { x: 6, y: 2, z: 0 },
    ],
    containerAnchors: [
      { localPos: { x: 1, y: 2, z: 0 }, kind: 'medcase', label: 'Duty Medkit', lootTier: 2 },
      { localPos: { x: 6, y: 5, z: 0 }, kind: 'crate', label: 'Ammo Box', lootTier: 2 },
    ],
    patrolAnchors: [
      {
        localPos: { x: 1, y: 1, z: 1 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 1, y: 1, z: 1 },
          { x: 2, y: 1, z: 1 },
        ],
      },
      {
        localPos: { x: 6, y: 6, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 6, y: 6, z: 0 },
          { x: 5, y: 1, z: 0 },
        ],
      },
    ],
    tags: ['perimeter', 'power', 'rooftop'],
  });
}

function buildLoadingDock(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'asphalt');
  b.fillFloor(5, 1, 6, 2, 0, 'concrete', 'Dock Office');
  b.encloseRect(5, 1, 6, 2, 0, 'wall');
  b.setEdge(5, 2, 0, 'W', 'door_closed');
  b.setEdge(5, 1, 0, 'W', 'window');
  b.setEdge(6, 2, 0, 'S', 'window');

  // Dock roof perch with exterior metal stair.
  b.fillFloor(5, 1, 6, 2, 1, 'metal', 'Dock Roof');
  b.encloseRect(5, 1, 6, 2, 1, 'low_cover');
  b.setEdge(6, 2, 1, 'S', 'open');
  b.addStairs({ x: 6, y: 3, z: 0 }, { x: 6, y: 2, z: 1 });

  // Shipping crate cover bays.
  b.setEdge(1, 5, 0, 'N', 'high_cover');
  b.setEdge(2, 5, 0, 'N', 'low_cover');
  b.setEdge(5, 5, 0, 'N', 'high_cover');
  b.setEdge(6, 6, 0, 'W', 'low_cover');
  b.setEdge(2, 2, 0, 'E', 'low_cover');

  return b.build({
    id: 'poi_loading_dock',
    name: 'Loading Dock',
    kind: 'warehouse',
    spawnAnchors: [
      { x: 1, y: 1, z: 0 },
      { x: 2, y: 1, z: 0 },
      { x: 1, y: 2, z: 0 },
      { x: 2, y: 2, z: 0 },
    ],
    containerAnchors: [
      { localPos: { x: 6, y: 1, z: 0 }, kind: 'crate', label: 'Manifest Crate', lootTier: 2 },
      { localPos: { x: 1, y: 6, z: 0 }, kind: 'crate', label: 'Pallet Crate', lootTier: 1 },
    ],
    patrolAnchors: [
      {
        localPos: { x: 5, y: 2, z: 1 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 5, y: 2, z: 1 },
          { x: 5, y: 1, z: 1 },
        ],
      },
      {
        localPos: { x: 2, y: 6, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 2, y: 6, z: 0 },
          { x: 5, y: 6, z: 0 },
        ],
      },
    ],
    tags: ['perimeter', 'rooftop'],
  });
}

function buildFuelYard(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'asphalt');
  b.fillFloor(1, 5, 2, 6, 0, 'concrete', 'Pump Shack');
  b.encloseRect(1, 5, 2, 6, 0, 'wall');
  b.setEdge(2, 5, 0, 'E', 'door_closed');
  b.setEdge(2, 6, 0, 'E', 'window');
  b.setEdge(1, 5, 0, 'N', 'window');

  // Fuel baffle walls and bund cover.
  b.setEdge(1, 1, 0, 'S', 'high_cover');
  b.setEdge(2, 1, 0, 'S', 'high_cover');
  b.setEdge(5, 5, 0, 'N', 'high_cover');
  b.setEdge(6, 5, 0, 'N', 'high_cover');
  b.setEdge(5, 2, 0, 'W', 'low_cover');
  b.setEdge(6, 2, 0, 'S', 'low_cover');

  return b.build({
    id: 'poi_fuel_yard',
    name: 'Fuel Yard',
    kind: 'power',
    switchAnchor: { x: 1, y: 6, z: 0 },
    spawnAnchors: [
      { x: 5, y: 1, z: 0 },
      { x: 6, y: 1, z: 0 },
      { x: 5, y: 2, z: 0 },
      { x: 6, y: 2, z: 0 },
    ],
    containerAnchors: [
      { localPos: { x: 2, y: 5, z: 0 }, kind: 'medcase', label: 'Burn Kit Case', lootTier: 2 },
      { localPos: { x: 6, y: 1, z: 0 }, kind: 'crate', label: 'Fuel Yard Crate', lootTier: 2 },
    ],
    patrolAnchors: [
      {
        localPos: { x: 1, y: 2, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 1, y: 2, z: 0 },
          { x: 2, y: 2, z: 0 },
        ],
      },
      {
        localPos: { x: 6, y: 6, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 6, y: 6, z: 0 },
          { x: 5, y: 6, z: 0 },
        ],
      },
    ],
    tags: ['perimeter', 'power'],
  });
}

function buildBarracks(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'asphalt');
  b.fillFloor(1, 1, 2, 2, 0, 'wood', 'West Bunkhouse');
  b.encloseRect(1, 1, 2, 2, 0, 'wall');
  b.setEdge(2, 2, 0, 'E', 'door_closed');
  b.setEdge(1, 2, 0, 'S', 'window');

  b.fillFloor(5, 5, 6, 6, 0, 'wood', 'East Shack');
  b.encloseRect(5, 5, 6, 6, 0, 'wall');
  b.setEdge(5, 5, 0, 'W', 'door_closed');
  b.setEdge(6, 5, 0, 'N', 'window');

  b.setEdge(2, 5, 0, 'N', 'low_cover');
  b.setEdge(5, 2, 0, 'S', 'low_cover');
  b.setEdge(1, 6, 0, 'E', 'low_cover');
  b.setEdge(6, 1, 0, 'W', 'low_cover');

  return b.build({
    id: 'poi_barracks',
    name: 'Barracks',
    kind: 'yard',
    spawnAnchors: [
      { x: 1, y: 5, z: 0 },
      { x: 2, y: 5, z: 0 },
      { x: 1, y: 6, z: 0 },
      { x: 2, y: 6, z: 0 },
    ],
    containerAnchors: [
      { localPos: { x: 1, y: 1, z: 0 }, kind: 'medcase', label: 'Bunk Medcase', lootTier: 2 },
      { localPos: { x: 6, y: 6, z: 0 }, kind: 'crate', label: 'Footlocker', lootTier: 2 },
    ],
    patrolAnchors: [
      {
        localPos: { x: 5, y: 1, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 5, y: 1, z: 0 },
          { x: 6, y: 2, z: 0 },
        ],
      },
      {
        localPos: { x: 2, y: 6, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 2, y: 6, z: 0 },
          { x: 1, y: 5, z: 0 },
        ],
      },
    ],
    tags: ['perimeter', 'yard'],
  });
}

function buildSandbagYard(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'asphalt');
  b.fillFloor(1, 1, 2, 2, 0, 'grass');
  b.fillFloor(5, 1, 6, 2, 0, 'grass');
  b.fillFloor(1, 5, 2, 6, 0, 'grass');
  b.fillFloor(5, 5, 6, 6, 0, 'grass');

  // Fortified sandbag nests & Hesco walls framing the central crossroads.
  b.setEdge(2, 2, 0, 'E', 'low_cover');
  b.setEdge(2, 2, 0, 'S', 'low_cover');
  b.setEdge(5, 2, 0, 'W', 'high_cover');
  b.setEdge(5, 2, 0, 'S', 'low_cover');
  b.setEdge(2, 5, 0, 'E', 'low_cover');
  b.setEdge(2, 5, 0, 'N', 'high_cover');
  b.setEdge(5, 5, 0, 'W', 'low_cover');
  b.setEdge(5, 5, 0, 'N', 'low_cover');

  return b.build({
    id: 'poi_sandbag_yard',
    name: 'Sandbag Yard',
    kind: 'road',
    spawnAnchors: [
      { x: 5, y: 1, z: 0 },
      { x: 6, y: 1, z: 0 },
      { x: 5, y: 2, z: 0 },
      { x: 6, y: 2, z: 0 },
    ],
    containerAnchors: [
      { localPos: { x: 1, y: 1, z: 0 }, kind: 'crate', label: 'Field Crate', lootTier: 1 },
      { localPos: { x: 6, y: 6, z: 0 }, kind: 'medcase', label: 'Triage Case', lootTier: 2 },
    ],
    patrolAnchors: [
      {
        localPos: { x: 2, y: 1, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 2, y: 1, z: 0 },
          { x: 2, y: 2, z: 0 },
        ],
      },
      {
        localPos: { x: 5, y: 6, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 5, y: 6, z: 0 },
          { x: 5, y: 5, z: 0 },
        ],
      },
    ],
    tags: ['perimeter', 'road'],
  });
}

function buildRailCrossing(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'asphalt');
  for (let x = 0; x < CHUNK_SIZE; x++) {
    b.setTile(x, 2, 0, { surface: 'metal' });
    b.setTile(x, 5, 0, { surface: 'metal' });
  }
  b.fillFloor(1, 1, 2, 1, 0, 'concrete', 'Signal Box');
  b.encloseRect(1, 1, 2, 1, 0, 'wall');
  b.setEdge(2, 1, 0, 'E', 'door_closed');
  b.setEdge(1, 1, 0, 'S', 'window');

  // Rail crossing barriers and parked boxcar cover edges.
  b.setEdge(5, 1, 0, 'S', 'high_cover');
  b.setEdge(6, 1, 0, 'S', 'high_cover');
  b.setEdge(5, 6, 0, 'N', 'high_cover');
  b.setEdge(6, 6, 0, 'N', 'high_cover');
  b.setEdge(1, 6, 0, 'N', 'low_cover');
  b.setEdge(2, 6, 0, 'N', 'low_cover');

  return b.build({
    id: 'poi_rail_crossing',
    name: 'Rail Crossing',
    kind: 'extract',
    spawnAnchors: [
      { x: 1, y: 3, z: 0 },
      { x: 2, y: 3, z: 0 },
      { x: 1, y: 4, z: 0 },
      { x: 2, y: 4, z: 0 },
    ],
    containerAnchors: [
      { localPos: { x: 1, y: 1, z: 0 }, kind: 'crate', label: 'Signal Crate', lootTier: 2 },
      { localPos: { x: 6, y: 1, z: 0 }, kind: 'crate', label: 'Cargo Crate', lootTier: 2 },
    ],
    patrolAnchors: [
      {
        localPos: { x: 5, y: 2, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 5, y: 2, z: 0 },
          { x: 6, y: 5, z: 0 },
        ],
      },
      {
        localPos: { x: 2, y: 6, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 2, y: 6, z: 0 },
          { x: 1, y: 5, z: 0 },
        ],
      },
    ],
    tags: ['perimeter', 'extract'],
  });
}

function buildStorageShed(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'asphalt');
  b.fillFloor(5, 5, 6, 6, 0, 'concrete', 'Storage Shed');
  b.encloseRect(5, 5, 6, 6, 0, 'wall');
  b.setEdge(5, 5, 0, 'W', 'door_closed');
  b.setEdge(5, 6, 0, 'W', 'window');
  b.setEdge(6, 5, 0, 'N', 'window');

  // Sniper roof perch over Storage Shed.
  b.fillFloor(5, 5, 6, 6, 1, 'metal', 'Shed Roof');
  b.encloseRect(5, 5, 6, 6, 1, 'low_cover');
  b.setEdge(6, 5, 1, 'N', 'open');
  b.addStairs({ x: 6, y: 4, z: 0 }, { x: 6, y: 5, z: 1 });

  b.setEdge(1, 2, 0, 'S', 'low_cover');
  b.setEdge(2, 5, 0, 'N', 'low_cover');
  b.setEdge(1, 6, 0, 'N', 'high_cover');
  b.setEdge(6, 1, 0, 'W', 'low_cover');

  return b.build({
    id: 'poi_storage_shed',
    name: 'Storage Shed',
    kind: 'warehouse',
    switchAnchor: { x: 6, y: 6, z: 0 },
    spawnAnchors: [
      { x: 1, y: 1, z: 0 },
      { x: 2, y: 1, z: 0 },
      { x: 1, y: 2, z: 0 },
      { x: 2, y: 2, z: 0 },
    ],
    containerAnchors: [
      { localPos: { x: 5, y: 5, z: 0 }, kind: 'crate', label: 'Supply Crate', lootTier: 2 },
      { localPos: { x: 5, y: 6, z: 1 }, kind: 'medcase', label: 'Roof Medcase', lootTier: 3 },
      { localPos: { x: 1, y: 5, z: 0 }, kind: 'crate', label: 'Yard Crate', lootTier: 1 },
    ],
    patrolAnchors: [
      {
        localPos: { x: 5, y: 5, z: 1 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 5, y: 5, z: 1 },
          { x: 6, y: 6, z: 1 },
        ],
      },
      {
        localPos: { x: 2, y: 1, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 2, y: 1, z: 0 },
          { x: 5, y: 2, z: 0 },
        ],
      },
    ],
    tags: ['perimeter', 'power', 'rooftop'],
  });
}

function buildClinicBioLab(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'asphalt');
  b.fillFloor(1, 1, 6, 6, 0, 'tile', 'Clinic Lobby');
  b.encloseRect(1, 1, 6, 6, 0, 'wall');
  b.setEdge(3, 1, 0, 'N', 'door_open');
  b.setEdge(4, 1, 0, 'N', 'door_closed');
  b.setEdge(3, 6, 0, 'S', 'door_closed');
  b.setEdge(4, 6, 0, 'S', 'door_open');
  b.setEdge(1, 3, 0, 'W', 'door_open');
  b.setEdge(1, 4, 0, 'W', 'door_closed');
  b.setEdge(6, 3, 0, 'E', 'door_closed');
  b.setEdge(6, 4, 0, 'E', 'door_open');
  b.setEdge(2, 1, 0, 'N', 'window');
  b.setEdge(5, 1, 0, 'N', 'window');
  b.setEdge(2, 6, 0, 'S', 'window');
  b.setEdge(5, 6, 0, 'S', 'window');
  b.setEdge(1, 2, 0, 'W', 'window');
  b.setEdge(6, 5, 0, 'E', 'window');

  // Reception & exam room partitions with open doorways
  b.setEdge(2, 2, 0, 'E', 'low_cover');
  b.setEdge(5, 2, 0, 'W', 'low_cover');
  b.setEdge(2, 5, 0, 'E', 'high_cover');
  b.setEdge(5, 5, 0, 'W', 'high_cover');
  b.setEdge(3, 3, 0, 'N', 'low_cover');
  b.setEdge(4, 4, 0, 'S', 'low_cover');

  // 2F Bio-Lab wing
  b.fillFloor(1, 1, 6, 6, 1, 'tile', 'Bio-Lab 2F');
  b.setVoid(3, 3, 1);
  b.setVoid(4, 3, 1);
  b.setVoid(3, 4, 1);
  b.setVoid(4, 4, 1);
  b.setVoid(1, 2, 1);
  b.setVoid(6, 5, 1);

  b.encloseRect(1, 1, 6, 6, 1, 'wall');
  b.setEdge(1, 2, 1, 'W', 'open');
  b.setEdge(1, 2, 1, 'N', 'open');
  b.setEdge(1, 2, 1, 'S', 'open');
  b.setEdge(1, 2, 1, 'E', 'low_cover');
  b.setEdge(6, 5, 1, 'E', 'open');
  b.setEdge(6, 5, 1, 'S', 'open');
  b.setEdge(6, 5, 1, 'N', 'open');
  b.setEdge(6, 5, 1, 'W', 'low_cover');

  // Windows overlooking yard
  b.setEdge(2, 1, 1, 'N', 'window');
  b.setEdge(5, 1, 1, 'N', 'window');
  b.setEdge(2, 6, 1, 'S', 'window');
  b.setEdge(5, 6, 1, 'S', 'window');
  b.setEdge(1, 4, 1, 'W', 'window');
  b.setEdge(6, 3, 1, 'E', 'window');

  // Atrium observation railings
  b.setEdge(3, 2, 1, 'S', 'low_cover');
  b.setEdge(4, 2, 1, 'S', 'low_cover');
  b.setEdge(3, 5, 1, 'N', 'low_cover');
  b.setEdge(4, 5, 1, 'N', 'low_cover');
  b.setEdge(2, 3, 1, 'E', 'low_cover');
  b.setEdge(2, 4, 1, 'E', 'low_cover');
  b.setEdge(5, 3, 1, 'W', 'low_cover');
  b.setEdge(5, 4, 1, 'W', 'low_cover');

  // Containment wing partition & locked vault
  b.setTile(3, 1, 1, { roomLabel: 'Bio-Lab Containment' });
  b.setTile(4, 1, 1, { roomLabel: 'Bio-Lab Containment' });
  b.setTile(5, 1, 1, { roomLabel: 'Bio-Lab Containment' });
  b.setTile(6, 1, 1, { roomLabel: 'Bio-Lab Vault' });
  b.setEdge(3, 1, 1, 'W', 'door_closed');
  b.setEdge(5, 1, 1, 'E', 'door_locked');
  b.setEdge(6, 1, 1, 'S', 'wall');

  b.addStairs({ x: 1, y: 2, z: 0 }, { x: 1, y: 1, z: 1 });
  b.addStairs({ x: 6, y: 5, z: 0 }, { x: 6, y: 6, z: 1 });

  return b.build({
    id: 'clinic_central_biolab',
    name: 'Clinic Bio-Lab',
    kind: 'office',
    intelAnchor: { x: 4, y: 1, z: 1 },
    bossAnchor: { x: 3, y: 1, z: 1 },
    containerAnchors: [
      {
        localPos: { x: 4, y: 1, z: 1 },
        kind: 'intel_desk',
        label: 'Bio-Containment Locker',
        lootTier: 4,
        guaranteedItemDefIds: ['val_bio_sample'],
      },
      {
        localPos: { x: 6, y: 1, z: 1 },
        kind: 'safe',
        label: 'Lab Safe',
        lootTier: 4,
        requiresKey: true,
      },
      { localPos: { x: 2, y: 6, z: 1 }, kind: 'medcase', label: 'Cryo Medcase', lootTier: 3 },
      { localPos: { x: 1, y: 6, z: 0 }, kind: 'medcase', label: 'Lobby Medcase', lootTier: 3 },
      { localPos: { x: 6, y: 1, z: 0 }, kind: 'crate', label: 'Bio-Hazard Crate', lootTier: 3 },
    ],
    lockedDoorAnchors: [
      {
        localPos: { x: 5, y: 1, z: 1 },
        dir: 'E',
        keyDefId: 'key_clinic_lab',
        label: 'Clinic Storage Door',
      },
    ],
    patrolAnchors: [
      {
        localPos: { x: 3, y: 1, z: 1 },
        archetype: 'boss',
        isBoss: true,
        patrolWaypoints: [
          { x: 3, y: 1, z: 1 },
          { x: 5, y: 1, z: 1 },
        ],
      },
      {
        localPos: { x: 2, y: 3, z: 1 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 2, y: 3, z: 1 },
          { x: 2, y: 5, z: 1 },
        ],
      },
      {
        localPos: { x: 5, y: 3, z: 1 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 5, y: 3, z: 1 },
          { x: 5, y: 5, z: 1 },
        ],
      },
      {
        localPos: { x: 3, y: 4, z: 0 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 3, y: 4, z: 0 },
          { x: 4, y: 3, z: 0 },
        ],
      },
    ],
    tags: ['landmark', 'central', 'clinic', 'two_story'],
  });
}

function buildClinicSurgery(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'asphalt');
  b.fillFloor(1, 1, 6, 6, 0, 'tile', 'Emergency Ward');
  b.encloseRect(1, 1, 6, 6, 0, 'wall');
  b.setEdge(3, 1, 0, 'N', 'door_closed');
  b.setEdge(4, 1, 0, 'N', 'door_open');
  b.setEdge(3, 6, 0, 'S', 'door_open');
  b.setEdge(4, 6, 0, 'S', 'door_closed');
  b.setEdge(1, 3, 0, 'W', 'door_closed');
  b.setEdge(1, 4, 0, 'W', 'door_open');
  b.setEdge(6, 3, 0, 'E', 'door_open');
  b.setEdge(6, 4, 0, 'E', 'door_closed');
  b.setEdge(2, 1, 0, 'N', 'window');
  b.setEdge(5, 6, 0, 'S', 'window');
  b.setEdge(1, 2, 0, 'W', 'window');
  b.setEdge(6, 5, 0, 'E', 'window');

  // Tight CQB surgical bay cover
  b.setEdge(2, 2, 0, 'S', 'high_cover');
  b.setEdge(5, 2, 0, 'S', 'low_cover');
  b.setEdge(2, 5, 0, 'N', 'low_cover');
  b.setEdge(5, 5, 0, 'N', 'high_cover');

  // 2F Surgery & Research Deck
  b.fillFloor(1, 1, 6, 6, 1, 'tile', 'Surgical Deck');
  b.setVoid(3, 4, 1);
  b.setVoid(4, 4, 1);
  b.setVoid(1, 5, 1);
  b.setVoid(6, 2, 1);

  b.encloseRect(1, 1, 6, 6, 1, 'wall');
  b.setEdge(1, 5, 1, 'W', 'open');
  b.setEdge(1, 5, 1, 'S', 'open');
  b.setEdge(1, 5, 1, 'E', 'low_cover');
  b.setEdge(1, 5, 1, 'N', 'open');
  b.setEdge(6, 2, 1, 'E', 'open');
  b.setEdge(6, 2, 1, 'N', 'open');
  b.setEdge(6, 2, 1, 'W', 'low_cover');
  b.setEdge(6, 2, 1, 'S', 'open');

  b.setEdge(2, 1, 1, 'N', 'window');
  b.setEdge(5, 1, 1, 'N', 'window');
  b.setEdge(2, 6, 1, 'S', 'window');
  b.setEdge(5, 6, 1, 'S', 'window');
  b.setEdge(1, 3, 1, 'W', 'window');
  b.setEdge(6, 4, 1, 'E', 'window');

  // North research room & locked vault
  b.setTile(3, 1, 1, { roomLabel: 'Quarantine Lab' });
  b.setTile(4, 1, 1, { roomLabel: 'Quarantine Lab' });
  b.setTile(5, 1, 1, { roomLabel: 'Quarantine Lab' });
  b.setTile(6, 1, 1, { roomLabel: 'Narcotics Vault' });
  b.setEdge(5, 1, 1, 'E', 'door_locked');
  b.setEdge(6, 1, 1, 'S', 'wall');
  b.setEdge(2, 2, 1, 'S', 'door_closed');
  b.setEdge(5, 2, 1, 'S', 'door_closed');
  b.setEdge(3, 2, 1, 'S', 'low_cover');
  b.setEdge(4, 2, 1, 'S', 'low_cover');
  b.setEdge(3, 5, 1, 'N', 'low_cover');
  b.setEdge(4, 5, 1, 'N', 'low_cover');

  b.addStairs({ x: 1, y: 5, z: 0 }, { x: 1, y: 4, z: 1 });
  b.addStairs({ x: 6, y: 2, z: 0 }, { x: 6, y: 3, z: 1 });

  return b.build({
    id: 'clinic_central_surgery',
    name: 'Surgical Wing',
    kind: 'office',
    intelAnchor: { x: 3, y: 1, z: 1 },
    bossAnchor: { x: 4, y: 2, z: 1 },
    containerAnchors: [
      {
        localPos: { x: 3, y: 1, z: 1 },
        kind: 'intel_desk',
        label: 'Bio-Containment Locker',
        lootTier: 4,
        guaranteedItemDefIds: ['val_bio_sample'],
      },
      {
        localPos: { x: 6, y: 1, z: 1 },
        kind: 'safe',
        label: 'Narcotics Safe',
        lootTier: 4,
        requiresKey: true,
      },
      { localPos: { x: 5, y: 6, z: 1 }, kind: 'medcase', label: 'Trauma Case', lootTier: 3 },
      { localPos: { x: 2, y: 1, z: 0 }, kind: 'medcase', label: 'ER Medcase', lootTier: 3 },
      { localPos: { x: 5, y: 5, z: 0 }, kind: 'crate', label: 'Surgical Crate', lootTier: 3 },
    ],
    lockedDoorAnchors: [
      {
        localPos: { x: 5, y: 1, z: 1 },
        dir: 'E',
        keyDefId: 'key_clinic_lab',
        label: 'Narcotics Vault Door',
      },
    ],
    patrolAnchors: [
      {
        localPos: { x: 4, y: 2, z: 1 },
        archetype: 'boss',
        isBoss: true,
        patrolWaypoints: [
          { x: 4, y: 2, z: 1 },
          { x: 3, y: 2, z: 1 },
        ],
      },
      {
        localPos: { x: 2, y: 4, z: 1 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 2, y: 4, z: 1 },
          { x: 2, y: 3, z: 1 },
        ],
      },
      {
        localPos: { x: 5, y: 4, z: 1 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 5, y: 4, z: 1 },
          { x: 5, y: 3, z: 1 },
        ],
      },
      {
        localPos: { x: 4, y: 3, z: 0 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 4, y: 3, z: 0 },
          { x: 3, y: 4, z: 0 },
        ],
      },
    ],
    tags: ['landmark', 'central', 'clinic', 'two_story'],
  });
}

function buildClinicTriage(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'asphalt');
  b.fillFloor(1, 1, 2, 2, 0, 'tile', 'Triage Tent');
  b.encloseRect(1, 1, 2, 2, 0, 'wall');
  b.setEdge(2, 2, 0, 'E', 'door_open');
  b.setEdge(1, 2, 0, 'S', 'window');
  b.setEdge(5, 5, 0, 'N', 'low_cover');
  b.setEdge(6, 5, 0, 'N', 'low_cover');
  b.setEdge(5, 1, 0, 'S', 'high_cover');

  return b.build({
    id: 'clinic_perim_triage',
    name: 'Triage Post',
    kind: 'yard',
    switchAnchor: { x: 6, y: 6, z: 0 },
    spawnAnchors: [
      { x: 5, y: 1, z: 0 },
      { x: 6, y: 1, z: 0 },
      { x: 5, y: 2, z: 0 },
      { x: 6, y: 2, z: 0 },
    ],
    containerAnchors: [
      { localPos: { x: 1, y: 1, z: 0 }, kind: 'medcase', label: 'Triage Medcase', lootTier: 3 },
      { localPos: { x: 1, y: 6, z: 0 }, kind: 'crate', label: 'Field Crate', lootTier: 2 },
    ],
    patrolAnchors: [
      {
        localPos: { x: 2, y: 5, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 2, y: 5, z: 0 },
          { x: 2, y: 6, z: 0 },
        ],
      },
      {
        localPos: { x: 5, y: 6, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 5, y: 6, z: 0 },
          { x: 6, y: 5, z: 0 },
        ],
      },
    ],
    tags: ['perimeter', 'clinic', 'medical'],
  });
}

function buildClinicMorgue(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'asphalt');
  b.fillFloor(5, 1, 6, 2, 0, 'concrete', 'Morgue Cold Room');
  b.encloseRect(5, 1, 6, 2, 0, 'wall');
  b.setEdge(5, 2, 0, 'W', 'door_closed');
  b.setEdge(6, 2, 0, 'S', 'window');
  b.setEdge(1, 5, 0, 'E', 'low_cover');
  b.setEdge(2, 6, 0, 'N', 'high_cover');
  b.setEdge(5, 6, 0, 'N', 'low_cover');

  return b.build({
    id: 'clinic_perim_morgue',
    name: 'Morgue Annex',
    kind: 'yard',
    switchAnchor: { x: 1, y: 6, z: 0 },
    spawnAnchors: [
      { x: 1, y: 1, z: 0 },
      { x: 2, y: 1, z: 0 },
      { x: 1, y: 2, z: 0 },
      { x: 2, y: 2, z: 0 },
    ],
    containerAnchors: [
      { localPos: { x: 6, y: 1, z: 0 }, kind: 'safe', label: 'Evidence Safe', lootTier: 3 },
      { localPos: { x: 1, y: 5, z: 0 }, kind: 'medcase', label: 'Autopsy Kit', lootTier: 2 },
    ],
    patrolAnchors: [
      {
        localPos: { x: 2, y: 5, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 2, y: 5, z: 0 },
          { x: 1, y: 6, z: 0 },
        ],
      },
      {
        localPos: { x: 6, y: 5, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 6, y: 5, z: 0 },
          { x: 5, y: 5, z: 0 },
        ],
      },
    ],
    tags: ['perimeter', 'clinic', 'power'],
  });
}

function buildClinicPharmacy(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'asphalt');
  b.fillFloor(5, 5, 6, 6, 0, 'tile', 'Dispensary');
  b.encloseRect(5, 5, 6, 6, 0, 'wall');
  b.setEdge(5, 5, 0, 'W', 'door_closed');
  b.setEdge(6, 5, 0, 'N', 'window');
  b.setEdge(1, 2, 0, 'S', 'low_cover');
  b.setEdge(2, 1, 0, 'E', 'low_cover');
  b.setEdge(1, 6, 0, 'N', 'high_cover');

  return b.build({
    id: 'clinic_perim_pharmacy',
    name: 'Field Pharmacy',
    kind: 'warehouse',
    spawnAnchors: [
      { x: 1, y: 1, z: 0 },
      { x: 2, y: 1, z: 0 },
      { x: 1, y: 2, z: 0 },
      { x: 2, y: 2, z: 0 },
    ],
    containerAnchors: [
      { localPos: { x: 6, y: 6, z: 0 }, kind: 'medcase', label: 'Pharmacy Case', lootTier: 3 },
      { localPos: { x: 5, y: 5, z: 0 }, kind: 'crate', label: 'Supply Crate', lootTier: 3 },
      { localPos: { x: 1, y: 5, z: 0 }, kind: 'crate', label: 'Delivery Crate', lootTier: 2 },
    ],
    patrolAnchors: [
      {
        localPos: { x: 2, y: 5, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 2, y: 5, z: 0 },
          { x: 2, y: 6, z: 0 },
        ],
      },
      {
        localPos: { x: 5, y: 2, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 5, y: 2, z: 0 },
          { x: 6, y: 1, z: 0 },
        ],
      },
    ],
    tags: ['perimeter', 'clinic', 'medical'],
  });
}

function buildBunkerCommand(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'concrete');
  b.fillFloor(1, 1, 6, 6, 0, 'concrete', 'Command Level 1');
  b.fillFloor(3, 3, 4, 4, 0, 'metal', 'Blast Core');

  b.encloseRect(1, 1, 6, 6, 0, 'wall');
  b.setEdge(3, 1, 0, 'N', 'door_open');
  b.setEdge(4, 1, 0, 'N', 'door_closed');
  b.setEdge(3, 6, 0, 'S', 'door_closed');
  b.setEdge(4, 6, 0, 'S', 'door_open');
  b.setEdge(1, 3, 0, 'W', 'door_open');
  b.setEdge(1, 4, 0, 'W', 'door_closed');
  b.setEdge(6, 3, 0, 'E', 'door_closed');
  b.setEdge(6, 4, 0, 'E', 'door_open');

  // Heavy blast partitions on 1F
  b.setEdge(2, 2, 0, 'E', 'high_cover');
  b.setEdge(5, 2, 0, 'W', 'high_cover');
  b.setEdge(2, 5, 0, 'E', 'low_cover');
  b.setEdge(5, 5, 0, 'W', 'low_cover');
  b.setEdge(3, 3, 0, 'N', 'low_cover');
  b.setEdge(4, 4, 0, 'S', 'low_cover');

  // 2F Armored Command Deck
  b.fillFloor(1, 1, 6, 6, 1, 'metal', 'Command Catwalk');
  b.setVoid(3, 3, 1);
  b.setVoid(4, 3, 1);
  b.setVoid(3, 4, 1);
  b.setVoid(4, 4, 1);
  b.setVoid(1, 2, 1);
  b.setVoid(6, 5, 1);

  b.encloseRect(1, 1, 6, 6, 1, 'wall');
  b.setEdge(1, 2, 1, 'W', 'open');
  b.setEdge(1, 2, 1, 'N', 'open');
  b.setEdge(1, 2, 1, 'S', 'open');
  b.setEdge(1, 2, 1, 'E', 'low_cover');
  b.setEdge(6, 5, 1, 'E', 'open');
  b.setEdge(6, 5, 1, 'S', 'open');
  b.setEdge(6, 5, 1, 'N', 'open');
  b.setEdge(6, 5, 1, 'W', 'low_cover');

  // Overlook firing slits
  b.setEdge(2, 1, 1, 'N', 'window');
  b.setEdge(4, 1, 1, 'N', 'window');
  b.setEdge(2, 6, 1, 'S', 'window');
  b.setEdge(5, 6, 1, 'S', 'window');
  b.setEdge(1, 4, 1, 'W', 'window');
  b.setEdge(6, 3, 1, 'E', 'window');

  // Atrium railings
  b.setEdge(3, 2, 1, 'S', 'low_cover');
  b.setEdge(4, 2, 1, 'S', 'low_cover');
  b.setEdge(3, 5, 1, 'N', 'low_cover');
  b.setEdge(4, 5, 1, 'N', 'low_cover');
  b.setEdge(2, 3, 1, 'E', 'low_cover');
  b.setEdge(2, 4, 1, 'E', 'low_cover');
  b.setEdge(5, 3, 1, 'W', 'low_cover');
  b.setEdge(5, 4, 1, 'W', 'low_cover');

  // Sealed 2-tile Armory Vault behind locked blast door
  b.setTile(3, 1, 1, { roomLabel: 'Command Core' });
  b.setTile(4, 1, 1, { roomLabel: 'Command Core' });
  b.setTile(5, 1, 1, { roomLabel: 'Command Core' });
  b.setTile(6, 1, 1, { roomLabel: 'Bunker Armory Vault' });
  b.setTile(6, 2, 1, { roomLabel: 'Bunker Armory Vault' });
  b.setEdge(5, 1, 1, 'E', 'door_locked');
  b.setEdge(5, 2, 1, 'E', 'wall');
  b.setEdge(6, 2, 1, 'S', 'wall');

  b.addStairs({ x: 1, y: 2, z: 0 }, { x: 1, y: 1, z: 1 });
  b.addStairs({ x: 6, y: 5, z: 0 }, { x: 6, y: 6, z: 1 });

  return b.build({
    id: 'bunker_central_command',
    name: 'Bunker Command Core',
    kind: 'office',
    intelAnchor: { x: 4, y: 1, z: 1 },
    bossAnchor: { x: 3, y: 1, z: 1 },
    containerAnchors: [
      {
        localPos: { x: 4, y: 1, z: 1 },
        kind: 'intel_desk',
        label: 'Command Core Server',
        lootTier: 4,
        guaranteedItemDefIds: ['val_encrypted_drive'],
      },
      {
        localPos: { x: 6, y: 1, z: 1 },
        kind: 'safe',
        label: 'Bunker Vault Safe',
        lootTier: 4,
        requiresKey: true,
      },
      {
        localPos: { x: 6, y: 2, z: 1 },
        kind: 'crate',
        label: 'Armory Weapon Crate',
        lootTier: 4,
        requiresKey: true,
      },
      { localPos: { x: 2, y: 6, z: 1 }, kind: 'medcase', label: 'Bunker Trauma Case', lootTier: 3 },
      { localPos: { x: 1, y: 6, z: 0 }, kind: 'crate', label: 'Blast Door Crate', lootTier: 3 },
      { localPos: { x: 6, y: 1, z: 0 }, kind: 'crate', label: 'Ordnance Crate', lootTier: 3 },
    ],
    lockedDoorAnchors: [
      {
        localPos: { x: 5, y: 1, z: 1 },
        dir: 'E',
        keyDefId: 'key_bunker_armory',
        label: 'Bunker Armory Door',
      },
    ],
    patrolAnchors: [
      {
        localPos: { x: 3, y: 1, z: 1 },
        archetype: 'boss',
        isBoss: true,
        patrolWaypoints: [
          { x: 3, y: 1, z: 1 },
          { x: 5, y: 1, z: 1 },
        ],
      },
      {
        localPos: { x: 2, y: 3, z: 1 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 2, y: 3, z: 1 },
          { x: 2, y: 5, z: 1 },
        ],
      },
      {
        localPos: { x: 5, y: 3, z: 1 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 5, y: 3, z: 1 },
          { x: 5, y: 5, z: 1 },
        ],
      },
      {
        localPos: { x: 3, y: 5, z: 0 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 3, y: 5, z: 0 },
          { x: 4, y: 5, z: 0 },
        ],
      },
      {
        localPos: { x: 4, y: 2, z: 0 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 4, y: 2, z: 0 },
          { x: 3, y: 2, z: 0 },
        ],
      },
    ],
    tags: ['landmark', 'central', 'bunker', 'two_story'],
  });
}

function buildBunkerReactor(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'concrete');
  b.fillFloor(1, 1, 6, 6, 0, 'metal', 'Reactor Bay');

  b.encloseRect(1, 1, 6, 6, 0, 'wall');
  b.setEdge(3, 1, 0, 'N', 'door_closed');
  b.setEdge(4, 1, 0, 'N', 'door_open');
  b.setEdge(3, 6, 0, 'S', 'door_open');
  b.setEdge(4, 6, 0, 'S', 'door_closed');
  b.setEdge(1, 3, 0, 'W', 'door_closed');
  b.setEdge(1, 4, 0, 'W', 'door_open');
  b.setEdge(6, 3, 0, 'E', 'door_open');
  b.setEdge(6, 4, 0, 'E', 'door_closed');

  // Reactor shielding cover blocks
  b.setEdge(2, 2, 0, 'S', 'high_cover');
  b.setEdge(5, 2, 0, 'S', 'high_cover');
  b.setEdge(2, 5, 0, 'N', 'low_cover');
  b.setEdge(5, 5, 0, 'N', 'low_cover');

  // 2F Reactor Catwalk
  b.fillFloor(1, 1, 6, 6, 1, 'metal', 'Reactor Catwalk');
  b.setVoid(3, 3, 1);
  b.setVoid(4, 3, 1);
  b.setVoid(3, 4, 1);
  b.setVoid(4, 4, 1);
  b.setVoid(1, 5, 1);
  b.setVoid(6, 5, 1);

  b.encloseRect(1, 1, 6, 6, 1, 'wall');
  b.setEdge(1, 5, 1, 'W', 'open');
  b.setEdge(1, 5, 1, 'S', 'open');
  b.setEdge(1, 5, 1, 'N', 'open');
  b.setEdge(1, 5, 1, 'E', 'low_cover');
  b.setEdge(6, 5, 1, 'E', 'open');
  b.setEdge(6, 5, 1, 'S', 'open');
  b.setEdge(6, 5, 1, 'N', 'open');
  b.setEdge(6, 5, 1, 'W', 'low_cover');

  // Overlook railings
  b.setEdge(3, 2, 1, 'S', 'low_cover');
  b.setEdge(4, 2, 1, 'S', 'low_cover');
  b.setEdge(3, 5, 1, 'N', 'low_cover');
  b.setEdge(4, 5, 1, 'N', 'low_cover');
  b.setEdge(2, 3, 1, 'E', 'low_cover');
  b.setEdge(2, 4, 1, 'E', 'low_cover');
  b.setEdge(5, 3, 1, 'W', 'low_cover');
  b.setEdge(5, 4, 1, 'W', 'low_cover');

  // Firing slits
  b.setEdge(2, 1, 1, 'N', 'window');
  b.setEdge(5, 1, 1, 'N', 'window');
  b.setEdge(2, 6, 1, 'S', 'window');
  b.setEdge(5, 6, 1, 'S', 'window');

  // Sealed 2-tile Vault
  b.setTile(3, 1, 1, { roomLabel: 'Reactor Control' });
  b.setTile(4, 1, 1, { roomLabel: 'Reactor Control' });
  b.setTile(6, 1, 1, { roomLabel: 'Bunker Armory Vault' });
  b.setTile(6, 2, 1, { roomLabel: 'Bunker Armory Vault' });
  b.setEdge(5, 1, 1, 'E', 'door_locked');
  b.setEdge(5, 2, 1, 'E', 'wall');
  b.setEdge(6, 2, 1, 'S', 'wall');

  b.addStairs({ x: 1, y: 5, z: 0 }, { x: 1, y: 4, z: 1 });
  b.addStairs({ x: 6, y: 5, z: 0 }, { x: 6, y: 6, z: 1 });

  return b.build({
    id: 'bunker_central_reactor',
    name: 'Auxiliary Reactor Hall',
    kind: 'office',
    intelAnchor: { x: 3, y: 1, z: 1 },
    bossAnchor: { x: 4, y: 2, z: 1 },
    containerAnchors: [
      {
        localPos: { x: 3, y: 1, z: 1 },
        kind: 'intel_desk',
        label: 'Reactor Core Terminal',
        lootTier: 4,
        guaranteedItemDefIds: ['val_encrypted_drive'],
      },
      {
        localPos: { x: 6, y: 1, z: 1 },
        kind: 'safe',
        label: 'Reactor Vault Safe',
        lootTier: 4,
        requiresKey: true,
      },
      {
        localPos: { x: 6, y: 2, z: 1 },
        kind: 'crate',
        label: 'Reactor Armory Crate',
        lootTier: 4,
        requiresKey: true,
      },
      { localPos: { x: 2, y: 6, z: 1 }, kind: 'medcase', label: 'Radiation Medcase', lootTier: 3 },
      { localPos: { x: 2, y: 1, z: 0 }, kind: 'crate', label: 'Coolant Crate', lootTier: 3 },
      { localPos: { x: 5, y: 6, z: 0 }, kind: 'crate', label: 'Maintenance Crate', lootTier: 3 },
    ],
    lockedDoorAnchors: [
      {
        localPos: { x: 5, y: 1, z: 1 },
        dir: 'E',
        keyDefId: 'key_bunker_armory',
        label: 'Reactor Vault Door',
      },
    ],
    patrolAnchors: [
      {
        localPos: { x: 4, y: 2, z: 1 },
        archetype: 'boss',
        isBoss: true,
        patrolWaypoints: [
          { x: 4, y: 2, z: 1 },
          { x: 3, y: 2, z: 1 },
        ],
      },
      {
        localPos: { x: 2, y: 4, z: 1 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 2, y: 4, z: 1 },
          { x: 2, y: 3, z: 1 },
        ],
      },
      {
        localPos: { x: 5, y: 4, z: 1 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 5, y: 4, z: 1 },
          { x: 5, y: 3, z: 1 },
        ],
      },
      {
        localPos: { x: 2, y: 2, z: 0 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 2, y: 2, z: 0 },
          { x: 3, y: 2, z: 0 },
        ],
      },
      {
        localPos: { x: 5, y: 5, z: 0 },
        archetype: 'raider',
        patrolWaypoints: [
          { x: 5, y: 5, z: 0 },
          { x: 4, y: 5, z: 0 },
        ],
      },
    ],
    tags: ['landmark', 'central', 'bunker', 'two_story'],
  });
}

function buildBunkerBarracks(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'concrete');
  b.fillFloor(1, 1, 2, 2, 0, 'concrete', 'Bunker Bunks');
  b.encloseRect(1, 1, 2, 2, 0, 'wall');
  b.setEdge(2, 1, 0, 'E', 'door_open');
  b.setEdge(1, 2, 0, 'S', 'door_closed');
  b.setEdge(5, 2, 0, 'S', 'high_cover');
  b.setEdge(6, 5, 0, 'N', 'low_cover');
  b.setEdge(5, 5, 0, 'W', 'low_cover');

  return b.build({
    id: 'bunker_perim_barracks',
    name: 'Sub-Level Barracks',
    kind: 'yard',
    spawnAnchors: [
      { x: 5, y: 5, z: 0 },
      { x: 6, y: 5, z: 0 },
      { x: 5, y: 6, z: 0 },
      { x: 6, y: 6, z: 0 },
    ],
    switchAnchor: { x: 1, y: 6, z: 0 },
    containerAnchors: [
      { localPos: { x: 1, y: 1, z: 0 }, kind: 'crate', label: 'Footlocker Crate', lootTier: 3 },
      { localPos: { x: 2, y: 2, z: 0 }, kind: 'medcase', label: 'Barracks Medcase', lootTier: 3 },
      { localPos: { x: 6, y: 1, z: 0 }, kind: 'crate', label: 'Supply Pallet', lootTier: 2 },
    ],
    patrolAnchors: [
      {
        localPos: { x: 5, y: 2, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 5, y: 2, z: 0 },
          { x: 6, y: 2, z: 0 },
        ],
      },
      {
        localPos: { x: 2, y: 5, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 2, y: 5, z: 0 },
          { x: 2, y: 6, z: 0 },
        ],
      },
    ],
    tags: ['perimeter', 'bunker', 'power'],
  });
}

function buildBunkerArmoryHall(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'concrete');
  b.fillFloor(5, 5, 6, 6, 0, 'metal', 'Armory Alcove');
  b.encloseRect(5, 5, 6, 6, 0, 'wall');
  b.setEdge(5, 5, 0, 'W', 'door_closed');
  b.setEdge(6, 5, 0, 'N', 'door_open');
  b.setEdge(1, 2, 0, 'S', 'low_cover');
  b.setEdge(2, 1, 0, 'E', 'high_cover');
  b.setEdge(2, 5, 0, 'E', 'low_cover');

  return b.build({
    id: 'bunker_perim_armory_hall',
    name: 'Armory Hallway',
    kind: 'warehouse',
    spawnAnchors: [
      { x: 1, y: 1, z: 0 },
      { x: 2, y: 1, z: 0 },
      { x: 1, y: 2, z: 0 },
      { x: 2, y: 2, z: 0 },
    ],
    containerAnchors: [
      { localPos: { x: 6, y: 6, z: 0 }, kind: 'safe', label: 'Duty Safe', lootTier: 4 },
      { localPos: { x: 5, y: 6, z: 0 }, kind: 'crate', label: 'Ammo Crate', lootTier: 3 },
      { localPos: { x: 1, y: 6, z: 0 }, kind: 'crate', label: 'Staging Crate', lootTier: 2 },
    ],
    patrolAnchors: [
      {
        localPos: { x: 5, y: 2, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 5, y: 2, z: 0 },
          { x: 6, y: 1, z: 0 },
        ],
      },
      {
        localPos: { x: 2, y: 5, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 2, y: 5, z: 0 },
          { x: 1, y: 5, z: 0 },
        ],
      },
    ],
    tags: ['perimeter', 'bunker', 'loot'],
  });
}

function buildBunkerGenerator(): ChunkDef {
  const b = createChunkBuilder();
  paintCrossroadApron(b, 'concrete');
  b.fillFloor(1, 5, 2, 6, 0, 'metal', 'Turbine Shed');
  b.encloseRect(1, 5, 2, 6, 0, 'wall');
  b.setEdge(2, 5, 0, 'E', 'door_open');
  b.setEdge(1, 5, 0, 'N', 'door_closed');
  b.setEdge(5, 2, 0, 'W', 'low_cover');
  b.setEdge(6, 2, 0, 'S', 'high_cover');
  b.setEdge(2, 2, 0, 'S', 'low_cover');

  return b.build({
    id: 'bunker_perim_generator',
    name: 'Generator Room',
    kind: 'power',
    spawnAnchors: [
      { x: 5, y: 1, z: 0 },
      { x: 6, y: 1, z: 0 },
      { x: 5, y: 2, z: 0 },
      { x: 6, y: 2, z: 0 },
    ],
    switchAnchor: { x: 2, y: 6, z: 0 },
    containerAnchors: [
      { localPos: { x: 1, y: 6, z: 0 }, kind: 'crate', label: 'Turbine Crate', lootTier: 3 },
      { localPos: { x: 5, y: 6, z: 0 }, kind: 'crate', label: 'Parts Crate', lootTier: 2 },
      { localPos: { x: 1, y: 1, z: 0 }, kind: 'medcase', label: 'Safety Kit', lootTier: 2 },
    ],
    patrolAnchors: [
      {
        localPos: { x: 6, y: 5, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 6, y: 5, z: 0 },
          { x: 5, y: 5, z: 0 },
        ],
      },
      {
        localPos: { x: 2, y: 1, z: 0 },
        archetype: 'scav',
        patrolWaypoints: [
          { x: 2, y: 1, z: 0 },
          { x: 2, y: 2, z: 0 },
        ],
      },
    ],
    tags: ['perimeter', 'bunker', 'power'],
  });
}

export const CENTRAL_CHUNKS: readonly ChunkDef[] = Object.freeze([
  buildWarehouseOffice(),
  buildCheckpointAdmin(),
  buildSecurityDepot(),
]);

export const PERIMETER_CHUNKS: readonly ChunkDef[] = Object.freeze([
  buildMotorPool(),
  buildGuardhouse(),
  buildLoadingDock(),
  buildFuelYard(),
  buildBarracks(),
  buildSandbagYard(),
  buildRailCrossing(),
  buildStorageShed(),
]);

export const CLINIC_CENTRAL_CHUNKS: readonly ChunkDef[] = Object.freeze([
  buildClinicBioLab(),
  buildClinicSurgery(),
]);

export const CLINIC_PERIMETER_CHUNKS: readonly ChunkDef[] = Object.freeze([
  buildClinicTriage(),
  buildClinicMorgue(),
  buildClinicPharmacy(),
  buildGuardhouse(),
  buildBarracks(),
  buildSandbagYard(),
  buildRailCrossing(),
  buildStorageShed(),
]);

export const BUNKER_CENTRAL_CHUNKS: readonly ChunkDef[] = Object.freeze([
  buildBunkerCommand(),
  buildBunkerReactor(),
]);

export const BUNKER_PERIMETER_CHUNKS: readonly ChunkDef[] = Object.freeze([
  buildBunkerBarracks(),
  buildBunkerArmoryHall(),
  buildBunkerGenerator(),
  buildGuardhouse(),
  buildBarracks(),
  buildSandbagYard(),
  buildStorageShed(),
  buildMotorPool(),
]);

export const ALL_CHUNKS: readonly ChunkDef[] = Object.freeze([
  ...CENTRAL_CHUNKS,
  ...PERIMETER_CHUNKS,
  ...CLINIC_CENTRAL_CHUNKS,
  buildClinicTriage(),
  buildClinicMorgue(),
  buildClinicPharmacy(),
  ...BUNKER_CENTRAL_CHUNKS,
  buildBunkerBarracks(),
  buildBunkerArmoryHall(),
  buildBunkerGenerator(),
]);
