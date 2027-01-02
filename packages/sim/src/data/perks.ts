import type { BasisPoints, Grams } from '../types/common';
import { MAX_OPERATOR_LEVEL } from '../types/unit';
import type { PerkId } from '../types/unit';

export type PerkTier = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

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
  burstRecoilMultBp: BasisPoints;
  cqbAccBonusBp: BasisPoints;
  highGroundAndRangeAccBonusBp: BasisPoints;
  medApDiscount: number;
  medHealMultBp: BasisPoints;
  searchApDiscount: number;
  grenadeRangeBonus: number;
  grenadeApDiscount: number;
  bleedAndFractureResistBp: BasisPoints;
  suppressionImmune: boolean;
}

export interface PerkTierDef {
  tier: PerkTier;
  unlockLevel: number;
  choices: readonly [PerkDef, PerkDef, PerkDef];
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
  burstRecoilMultBp: BasisPoints;
  cqbAccBonusBp: BasisPoints;
  highGroundAndRangeAccBonusBp: BasisPoints;
  medApDiscount: number;
  medHealMultBp: BasisPoints;
  searchApDiscount: number;
  grenadeRangeBonus: number;
  grenadeApDiscount: number;
  bleedAndFractureResistBp: BasisPoints;
  suppressionImmune: boolean;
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
    burstRecoilMultBp: 10000,
    cqbAccBonusBp: 0,
    highGroundAndRangeAccBonusBp: 0,
    medApDiscount: 0,
    medHealMultBp: 10000,
    searchApDiscount: 0,
    grenadeRangeBonus: 0,
    grenadeApDiscount: 0,
    bleedAndFractureResistBp: 0,
    suppressionImmune: false,
    ...partial,
  };
}

export const PERK_DEFS: readonly PerkDef[] = [
  // --- Tier 1 (Lv 2) ---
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
    id: 'perk_scavenger_hands',
    tier: 1,
    unlockLevel: 2,
    name: 'Fast Hands',
    shortEffect: '-1 Search AP · +2 Pack',
    description: 'Reduces container search cost by 1 AP (min 1) and adds +2 backpack loot slots.',
    searchApDiscount: 1,
    backpackSlotsBonus: 2,
  }),
  // --- Tier 2 (Lv 3) ---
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
    id: 'perk_field_surgeon',
    tier: 2,
    unlockLevel: 3,
    name: 'Field Surgeon',
    shortEffect: '-1 Med AP · +25% Heal',
    description: 'Reduces medical item AP cost by 1 (min 1) and boosts healing amount by +25%.',
    medApDiscount: 1,
    medHealMultBp: 12500,
  }),
  // --- Tier 3 (Lv 4) ---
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
    id: 'perk_point_blank',
    tier: 3,
    unlockLevel: 4,
    name: 'Room Clearer',
    shortEffect: '+12% CQB · -25% Recoil',
    description: 'Grants +12% accuracy within 5 tiles and reduces burst recoil by 25%.',
    cqbAccBonusBp: 1200,
    burstRecoilMultBp: 7500,
  }),
  // --- Tier 4 (Lv 5) ---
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
  makePerkDef({
    id: 'perk_grenadier',
    tier: 4,
    unlockLevel: 5,
    name: 'Grenadier',
    shortEffect: '-1 Throw AP · +3t Rng · +2 Rig',
    description:
      'Reduces grenade throw cost by 1 AP (min 1), adds +3 tiles throw range, and grants +2 rig slots.',
    grenadeApDiscount: 1,
    grenadeRangeBonus: 3,
    rigSlotsBonus: 2,
  }),
  // --- Tier 5 (Lv 6) ---
  makePerkDef({
    id: 'perk_stabilized_burst',
    tier: 5,
    unlockLevel: 6,
    name: 'Recoil Mastery',
    shortEffect: '-40% Burst Recoil · +5% Acc',
    description: 'Slashes cumulative burst recoil by 40% and increases base accuracy by +5%.',
    burstRecoilMultBp: 6000,
    accuracyBonusBp: 500,
  }),
  makePerkDef({
    id: 'perk_eagle_eye',
    tier: 5,
    unlockLevel: 6,
    name: 'Eagle Eye',
    shortEffect: '+3 Vision · +12% High/Long',
    description:
      'Adds +3 vision range and +12% accuracy when firing from high ground or at 10+ tiles.',
    visionBonus: 3,
    highGroundAndRangeAccBonusBp: 1200,
  }),
  makePerkDef({
    id: 'perk_trauma_hardened',
    tier: 5,
    unlockLevel: 6,
    name: 'Trauma Hardened',
    shortEffect: '-50% Bleed/Frac · +15 Thorax',
    description: 'Cuts incoming bleed and fracture chances by 50% and adds +15 Thorax HP.',
    bleedAndFractureResistBp: 5000,
    thoraxHpBonus: 15,
  }),
  // --- Tier 6 (Lv 7) ---
  makePerkDef({
    id: 'perk_unbreakable',
    tier: 6,
    unlockLevel: 7,
    name: 'Unbreakable',
    shortEffect: 'Suppress Immune · +10 All HP',
    description: 'Grants immunity to suppression accuracy penalties and +10 HP to every limb.',
    suppressionImmune: true,
    thoraxHpBonus: 10,
    otherLimbHpBonus: 10,
  }),
  makePerkDef({
    id: 'perk_pack_rat',
    tier: 6,
    unlockLevel: 7,
    name: 'Master Quartermaster',
    shortEffect: '+8 kg · +4 Rig · +4 Pack',
    description:
      'Adds +8 kg carry capacity, +4 rig slots, +4 pack slots, and softens heavy AP penalty by 1.',
    carryCapacityBonusG: 8000,
    rigSlotsBonus: 4,
    backpackSlotsBonus: 4,
    heavyApPenaltyReduction: 1,
  }),
  makePerkDef({
    id: 'perk_combat_medic',
    tier: 6,
    unlockLevel: 7,
    name: 'Combat Triage',
    shortEffect: '-1 Med AP · +35% Heal · -1 Search',
    description:
      'Reduces med AP cost by 1, boosts healing by +35%, and reduces container search cost by 1 AP.',
    medApDiscount: 1,
    medHealMultBp: 13500,
    searchApDiscount: 1,
  }),
  // --- Tier 7 (Lv 8) ---
  makePerkDef({
    id: 'perk_ballistic_expert',
    tier: 7,
    unlockLevel: 8,
    name: 'Ballistic Expert',
    shortEffect: '+10 Pen · +10% Aim/OW',
    description:
      'Adds +10 effective armor penetration power and +10% accuracy on Aimed and Overwatch shots.',
    armorPenBonus: 10,
    aimedAndOverwatchAccBonusBp: 1000,
  }),
  makePerkDef({
    id: 'perk_cqb_predator',
    tier: 7,
    unlockLevel: 8,
    name: 'CQB Predator',
    shortEffect: '+15% CQB · +15% DMG · -1 Rld',
    description:
      'Grants +15% accuracy within 5 tiles, +15% flesh damage, and -1 AP reload/pack/unload.',
    cqbAccBonusBp: 1500,
    fleshDamageMultBp: 11500,
    reloadApDiscount: 1,
  }),
  makePerkDef({
    id: 'perk_marathon_runner',
    tier: 7,
    unlockLevel: 8,
    name: 'Marathon Runner',
    shortEffect: '+2 Max AP · -2 Sprint Noise · +4 kg',
    description: 'Grants +2 Max AP, cuts sprint noise by 2 tiles, and adds +4 kg carry capacity.',
    maxApBonus: 2,
    sprintNoiseReduction: 2,
    carryCapacityBonusG: 4000,
  }),
  // --- Tier 8 (Lv 9) ---
  makePerkDef({
    id: 'perk_executioner',
    tier: 8,
    unlockLevel: 9,
    name: 'Executioner',
    shortEffect: '+20% DMG · +8% Acc',
    description: 'Increases flesh damage by +20% and base hit chance by +8% on all shots.',
    fleshDamageMultBp: 12000,
    accuracyBonusBp: 800,
  }),
  makePerkDef({
    id: 'perk_shadow_stalker',
    tier: 8,
    unlockLevel: 9,
    name: 'Shadow Stalker',
    shortEffect: 'Stealth · +3 Vision · +12% Aim/OW',
    description:
      'Removes heavy/stair walk noise, cuts sprint noise by 3t, adds +3 vision and +12% Aim/OW acc.',
    silentHeavyAndStairs: true,
    sprintNoiseReduction: 3,
    visionBonus: 3,
    aimedAndOverwatchAccBonusBp: 1200,
  }),
  makePerkDef({
    id: 'perk_juggernaut_frame',
    tier: 8,
    unlockLevel: 9,
    name: 'Juggernaut Frame',
    shortEffect: '+25 Thorax · +15 Limbs · -50% Bleed/Frac',
    description:
      'Adds +25 Thorax HP, +15 HP to other limbs, and cuts bleed/fracture chances by 50%.',
    thoraxHpBonus: 25,
    otherLimbHpBonus: 15,
    bleedAndFractureResistBp: 5000,
  }),
  // --- Tier 9 (Lv 10) ---
  makePerkDef({
    id: 'perk_apex_operator',
    tier: 9,
    unlockLevel: 10,
    name: 'Apex Operator',
    shortEffect: '+2 Max AP · +10% Acc · +10% DMG',
    description: 'Peak conditioning: +2 Max AP, +10% accuracy, and +10% flesh damage on all hits.',
    maxApBonus: 2,
    accuracyBonusBp: 1000,
    fleshDamageMultBp: 11000,
  }),
  makePerkDef({
    id: 'perk_reaper_protocol',
    tier: 9,
    unlockLevel: 10,
    name: 'Reaper Protocol',
    shortEffect: '+12 Pen · -40% Recoil · No Suppress',
    description:
      'Adds +12 armor penetration, cuts burst recoil by 40%, and grants suppression immunity.',
    armorPenBonus: 12,
    burstRecoilMultBp: 6000,
    suppressionImmune: true,
  }),
  makePerkDef({
    id: 'perk_ghost_commander',
    tier: 9,
    unlockLevel: 10,
    name: 'Ghost Commander',
    shortEffect: '+4 Vision · +15% High/Long · -1 Util AP',
    description:
      'Adds +4 vision, +15% high/long-range acc, +2t throw range, and -1 Throw/Search AP.',
    visionBonus: 4,
    highGroundAndRangeAccBonusBp: 1500,
    grenadeApDiscount: 1,
    grenadeRangeBonus: 2,
    searchApDiscount: 1,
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
    choices: [
      PERK_MAP.perk_tactical_stride,
      PERK_MAP.perk_deadeye,
      PERK_MAP.perk_scavenger_hands,
    ],
  },
  {
    tier: 2,
    unlockLevel: 3,
    choices: [
      PERK_MAP.perk_ghost_step,
      PERK_MAP.perk_sleight_of_hand,
      PERK_MAP.perk_field_surgeon,
    ],
  },
  {
    tier: 3,
    unlockLevel: 4,
    choices: [
      PERK_MAP.perk_mule_frame,
      PERK_MAP.perk_iron_nerves,
      PERK_MAP.perk_point_blank,
    ],
  },
  {
    tier: 4,
    unlockLevel: 5,
    choices: [
      PERK_MAP.perk_quickdraw,
      PERK_MAP.perk_armor_piercer,
      PERK_MAP.perk_grenadier,
    ],
  },
  {
    tier: 5,
    unlockLevel: 6,
    choices: [
      PERK_MAP.perk_stabilized_burst,
      PERK_MAP.perk_eagle_eye,
      PERK_MAP.perk_trauma_hardened,
    ],
  },
  {
    tier: 6,
    unlockLevel: 7,
    choices: [
      PERK_MAP.perk_unbreakable,
      PERK_MAP.perk_pack_rat,
      PERK_MAP.perk_combat_medic,
    ],
  },
  {
    tier: 7,
    unlockLevel: 8,
    choices: [
      PERK_MAP.perk_ballistic_expert,
      PERK_MAP.perk_cqb_predator,
      PERK_MAP.perk_marathon_runner,
    ],
  },
  {
    tier: 8,
    unlockLevel: 9,
    choices: [
      PERK_MAP.perk_executioner,
      PERK_MAP.perk_shadow_stalker,
      PERK_MAP.perk_juggernaut_frame,
    ],
  },
  {
    tier: 9,
    unlockLevel: 10,
    choices: [
      PERK_MAP.perk_apex_operator,
      PERK_MAP.perk_reaper_protocol,
      PERK_MAP.perk_ghost_commander,
    ],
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
  const safeLevel = Math.max(1, Math.min(MAX_OPERATOR_LEVEL, Math.floor(level)));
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
  const safeLevel = Math.max(1, Math.min(MAX_OPERATOR_LEVEL, Math.floor(level)));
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
  let burstRecoilMultBp = 10000;
  let cqbAccBonusBp = 0;
  let highGroundAndRangeAccBonusBp = 0;
  let medApDiscount = 0;
  let medHealMultBp = 10000;
  let searchApDiscount = 0;
  let grenadeRangeBonus = 0;
  let grenadeApDiscount = 0;
  let bleedAndFractureResistBp = 0;
  let suppressionImmune = false;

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
      if (def.burstRecoilMultBp !== 10000) {
        burstRecoilMultBp = Math.floor((burstRecoilMultBp * def.burstRecoilMultBp) / 10000);
      }
      cqbAccBonusBp += def.cqbAccBonusBp;
      highGroundAndRangeAccBonusBp += def.highGroundAndRangeAccBonusBp;
      medApDiscount += def.medApDiscount;
      if (def.medHealMultBp !== 10000) {
        medHealMultBp = Math.floor((medHealMultBp * def.medHealMultBp) / 10000);
      }
      searchApDiscount += def.searchApDiscount;
      grenadeRangeBonus += def.grenadeRangeBonus;
      grenadeApDiscount += def.grenadeApDiscount;
      bleedAndFractureResistBp += def.bleedAndFractureResistBp;
      if (def.suppressionImmune) suppressionImmune = true;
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
    burstRecoilMultBp,
    cqbAccBonusBp,
    highGroundAndRangeAccBonusBp,
    medApDiscount,
    medHealMultBp,
    searchApDiscount,
    grenadeRangeBonus,
    grenadeApDiscount,
    bleedAndFractureResistBp,
    suppressionImmune,
  };
}
