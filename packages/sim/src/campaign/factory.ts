import {
  AMMO_DEFS,
  ARMOR_DEFS,
  BACKPACK_DEFS,
  KEY_DEFS,
  MAGAZINE_DEFS,
  MED_DEFS,
  MOD_DEFS,
  RIG_DEFS,
  THROWABLE_DEFS,
  WEAPON_DEFS,
  getAmmoDef,
  getArmorDef,
  getItemDef,
  getKeyDef,
  getMagDef,
  getMedDef,
  isMagCompatibleWithWeapon,
} from '../data/catalog';
import {
  createInitialHideoutState,
  getOfferRequiredLoyaltyLevel,
  sanitizeHideoutState,
} from '../data/hideout';
import { sanitizeLoadout } from '../data/inventory';
import { sanitizePerks } from '../data/perks';
import { createBaseLimbs, getOperatorLimbMaxHp, getRoleDef } from '../data/roles';
import type {
  CampaignState,
  ContractState,
  OperatorRosterEntry,
  TraderOffer,
} from '../types/campaign';
import { DEFAULT_RAID_ZONE_ID } from '../types/common';
import type { Credits, EntityId, ItemDefId, RaidZoneId } from '../types/common';
import type { AttachedMods, ItemInstance } from '../types/items';
import { LIMB_ZONES } from '../types/unit';
import type { LimbState, LimbZone, Loadout, OperatorRole } from '../types/unit';

export const CAMPAIGN_VERSION = 11;
export const CONTRACT_BOARD_SIZE = 3;
export const DEFAULT_INITIAL_CREDITS: Credits = 20000;
export const DEFAULT_INITIAL_RAID_SEED = 'FLATOV-1042';
export const CONTRACT_INTEL_DEF_ID: ItemDefId = 'val_intel_folder';
export const CONTRACT_BIO_SAMPLE_DEF_ID: ItemDefId = 'val_bio_sample';
export const CONTRACT_BUNKER_DRIVE_DEF_ID: ItemDefId = 'val_encrypted_drive';
export const DEFAULT_CONTRACT_REWARD_CREDITS: Credits = 4500;
export const DEFAULT_STARTER_MAGS_PER_OPERATOR = 3;

const STARTER_OPERATOR_META: readonly { role: OperatorRole; id: EntityId; name: string }[] = [
  { role: 'pointman', id: 'op_pointman', name: 'Varga' },
  { role: 'rifleman', id: 'op_rifleman', name: 'Kovacs' },
  { role: 'marksman', id: 'op_marksman', name: 'Novak' },
  { role: 'medic', id: 'op_medic', name: 'Petrov' },
];

export function sanitizeRaidSeed(rawSeed: string): string {
  return rawSeed.trim().toUpperCase();
}

export function cloneLimbs(limbs: Record<LimbZone, LimbState>): Record<LimbZone, LimbState> {
  return {
    HEAD: { ...limbs.HEAD },
    THORAX: { ...limbs.THORAX },
    ARMS: { ...limbs.ARMS },
    LEGS: { ...limbs.LEGS },
  };
}

export function cloneItemInstance(item: ItemInstance): ItemInstance {
  const cloned: ItemInstance = {
    id: item.id,
    defId: item.defId,
  };
  if (item.quantity !== undefined) {
    cloned.quantity = Math.trunc(item.quantity);
  }
  if (item.durability !== undefined) {
    cloned.durability = Math.trunc(item.durability);
  }
  if (item.maxDurability !== undefined) {
    cloned.maxDurability = Math.trunc(item.maxDurability);
  }
  if (item.loadedAmmoDefId !== undefined) {
    cloned.loadedAmmoDefId = item.loadedAmmoDefId;
  }
  if (item.loadedCount !== undefined) {
    cloned.loadedCount = Math.trunc(item.loadedCount);
  }
  if (item.charges !== undefined) {
    cloned.charges = Math.trunc(item.charges);
  }
  if (item.attachedMods !== undefined) {
    const attachedMods: AttachedMods = {};
    if (item.attachedMods.muzzle !== undefined) {
      attachedMods.muzzle = cloneItemInstance(item.attachedMods.muzzle);
    }
    if (item.attachedMods.optic !== undefined) {
      attachedMods.optic = cloneItemInstance(item.attachedMods.optic);
    }
    if (item.attachedMods.underbarrel !== undefined) {
      attachedMods.underbarrel = cloneItemInstance(item.attachedMods.underbarrel);
    }
    if (item.attachedMods.stock !== undefined) {
      attachedMods.stock = cloneItemInstance(item.attachedMods.stock);
    }
    if (item.attachedMods.magazine !== undefined) {
      attachedMods.magazine = cloneItemInstance(item.attachedMods.magazine);
    }
    cloned.attachedMods = attachedMods;
  }
  if (item.carrierOperatorId !== undefined) {
    cloned.carrierOperatorId = item.carrierOperatorId;
  }
  if (item.insured === true) {
    cloned.insured = true;
  }
  return cloned;
}

export function cloneLoadout(loadout: Loadout): Loadout {
  const safe = sanitizeLoadout(loadout);
  return {
    weapon: safe.weapon ? cloneItemInstance(safe.weapon) : null,
    helmet: safe.helmet ? cloneItemInstance(safe.helmet) : null,
    vest: safe.vest ? cloneItemInstance(safe.vest) : null,
    rig: safe.rig ? cloneItemInstance(safe.rig) : null,
    backpack: safe.backpack ? cloneItemInstance(safe.backpack) : null,
    meds: safe.meds.map(cloneItemInstance),
    ammoPool: safe.ammoPool.map(cloneItemInstance),
    rigMags: safe.rigMags.map(cloneItemInstance),
    throwables: (safe.throwables ?? []).map(cloneItemInstance),
    keys: (safe.keys ?? []).map(cloneItemInstance),
  };
}

export function cloneOperatorRosterEntry(entry: OperatorRosterEntry): OperatorRosterEntry {
  const cloned: OperatorRosterEntry = {
    id: entry.id,
    name: entry.name,
    role: entry.role,
    level: entry.level,
    xp: entry.xp,
    perks: [...(entry.perks ?? [])],
    limbs: cloneLimbs(entry.limbs),
    analgesiaTurns: entry.analgesiaTurns,
    loadout: cloneLoadout(entry.loadout),
  };
  if (entry.activeAmmoDefId !== undefined) {
    cloned.activeAmmoDefId = entry.activeAmmoDefId;
  }
  if (entry.activeMagItemId !== undefined) {
    cloned.activeMagItemId = entry.activeMagItemId;
  }
  return cloned;
}

export function cloneCampaignState(state: CampaignState): CampaignState {
  const selectedZoneId: RaidZoneId =
    state.selectedZoneId === 'bunker'
      ? 'bunker'
      : state.selectedZoneId === 'clinic'
        ? 'clinic'
        : DEFAULT_RAID_ZONE_ID;
  const clonedContracts = state.contracts ? state.contracts.map((c) => ({ ...c })) : undefined;
  return {
    version: state.version,
    credits: state.credits,
    reloadMode: 'magazines',
    raidSeed: state.raidSeed,
    selectedZoneId,
    stash: state.stash.map(cloneItemInstance),
    roster: state.roster.map(cloneOperatorRosterEntry),
    contract: { ...state.contract },
    ...(clonedContracts ? { contracts: clonedContracts } : {}),
    ...(state.nextContractSeq !== undefined ? { nextContractSeq: state.nextContractSeq } : {}),
    traderRep: Math.max(0, Math.trunc(state.traderRep ?? 0)),
    hideout: sanitizeHideoutState(state.hideout),
    traderOffers: state.traderOffers.map((offer) => ({ ...offer })),
    raidHistory: state.raidHistory.map((summary) => ({
      ...summary,
      extractedLoot: summary.extractedLoot.map(cloneItemInstance),
      ...(summary.insuredRecoveredItems
        ? { insuredRecoveredItems: summary.insuredRecoveredItems.map(cloneItemInstance) }
        : {}),
      ...(summary.completedContractIds
        ? { completedContractIds: [...summary.completedContractIds] }
        : {}),
      operatorOutcomes: summary.operatorOutcomes.map((outcome) => ({
        ...outcome,
        lostGearIds: [...outcome.lostGearIds],
      })),
    })),
    nextItemSeq: state.nextItemSeq,
    nextRaidSeq: state.nextRaidSeq,
  };
}

export type ItemInstanceOverrides = Partial<Omit<ItemInstance, 'id' | 'defId'>>;

/**
 * Creates a deterministic ItemInstance with category-appropriate defaults.
 */
export function createItemInstance(
  defId: ItemDefId,
  nextSeq: number,
  overrides: ItemInstanceOverrides = {}
): ItemInstance {
  const def = getItemDef(defId);
  if (!def) {
    throw new Error(`Unknown item definition id: ${defId}`);
  }
  const safeSeq = Math.max(1, Math.trunc(nextSeq));
  const item: ItemInstance = {
    id: `item_${safeSeq}`,
    defId,
  };

  if (def.category === 'armor' || def.category === 'helmet') {
    const armorDef = getArmorDef(defId);
    const maxDurability =
      overrides.maxDurability !== undefined
        ? Math.max(1, Math.trunc(overrides.maxDurability))
        : (armorDef?.maxDurability ?? def.maxDurability);
    const durability =
      overrides.durability !== undefined
        ? Math.max(0, Math.min(maxDurability, Math.trunc(overrides.durability)))
        : maxDurability;
    item.durability = durability;
    item.maxDurability = maxDurability;
  } else if (def.category === 'med') {
    const medDef = getMedDef(defId);
    const maxCharges = medDef?.charges ?? def.charges;
    item.charges =
      overrides.charges !== undefined
        ? Math.max(0, Math.trunc(overrides.charges))
        : maxCharges;
  } else if (def.category === 'key') {
    const keyDef = getKeyDef(defId);
    const maxUses = keyDef?.maxUses ?? def.maxUses;
    item.charges =
      overrides.charges !== undefined
        ? Math.max(0, Math.trunc(overrides.charges))
        : maxUses;
  } else if (def.category === 'ammo') {
    const ammoDef = getAmmoDef(defId);
    item.quantity =
      overrides.quantity !== undefined
        ? Math.max(0, Math.trunc(overrides.quantity))
        : (ammoDef?.defaultStack ?? def.defaultStack);
  } else if (def.category === 'magazine') {
    const magDef = getMagDef(defId);
    const capacity = magDef?.capacity ?? def.capacity;
    const loadedCount =
      overrides.loadedCount !== undefined
        ? Math.max(0, Math.min(capacity, Math.trunc(overrides.loadedCount)))
        : 0;
    item.loadedCount = loadedCount;
    if (loadedCount > 0 && overrides.loadedAmmoDefId !== undefined) {
      item.loadedAmmoDefId = overrides.loadedAmmoDefId;
    }
  } else if (def.category === 'weapon') {
    const attachedMods: AttachedMods = {};
    if (overrides.attachedMods?.muzzle !== undefined) {
      attachedMods.muzzle = cloneItemInstance(overrides.attachedMods.muzzle);
    }
    if (overrides.attachedMods?.optic !== undefined) {
      attachedMods.optic = cloneItemInstance(overrides.attachedMods.optic);
    }
    if (overrides.attachedMods?.underbarrel !== undefined) {
      attachedMods.underbarrel = cloneItemInstance(overrides.attachedMods.underbarrel);
    }
    if (overrides.attachedMods?.stock !== undefined) {
      attachedMods.stock = cloneItemInstance(overrides.attachedMods.stock);
    }
    if (overrides.attachedMods?.magazine !== undefined) {
      attachedMods.magazine = cloneItemInstance(overrides.attachedMods.magazine);
    }
    item.attachedMods = attachedMods;
  }

  if (def.category !== 'ammo' && overrides.quantity !== undefined) {
    item.quantity = Math.max(0, Math.trunc(overrides.quantity));
  }
  if (overrides.carrierOperatorId !== undefined) {
    item.carrierOperatorId = overrides.carrierOperatorId;
  }
  if (overrides.insured === true) {
    item.insured = true;
  }

  return item;
}

/**
 * Stocks all weapons, ammo types, magazines, mods, vests, helmets, rigs, backpacks, and meds.
 */
export function createInitialTraderOffers(): TraderOffer[] {
  const offers: TraderOffer[] = [];

  for (const weapon of WEAPON_DEFS) {
    offers.push({
      id: `offer_${weapon.id}`,
      defId: weapon.id,
      priceCredits: Math.trunc(weapon.valueCredits),
      category: weapon.category,
      requiredLoyaltyLevel: getOfferRequiredLoyaltyLevel(weapon.id),
    });
  }
  for (const ammo of AMMO_DEFS) {
    offers.push({
      id: `offer_${ammo.id}`,
      defId: ammo.id,
      priceCredits: Math.trunc(ammo.valueCredits * ammo.defaultStack),
      quantity: ammo.defaultStack,
      category: ammo.category,
      requiredLoyaltyLevel: getOfferRequiredLoyaltyLevel(ammo.id),
    });
  }
  for (const mag of MAGAZINE_DEFS) {
    offers.push({
      id: `offer_${mag.id}`,
      defId: mag.id,
      priceCredits: Math.trunc(mag.valueCredits),
      category: mag.category,
      requiredLoyaltyLevel: getOfferRequiredLoyaltyLevel(mag.id),
    });
  }
  for (const mod of MOD_DEFS) {
    offers.push({
      id: `offer_${mod.id}`,
      defId: mod.id,
      priceCredits: Math.trunc(mod.valueCredits),
      category: mod.category,
      requiredLoyaltyLevel: getOfferRequiredLoyaltyLevel(mod.id),
    });
  }
  for (const armor of ARMOR_DEFS) {
    offers.push({
      id: `offer_${armor.id}`,
      defId: armor.id,
      priceCredits: Math.trunc(armor.valueCredits),
      category: armor.category,
      requiredLoyaltyLevel: getOfferRequiredLoyaltyLevel(armor.id),
    });
  }
  for (const rig of RIG_DEFS) {
    offers.push({
      id: `offer_${rig.id}`,
      defId: rig.id,
      priceCredits: Math.trunc(rig.valueCredits),
      category: rig.category,
      requiredLoyaltyLevel: getOfferRequiredLoyaltyLevel(rig.id),
    });
  }
  for (const backpack of BACKPACK_DEFS) {
    offers.push({
      id: `offer_${backpack.id}`,
      defId: backpack.id,
      priceCredits: Math.trunc(backpack.valueCredits),
      category: backpack.category,
      requiredLoyaltyLevel: getOfferRequiredLoyaltyLevel(backpack.id),
    });
  }
  for (const med of MED_DEFS) {
    offers.push({
      id: `offer_${med.id}`,
      defId: med.id,
      priceCredits: Math.trunc(med.valueCredits),
      category: med.category,
      requiredLoyaltyLevel: getOfferRequiredLoyaltyLevel(med.id),
    });
  }
  for (const throwable of THROWABLE_DEFS) {
    offers.push({
      id: `offer_${throwable.id}`,
      defId: throwable.id,
      priceCredits: Math.trunc(throwable.valueCredits),
      category: throwable.category,
      requiredLoyaltyLevel: getOfferRequiredLoyaltyLevel(throwable.id),
    });
  }
  for (const key of KEY_DEFS) {
    offers.push({
      id: `offer_${key.id}`,
      defId: key.id,
      priceCredits: Math.trunc(key.valueCredits),
      category: key.category,
      requiredLoyaltyLevel: getOfferRequiredLoyaltyLevel(key.id),
    });
  }

  return offers;
}

export function createInitialContract(index = 1): ContractState {
  const safeIndex = Math.max(1, Math.trunc(index));
  const slot = ((safeIndex - 1) % 6) + 1;
  switch (slot) {
    case 1:
      return {
        id: `contract_${safeIndex}`,
        title: safeIndex === 1 ? 'Recover 2F Intel Folder' : `Recover 2F Intel Folder #${safeIndex}`,
        description:
          'Locate the Classified Intel Folder on the depot second floor and extract with it alive.',
        targetItemDefId: CONTRACT_INTEL_DEF_ID,
        objectiveKind: 'recover_item',
        zoneId: 'depot',
        completed: false,
        claimed: false,
        rewardCredits: DEFAULT_CONTRACT_REWARD_CREDITS,
        rewardItemDefId: 'arm_c4_heavy',
        rewardRep: 120,
        active: true,
      };
    case 2:
      return {
        id: `contract_${safeIndex}`,
        title: `Eliminate Sector Boss #${safeIndex}`,
        description:
          'Neutralize the heavily armored Sector Boss in any raid zone and extract at least one operator alive.',
        targetItemDefId: CONTRACT_INTEL_DEF_ID,
        objectiveKind: 'eliminate_boss',
        completed: false,
        claimed: false,
        rewardCredits: 5200,
        rewardItemDefId: 'mod_suppressor',
        rewardRep: 150,
        active: true,
      };
    case 3:
      return {
        id: `contract_${safeIndex}`,
        title: `Extract Bio-Lab Specimen #${safeIndex}`,
        description:
          'Deploy to the Field Clinic, recover the Classified Bio-Sample from the 2F Bio-Lab, and extract alive.',
        targetItemDefId: CONTRACT_BIO_SAMPLE_DEF_ID,
        objectiveKind: 'recover_item',
        zoneId: 'clinic',
        completed: false,
        claimed: false,
        rewardCredits: 6500,
        rewardItemDefId: 'hlm_c4_altyn',
        rewardRep: 170,
        active: true,
      };
    case 4:
      return {
        id: `contract_${safeIndex}`,
        title: `Sweep 5 Hostiles #${safeIndex}`,
        description:
          'Eliminate at least 5 hostile Scavs, Raiders, or Bosses in a single raid and extract alive.',
        targetItemDefId: CONTRACT_INTEL_DEF_ID,
        objectiveKind: 'eliminate_enemies',
        targetCount: 5,
        completed: false,
        claimed: false,
        rewardCredits: 4800,
        rewardItemDefId: 'wpn_an94',
        rewardRep: 130,
        active: true,
      };
    case 5:
      return {
        id: `contract_${safeIndex}`,
        title: `Restore Sector Power #${safeIndex}`,
        description:
          'Activate the Power Switch in any raid zone to unlock the conditional extract and exfil alive.',
        targetItemDefId: CONTRACT_INTEL_DEF_ID,
        objectiveKind: 'power_extract',
        completed: false,
        claimed: false,
        rewardCredits: 5000,
        rewardItemDefId: 'rig_assault',
        rewardRep: 130,
        active: true,
      };
    default:
      return {
        id: `contract_${safeIndex}`,
        title: `Recover Bunker Core Drive #${safeIndex}`,
        description:
          'Breach the Underground Bunker, recover the Encrypted Bunker Drive from the 2F command core, and extract alive.',
        targetItemDefId: CONTRACT_BUNKER_DRIVE_DEF_ID,
        objectiveKind: 'recover_item',
        zoneId: 'bunker',
        completed: false,
        claimed: false,
        rewardCredits: 8500,
        rewardItemDefId: 'wpn_mk14_ebr',
        rewardRep: 220,
        active: true,
      };
  }
}

export function createInitialContractBoard(startIndex = 1): ContractState[] {
  const base = Math.max(1, Math.trunc(startIndex));
  return [
    createInitialContract(base),
    createInitialContract(base + 1),
    createInitialContract(base + 2),
  ];
}

export function getCampaignContracts(campaign: Pick<CampaignState, 'contract' | 'contracts'>): ContractState[] {
  if (campaign.contracts && campaign.contracts.length > 0) {
    return campaign.contracts;
  }
  return [campaign.contract];
}

export function createInitialCampaign(initialSeed = DEFAULT_INITIAL_RAID_SEED): CampaignState {
  const sanitizedSeed = sanitizeRaidSeed(initialSeed) || DEFAULT_INITIAL_RAID_SEED;
  let seq = 1;

  const alloc = (defId: ItemDefId, overrides?: ItemInstanceOverrides): ItemInstance => {
    const item = createItemInstance(defId, seq, overrides);
    seq++;
    return item;
  };

  const roster: OperatorRosterEntry[] = STARTER_OPERATOR_META.map(({ role, id, name }) => {
    const roleDef = getRoleDef(role);
    const magDef = getMagDef(roleDef.defaultMagDefId);
    const ammoDef = getAmmoDef(roleDef.defaultAmmoDefId);
    const magCap = magDef?.capacity ?? 10;
    const defaultStack = ammoDef?.defaultStack ?? magCap * 2;

    const weapon = alloc(roleDef.defaultWeaponDefId);
    const vest = alloc('arm_c2_light');
    const helmet = alloc('hlm_c2_pasgt');
    const rig = alloc('rig_commando');
    const backpack = alloc('pack_daypack');
    const meds = roleDef.defaultMedDefIds.map((medDefId) => alloc(medDefId));
    const ammoPool = [
      alloc(roleDef.defaultAmmoDefId, { quantity: defaultStack }),
      alloc(roleDef.defaultAmmoDefId, { quantity: defaultStack }),
    ];
    const throwables: ItemInstance[] = [];
    if (role === 'pointman') {
      throwables.push(alloc('gren_flash_zarya'));
    } else if (role === 'rifleman') {
      throwables.push(alloc('gren_frag_rgo'));
    } else if (role === 'medic') {
      throwables.push(alloc('gren_smoke_rdg'));
    }

    // Pre-pack compatible rig magazines and insert the first magazine into the weapon.
    const rigMags: ItemInstance[] = [];
    for (let i = 0; i < DEFAULT_STARTER_MAGS_PER_OPERATOR; i++) {
      rigMags.push(
        alloc(roleDef.defaultMagDefId, {
          loadedAmmoDefId: roleDef.defaultAmmoDefId,
          loadedCount: magCap,
        })
      );
    }

    const opEntry: OperatorRosterEntry = {
      id,
      name,
      role,
      level: 1,
      xp: 0,
      perks: [],
      limbs: createBaseLimbs(0),
      analgesiaTurns: 0,
      loadout: {
        weapon,
        helmet,
        vest,
        rig,
        backpack,
        meds,
        ammoPool,
        rigMags,
        throwables,
        keys: [],
      },
      activeAmmoDefId: roleDef.defaultAmmoDefId,
    };
    if (rigMags[0]) {
      opEntry.activeMagItemId = rigMags[0].id;
    }
    return opEntry;
  });

  const stash: ItemInstance[] = [
    // Backup squad weapons (full 4-operator re-arming set)
    alloc('wpn_saiga12'),
    alloc('wpn_ak74m'),
    alloc('wpn_sr25'),
    alloc('wpn_mp5k'),
    // Backup Class 2 armor & helmets (4 full sets)
    alloc('arm_c2_light'),
    alloc('arm_c2_light'),
    alloc('arm_c2_light'),
    alloc('arm_c2_light'),
    alloc('hlm_c2_pasgt'),
    alloc('hlm_c2_pasgt'),
    alloc('hlm_c2_pasgt'),
    alloc('hlm_c2_pasgt'),
    // Backup rigs & backpacks (4 rigs + 4 backpacks across two tiers)
    alloc('rig_commando'),
    alloc('rig_commando'),
    alloc('rig_scav_vest'),
    alloc('rig_scav_vest'),
    alloc('pack_daypack'),
    alloc('pack_daypack'),
    alloc('pack_sling'),
    alloc('pack_sling'),
    // Spare medical supplies
    alloc('med_bandage'),
    alloc('med_bandage'),
    alloc('med_bandage'),
    alloc('med_bandage'),
    alloc('med_splint'),
    alloc('med_splint'),
    alloc('med_splint'),
    alloc('med_ifak'),
    alloc('med_ifak'),
    alloc('med_ifak'),
    alloc('med_ifak'),
    alloc('med_painkiller'),
    alloc('med_painkiller'),
    alloc('med_painkiller'),
    alloc('med_hemostat'),
    // Starter throwables
    alloc('gren_frag_rgo'),
    alloc('gren_frag_rgo'),
    alloc('gren_frag_v40'),
    alloc('gren_smoke_rdg'),
    alloc('gren_smoke_rdg'),
    alloc('gren_flash_zarya'),
    alloc('gren_flash_zarya'),
    // Starter vault key for Depot 2F Vault Room
    alloc('key_depot_vault'),
    // Spare FMJ/Buckshot (2x), AP (1x), & specialty/slug ammo stacks across all four calibers
    alloc('ammo_9x19_fmj'),
    alloc('ammo_9x19_fmj'),
    alloc('ammo_9x19_subsonic'),
    alloc('ammo_9x19_ap'),
    alloc('ammo_545_fmj'),
    alloc('ammo_545_fmj'),
    alloc('ammo_545_hp'),
    alloc('ammo_545_ap'),
    alloc('ammo_762_fmj'),
    alloc('ammo_762_fmj'),
    alloc('ammo_762_m80'),
    alloc('ammo_762_ap'),
    alloc('ammo_12ga_buck'),
    alloc('ammo_12ga_buck'),
    alloc('ammo_12ga_slug'),
    alloc('ammo_12ga_ap20'),
    // Extra hideout weapon mods
    alloc('mod_red_dot'),
    alloc('mod_suppressor'),
    alloc('mod_laser_sight'),
    alloc('mod_foregrip'),
    alloc('mod_flash_hider'),
    alloc('mod_cqb_reflex'),
    alloc('mod_recoil_pad'),
    alloc('mod_folding_stock'),
    // Spare empty compatible magazines (2 per weapon)
    alloc('mag_saiga_8'),
    alloc('mag_saiga_8'),
    alloc('mag_ak74_30'),
    alloc('mag_ak74_30'),
    alloc('mag_sr25_10'),
    alloc('mag_sr25_10'),
    alloc('mag_mp5_24'),
    alloc('mag_mp5_24'),
    // Starter samples for the expanded calibers (7.62x39 & 5.56x45)
    alloc('wpn_sks'),
    alloc('mag_sks_10'),
    alloc('mag_sks_10'),
    alloc('ammo_762x39_fmj'),
    alloc('ammo_556_fmj'),
  ];

  const contracts = createInitialContractBoard(1);
  return {
    version: CAMPAIGN_VERSION,
    credits: DEFAULT_INITIAL_CREDITS,
    reloadMode: 'magazines',
    raidSeed: sanitizedSeed,
    selectedZoneId: DEFAULT_RAID_ZONE_ID,
    stash,
    roster,
    contract: { ...contracts[0]! },
    contracts,
    nextContractSeq: CONTRACT_BOARD_SIZE + 1,
    traderRep: 0,
    hideout: createInitialHideoutState(),
    traderOffers: createInitialTraderOffers(),
    raidHistory: [],
    nextItemSeq: seq,
    nextRaidSeq: 1,
  };
}

/**
 * Normalizes and upgrades persisted CampaignState records (e.g. v1 saves missing
 * rig/backpack slots and trader offers) so existing Ironman saves load safely.
 */
export function sanitizeCampaignState(raw: CampaignState): CampaignState {
  const rawVersion = Math.trunc(raw.version ?? 1);
  const next = cloneCampaignState(raw);
  let nextSeq = Math.max(1, Math.trunc(next.nextItemSeq ?? 1));

  const trackSeq = (item: ItemInstance | null | undefined): void => {
    if (!item) return;
    const match = /^item_(\d+)$/.exec(item.id);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed)) {
        nextSeq = Math.max(nextSeq, Math.trunc(parsed) + 1);
      }
    }
    if (item.attachedMods?.muzzle) trackSeq(item.attachedMods.muzzle);
    if (item.attachedMods?.optic) trackSeq(item.attachedMods.optic);
    if (item.attachedMods?.underbarrel) trackSeq(item.attachedMods.underbarrel);
    if (item.attachedMods?.stock) trackSeq(item.attachedMods.stock);
    if (item.attachedMods?.magazine) trackSeq(item.attachedMods.magazine);
  };

  for (const item of next.stash) trackSeq(item);
  for (let i = 0; i < next.roster.length; i++) {
    const op = next.roster[i]!;
    const rawOp = raw.roster[i] as unknown as Record<string, unknown> | undefined;
    op.perks = sanitizePerks(op.level, op.perks);
    const expectedMax = getOperatorLimbMaxHp(op.level, op.perks);
    for (const zone of LIMB_ZONES) {
      const limb = op.limbs[zone];
      if (limb.maxHp < expectedMax[zone]) {
        const delta = expectedMax[zone] - limb.maxHp;
        limb.maxHp = expectedMax[zone];
        if (!limb.blacked && limb.hp > 0) {
          limb.hp = Math.min(limb.maxHp, limb.hp + delta);
        }
      }
    }
    op.loadout = sanitizeLoadout(op.loadout);

    // Losslessly migrate legacy pool-reload saves into physical magazine inventories.
    const legacyLoadedCount = Math.max(0, Math.trunc(Number(rawOp?.poolLoadedCount ?? 0)));
    const legacyLoadedAmmoDefId =
      typeof rawOp?.poolLoadedAmmoDefId === 'string' ? rawOp.poolLoadedAmmoDefId : undefined;
    if (legacyLoadedCount > 0 && legacyLoadedAmmoDefId) {
      const existingStack = op.loadout.ammoPool.find((s) => s.defId === legacyLoadedAmmoDefId);
      if (existingStack) {
        existingStack.quantity =
          Math.max(0, Math.trunc(existingStack.quantity ?? 0)) + legacyLoadedCount;
      } else {
        op.loadout.ammoPool.push(
          createItemInstance(legacyLoadedAmmoDefId, nextSeq, { quantity: legacyLoadedCount })
        );
        nextSeq++;
      }
      if (!op.activeAmmoDefId) {
        op.activeAmmoDefId = legacyLoadedAmmoDefId;
      }
    }
    const opRecord = op as unknown as Record<string, unknown>;
    delete opRecord.poolLoadedAmmoDefId;
    delete opRecord.poolLoadedCount;

    if (op.loadout.weapon?.attachedMods?.magazine) {
      const attachedMag = op.loadout.weapon.attachedMods.magazine;
      const nextAttached: AttachedMods = { ...op.loadout.weapon.attachedMods };
      delete nextAttached.magazine;
      op.loadout.weapon.attachedMods = nextAttached;
      if (isMagCompatibleWithWeapon(attachedMag.defId, op.loadout.weapon.defId)) {
        op.loadout.rigMags.unshift(attachedMag);
        if (Math.trunc(attachedMag.loadedCount ?? 0) > 0 || !op.activeMagItemId) {
          op.activeMagItemId = attachedMag.id;
        }
      } else {
        next.stash.push(attachedMag);
      }
    }

    if (op.loadout.weapon) {
      const currentActive = op.activeMagItemId
        ? op.loadout.rigMags.find(
            (m) =>
              m.id === op.activeMagItemId &&
              isMagCompatibleWithWeapon(m.defId, op.loadout.weapon!.defId)
          )
        : undefined;
      if (currentActive) {
        if (Math.trunc(currentActive.loadedCount ?? 0) > 0 && currentActive.loadedAmmoDefId) {
          op.activeAmmoDefId = currentActive.loadedAmmoDefId;
        }
      } else {
        let bestMag: ItemInstance | undefined;
        let bestCount = -1;
        for (const mag of op.loadout.rigMags) {
          if (!isMagCompatibleWithWeapon(mag.defId, op.loadout.weapon.defId)) {
            continue;
          }
          const cnt = Math.max(0, Math.trunc(mag.loadedCount ?? 0));
          if (cnt > bestCount) {
            bestCount = cnt;
            bestMag = mag;
          }
        }
        if (bestMag) {
          op.activeMagItemId = bestMag.id;
          if (Math.trunc(bestMag.loadedCount ?? 0) > 0 && bestMag.loadedAmmoDefId) {
            op.activeAmmoDefId = bestMag.loadedAmmoDefId;
          }
        } else {
          delete op.activeMagItemId;
        }
      }
    } else {
      delete op.activeMagItemId;
    }

    trackSeq(op.loadout.weapon);
    trackSeq(op.loadout.helmet);
    trackSeq(op.loadout.vest);
    trackSeq(op.loadout.rig);
    trackSeq(op.loadout.backpack);
    for (const m of op.loadout.meds) trackSeq(m);
    for (const a of op.loadout.ammoPool) trackSeq(a);
    for (const mag of op.loadout.rigMags) trackSeq(mag);
    for (const thr of op.loadout.throwables ?? []) trackSeq(thr);
    for (const key of op.loadout.keys ?? []) trackSeq(key);
  }

  next.reloadMode = 'magazines';
  if (next.selectedZoneId !== 'clinic' && next.selectedZoneId !== 'bunker') {
    next.selectedZoneId = DEFAULT_RAID_ZONE_ID;
  }
  if (!next.contract.objectiveKind) {
    next.contract.objectiveKind = 'recover_item';
  }
  if (next.contract.rewardRep === undefined) {
    next.contract.rewardRep = 120;
  }

  next.hideout = sanitizeHideoutState(next.hideout);
  next.traderRep = Math.max(0, Math.trunc(next.traderRep ?? 0));

  // Normalize 3-contract board without duplicating (objectiveKind, zoneId)
  const board: ContractState[] =
    next.contracts && next.contracts.length > 0
      ? next.contracts.map((c) => ({
          ...c,
          objectiveKind: c.objectiveKind ?? 'recover_item',
          rewardRep: c.rewardRep ?? 120,
        }))
      : [{ ...next.contract }];
  let nextContractSeq = Math.max(
    1,
    Math.trunc(next.nextContractSeq ?? 1),
    ...board.map((c) => {
      const m = /^contract_(\d+)$/.exec(c.id);
      return m ? Math.trunc(Number(m[1])) + 1 : 1;
    })
  );
  const sig = (c: ContractState) => `${c.objectiveKind ?? 'recover_item'}:${c.zoneId ?? 'any'}`;
  while (board.length < CONTRACT_BOARD_SIZE) {
    const existingSigs = new Set(board.map(sig));
    let candidate = createInitialContract(nextContractSeq);
    nextContractSeq++;
    for (let tries = 0; tries < 6 && existingSigs.has(sig(candidate)); tries++) {
      candidate = createInitialContract(nextContractSeq);
      nextContractSeq++;
    }
    board.push(candidate);
  }
  next.contracts = board;
  next.nextContractSeq = nextContractSeq;
  next.contract = { ...board[0]! };

  for (const offer of next.traderOffers) {
    offer.requiredLoyaltyLevel = getOfferRequiredLoyaltyLevel(offer.defId);
  }

  if (rawVersion < CAMPAIGN_VERSION) {
    for (const op of next.roster) {
      if (op.loadout.rig === null && op.loadout.backpack === null && op.loadout.weapon !== null) {
        op.loadout.rig = createItemInstance('rig_commando', nextSeq);
        nextSeq++;
        op.loadout.backpack = createItemInstance('pack_daypack', nextSeq);
        nextSeq++;
      }
    }

    const existingOfferIds = new Set(next.traderOffers.map((offer) => offer.id));
    for (const offer of createInitialTraderOffers()) {
      if (!existingOfferIds.has(offer.id)) {
        next.traderOffers.push(offer);
      }
    }

    next.version = CAMPAIGN_VERSION;
  }

  next.nextItemSeq = nextSeq;
  return next;
}
