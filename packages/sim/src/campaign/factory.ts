import {
  AMMO_DEFS,
  ARMOR_DEFS,
  MAGAZINE_DEFS,
  MED_DEFS,
  MOD_DEFS,
  WEAPON_DEFS,
  getAmmoDef,
  getArmorDef,
  getItemDef,
  getMagDef,
  getMedDef,
} from '../data/catalog';
import { createBaseLimbs, getRoleDef } from '../data/roles';
import type {
  CampaignState,
  ContractState,
  OperatorRosterEntry,
  TraderOffer,
} from '../types/campaign';
import type { Credits, EntityId, ItemDefId } from '../types/common';
import type { AttachedMods, ItemInstance } from '../types/items';
import type { LimbState, LimbZone, Loadout, OperatorRole } from '../types/unit';

export const CAMPAIGN_VERSION = 1;
export const DEFAULT_INITIAL_CREDITS: Credits = 20000;
export const DEFAULT_INITIAL_RAID_SEED = 'FLATOV-1042';
export const CONTRACT_INTEL_DEF_ID: ItemDefId = 'val_intel_folder';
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
    cloned.attachedMods = attachedMods;
  }
  if (item.carrierOperatorId !== undefined) {
    cloned.carrierOperatorId = item.carrierOperatorId;
  }
  return cloned;
}

export function cloneLoadout(loadout: Loadout): Loadout {
  return {
    weapon: loadout.weapon ? cloneItemInstance(loadout.weapon) : null,
    helmet: loadout.helmet ? cloneItemInstance(loadout.helmet) : null,
    vest: loadout.vest ? cloneItemInstance(loadout.vest) : null,
    meds: loadout.meds.map(cloneItemInstance),
    ammoPool: loadout.ammoPool.map(cloneItemInstance),
    rigMags: loadout.rigMags.map(cloneItemInstance),
  };
}

export function cloneOperatorRosterEntry(entry: OperatorRosterEntry): OperatorRosterEntry {
  const cloned: OperatorRosterEntry = {
    id: entry.id,
    name: entry.name,
    role: entry.role,
    level: entry.level,
    xp: entry.xp,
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
  if (entry.poolLoadedAmmoDefId !== undefined) {
    cloned.poolLoadedAmmoDefId = entry.poolLoadedAmmoDefId;
  }
  if (entry.poolLoadedCount !== undefined) {
    cloned.poolLoadedCount = entry.poolLoadedCount;
  }
  return cloned;
}

export function cloneCampaignState(state: CampaignState): CampaignState {
  return {
    version: state.version,
    credits: state.credits,
    reloadMode: state.reloadMode,
    raidSeed: state.raidSeed,
    stash: state.stash.map(cloneItemInstance),
    roster: state.roster.map(cloneOperatorRosterEntry),
    contract: { ...state.contract },
    traderOffers: state.traderOffers.map((offer) => ({ ...offer })),
    raidHistory: state.raidHistory.map((summary) => ({
      ...summary,
      extractedLoot: summary.extractedLoot.map(cloneItemInstance),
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
    item.attachedMods = attachedMods;
  }

  if (def.category !== 'ammo' && overrides.quantity !== undefined) {
    item.quantity = Math.max(0, Math.trunc(overrides.quantity));
  }
  if (overrides.carrierOperatorId !== undefined) {
    item.carrierOperatorId = overrides.carrierOperatorId;
  }

  return item;
}

/**
 * Stocks all 4 weapons, 8 ammo types, 4 magazines, 4 mods, 3 vests, 3 helmets, and 4 meds.
 */
export function createInitialTraderOffers(): TraderOffer[] {
  const offers: TraderOffer[] = [];

  for (const weapon of WEAPON_DEFS) {
    offers.push({
      id: `offer_${weapon.id}`,
      defId: weapon.id,
      priceCredits: Math.trunc(weapon.valueCredits),
      category: weapon.category,
    });
  }
  for (const ammo of AMMO_DEFS) {
    offers.push({
      id: `offer_${ammo.id}`,
      defId: ammo.id,
      priceCredits: Math.trunc(ammo.valueCredits * ammo.defaultStack),
      quantity: ammo.defaultStack,
      category: ammo.category,
    });
  }
  for (const mag of MAGAZINE_DEFS) {
    offers.push({
      id: `offer_${mag.id}`,
      defId: mag.id,
      priceCredits: Math.trunc(mag.valueCredits),
      category: mag.category,
    });
  }
  for (const mod of MOD_DEFS) {
    offers.push({
      id: `offer_${mod.id}`,
      defId: mod.id,
      priceCredits: Math.trunc(mod.valueCredits),
      category: mod.category,
    });
  }
  for (const armor of ARMOR_DEFS) {
    offers.push({
      id: `offer_${armor.id}`,
      defId: armor.id,
      priceCredits: Math.trunc(armor.valueCredits),
      category: armor.category,
    });
  }
  for (const med of MED_DEFS) {
    offers.push({
      id: `offer_${med.id}`,
      defId: med.id,
      priceCredits: Math.trunc(med.valueCredits),
      category: med.category,
    });
  }

  return offers;
}

export function createInitialContract(index = 1): ContractState {
  const safeIndex = Math.max(1, Math.trunc(index));
  const rewardItemDefId: ItemDefId = safeIndex % 2 === 1 ? 'arm_c4_heavy' : 'mod_suppressor';
  return {
    id: `contract_${safeIndex}`,
    title: safeIndex === 1 ? 'Recover 2F Intel Folder' : `Recover 2F Intel Folder #${safeIndex}`,
    description:
      'Locate the Classified Intel Folder on the depot second floor and extract with it alive.',
    targetItemDefId: CONTRACT_INTEL_DEF_ID,
    completed: false,
    claimed: false,
    rewardCredits: DEFAULT_CONTRACT_REWARD_CREDITS,
    rewardItemDefId,
    active: true,
  };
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
    const meds = roleDef.defaultMedDefIds.map((medDefId) => alloc(medDefId));
    const ammoPool = [
      alloc(roleDef.defaultAmmoDefId, { quantity: defaultStack }),
      alloc(roleDef.defaultAmmoDefId, { quantity: defaultStack }),
    ];

    // Pre-pack compatible rig magazines so switching to 'magazines' works immediately.
    const rigMags: ItemInstance[] = [];
    for (let i = 0; i < DEFAULT_STARTER_MAGS_PER_OPERATOR; i++) {
      rigMags.push(
        alloc(roleDef.defaultMagDefId, {
          loadedAmmoDefId: roleDef.defaultAmmoDefId,
          loadedCount: magCap,
        })
      );
    }

    return {
      id,
      name,
      role,
      level: 1,
      xp: 0,
      limbs: createBaseLimbs(0),
      analgesiaTurns: 0,
      loadout: {
        weapon,
        helmet,
        vest,
        meds,
        ammoPool,
        rigMags,
      },
      activeAmmoDefId: roleDef.defaultAmmoDefId,
      poolLoadedAmmoDefId: roleDef.defaultAmmoDefId,
      poolLoadedCount: magCap,
    };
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
    // Spare FMJ/Buckshot (2x) & AP/Slug (1x) ammo stacks across all four calibers
    alloc('ammo_9x19_fmj'),
    alloc('ammo_9x19_fmj'),
    alloc('ammo_9x19_ap'),
    alloc('ammo_545_fmj'),
    alloc('ammo_545_fmj'),
    alloc('ammo_545_ap'),
    alloc('ammo_762_fmj'),
    alloc('ammo_762_fmj'),
    alloc('ammo_762_ap'),
    alloc('ammo_12ga_buck'),
    alloc('ammo_12ga_buck'),
    alloc('ammo_12ga_ap20'),
    // Extra hideout weapon mods
    alloc('mod_red_dot'),
    alloc('mod_suppressor'),
    // Spare empty compatible magazines (2 per weapon)
    alloc('mag_saiga_8'),
    alloc('mag_saiga_8'),
    alloc('mag_ak74_30'),
    alloc('mag_ak74_30'),
    alloc('mag_sr25_10'),
    alloc('mag_sr25_10'),
    alloc('mag_mp5_24'),
    alloc('mag_mp5_24'),
  ];

  return {
    version: CAMPAIGN_VERSION,
    credits: DEFAULT_INITIAL_CREDITS,
    reloadMode: 'pool',
    raidSeed: sanitizedSeed,
    stash,
    roster,
    contract: createInitialContract(1),
    traderOffers: createInitialTraderOffers(),
    raidHistory: [],
    nextItemSeq: seq,
    nextRaidSeq: 1,
  };
}
