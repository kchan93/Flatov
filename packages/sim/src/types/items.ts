import type {
  BasisPoints,
  Credits,
  EntityId,
  Grams,
  ItemDefId,
  ItemInstanceId,
  RaidZoneId,
} from './common';
import type { LimbZone } from './unit';

export type Caliber = '9x19' | '5.45x39' | '5.56x45' | '7.62x39' | '7.62x51' | '12ga';

export type WeaponClass = 'smg' | 'ar' | 'dmr' | 'shotgun' | 'sniper' | 'lmg';

export type AmmoGrade =
  | 'hp'
  | 'fmj'
  | 'match'
  | 'ap'
  | 'subsonic'
  | 'buckshot'
  | 'slug'
  | 'flechette';

export type ModSlot = 'muzzle' | 'optic' | 'underbarrel' | 'stock' | 'magazine';
export const MOD_SLOTS: readonly ModSlot[] = ['muzzle', 'optic', 'underbarrel', 'stock', 'magazine'] as const;

export type ItemCategory =
  | 'weapon'
  | 'ammo'
  | 'magazine'
  | 'mod'
  | 'armor'
  | 'helmet'
  | 'rig'
  | 'backpack'
  | 'med'
  | 'throwable'
  | 'key'
  | 'valuable';

export type MedKind = 'bandage' | 'splint' | 'ifak' | 'painkiller';

export type ThrowableKind = 'frag' | 'smoke' | 'flash';

export interface ItemDefBase {
  id: ItemDefId;
  name: string;
  shortName: string;
  category: ItemCategory;
  weightG: Grams;
  valueCredits: Credits;
  slotSize: number;
  description: string;
  stackable?: boolean;
  maxStack?: number;
}

export interface WeaponDef extends ItemDefBase {
  category: 'weapon';
  weaponClass: WeaponClass;
  caliber: Caliber;
  magCapacity: number;
  /** Number of rounds fired per BURST action; 0 means semi-auto only (no burst mode). */
  burstCount: number;
  snapAp: number;
  aimedAp: number;
  /** AP cost for BURST mode; 0 when `burstCount === 0`. */
  burstAp: number;
  baseAccBp: BasisPoints;
  aimedAccBonusBp: BasisPoints;
  rangeTiles: number;
  optimalRangeTiles: number;
  noiseRadius: number;
  /** True for weapons with a built-in suppressor (e.g. DVL-10 Saboteur). */
  integrallySuppressed?: boolean;
  compatibleMods: ItemDefId[];
  compatibleMagDefIds: ItemDefId[];
  /** Per-round accuracy penalty in bp applied cumulatively during a burst. */
  burstRecoilBp: BasisPoints;
  reloadTacticalAp: number;
  reloadFastDropAp: number;
}

export interface AmmoDef extends ItemDefBase {
  category: 'ammo';
  caliber: Caliber;
  grade: AmmoGrade;
  fleshDamage: number;
  penPower: number;
  armorDamage: number;
  bleedChanceBp: BasisPoints;
  fractureChanceBp: BasisPoints;
  defaultStack: number;
  /** Number of projectiles/pellets rolled per cartridge/shell fired (default 1). */
  pelletCount?: number;
  /** Delta tiles added to weapon `optimalRangeTiles`. */
  optimalRangeDelta?: number;
  /** Delta tiles added to weapon `rangeTiles`. */
  maxRangeDelta?: number;
  /** Extra per-tile accuracy falloff in bp beyond optimal range (added to base 400 bp/tile). */
  rangeFalloffPerTileDeltaBp?: BasisPoints;
  /** Flat accuracy modifier in bp applied to shots fired with this ammo. */
  accuracyModBp?: BasisPoints;
  /** Delta applied to gunshot noise radius (negative for subsonic rounds). */
  noiseDelta?: number;
}

export interface MagazineDef extends ItemDefBase {
  category: 'magazine';
  caliber: Caliber;
  capacity: number;
  compatibleWeaponDefIds: ItemDefId[];
  /** Handling accuracy modifier in bp applied on SNAP shots (positive for compact mags, negative for extended mags). */
  snapAccBonusBp?: BasisPoints;
}

export interface ModDef extends ItemDefBase {
  category: 'mod';
  slot: ModSlot;
  /** When set, replaces the weapon's gunshot noise radius (e.g. suppressor = 5). */
  noiseOverride?: number;
  /** Integer delta applied to weapon noise radius when no `noiseOverride` is active. */
  noiseDelta?: number;
  /** Multiplier in basis points applied to weapon `burstRecoilBp` (e.g. 5000 = 0.5x). */
  burstRecoilMultBp?: BasisPoints;
  snapAccBonusBp?: BasisPoints;
  aimedAccBonusBp?: BasisPoints;
  burstAccBonusBp?: BasisPoints;
  /** Accuracy bonus in bp added at range <= `cqbMaxTiles`. */
  cqbAccBonusBp?: BasisPoints;
  /** Accuracy bonus in bp applied during Overwatch reaction shots. */
  overwatchAccBonusBp?: BasisPoints;
  /** Integer AP delta applied to tactical and fast-drop reloads (negative = faster, min 1 AP). */
  reloadApDelta?: number;
  visionBonus?: number;
  optimalRangeBonus?: number;
  rangeBonus?: number;
  armorPenBonus?: number;
  /** Accuracy penalty magnitude in bp subtracted at range <= `cqbMaxTiles` (e.g. 500 => -500 bp). */
  cqbPenaltyBp?: BasisPoints;
  cqbMaxTiles?: number;
}

export interface ArmorDefBase extends ItemDefBase {
  armorClass: 2 | 3 | 4 | 5;
  maxDurability: number;
  protectedZones: LimbZone[];
}

export interface VestDef extends ArmorDefBase {
  category: 'armor';
}

export interface HelmetDef extends ArmorDefBase {
  category: 'helmet';
}

export type ArmorDef = VestDef | HelmetDef;

export interface RigDef extends ItemDefBase {
  category: 'rig';
  rigSlots: number;
  carryBonusG: Grams;
}

export interface BackpackDef extends ItemDefBase {
  category: 'backpack';
  backpackSlots: number;
  carryBonusG: Grams;
}

export interface MedDef extends ItemDefBase {
  category: 'med';
  medKind: MedKind;
  apCost: number;
  charges: number;
  healAmount: number;
  clearsBleed: boolean;
  clearsFracture: boolean;
  analgesiaTurns: number;
}

export interface ThrowableDef extends ItemDefBase {
  category: 'throwable';
  throwableKind: ThrowableKind;
  apCost: number;
  maxRangeTiles: number;
  aoeRadiusTiles: number;
  aoeShape: 'circle' | 'square';
  noiseRadius: number;
  damage?: number;
  outerDamagePctBp?: BasisPoints;
  armorDamage?: number;
  bleedChanceBp?: BasisPoints;
  fractureChanceBp?: BasisPoints;
  smokeDurationTurns?: number;
  staggerApPenalty?: number;
  clearsOverwatch?: boolean;
}

export interface KeyDef extends ItemDefBase {
  category: 'key';
  maxUses: number;
  zoneId: RaidZoneId;
  roomName: string;
}

export interface ValuableDef extends ItemDefBase {
  category: 'valuable';
  tier: 1 | 2 | 3 | 4;
  isContractItem: boolean;
}

export type ItemDef =
  | WeaponDef
  | AmmoDef
  | MagazineDef
  | ModDef
  | ArmorDef
  | RigDef
  | BackpackDef
  | MedDef
  | ThrowableDef
  | KeyDef
  | ValuableDef;

export interface AttachedMods {
  muzzle?: ItemInstance;
  optic?: ItemInstance;
  underbarrel?: ItemInstance;
  stock?: ItemInstance;
  magazine?: ItemInstance;
}

export interface ItemInstance {
  id: ItemInstanceId;
  defId: ItemDefId;
  quantity?: number;
  durability?: number;
  maxDurability?: number;
  loadedAmmoDefId?: ItemDefId;
  loadedCount?: number;
  charges?: number;
  attachedMods?: AttachedMods;
  /** Tracks which live operator carries a squadLoot item during a raid. */
  carrierOperatorId?: EntityId;
  /** True when pre-raid gear insurance is active on this equipped item. */
  insured?: boolean;
}
