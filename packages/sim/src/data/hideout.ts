import type {
  CampaignState,
  EquipmentSlot,
  HideoutState,
  HideoutStationId,
  OperatorRosterEntry,
  TraderLoyaltyLevel,
} from '../types/campaign';
import type { BasisPoints, Credits, ItemDefId } from '../types/common';
import type { ItemInstance } from '../types/items';
import { getItemDef } from './catalog';

export const MAX_HIDEOUT_STATION_LEVEL = 3;
export const BASE_INSURANCE_RATE_BP: BasisPoints = 1800;
export const TRADER_LOYALTY_THRESHOLDS: readonly [number, number, number] = [0, 250, 600];
export const INSURABLE_SLOTS: readonly EquipmentSlot[] = [
  'weapon',
  'helmet',
  'vest',
  'rig',
  'backpack',
];

export interface HideoutStationLevelDef {
  level: 1 | 2 | 3;
  costCredits: Credits;
  salvageDefId: ItemDefId;
  salvageDiscountCredits: Credits;
  summary: string;
}

export interface HideoutStationDef {
  id: HideoutStationId;
  name: string;
  shortName: string;
  description: string;
  levels: readonly [HideoutStationLevelDef, HideoutStationLevelDef, HideoutStationLevelDef];
}

export interface HideoutModifiers {
  clinicDiscountBp: BasisPoints;
  postRaidHpRecoveryBp: BasisPoints;
  postRaidCureBleed: boolean;
  postRaidCureFracture: boolean;
  repairDiscountBp: BasisPoints;
  craftDiscountBp: BasisPoints;
  contractCreditBonusBp: BasisPoints;
  repBonusBp: BasisPoints;
  insuranceDiscountBp: BasisPoints;
  sellRatioBp: BasisPoints;
  extractedXpBonusBp: BasisPoints;
}

export interface HideoutUpgradeQuote {
  stationId: HideoutStationId;
  currentLevel: number;
  nextLevel: number | null;
  maxLevel: number;
  baseCredits: Credits;
  salvageDefId: ItemDefId | null;
  salvageDiscountCredits: Credits;
  hasSalvageInStash: boolean;
  discountedCredits: Credits;
}

export interface WorkbenchRecipeInput {
  defId: ItemDefId;
  quantity: number;
}

export interface WorkbenchRecipeDef {
  id: string;
  name: string;
  requiredWorkbenchLevel: 1 | 2 | 3;
  inputs: readonly WorkbenchRecipeInput[];
  creditCost: Credits;
  outputDefId: ItemDefId;
  outputQuantity: number;
  description: string;
}

export const HIDEOUT_STATION_DEFS: Readonly<Record<HideoutStationId, HideoutStationDef>> = {
  medstation: {
    id: 'medstation',
    name: 'Medstation',
    shortName: 'Medstation',
    description: 'Reduces Field Clinic fees and passively stabilizes surviving operators after extraction.',
    levels: [
      {
        level: 1,
        costCredits: 4000,
        salvageDefId: 'val_meds_case',
        salvageDiscountCredits: 1500,
        summary: '-20% Clinic cost · +15% post-raid HP recovery · Auto-cures bleeds',
      },
      {
        level: 2,
        costCredits: 9000,
        salvageDefId: 'val_meds_case',
        salvageDiscountCredits: 2500,
        summary: '-35% Clinic cost · +35% post-raid HP recovery',
      },
      {
        level: 3,
        costCredits: 16000,
        salvageDefId: 'val_meds_case',
        salvageDiscountCredits: 4500,
        summary: '-50% Clinic cost · +60% post-raid HP recovery · Auto-cures fractures',
      },
    ],
  },
  workbench: {
    id: 'workbench',
    name: 'Workbench',
    shortName: 'Workbench',
    description: 'Cuts Armor Workshop repair fees and unlocks AP ammo, grenade, and IFAK crafting.',
    levels: [
      {
        level: 1,
        costCredits: 4500,
        salvageDefId: 'val_bolts',
        salvageDiscountCredits: 1200,
        summary: '-20% Armor repair cost · Unlocks Lv 1 AP ammo & tactical grenades',
      },
      {
        level: 2,
        costCredits: 10000,
        salvageDefId: 'val_vintage_optics',
        salvageDiscountCredits: 2500,
        summary: '-35% Armor repair cost · Unlocks Lv 2 heavy AP ammo & RGO Frag',
      },
      {
        level: 3,
        costCredits: 18000,
        salvageDefId: 'val_gpu',
        salvageDiscountCredits: 5000,
        summary: '-50% Armor repair cost · -20% craft cost · Unlocks IFAK crafting',
      },
    ],
  },
  intel_center: {
    id: 'intel_center',
    name: 'Intel Center',
    shortName: 'Intel Center',
    description: 'Boosts contract credit payouts and Trader reputation while lowering insurance rates.',
    levels: [
      {
        level: 1,
        costCredits: 5000,
        salvageDefId: 'val_radio',
        salvageDiscountCredits: 1800,
        summary: '+15% contract credits · +10% Trader rep · -10% insurance fees',
      },
      {
        level: 2,
        costCredits: 11500,
        salvageDefId: 'val_encrypted_ssd',
        salvageDiscountCredits: 4000,
        summary: '+30% contract credits · +20% Trader rep · -20% insurance fees',
      },
      {
        level: 3,
        costCredits: 20000,
        salvageDefId: 'val_gpu',
        salvageDiscountCredits: 6000,
        summary: '+45% contract credits · +30% Trader rep · -35% insurance fees',
      },
    ],
  },
  locker: {
    id: 'locker',
    name: 'Tactical Locker',
    shortName: 'Locker',
    description: 'Improves trader resale valuation and boosts extracted operator combat XP.',
    levels: [
      {
        level: 1,
        costCredits: 4000,
        salvageDefId: 'val_bolts',
        salvageDiscountCredits: 1200,
        summary: '65% trader resale ratio · +10% extracted operator XP',
      },
      {
        level: 2,
        costCredits: 9500,
        salvageDefId: 'val_gold_watch',
        salvageDiscountCredits: 3000,
        summary: '70% trader resale ratio · +20% extracted operator XP',
      },
      {
        level: 3,
        costCredits: 17000,
        salvageDefId: 'val_gpu',
        salvageDiscountCredits: 5000,
        summary: '75% trader resale ratio · +30% extracted operator XP',
      },
    ],
  },
};

export const HIDEOUT_STATION_LIST: readonly HideoutStationDef[] = [
  HIDEOUT_STATION_DEFS.medstation,
  HIDEOUT_STATION_DEFS.workbench,
  HIDEOUT_STATION_DEFS.intel_center,
  HIDEOUT_STATION_DEFS.locker,
];

export function getHideoutStationDef(stationId: HideoutStationId): HideoutStationDef | undefined {
  return HIDEOUT_STATION_DEFS[stationId];
}

export function createInitialHideoutState(): HideoutState {
  return {
    medstation: 0,
    workbench: 0,
    intel_center: 0,
    locker: 0,
  };
}

function clampStationLevel(raw: unknown): number {
  const n = Math.trunc(Number(raw ?? 0));
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(MAX_HIDEOUT_STATION_LEVEL, n));
}

export function sanitizeHideoutState(raw?: Partial<HideoutState>): HideoutState {
  return {
    medstation: clampStationLevel(raw?.medstation),
    workbench: clampStationLevel(raw?.workbench),
    intel_center: clampStationLevel(raw?.intel_center),
    locker: clampStationLevel(raw?.locker),
  };
}

const CLINIC_DISCOUNT_BY_LV: readonly [BasisPoints, BasisPoints, BasisPoints, BasisPoints] = [
  0, 2000, 3500, 5000,
];
const POST_RAID_HP_BY_LV: readonly [BasisPoints, BasisPoints, BasisPoints, BasisPoints] = [
  0, 1500, 3500, 6000,
];
const REPAIR_DISCOUNT_BY_LV: readonly [BasisPoints, BasisPoints, BasisPoints, BasisPoints] = [
  0, 2000, 3500, 5000,
];
const CONTRACT_BONUS_BY_LV: readonly [BasisPoints, BasisPoints, BasisPoints, BasisPoints] = [
  0, 1500, 3000, 4500,
];
const REP_BONUS_BY_LV: readonly [BasisPoints, BasisPoints, BasisPoints, BasisPoints] = [
  0, 1000, 2000, 3000,
];
const INSURANCE_DISCOUNT_BY_LV: readonly [BasisPoints, BasisPoints, BasisPoints, BasisPoints] = [
  0, 1000, 2000, 3500,
];
const SELL_RATIO_BY_LV: readonly [BasisPoints, BasisPoints, BasisPoints, BasisPoints] = [
  6000, 6500, 7000, 7500,
];
const XP_BONUS_BY_LV: readonly [BasisPoints, BasisPoints, BasisPoints, BasisPoints] = [
  0, 1000, 2000, 3000,
];

export function getHideoutModifiers(hideout?: Partial<HideoutState>): HideoutModifiers {
  const safe = sanitizeHideoutState(hideout);
  const medLv = safe.medstation as 0 | 1 | 2 | 3;
  const wbLv = safe.workbench as 0 | 1 | 2 | 3;
  const intelLv = safe.intel_center as 0 | 1 | 2 | 3;
  const lockerLv = safe.locker as 0 | 1 | 2 | 3;

  return {
    clinicDiscountBp: CLINIC_DISCOUNT_BY_LV[medLv],
    postRaidHpRecoveryBp: POST_RAID_HP_BY_LV[medLv],
    postRaidCureBleed: medLv >= 1,
    postRaidCureFracture: medLv >= 3,
    repairDiscountBp: REPAIR_DISCOUNT_BY_LV[wbLv],
    craftDiscountBp: wbLv >= 3 ? 2000 : 0,
    contractCreditBonusBp: CONTRACT_BONUS_BY_LV[intelLv],
    repBonusBp: REP_BONUS_BY_LV[intelLv],
    insuranceDiscountBp: INSURANCE_DISCOUNT_BY_LV[intelLv],
    sellRatioBp: SELL_RATIO_BY_LV[lockerLv],
    extractedXpBonusBp: XP_BONUS_BY_LV[lockerLv],
  };
}

export function getHideoutUpgradeQuote(
  campaign: Pick<CampaignState, 'hideout' | 'stash'>,
  stationId: HideoutStationId
): HideoutUpgradeQuote {
  const def = HIDEOUT_STATION_DEFS[stationId];
  const currentLevel = clampStationLevel(campaign.hideout?.[stationId]);
  if (currentLevel >= MAX_HIDEOUT_STATION_LEVEL) {
    return {
      stationId,
      currentLevel,
      nextLevel: null,
      maxLevel: MAX_HIDEOUT_STATION_LEVEL,
      baseCredits: 0,
      salvageDefId: null,
      salvageDiscountCredits: 0,
      hasSalvageInStash: false,
      discountedCredits: 0,
    };
  }
  const levelDef = def.levels[currentLevel]!;
  const hasSalvageInStash = campaign.stash.some((item) => item.defId === levelDef.salvageDefId);
  const discountedCredits = Math.max(0, levelDef.costCredits - levelDef.salvageDiscountCredits);
  return {
    stationId,
    currentLevel,
    nextLevel: levelDef.level,
    maxLevel: MAX_HIDEOUT_STATION_LEVEL,
    baseCredits: levelDef.costCredits,
    salvageDefId: levelDef.salvageDefId,
    salvageDiscountCredits: levelDef.salvageDiscountCredits,
    hasSalvageInStash,
    discountedCredits,
  };
}

export const WORKBENCH_RECIPES: readonly WorkbenchRecipeDef[] = [
  {
    id: 'craft_9x19_ap',
    name: 'Convert 9x19 AP (×24)',
    requiredWorkbenchLevel: 1,
    inputs: [{ defId: 'ammo_9x19_fmj', quantity: 24 }],
    creditCost: 220,
    outputDefId: 'ammo_9x19_ap',
    outputQuantity: 24,
    description: 'Hand-loads 24 rounds of armor-piercing 9x19mm from FMJ brass.',
  },
  {
    id: 'craft_545_ap',
    name: 'Convert 5.45 AP (×30)',
    requiredWorkbenchLevel: 1,
    inputs: [{ defId: 'ammo_545_fmj', quantity: 30 }],
    creditCost: 420,
    outputDefId: 'ammo_545_ap',
    outputQuantity: 30,
    description: 'Swaps steel penetrator cores into 30 rounds of 5.45x39mm.',
  },
  {
    id: 'craft_smoke',
    name: 'Assemble RDG Smoke',
    requiredWorkbenchLevel: 1,
    inputs: [],
    creditCost: 420,
    outputDefId: 'gren_smoke_rdg',
    outputQuantity: 1,
    description: 'Fabricates a smoke canister for crossing open sightlines.',
  },
  {
    id: 'craft_flash',
    name: 'Assemble Zarya Flash',
    requiredWorkbenchLevel: 1,
    inputs: [],
    creditCost: 450,
    outputDefId: 'gren_flash_zarya',
    outputQuantity: 1,
    description: 'Assembles a concussive stun grenade to break enemy overwatch.',
  },
  {
    id: 'craft_762_ap',
    name: 'Convert 7.62 AP (×20)',
    requiredWorkbenchLevel: 2,
    inputs: [{ defId: 'ammo_762_fmj', quantity: 20 }],
    creditCost: 520,
    outputDefId: 'ammo_762_ap',
    outputQuantity: 20,
    description: 'Precision-loads 20 rounds of 7.62x51mm AP marksman ammunition.',
  },
  {
    id: 'craft_12ga_ap20',
    name: 'Convert 12ga AP-20 (×16)',
    requiredWorkbenchLevel: 2,
    inputs: [{ defId: 'ammo_12ga_buck', quantity: 16 }],
    creditCost: 300,
    outputDefId: 'ammo_12ga_ap20',
    outputQuantity: 16,
    description: 'Repacks 16 buckshot hulls with hardened AP-20 armor slugs.',
  },
  {
    id: 'craft_frag',
    name: 'Assemble RGO Frag',
    requiredWorkbenchLevel: 2,
    inputs: [],
    creditCost: 650,
    outputDefId: 'gren_frag_rgo',
    outputQuantity: 1,
    description: 'Builds an impact fragmentation grenade for flushing heavy cover.',
  },
  {
    id: 'craft_ifak',
    name: 'Pack IFAK Medkit',
    requiredWorkbenchLevel: 3,
    inputs: [{ defId: 'med_bandage', quantity: 1 }],
    creditCost: 280,
    outputDefId: 'med_ifak',
    outputQuantity: 1,
    description: 'Upgrades a field bandage into a full multi-charge IFAK kit.',
  },
  {
    id: 'craft_9x19_rip',
    name: 'Load 9x19 RIP (×24)',
    requiredWorkbenchLevel: 1,
    inputs: [{ defId: 'ammo_9x19_fmj', quantity: 24 }],
    creditCost: 180,
    outputDefId: 'ammo_9x19_rip',
    outputQuantity: 24,
    description: 'Swages high-expansion hollow-point tips onto 24 rounds of 9x19mm.',
  },
  {
    id: 'craft_12ga_flechette',
    name: 'Load 12ga Flechette (×16)',
    requiredWorkbenchLevel: 1,
    inputs: [{ defId: 'ammo_12ga_buck', quantity: 16 }],
    creditCost: 220,
    outputDefId: 'ammo_12ga_flechette',
    outputQuantity: 16,
    description: 'Repacks 16 shotgun hulls with armor-shredding steel flechette darts.',
  },
  {
    id: 'craft_12ga_magnum',
    name: 'Load 12ga Magnum Buck (×16)',
    requiredWorkbenchLevel: 2,
    inputs: [{ defId: 'ammo_12ga_buck', quantity: 16 }],
    creditCost: 180,
    outputDefId: 'ammo_12ga_magnum',
    outputQuantity: 16,
    description: 'Hot-loads 16 hulls with heavy 8.5mm 6-pellet magnum buckshot.',
  },
  {
    id: 'craft_salewa',
    name: 'Assemble Salewa Kit',
    requiredWorkbenchLevel: 2,
    inputs: [{ defId: 'med_ifak', quantity: 1 }],
    creditCost: 260,
    outputDefId: 'med_salewa',
    outputQuantity: 1,
    description: 'Expands an IFAK into a higher-capacity 3-charge Salewa first aid pouch.',
  },
  {
    id: 'craft_545_igolnik',
    name: 'Load 5.45 PPBS Igolnik (×30)',
    requiredWorkbenchLevel: 3,
    inputs: [{ defId: 'ammo_545_ap', quantity: 30 }],
    creditCost: 550,
    outputDefId: 'ammo_545_igolnik',
    outputQuantity: 30,
    description: 'Seats tungsten-carbide penetrator cores into 30 rounds of 5.45x39mm AP.',
  },
  {
    id: 'craft_762_m993',
    name: 'Load 7.62 M993 Tungsten (×20)',
    requiredWorkbenchLevel: 3,
    inputs: [{ defId: 'ammo_762_ap', quantity: 20 }],
    creditCost: 680,
    outputDefId: 'ammo_762_m993',
    outputQuantity: 20,
    description: 'Precision-loads 20 anti-armor tungsten 7.62x51mm DMR rounds.',
  },
  {
    id: 'craft_m67',
    name: 'Assemble M67 Heavy Frag',
    requiredWorkbenchLevel: 3,
    inputs: [{ defId: 'gren_frag_rgo', quantity: 1 }],
    creditCost: 380,
    outputDefId: 'gren_frag_m67',
    outputQuantity: 1,
    description: 'Repacks frag charge into a heavy M67 defensive grenade shell.',
  },
  {
    id: 'craft_556_ap',
    name: 'Convert 5.56 AP (×30)',
    requiredWorkbenchLevel: 1,
    inputs: [{ defId: 'ammo_556_fmj', quantity: 30 }],
    creditCost: 440,
    outputDefId: 'ammo_556_ap',
    outputQuantity: 30,
    description: 'Loads hardened penetrator cores into 30 rounds of 5.56x45mm NATO.',
  },
  {
    id: 'craft_762x39_ap',
    name: 'Convert 7.62x39 AP (×30)',
    requiredWorkbenchLevel: 1,
    inputs: [{ defId: 'ammo_762x39_fmj', quantity: 30 }],
    creditCost: 480,
    outputDefId: 'ammo_762x39_ap',
    outputQuantity: 30,
    description: 'Seats steel BP armor-piercing cores into 30 rounds of 7.62x39mm.',
  },
  {
    id: 'craft_556_m995',
    name: 'Load 5.56 M995 Tungsten (×30)',
    requiredWorkbenchLevel: 3,
    inputs: [{ defId: 'ammo_556_ap', quantity: 30 }],
    creditCost: 580,
    outputDefId: 'ammo_556_m995',
    outputQuantity: 30,
    description: 'Seats tungsten-carbide anti-armor cores into 30 rounds of 5.56x45mm AP.',
  },
  {
    id: 'craft_762x39_mai',
    name: 'Load 7.62x39 MAI AP (×30)',
    requiredWorkbenchLevel: 3,
    inputs: [{ defId: 'ammo_762x39_ap', quantity: 30 }],
    creditCost: 620,
    outputDefId: 'ammo_762x39_mai',
    outputQuantity: 30,
    description: 'Precision-loads 30 sub-caliber tungsten 7.62x39mm AP rounds.',
  },
];

export function getWorkbenchRecipe(recipeId: string): WorkbenchRecipeDef | undefined {
  return WORKBENCH_RECIPES.find((r) => r.id === recipeId);
}

export function getWorkbenchRecipeCreditCost(
  recipe: WorkbenchRecipeDef,
  hideout?: Partial<HideoutState>
): Credits {
  const mods = getHideoutModifiers(hideout);
  if (mods.craftDiscountBp <= 0) {
    return Math.max(0, Math.trunc(recipe.creditCost));
  }
  return Math.max(
    1,
    Math.floor((Math.trunc(recipe.creditCost) * (10000 - mods.craftDiscountBp)) / 10000)
  );
}

const LOYALTY_LL3_IDS: ReadonlySet<ItemDefId> = new Set([
  'wpn_mk14_ebr',
  'wpn_vector9',
  'wpn_hk416',
  'wpn_rd704',
  'wpn_dvl10',
  'wpn_rpd',
  'mag_mk14_20',
  'mag_vector_50',
  'mag_stanag_60',
  'mag_rpk16_95',
  'mag_rpd_100',
  'arm_c4_heavy',
  'arm_c5_slick',
  'hlm_c4_altyn',
  'hlm_c5_rys',
  'pack_pilgrim',
  'mod_scope_8x',
  'mod_hybrid_suppressor',
  'mod_lpvo_1_6x',
  'mod_thermal_optic',
  'mod_tac_light',
  'mod_precision_stock',
  'ammo_9x19_pbp',
  'ammo_545_igolnik',
  'ammo_556_m995',
  'ammo_762x39_mai',
  'ammo_762_ap',
  'ammo_762_m993',
  'ammo_12ga_ap20',
  'med_grizzly',
  'gren_frag_m67',
  'key_bunker_armory',
]);

const LOYALTY_LL2_IDS: ReadonlySet<ItemDefId> = new Set([
  'wpn_pp19',
  'wpn_an94',
  'wpn_m4a1',
  'wpn_scar_l',
  'wpn_sr25',
  'wpn_m700',
  'wpn_rpk16',
  'wpn_aa12',
  'mag_an94_45',
  'mag_aa12_12',
  'mag_rfb_15',
  'mag_vector_33',
  'mag_stanag_30',
  'mag_akm_40',
  'mag_sks_20',
  'mag_m700_10',
  'mod_suppressor',
  'mod_muzzle_brake',
  'mod_shotgun_brake',
  'mod_holo_sight',
  'mod_acog_4x',
  'mod_foregrip',
  'mod_bipod',
  'mod_tactical_stock',
  'mod_breacher_grip',
  'arm_c3_tac',
  'hlm_c3_ach',
  'hlm_c3_ulach',
  'rig_tv110',
  'rig_assault',
  'pack_raid',
  'ammo_9x19_rip',
  'ammo_9x19_ap',
  'ammo_545_us',
  'ammo_545_ap',
  'ammo_556_m856a1',
  'ammo_556_ap',
  'ammo_762x39_us',
  'ammo_762x39_ap',
  'ammo_762_ultra',
  'ammo_12ga_magnum',
  'ammo_12ga_flechette',
  'ammo_12ga_rip',
  'med_surv_splint',
  'med_salewa',
  'med_morphine',
  'gren_frag_rgo',
  'key_clinic_lab',
]);

export function getTraderLoyaltyLevel(rep?: number): TraderLoyaltyLevel {
  const safeRep = Math.max(0, Math.trunc(rep ?? 0));
  if (safeRep >= TRADER_LOYALTY_THRESHOLDS[2]) return 3;
  if (safeRep >= TRADER_LOYALTY_THRESHOLDS[1]) return 2;
  return 1;
}

export function getNextTraderLoyaltyThreshold(rep?: number): number | null {
  const safeRep = Math.max(0, Math.trunc(rep ?? 0));
  if (safeRep < TRADER_LOYALTY_THRESHOLDS[1]) return TRADER_LOYALTY_THRESHOLDS[1];
  if (safeRep < TRADER_LOYALTY_THRESHOLDS[2]) return TRADER_LOYALTY_THRESHOLDS[2];
  return null;
}

export function getOfferRequiredLoyaltyLevel(defId: ItemDefId): TraderLoyaltyLevel {
  if (LOYALTY_LL3_IDS.has(defId)) return 3;
  if (LOYALTY_LL2_IDS.has(defId)) return 2;
  return 1;
}

export function getItemFullValueCredits(item: ItemInstance): Credits {
  const def = getItemDef(item.defId);
  if (!def) return 0;
  let total = Math.max(0, Math.trunc(def.valueCredits));
  if (item.attachedMods) {
    if (item.attachedMods.muzzle) total += getItemFullValueCredits(item.attachedMods.muzzle);
    if (item.attachedMods.optic) total += getItemFullValueCredits(item.attachedMods.optic);
    if (item.attachedMods.underbarrel) {
      total += getItemFullValueCredits(item.attachedMods.underbarrel);
    }
    if (item.attachedMods.stock) total += getItemFullValueCredits(item.attachedMods.stock);
    if (item.attachedMods.magazine) total += getItemFullValueCredits(item.attachedMods.magazine);
  }
  return total;
}

export function getItemInsuranceCost(
  item: ItemInstance | null | undefined,
  hideout?: Partial<HideoutState>
): Credits {
  if (!item || item.insured === true) {
    return 0;
  }
  const fullVal = getItemFullValueCredits(item);
  if (fullVal <= 0) return 0;
  const mods = getHideoutModifiers(hideout);
  const rateBp = Math.floor((BASE_INSURANCE_RATE_BP * (10000 - mods.insuranceDiscountBp)) / 10000);
  return Math.max(100, Math.floor((fullVal * rateBp) / 10000));
}

export function getOperatorInsuranceCost(
  entry: OperatorRosterEntry,
  hideout?: Partial<HideoutState>
): Credits {
  let total = 0;
  for (const slot of INSURABLE_SLOTS) {
    total += getItemInsuranceCost(entry.loadout[slot], hideout);
  }
  return total;
}

export function getSquadInsuranceCost(campaign: Pick<CampaignState, 'roster' | 'hideout'>): Credits {
  let total = 0;
  for (const op of campaign.roster) {
    total += getOperatorInsuranceCost(op, campaign.hideout);
  }
  return total;
}
