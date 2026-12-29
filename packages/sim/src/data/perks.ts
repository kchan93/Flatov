import type { BasisPoints, Grams } from '../types/common';
import type { PerkId } from '../types/unit';

export type PerkTier = 1 | 2 | 3 | 4;

export interface PerkDef {
  id: PerkId;
  tier: PerkTier;
  unlockLevel: number;
  name: string;
  shortEffect: string;
  description: string;
  walkApDiscount: number;
  accuracyBonusBp: BasisPoints;
  visionBonus: number;
  silentHeavyAndStairs: boolean;
  sprintNoiseReduction: number;
  reloadApDiscount: number;
  rigSlotsBonus: number;
  carryCapacityBonusG: Grams;
  backpackSlotsBonus: number;
  heavyApPenaltyReduction: number;
  thoraxHpBonus: number;
  otherLimbHpBonus: number;
  aimedAndOverwatchAccBonusBp: BasisPoints;
  shotApDiscount: number;
  maxApBonus: number;
  armorPenBonus: number;
  fleshDamageMultBp: BasisPoints;
}

export interface PerkTierDef {
  tier: PerkTier;
  unlockLevel: number;
  choices: readonly [PerkDef, PerkDef];
}

export interface AggregatedPerkModifiers {
  walkApDiscount: number;
  accuracyBonusBp: BasisPoints;
  visionBonus: number;
  silentHeavyAndStairs: boolean;
  sprintNoiseReduction: number;
  reloadApDiscount: number;
  rigSlotsBonus: number;
  carryCapacityBonusG: Grams;
  backpackSlotsBonus: number;
  heavyApPenaltyReduction: number;
  thoraxHpBonus: number;
  otherLimbHpBonus: number;
  aimedAndOverwatchAccBonusBp: BasisPoints;
  shotApDiscount: number;
  maxApBonus: number;
  armorPenBonus: number;
  fleshDamageMultBp: BasisPoints;
}

function makePerkDef(
  partial: Pick<PerkDef, 'id' | 'tier' | 'unlockLevel' | 'name' | 'shortEffect' | 'description'> &
    Partial<Omit<PerkDef, 'id' | 'tier' | 'unlockLevel' | 'name' | 'shortEffect' | 'description'>>
): PerkDef {
  return {
    walkApDiscount: 0,
    accuracyBonusBp: 0,
    visionBonus: 0,
    silentHeavyAndStairs: false,
    sprintNoiseReduction: 0,
    reloadApDiscount: 0,
    rigSlotsBonus: 0,
    carryCapacityBonusG: 0,
    backpackSlotsBonus: 0,
    heavyApPenaltyReduction: 0,
    thoraxHpBonus: 0,
    otherLimbHpBonus: 0,
    aimedAndOverwatchAccBonusBp: 0,
    shotApDiscount: 0,
    maxApBonus: 0,
    armorPenBonus: 0,
    fleshDamageMultBp: 10000,
    ...partial,
  };
}

export const PERK_DEFS: readonly PerkDef[] = [
  makePerkDef({
    id: 'perk_tactical_stride',
    tier: 1,
    unlockLevel: 2,
    name: 'Tactical Stride',
    shortEffect: '-1 Walk/Stair AP',
    description:
      'Reduces walk (2→1 ortho, 3→2 diag) and stair (3→2) AP costs by 1 while not overweight.',
    walkApDiscount: 1,
  }),
  makePerkDef({
    id: 'perk_deadeye',
    tier: 1,
    unlockLevel: 2,
    name: 'Deadeye',
    shortEffect: '+8% Accuracy',
    description: 'Increases base hit chance on all shots by +8%.',
    accuracyBonusBp: 800,
  }),
  makePerkDef({
    id: 'perk_ghost_step',
    tier: 2,
    unlockLevel: 3,
    name: 'Ghost Step',
    shortEffect: 'Stealth +2 Vision',
    description:
      'Removes heavy-walk and stair-walk noise, reduces sprint noise by 3 tiles, and adds +2 vision.',
    visionBonus: 2,
    silentHeavyAndStairs: true,
    sprintNoiseReduction: 3,
  }),
  makePerkDef({
    id: 'perk_sleight_of_hand',
    tier: 2,
    unlockLevel: 3,
    name: 'Sleight of Hand',
    shortEffect: '-1 Reload AP · +2 Rig Slots',
    description:
      'Reduces reload, mag pack, and mag unload costs by 1 AP (min 1) and adds +2 rig slots.',
    reloadApDiscount: 1,
    rigSlotsBonus: 2,
  }),
  makePerkDef({
    id: 'perk_mule_frame',
    tier: 3,
    unlockLevel: 4,
    name: 'Mule Frame',
    shortEffect: '+6 kg · +4 Pack Slots',
    description:
      'Adds +6 kg carry capacity, +4 backpack loot slots, and softens heavy encumbrance AP penalty by 1.',
    carryCapacityBonusG: 6000,
    backpackSlotsBonus: 4,
    heavyApPenaltyReduction: 1,
  }),
  makePerkDef({
    id: 'perk_iron_nerves',
    tier: 3,
    unlockLevel: 4,
    name: 'Iron Nerves',
    shortEffect: '+HP · +10% Aim/OW Acc',
    description:
      'Grants +15 Thorax HP, +10 HP to other limbs, and +10% accuracy on Aimed and Overwatch shots.',
    thoraxHpBonus: 15,
    otherLimbHpBonus: 10,
    aimedAndOverwatchAccBonusBp: 1000,
  }),
  makePerkDef({
    id: 'perk_quickdraw',
    tier: 4,
    unlockLevel: 5,
    name: 'Quickdraw',
    shortEffect: '-1 Shot AP · +1 Max AP',
    description: 'Reduces Snap and Aimed shot costs by 1 AP (min 2) and grants +1 Max AP.',
    shotApDiscount: 1,
    maxApBonus: 1,
  }),
  makePerkDef({
    id: 'perk_armor_piercer',
    tier: 4,
    unlockLevel: 5,
    name: 'Armor Piercer',
    shortEffect: '+8 Pen · +15% DMG',
    description: 'Adds +8 effective armor penetration power and +15% flesh damage on all hits.',
    armorPenBonus: 8,
    fleshDamageMultBp: 11500,
  }),
];

const PERK_MAP: Readonly<Record<PerkId, PerkDef>> = Object.freeze(
  PERK_DEFS.reduce<Record<PerkId, PerkDef>>((acc, def) => {
    acc[def.id] = def;
    return acc;
  }, {} as Record<PerkId, PerkDef>)
);

export const PERK_TIERS: readonly PerkTierDef[] = Object.freeze([
  {
    tier: 1,
    unlockLevel: 2,
    choices: [PERK_MAP.perk_tactical_stride, PERK_MAP.perk_deadeye],
  },
  {
    tier: 2,
    unlockLevel: 3,
    choices: [PERK_MAP.perk_ghost_step, PERK_MAP.perk_sleight_of_hand],
  },
  {
    tier: 3,
    unlockLevel: 4,
    choices: [PERK_MAP.perk_mule_frame, PERK_MAP.perk_iron_nerves],
  },
  {
    tier: 4,
    unlockLevel: 5,
    choices: [PERK_MAP.perk_quickdraw, PERK_MAP.perk_armor_piercer],
  },
]);

export function getPerkDef(id: PerkId | string): PerkDef | undefined {
  return (PERK_MAP as Readonly<Record<string, PerkDef | undefined>>)[id];
}

export function hasPerk(perks: readonly PerkId[] | undefined, id: PerkId): boolean {
  return perks !== undefined && perks.includes(id);
}

export function sanitizePerks(level: number, rawPerks: readonly string[] | undefined): PerkId[] {
  if (!Array.isArray(rawPerks) || rawPerks.length === 0) {
    return [];
  }
  const safeLevel = Math.max(1, Math.min(5, Math.floor(level)));
  const byTier = new Map<PerkTier, PerkId>();
  for (const rawId of rawPerks) {
    if (typeof rawId !== 'string') continue;
    const def = getPerkDef(rawId);
    if (!def) continue;
    if (def.unlockLevel > safeLevel) continue;
    if (!byTier.has(def.tier)) {
      byTier.set(def.tier, def.id);
    }
  }
  return Array.from(byTier.entries())
    .sort((a, b) => a[0] - b[0])
    .map((entry) => entry[1]);
}

export function getUnspentPerkTiers(
  level: number,
  perks: readonly PerkId[] | undefined
): PerkTier[] {
  const safeLevel = Math.max(1, Math.min(5, Math.floor(level)));
  const pickedTiers = new Set<PerkTier>();
  if (perks) {
    for (const id of perks) {
      const def = getPerkDef(id);
      if (def) {
        pickedTiers.add(def.tier);
      }
    }
  }
  const unspent: PerkTier[] = [];
  for (const t of PERK_TIERS) {
    if (safeLevel >= t.unlockLevel && !pickedTiers.has(t.tier)) {
      unspent.push(t.tier);
    }
  }
  return unspent;
}

export function getPerkModifiers(perks?: readonly PerkId[]): AggregatedPerkModifiers {
  let walkApDiscount = 0;
  let accuracyBonusBp = 0;
  let visionBonus = 0;
  let silentHeavyAndStairs = false;
  let sprintNoiseReduction = 0;
  let reloadApDiscount = 0;
  let rigSlotsBonus = 0;
  let carryCapacityBonusG = 0;
  let backpackSlotsBonus = 0;
  let heavyApPenaltyReduction = 0;
  let thoraxHpBonus = 0;
  let otherLimbHpBonus = 0;
  let aimedAndOverwatchAccBonusBp = 0;
  let shotApDiscount = 0;
  let maxApBonus = 0;
  let armorPenBonus = 0;
  let fleshDamageMultBp = 10000;

  if (perks) {
    for (const id of perks) {
      const def = getPerkDef(id);
      if (!def) continue;
      walkApDiscount += def.walkApDiscount;
      accuracyBonusBp += def.accuracyBonusBp;
      visionBonus += def.visionBonus;
      if (def.silentHeavyAndStairs) silentHeavyAndStairs = true;
      sprintNoiseReduction += def.sprintNoiseReduction;
      reloadApDiscount += def.reloadApDiscount;
      rigSlotsBonus += def.rigSlotsBonus;
      carryCapacityBonusG += def.carryCapacityBonusG;
      backpackSlotsBonus += def.backpackSlotsBonus;
      heavyApPenaltyReduction += def.heavyApPenaltyReduction;
      thoraxHpBonus += def.thoraxHpBonus;
      otherLimbHpBonus += def.otherLimbHpBonus;
      aimedAndOverwatchAccBonusBp += def.aimedAndOverwatchAccBonusBp;
      shotApDiscount += def.shotApDiscount;
      maxApBonus += def.maxApBonus;
      armorPenBonus += def.armorPenBonus;
      if (def.fleshDamageMultBp !== 10000) {
        fleshDamageMultBp = Math.floor((fleshDamageMultBp * def.fleshDamageMultBp) / 10000);
      }
    }
  }

  return {
    walkApDiscount,
    accuracyBonusBp,
    visionBonus,
    silentHeavyAndStairs,
    sprintNoiseReduction,
    reloadApDiscount,
    rigSlotsBonus,
    carryCapacityBonusG,
    backpackSlotsBonus,
    heavyApPenaltyReduction,
    thoraxHpBonus,
    otherLimbHpBonus,
    aimedAndOverwatchAccBonusBp,
    shotApDiscount,
    maxApBonus,
    armorPenBonus,
    fleshDamageMultBp,
  };
}
