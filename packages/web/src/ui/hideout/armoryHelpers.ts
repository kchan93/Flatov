import {
  getAmmoDef,
  getArmorDef,
  getBackpackDef,
  getItemDef,
  getItemInstanceWeightG,
  getItemSlotSize,
  getKeyDef,
  getMagDef,
  getMedDef,
  getModDef,
  getRigDef,
  getThrowableDef,
  getValuableDef,
  getWeaponDef,
  getWeaponMagCapacity,
  isAmmoCompatibleWithWeapon,
  isMagCompatibleWithWeapon,
  isModCompatibleWithWeapon,
} from '@flatov/sim';
import type {
  ItemCategory,
  ItemDefId,
  ItemInstance,
  ModSlot,
  OperatorRosterEntry,
} from '@flatov/sim';

export type ArmorySlotFilter =
  | {
      kind: 'weapon' | 'helmet' | 'vest' | 'rig' | 'backpack' | 'rigBucket';
      label: string;
    }
  | {
      kind: 'modSlot';
      modSlot: ModSlot;
      label: string;
    };

export type ArmoryStashFilter =
  | 'all'
  | 'fits'
  | 'weapons'
  | 'mags'
  | 'mods'
  | 'armor'
  | 'gear'
  | 'ammo'
  | 'meds'
  | 'throwables'
  | 'keys'
  | 'valuables';

export interface StashItemGroup {
  key: string;
  representative: ItemInstance;
  items: ItemInstance[];
  count: number;
}

export const ARMORY_FILTER_OPTIONS: readonly { id: ArmoryStashFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'fits', label: 'Fits Op' },
  { id: 'weapons', label: 'Weapons' },
  { id: 'mags', label: 'Mags' },
  { id: 'mods', label: 'Mods' },
  { id: 'armor', label: 'Armor' },
  { id: 'gear', label: 'Rigs/Packs' },
  { id: 'ammo', label: 'Ammo' },
  { id: 'meds', label: 'Meds' },
  { id: 'throwables', label: 'Grenades' },
  { id: 'keys', label: 'Keys' },
  { id: 'valuables', label: 'Valuables' },
];

export function getStashItemGroupKey(item: ItemInstance): string {
  const mods = item.attachedMods;
  const modSig = mods
    ? [
        mods.muzzle?.defId ?? '',
        mods.optic?.defId ?? '',
        mods.underbarrel?.defId ?? '',
        mods.stock?.defId ?? '',
        mods.magazine?.defId ?? '',
      ].join(',')
    : '';
  return [
    item.defId,
    item.quantity ?? '',
    item.durability ?? '',
    item.maxDurability ?? '',
    item.charges ?? '',
    item.loadedCount ?? '',
    item.loadedAmmoDefId ?? '',
    modSig,
  ].join('|');
}

export function groupStashItems(items: readonly ItemInstance[]): StashItemGroup[] {
  const byKey = new Map<string, StashItemGroup>();
  const groups: StashItemGroup[] = [];
  for (const item of items) {
    const key = getStashItemGroupKey(item);
    const existing = byKey.get(key);
    if (existing) {
      existing.items.push(item);
      existing.count++;
    } else {
      const group: StashItemGroup = {
        key,
        representative: item,
        items: [item],
        count: 1,
      };
      byKey.set(key, group);
      groups.push(group);
    }
  }
  return groups;
}

export function isItemUsefulForOperator(item: ItemInstance, op: OperatorRosterEntry): boolean {
  const def = getItemDef(item.defId);
  if (!def) {
    return false;
  }
  switch (def.category) {
    case 'weapon':
    case 'helmet':
    case 'armor':
    case 'rig':
    case 'backpack':
    case 'med':
    case 'throwable':
    case 'key':
      return true;
    case 'mod':
      return op.loadout.weapon !== null && isModCompatibleWithWeapon(item.defId, op.loadout.weapon.defId);
    case 'magazine':
      return op.loadout.weapon !== null && isMagCompatibleWithWeapon(item.defId, op.loadout.weapon.defId);
    case 'ammo':
      return op.loadout.weapon !== null && isAmmoCompatibleWithWeapon(item.defId, op.loadout.weapon.defId);
    default:
      return false;
  }
}

export function matchesArmoryStashFilter(
  item: ItemInstance,
  op: OperatorRosterEntry,
  slotFilter: ArmorySlotFilter | null,
  categoryFilter: ArmoryStashFilter,
  searchQuery: string
): boolean {
  const def = getItemDef(item.defId);
  if (!def) {
    return false;
  }

  const q = searchQuery.trim().toLowerCase();
  if (q.length > 0) {
    const cal =
      'caliber' in def && typeof def.caliber === 'string' ? def.caliber : '';
    const haystack = `${def.name} ${def.shortName} ${def.description} ${def.category} ${cal}`.toLowerCase();
    if (!haystack.includes(q)) {
      return false;
    }
  }

  if (slotFilter !== null) {
    switch (slotFilter.kind) {
      case 'weapon':
        return def.category === 'weapon';
      case 'helmet':
        return def.category === 'helmet';
      case 'vest':
        return def.category === 'armor';
      case 'rig':
        return def.category === 'rig';
      case 'backpack':
        return def.category === 'backpack';
      case 'rigBucket':
        return (
          def.category === 'magazine' ||
          def.category === 'ammo' ||
          def.category === 'med' ||
          def.category === 'throwable' ||
          def.category === 'key'
        );
      case 'modSlot': {
        const weapon = op.loadout.weapon;
        if (!weapon) {
          return false;
        }
        if (slotFilter.modSlot === 'magazine') {
          return def.category === 'magazine' && isMagCompatibleWithWeapon(item.defId, weapon.defId);
        }
        const modDef = getModDef(item.defId);
        return (
          modDef !== undefined &&
          modDef.slot === slotFilter.modSlot &&
          isModCompatibleWithWeapon(item.defId, weapon.defId)
        );
      }
    }
  }

  switch (categoryFilter) {
    case 'all':
      return true;
    case 'fits':
      return isItemUsefulForOperator(item, op);
    case 'weapons':
      return def.category === 'weapon';
    case 'mags':
      return def.category === 'magazine';
    case 'mods':
      return def.category === 'mod';
    case 'armor':
      return def.category === 'armor' || def.category === 'helmet';
    case 'gear':
      return def.category === 'rig' || def.category === 'backpack';
    case 'ammo':
      return def.category === 'ammo';
    case 'meds':
      return def.category === 'med';
    case 'throwables':
      return def.category === 'throwable';
    case 'keys':
      return def.category === 'key';
    case 'valuables':
      return def.category === 'valuable';
  }
}

export function getOperatorHealthPct(op: OperatorRosterEntry): number {
  const zones = ['HEAD', 'THORAX', 'ARMS', 'LEGS'] as const;
  let hp = 0;
  let maxHp = 0;
  for (const zone of zones) {
    const limb = op.limbs[zone];
    hp += Math.max(0, Math.trunc(limb.hp));
    maxHp += Math.max(0, Math.trunc(limb.maxHp));
  }
  if (maxHp <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round((hp / maxHp) * 100)));
}

export function isOperatorInjured(op: OperatorRosterEntry): boolean {
  return (['HEAD', 'THORAX', 'ARMS', 'LEGS'] as const).some((zone) => {
    const limb = op.limbs[zone];
    return limb.hp < limb.maxHp || limb.bleeding || limb.fractured || limb.blacked;
  });
}

export function getStashAmmoCount(stash: readonly ItemInstance[], ammoDefId: ItemDefId): number {
  let total = 0;
  for (const s of stash) {
    if (s.defId === ammoDefId) {
      total += Math.max(0, Math.trunc(s.quantity ?? 0));
    }
  }
  return total;
}

export function getAvailableAmmoCount(
  op: OperatorRosterEntry,
  stash: readonly ItemInstance[],
  ammoDefId: ItemDefId
): number {
  let total = 0;
  for (const s of op.loadout.ammoPool) {
    if (s.defId === ammoDefId) {
      total += Math.max(0, Math.trunc(s.quantity ?? 0));
    }
  }
  return total + getStashAmmoCount(stash, ammoDefId);
}

export function getCategoryTag(category: ItemCategory): string {
  switch (category) {
    case 'weapon':
      return 'WPN';
    case 'ammo':
      return 'AMMO';
    case 'magazine':
      return 'MAG';
    case 'mod':
      return 'MOD';
    case 'armor':
      return 'VEST';
    case 'helmet':
      return 'HELM';
    case 'rig':
      return 'RIG';
    case 'backpack':
      return 'PACK';
    case 'med':
      return 'MED';
    case 'throwable':
      return 'GREN';
    case 'key':
      return 'KEY';
    case 'valuable':
      return 'VAL';
  }
}

export function formatItemWeightKg(item: ItemInstance): string {
  return `${(getItemInstanceWeightG(item) / 1000).toFixed(2)} kg`;
}

export function getCompactItemSummary(item: ItemInstance): string {
  const def = getItemDef(item.defId);
  if (!def) {
    return item.defId;
  }
  const slotTag = `${getItemSlotSize(item)}s`;

  const wpn = getWeaponDef(item.defId);
  if (wpn) {
    const burst = wpn.burstCount > 0 ? `${wpn.burstAp}×${wpn.burstCount}` : '—';
    const magCap = getWeaponMagCapacity(item, wpn);
    return `${wpn.caliber} · ${magCap}rd · ${wpn.snapAp}/${wpn.aimedAp}/${burst} AP · ${slotTag}`;
  }

  const mag = getMagDef(item.defId);
  if (mag) {
    const loaded = Math.max(0, Math.trunc(item.loadedCount ?? 0));
    const loadedAmmo = item.loadedAmmoDefId ? getAmmoDef(item.loadedAmmoDefId) : undefined;
    const loadedPart = loaded > 0
      ? `${loaded}/${mag.capacity}${loadedAmmo ? ` ${loadedAmmo.shortName}` : ''}`
      : `0/${mag.capacity}`;
    const snapPart = mag.snapAccBonusBp
      ? ` · ${mag.snapAccBonusBp > 0 ? '+' : ''}${Math.round(mag.snapAccBonusBp / 100)}% Snap`
      : '';
    return `${mag.caliber} · ${loadedPart}${snapPart} · ${slotTag}`;
  }

  const mod = getModDef(item.defId);
  if (mod) {
    const notes: string[] = [mod.slot.toUpperCase()];
    if (mod.noiseOverride !== undefined) {
      notes.push(`Noise ${mod.noiseOverride}t`);
    } else if (mod.burstRecoilMultBp !== undefined) {
      notes.push(`-${Math.round((10000 - mod.burstRecoilMultBp) / 100)}% Recoil`);
    } else if (mod.visionBonus !== undefined) {
      notes.push(`+${mod.visionBonus} Vis`);
    } else if (mod.aimedAccBonusBp !== undefined) {
      notes.push(`+${Math.round(mod.aimedAccBonusBp / 100)}% Aim`);
    } else if (mod.snapAccBonusBp !== undefined) {
      notes.push(`+${Math.round(mod.snapAccBonusBp / 100)}% Snap`);
    } else if (mod.overwatchAccBonusBp !== undefined) {
      notes.push(`+${Math.round(mod.overwatchAccBonusBp / 100)}% OW`);
    }
    if (mod.reloadApDelta) {
      notes.push(`${mod.reloadApDelta > 0 ? '+' : ''}${mod.reloadApDelta} AP Rld`);
    }
    notes.push(slotTag);
    return notes.join(' · ');
  }

  const armor = getArmorDef(item.defId);
  if (armor) {
    const dur = item.durability ?? armor.maxDurability;
    const maxDur = item.maxDurability ?? armor.maxDurability;
    return `C${armor.armorClass} · ${dur}/${maxDur} dur · ${slotTag}`;
  }

  const rig = getRigDef(item.defId);
  if (rig) {
    return `+${rig.rigSlots} rig · +${Math.round(rig.carryBonusG / 1000)} kg · ${slotTag}`;
  }

  const pack = getBackpackDef(item.defId);
  if (pack) {
    return `+${pack.backpackSlots} loot · +${Math.round(pack.carryBonusG / 1000)} kg · ${slotTag}`;
  }

  const ammo = getAmmoDef(item.defId);
  if (ammo) {
    const pellets = Math.max(1, Math.trunc(ammo.pelletCount ?? 1));
    const dmgText = pellets > 1 ? `${pellets}×${ammo.fleshDamage}` : `${ammo.fleshDamage}`;
    const extras: string[] = [];
    if (ammo.optimalRangeDelta || ammo.maxRangeDelta) {
      const optD = ammo.optimalRangeDelta ?? 0;
      const maxD = ammo.maxRangeDelta ?? 0;
      extras.push(`${optD >= 0 ? '+' : ''}${optD}/${maxD >= 0 ? '+' : ''}${maxD}t Rng`);
    }
    if (ammo.noiseDelta) {
      extras.push(`${ammo.noiseDelta > 0 ? '+' : ''}${ammo.noiseDelta}t Noise`);
    }
    const extraPart = extras.length > 0 ? ` · ${extras.join(' · ')}` : '';
    return `x${Math.max(0, Math.trunc(item.quantity ?? 0))} rd · ${dmgText} DMG · Pen ${ammo.penPower}${extraPart} · ${slotTag}`;
  }

  const med = getMedDef(item.defId);
  if (med) {
    const chg = item.charges ?? med.charges;
    return `${chg}/${med.charges} chg · ${med.apCost} AP · ${slotTag}`;
  }

  const thr = getThrowableDef(item.defId);
  if (thr) {
    const kindLabel =
      thr.throwableKind === 'frag'
        ? `${thr.damage ?? 0} dmg`
        : thr.throwableKind === 'smoke'
          ? `${thr.smokeDurationTurns ?? 3}t smoke`
          : `-${thr.staggerApPenalty ?? 4} AP`;
    return `${thr.throwableKind.toUpperCase()} · ${kindLabel} · ${thr.apCost} AP · ${slotTag}`;
  }

  const key = getKeyDef(item.defId);
  if (key) {
    const uses = item.charges ?? key.maxUses;
    return `${uses}/${key.maxUses} uses · ${key.zoneId.toUpperCase()} · ${slotTag}`;
  }

  const val = getValuableDef(item.defId);
  if (val) {
    const value = val.valueCredits * Math.max(1, Math.trunc(item.quantity ?? 1));
    return `T${val.tier} · ${value.toLocaleString()} ₽ · ${slotTag}`;
  }

  return slotTag;
}
