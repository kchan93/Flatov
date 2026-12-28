import type { ItemDefId } from '../types/common';
import type {
  AmmoDef,
  ArmorDef,
  BackpackDef,
  ItemCategory,
  ItemDef,
  MagazineDef,
  MedDef,
  ModDef,
  RigDef,
  ValuableDef,
  WeaponDef,
} from '../types/items';

export const WEAPON_DEFS: readonly WeaponDef[] = [
  {
    id: 'wpn_mp5k',
    name: 'MP5-K',
    shortName: 'MP5-K',
    category: 'weapon',
    weaponClass: 'smg',
    caliber: '9x19',
    magCapacity: 24,
    burstCount: 3,
    snapAp: 3,
    aimedAp: 5,
    burstAp: 6,
    baseAccBp: 6800,
    aimedAccBonusBp: 1400,
    rangeTiles: 10,
    optimalRangeTiles: 5,
    noiseRadius: 12,
    compatibleMods: ['mod_suppressor', 'mod_compensator', 'mod_red_dot'],
    compatibleMagDefIds: ['mag_mp5_24'],
    burstRecoilBp: 700,
    reloadPoolAp: 3,
    reloadTacticalAp: 3,
    reloadFastDropAp: 2,
    weightG: 2000,
    valueCredits: 1200,
    slotSize: 3,
    description: 'Compact 9x19mm SMG built for room clearing and controlled 3-round bursts.',
  },
  {
    id: 'wpn_ak74m',
    name: 'AK-74M',
    shortName: 'AK-74M',
    category: 'weapon',
    weaponClass: 'ar',
    caliber: '5.45x39',
    magCapacity: 30,
    burstCount: 3,
    snapAp: 3,
    aimedAp: 5,
    burstAp: 6,
    baseAccBp: 7000,
    aimedAccBonusBp: 1600,
    rangeTiles: 14,
    optimalRangeTiles: 8,
    noiseRadius: 14,
    compatibleMods: ['mod_suppressor', 'mod_compensator', 'mod_red_dot', 'mod_acog_4x'],
    compatibleMagDefIds: ['mag_ak74_30'],
    burstRecoilBp: 850,
    reloadPoolAp: 3,
    reloadTacticalAp: 3,
    reloadFastDropAp: 2,
    weightG: 3400,
    valueCredits: 1800,
    slotSize: 4,
    description: 'Versatile 5.45x39mm service rifle with strong midrange precision and reliability.',
  },
  {
    id: 'wpn_sr25',
    name: 'SR-25',
    shortName: 'SR-25',
    category: 'weapon',
    weaponClass: 'dmr',
    caliber: '7.62x51',
    magCapacity: 10,
    burstCount: 0,
    snapAp: 3,
    aimedAp: 5,
    burstAp: 0,
    baseAccBp: 7600,
    aimedAccBonusBp: 2000,
    rangeTiles: 18,
    optimalRangeTiles: 12,
    noiseRadius: 15,
    compatibleMods: ['mod_suppressor', 'mod_compensator', 'mod_red_dot', 'mod_acog_4x'],
    compatibleMagDefIds: ['mag_sr25_10'],
    burstRecoilBp: 0,
    reloadPoolAp: 3,
    reloadTacticalAp: 3,
    reloadFastDropAp: 2,
    weightG: 4200,
    valueCredits: 3200,
    slotSize: 5,
    description: 'Semi-automatic 7.62x51mm designated marksman rifle. No burst mode.',
  },
  {
    id: 'wpn_saiga12',
    name: 'Saiga-12',
    shortName: 'Saiga-12',
    category: 'weapon',
    weaponClass: 'shotgun',
    caliber: '12ga',
    magCapacity: 8,
    burstCount: 2,
    snapAp: 3,
    aimedAp: 5,
    burstAp: 6,
    baseAccBp: 6500,
    aimedAccBonusBp: 1000,
    rangeTiles: 7,
    optimalRangeTiles: 3,
    noiseRadius: 15,
    compatibleMods: ['mod_suppressor', 'mod_compensator', 'mod_red_dot'],
    compatibleMagDefIds: ['mag_saiga_8'],
    burstRecoilBp: 1000,
    reloadPoolAp: 3,
    reloadTacticalAp: 3,
    reloadFastDropAp: 2,
    weightG: 3600,
    valueCredits: 1600,
    slotSize: 4,
    description: 'Magazine-fed 12ga tactical shotgun with devastating 2-shell bursts at CQB range.',
  },
];

export const AMMO_DEFS: readonly AmmoDef[] = [
  {
    id: 'ammo_9x19_fmj',
    name: '9x19mm FMJ',
    shortName: '9x19 FMJ',
    category: 'ammo',
    caliber: '9x19',
    grade: 'fmj',
    fleshDamage: 38,
    penPower: 16,
    armorDamage: 12,
    bleedChanceBp: 2200,
    fractureChanceBp: 800,
    defaultStack: 48,
    stackable: true,
    maxStack: 120,
    weightG: 12,
    valueCredits: 8,
    slotSize: 1,
    description: 'Standard ball ammo; high flesh damage against unarmored targets.',
  },
  {
    id: 'ammo_9x19_ap',
    name: '9x19mm AP 6.3',
    shortName: '9x19 AP',
    category: 'ammo',
    caliber: '9x19',
    grade: 'ap',
    fleshDamage: 28,
    penPower: 34,
    armorDamage: 20,
    bleedChanceBp: 1800,
    fractureChanceBp: 1000,
    defaultStack: 48,
    stackable: true,
    maxStack: 120,
    weightG: 12,
    valueCredits: 22,
    slotSize: 1,
    description: 'Hardened-core 9x19mm rounds capable of defeating Class 3 armor.',
  },
  {
    id: 'ammo_545_fmj',
    name: '5.45x39mm FMJ',
    shortName: '5.45 FMJ',
    category: 'ammo',
    caliber: '5.45x39',
    grade: 'fmj',
    fleshDamage: 46,
    penPower: 19,
    armorDamage: 15,
    bleedChanceBp: 2500,
    fractureChanceBp: 1200,
    defaultStack: 60,
    stackable: true,
    maxStack: 120,
    weightG: 11,
    valueCredits: 12,
    slotSize: 1,
    description: 'Lead-core 5.45x39mm rounds with high stopping power vs soft targets.',
  },
  {
    id: 'ammo_545_ap',
    name: '5.45x39mm BS AP',
    shortName: '5.45 AP',
    category: 'ammo',
    caliber: '5.45x39',
    grade: 'ap',
    fleshDamage: 34,
    penPower: 38,
    armorDamage: 24,
    bleedChanceBp: 2200,
    fractureChanceBp: 1400,
    defaultStack: 60,
    stackable: true,
    maxStack: 120,
    weightG: 11,
    valueCredits: 32,
    slotSize: 1,
    description: 'Tungsten-core rifle round built to pierce Class 3-4 tactical plates.',
  },
  {
    id: 'ammo_762_fmj',
    name: '7.62x51mm FMJ',
    shortName: '7.62 FMJ',
    category: 'ammo',
    caliber: '7.62x51',
    grade: 'fmj',
    fleshDamage: 68,
    penPower: 20,
    armorDamage: 20,
    bleedChanceBp: 3200,
    fractureChanceBp: 2000,
    defaultStack: 20,
    stackable: true,
    maxStack: 60,
    weightG: 24,
    valueCredits: 25,
    slotSize: 1,
    description: 'Heavy full-metal-jacket rifle cartridge delivering severe tissue trauma.',
  },
  {
    id: 'ammo_762_ap',
    name: '7.62x51mm M61 AP',
    shortName: '7.62 AP',
    category: 'ammo',
    caliber: '7.62x51',
    grade: 'ap',
    fleshDamage: 54,
    penPower: 42,
    armorDamage: 30,
    bleedChanceBp: 3000,
    fractureChanceBp: 2400,
    defaultStack: 20,
    stackable: true,
    maxStack: 60,
    weightG: 24,
    valueCredits: 60,
    slotSize: 1,
    description: 'Armor-piercing 7.62x51mm match ammo designed to crack Class 4 armor.',
  },
  {
    id: 'ammo_12ga_buck',
    name: '12ga 00 Buckshot',
    shortName: '12ga Buck',
    category: 'ammo',
    caliber: '12ga',
    grade: 'fmj',
    fleshDamage: 62,
    penPower: 15,
    armorDamage: 18,
    bleedChanceBp: 3500,
    fractureChanceBp: 1800,
    defaultStack: 16,
    stackable: true,
    maxStack: 48,
    weightG: 45,
    valueCredits: 14,
    slotSize: 1,
    description: 'Heavy buckshot spread that shreds unarmored limbs and induces heavy bleeding.',
  },
  {
    id: 'ammo_12ga_ap20',
    name: '12ga AP-20 Slug',
    shortName: '12ga AP-20',
    category: 'ammo',
    caliber: '12ga',
    grade: 'ap',
    fleshDamage: 52,
    penPower: 35,
    armorDamage: 28,
    bleedChanceBp: 2800,
    fractureChanceBp: 2600,
    defaultStack: 16,
    stackable: true,
    maxStack: 48,
    weightG: 48,
    valueCredits: 38,
    slotSize: 1,
    description: 'Sabot armor-piercing slug delivering crushing blunt and penetration force.',
  },
];

export const MAGAZINE_DEFS: readonly MagazineDef[] = [
  {
    id: 'mag_mp5_24',
    name: 'MP5-K 24rd Magazine',
    shortName: 'MP5 24rd',
    category: 'magazine',
    caliber: '9x19',
    capacity: 24,
    compatibleWeaponDefIds: ['wpn_mp5k'],
    weightG: 180,
    valueCredits: 160,
    slotSize: 2,
    description: 'Detachable 24-round curved magazine for the MP5-K.',
  },
  {
    id: 'mag_ak74_30',
    name: 'AK-74M 30rd Magazine',
    shortName: 'AK-74 30rd',
    category: 'magazine',
    caliber: '5.45x39',
    capacity: 30,
    compatibleWeaponDefIds: ['wpn_ak74m'],
    weightG: 230,
    valueCredits: 220,
    slotSize: 2,
    description: 'Polymer 30-round magazine for the AK-74M.',
  },
  {
    id: 'mag_sr25_10',
    name: 'SR-25 10rd Magazine',
    shortName: 'SR-25 10rd',
    category: 'magazine',
    caliber: '7.62x51',
    capacity: 10,
    compatibleWeaponDefIds: ['wpn_sr25'],
    weightG: 190,
    valueCredits: 280,
    slotSize: 1,
    description: 'Precision steel 10-round box magazine for the SR-25.',
  },
  {
    id: 'mag_saiga_8',
    name: 'Saiga-12 8rd Magazine',
    shortName: 'Saiga 8rd',
    category: 'magazine',
    caliber: '12ga',
    capacity: 8,
    compatibleWeaponDefIds: ['wpn_saiga12'],
    weightG: 320,
    valueCredits: 240,
    slotSize: 2,
    description: 'Heavy polymer 8-shell box magazine for the Saiga-12.',
  },
];

export const MOD_DEFS: readonly ModDef[] = [
  {
    id: 'mod_suppressor',
    name: 'Tactical Suppressor',
    shortName: 'Suppressor',
    category: 'mod',
    slot: 'muzzle',
    noiseOverride: 5,
    weightG: 380,
    valueCredits: 950,
    slotSize: 2,
    description: 'Hideout-fitted muzzle suppressor. Drops gunshot noise radius to 5 tiles.',
  },
  {
    id: 'mod_compensator',
    name: 'Muzzle Compensator',
    shortName: 'Compensator',
    category: 'mod',
    slot: 'muzzle',
    burstRecoilMultBp: 5000,
    weightG: 140,
    valueCredits: 600,
    slotSize: 1,
    description: 'Hideout-fitted muzzle brake. Cuts burst recoil penalty in half.',
  },
  {
    id: 'mod_red_dot',
    name: 'Reflex Red Dot',
    shortName: 'Red Dot',
    category: 'mod',
    slot: 'optic',
    snapAccBonusBp: 600,
    aimedAccBonusBp: 600,
    weightG: 210,
    valueCredits: 700,
    slotSize: 1,
    description: 'Hideout-fitted reflex optic. Grants +6% accuracy on Snap and Aimed shots.',
  },
  {
    id: 'mod_acog_4x',
    name: 'ACOG 4x Scope',
    shortName: 'ACOG 4x',
    category: 'mod',
    slot: 'optic',
    aimedAccBonusBp: 1200,
    visionBonus: 2,
    cqbPenaltyBp: 500,
    cqbMaxTiles: 3,
    weightG: 420,
    valueCredits: 1350,
    slotSize: 2,
    description: 'Hideout-fitted 4x optic. +12% Aimed accuracy, +2 vision, -5% accuracy at <=3 tiles.',
  },
];

export const ARMOR_DEFS: readonly ArmorDef[] = [
  {
    id: 'arm_c2_light',
    name: 'PACA Class 2 Vest',
    shortName: 'C2 Vest',
    category: 'armor',
    armorClass: 2,
    maxDurability: 50,
    protectedZones: ['THORAX', 'ARMS'],
    weightG: 2800,
    valueCredits: 800,
    slotSize: 3,
    description: 'Lightweight soft armor defending thorax and arms against FMJ threats.',
  },
  {
    id: 'arm_c3_tac',
    name: '6B23 Class 3 Tactical',
    shortName: 'C3 Vest',
    category: 'armor',
    armorClass: 3,
    maxDurability: 65,
    protectedZones: ['THORAX', 'ARMS'],
    weightG: 4800,
    valueCredits: 1800,
    slotSize: 4,
    description: 'Standard steel-plate carrier protecting thorax and arms.',
  },
  {
    id: 'arm_c4_heavy',
    name: 'Korund Class 4 Heavy',
    shortName: 'C4 Vest',
    category: 'armor',
    armorClass: 4,
    maxDurability: 85,
    protectedZones: ['THORAX', 'ARMS'],
    weightG: 7200,
    valueCredits: 3600,
    slotSize: 4,
    description: 'Heavy ceramic assault vest built to absorb AP rifle fire.',
  },
  {
    id: 'hlm_c2_pasgt',
    name: 'PASGT Class 2 Helmet',
    shortName: 'C2 Helm',
    category: 'helmet',
    armorClass: 2,
    maxDurability: 30,
    protectedZones: ['HEAD'],
    weightG: 1100,
    valueCredits: 550,
    slotSize: 2,
    description: 'Surplus ballistic helmet protecting against low-penetration headshots.',
  },
  {
    id: 'hlm_c3_ach',
    name: 'ACH Class 3 Helmet',
    shortName: 'C3 Helm',
    category: 'helmet',
    armorClass: 3,
    maxDurability: 40,
    protectedZones: ['HEAD'],
    weightG: 1450,
    valueCredits: 1200,
    slotSize: 2,
    description: 'Modern composite combat helmet with reliable Class 3 protection.',
  },
  {
    id: 'hlm_c4_altyn',
    name: 'Altyn Class 4 Helmet',
    shortName: 'C4 Helm',
    category: 'helmet',
    armorClass: 4,
    maxDurability: 55,
    protectedZones: ['HEAD'],
    weightG: 2400,
    valueCredits: 2600,
    slotSize: 2,
    description: 'Heavy titanium assault helmet shielding the head from high-grade threats.',
  },
];

export const RIG_DEFS: readonly RigDef[] = [
  {
    id: 'rig_scav_vest',
    name: 'Scav Chest Rig',
    shortName: 'Scav Rig',
    category: 'rig',
    rigSlots: 6,
    carryBonusG: 1000,
    weightG: 650,
    valueCredits: 450,
    slotSize: 3,
    description: 'Simple canvas chest rig adding +6 quick-access slots and +1 kg carry capacity.',
  },
  {
    id: 'rig_commando',
    name: 'Commando Chest Rig',
    shortName: 'Commando Rig',
    category: 'rig',
    rigSlots: 10,
    carryBonusG: 2000,
    weightG: 1100,
    valueCredits: 1150,
    slotSize: 4,
    description: 'Balanced modular rig adding +10 quick-access slots and +2 kg carry capacity.',
  },
  {
    id: 'rig_assault',
    name: 'Tactical Assault Rig',
    shortName: 'Assault Rig',
    category: 'rig',
    rigSlots: 16,
    carryBonusG: 4000,
    weightG: 1650,
    valueCredits: 2200,
    slotSize: 5,
    description: 'Heavy load-bearing rig adding +16 quick-access slots and +4 kg carry capacity.',
  },
];

export const BACKPACK_DEFS: readonly BackpackDef[] = [
  {
    id: 'pack_sling',
    name: 'Tactical Sling Pack',
    shortName: 'Sling Pack',
    category: 'backpack',
    backpackSlots: 6,
    carryBonusG: 3000,
    weightG: 500,
    valueCredits: 400,
    slotSize: 2,
    description: 'Compact sling bag adding +6 backpack loot slots and +3 kg carry capacity.',
  },
  {
    id: 'pack_daypack',
    name: 'Berkut Daypack',
    shortName: 'Daypack',
    category: 'backpack',
    backpackSlots: 12,
    carryBonusG: 6000,
    weightG: 1000,
    valueCredits: 1100,
    slotSize: 3,
    description: 'Reliable field pack adding +12 backpack loot slots and +6 kg carry capacity.',
  },
  {
    id: 'pack_raid',
    name: 'Attack-2 Raid Pack',
    shortName: 'Raid Pack',
    category: 'backpack',
    backpackSlots: 20,
    carryBonusG: 12000,
    weightG: 1900,
    valueCredits: 2400,
    slotSize: 4,
    description: 'Large expedition rucksack adding +20 backpack loot slots and +12 kg carry capacity.',
  },
];

export const MED_DEFS: readonly MedDef[] = [
  {
    id: 'med_bandage',
    name: 'Field Bandage',
    shortName: 'Bandage',
    category: 'med',
    medKind: 'bandage',
    apCost: 2,
    charges: 1,
    healAmount: 0,
    clearsBleed: true,
    clearsFracture: false,
    analgesiaTurns: 0,
    weightG: 100,
    valueCredits: 150,
    slotSize: 1,
    description: 'Stops bleeding on a target limb (2 AP).',
  },
  {
    id: 'med_splint',
    name: 'Aluminum Splint',
    shortName: 'Splint',
    category: 'med',
    medKind: 'splint',
    apCost: 3,
    charges: 1,
    healAmount: 0,
    clearsBleed: false,
    clearsFracture: true,
    analgesiaTurns: 0,
    weightG: 200,
    valueCredits: 260,
    slotSize: 1,
    description: 'Stabilizes a fractured limb, clearing its penalty (3 AP).',
  },
  {
    id: 'med_ifak',
    name: 'IFAK Trauma Kit',
    shortName: 'IFAK',
    category: 'med',
    medKind: 'ifak',
    apCost: 3,
    charges: 2,
    healAmount: 45,
    clearsBleed: true,
    clearsFracture: false,
    analgesiaTurns: 0,
    weightG: 400,
    valueCredits: 650,
    slotSize: 2,
    description: '2-charge trauma kit. Restores 45 HP and stops bleeding (3 AP per charge).',
  },
  {
    id: 'med_painkiller',
    name: 'Ibuprofen Pack',
    shortName: 'Painkiller',
    category: 'med',
    medKind: 'painkiller',
    apCost: 2,
    charges: 1,
    healAmount: 0,
    clearsBleed: false,
    clearsFracture: false,
    analgesiaTurns: 3,
    weightG: 80,
    valueCredits: 300,
    slotSize: 1,
    description: 'Grants 3 turns of analgesia, suppressing fracture/blacked penalties (2 AP).',
  },
];

export const VALUABLE_DEFS: readonly ValuableDef[] = [
  {
    id: 'val_bolts',
    name: 'Industrial Bolts',
    shortName: 'Bolts',
    category: 'valuable',
    tier: 1,
    isContractItem: false,
    weightG: 250,
    valueCredits: 220,
    slotSize: 1,
    description: 'High-grade steel fasteners salvaged from the yard.',
  },
  {
    id: 'val_meds_case',
    name: 'Sealed Meds Case',
    shortName: 'Meds Case',
    category: 'valuable',
    tier: 2,
    isContractItem: false,
    weightG: 750,
    valueCredits: 620,
    slotSize: 2,
    description: 'Unopened pharmaceutical crate prized by hideout traders.',
  },
  {
    id: 'val_dogtags',
    name: 'PMC Dogtags',
    shortName: 'Dogtags',
    category: 'valuable',
    tier: 2,
    isContractItem: false,
    weightG: 50,
    valueCredits: 750,
    slotSize: 1,
    description: 'Identification tags recovered from hostile contractors.',
  },
  {
    id: 'val_radio',
    name: 'Tactical Radio',
    shortName: 'Radio',
    category: 'valuable',
    tier: 2,
    isContractItem: false,
    weightG: 900,
    valueCredits: 900,
    slotSize: 2,
    description: 'Short-range encrypted transceiver with intact battery pack.',
  },
  {
    id: 'val_vintage_optics',
    name: 'Vintage Optics',
    shortName: 'Optics',
    category: 'valuable',
    tier: 2,
    isContractItem: false,
    weightG: 650,
    valueCredits: 1100,
    slotSize: 2,
    description: 'Clean rangefinder glass recovered from depot storage.',
  },
  {
    id: 'val_gold_watch',
    name: 'Gold Chronometer',
    shortName: 'Gold Watch',
    category: 'valuable',
    tier: 3,
    isContractItem: false,
    weightG: 200,
    valueCredits: 1950,
    slotSize: 1,
    description: 'Luxury mechanical wristwatch kept inside an office safe.',
  },
  {
    id: 'val_encrypted_ssd',
    name: 'Encrypted SSD',
    shortName: 'SSD',
    category: 'valuable',
    tier: 3,
    isContractItem: false,
    weightG: 300,
    valueCredits: 2400,
    slotSize: 1,
    description: 'Hardened solid-state drive holding depot logistics manifests.',
  },
  {
    id: 'val_gpu',
    name: 'Graphics Card',
    shortName: 'GPU',
    category: 'valuable',
    tier: 4,
    isContractItem: false,
    weightG: 1400,
    valueCredits: 3600,
    slotSize: 3,
    description: 'High-value compute accelerator stripped from facility racks.',
  },
  {
    id: 'val_boss_keycard',
    name: 'Facility Master Keycard',
    shortName: 'Keycard',
    category: 'valuable',
    tier: 4,
    isContractItem: false,
    weightG: 40,
    valueCredits: 4200,
    slotSize: 1,
    description: 'Executive clearance card carried by the depot commander.',
  },
  {
    id: 'val_intel_folder',
    name: 'Classified Intel Folder',
    shortName: 'Intel Folder',
    category: 'valuable',
    tier: 4,
    isContractItem: true,
    weightG: 350,
    valueCredits: 3000,
    slotSize: 2,
    description: 'Contract objective dossier containing Flatov sector transit codes.',
  },
];

export const ALL_ITEM_DEFS: readonly ItemDef[] = [
  ...WEAPON_DEFS,
  ...AMMO_DEFS,
  ...MAGAZINE_DEFS,
  ...MOD_DEFS,
  ...ARMOR_DEFS,
  ...RIG_DEFS,
  ...BACKPACK_DEFS,
  ...MED_DEFS,
  ...VALUABLE_DEFS,
];

export const CATALOG: Readonly<Record<ItemDefId, ItemDef>> = Object.freeze(
  ALL_ITEM_DEFS.reduce<Record<ItemDefId, ItemDef>>((acc, def) => {
    acc[def.id] = def;
    return acc;
  }, {})
);

export function getItemDef(defId: ItemDefId): ItemDef | undefined {
  return CATALOG[defId];
}

export function getWeaponDef(defId: ItemDefId): WeaponDef | undefined {
  const def = CATALOG[defId];
  return def && def.category === 'weapon' ? def : undefined;
}

export function getAmmoDef(defId: ItemDefId): AmmoDef | undefined {
  const def = CATALOG[defId];
  return def && def.category === 'ammo' ? def : undefined;
}

export function getMagDef(defId: ItemDefId): MagazineDef | undefined {
  const def = CATALOG[defId];
  return def && def.category === 'magazine' ? def : undefined;
}

export function getModDef(defId: ItemDefId): ModDef | undefined {
  const def = CATALOG[defId];
  return def && def.category === 'mod' ? def : undefined;
}

export function getArmorDef(defId: ItemDefId): ArmorDef | undefined {
  const def = CATALOG[defId];
  return def && (def.category === 'armor' || def.category === 'helmet') ? def : undefined;
}

export function getRigDef(defId: ItemDefId): RigDef | undefined {
  const def = CATALOG[defId];
  return def && def.category === 'rig' ? def : undefined;
}

export function getBackpackDef(defId: ItemDefId): BackpackDef | undefined {
  const def = CATALOG[defId];
  return def && def.category === 'backpack' ? def : undefined;
}

export function getMedDef(defId: ItemDefId): MedDef | undefined {
  const def = CATALOG[defId];
  return def && def.category === 'med' ? def : undefined;
}

export function getValuableDef(defId: ItemDefId): ValuableDef | undefined {
  const def = CATALOG[defId];
  return def && def.category === 'valuable' ? def : undefined;
}

export function listCatalogByCategory<C extends ItemCategory>(
  category: C
): Extract<ItemDef, { category: C }>[] {
  return ALL_ITEM_DEFS.filter(
    (def): def is Extract<ItemDef, { category: C }> => def.category === category
  );
}

export function isModCompatibleWithWeapon(modDefId: ItemDefId, weaponDefId: ItemDefId): boolean {
  const weapon = getWeaponDef(weaponDefId);
  const mod = getModDef(modDefId);
  if (!weapon || !mod) {
    return false;
  }
  return weapon.compatibleMods.includes(mod.id);
}

export function isMagCompatibleWithWeapon(magDefId: ItemDefId, weaponDefId: ItemDefId): boolean {
  const weapon = getWeaponDef(weaponDefId);
  const mag = getMagDef(magDefId);
  if (!weapon || !mag) {
    return false;
  }
  return (
    mag.compatibleWeaponDefIds.includes(weapon.id) &&
    weapon.compatibleMagDefIds.includes(mag.id) &&
    mag.caliber === weapon.caliber
  );
}

export function isAmmoCompatibleWithWeapon(ammoDefId: ItemDefId, weaponDefId: ItemDefId): boolean {
  const weapon = getWeaponDef(weaponDefId);
  const ammo = getAmmoDef(ammoDefId);
  if (!weapon || !ammo) {
    return false;
  }
  return ammo.caliber === weapon.caliber;
}
