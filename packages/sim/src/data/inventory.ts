import type { EntityId, Grams, ItemDefId } from '../types/common';
import type { ItemInstance } from '../types/items';
import type { Loadout, PerkId } from '../types/unit';
import { getAmmoDef, getBackpackDef, getItemDef, getRigDef } from './catalog';
import { getPerkModifiers } from './perks';

export const BASE_POCKET_SLOTS = 4;
export const BASE_LOOT_POUCH_SLOTS = 2;

export interface SlotCapacitySummary {
  usedSlots: number;
  maxSlots: number;
  freeSlots: number;
}

export function getItemSlotSize(itemOrDefId: ItemInstance | ItemDefId): number {
  const defId = typeof itemOrDefId === 'string' ? itemOrDefId : itemOrDefId.defId;
  const def = getItemDef(defId);
  if (!def) {
    return 1;
  }
  return Math.max(1, Math.trunc(def.slotSize));
}

export function getItemInstanceWeightG(item: ItemInstance | null | undefined): Grams {
  if (!item) {
    return 0;
  }
  const def = getItemDef(item.defId);
  if (!def) {
    return 0;
  }
  if (def.category === 'ammo') {
    return def.weightG * Math.max(0, Math.trunc(item.quantity ?? 0));
  }
  if (def.category === 'weapon') {
    let total = def.weightG;
    if (item.attachedMods?.muzzle) {
      total += getItemInstanceWeightG(item.attachedMods.muzzle);
    }
    if (item.attachedMods?.optic) {
      total += getItemInstanceWeightG(item.attachedMods.optic);
    }
    if (item.attachedMods?.underbarrel) {
      total += getItemInstanceWeightG(item.attachedMods.underbarrel);
    }
    if (item.attachedMods?.stock) {
      total += getItemInstanceWeightG(item.attachedMods.stock);
    }
    if (item.attachedMods?.magazine) {
      total += getItemInstanceWeightG(item.attachedMods.magazine);
    }
    return total;
  }
  if (def.category === 'magazine') {
    let total = def.weightG;
    const loadedCount = Math.max(0, Math.trunc(item.loadedCount ?? 0));
    if (loadedCount > 0 && item.loadedAmmoDefId !== undefined) {
      const ammoDef = getAmmoDef(item.loadedAmmoDefId);
      if (ammoDef) {
        total += ammoDef.weightG * loadedCount;
      }
    }
    return total;
  }
  return def.weightG * Math.max(1, Math.trunc(item.quantity ?? 1));
}

export function getRigCapacitySlots(
  loadout: Pick<Loadout, 'rig'>,
  perks?: readonly PerkId[]
): number {
  const bonus = loadout.rig ? (getRigDef(loadout.rig.defId)?.rigSlots ?? 0) : 0;
  return (
    BASE_POCKET_SLOTS +
    Math.max(0, Math.trunc(bonus)) +
    getPerkModifiers(perks).rigSlotsBonus
  );
}

export function getBackpackCapacitySlots(
  loadout: Pick<Loadout, 'backpack'>,
  perks?: readonly PerkId[]
): number {
  const bonus = loadout.backpack
    ? (getBackpackDef(loadout.backpack.defId)?.backpackSlots ?? 0)
    : 0;
  return (
    BASE_LOOT_POUCH_SLOTS +
    Math.max(0, Math.trunc(bonus)) +
    getPerkModifiers(perks).backpackSlotsBonus
  );
}

export function getLoadoutCarryBonusG(
  loadout?: Pick<Loadout, 'rig' | 'backpack'> | null
): Grams {
  if (!loadout) {
    return 0;
  }
  const rigBonus = loadout.rig ? (getRigDef(loadout.rig.defId)?.carryBonusG ?? 0) : 0;
  const packBonus = loadout.backpack
    ? (getBackpackDef(loadout.backpack.defId)?.carryBonusG ?? 0)
    : 0;
  return Math.max(0, Math.trunc(rigBonus)) + Math.max(0, Math.trunc(packBonus));
}

export function getRigUsedSlots(
  loadout: Pick<Loadout, 'meds' | 'ammoPool' | 'rigMags' | 'throwables' | 'keys'>
): number {
  let used = 0;
  for (const med of loadout.meds) {
    used += getItemSlotSize(med);
  }
  for (const ammo of loadout.ammoPool) {
    if (Math.trunc(ammo.quantity ?? 0) > 0) {
      used += getItemSlotSize(ammo);
    }
  }
  for (const mag of loadout.rigMags) {
    used += getItemSlotSize(mag);
  }
  for (const throwable of loadout.throwables ?? []) {
    used += getItemSlotSize(throwable);
  }
  for (const key of loadout.keys ?? []) {
    used += getItemSlotSize(key);
  }
  return used;
}

export function getOperatorRigSpace(
  loadout: Pick<Loadout, 'rig' | 'meds' | 'ammoPool' | 'rigMags' | 'throwables' | 'keys'>,
  perks?: readonly PerkId[]
): SlotCapacitySummary {
  const usedSlots = getRigUsedSlots(loadout);
  const maxSlots = getRigCapacitySlots(loadout, perks);
  return {
    usedSlots,
    maxSlots,
    freeSlots: Math.max(0, maxSlots - usedSlots),
  };
}

export function getOperatorLootUsedSlots(
  operatorId: EntityId,
  squadLoot: readonly ItemInstance[]
): number {
  let used = 0;
  for (const item of squadLoot) {
    if (item.carrierOperatorId === operatorId) {
      used += getItemSlotSize(item);
    }
  }
  return used;
}

export function getOperatorBackpackSpace(
  operatorId: EntityId,
  loadout: Pick<Loadout, 'backpack'>,
  squadLoot: readonly ItemInstance[],
  perks?: readonly PerkId[]
): SlotCapacitySummary {
  const usedSlots = getOperatorLootUsedSlots(operatorId, squadLoot);
  const maxSlots = getBackpackCapacitySlots(loadout, perks);
  return {
    usedSlots,
    maxSlots,
    freeSlots: Math.max(0, maxSlots - usedSlots),
  };
}

export function getAdditionalSlotsNeededForAmmo(
  stacks: readonly ItemInstance[],
  ammoDefId: ItemDefId,
  count: number
): number {
  let remaining = Math.max(0, Math.trunc(count));
  if (remaining <= 0) {
    return 0;
  }
  const ammoDef = getAmmoDef(ammoDefId);
  if (!ammoDef) {
    return 1;
  }
  const maxStack = Math.max(1, ammoDef.maxStack ?? ammoDef.defaultStack);
  const slotSize = Math.max(1, Math.trunc(ammoDef.slotSize));

  for (const stack of stacks) {
    if (remaining <= 0) {
      break;
    }
    if (stack.defId !== ammoDefId) {
      continue;
    }
    const qty = Math.max(0, Math.trunc(stack.quantity ?? 0));
    if (qty < maxStack) {
      remaining -= Math.min(maxStack - qty, remaining);
    }
  }

  if (remaining <= 0) {
    return 0;
  }
  return Math.ceil(remaining / maxStack) * slotSize;
}

export function canFitItemInRig(
  loadout: Pick<Loadout, 'rig' | 'meds' | 'ammoPool' | 'rigMags' | 'throwables' | 'keys'>,
  item: ItemInstance,
  quantityOverride?: number,
  perks?: readonly PerkId[]
): boolean {
  const space = getOperatorRigSpace(loadout, perks);
  const def = getItemDef(item.defId);
  if (!def) {
    return false;
  }
  if (def.category === 'ammo') {
    const qty =
      quantityOverride !== undefined
        ? Math.max(0, Math.trunc(quantityOverride))
        : Math.max(0, Math.trunc(item.quantity ?? 0));
    if (qty <= 0) {
      return false;
    }
    const extraSlots = getAdditionalSlotsNeededForAmmo(loadout.ammoPool, item.defId, qty);
    return space.usedSlots + extraSlots <= space.maxSlots;
  }
  return space.usedSlots + getItemSlotSize(item) <= space.maxSlots;
}

export function canFitItemInBackpack(
  operatorId: EntityId,
  loadout: Pick<Loadout, 'backpack'>,
  squadLoot: readonly ItemInstance[],
  item: ItemInstance,
  perks?: readonly PerkId[]
): boolean {
  const space = getOperatorBackpackSpace(operatorId, loadout, squadLoot, perks);
  return space.usedSlots + getItemSlotSize(item) <= space.maxSlots;
}

export function getLoadoutWeightG(loadout: Loadout): Grams {
  let total = 0;
  total += getItemInstanceWeightG(loadout.weapon);
  total += getItemInstanceWeightG(loadout.helmet);
  total += getItemInstanceWeightG(loadout.vest);
  total += getItemInstanceWeightG(loadout.rig);
  total += getItemInstanceWeightG(loadout.backpack);
  for (const med of loadout.meds) {
    total += getItemInstanceWeightG(med);
  }
  for (const ammo of loadout.ammoPool) {
    total += getItemInstanceWeightG(ammo);
  }
  for (const mag of loadout.rigMags) {
    total += getItemInstanceWeightG(mag);
  }
  for (const throwable of loadout.throwables ?? []) {
    total += getItemInstanceWeightG(throwable);
  }
  for (const key of loadout.keys ?? []) {
    total += getItemInstanceWeightG(key);
  }
  return total;
}

export function sanitizeLoadout(raw: Partial<Loadout> | null | undefined): Loadout {
  return {
    weapon: raw?.weapon ?? null,
    helmet: raw?.helmet ?? null,
    vest: raw?.vest ?? null,
    rig: raw?.rig ?? null,
    backpack: raw?.backpack ?? null,
    meds: Array.isArray(raw?.meds) ? raw.meds : [],
    ammoPool: Array.isArray(raw?.ammoPool) ? raw.ammoPool : [],
    rigMags: Array.isArray(raw?.rigMags) ? raw.rigMags : [],
    throwables: Array.isArray(raw?.throwables) ? raw.throwables : [],
    keys: Array.isArray(raw?.keys) ? raw.keys : [],
  };
}
