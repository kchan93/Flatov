import type { EdgeDir, EntityId, FloorIndex, ItemDefId, RaidZoneId, Vec3 } from './common';
import type { ItemInstance } from './items';
import type { EnemyArchetype } from './unit';

export const MACRO_GRID_SIZE = 5;
export const CHUNK_SIZE = 8;
export const MAP_WIDTH = MACRO_GRID_SIZE * CHUNK_SIZE;
export const MAP_HEIGHT = MACRO_GRID_SIZE * CHUNK_SIZE;
export const MAP_FLOORS = 2;

export type EdgeFeature =
  | 'open'
  | 'low_cover'
  | 'high_cover'
  | 'wall'
  | 'window'
  | 'door_closed'
  | 'door_locked'
  | 'door_open'
  | 'door_breached';

export type TileSurface =
  | 'asphalt'
  | 'concrete'
  | 'wood'
  | 'tile'
  | 'grass'
  | 'dirt'
  | 'metal'
  | 'void';

export interface Tile {
  pos: Vec3;
  walkable: boolean;
  hasFloor: boolean;
  surface: TileSurface;
  edges: Record<EdgeDir, EdgeFeature>;
  stairTo?: Vec3;
  chunkId?: string;
  roomLabel?: string;
}

/**
 * 3D tile grid indexed strictly as `tiles[z][y][x]`.
 */
export interface MapGrid {
  width: number;
  height: number;
  floors: number;
  tiles: Tile[][][];
}

export type ContainerKind =
  | 'crate'
  | 'medcase'
  | 'safe'
  | 'intel_desk'
  | 'corpse'
  | 'ground_drop';

export interface LootContainer {
  id: EntityId;
  pos: Vec3;
  kind: ContainerKind;
  label: string;
  searched: boolean;
  items: ItemInstance[];
  ownerOperatorId?: EntityId;
}

export type ExtractStatus = 'OPEN' | 'LOCKED';
export type ExtractKind = 'always' | 'conditional';

export interface ExtractZone {
  id: EntityId;
  name: string;
  tiles: Vec3[];
  status: ExtractStatus;
  kind: ExtractKind;
}

export interface PowerSwitch {
  id: EntityId;
  pos: Vec3;
  activated: boolean;
  label?: string;
}

export type FogState = 'UNEXPLORED' | 'SHROUDED' | 'VISIBLE';

export type CoverLevel = 'NONE' | 'HALF' | 'FULL';

export type ChunkKind =
  | 'spawn'
  | 'yard'
  | 'warehouse'
  | 'office'
  | 'power'
  | 'extract'
  | 'road';

export interface ChunkTileOverride {
  localPos: Vec3;
  walkable?: boolean;
  hasFloor?: boolean;
  surface?: TileSurface;
  stairToLocal?: Vec3;
  roomLabel?: string;
}

export interface ChunkEdgeOverride {
  localX: number;
  localY: number;
  z: FloorIndex;
  dir: EdgeDir;
  feature: EdgeFeature;
}

export interface LockedDoorRecord {
  pos: Vec3;
  dir: EdgeDir;
  keyDefId: ItemDefId;
  label: string;
}

export interface ChunkLockedDoorAnchor {
  localPos: Vec3;
  dir: EdgeDir;
  keyDefId: ItemDefId;
  label: string;
}

export interface ChunkContainerAnchor {
  localPos: Vec3;
  kind: ContainerKind;
  label: string;
  lootTier?: 1 | 2 | 3 | 4;
  guaranteedItemDefIds?: ItemDefId[];
  requiresKey?: boolean;
}

export interface ChunkExtractAnchor {
  localTiles: Vec3[];
  name: string;
  kind: ExtractKind;
}

export interface ChunkPatrolAnchor {
  localPos: Vec3;
  archetype: EnemyArchetype;
  patrolWaypoints?: Vec3[];
  isBoss?: boolean;
}

/**
 * Reusable 8x8x2 modular map chunk definition used by deterministic map assembly.
 */
export interface ChunkDef {
  id: string;
  name: string;
  kind: ChunkKind;
  width: number;
  height: number;
  floors: number;
  tiles?: ChunkTileOverride[];
  edges?: ChunkEdgeOverride[];
  spawnAnchors?: Vec3[];
  extractAnchors?: ChunkExtractAnchor[];
  switchAnchor?: Vec3;
  intelAnchor?: Vec3;
  containerAnchors?: ChunkContainerAnchor[];
  lockedDoorAnchors?: ChunkLockedDoorAnchor[];
  patrolAnchors?: ChunkPatrolAnchor[];
  bossAnchor?: Vec3;
  tags?: string[];
}

export type ChunkSlotRole = 'central' | 'perimeter';

export interface CustomChunkEntry {
  chunk: ChunkDef;
  zones: RaidZoneId[];
  role: ChunkSlotRole;
  enabled: boolean;
}

export interface GenerateRaidMapOptions {
  customChunks?: readonly CustomChunkEntry[];
  forceIncludeChunkId?: string;
}
