export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type EdgeDir = 'N' | 'E' | 'S' | 'W';

/** Basis points: 10000 bp = 100%, 100 bp = 1%. */
export type BasisPoints = number;

export type Grams = number;

export type Credits = number;

export type EntityId = string;

export type ItemInstanceId = string;

export type ItemDefId = string;

export type ReloadMode = 'magazines';

export type RaidZoneId = 'depot' | 'clinic' | 'bunker';

export const DEFAULT_RAID_ZONE_ID: RaidZoneId = 'depot';

export type ContractObjectiveKind =
  | 'recover_item'
  | 'eliminate_boss'
  | 'eliminate_enemies'
  | 'power_extract';

export type FloorIndex = 0 | 1;

export type CameraRot = 0 | 1 | 2 | 3;

export type Direction8 = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';

export const EDGE_DIRS: readonly EdgeDir[] = ['N', 'E', 'S', 'W'] as const;

export const OPPOSITE_EDGE: Record<EdgeDir, EdgeDir> = {
  N: 'S',
  E: 'W',
  S: 'N',
  W: 'E',
};

export const EDGE_DELTAS: Record<EdgeDir, Vec2> = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
};
