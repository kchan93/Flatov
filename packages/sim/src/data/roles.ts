import type { BasisPoints, Grams, ItemDefId } from '../types/common';
import { MAX_OPERATOR_LEVEL } from '../types/unit';
import type { LimbState, LimbZone, Loadout, OperatorRole, PerkId } from '../types/unit';
import { getLoadoutCarryBonusG } from './inventory';
import { getPerkModifiers } from './perks';

export { MAX_OPERATOR_LEVEL };

export const BASE_OPERATOR_LIMBS: Readonly<Record<LimbZone, number>> = {
  HEAD: 35,
  THORAX: 85,
  ARMS: 70,
  LEGS: 70,
};

export const BASE_CARRY_CAPACITY_G: Grams = 24000;
export const BASE_MAX_AP = 12;
export const BASE_VISION_RANGE = 10;

export const XP_LEVEL_THRESHOLDS = [
  0, 150, 350, 650, 1000, 1450, 2000, 2650, 3400, 4250,
] as const;

const LEVEL_MAX_AP_BONUS = [0, 1, 1, 2, 3, 3, 4, 4, 5, 6] as const;

export interface LevelBonuses {
  level: number;
  accuracyBonusBp: BasisPoints;
  carryCapacityBonusG: Grams;
  thoraxHpBonus: number;
  maxApBonus: number;
}

export interface RoleDef {
  id: OperatorRole;
  name: string;
  shortName: string;
  description: string;
  carryCapacityBonusG: Grams;
  accuracyBonusBp: BasisPoints;
  visionBonus: number;
  breachApDiscount: number;
  /** CQB accuracy bonus applied at <= 5 tiles. */
  cqbAccBonusBp: BasisPoints;
  reloadApDiscount: number;
  /** Multiplier in basis points applied to weapon burst recoil (10000 = 1.0x, 5000 = 0.5x). */
  burstRecoilMultBp: BasisPoints;
  aimedAccBonusBp: BasisPoints;
  highGroundAccBonusBp: BasisPoints;
  medApDiscount: number;
  /** Multiplier in basis points applied to IFAK heal amount (10000 = 1.0x, 12500 = 1.25x). */
  ifakHealMultBp: BasisPoints;
  defaultWeaponDefId: ItemDefId;
  defaultAmmoDefId: ItemDefId;
  defaultMagDefId: ItemDefId;
  defaultMedDefIds: ItemDefId[];
}

export const ROLE_DEFS: Readonly<Record<OperatorRole, RoleDef>> = Object.freeze({
  pointman: {
    id: 'pointman',
    name: 'Pointman',
    shortName: 'PTM',
    description: 'Door-breaching specialist built for close-quarters entry and stagger plays.',
    carryCapacityBonusG: 0,
    accuracyBonusBp: 0,
    visionBonus: 0,
    breachApDiscount: 1,
    cqbAccBonusBp: 1000,
    reloadApDiscount: 0,
    burstRecoilMultBp: 10000,
    aimedAccBonusBp: 0,
    highGroundAccBonusBp: 0,
    medApDiscount: 0,
    ifakHealMultBp: 10000,
    defaultWeaponDefId: 'wpn_saiga12',
    defaultAmmoDefId: 'ammo_12ga_buck',
    defaultMagDefId: 'mag_saiga_8',
    defaultMedDefIds: ['med_bandage', 'med_painkiller'],
  },
  rifleman: {
    id: 'rifleman',
    name: 'Rifleman',
    shortName: 'RFL',
    description: 'Balanced frontline operator suited for burst suppression and flanking.',
    carryCapacityBonusG: 0,
    accuracyBonusBp: 0,
    visionBonus: 0,
    breachApDiscount: 0,
    cqbAccBonusBp: 0,
    reloadApDiscount: 1,
    burstRecoilMultBp: 5000,
    aimedAccBonusBp: 0,
    highGroundAccBonusBp: 0,
    medApDiscount: 0,
    ifakHealMultBp: 10000,
    defaultWeaponDefId: 'wpn_ak74m',
    defaultAmmoDefId: 'ammo_545_fmj',
    defaultMagDefId: 'mag_ak74_30',
    defaultMedDefIds: ['med_bandage', 'med_ifak'],
  },
  marksman: {
    id: 'marksman',
    name: 'Marksman',
    shortName: 'MRK',
    description: 'Long-range overwatch specialist with high precision and extended sightlines.',
    carryCapacityBonusG: 0,
    accuracyBonusBp: 0,
    visionBonus: 2,
    breachApDiscount: 0,
    cqbAccBonusBp: 0,
    reloadApDiscount: 0,
    burstRecoilMultBp: 10000,
    aimedAccBonusBp: 1000,
    highGroundAccBonusBp: 1000,
    medApDiscount: 0,
    ifakHealMultBp: 10000,
    defaultWeaponDefId: 'wpn_sr25',
    defaultAmmoDefId: 'ammo_762_fmj',
    defaultMagDefId: 'mag_sr25_10',
    defaultMedDefIds: ['med_bandage', 'med_splint'],
  },
  medic: {
    id: 'medic',
    name: 'Medic',
    shortName: 'MED',
    description: 'Field trauma specialist with +4 kg carry capacity and enhanced trauma care.',
    carryCapacityBonusG: 4000,
    accuracyBonusBp: 0,
    visionBonus: 0,
    breachApDiscount: 0,
    cqbAccBonusBp: 0,
    reloadApDiscount: 0,
    burstRecoilMultBp: 10000,
    aimedAccBonusBp: 0,
    highGroundAccBonusBp: 0,
    medApDiscount: 1,
    ifakHealMultBp: 12500,
    defaultWeaponDefId: 'wpn_mp5k',
    defaultAmmoDefId: 'ammo_9x19_fmj',
    defaultMagDefId: 'mag_mp5_24',
    defaultMedDefIds: ['med_ifak', 'med_bandage', 'med_splint', 'med_painkiller'],
  },
});

export const OPERATOR_ROLE_LIST: readonly RoleDef[] = [
  ROLE_DEFS.pointman,
  ROLE_DEFS.rifleman,
  ROLE_DEFS.marksman,
  ROLE_DEFS.medic,
];

export function getRoleDef(role: OperatorRole): RoleDef {
  return ROLE_DEFS[role];
}

export function getLevelFromXp(xp: number): number {
  const safeXp = Math.max(0, Math.floor(xp));
  let level = 1;
  for (let i = 0; i < XP_LEVEL_THRESHOLDS.length; i++) {
    const threshold = XP_LEVEL_THRESHOLDS[i];
    if (threshold !== undefined && safeXp >= threshold) {
      level = i + 1;
    }
  }
  return Math.min(MAX_OPERATOR_LEVEL, level);
}

/**
 * Per-level bonuses above Lv 1 (Lv 1–10):
 * - Accuracy: +400 bp/level through Lv 5, then +200 bp/level Lv 6–10
 * - Carry capacity: +1000 g/level (+1 kg/level)
 * - Thorax HP: +5/level
 * - Max AP scaling: 12, 13, 13, 14, 15, 15, 16, 16, 17, 18
 */
export function getLevelBonuses(level: number): LevelBonuses {
  const clamped = Math.max(1, Math.min(MAX_OPERATOR_LEVEL, Math.floor(level)));
  const levelsAboveOne = clamped - 1;
  return {
    level: clamped,
    accuracyBonusBp:
      clamped <= 5 ? levelsAboveOne * 400 : 1600 + (clamped - 5) * 200,
    carryCapacityBonusG: levelsAboveOne * 1000,
    thoraxHpBonus: levelsAboveOne * 5,
    maxApBonus: LEVEL_MAX_AP_BONUS[clamped - 1] ?? 0,
  };
}

export function getOperatorLimbMaxHp(
  level: number,
  perks?: readonly PerkId[]
): Record<LimbZone, number> {
  const lvl = getLevelBonuses(level);
  const pMods = getPerkModifiers(perks);
  return {
    HEAD: BASE_OPERATOR_LIMBS.HEAD + pMods.otherLimbHpBonus,
    THORAX: BASE_OPERATOR_LIMBS.THORAX + lvl.thoraxHpBonus + pMods.thoraxHpBonus,
    ARMS: BASE_OPERATOR_LIMBS.ARMS + pMods.otherLimbHpBonus,
    LEGS: BASE_OPERATOR_LIMBS.LEGS + pMods.otherLimbHpBonus,
  };
}

export function getOperatorVisionRange(
  role: OperatorRole,
  opticVision = 0,
  perks?: readonly PerkId[]
): number {
  return (
    BASE_VISION_RANGE +
    ROLE_DEFS[role].visionBonus +
    Math.max(0, Math.trunc(opticVision)) +
    getPerkModifiers(perks).visionBonus
  );
}

export function createBaseLimbs(thoraxHpBonus = 0): Record<LimbZone, LimbState> {
  const thoraxMax = BASE_OPERATOR_LIMBS.THORAX + Math.max(0, Math.trunc(thoraxHpBonus));
  return {
    HEAD: {
      hp: BASE_OPERATOR_LIMBS.HEAD,
      maxHp: BASE_OPERATOR_LIMBS.HEAD,
      bleeding: false,
      fractured: false,
      blacked: false,
    },
    THORAX: {
      hp: thoraxMax,
      maxHp: thoraxMax,
      bleeding: false,
      fractured: false,
      blacked: false,
    },
    ARMS: {
      hp: BASE_OPERATOR_LIMBS.ARMS,
      maxHp: BASE_OPERATOR_LIMBS.ARMS,
      bleeding: false,
      fractured: false,
      blacked: false,
    },
    LEGS: {
      hp: BASE_OPERATOR_LIMBS.LEGS,
      maxHp: BASE_OPERATOR_LIMBS.LEGS,
      bleeding: false,
      fractured: false,
      blacked: false,
    },
  };
}

export function getOperatorMaxCarryCapacityG(
  role: OperatorRole,
  level: number,
  loadout?: Pick<Loadout, 'rig' | 'backpack'> | null,
  perks?: readonly PerkId[]
): Grams {
  return (
    BASE_CARRY_CAPACITY_G +
    ROLE_DEFS[role].carryCapacityBonusG +
    getLevelBonuses(level).carryCapacityBonusG +
    getLoadoutCarryBonusG(loadout) +
    getPerkModifiers(perks).carryCapacityBonusG
  );
}

export function getOperatorMaxAp(level: number, perks?: readonly PerkId[]): number {
  return BASE_MAX_AP + getLevelBonuses(level).maxApBonus + getPerkModifiers(perks).maxApBonus;
}
