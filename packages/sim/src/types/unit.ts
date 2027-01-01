import type { EntityId, Grams, ItemDefId, ItemInstanceId, Vec2, Vec3 } from './common';
import type { ItemInstance } from './items';

export type LimbZone = 'HEAD' | 'THORAX' | 'ARMS' | 'LEGS';

export const LIMB_ZONES: readonly LimbZone[] = ['HEAD', 'THORAX', 'ARMS', 'LEGS'] as const;

export const OVERWATCH_CONE_HALF_ANGLE_DEG = 45;

export interface LimbState {
  hp: number;
  maxHp: number;
  bleeding: boolean;
  fractured: boolean;
  blacked: boolean;
}

export type OperatorRole = 'pointman' | 'rifleman' | 'marksman' | 'medic';

export type FireMode = 'SNAP' | 'AIMED' | 'BURST';

export interface OverwatchState {
  reservedAp: number;
  facing: Vec2;
  /** Half-angle of the overwatch vision cone in degrees (default 45 => 90-degree cone). */
  coneHalfAngleDeg: number;
  active: boolean;
}

export type UnitStatus = 'ACTIVE' | 'EXTRACTED' | 'KIA' | 'MIA';

export type EnemyArchetype = 'scav' | 'raider' | 'boss';

export type EnemyTacticalRole = 'standard' | 'cqb' | 'sniper' | 'heavy';

export type AiState = 'PATROL' | 'INVESTIGATING' | 'COMBAT';

export type PerkId =
  | 'perk_tactical_stride'
  | 'perk_deadeye'
  | 'perk_ghost_step'
  | 'perk_sleight_of_hand'
  | 'perk_mule_frame'
  | 'perk_iron_nerves'
  | 'perk_quickdraw'
  | 'perk_armor_piercer';

export interface Loadout {
  weapon: ItemInstance | null;
  helmet: ItemInstance | null;
  vest: ItemInstance | null;
  rig: ItemInstance | null;
  backpack: ItemInstance | null;
  meds: ItemInstance[];
  ammoPool: ItemInstance[];
  rigMags: ItemInstance[];
  throwables?: ItemInstance[];
  keys?: ItemInstance[];
}

export interface BaseUnitState {
  id: EntityId;
  name: string;
  pos: Vec3;
  limbs: Record<LimbZone, LimbState>;
  analgesiaTurns: number;
  staggeredApPenalty: number;
  maxAp: number;
  ap: number;
  visionRange: number;
  carryCapacityG: Grams;
  xp: number;
  level: number;
  perks?: PerkId[];
  pendingRaidXp: number;
  pendingCombatXp: number;
  loadout: Loadout;
  overwatch: OverwatchState;
  facing: Vec2;
  extractHoldTurns: number;
  extractZoneId?: EntityId;
  status: UnitStatus;
  activeAmmoDefId?: ItemDefId;
  activeMagItemId?: ItemInstanceId;
  kills?: number;
  suppressionPoints?: number;
  suppressedTurns?: number;
}

export interface OperatorState extends BaseUnitState {
  role: OperatorRole;
  aiState?: undefined;
  patrolWaypoints?: undefined;
  investigateTarget?: undefined;
  archetype?: undefined;
  isBoss?: undefined;
}

export interface EnemyState extends BaseUnitState {
  role?: OperatorRole;
  archetype: EnemyArchetype;
  tacticalRole?: EnemyTacticalRole;
  isBoss: boolean;
  aiState: AiState;
  patrolWaypoints: Vec3[];
  patrolIndex?: number;
  investigateTarget?: Vec3;
  lastKnownTargetPos?: Vec3;
  xpReward?: number;
  accuracyBonusBp?: number;
}

export type UnitState = OperatorState | EnemyState;
