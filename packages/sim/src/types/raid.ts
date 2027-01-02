import type { RngState } from '../rng';
import type { EquipmentSlot, RaidSummary } from './campaign';
import type {
  BasisPoints,
  ContractObjectiveKind,
  EdgeDir,
  EntityId,
  ItemDefId,
  ItemInstanceId,
  RaidZoneId,
  ReloadMode,
  Vec2,
  Vec3,
} from './common';
import type { ItemInstance, ThrowableKind } from './items';
import type {
  CoverLevel,
  ExtractZone,
  FogState,
  LockedDoorRecord,
  LootContainer,
  MapGrid,
  PowerSwitch,
} from './map';
import type { AiState, EnemyState, FireMode, LimbZone, OperatorState } from './unit';

export interface RaidContractObjective {
  kind: ContractObjectiveKind;
  targetItemDefId?: ItemDefId;
  targetCount?: number;
  zoneId?: RaidZoneId;
}

export interface RaidRulesConfig {
  reloadMode: ReloadMode;
  maxTurns: number;
  holdExtractTurns: number;
  zoneId?: RaidZoneId;
  contractObjective?: RaidContractObjective;
}

export type TurnPhase = 'PLAYER_TURN' | 'ENEMY_TURN' | 'WORLD_TICK' | 'RAID_OVER';

export type NoiseKind =
  | 'gunshot'
  | 'suppressed_shot'
  | 'breach'
  | 'door'
  | 'sprint'
  | 'power_switch'
  | 'reload_drop'
  | 'explosion'
  | 'flashbang'
  | 'smoke';

export interface NoiseEventRecord {
  id: string;
  pos: Vec3;
  radius: number;
  turn: number;
  sourceUnitId?: EntityId;
  kind: NoiseKind;
}

export interface SmokeCloud {
  id: string;
  center: Vec3;
  tiles: Vec3[];
  turnsRemaining: number;
}

export interface RaidState {
  raidId: string;
  seed: string;
  zoneId?: RaidZoneId;
  rulesConfig: RaidRulesConfig;
  turn: number;
  phase: TurnPhase;
  rng: RngState;
  map: MapGrid;
  operators: OperatorState[];
  enemies: EnemyState[];
  containers: LootContainer[];
  extracts: ExtractZone[];
  powerSwitch: PowerSwitch;
  lockedDoors?: LockedDoorRecord[];
  /** Visibility state indexed as `fog[z][y][x]`. */
  fog: FogState[][][];
  /** Unified squad loot pool; every item tracks its live `carrierOperatorId`. */
  squadLoot: ItemInstance[];
  recentNoise: NoiseEventRecord[];
  smokeClouds?: SmokeCloud[];
  nextSmokeSeq?: number;
  activeOperatorId: EntityId | null;
  commandCount: number;
  nextItemSeq: number;
  nextNoiseSeq?: number;
  contractItemRecovered: boolean;
  raidOver: boolean;
  summary?: RaidSummary;
}

export type RaidCommand =
  | { type: 'SELECT_OPERATOR'; operatorId: EntityId }
  | { type: 'MOVE'; unitId: EntityId; path: Vec3[]; sprint: boolean }
  | { type: 'TOGGLE_DOOR'; unitId: EntityId; pos: Vec3; dir: EdgeDir }
  | { type: 'BREACH_DOOR'; unitId: EntityId; pos: Vec3; dir: EdgeDir }
  | { type: 'UNLOCK_DOOR'; unitId: EntityId; pos: Vec3; dir: EdgeDir }
  | { type: 'SHOOT'; unitId: EntityId; targetId: EntityId; mode: FireMode; targetLimb?: LimbZone }
  | { type: 'THROW_GRENADE'; unitId: EntityId; itemId: ItemInstanceId; targetPos: Vec3 }
  | { type: 'SET_OVERWATCH'; unitId: EntityId; facing: Vec2 }
  | { type: 'RELOAD_TACTICAL'; unitId: EntityId; magItemId?: ItemInstanceId }
  | { type: 'RELOAD_FAST_DROP'; unitId: EntityId; magItemId?: ItemInstanceId }
  | {
      type: 'PACK_MAG';
      unitId: EntityId;
      magItemId: ItemInstanceId;
      ammoDefId?: ItemDefId;
    }
  | {
      type: 'UNLOAD_MAG';
      unitId: EntityId;
      magItemId: ItemInstanceId;
    }
  | { type: 'SEARCH_CONTAINER'; unitId: EntityId; containerId: EntityId }
  | {
      type: 'TAKE_ITEM';
      unitId: EntityId;
      containerId: EntityId;
      itemId: ItemInstanceId;
      destination?: 'backpack' | 'rig';
    }
  | { type: 'DROP_ITEM'; unitId: EntityId; itemId: ItemInstanceId }
  | {
      type: 'EQUIP_RAID_ITEM';
      unitId: EntityId;
      slot: EquipmentSlot;
      itemId: ItemInstanceId;
      source: 'container' | 'backpack';
      containerId?: EntityId;
    }
  | {
      type: 'TRANSFER_RAID_ITEM';
      unitId: EntityId;
      itemId: ItemInstanceId;
      to: 'rig' | 'backpack';
    }
  | {
      type: 'REASSIGN_LOOT_CARRIER';
      itemId: ItemInstanceId;
      newCarrierOperatorId: EntityId;
    }
  | {
      type: 'USE_MED';
      unitId: EntityId;
      medItemId: ItemInstanceId;
      targetUnitId?: EntityId;
      targetLimb?: LimbZone;
    }
  | { type: 'ACTIVATE_POWER_SWITCH'; unitId: EntityId }
  | { type: 'END_RAID_EARLY'; outcome: 'extract' | 'mia' }
  | { type: 'END_TURN' };

export type RaidEvent =
  | { type: 'OPERATOR_SELECTED'; operatorId: EntityId }
  | {
      type: 'MOVE_STEP';
      unitId: EntityId;
      from: Vec3;
      to: Vec3;
      apCost: number;
      sprint: boolean;
    }
  | { type: 'STAIR_TRAVERSE'; unitId: EntityId; from: Vec3; to: Vec3 }
  | {
      type: 'DOOR_TOGGLED';
      unitId: EntityId;
      pos: Vec3;
      dir: EdgeDir;
      newState: 'door_open' | 'door_closed';
    }
  | {
      type: 'DOOR_BREACHED';
      unitId: EntityId;
      pos: Vec3;
      dir: EdgeDir;
      staggeredUnitIds: EntityId[];
    }
  | {
      type: 'DOOR_UNLOCKED';
      unitId: EntityId;
      pos: Vec3;
      dir: EdgeDir;
      keyItemId: ItemInstanceId;
      keyDefId: ItemDefId;
      chargesLeft: number;
      label: string;
    }
  | {
      type: 'UNIT_STAGGERED';
      unitId: EntityId;
      apPenalty: number;
      reason: string;
    }
  | {
      type: 'UNIT_SUPPRESSED';
      unitId: EntityId;
      turnsRemaining: number;
      suppressionPoints: number;
    }
  | {
      type: 'SHOT_FIRED';
      shooterId: EntityId;
      targetId: EntityId;
      weaponDefId: ItemDefId;
      ammoDefId: ItemDefId;
      mode: FireMode;
      rounds: number;
      pelletsPerShot?: number;
      noiseRadius: number;
      suppressed: boolean;
      targetLimb?: LimbZone;
    }
  | {
      type: 'SHOT_ROUND_RESULT';
      shooterId: EntityId;
      targetId: EntityId;
      roundIndex: number;
      shotIndex?: number;
      pelletIndex?: number;
      hit: boolean;
      roll: number;
      hitChanceBp: BasisPoints;
      coverLevel: CoverLevel;
      limb?: LimbZone;
      armorPenetrated?: boolean;
      armorClass?: number;
      armorDurabilityAfter?: number;
      fleshDamage: number;
      bluntDamage: number;
      bleedApplied: boolean;
      fractureApplied: boolean;
      limbBlacked: boolean;
      overflowDamage: number;
      targetKilled: boolean;
      targetHpAfter?: number;
    }
  | { type: 'OVERWATCH_SET'; unitId: EntityId; facing: Vec2; reservedAp: number }
  | { type: 'OVERWATCH_TRIGGERED'; unitId: EntityId; targetId: EntityId; mode: FireMode }
  | {
      type: 'RELOAD_TACTICAL_DONE';
      unitId: EntityId;
      newMagItemId: ItemInstanceId;
      oldMagItemId?: ItemInstanceId;
      loadedCount: number;
      apCost: number;
    }
  | {
      type: 'RELOAD_FAST_DROP_DONE';
      unitId: EntityId;
      newMagItemId: ItemInstanceId;
      droppedMagItemId?: ItemInstanceId;
      containerId?: EntityId;
      loadedCount: number;
      apCost: number;
    }
  | {
      type: 'MAG_PACKED';
      unitId: EntityId;
      magItemId: ItemInstanceId;
      ammoDefId: ItemDefId;
      roundsAdded: number;
      loadedCount: number;
      apCost: number;
    }
  | {
      type: 'MAG_UNLOADED';
      unitId: EntityId;
      magItemId: ItemInstanceId;
      ammoDefId: ItemDefId;
      roundsRemoved: number;
      apCost: number;
    }
  | { type: 'NOISE_EMITTED'; noise: NoiseEventRecord }
  | {
      type: 'CONTAINER_SEARCHED';
      unitId: EntityId;
      containerId: EntityId;
      itemCount: number;
    }
  | {
      type: 'ITEM_TAKEN';
      unitId: EntityId;
      containerId: EntityId;
      itemId: ItemInstanceId;
      defId: ItemDefId;
      quantity: number;
    }
  | {
      type: 'ITEM_DROPPED';
      unitId: EntityId;
      containerId: EntityId;
      itemId: ItemInstanceId;
      defId: ItemDefId;
      quantity: number;
    }
  | {
      type: 'RAID_ITEM_EQUIPPED';
      unitId: EntityId;
      slot: EquipmentSlot;
      itemId: ItemInstanceId;
      defId: ItemDefId;
      previousItemId?: ItemInstanceId;
      apCost: number;
    }
  | {
      type: 'RAID_ITEM_TRANSFERRED';
      unitId: EntityId;
      itemId: ItemInstanceId;
      defId: ItemDefId;
      to: 'rig' | 'backpack';
    }
  | {
      type: 'LOOT_CARRIER_REASSIGNED';
      itemId: ItemInstanceId;
      oldCarrierOperatorId?: EntityId;
      newCarrierOperatorId: EntityId;
    }
  | {
      type: 'MED_USED';
      unitId: EntityId;
      targetUnitId: EntityId;
      medItemId: ItemInstanceId;
      medDefId: ItemDefId;
      targetLimb?: LimbZone;
      healedHp: number;
      bleedCleared: boolean;
      fractureCleared: boolean;
      analgesiaTurns: number;
      chargesLeft: number;
      apCost: number;
    }
  | { type: 'ANALGESIA_TICK'; unitId: EntityId; turnsRemaining: number }
  | {
      type: 'BLEED_TICK';
      unitId: EntityId;
      limb: LimbZone;
      damage: number;
      targetKilled: boolean;
    }
  | { type: 'POWER_SWITCH_ACTIVATED'; unitId: EntityId; switchId: EntityId; pos: Vec3 }
  | { type: 'EXTRACT_UNLOCKED'; extractId: EntityId; name: string }
  | {
      type: 'EXTRACT_HOLD_TICK';
      unitId: EntityId;
      extractId: EntityId;
      holdTurns: number;
      requiredTurns: number;
    }
  | { type: 'OPERATOR_EXTRACTED'; unitId: EntityId; extractId: EntityId }
  | { type: 'OPERATOR_MIA'; unitId: EntityId }
  | { type: 'UNIT_KIA'; unitId: EntityId; killerId?: EntityId; corpseContainerId?: EntityId }
  | {
      type: 'GRENADE_THROWN';
      unitId: EntityId;
      itemId: ItemInstanceId;
      defId: ItemDefId;
      throwableKind: ThrowableKind;
      from: Vec3;
      targetPos: Vec3;
      affectedTiles: Vec3[];
      apCost: number;
    }
  | {
      type: 'GRENADE_HIT_UNIT';
      throwerId: EntityId;
      targetId: EntityId;
      throwableKind: ThrowableKind;
      damage: number;
      armorDamage: number;
      bleedApplied: boolean;
      fractureApplied: boolean;
      staggerApPenalty: number;
      overwatchCleared: boolean;
      targetKilled: boolean;
      targetHpAfter?: number;
    }
  | {
      type: 'SMOKE_DEPLOYED';
      smokeId: string;
      center: Vec3;
      tiles: Vec3[];
      turnsRemaining: number;
    }
  | {
      type: 'SMOKE_EXPIRED';
      smokeId: string;
      center: Vec3;
    }
  | { type: 'TURN_PHASE_CHANGED'; turn: number; phase: TurnPhase }
  | { type: 'ENEMY_SPOTTED'; observerId: EntityId; enemyId: EntityId; pos: Vec3 }
  | { type: 'ENEMY_ALERTED'; enemyId: EntityId; aiState: AiState; targetPos?: Vec3 }
  | { type: 'RAID_ENDED'; summary: RaidSummary };

export interface StepResult {
  ok: boolean;
  error?: string;
  nextState: RaidState;
  events: RaidEvent[];
}

export interface MoveDestinationTarget {
  unitId: EntityId;
  coverLevel: CoverLevel;
  flanked: boolean;
  distanceTiles: number;
  inWeaponRange: boolean;
}

export interface MovePreview {
  ok: boolean;
  error?: string;
  path: Vec3[];
  apCost: number;
  remainingAp: number;
  triggersOverwatchUnitIds: EntityId[];
  destinationTargets?: MoveDestinationTarget[];
  entersExtractId?: EntityId;
  usesStairs: boolean;
  noiseRadius: number;
}

export interface LimbOdds {
  limb: LimbZone;
  chanceBp: BasisPoints;
  armorClass: number;
  penChanceBp: BasisPoints;
  expectedFleshDamage: number;
  expectedBluntDamage: number;
}

export interface ShotModifier {
  label: string;
  bp: BasisPoints;
}

export interface ShotPreview {
  ok: boolean;
  error?: string;
  shooterId: EntityId;
  targetId: EntityId;
  mode: FireMode;
  apCost: number;
  distanceTiles: number;
  hasLos: boolean;
  coverLevel: CoverLevel;
  targetLimb?: LimbZone;
  baseAccBp: BasisPoints;
  finalHitChanceBp: BasisPoints;
  rounds: number;
  pelletsPerShot?: number;
  effectiveOptimalRange?: number;
  effectiveMaxRange?: number;
  ammoDefId?: ItemDefId;
  expectedDamage: number;
  noiseRadius: number;
  limbOdds: LimbOdds[];
  modifiers: ShotModifier[];
}

export interface ThrowPreview {
  ok: boolean;
  error?: string;
  throwerId: EntityId;
  itemId: ItemInstanceId;
  defId: ItemDefId;
  throwableKind: ThrowableKind;
  apCost: number;
  distanceTiles: number;
  maxRangeTiles: number;
  hasLos: boolean;
  targetPos: Vec3;
  affectedTiles: Vec3[];
  affectedUnitIds: EntityId[];
  friendlyFireUnitIds: EntityId[];
  noiseRadius: number;
}
