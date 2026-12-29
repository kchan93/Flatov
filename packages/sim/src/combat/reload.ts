import {
  getAmmoDef,
  getMagDef,
  getWeaponMagCapacity,
  isAmmoCompatibleWithWeapon,
  isMagCompatibleWithWeapon,
} from '../data/catalog';
import { getAdditionalSlotsNeededForAmmo, getOperatorRigSpace } from '../data/inventory';
import { getPerkModifiers } from '../data/perks';
import { ROLE_DEFS } from '../data/roles';
import type { ItemDefId, ItemInstanceId, ReloadMode } from '../types/common';
import type { ItemInstance, WeaponDef } from '../types/items';
import type { UnitState } from '../types/unit';
import { NOISE_PACK_MAG, NOISE_RELOAD, NOISE_RELOAD_DROP, NOISE_UNLOAD_MAG } from './noise';

export const PACK_MAG_AP_COST = 4;
export const PACK_MAG_MAX_ROUNDS = 10;
export const UNLOAD_MAG_AP_COST = 2;

export type ReloadActionKind =
  | 'RELOAD_POOL'
  | 'RELOAD_TACTICAL'
  | 'RELOAD_FAST_DROP'
  | 'PACK_MAG';

export function getPackMagApCost(unit?: Pick<UnitState, 'perks'>): number {
  const discount = getPerkModifiers(unit?.perks).reloadApDiscount;
  return Math.max(1, PACK_MAG_AP_COST - discount);
}

export function getUnloadMagApCost(unit?: Pick<UnitState, 'perks'>): number {
  const discount = getPerkModifiers(unit?.perks).reloadApDiscount;
  return Math.max(1, UNLOAD_MAG_AP_COST - discount);
}

export function getReloadApCost(
  actionKind: ReloadActionKind,
  unit: Pick<UnitState, 'role' | 'limbs' | 'analgesiaTurns' | 'perks'>,
  weaponDef: WeaponDef
): number {
  let baseCost: number;
  switch (actionKind) {
    case 'RELOAD_POOL':
      baseCost = weaponDef.reloadPoolAp;
      break;
    case 'RELOAD_TACTICAL':
      baseCost = weaponDef.reloadTacticalAp;
      break;
    case 'RELOAD_FAST_DROP':
      baseCost = weaponDef.reloadFastDropAp;
      break;
    case 'PACK_MAG':
      baseCost = PACK_MAG_AP_COST;
      break;
  }

  const roleDiscount = unit.role ? ROLE_DEFS[unit.role].reloadApDiscount : 0;
  const perkDiscount = getPerkModifiers(unit.perks).reloadApDiscount;
  const armBlackedPenalty =
    Math.trunc(unit.analgesiaTurns) <= 0 && unit.limbs.ARMS.blacked ? 1 : 0;

  return Math.max(1, Math.trunc(baseCost) - roleDiscount - perkDiscount + armBlackedPenalty);
}

function cloneAmmoPool(ammoPool: readonly ItemInstance[]): ItemInstance[] {
  return ammoPool.map((item) => ({ ...item }));
}

function cloneRigMags(rigMags: readonly ItemInstance[]): ItemInstance[] {
  return rigMags.map((item) => ({ ...item }));
}

function countAmmoInPool(ammoPool: readonly ItemInstance[], ammoDefId: ItemDefId): number {
  let total = 0;
  for (const stack of ammoPool) {
    if (stack.defId === ammoDefId) {
      total += Math.max(0, Math.trunc(stack.quantity ?? 0));
    }
  }
  return total;
}

function deductAmmoFromPool(
  ammoPool: readonly ItemInstance[],
  ammoDefId: ItemDefId,
  amount: number
): ItemInstance[] {
  let remaining = Math.max(0, Math.trunc(amount));
  const next: ItemInstance[] = [];
  for (const stack of ammoPool) {
    if (stack.defId !== ammoDefId || remaining <= 0) {
      next.push({ ...stack });
      continue;
    }
    const qty = Math.max(0, Math.trunc(stack.quantity ?? 0));
    const take = Math.min(qty, remaining);
    const left = qty - take;
    remaining -= take;
    if (left > 0) {
      next.push({ ...stack, quantity: left });
    }
  }
  return next;
}

function addAmmoToPool(
  ammoPool: readonly ItemInstance[],
  ammoDefId: ItemDefId,
  amount: number,
  ownerId: string
): ItemInstance[] {
  const toAdd = Math.max(0, Math.trunc(amount));
  if (toAdd <= 0) {
    return cloneAmmoPool(ammoPool);
  }
  const next = cloneAmmoPool(ammoPool);
  const existing = next.find((stack) => stack.defId === ammoDefId);
  if (existing) {
    existing.quantity = Math.max(0, Math.trunc(existing.quantity ?? 0)) + toAdd;
    return next;
  }
  next.push({
    id: `ammo_ret_${ownerId}_${ammoDefId}`,
    defId: ammoDefId,
    quantity: toAdd,
  });
  return next;
}

export interface ReloadPoolResult<T extends UnitState> {
  ok: boolean;
  error?: string;
  unit: T;
  ammoDefId: ItemDefId;
  loadedCount: number;
  roundsConsumed: number;
  roundsReturned: number;
  ammoDelta: number;
  apCost: number;
  noiseRadius: number;
}

export function resolveReloadPool<T extends UnitState>(
  unit: T,
  weaponDef: WeaponDef,
  ammoDefId: ItemDefId
): ReloadPoolResult<T> {
  const apCost = getReloadApCost('RELOAD_POOL', unit, weaponDef);
  if (!isAmmoCompatibleWithWeapon(ammoDefId, weaponDef.id)) {
    return {
      ok: false,
      error: `Ammo ${ammoDefId} is not compatible with ${weaponDef.id}.`,
      unit,
      ammoDefId,
      loadedCount: Math.max(0, Math.trunc(unit.poolLoadedCount ?? 0)),
      roundsConsumed: 0,
      roundsReturned: 0,
      ammoDelta: 0,
      apCost,
      noiseRadius: NOISE_RELOAD,
    };
  }

  const magCap = getWeaponMagCapacity(unit.loadout.weapon, weaponDef);
  const currentCount = Math.max(0, Math.trunc(unit.poolLoadedCount ?? 0));
  const currentAmmoId = unit.poolLoadedAmmoDefId;
  const sameAmmo = currentAmmoId === ammoDefId || currentCount === 0;

  if (sameAmmo && currentCount >= magCap) {
    return {
      ok: false,
      error: 'Weapon magazine pool is already full.',
      unit,
      ammoDefId,
      loadedCount: currentCount,
      roundsConsumed: 0,
      roundsReturned: 0,
      ammoDelta: 0,
      apCost,
      noiseRadius: NOISE_RELOAD,
    };
  }

  const available = countAmmoInPool(unit.loadout.ammoPool, ammoDefId);
  if (available <= 0) {
    return {
      ok: false,
      error: `No ${ammoDefId} rounds available in ammo pool.`,
      unit,
      ammoDefId,
      loadedCount: currentCount,
      roundsConsumed: 0,
      roundsReturned: 0,
      ammoDelta: 0,
      apCost,
      noiseRadius: NOISE_RELOAD,
    };
  }

  let nextPool = unit.loadout.ammoPool;
  let roundsReturned = 0;
  let baseLoaded = currentCount;

  if (!sameAmmo && currentAmmoId !== undefined && currentCount > 0) {
    nextPool = addAmmoToPool(nextPool, currentAmmoId, currentCount, unit.id);
    roundsReturned = currentCount;
    baseLoaded = 0;
  }

  const needed = Math.max(0, magCap - baseLoaded);
  const roundsConsumed = Math.min(needed, available);
  nextPool = deductAmmoFromPool(nextPool, ammoDefId, roundsConsumed);
  const loadedCount = baseLoaded + roundsConsumed;

  const updatedUnit = {
    ...unit,
    loadout: {
      ...unit.loadout,
      ammoPool: nextPool,
    },
    poolLoadedAmmoDefId: ammoDefId,
    poolLoadedCount: loadedCount,
    activeAmmoDefId: ammoDefId,
  } as T;

  return {
    ok: true,
    unit: updatedUnit,
    ammoDefId,
    loadedCount,
    roundsConsumed,
    roundsReturned,
    ammoDelta: -roundsConsumed,
    apCost,
    noiseRadius: NOISE_RELOAD,
  };
}

function selectTargetRigMag(
  rigMags: readonly ItemInstance[],
  weaponDef: WeaponDef,
  activeMagItemId: ItemInstanceId | undefined,
  requestedMagItemId: ItemInstanceId | undefined
): { mag?: ItemInstance; error?: string } {
  if (requestedMagItemId !== undefined) {
    if (requestedMagItemId === activeMagItemId) {
      return { error: 'Requested magazine is already loaded in the weapon.' };
    }
    const found = rigMags.find((m) => m.id === requestedMagItemId);
    if (!found) {
      return { error: `Magazine ${requestedMagItemId} not found in rig.` };
    }
    if (!isMagCompatibleWithWeapon(found.defId, weaponDef.id)) {
      return { error: `Magazine ${found.defId} is not compatible with ${weaponDef.id}.` };
    }
    if (Math.trunc(found.loadedCount ?? 0) <= 0) {
      return { error: 'Requested magazine is empty.' };
    }
    return { mag: found };
  }

  let best: ItemInstance | undefined;
  let bestCount = 0;
  for (const mag of rigMags) {
    if (mag.id === activeMagItemId) {
      continue;
    }
    if (!isMagCompatibleWithWeapon(mag.defId, weaponDef.id)) {
      continue;
    }
    const count = Math.trunc(mag.loadedCount ?? 0);
    if (count > bestCount) {
      best = mag;
      bestCount = count;
    }
  }

  if (!best) {
    return { error: 'No compatible loaded magazine available in rig.' };
  }
  return { mag: best };
}

export interface ReloadTacticalResult<T extends UnitState> {
  ok: boolean;
  error?: string;
  unit: T;
  newMagItemId?: ItemInstanceId;
  oldMagItemId?: ItemInstanceId;
  loadedCount: number;
  apCost: number;
  noiseRadius: number;
}

export function resolveReloadTactical<T extends UnitState>(
  unit: T,
  weaponDef: WeaponDef,
  magItemId?: ItemInstanceId
): ReloadTacticalResult<T> {
  const apCost = getReloadApCost('RELOAD_TACTICAL', unit, weaponDef);
  const rigMags = cloneRigMags(unit.loadout.rigMags);
  const selection = selectTargetRigMag(rigMags, weaponDef, unit.activeMagItemId, magItemId);

  if (!selection.mag) {
    return {
      ok: false,
      error: selection.error,
      unit,
      loadedCount: 0,
      apCost,
      noiseRadius: NOISE_RELOAD,
    };
  }

  const newMag = selection.mag;
  const oldMag = unit.activeMagItemId
    ? rigMags.find((m) => m.id === unit.activeMagItemId)
    : undefined;
  const loadedCount = Math.max(0, Math.trunc(newMag.loadedCount ?? 0));

  const updatedUnit = {
    ...unit,
    loadout: {
      ...unit.loadout,
      rigMags,
    },
    activeMagItemId: newMag.id,
    activeAmmoDefId: newMag.loadedAmmoDefId,
  } as T;

  const result: ReloadTacticalResult<T> = {
    ok: true,
    unit: updatedUnit,
    newMagItemId: newMag.id,
    loadedCount,
    apCost,
    noiseRadius: NOISE_RELOAD,
  };
  if (oldMag) {
    result.oldMagItemId = oldMag.id;
  }
  return result;
}

export interface ReloadFastDropResult<T extends UnitState> {
  ok: boolean;
  error?: string;
  unit: T;
  newMagItemId?: ItemInstanceId;
  droppedMagItem?: ItemInstance;
  loadedCount: number;
  apCost: number;
  noiseRadius: number;
}

export function resolveReloadFastDrop<T extends UnitState>(
  unit: T,
  weaponDef: WeaponDef,
  magItemId?: ItemInstanceId
): ReloadFastDropResult<T> {
  const apCost = getReloadApCost('RELOAD_FAST_DROP', unit, weaponDef);
  const selection = selectTargetRigMag(
    unit.loadout.rigMags,
    weaponDef,
    unit.activeMagItemId,
    magItemId
  );

  if (!selection.mag) {
    return {
      ok: false,
      error: selection.error,
      unit,
      loadedCount: 0,
      apCost,
      noiseRadius: NOISE_RELOAD_DROP,
    };
  }

  let droppedMagItem: ItemInstance | undefined;
  const nextRigMags: ItemInstance[] = [];
  for (const mag of unit.loadout.rigMags) {
    if (unit.activeMagItemId !== undefined && mag.id === unit.activeMagItemId) {
      droppedMagItem = { ...mag };
      continue;
    }
    nextRigMags.push({ ...mag });
  }

  const newMag = selection.mag;
  const loadedCount = Math.max(0, Math.trunc(newMag.loadedCount ?? 0));

  const updatedUnit = {
    ...unit,
    loadout: {
      ...unit.loadout,
      rigMags: nextRigMags,
    },
    activeMagItemId: newMag.id,
    activeAmmoDefId: newMag.loadedAmmoDefId,
  } as T;

  const result: ReloadFastDropResult<T> = {
    ok: true,
    unit: updatedUnit,
    newMagItemId: newMag.id,
    loadedCount,
    apCost,
    noiseRadius: NOISE_RELOAD_DROP,
  };
  if (droppedMagItem) {
    result.droppedMagItem = droppedMagItem;
  }
  return result;
}

export interface PackMagResult<T extends UnitState> {
  ok: boolean;
  error?: string;
  unit: T;
  magItemId: ItemInstanceId;
  ammoDefId?: ItemDefId;
  roundsAdded: number;
  loadedCount: number;
  apCost: number;
  noiseRadius: number;
}

export function resolvePackMag<T extends UnitState>(
  unit: T,
  magItemId: ItemInstanceId,
  ammoDefId?: ItemDefId
): PackMagResult<T> {
  const apCost = getPackMagApCost(unit);
  const rigMags = cloneRigMags(unit.loadout.rigMags);
  const mag = rigMags.find((m) => m.id === magItemId);

  if (!mag) {
    return {
      ok: false,
      error: `Magazine ${magItemId} not found in rig.`,
      unit,
      magItemId,
      roundsAdded: 0,
      loadedCount: 0,
      apCost,
      noiseRadius: NOISE_PACK_MAG,
    };
  }

  const magDef = getMagDef(mag.defId);
  if (!magDef) {
    return {
      ok: false,
      error: `Unknown magazine definition ${mag.defId}.`,
      unit,
      magItemId,
      roundsAdded: 0,
      loadedCount: 0,
      apCost,
      noiseRadius: NOISE_PACK_MAG,
    };
  }

  const currentCount = Math.max(0, Math.trunc(mag.loadedCount ?? 0));
  const space = magDef.capacity - currentCount;
  if (space <= 0) {
    return {
      ok: false,
      error: 'Magazine is already full.',
      unit,
      magItemId,
      ammoDefId: mag.loadedAmmoDefId,
      roundsAdded: 0,
      loadedCount: currentCount,
      apCost,
      noiseRadius: NOISE_PACK_MAG,
    };
  }

  let targetAmmoDefId: ItemDefId | undefined;
  if (currentCount > 0 && mag.loadedAmmoDefId !== undefined) {
    if (ammoDefId !== undefined && ammoDefId !== mag.loadedAmmoDefId) {
      return {
        ok: false,
        error: `Cannot pack ${ammoDefId} into a magazine partially loaded with ${mag.loadedAmmoDefId}.`,
        unit,
        magItemId,
        ammoDefId: mag.loadedAmmoDefId,
        roundsAdded: 0,
        loadedCount: currentCount,
        apCost,
        noiseRadius: NOISE_PACK_MAG,
      };
    }
    targetAmmoDefId = mag.loadedAmmoDefId;
  } else if (ammoDefId !== undefined) {
    targetAmmoDefId = ammoDefId;
  } else {
    // Prefer activeAmmoDefId if compatible and stocked, otherwise first matching caliber stack.
    if (unit.activeAmmoDefId !== undefined) {
      const activeDef = getAmmoDef(unit.activeAmmoDefId);
      if (
        activeDef &&
        activeDef.caliber === magDef.caliber &&
        countAmmoInPool(unit.loadout.ammoPool, activeDef.id) > 0
      ) {
        targetAmmoDefId = activeDef.id;
      }
    }
    if (targetAmmoDefId === undefined) {
      for (const stack of unit.loadout.ammoPool) {
        const def = getAmmoDef(stack.defId);
        if (def && def.caliber === magDef.caliber && Math.trunc(stack.quantity ?? 0) > 0) {
          targetAmmoDefId = def.id;
          break;
        }
      }
    }
  }

  if (targetAmmoDefId === undefined) {
    return {
      ok: false,
      error: `No loose ${magDef.caliber} ammo available to pack.`,
      unit,
      magItemId,
      roundsAdded: 0,
      loadedCount: currentCount,
      apCost,
      noiseRadius: NOISE_PACK_MAG,
    };
  }

  const targetAmmoDef = getAmmoDef(targetAmmoDefId);
  if (!targetAmmoDef || targetAmmoDef.caliber !== magDef.caliber) {
    return {
      ok: false,
      error: `Ammo ${targetAmmoDefId} caliber does not match magazine ${magDef.caliber}.`,
      unit,
      magItemId,
      ammoDefId: targetAmmoDefId,
      roundsAdded: 0,
      loadedCount: currentCount,
      apCost,
      noiseRadius: NOISE_PACK_MAG,
    };
  }

  const available = countAmmoInPool(unit.loadout.ammoPool, targetAmmoDefId);
  if (available <= 0) {
    return {
      ok: false,
      error: `No ${targetAmmoDefId} rounds available in ammo pool.`,
      unit,
      magItemId,
      ammoDefId: targetAmmoDefId,
      roundsAdded: 0,
      loadedCount: currentCount,
      apCost,
      noiseRadius: NOISE_PACK_MAG,
    };
  }

  const roundsAdded = Math.min(PACK_MAG_MAX_ROUNDS, space, available);
  const nextPool = deductAmmoFromPool(unit.loadout.ammoPool, targetAmmoDefId, roundsAdded);
  const loadedCount = currentCount + roundsAdded;

  mag.loadedAmmoDefId = targetAmmoDefId;
  mag.loadedCount = loadedCount;

  const updatedUnit = {
    ...unit,
    loadout: {
      ...unit.loadout,
      ammoPool: nextPool,
      rigMags,
    },
    ...(unit.activeMagItemId === mag.id ? { activeAmmoDefId: targetAmmoDefId } : {}),
  } as T;

  return {
    ok: true,
    unit: updatedUnit,
    magItemId,
    ammoDefId: targetAmmoDefId,
    roundsAdded,
    loadedCount,
    apCost,
    noiseRadius: NOISE_PACK_MAG,
  };
}

export interface UnloadMagResult<T extends UnitState> {
  ok: boolean;
  error?: string;
  unit: T;
  magItemId: ItemInstanceId;
  ammoDefId?: ItemDefId;
  roundsRemoved: number;
  overflowRounds: number;
  apCost: number;
  noiseRadius: number;
}

export function resolveUnloadMag<T extends UnitState>(
  unit: T,
  magItemId: ItemInstanceId
): UnloadMagResult<T> {
  const apCost = getUnloadMagApCost(unit);
  const rigMags = cloneRigMags(unit.loadout.rigMags);
  const mag = rigMags.find((m) => m.id === magItemId);

  if (!mag) {
    return {
      ok: false,
      error: `Magazine ${magItemId} not found in rig.`,
      unit,
      magItemId,
      roundsRemoved: 0,
      overflowRounds: 0,
      apCost,
      noiseRadius: NOISE_UNLOAD_MAG,
    };
  }

  const roundsRemoved = Math.max(0, Math.trunc(mag.loadedCount ?? 0));
  const ammoDefId = mag.loadedAmmoDefId;
  if (roundsRemoved <= 0 || !ammoDefId) {
    return {
      ok: false,
      error: 'Magazine is already empty.',
      unit,
      magItemId,
      roundsRemoved: 0,
      overflowRounds: 0,
      apCost,
      noiseRadius: NOISE_UNLOAD_MAG,
    };
  }

  const ammoDef = getAmmoDef(ammoDefId);
  if (!ammoDef) {
    return {
      ok: false,
      error: `Unknown ammo definition ${ammoDefId}.`,
      unit,
      magItemId,
      ammoDefId,
      roundsRemoved: 0,
      overflowRounds: 0,
      apCost,
      noiseRadius: NOISE_UNLOAD_MAG,
    };
  }

  mag.loadedCount = 0;
  delete mag.loadedAmmoDefId;

  const tempLoadout = {
    ...unit.loadout,
    rigMags,
  };
  const space = getOperatorRigSpace(tempLoadout, unit.perks);
  const extraSlots = getAdditionalSlotsNeededForAmmo(
    unit.loadout.ammoPool,
    ammoDefId,
    roundsRemoved
  );

  let nextPool = cloneAmmoPool(unit.loadout.ammoPool);
  let overflowRounds = 0;

  if (extraSlots <= space.freeSlots) {
    const maxStack = Math.max(1, ammoDef.maxStack ?? ammoDef.defaultStack);
    let remaining = roundsRemoved;
    for (const stack of nextPool) {
      if (remaining <= 0) break;
      if (stack.defId !== ammoDefId) continue;
      const cur = Math.max(0, Math.trunc(stack.quantity ?? 0));
      if (cur >= maxStack) continue;
      const add = Math.min(maxStack - cur, remaining);
      stack.quantity = cur + add;
      remaining -= add;
    }
    let idx = 0;
    while (remaining > 0) {
      const add = Math.min(maxStack, remaining);
      let newId = `ammo_ret_${unit.id}_${ammoDefId}_${idx}`;
      while (nextPool.some((s) => s.id === newId)) {
        idx++;
        newId = `ammo_ret_${unit.id}_${ammoDefId}_${idx}`;
      }
      nextPool.push({
        id: newId,
        defId: ammoDefId,
        quantity: add,
      });
      remaining -= add;
      idx++;
    }
  } else {
    overflowRounds = roundsRemoved;
  }

  const updatedUnit = {
    ...unit,
    loadout: {
      ...unit.loadout,
      ammoPool: nextPool,
      rigMags,
    },
  } as T;
  if (unit.activeMagItemId === mag.id) {
    delete updatedUnit.activeAmmoDefId;
  }

  return {
    ok: true,
    unit: updatedUnit,
    magItemId,
    ammoDefId,
    roundsRemoved,
    overflowRounds,
    apCost,
    noiseRadius: NOISE_UNLOAD_MAG,
  };
}

export interface LoadedAmmoState {
  mode: ReloadMode;
  count: number;
  ammoDefId?: ItemDefId;
  magItemId?: ItemInstanceId;
}

export function getLoadedAmmoState(unit: UnitState, mode: ReloadMode): LoadedAmmoState {
  if (mode === 'pool') {
    const count = Math.max(0, Math.trunc(unit.poolLoadedCount ?? 0));
    const state: LoadedAmmoState = { mode, count };
    const ammoId = unit.poolLoadedAmmoDefId ?? unit.activeAmmoDefId;
    if (ammoId !== undefined) {
      state.ammoDefId = ammoId;
    }
    return state;
  }

  const state: LoadedAmmoState = { mode, count: 0 };
  if (unit.activeMagItemId === undefined) {
    return state;
  }
  state.magItemId = unit.activeMagItemId;
  const mag = unit.loadout.rigMags.find((m) => m.id === unit.activeMagItemId);
  if (!mag) {
    return state;
  }
  state.count = Math.max(0, Math.trunc(mag.loadedCount ?? 0));
  if (mag.loadedAmmoDefId !== undefined) {
    state.ammoDefId = mag.loadedAmmoDefId;
  }
  return state;
}

export interface ConsumeRoundResult<T extends UnitState> {
  ok: boolean;
  error?: string;
  unit: T;
  ammoDefId?: ItemDefId;
  remainingCount: number;
  magItemId?: ItemInstanceId;
}

export function consumeLoadedRound<T extends UnitState>(
  unit: T,
  mode: ReloadMode
): ConsumeRoundResult<T> {
  if (mode === 'pool') {
    const count = Math.max(0, Math.trunc(unit.poolLoadedCount ?? 0));
    if (count <= 0) {
      return {
        ok: false,
        error: 'No loaded rounds remaining in pool.',
        unit,
        remainingCount: 0,
      };
    }
    const firedAmmoDefId = unit.poolLoadedAmmoDefId ?? unit.activeAmmoDefId;
    const remainingCount = count - 1;
    const updatedUnit = {
      ...unit,
      poolLoadedCount: remainingCount,
    } as T;
    const result: ConsumeRoundResult<T> = {
      ok: true,
      unit: updatedUnit,
      remainingCount,
    };
    if (firedAmmoDefId !== undefined) {
      result.ammoDefId = firedAmmoDefId;
    }
    return result;
  }

  if (unit.activeMagItemId === undefined) {
    return {
      ok: false,
      error: 'No magazine loaded in weapon.',
      unit,
      remainingCount: 0,
    };
  }

  const rigMags = cloneRigMags(unit.loadout.rigMags);
  const mag = rigMags.find((m) => m.id === unit.activeMagItemId);
  if (!mag) {
    return {
      ok: false,
      error: `Loaded magazine ${unit.activeMagItemId} not found in rig.`,
      unit,
      remainingCount: 0,
      magItemId: unit.activeMagItemId,
    };
  }

  const count = Math.max(0, Math.trunc(mag.loadedCount ?? 0));
  if (count <= 0) {
    return {
      ok: false,
      error: 'Loaded magazine is empty.',
      unit,
      remainingCount: 0,
      magItemId: mag.id,
    };
  }

  const firedAmmoDefId = mag.loadedAmmoDefId;
  const remainingCount = count - 1;
  mag.loadedCount = remainingCount;
  if (remainingCount === 0) {
    delete mag.loadedAmmoDefId;
  }

  const updatedUnit = {
    ...unit,
    loadout: {
      ...unit.loadout,
      rigMags,
    },
  } as T;
  const result: ConsumeRoundResult<T> = {
    ok: true,
    unit: updatedUnit,
    remainingCount,
    magItemId: mag.id,
  };
  if (firedAmmoDefId !== undefined) {
    result.ammoDefId = firedAmmoDefId;
  }
  return result;
}
