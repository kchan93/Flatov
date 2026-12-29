import {
  getAmmoDef,
  getMagDef,
  getWeaponDef,
  getWeaponMagCapacity,
  isMagCompatibleWithWeapon,
} from '../data/catalog';
import { canFitItemInRig } from '../data/inventory';
import type { CampaignState, OperatorRosterEntry } from '../types/campaign';
import type { ItemDefId, ReloadMode } from '../types/common';
import type { AmmoGrade, Caliber, ItemInstance } from '../types/items';
import {
  cloneCampaignState,
  cloneItemInstance,
  cloneOperatorRosterEntry,
  createItemInstance,
} from './factory';

export interface AutoPackOperatorResult {
  operator: OperatorRosterEntry;
  stash: ItemInstance[];
  nextItemSeq: number;
  roundsPacked: number;
}

export interface AutoPackAllResult {
  nextState: CampaignState;
  roundsPacked: number;
}

function getAmmoStackQty(item: ItemInstance): number {
  return Math.max(0, Math.trunc(item.quantity ?? 0));
}

function getMagLoadedCount(item: ItemInstance): number {
  return Math.max(0, Math.trunc(item.loadedCount ?? 0));
}

/**
 * Adds `count` rounds of `ammoDefId` into `stacks`, topping up partial stacks
 * up to `maxStack` before allocating new deterministic stack instances.
 */
export function addAmmoToStacks(
  stacks: ItemInstance[],
  ammoDefId: ItemDefId,
  count: number,
  nextItemSeq: number
): number {
  const ammoDef = getAmmoDef(ammoDefId);
  if (!ammoDef || count <= 0) {
    return nextItemSeq;
  }
  const maxStack = Math.max(1, ammoDef.maxStack ?? ammoDef.defaultStack);
  let remaining = Math.trunc(count);
  let seq = nextItemSeq;

  for (const item of stacks) {
    if (remaining <= 0) {
      break;
    }
    if (item.defId !== ammoDefId) {
      continue;
    }
    const current = getAmmoStackQty(item);
    if (current >= maxStack) {
      continue;
    }
    const room = maxStack - current;
    const toAdd = Math.min(room, remaining);
    item.quantity = current + toAdd;
    remaining -= toAdd;
  }

  while (remaining > 0) {
    const qty = Math.min(remaining, maxStack);
    stacks.push(createItemInstance(ammoDefId, seq, { quantity: qty }));
    seq++;
    remaining -= qty;
  }

  return seq;
}

/**
 * Consumes up to `requestedCount` rounds of `ammoDefId` from `stacks`, removing empty stacks.
 */
export function consumeAmmoFromStacks(
  stacks: ItemInstance[],
  ammoDefId: ItemDefId,
  requestedCount: number
): number {
  let remaining = Math.max(0, Math.trunc(requestedCount));
  if (remaining === 0) {
    return 0;
  }
  let taken = 0;

  for (let i = 0; i < stacks.length && remaining > 0; i++) {
    const item = stacks[i];
    if (!item || item.defId !== ammoDefId) {
      continue;
    }
    const qty = getAmmoStackQty(item);
    if (qty <= 0) {
      continue;
    }
    const take = Math.min(qty, remaining);
    item.quantity = qty - take;
    taken += take;
    remaining -= take;
  }

  for (let i = stacks.length - 1; i >= 0; i--) {
    const item = stacks[i];
    if (item && item.defId === ammoDefId && getAmmoStackQty(item) <= 0) {
      stacks.splice(i, 1);
    }
  }

  return taken;
}

function findAvailableAmmoDefInStacks(
  stacks: readonly ItemInstance[],
  caliber: Caliber,
  preferredDefIds: readonly (ItemDefId | undefined)[],
  preferredGradeOrder: readonly AmmoGrade[]
): ItemDefId | undefined {
  const available = new Set<ItemDefId>();
  for (const item of stacks) {
    const def = getAmmoDef(item.defId);
    if (def && def.caliber === caliber && getAmmoStackQty(item) > 0) {
      available.add(def.id);
    }
  }
  if (available.size === 0) {
    return undefined;
  }

  for (const defId of preferredDefIds) {
    if (defId && available.has(defId)) {
      return defId;
    }
  }

  for (const grade of preferredGradeOrder) {
    for (const defId of available) {
      const def = getAmmoDef(defId);
      if (def && def.grade === grade) {
        return defId;
      }
    }
  }

  return undefined;
}

function collectLoadedAmmoDefIdsForCaliber(
  rigMags: readonly ItemInstance[],
  caliber: Caliber
): ItemDefId[] {
  const seen = new Set<ItemDefId>();
  const ordered: ItemDefId[] = [];
  for (const mag of rigMags) {
    const loadedCount = getMagLoadedCount(mag);
    if (loadedCount <= 0 || !mag.loadedAmmoDefId) {
      continue;
    }
    const ammoDef = getAmmoDef(mag.loadedAmmoDefId);
    if (ammoDef && ammoDef.caliber === caliber && !seen.has(ammoDef.id)) {
      seen.add(ammoDef.id);
      ordered.push(ammoDef.id);
    }
  }
  return ordered;
}

function isMagPackableForOperator(op: OperatorRosterEntry, mag: ItemInstance): boolean {
  const magDef = getMagDef(mag.defId);
  if (!magDef) {
    return false;
  }
  if (!op.loadout.weapon) {
    return true;
  }
  return isMagCompatibleWithWeapon(mag.defId, op.loadout.weapon.defId);
}

function selectBestActiveMag(op: OperatorRosterEntry): ItemInstance | undefined {
  const weapon = op.loadout.weapon;
  if (!weapon) {
    return undefined;
  }
  const compatMags = op.loadout.rigMags.filter((mag) =>
    isMagCompatibleWithWeapon(mag.defId, weapon.defId)
  );
  if (compatMags.length === 0) {
    return undefined;
  }

  if (op.activeMagItemId) {
    const existing = compatMags.find(
      (mag) => mag.id === op.activeMagItemId && getMagLoadedCount(mag) > 0
    );
    if (existing) {
      return existing;
    }
  }

  let best = compatMags[0];
  let bestCount = best ? getMagLoadedCount(best) : -1;
  for (let i = 1; i < compatMags.length; i++) {
    const candidate = compatMags[i];
    if (!candidate) {
      continue;
    }
    const count = getMagLoadedCount(candidate);
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

function packOperatorMagsFromSource(
  op: OperatorRosterEntry,
  sourceStacks: ItemInstance[],
  gradeOrder: readonly AmmoGrade[]
): number {
  let roundsPacked = 0;

  for (const mag of op.loadout.rigMags) {
    if (!isMagPackableForOperator(op, mag)) {
      continue;
    }
    const magDef = getMagDef(mag.defId);
    if (!magDef) {
      continue;
    }

    let current = Math.min(magDef.capacity, getMagLoadedCount(mag));
    let lockedDefId: ItemDefId | undefined = current > 0 ? mag.loadedAmmoDefId : undefined;
    if (current === 0) {
      delete mag.loadedAmmoDefId;
      mag.loadedCount = 0;
    }

    // Never mix ammo grades inside a single magazine; clear mismatched metadata defensively.
    if (lockedDefId) {
      const lockedDef = getAmmoDef(lockedDefId);
      if (!lockedDef || lockedDef.caliber !== magDef.caliber) {
        current = 0;
        lockedDefId = undefined;
        delete mag.loadedAmmoDefId;
        mag.loadedCount = 0;
      }
    }

    const needed = magDef.capacity - current;
    if (needed <= 0) {
      continue;
    }

    let chosenDefId = lockedDefId;
    if (!chosenDefId) {
      const alreadyLoadedIds = collectLoadedAmmoDefIdsForCaliber(
        op.loadout.rigMags,
        magDef.caliber
      );
      const preferredIds: (ItemDefId | undefined)[] = [
        op.activeAmmoDefId,
        op.poolLoadedAmmoDefId,
        ...alreadyLoadedIds,
      ];
      chosenDefId = findAvailableAmmoDefInStacks(
        sourceStacks,
        magDef.caliber,
        preferredIds,
        gradeOrder
      );
    }

    if (!chosenDefId) {
      continue;
    }

    const taken = consumeAmmoFromStacks(sourceStacks, chosenDefId, needed);
    if (taken > 0) {
      mag.loadedAmmoDefId = chosenDefId;
      mag.loadedCount = current + taken;
      roundsPacked += taken;
    }
  }

  return roundsPacked;
}

function finalizeOperatorActiveMag(op: OperatorRosterEntry): void {
  const bestMag = selectBestActiveMag(op);
  if (bestMag) {
    op.activeMagItemId = bestMag.id;
    if (getMagLoadedCount(bestMag) > 0 && bestMag.loadedAmmoDefId) {
      op.activeAmmoDefId = bestMag.loadedAmmoDefId;
    }
  } else {
    delete op.activeMagItemId;
  }
}

/**
 * Packs an operator's compatible rig magazines from their own ammoPool first
 * (matching loaded or preferred grade), then from stash loose ammo.
 */
export function autoPackOperatorMags(
  operator: OperatorRosterEntry,
  stash: readonly ItemInstance[],
  nextItemSeq: number
): AutoPackOperatorResult {
  const op = cloneOperatorRosterEntry(operator);
  const nextStash = stash.map(cloneItemInstance);

  let roundsPacked = 0;
  // Pass 1: operator's own ammoPool (prefer ap/fmj if activeAmmoDefId not set)
  roundsPacked += packOperatorMagsFromSource(op, op.loadout.ammoPool, ['ap', 'fmj']);
  // Pass 2: stash loose ammo (prefer active/loaded grade, else fmj before expensive ap)
  roundsPacked += packOperatorMagsFromSource(op, nextStash, ['fmj', 'ap']);

  finalizeOperatorActiveMag(op);

  return {
    operator: op,
    stash: nextStash,
    nextItemSeq,
    roundsPacked,
  };
}

/**
 * Packs compatible rig magazines for all operators in the squad:
 * Pass 1 draws from each operator's own ammoPool; Pass 2 tops up from shared stash.
 */
export function autoPackAllSquadMags(campaign: CampaignState): CampaignState {
  const next = cloneCampaignState(campaign);

  for (const op of next.roster) {
    packOperatorMagsFromSource(op, op.loadout.ammoPool, ['ap', 'fmj']);
  }
  for (const op of next.roster) {
    packOperatorMagsFromSource(op, next.stash, ['fmj', 'ap']);
    finalizeOperatorActiveMag(op);
  }

  return next;
}

function ensureMinimumWeaponMags(
  op: OperatorRosterEntry,
  stash: ItemInstance[],
  nextItemSeq: number
): number {
  const weapon = op.loadout.weapon;
  if (!weapon) {
    return nextItemSeq;
  }
  const weaponDef = getWeaponDef(weapon.defId);
  if (!weaponDef) {
    return nextItemSeq;
  }

  const compatRigMags = op.loadout.rigMags.filter((mag) =>
    isMagCompatibleWithWeapon(mag.defId, weaponDef.id)
  );
  let compatCount = compatRigMags.length;

  while (compatCount < 2) {
    let bestStashIdx = -1;
    let bestLoaded = -1;
    for (let i = 0; i < stash.length; i++) {
      const candidate = stash[i];
      if (!candidate || !isMagCompatibleWithWeapon(candidate.defId, weaponDef.id)) {
        continue;
      }
      const loaded = getMagLoadedCount(candidate);
      if (loaded > bestLoaded) {
        bestLoaded = loaded;
        bestStashIdx = i;
      }
    }
    if (bestStashIdx === -1) {
      break;
    }
    const [moved] = stash.splice(bestStashIdx, 1);
    if (moved) {
      op.loadout.rigMags.push(moved);
      compatCount++;
    }
  }

  // Only grant starter empty magazines if the operator truly owns zero compatible mags.
  if (compatCount === 0) {
    const defaultMagDefId = weaponDef.compatibleMagDefIds[0];
    if (defaultMagDefId) {
      op.loadout.rigMags.push(
        createItemInstance(defaultMagDefId, nextItemSeq, { loadedCount: 0 })
      );
      nextItemSeq++;
      op.loadout.rigMags.push(
        createItemInstance(defaultMagDefId, nextItemSeq, { loadedCount: 0 })
      );
      nextItemSeq++;
    }
  }

  return nextItemSeq;
}

/**
 * Losslessly synchronizes a campaign between `'pool'` and `'magazines'` reload modes.
 * Zero rounds are created or destroyed across round-trips; physical magazine items stay
 * intact in `rigMags` when switching back to `'pool'`.
 */
export function syncCampaignToReloadMode(
  campaign: CampaignState,
  targetMode: ReloadMode
): CampaignState {
  const next = cloneCampaignState(campaign);

  if (targetMode === 'magazines') {
    for (const op of next.roster) {
      const loadedCount = Math.max(0, Math.trunc(op.poolLoadedCount ?? 0));
      if (loadedCount > 0 && op.poolLoadedAmmoDefId) {
        if (!op.activeAmmoDefId) {
          op.activeAmmoDefId = op.poolLoadedAmmoDefId;
        }
        next.nextItemSeq = addAmmoToStacks(
          op.loadout.ammoPool,
          op.poolLoadedAmmoDefId,
          loadedCount,
          next.nextItemSeq
        );
      }
      delete op.poolLoadedAmmoDefId;
      op.poolLoadedCount = 0;

      if (op.loadout.weapon?.attachedMods?.magazine) {
        const attachedMag = op.loadout.weapon.attachedMods.magazine;
        const nextAttached = { ...op.loadout.weapon.attachedMods };
        delete nextAttached.magazine;
        op.loadout.weapon.attachedMods = nextAttached;

        const magLoaded = getMagLoadedCount(attachedMag);
        if (magLoaded > 0 && attachedMag.loadedAmmoDefId) {
          next.nextItemSeq = addAmmoToStacks(
            op.loadout.ammoPool,
            attachedMag.loadedAmmoDefId,
            magLoaded,
            next.nextItemSeq
          );
        }
        attachedMag.loadedCount = 0;
        delete attachedMag.loadedAmmoDefId;

        if (isMagCompatibleWithWeapon(attachedMag.defId, op.loadout.weapon.defId)) {
          while (
            !canFitItemInRig(op.loadout, attachedMag, undefined, op.perks) &&
            op.loadout.rigMags.length > 0
          ) {
            const displaced = op.loadout.rigMags.pop();
            if (displaced) {
              next.stash.push(displaced);
            }
          }
          op.loadout.rigMags.unshift(attachedMag);
          op.activeMagItemId = attachedMag.id;
        } else {
          next.stash.push(attachedMag);
        }
      }

      next.nextItemSeq = ensureMinimumWeaponMags(op, next.stash, next.nextItemSeq);
    }

    // Pass 1: pack from each operator's own ammoPool; Pass 2: pack from shared stash.
    for (const op of next.roster) {
      packOperatorMagsFromSource(op, op.loadout.ammoPool, ['ap', 'fmj']);
    }
    for (const op of next.roster) {
      packOperatorMagsFromSource(op, next.stash, ['fmj', 'ap']);
      finalizeOperatorActiveMag(op);
    }

    next.reloadMode = 'magazines';
    return next;
  }

  // targetMode === 'pool'
  for (const op of next.roster) {
    // Remember previously active magazine's ammo grade and ID so chambering & non-default mag persist.
    const prevActiveMagId = op.activeMagItemId;
    if (prevActiveMagId) {
      const activeMag = op.loadout.rigMags.find((mag) => mag.id === prevActiveMagId);
      if (activeMag && getMagLoadedCount(activeMag) > 0 && activeMag.loadedAmmoDefId) {
        op.activeAmmoDefId = activeMag.loadedAmmoDefId;
      }
    }

    // Unpack every rig magazine back into operator ammoPool, keeping physical mag items intact.
    for (const mag of op.loadout.rigMags) {
      const loaded = getMagLoadedCount(mag);
      if (loaded > 0 && mag.loadedAmmoDefId) {
        if (!op.activeAmmoDefId) {
          op.activeAmmoDefId = mag.loadedAmmoDefId;
        }
        next.nextItemSeq = addAmmoToStacks(
          op.loadout.ammoPool,
          mag.loadedAmmoDefId,
          loaded,
          next.nextItemSeq
        );
      }
      mag.loadedCount = 0;
      delete mag.loadedAmmoDefId;
    }

    delete op.activeMagItemId;

    const weapon = op.loadout.weapon;
    const weaponDef = weapon ? getWeaponDef(weapon.defId) : undefined;
    if (!weapon || !weaponDef) {
      const chambered = Math.max(0, Math.trunc(op.poolLoadedCount ?? 0));
      if (chambered > 0 && op.poolLoadedAmmoDefId) {
        next.nextItemSeq = addAmmoToStacks(
          op.loadout.ammoPool,
          op.poolLoadedAmmoDefId,
          chambered,
          next.nextItemSeq
        );
      }
      delete op.poolLoadedAmmoDefId;
      op.poolLoadedCount = 0;
      continue;
    }

    // Preserve a non-default active magazine on the weapon when returning to pool mode.
    // Default magazines stay in rigMags so round-trips keep starter rigMags intact.
    if (prevActiveMagId) {
      const prevIdx = op.loadout.rigMags.findIndex((mag) => mag.id === prevActiveMagId);
      const prevMag = prevIdx !== -1 ? op.loadout.rigMags[prevIdx] : undefined;
      if (
        prevMag &&
        prevMag.defId !== weaponDef.compatibleMagDefIds[0] &&
        isMagCompatibleWithWeapon(prevMag.defId, weaponDef.id)
      ) {
        op.loadout.rigMags.splice(prevIdx, 1);
        const nextAttached = weapon.attachedMods ? { ...weapon.attachedMods } : {};
        if (nextAttached.magazine) {
          next.stash.push(nextAttached.magazine);
        }
        nextAttached.magazine = prevMag;
        weapon.attachedMods = nextAttached;
      }
    }

    // Return any incompatible chambered rounds back to ammoPool first.
    const existingChambered = Math.max(0, Math.trunc(op.poolLoadedCount ?? 0));
    if (existingChambered > 0 && op.poolLoadedAmmoDefId) {
      const ammoDef = getAmmoDef(op.poolLoadedAmmoDefId);
      if (!ammoDef || ammoDef.caliber !== weaponDef.caliber) {
        next.nextItemSeq = addAmmoToStacks(
          op.loadout.ammoPool,
          op.poolLoadedAmmoDefId,
          existingChambered,
          next.nextItemSeq
        );
        delete op.poolLoadedAmmoDefId;
        op.poolLoadedCount = 0;
      }
    }

    const magCap = getWeaponMagCapacity(weapon, weaponDef);
    let currentChambered = Math.max(0, Math.trunc(op.poolLoadedCount ?? 0));
    if (currentChambered > magCap && op.poolLoadedAmmoDefId) {
      const excess = currentChambered - magCap;
      next.nextItemSeq = addAmmoToStacks(
        op.loadout.ammoPool,
        op.poolLoadedAmmoDefId,
        excess,
        next.nextItemSeq
      );
      op.poolLoadedCount = magCap;
      currentChambered = magCap;
    }

    const room = magCap - currentChambered;
    if (room > 0) {
      const chosenDefId =
        currentChambered > 0 && op.poolLoadedAmmoDefId
          ? op.poolLoadedAmmoDefId
          : findAvailableAmmoDefInStacks(
              op.loadout.ammoPool,
              weaponDef.caliber,
              [op.activeAmmoDefId],
              ['ap', 'fmj']
            );
      if (chosenDefId) {
        const taken = consumeAmmoFromStacks(op.loadout.ammoPool, chosenDefId, room);
        if (taken > 0) {
          op.poolLoadedAmmoDefId = chosenDefId;
          op.poolLoadedCount = currentChambered + taken;
          op.activeAmmoDefId = chosenDefId;
        }
      }
    }
  }

  next.reloadMode = 'pool';
  return next;
}

/**
 * Counts every round of ammo across the campaign (stash stacks, loaded stash mags,
 * operator ammoPools, loaded rig mags, attached weapon mags, and chambered pool rounds),
 * grouped by `ammoDefId`.
 */
export function countTotalAmmoByDefId(campaign: CampaignState): Record<ItemDefId, number> {
  const counts = new Map<ItemDefId, number>();

  const add = (defId: ItemDefId | undefined, amount: number): void => {
    if (!defId || amount <= 0) {
      return;
    }
    counts.set(defId, (counts.get(defId) ?? 0) + Math.trunc(amount));
  };

  for (const item of campaign.stash) {
    if (getAmmoDef(item.defId)) {
      add(item.defId, getAmmoStackQty(item));
    } else if (getMagDef(item.defId)) {
      add(item.loadedAmmoDefId, getMagLoadedCount(item));
    } else if (item.attachedMods?.magazine && getMagDef(item.attachedMods.magazine.defId)) {
      add(item.attachedMods.magazine.loadedAmmoDefId, getMagLoadedCount(item.attachedMods.magazine));
    }
  }

  for (const op of campaign.roster) {
    for (const item of op.loadout.ammoPool) {
      if (getAmmoDef(item.defId)) {
        add(item.defId, getAmmoStackQty(item));
      }
    }
    for (const mag of op.loadout.rigMags) {
      if (getMagDef(mag.defId)) {
        add(mag.loadedAmmoDefId, getMagLoadedCount(mag));
      }
    }
    const attachedMag = op.loadout.weapon?.attachedMods?.magazine;
    if (attachedMag && getMagDef(attachedMag.defId)) {
      add(attachedMag.loadedAmmoDefId, getMagLoadedCount(attachedMag));
    }
    if (op.poolLoadedAmmoDefId && (op.poolLoadedCount ?? 0) > 0) {
      add(op.poolLoadedAmmoDefId, Math.trunc(op.poolLoadedCount ?? 0));
    }
  }

  const out: Record<ItemDefId, number> = {};
  const sortedKeys = Array.from(counts.keys()).sort();
  for (const key of sortedKeys) {
    const val = counts.get(key);
    if (val !== undefined && val > 0) {
      out[key] = val;
    }
  }
  return out;
}
