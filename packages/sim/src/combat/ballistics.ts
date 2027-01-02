import { getActiveMagDefForUnit, getArmorDef, getAttachedModDefs } from '../data/catalog';
import { getPerkModifiers } from '../data/perks';
import { ROLE_DEFS, getLevelBonuses } from '../data/roles';
import { nextRange, rollBp } from '../rng';
import type { RngState } from '../rng';
import type { BasisPoints, Vec3 } from '../types/common';
import type { AmmoDef, ArmorDef, ItemInstance, WeaponDef } from '../types/items';
import type { CoverLevel } from '../types/map';
import type { LimbOdds, ShotModifier } from '../types/raid';
import { LIMB_ZONES } from '../types/unit';
import type { FireMode, LimbState, LimbZone, PerkId, UnitState } from '../types/unit';
import { getGunshotNoiseRadius, isWeaponSuppressed } from './noise';

export const MIN_HIT_CHANCE_BP: BasisPoints = 500;
export const MAX_HIT_CHANCE_BP: BasisPoints = 9800;

export const MIN_ARMOR_PEN_CHANCE_BP: BasisPoints = 500;
export const MID_ARMOR_PEN_CHANCE_BP: BasisPoints = 5000;
export const MAX_ARMOR_PEN_CHANCE_BP: BasisPoints = 9500;

export const COVER_HIT_PENALTY_BP: Readonly<Record<CoverLevel, BasisPoints>> = Object.freeze({
  NONE: 0,
  HALF: -1200,
  FULL: -2400,
});

export const COVER_LIMB_WEIGHTS: Readonly<
  Record<CoverLevel, Readonly<Record<LimbZone, BasisPoints>>>
> = Object.freeze({
  NONE: Object.freeze({ HEAD: 1000, THORAX: 4500, ARMS: 2000, LEGS: 2500 }),
  HALF: Object.freeze({ HEAD: 1800, THORAX: 5200, ARMS: 2500, LEGS: 500 }),
  FULL: Object.freeze({ HEAD: 3500, THORAX: 2500, ARMS: 4000, LEGS: 0 }),
});

export const HIGH_GROUND_ACC_BONUS_BP: BasisPoints = 1000;
export const ARMS_FRACTURED_ACC_PENALTY_BP: BasisPoints = -800;
export const ARMS_BLACKED_ACC_PENALTY_BP: BasisPoints = -1500;
export const RANGE_FALLOFF_PER_TILE_BP: BasisPoints = 400;
export const OUT_OF_RANGE_BASE_PENALTY_BP: BasisPoints = 2000;
export const OUT_OF_RANGE_PER_TILE_BP: BasisPoints = 1000;

export const PEN_FLESH_MIN_BP: BasisPoints = 8500;
export const PEN_FLESH_MAX_BP: BasisPoints = 10000;
export const PEN_FLESH_AVG_BP: BasisPoints = 9250;
export const PEN_ARMOR_WEAR_BP: BasisPoints = 6000;
export const BLUNT_DAMAGE_BP: BasisPoints = 1500;
export const MIN_BLUNT_DAMAGE = 2;

export const BLACKED_ARMS_OVERFLOW_BP: BasisPoints = 10000;
export const BLACKED_LEGS_OVERFLOW_BP: BasisPoints = 10000;

export const TARGET_LIMB_WEIGHT_MULT: Readonly<Record<FireMode, number>> = Object.freeze({
  AIMED: 10,
  SNAP: 5,
  BURST: 3,
});

export const TARGET_LIMB_ACC_MOD_BP: Readonly<Record<LimbZone, BasisPoints>> = Object.freeze({
  HEAD: -1200,
  THORAX: 0,
  ARMS: -600,
  LEGS: -500,
});

export const SUPPRESSION_THRESHOLD = 3;
export const SUPPRESSED_DURATION_TURNS = 1;
export const SUPPRESSED_ACC_PENALTY_BP: BasisPoints = -2000;

const OVERFLOW_PRIORITY: readonly LimbZone[] = ['THORAX', 'HEAD', 'ARMS', 'LEGS'];

export function isqrt(n: number): number {
  const value = Math.max(0, Math.trunc(n));
  if (value < 2) {
    return value;
  }
  let x = value;
  let y = Math.floor((x + 1) / 2);
  while (y < x) {
    x = y;
    y = Math.floor((x + Math.floor(value / x)) / 2);
  }
  return x;
}

export function integerDistanceTiles(a: Vec3, b: Vec3): number {
  const dx = Math.trunc(b.x) - Math.trunc(a.x);
  const dy = Math.trunc(b.y) - Math.trunc(a.y);
  const dz = Math.trunc(b.z) - Math.trunc(a.z);
  return isqrt(dx * dx + dy * dy + dz * dz);
}

export function getCoverLimbWeights(
  coverLevel: CoverLevel
): Readonly<Record<LimbZone, BasisPoints>> {
  return COVER_LIMB_WEIGHTS[coverLevel];
}

export function getTargetedLimbWeights(
  coverLevel: CoverLevel,
  targetLimb?: LimbZone,
  mode: FireMode = 'SNAP'
): Readonly<Record<LimbZone, BasisPoints>> {
  const base = COVER_LIMB_WEIGHTS[coverLevel];
  if (!targetLimb || base[targetLimb] <= 0) {
    return base;
  }
  const mult = TARGET_LIMB_WEIGHT_MULT[mode];
  const raw: Record<LimbZone, number> = {
    HEAD: base.HEAD,
    THORAX: base.THORAX,
    ARMS: base.ARMS,
    LEGS: base.LEGS,
  };
  raw[targetLimb] = base[targetLimb] * mult;
  const totalRaw = raw.HEAD + raw.THORAX + raw.ARMS + raw.LEGS;
  if (totalRaw <= 0) {
    return base;
  }
  const result: Record<LimbZone, BasisPoints> = {
    HEAD: 0,
    THORAX: 0,
    ARMS: 0,
    LEGS: 0,
  };
  let nonTargetSum = 0;
  for (const zone of LIMB_ZONES) {
    if (zone === targetLimb) {
      continue;
    }
    const share = Math.floor((raw[zone] * 10000) / totalRaw);
    result[zone] = share;
    nonTargetSum += share;
  }
  result[targetLimb] = 10000 - nonTargetSum;
  return result;
}

export function computeArmorPenChanceBp(
  penPower: number,
  armorClass: number,
  durability: number,
  maxDurability: number
): BasisPoints {
  if (armorClass <= 0) {
    return 10000;
  }
  const safeDurability = Math.trunc(durability);
  const safeMax = Math.trunc(maxDurability);
  const effArmor =
    safeDurability <= 0 || safeMax <= 0
      ? 0
      : Math.floor((Math.trunc(armorClass) * 10 * safeDurability) / safeMax);
  const diff = Math.trunc(penPower) - effArmor;

  if (diff <= -15) {
    return MIN_ARMOR_PEN_CHANCE_BP;
  }
  if (diff < 0) {
    return MIN_ARMOR_PEN_CHANCE_BP + Math.floor(((diff + 15) * 4500) / 15);
  }
  if (diff < 10) {
    return MID_ARMOR_PEN_CHANCE_BP + Math.floor((diff * 4500) / 10);
  }
  return MAX_ARMOR_PEN_CHANCE_BP;
}

function clampHitChanceBp(bp: number): BasisPoints {
  return Math.max(MIN_HIT_CHANCE_BP, Math.min(MAX_HIT_CHANCE_BP, Math.trunc(bp)));
}

function cloneLimbs(limbs: Record<LimbZone, LimbState>): Record<LimbZone, LimbState> {
  return {
    HEAD: { ...limbs.HEAD },
    THORAX: { ...limbs.THORAX },
    ARMS: { ...limbs.ARMS },
    LEGS: { ...limbs.LEGS },
  };
}

function totalLimbHp(limbs: Record<LimbZone, LimbState>): number {
  return limbs.HEAD.hp + limbs.THORAX.hp + limbs.ARMS.hp + limbs.LEGS.hp;
}

function getProtectingArmor(
  helmet: ItemInstance | null,
  vest: ItemInstance | null,
  zone: LimbZone
): {
  slot: 'helmet' | 'vest';
  item: ItemInstance;
  def: ArmorDef;
  durability: number;
  maxDurability: number;
} | null {
  const candidates: Array<{ slot: 'helmet' | 'vest'; item: ItemInstance | null }> = [
    { slot: 'helmet', item: helmet },
    { slot: 'vest', item: vest },
  ];
  for (const candidate of candidates) {
    if (!candidate.item) {
      continue;
    }
    const def = getArmorDef(candidate.item.defId);
    if (!def || !def.protectedZones.includes(zone)) {
      continue;
    }
    const maxDurability = Math.max(0, Math.trunc(candidate.item.maxDurability ?? def.maxDurability));
    const durability = Math.max(0, Math.trunc(candidate.item.durability ?? maxDurability));
    if (durability <= 0) {
      continue;
    }
    return { slot: candidate.slot, item: candidate.item, def, durability, maxDurability };
  }
  return null;
}

export interface ApplyLimbDamageResult {
  limbs: Record<LimbZone, LimbState>;
  appliedDamage: number;
  limbBlacked: boolean;
  overflowDamage: number;
  overflowByLimb: Partial<Record<LimbZone, number>>;
  killed: boolean;
}

function distributeOverflowDamage(
  nextLimbs: Record<LimbZone, LimbState>,
  overflowPool: number,
  overflowByLimb: Partial<Record<LimbZone, number>>
): { totalOverflowApplied: number; killed: boolean } {
  let pool = Math.max(0, Math.trunc(overflowPool));
  let totalOverflowApplied = 0;
  let killed = false;

  for (let iter = 0; iter < 4 && pool > 0 && !killed; iter++) {
    const remaining = OVERFLOW_PRIORITY.filter(
      (zone) => !nextLimbs[zone].blacked && nextLimbs[zone].hp > 0
    );
    if (remaining.length === 0) {
      killed = true;
      break;
    }

    const baseShare = Math.floor(pool / remaining.length);
    const remainder = pool - baseShare * remaining.length;
    let leftover = 0;

    for (let i = 0; i < remaining.length; i++) {
      const zone = remaining[i];
      if (zone === undefined) {
        continue;
      }
      const share = baseShare + (i < remainder ? 1 : 0);
      if (share <= 0) {
        continue;
      }
      const zLimb = nextLimbs[zone];
      const actual = Math.min(zLimb.hp, share);
      zLimb.hp -= actual;
      overflowByLimb[zone] = (overflowByLimb[zone] ?? 0) + actual;
      totalOverflowApplied += actual;
      leftover += share - actual;
      if (zLimb.hp === 0) {
        zLimb.blacked = true;
        if (zone === 'HEAD' || zone === 'THORAX') {
          killed = true;
        }
      }
    }

    pool = leftover;
  }

  return { totalOverflowApplied, killed };
}

export function applyLimbDamage(
  limbs: Record<LimbZone, LimbState>,
  targetLimb: LimbZone,
  damage: number
): ApplyLimbDamageResult {
  const nextLimbs = cloneLimbs(limbs);
  const dmg = Math.max(0, Math.trunc(damage));
  const overflowByLimb: Partial<Record<LimbZone, number>> = {};

  if (dmg <= 0) {
    return {
      limbs: nextLimbs,
      appliedDamage: 0,
      limbBlacked: false,
      overflowDamage: 0,
      overflowByLimb,
      killed: false,
    };
  }

  const limb = nextLimbs[targetLimb];
  if (!limb.blacked && limb.hp > 0) {
    const appliedDamage = Math.min(limb.hp, dmg);
    limb.hp -= appliedDamage;
    const excess = dmg - appliedDamage;

    let limbBlacked = false;
    if (limb.hp === 0) {
      limb.blacked = true;
      limbBlacked = true;
      if (targetLimb === 'HEAD' || targetLimb === 'THORAX') {
        return {
          limbs: nextLimbs,
          appliedDamage,
          limbBlacked,
          overflowDamage: 0,
          overflowByLimb,
          killed: true,
        };
      }
      if (excess > 0) {
        const dist = distributeOverflowDamage(nextLimbs, excess, overflowByLimb);
        return {
          limbs: nextLimbs,
          appliedDamage,
          limbBlacked,
          overflowDamage: dist.totalOverflowApplied,
          overflowByLimb,
          killed: dist.killed,
        };
      }
    }

    return {
      limbs: nextLimbs,
      appliedDamage,
      limbBlacked,
      overflowDamage: 0,
      overflowByLimb,
      killed: false,
    };
  }

  // Target limb is already blacked.
  if (targetLimb === 'HEAD' || targetLimb === 'THORAX') {
    return {
      limbs: nextLimbs,
      appliedDamage: 0,
      limbBlacked: false,
      overflowDamage: 0,
      overflowByLimb,
      killed: true,
    };
  }

  const overflowRatioBp =
    targetLimb === 'ARMS' ? BLACKED_ARMS_OVERFLOW_BP : BLACKED_LEGS_OVERFLOW_BP;
  const spreadTotal = Math.floor((dmg * overflowRatioBp) / 10000);
  const dist = distributeOverflowDamage(nextLimbs, spreadTotal, overflowByLimb);

  return {
    limbs: nextLimbs,
    appliedDamage: 0,
    limbBlacked: false,
    overflowDamage: dist.totalOverflowApplied,
    overflowByLimb,
    killed: dist.killed,
  };
}

export interface ShotContextInput {
  attacker: UnitState;
  defender: UnitState;
  weaponDef: WeaponDef;
  ammoDef: AmmoDef;
  mode: FireMode;
  coverLevel: CoverLevel;
  targetLimb?: LimbZone;
  hasLos?: boolean;
  /** Caps shots fired in a burst when the weapon has fewer rounds left than `burstCount`. */
  availableRounds?: number;
  isOverwatchReaction?: boolean;
}

export interface ShotBreakdown {
  ok: boolean;
  error?: string;
  apCost: number;
  shotsFired: number;
  pelletsPerShot: number;
  effectiveOptimalRange: number;
  effectiveMaxRange: number;
  distanceTiles: number;
  coverLevel: CoverLevel;
  targetLimb?: LimbZone;
  baseAccBp: BasisPoints;
  hitChanceBp: BasisPoints;
  burstRoundChancesBp: BasisPoints[];
  burstRecoilPerRoundBp: BasisPoints;
  limbOdds: LimbOdds[];
  penChanceBp: BasisPoints;
  expectedDamage: number;
  noiseRadius: number;
  suppressed: boolean;
  modifiers: ShotModifier[];
}

export function getShotApCost(
  weaponDef: WeaponDef,
  mode: FireMode,
  perks?: readonly PerkId[]
): number {
  const discount = getPerkModifiers(perks).shotApDiscount;
  if (mode === 'SNAP') {
    return discount > 0 ? Math.max(2, weaponDef.snapAp - discount) : weaponDef.snapAp;
  }
  if (mode === 'AIMED') {
    return discount > 0 ? Math.max(2, weaponDef.aimedAp - discount) : weaponDef.aimedAp;
  }
  return weaponDef.burstAp;
}

function getFireModeMeta(
  weaponDef: WeaponDef,
  mode: FireMode,
  perks?: readonly PerkId[]
): { ok: boolean; error?: string; apCost: number; shotsFired: number } {
  if (mode === 'SNAP') {
    return { ok: true, apCost: getShotApCost(weaponDef, mode, perks), shotsFired: 1 };
  }
  if (mode === 'AIMED') {
    return { ok: true, apCost: getShotApCost(weaponDef, mode, perks), shotsFired: 1 };
  }
  if (weaponDef.burstCount <= 0 || weaponDef.burstAp <= 0) {
    return {
      ok: false,
      error: `${weaponDef.name} does not support burst fire.`,
      apCost: 0,
      shotsFired: 0,
    };
  }
  return { ok: true, apCost: weaponDef.burstAp, shotsFired: weaponDef.burstCount };
}

export function computeShotBreakdown(input: ShotContextInput): ShotBreakdown {
  const { attacker, defender, weaponDef, ammoDef, mode, coverLevel } = input;
  const hasLos = input.hasLos ?? true;
  const distanceTiles = integerDistanceTiles(attacker.pos, defender.pos);
  const noiseRadius = getGunshotNoiseRadius(weaponDef, attacker.loadout.weapon, ammoDef);
  const suppressed = isWeaponSuppressed(attacker.loadout.weapon);
  const perkMods = getPerkModifiers(attacker.perks);
  const attachedMods = getAttachedModDefs(attacker.loadout.weapon);
  let modPenBonus = 0;
  let modOptimalRangeBonus = 0;
  let modMaxRangeBonus = 0;
  for (const mod of attachedMods) {
    if (mod.armorPenBonus) modPenBonus += Math.trunc(mod.armorPenBonus);
    if (mod.optimalRangeBonus) modOptimalRangeBonus += Math.trunc(mod.optimalRangeBonus);
    if (mod.rangeBonus) modMaxRangeBonus += Math.trunc(mod.rangeBonus);
  }
  const pelletsPerShot = Math.max(1, Math.trunc(ammoDef.pelletCount ?? 1));
  const effPenPower = ammoDef.penPower + perkMods.armorPenBonus + modPenBonus;
  const effOptimalRange = Math.max(
    1,
    weaponDef.optimalRangeTiles + modOptimalRangeBonus + Math.trunc(ammoDef.optimalRangeDelta ?? 0)
  );
  const effMaxRange = Math.max(
    effOptimalRange,
    weaponDef.rangeTiles + modMaxRangeBonus + Math.trunc(ammoDef.maxRangeDelta ?? 0)
  );
  const effRangeFalloffPerTileBp = Math.max(
    100,
    RANGE_FALLOFF_PER_TILE_BP + Math.trunc(ammoDef.rangeFalloffPerTileDeltaBp ?? 0)
  );
  const effFleshDamage =
    perkMods.fleshDamageMultBp !== 10000
      ? Math.max(1, Math.floor((ammoDef.fleshDamage * perkMods.fleshDamageMultBp) / 10000))
      : ammoDef.fleshDamage;
  const modeMeta = getFireModeMeta(weaponDef, mode, attacker.perks);
  const effectiveTargetLimb =
    input.targetLimb && COVER_LIMB_WEIGHTS[coverLevel][input.targetLimb] > 0
      ? input.targetLimb
      : undefined;
  const weights = getTargetedLimbWeights(coverLevel, effectiveTargetLimb, mode);

  const limbOdds: LimbOdds[] = [];
  let weightedPenSum = 0;
  let expectedHitDamageSum = 0;

  for (const zone of LIMB_ZONES) {
    const chanceBp = weights[zone];
    const armor = getProtectingArmor(defender.loadout.helmet, defender.loadout.vest, zone);
    let armorClass = 0;
    let penChanceBp = 10000;
    let expectedFleshDamage = effFleshDamage;
    let expectedBluntDamage = 0;

    if (armor) {
      armorClass = armor.def.armorClass;
      penChanceBp = computeArmorPenChanceBp(
        effPenPower,
        armor.def.armorClass,
        armor.durability,
        armor.maxDurability
      );
      expectedFleshDamage = Math.max(
        1,
        Math.floor((effFleshDamage * PEN_FLESH_AVG_BP) / 10000)
      );
      expectedBluntDamage = Math.max(
        MIN_BLUNT_DAMAGE,
        Math.floor((effFleshDamage * BLUNT_DAMAGE_BP) / 10000)
      );
    }

    limbOdds.push({
      limb: zone,
      chanceBp,
      armorClass,
      penChanceBp,
      expectedFleshDamage,
      expectedBluntDamage,
    });

    weightedPenSum += chanceBp * penChanceBp;
    const expectedZoneDamageBp =
      penChanceBp * expectedFleshDamage + (10000 - penChanceBp) * expectedBluntDamage;
    expectedHitDamageSum += chanceBp * expectedZoneDamageBp;
  }

  const avgPenChanceBp = Math.floor(weightedPenSum / 10000);
  // Scaled by 10000^2 (zoneWeight * penWeight).
  const expectedDamagePerHitScaled = expectedHitDamageSum;

  const modifiers: ShotModifier[] = [];
  let rawAccBp = weaponDef.baseAccBp;

  if (mode === 'AIMED' && weaponDef.aimedAccBonusBp !== 0) {
    rawAccBp += weaponDef.aimedAccBonusBp;
    modifiers.push({ label: 'Aimed', bp: weaponDef.aimedAccBonusBp });
  }

  // Distance falloff beyond effective optimalRangeTiles and hard penalty beyond effective rangeTiles.
  if (distanceTiles > effOptimalRange) {
    const withinRangeOver = Math.min(distanceTiles, effMaxRange) - effOptimalRange;
    const rangeFalloff = -withinRangeOver * effRangeFalloffPerTileBp;
    if (rangeFalloff !== 0) {
      rawAccBp += rangeFalloff;
      modifiers.push({ label: 'Range falloff', bp: rangeFalloff });
    }
    if (distanceTiles > effMaxRange) {
      const extraOver = distanceTiles - effMaxRange;
      const outPenalty = -(OUT_OF_RANGE_BASE_PENALTY_BP + extraOver * OUT_OF_RANGE_PER_TILE_BP);
      rawAccBp += outPenalty;
      modifiers.push({ label: 'Beyond max range', bp: outPenalty });
    }
  }

  // Ammunition accuracy modifier (e.g. precision slugs, heavy buckshot spread).
  if (ammoDef.accuracyModBp) {
    rawAccBp += Math.trunc(ammoDef.accuracyModBp);
    modifiers.push({ label: ammoDef.shortName, bp: Math.trunc(ammoDef.accuracyModBp) });
  }

  // All attached weapon mods (muzzle, optic, underbarrel).
  for (const mod of attachedMods) {
    if (mode === 'SNAP' && mod.snapAccBonusBp) {
      rawAccBp += mod.snapAccBonusBp;
      modifiers.push({ label: mod.shortName, bp: mod.snapAccBonusBp });
    } else if (mode === 'AIMED' && mod.aimedAccBonusBp) {
      rawAccBp += mod.aimedAccBonusBp;
      modifiers.push({ label: mod.shortName, bp: mod.aimedAccBonusBp });
    } else if (mode === 'BURST' && mod.burstAccBonusBp) {
      rawAccBp += mod.burstAccBonusBp;
      modifiers.push({ label: mod.shortName, bp: mod.burstAccBonusBp });
    }
    if (
      mod.cqbAccBonusBp &&
      mod.cqbMaxTiles !== undefined &&
      distanceTiles <= mod.cqbMaxTiles
    ) {
      rawAccBp += mod.cqbAccBonusBp;
      modifiers.push({ label: `${mod.shortName} CQB`, bp: mod.cqbAccBonusBp });
    }
    if (
      mod.cqbPenaltyBp &&
      mod.cqbMaxTiles !== undefined &&
      distanceTiles <= mod.cqbMaxTiles
    ) {
      rawAccBp -= mod.cqbPenaltyBp;
      modifiers.push({ label: `${mod.shortName} CQB`, bp: -mod.cqbPenaltyBp });
    }
    if (input.isOverwatchReaction && mod.overwatchAccBonusBp) {
      rawAccBp += mod.overwatchAccBonusBp;
      modifiers.push({ label: `${mod.shortName} OW`, bp: mod.overwatchAccBonusBp });
    }
  }

  // Active magazine handling modifier on SNAP shots.
  const activeMagDef = getActiveMagDefForUnit(attacker.loadout, attacker.activeMagItemId);
  if (mode === 'SNAP' && activeMagDef?.snapAccBonusBp) {
    rawAccBp += activeMagDef.snapAccBonusBp;
    modifiers.push({ label: activeMagDef.shortName, bp: activeMagDef.snapAccBonusBp });
  }

  // Role passives.
  const roleDef = attacker.role ? ROLE_DEFS[attacker.role] : undefined;
  if (roleDef) {
    if (roleDef.accuracyBonusBp !== 0) {
      rawAccBp += roleDef.accuracyBonusBp;
      modifiers.push({ label: roleDef.name, bp: roleDef.accuracyBonusBp });
    }
    if (roleDef.cqbAccBonusBp !== 0 && distanceTiles <= 5) {
      rawAccBp += roleDef.cqbAccBonusBp;
      modifiers.push({ label: `${roleDef.name} CQB`, bp: roleDef.cqbAccBonusBp });
    }
    if (mode === 'AIMED' && roleDef.aimedAccBonusBp !== 0) {
      rawAccBp += roleDef.aimedAccBonusBp;
      modifiers.push({ label: `${roleDef.name} Aimed`, bp: roleDef.aimedAccBonusBp });
    }
  }

  // Level bonus.
  const levelAccBonus = getLevelBonuses(attacker.level).accuracyBonusBp;
  if (levelAccBonus !== 0) {
    rawAccBp += levelAccBonus;
    modifiers.push({ label: `Lv ${attacker.level}`, bp: levelAccBonus });
  }

  // Operator perk accuracy bonuses.
  if (perkMods.accuracyBonusBp !== 0) {
    rawAccBp += perkMods.accuracyBonusBp;
    modifiers.push({ label: 'Deadeye', bp: perkMods.accuracyBonusBp });
  }
  if (
    perkMods.aimedAndOverwatchAccBonusBp !== 0 &&
    (mode === 'AIMED' || input.isOverwatchReaction)
  ) {
    rawAccBp += perkMods.aimedAndOverwatchAccBonusBp;
    modifiers.push({ label: 'Iron Nerves', bp: perkMods.aimedAndOverwatchAccBonusBp });
  }
  if (perkMods.cqbAccBonusBp !== 0 && distanceTiles <= 5) {
    rawAccBp += perkMods.cqbAccBonusBp;
    modifiers.push({ label: 'CQB perk', bp: perkMods.cqbAccBonusBp });
  }
  if (
    perkMods.highGroundAndRangeAccBonusBp !== 0 &&
    (attacker.pos.z > defender.pos.z || distanceTiles >= 10)
  ) {
    rawAccBp += perkMods.highGroundAndRangeAccBonusBp;
    modifiers.push({ label: 'Long/High perk', bp: perkMods.highGroundAndRangeAccBonusBp });
  }

  // Enemy template accuracy bonus.
  if (
    'accuracyBonusBp' in attacker &&
    attacker.accuracyBonusBp !== undefined &&
    attacker.accuracyBonusBp !== 0
  ) {
    rawAccBp += attacker.accuracyBonusBp;
    modifiers.push({ label: 'Unit skill', bp: attacker.accuracyBonusBp });
  }

  // High ground general bonus (+ Marksman passive).
  if (attacker.pos.z > defender.pos.z) {
    rawAccBp += HIGH_GROUND_ACC_BONUS_BP;
    modifiers.push({ label: 'High ground', bp: HIGH_GROUND_ACC_BONUS_BP });
    if (roleDef && roleDef.highGroundAccBonusBp !== 0) {
      rawAccBp += roleDef.highGroundAccBonusBp;
      modifiers.push({
        label: `${roleDef.name} High ground`,
        bp: roleDef.highGroundAccBonusBp,
      });
    }
  }

  // Cover penalty.
  const coverPenalty = COVER_HIT_PENALTY_BP[coverLevel];
  if (coverPenalty !== 0) {
    rawAccBp += coverPenalty;
    modifiers.push({ label: `${coverLevel} cover`, bp: coverPenalty });
  }

  // Arm injury penalties (suppressed by analgesia).
  if (Math.trunc(attacker.analgesiaTurns) <= 0) {
    if (attacker.limbs.ARMS.blacked) {
      rawAccBp += ARMS_BLACKED_ACC_PENALTY_BP;
      modifiers.push({ label: 'Blacked arms', bp: ARMS_BLACKED_ACC_PENALTY_BP });
    } else if (attacker.limbs.ARMS.fractured) {
      rawAccBp += ARMS_FRACTURED_ACC_PENALTY_BP;
      modifiers.push({ label: 'Fractured arms', bp: ARMS_FRACTURED_ACC_PENALTY_BP });
    }
  }

  // Incoming fire suppression penalty.
  if (Math.trunc(attacker.suppressedTurns ?? 0) > 0 && !perkMods.suppressionImmune) {
    rawAccBp += SUPPRESSED_ACC_PENALTY_BP;
    modifiers.push({ label: 'Suppressed', bp: SUPPRESSED_ACC_PENALTY_BP });
  }

  // Targeted limb aiming modifier.
  if (effectiveTargetLimb) {
    const aimMod = TARGET_LIMB_ACC_MOD_BP[effectiveTargetLimb];
    if (aimMod !== 0) {
      rawAccBp += aimMod;
      modifiers.push({ label: `Aim ${effectiveTargetLimb}`, bp: aimMod });
    }
  }

  // Burst recoil multiplier (all attached mods * Rifleman passive * perks).
  let burstRecoilMultBp = 10000;
  for (const mod of attachedMods) {
    if (mod.burstRecoilMultBp !== undefined) {
      burstRecoilMultBp = Math.floor((burstRecoilMultBp * mod.burstRecoilMultBp) / 10000);
    }
  }
  if (roleDef && roleDef.burstRecoilMultBp !== 10000) {
    burstRecoilMultBp = Math.floor((burstRecoilMultBp * roleDef.burstRecoilMultBp) / 10000);
  }
  if (perkMods.burstRecoilMultBp !== 10000) {
    burstRecoilMultBp = Math.floor((burstRecoilMultBp * perkMods.burstRecoilMultBp) / 10000);
  }
  const burstRecoilPerRoundBp =
    mode === 'BURST'
      ? Math.floor((weaponDef.burstRecoilBp * burstRecoilMultBp) / 10000)
      : 0;

  if (!modeMeta.ok) {
    return {
      ok: false,
      error: modeMeta.error,
      apCost: 0,
      shotsFired: 0,
      pelletsPerShot,
      effectiveOptimalRange: effOptimalRange,
      effectiveMaxRange: effMaxRange,
      distanceTiles,
      coverLevel,
      ...(effectiveTargetLimb ? { targetLimb: effectiveTargetLimb } : {}),
      baseAccBp: weaponDef.baseAccBp,
      hitChanceBp: clampHitChanceBp(rawAccBp),
      burstRoundChancesBp: [],
      burstRecoilPerRoundBp,
      limbOdds,
      penChanceBp: avgPenChanceBp,
      expectedDamage: 0,
      noiseRadius,
      suppressed,
      modifiers,
    };
  }

  const shotsFired =
    input.availableRounds !== undefined
      ? Math.min(modeMeta.shotsFired, Math.max(0, Math.trunc(input.availableRounds)))
      : modeMeta.shotsFired;

  const burstRoundChancesBp: BasisPoints[] = [];
  let expectedDamageScaledSum = 0;

  for (let roundIdx = 0; roundIdx < shotsFired; roundIdx++) {
    const recoilPenalty = mode === 'BURST' ? burstRecoilPerRoundBp * roundIdx : 0;
    const roundHitChance = clampHitChanceBp(rawAccBp - recoilPenalty);
    burstRoundChancesBp.push(roundHitChance);
    expectedDamageScaledSum += roundHitChance * expectedDamagePerHitScaled * pelletsPerShot;
  }

  const hitChanceBp =
    burstRoundChancesBp[0] !== undefined ? burstRoundChancesBp[0] : clampHitChanceBp(rawAccBp);

  // `expectedDamageScaledSum` is scaled by 10000^3 (roundHit * zoneWeight * penWeight).
  // Max even for a 3-shell 6-pellet burst is well below Number.MAX_SAFE_INTEGER (9.007e15).
  const expectedDamage = Math.floor(expectedDamageScaledSum / 1_000_000_000_000);

  if (!hasLos) {
    return {
      ok: false,
      error: 'No line of sight to target.',
      apCost: modeMeta.apCost,
      shotsFired,
      pelletsPerShot,
      effectiveOptimalRange: effOptimalRange,
      effectiveMaxRange: effMaxRange,
      distanceTiles,
      coverLevel,
      ...(effectiveTargetLimb ? { targetLimb: effectiveTargetLimb } : {}),
      baseAccBp: weaponDef.baseAccBp,
      hitChanceBp,
      burstRoundChancesBp,
      burstRecoilPerRoundBp,
      limbOdds,
      penChanceBp: avgPenChanceBp,
      expectedDamage,
      noiseRadius,
      suppressed,
      modifiers,
    };
  }

  if (shotsFired <= 0) {
    return {
      ok: false,
      error: 'No ammunition loaded.',
      apCost: modeMeta.apCost,
      shotsFired: 0,
      pelletsPerShot,
      effectiveOptimalRange: effOptimalRange,
      effectiveMaxRange: effMaxRange,
      distanceTiles,
      coverLevel,
      ...(effectiveTargetLimb ? { targetLimb: effectiveTargetLimb } : {}),
      baseAccBp: weaponDef.baseAccBp,
      hitChanceBp,
      burstRoundChancesBp: [],
      burstRecoilPerRoundBp,
      limbOdds,
      penChanceBp: avgPenChanceBp,
      expectedDamage: 0,
      noiseRadius,
      suppressed,
      modifiers,
    };
  }

  return {
    ok: true,
    apCost: modeMeta.apCost,
    shotsFired,
    pelletsPerShot,
    effectiveOptimalRange: effOptimalRange,
    effectiveMaxRange: effMaxRange,
    distanceTiles,
    coverLevel,
    ...(effectiveTargetLimb ? { targetLimb: effectiveTargetLimb } : {}),
    baseAccBp: weaponDef.baseAccBp,
    hitChanceBp,
    burstRoundChancesBp,
    burstRecoilPerRoundBp,
    limbOdds,
    penChanceBp: avgPenChanceBp,
    expectedDamage,
    noiseRadius,
    suppressed,
    modifiers,
  };
}

function rollHitLimb(
  rng: RngState,
  coverLevel: CoverLevel,
  targetLimb?: LimbZone,
  mode: FireMode = 'SNAP'
): { limb: LimbZone; roll: number; next: RngState } {
  const weights = getTargetedLimbWeights(coverLevel, targetLimb, mode);
  const { value: roll, next } = nextRange(rng, 0, 9999);
  let cumulative = 0;
  for (const zone of LIMB_ZONES) {
    cumulative += weights[zone];
    if (roll < cumulative) {
      return { limb: zone, roll, next };
    }
  }
  return { limb: 'ARMS', roll, next };
}

export interface ShotRoundResult {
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
  targetHpAfter: number;
}

export interface ResolveShotInput extends ShotContextInput {
  rng: RngState;
}

export interface ResolveShotResult {
  ok: boolean;
  error?: string;
  roundsFired: number;
  rounds: ShotRoundResult[];
  limbs: Record<LimbZone, LimbState>;
  helmet: ItemInstance | null;
  vest: ItemInstance | null;
  killed: boolean;
  noiseRadius: number;
  suppressed: boolean;
  apCost: number;
  breakdown: ShotBreakdown;
  nextRng: RngState;
}

export function resolveShot(input: ResolveShotInput): ResolveShotResult {
  const breakdown = computeShotBreakdown(input);
  let nextRng = input.rng;
  let defenderLimbs = cloneLimbs(input.defender.limbs);
  let defenderHelmet = input.defender.loadout.helmet ? { ...input.defender.loadout.helmet } : null;
  let defenderVest = input.defender.loadout.vest ? { ...input.defender.loadout.vest } : null;

  if (!breakdown.ok) {
    return {
      ok: false,
      error: breakdown.error,
      roundsFired: 0,
      rounds: [],
      limbs: defenderLimbs,
      helmet: defenderHelmet,
      vest: defenderVest,
      killed: false,
      noiseRadius: breakdown.noiseRadius,
      suppressed: breakdown.suppressed,
      apCost: breakdown.apCost,
      breakdown,
      nextRng,
    };
  }

  const perkMods = getPerkModifiers(input.attacker.perks);
  const modPenBonus = getAttachedModDefs(input.attacker.loadout.weapon).reduce(
    (sum, mod) => sum + (mod.armorPenBonus ? Math.trunc(mod.armorPenBonus) : 0),
    0
  );
  const effPenPower = input.ammoDef.penPower + perkMods.armorPenBonus + modPenBonus;
  const effFleshDamage =
    perkMods.fleshDamageMultBp !== 10000
      ? Math.max(1, Math.floor((input.ammoDef.fleshDamage * perkMods.fleshDamageMultBp) / 10000))
      : input.ammoDef.fleshDamage;

  const rounds: ShotRoundResult[] = [];
  let shellsFired = 0;
  let killed = false;

  for (let shotIndex = 0; shotIndex < breakdown.shotsFired; shotIndex++) {
    if (killed) {
      break;
    }
    shellsFired++;
    const hitChanceBp = breakdown.burstRoundChancesBp[shotIndex] ?? breakdown.hitChanceBp;

    for (let pelletIndex = 0; pelletIndex < breakdown.pelletsPerShot; pelletIndex++) {
      if (killed) {
        break;
      }

      const roundIndex = rounds.length;
      const hitRoll = rollBp(nextRng, hitChanceBp);
      nextRng = hitRoll.next;

      if (!hitRoll.hit) {
        rounds.push({
          roundIndex,
          shotIndex,
          ...(breakdown.pelletsPerShot > 1 ? { pelletIndex } : {}),
          hit: false,
          roll: hitRoll.roll,
          hitChanceBp,
          coverLevel: input.coverLevel,
          fleshDamage: 0,
          bluntDamage: 0,
          bleedApplied: false,
          fractureApplied: false,
          limbBlacked: false,
          overflowDamage: 0,
          targetKilled: false,
          targetHpAfter: totalLimbHp(defenderLimbs),
        });
        continue;
      }

      const limbRoll = rollHitLimb(nextRng, input.coverLevel, breakdown.targetLimb, input.mode);
      nextRng = limbRoll.next;
      const targetLimb = limbRoll.limb;
      const wasAlreadyBlacked = defenderLimbs[targetLimb].blacked;
      const armor = getProtectingArmor(defenderHelmet, defenderVest, targetLimb);

      let armorPenetrated: boolean | undefined;
      let armorClass: number | undefined;
      let armorDurabilityAfter: number | undefined;
      let fleshDamage = 0;
      let bluntDamage = 0;
      let bleedApplied = false;
      let fractureApplied = false;
      let damageToApply = 0;

      if (armor) {
        armorClass = armor.def.armorClass;
        const penChanceBp = computeArmorPenChanceBp(
          effPenPower,
          armor.def.armorClass,
          armor.durability,
          armor.maxDurability
        );
        const penRoll = rollBp(nextRng, penChanceBp);
        nextRng = penRoll.next;

        if (penRoll.hit) {
          armorPenetrated = true;
          const armorWear = Math.floor((input.ammoDef.armorDamage * PEN_ARMOR_WEAR_BP) / 10000);
          armorDurabilityAfter = Math.max(0, armor.durability - armorWear);

          const dmgMultRoll = nextRange(nextRng, PEN_FLESH_MIN_BP, PEN_FLESH_MAX_BP);
          nextRng = dmgMultRoll.next;
          fleshDamage = Math.max(
            1,
            Math.floor((effFleshDamage * dmgMultRoll.value) / 10000)
          );
          damageToApply = fleshDamage;
        } else {
          armorPenetrated = false;
          armorDurabilityAfter = Math.max(0, armor.durability - input.ammoDef.armorDamage);
          bluntDamage = Math.max(
            MIN_BLUNT_DAMAGE,
            Math.floor((effFleshDamage * BLUNT_DAMAGE_BP) / 10000)
          );
          damageToApply = bluntDamage;
        }

        const updatedArmor: ItemInstance = {
          ...armor.item,
          durability: armorDurabilityAfter,
          maxDurability: armor.maxDurability,
        };
        if (armor.slot === 'helmet') {
          defenderHelmet = updatedArmor;
        } else {
          defenderVest = updatedArmor;
        }
      } else {
        fleshDamage = effFleshDamage;
        damageToApply = fleshDamage;
      }

      const dmgResult = applyLimbDamage(defenderLimbs, targetLimb, damageToApply);
      defenderLimbs = dmgResult.limbs;
      killed = dmgResult.killed;

      if (!killed && !wasAlreadyBlacked) {
        const defenderResistBp = Math.min(
          9000,
          Math.max(0, getPerkModifiers(input.defender.perks).bleedAndFractureResistBp)
        );
        const effBleedBp = Math.floor(
          (input.ammoDef.bleedChanceBp * (10000 - defenderResistBp)) / 10000
        );
        const effFractureBp = Math.floor(
          (input.ammoDef.fractureChanceBp * (10000 - defenderResistBp)) / 10000
        );
        if (armorPenetrated === false) {
          const quarteredFractureBp = Math.floor(effFractureBp / 4);
          const fractureRoll = rollBp(nextRng, quarteredFractureBp);
          nextRng = fractureRoll.next;
          if (fractureRoll.hit) {
            defenderLimbs[targetLimb].fractured = true;
            fractureApplied = true;
          }
        } else {
          const bleedRoll = rollBp(nextRng, effBleedBp);
          nextRng = bleedRoll.next;
          if (bleedRoll.hit) {
            defenderLimbs[targetLimb].bleeding = true;
            bleedApplied = true;
          }

          const fractureRoll = rollBp(nextRng, effFractureBp);
          nextRng = fractureRoll.next;
          if (fractureRoll.hit) {
            defenderLimbs[targetLimb].fractured = true;
            fractureApplied = true;
          }
        }
      }

      const roundResult: ShotRoundResult = {
        roundIndex,
        shotIndex,
        ...(breakdown.pelletsPerShot > 1 ? { pelletIndex } : {}),
        hit: true,
        roll: hitRoll.roll,
        hitChanceBp,
        coverLevel: input.coverLevel,
        limb: targetLimb,
        fleshDamage,
        bluntDamage,
        bleedApplied,
        fractureApplied,
        limbBlacked: dmgResult.limbBlacked,
        overflowDamage: dmgResult.overflowDamage,
        targetKilled: killed,
        targetHpAfter: totalLimbHp(defenderLimbs),
      };
      if (armorPenetrated !== undefined) {
        roundResult.armorPenetrated = armorPenetrated;
      }
      if (armorClass !== undefined) {
        roundResult.armorClass = armorClass;
      }
      if (armorDurabilityAfter !== undefined) {
        roundResult.armorDurabilityAfter = armorDurabilityAfter;
      }
      rounds.push(roundResult);
    }
  }

  return {
    ok: true,
    roundsFired: shellsFired,
    rounds,
    limbs: defenderLimbs,
    helmet: defenderHelmet,
    vest: defenderVest,
    killed,
    noiseRadius: breakdown.noiseRadius,
    suppressed: breakdown.suppressed,
    apCost: breakdown.apCost,
    breakdown,
    nextRng,
  };
}
