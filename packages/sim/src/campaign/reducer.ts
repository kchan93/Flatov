import {
  WEAPON_DEFS,
  getAmmoDef,
  getArmorDef,
  getItemDef,
  getKeyDef,
  getMagDef,
  getMedDef,
  getModDef,
  getWeaponDef,
  getWeaponMagCapacity,
  isAmmoCompatibleWithWeapon,
  isMagCompatibleWithWeapon,
  isModCompatibleWithWeapon,
} from '../data/catalog';
import {
  INSURABLE_SLOTS,
  getHideoutModifiers,
  getHideoutStationDef,
  getHideoutUpgradeQuote,
  getItemInsuranceCost,
  getOfferRequiredLoyaltyLevel,
  getOperatorInsuranceCost,
  getSquadInsuranceCost,
  getTraderLoyaltyLevel,
  getWorkbenchRecipe,
  getWorkbenchRecipeCreditCost,
  sanitizeHideoutState,
} from '../data/hideout';
import {
  canFitItemInRig,
  getOperatorRigSpace,
  getRigCapacitySlots,
  getRigUsedSlots,
} from '../data/inventory';
import { getPerkDef, sanitizePerks } from '../data/perks';
import { fnv1a32 } from '../rng';
import type {
  CampaignCommand,
  CampaignState,
  CampaignStepResult,
  ContractState,
  HideoutState,
  OperatorRosterEntry,
} from '../types/campaign';
import type { Credits, ItemDefId } from '../types/common';
import type { AttachedMods, ItemInstance } from '../types/items';
import { LIMB_ZONES } from '../types/unit';
import {
  cloneCampaignState,
  createInitialContract,
  createItemInstance,
  getCampaignContracts,
  sanitizeRaidSeed,
} from './factory';
import {
  addAmmoToStacks,
  autoPackAllSquadMags,
  autoPackOperatorMags,
  consumeAmmoFromStacks,
  countTotalAmmoByDefId,
} from './reloadSync';

export const CLINIC_BASE_COST: Credits = 150;
export const CLINIC_HEAL_COST_PER_HP: Credits = 4;
export const DEFAULT_SELL_RATIO_BP = 6000;
export const EMERGENCY_HP_RATIO_BP = 6000;

const CHEAPEST_WEAPON_COST: Credits = WEAPON_DEFS.reduce(
  (min, def) => (def.valueCredits < min ? def.valueCredits : min),
  WEAPON_DEFS[0]?.valueCredits ?? 1200
);

function fail(state: CampaignState, error: string): CampaignStepResult {
  return { ok: false, error, nextState: state };
}

function succeed(nextState: CampaignState): CampaignStepResult {
  return { ok: true, nextState };
}

export function getClinicHealCost(
  entry: OperatorRosterEntry,
  hideout?: Partial<HideoutState>
): Credits {
  let missingHp = 0;
  let needsStatusCare = false;

  for (const zone of LIMB_ZONES) {
    const limb = entry.limbs[zone];
    const deficit = Math.max(0, Math.trunc(limb.maxHp) - Math.max(0, Math.trunc(limb.hp)));
    missingHp += deficit;
    if (limb.bleeding || limb.fractured || limb.blacked) {
      needsStatusCare = true;
    }
  }

  if (missingHp === 0 && !needsStatusCare) {
    return 0;
  }

  const raw = CLINIC_BASE_COST + missingHp * CLINIC_HEAL_COST_PER_HP;
  const discountBp = getHideoutModifiers(hideout).clinicDiscountBp;
  if (discountBp <= 0) return raw;
  return Math.max(1, Math.floor((raw * (10000 - discountBp)) / 10000));
}

export function getSquadClinicHealCost(campaign: CampaignState): Credits {
  let total = 0;
  for (const entry of campaign.roster) {
    total += getClinicHealCost(entry, campaign.hideout);
  }
  return total;
}

export function getArmorRepairRatePerPoint(armorClass: 2 | 3 | 4 | 5): Credits {
  if (armorClass === 5) return 52;
  if (armorClass === 4) return 35;
  if (armorClass === 3) return 22;
  return 12;
}

export function getArmorRepairCost(
  item: ItemInstance | null | undefined,
  hideout?: Partial<HideoutState>
): Credits {
  if (!item) {
    return 0;
  }
  const armorDef = getArmorDef(item.defId);
  if (!armorDef) {
    return 0;
  }
  const maxDur = Math.max(1, Math.trunc(item.maxDurability ?? armorDef.maxDurability));
  const curDur = Math.max(0, Math.min(maxDur, Math.trunc(item.durability ?? maxDur)));
  const missing = maxDur - curDur;
  if (missing <= 0) {
    return 0;
  }
  const raw = missing * getArmorRepairRatePerPoint(armorDef.armorClass);
  const discountBp = getHideoutModifiers(hideout).repairDiscountBp;
  if (discountBp <= 0) return raw;
  return Math.max(1, Math.floor((raw * (10000 - discountBp)) / 10000));
}

export function getOperatorArmorRepairCost(
  entry: OperatorRosterEntry,
  hideout?: Partial<HideoutState>
): Credits {
  return (
    getArmorRepairCost(entry.loadout.vest, hideout) +
    getArmorRepairCost(entry.loadout.helmet, hideout)
  );
}

export function getSquadArmorRepairCost(campaign: CampaignState): Credits {
  let total = 0;
  for (const entry of campaign.roster) {
    total += getOperatorArmorRepairCost(entry, campaign.hideout);
  }
  return total;
}

/**
 * Computes integer trader sell value:
 * - Valuables: 100% of catalog value * quantity
 * - Armor/Helmets: sell ratio scaled by remaining durability ratio
 * - Meds/Keys: sell ratio scaled by remaining charges ratio
 * - Weapons/Mags: sell ratio base + sell value of attached mods or loaded rounds
 * - Ammo/Mods: sell ratio base value
 */
export function getItemSellPrice(
  item: ItemInstance,
  hideout?: Partial<HideoutState>
): Credits {
  const def = getItemDef(item.defId);
  if (!def) {
    return 0;
  }

  const sellRatioBp = hideout
    ? getHideoutModifiers(hideout).sellRatioBp
    : DEFAULT_SELL_RATIO_BP;

  if (def.category === 'valuable') {
    const qty = Math.max(1, Math.trunc(item.quantity ?? 1));
    return Math.trunc(def.valueCredits) * qty;
  }

  if (def.category === 'ammo') {
    const qty = Math.max(0, Math.trunc(item.quantity ?? 0));
    return Math.floor((def.valueCredits * qty * sellRatioBp) / 10000);
  }

  if (def.category === 'armor' || def.category === 'helmet') {
    const armorDef = getArmorDef(def.id);
    const maxDur = Math.max(1, Math.trunc(item.maxDurability ?? armorDef?.maxDurability ?? 1));
    const dur = Math.max(0, Math.min(maxDur, Math.trunc(item.durability ?? maxDur)));
    return Math.floor((def.valueCredits * sellRatioBp * dur) / (10000 * maxDur));
  }

  if (def.category === 'med') {
    const medDef = getMedDef(def.id);
    const maxCharges = Math.max(1, Math.trunc(medDef?.charges ?? 1));
    const charges = Math.max(0, Math.min(maxCharges, Math.trunc(item.charges ?? maxCharges)));
    return Math.floor((def.valueCredits * sellRatioBp * charges) / (10000 * maxCharges));
  }

  if (def.category === 'key') {
    const keyDef = getKeyDef(def.id);
    const maxUses = Math.max(1, Math.trunc(keyDef?.maxUses ?? 1));
    const charges = Math.max(0, Math.min(maxUses, Math.trunc(item.charges ?? maxUses)));
    return Math.floor((def.valueCredits * sellRatioBp * charges) / (10000 * maxUses));
  }

  let total = Math.floor((def.valueCredits * sellRatioBp) / 10000);

  if (def.category === 'magazine') {
    const loadedCount = Math.max(0, Math.trunc(item.loadedCount ?? 0));
    if (loadedCount > 0 && item.loadedAmmoDefId) {
      const ammoDef = getAmmoDef(item.loadedAmmoDefId);
      if (ammoDef) {
        total += Math.floor((ammoDef.valueCredits * loadedCount * sellRatioBp) / 10000);
      }
    }
  }

  if (def.category === 'weapon' && item.attachedMods) {
    if (item.attachedMods.muzzle) {
      total += getItemSellPrice(item.attachedMods.muzzle, hideout);
    }
    if (item.attachedMods.optic) {
      total += getItemSellPrice(item.attachedMods.optic, hideout);
    }
    if (item.attachedMods.underbarrel) {
      total += getItemSellPrice(item.attachedMods.underbarrel, hideout);
    }
    if (item.attachedMods.stock) {
      total += getItemSellPrice(item.attachedMods.stock, hideout);
    }
    if (item.attachedMods.magazine) {
      total += getItemSellPrice(item.attachedMods.magazine, hideout);
    }
  }

  return total;
}

function getCheapestAmmoOfferPriceForWeapon(
  campaign: CampaignState,
  weaponDefId: ItemDefId
): Credits {
  let cheapest = Number.POSITIVE_INFINITY;
  for (const offer of campaign.traderOffers) {
    if (offer.category !== 'ammo') {
      continue;
    }
    if (isAmmoCompatibleWithWeapon(offer.defId, weaponDefId) && offer.priceCredits < cheapest) {
      cheapest = offer.priceCredits;
    }
  }
  return Number.isFinite(cheapest) ? cheapest : 224;
}

function hasAnyUsableAmmoForWeapon(
  ammoCounts: Record<ItemDefId, number>,
  weaponDefId: ItemDefId
): boolean {
  for (const defId of Object.keys(ammoCounts)) {
    const count = ammoCounts[defId] ?? 0;
    if (count > 0 && isAmmoCompatibleWithWeapon(defId, weaponDefId)) {
      return true;
    }
  }
  return false;
}

/**
 * Returns true when the player is soft-locked (cannot afford to recover from a wipe,
 * lacks any deployable weapons/ammo, and liquid assets cannot cover basic clinic/gear).
 */
export function isEmergencyGrantEligible(campaign: CampaignState): boolean {
  let sellableStashValue = 0;
  let stashWeapons = 0;
  for (const item of campaign.stash) {
    sellableStashValue += getItemSellPrice(item);
    if (getWeaponDef(item.defId)) {
      stashWeapons++;
    }
  }

  const liquidValue = Math.trunc(campaign.credits) + sellableStashValue;
  const squadHealCost = getSquadClinicHealCost(campaign);
  const armedOperators = campaign.roster.filter((op) => op.loadout.weapon !== null);
  const totalWeapons = armedOperators.length + stashWeapons;

  if (totalWeapons === 0 && liquidValue < CHEAPEST_WEAPON_COST) {
    return true;
  }

  if (
    totalWeapons < campaign.roster.length &&
    liquidValue < squadHealCost + (campaign.roster.length - totalWeapons) * CHEAPEST_WEAPON_COST
  ) {
    return true;
  }

  let hasSevereInjury = false;
  for (const op of campaign.roster) {
    const headThreshold = Math.floor((op.limbs.HEAD.maxHp * EMERGENCY_HP_RATIO_BP) / 10000);
    const thoraxThreshold = Math.floor((op.limbs.THORAX.maxHp * EMERGENCY_HP_RATIO_BP) / 10000);
    if (
      op.limbs.HEAD.blacked ||
      op.limbs.THORAX.blacked ||
      op.limbs.HEAD.hp < headThreshold ||
      op.limbs.THORAX.hp < thoraxThreshold
    ) {
      hasSevereInjury = true;
      break;
    }
  }

  if (squadHealCost > 0 && hasSevereInjury && liquidValue < squadHealCost) {
    return true;
  }

  if (armedOperators.length > 0) {
    const ammoCounts = countTotalAmmoByDefId(campaign);
    let anyArmedHasAmmo = false;
    let cheapestAmmoOffer = Number.POSITIVE_INFINITY;
    for (const op of armedOperators) {
      const weapon = op.loadout.weapon;
      if (!weapon) {
        continue;
      }
      if (hasAnyUsableAmmoForWeapon(ammoCounts, weapon.defId)) {
        anyArmedHasAmmo = true;
        break;
      }
      const offerPrice = getCheapestAmmoOfferPriceForWeapon(campaign, weapon.defId);
      if (offerPrice < cheapestAmmoOffer) {
        cheapestAmmoOffer = offerPrice;
      }
    }
    if (!anyArmedHasAmmo && liquidValue < cheapestAmmoOffer) {
      return true;
    }
  }

  return false;
}

function findOperator(state: CampaignState, operatorId: string): OperatorRosterEntry | undefined {
  return state.roster.find((op) => op.id === operatorId);
}

function resolveTargetWeapon(
  state: CampaignState,
  operator: OperatorRosterEntry,
  weaponItemId: string | undefined
): ItemInstance | undefined {
  if (!weaponItemId) {
    return operator.loadout.weapon ?? undefined;
  }
  if (operator.loadout.weapon && operator.loadout.weapon.id === weaponItemId) {
    return operator.loadout.weapon;
  }
  const stashWeapon = state.stash.find(
    (item) => item.id === weaponItemId && getWeaponDef(item.defId) !== undefined
  );
  return stashWeapon;
}

function refreshOperatorActiveMag(op: OperatorRosterEntry): void {
  const weapon = op.loadout.weapon;
  if (!weapon) {
    delete op.activeMagItemId;
    return;
  }
  const compatMags = op.loadout.rigMags.filter((mag) =>
    isMagCompatibleWithWeapon(mag.defId, weapon.defId)
  );
  if (compatMags.length === 0) {
    delete op.activeMagItemId;
    return;
  }
  if (op.activeMagItemId && compatMags.some((mag) => mag.id === op.activeMagItemId)) {
    return;
  }
  let best = compatMags[0];
  let bestLoaded = best ? Math.trunc(best.loadedCount ?? 0) : -1;
  for (let i = 1; i < compatMags.length; i++) {
    const candidate = compatMags[i];
    if (!candidate) {
      continue;
    }
    const loaded = Math.trunc(candidate.loadedCount ?? 0);
    if (loaded > bestLoaded) {
      best = candidate;
      bestLoaded = loaded;
    }
  }
  if (best) {
    op.activeMagItemId = best.id;
  }
}

function deriveRefreshedSeed(currentSeed: string, nextRaidSeq: number, historyLen: number): string {
  const baseHash = fnv1a32(`${currentSeed}|${nextRaidSeq}|${historyLen}`);
  const code = String((baseHash % 900000) + 100000);
  const candidate = `FLATOV-${code}`;
  if (candidate !== currentSeed) {
    return candidate;
  }
  const retryHash = fnv1a32(`${candidate}|retry|${nextRaidSeq}`);
  return `FLATOV-${String((retryHash % 900000) + 100000)}`;
}

function parseContractIndex(contractId: string): number {
  const match = /(\d+)$/.exec(contractId);
  if (!match) {
    return 1;
  }
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.trunc(parsed) : 1;
}

function spillRigOverflowToStash(next: CampaignState, op: OperatorRosterEntry): void {
  let guard = 0;
  while (getRigUsedSlots(op.loadout) > getRigCapacitySlots(op.loadout, op.perks) && guard < 128) {
    guard++;
    if (op.loadout.ammoPool.length > 0) {
      const removed = op.loadout.ammoPool.pop();
      if (removed) {
        next.nextItemSeq = addAmmoToStacks(
          next.stash,
          removed.defId,
          Math.max(0, Math.trunc(removed.quantity ?? 0)),
          next.nextItemSeq
        );
      }
      continue;
    }
    if (op.loadout.throwables && op.loadout.throwables.length > 0) {
      const removed = op.loadout.throwables.pop();
      if (removed) {
        next.stash.push(removed);
      }
      continue;
    }
    if (op.loadout.meds.length > 0) {
      const removed = op.loadout.meds.pop();
      if (removed) {
        next.stash.push(removed);
      }
      continue;
    }
    if (op.loadout.rigMags.length > 0) {
      let removeIdx = -1;
      for (let i = op.loadout.rigMags.length - 1; i >= 0; i--) {
        if (op.loadout.rigMags[i]?.id !== op.activeMagItemId) {
          removeIdx = i;
          break;
        }
      }
      if (removeIdx === -1) {
        removeIdx = op.loadout.rigMags.length - 1;
      }
      const [removed] = op.loadout.rigMags.splice(removeIdx, 1);
      if (removed) {
        next.stash.push(removed);
        if (op.activeMagItemId === removed.id) {
          delete op.activeMagItemId;
          refreshOperatorActiveMag(op);
        }
      }
      continue;
    }
    if (op.loadout.keys && op.loadout.keys.length > 0) {
      const removed = op.loadout.keys.pop();
      if (removed) {
        next.stash.push(removed);
      }
      continue;
    }
    break;
  }
}

function grantEmergencyWeaponKit(next: CampaignState, op: OperatorRosterEntry): void {
  const weapon = createItemInstance('wpn_mp5k', next.nextItemSeq);
  next.nextItemSeq++;
  op.loadout.weapon = weapon;

  if (!op.loadout.rig) {
    op.loadout.rig = createItemInstance('rig_scav_vest', next.nextItemSeq);
    next.nextItemSeq++;
  }
  if (!op.loadout.backpack) {
    op.loadout.backpack = createItemInstance('pack_sling', next.nextItemSeq);
    next.nextItemSeq++;
  }

  const bandage = createItemInstance('med_bandage', next.nextItemSeq);
  next.nextItemSeq++;
  op.loadout.meds.push(bandage);

  op.activeAmmoDefId = 'ammo_9x19_fmj';

  const mag1 = createItemInstance('mag_mp5_24', next.nextItemSeq, {
    loadedAmmoDefId: 'ammo_9x19_fmj',
    loadedCount: 24,
  });
  next.nextItemSeq++;
  const mag2 = createItemInstance('mag_mp5_24', next.nextItemSeq, {
    loadedAmmoDefId: 'ammo_9x19_fmj',
    loadedCount: 24,
  });
  next.nextItemSeq++;
  op.loadout.rigMags.push(mag1, mag2);
  op.activeMagItemId = mag1.id;
}

export function stepCampaign(state: CampaignState, cmd: CampaignCommand): CampaignStepResult {
  switch (cmd.type) {
    case 'EQUIP_ITEM': {
      const next = cloneCampaignState(state);
      const op = findOperator(next, cmd.operatorId);
      if (!op) {
        return fail(state, `Operator not found: ${cmd.operatorId}`);
      }
      const stashIdx = next.stash.findIndex((item) => item.id === cmd.itemId);
      if (stashIdx === -1) {
        return fail(state, `Item not found in stash: ${cmd.itemId}`);
      }
      const item = next.stash[stashIdx];
      if (!item) {
        return fail(state, `Item not found in stash: ${cmd.itemId}`);
      }
      const def = getItemDef(item.defId);
      if (!def) {
        return fail(state, `Unknown item definition: ${item.defId}`);
      }
      const expectedCategory = cmd.slot === 'vest' ? 'armor' : cmd.slot;
      if (def.category !== expectedCategory) {
        return fail(state, `Cannot equip ${def.category} item into ${cmd.slot} slot`);
      }

      next.stash.splice(stashIdx, 1);
      const previous = op.loadout[cmd.slot];
      if (previous) {
        next.stash.push(previous);
      }
      op.loadout[cmd.slot] = item;

      if (cmd.slot === 'weapon') {
        if (op.activeAmmoDefId && !isAmmoCompatibleWithWeapon(op.activeAmmoDefId, item.defId)) {
          delete op.activeAmmoDefId;
        }
        if (item.attachedMods?.magazine) {
          const attachedMag = item.attachedMods.magazine;
          const nextAttached: AttachedMods = { ...item.attachedMods };
          delete nextAttached.magazine;
          item.attachedMods = nextAttached;
          if (isMagCompatibleWithWeapon(attachedMag.defId, item.defId)) {
            if (canFitItemInRig(op.loadout, attachedMag, undefined, op.perks)) {
              op.loadout.rigMags.unshift(attachedMag);
              op.activeMagItemId = attachedMag.id;
            } else {
              next.stash.push(attachedMag);
            }
          } else {
            next.stash.push(attachedMag);
          }
        }
        refreshOperatorActiveMag(op);
      } else if (cmd.slot === 'rig') {
        spillRigOverflowToStash(next, op);
      }

      return succeed(next);
    }

    case 'UNEQUIP_ITEM': {
      const next = cloneCampaignState(state);
      const op = findOperator(next, cmd.operatorId);
      if (!op) {
        return fail(state, `Operator not found: ${cmd.operatorId}`);
      }
      const equipped = op.loadout[cmd.slot];
      if (!equipped) {
        return fail(state, `No item equipped in ${cmd.slot} slot`);
      }

      next.stash.push(equipped);
      op.loadout[cmd.slot] = null;

      if (cmd.slot === 'weapon') {
        delete op.activeMagItemId;
      } else if (cmd.slot === 'rig') {
        spillRigOverflowToStash(next, op);
      }

      return succeed(next);
    }

    case 'ATTACH_MOD': {
      const next = cloneCampaignState(state);
      const op = findOperator(next, cmd.operatorId);
      if (!op) {
        return fail(state, `Operator not found: ${cmd.operatorId}`);
      }
      const stashIdx = next.stash.findIndex((item) => item.id === cmd.modItemId);
      const rigIdx =
        stashIdx === -1 ? op.loadout.rigMags.findIndex((item) => item.id === cmd.modItemId) : -1;
      if (stashIdx === -1 && rigIdx === -1) {
        return fail(state, `Mod or magazine not found: ${cmd.modItemId}`);
      }
      const item = stashIdx !== -1 ? next.stash[stashIdx] : op.loadout.rigMags[rigIdx];
      if (!item) {
        return fail(state, `Mod or magazine not found: ${cmd.modItemId}`);
      }
      const weapon = resolveTargetWeapon(next, op, cmd.weaponItemId);
      if (!weapon) {
        return fail(state, 'No target weapon available for mod attachment');
      }

      const modDef = getModDef(item.defId);
      if (modDef) {
        if (stashIdx === -1) {
          return fail(state, `Mod not found in stash: ${cmd.modItemId}`);
        }
        if (!isModCompatibleWithWeapon(item.defId, weapon.defId)) {
          return fail(state, `${modDef.name} is not compatible with ${weapon.defId}`);
        }
        next.stash.splice(stashIdx, 1);
        const attachedMods: AttachedMods = weapon.attachedMods ? { ...weapon.attachedMods } : {};
        const previousMod = attachedMods[modDef.slot];
        if (previousMod) {
          next.stash.push(previousMod);
        }
        attachedMods[modDef.slot] = item;
        weapon.attachedMods = attachedMods;
        return succeed(next);
      }

      const magDef = getMagDef(item.defId);
      if (magDef) {
        if (!isMagCompatibleWithWeapon(magDef.id, weapon.defId)) {
          return fail(state, `${magDef.name} is not compatible with ${weapon.defId}`);
        }
        const isEquippedWeapon = op.loadout.weapon !== null && weapon.id === op.loadout.weapon.id;

        if (isEquippedWeapon) {
          if (rigIdx !== -1) {
            op.activeMagItemId = item.id;
            if (Math.trunc(item.loadedCount ?? 0) > 0 && item.loadedAmmoDefId) {
              op.activeAmmoDefId = item.loadedAmmoDefId;
            }
            return succeed(next);
          }

          next.stash.splice(stashIdx, 1);
          if (canFitItemInRig(op.loadout, item, undefined, op.perks)) {
            op.loadout.rigMags.push(item);
            op.activeMagItemId = item.id;
            if (Math.trunc(item.loadedCount ?? 0) > 0 && item.loadedAmmoDefId) {
              op.activeAmmoDefId = item.loadedAmmoDefId;
            }
            return succeed(next);
          }

          const prevIdx = op.loadout.rigMags.findIndex((m) => m.id === op.activeMagItemId);
          if (prevIdx !== -1) {
            const [prevMag] = op.loadout.rigMags.splice(prevIdx, 1);
            if (prevMag && canFitItemInRig(op.loadout, item, undefined, op.perks)) {
              next.stash.push(prevMag);
              op.loadout.rigMags.push(item);
              op.activeMagItemId = item.id;
              if (Math.trunc(item.loadedCount ?? 0) > 0 && item.loadedAmmoDefId) {
                op.activeAmmoDefId = item.loadedAmmoDefId;
              }
              return succeed(next);
            }
          }
          return fail(
            state,
            `Not enough rig/pocket slots to fit ${magDef.shortName}. Equip a larger rig or free slots.`
          );
        }

        // Stashed weapon: attach physically onto weapon.attachedMods.magazine.
        if (stashIdx !== -1) {
          next.stash.splice(stashIdx, 1);
        } else {
          op.loadout.rigMags.splice(rigIdx, 1);
          if (op.activeMagItemId === item.id) {
            delete op.activeMagItemId;
            refreshOperatorActiveMag(op);
          }
        }

        const magLoaded = Math.max(0, Math.trunc(item.loadedCount ?? 0));
        if (magLoaded > 0 && item.loadedAmmoDefId) {
          if (rigIdx !== -1) {
            next.nextItemSeq = addAmmoToStacks(
              op.loadout.ammoPool,
              item.loadedAmmoDefId,
              magLoaded,
              next.nextItemSeq
            );
            spillRigOverflowToStash(next, op);
          } else {
            next.nextItemSeq = addAmmoToStacks(
              next.stash,
              item.loadedAmmoDefId,
              magLoaded,
              next.nextItemSeq
            );
          }
          item.loadedCount = 0;
          delete item.loadedAmmoDefId;
        }

        const attachedMods: AttachedMods = weapon.attachedMods ? { ...weapon.attachedMods } : {};
        if (attachedMods.magazine) {
          next.stash.push(attachedMods.magazine);
        }
        attachedMods.magazine = item;
        weapon.attachedMods = attachedMods;
        return succeed(next);
      }

      return fail(state, `Item ${item.id} is not a weapon mod or magazine`);
    }

    case 'DETACH_MOD': {
      const next = cloneCampaignState(state);
      const op = findOperator(next, cmd.operatorId);
      if (!op) {
        return fail(state, `Operator not found: ${cmd.operatorId}`);
      }
      const weapon = resolveTargetWeapon(next, op, cmd.weaponItemId);
      if (!weapon) {
        return fail(state, 'No target weapon available for mod detachment');
      }
      const isEquippedWeapon = op.loadout.weapon !== null && weapon.id === op.loadout.weapon.id;

      if (cmd.slot === 'magazine') {
        const existingMag = weapon.attachedMods?.magazine;
        if (existingMag) {
          next.stash.push(existingMag);
          const attachedMods: AttachedMods = { ...weapon.attachedMods };
          delete attachedMods.magazine;
          weapon.attachedMods = attachedMods;
          return succeed(next);
        }
        if (isEquippedWeapon && op.activeMagItemId) {
          const activeIdx = op.loadout.rigMags.findIndex((m) => m.id === op.activeMagItemId);
          if (activeIdx !== -1) {
            const [ejected] = op.loadout.rigMags.splice(activeIdx, 1);
            if (ejected) {
              next.stash.push(ejected);
            }
            delete op.activeMagItemId;
            refreshOperatorActiveMag(op);
            return succeed(next);
          }
        }
        return fail(state, 'No magazine attached in magazine slot');
      }

      const existing = weapon.attachedMods?.[cmd.slot];
      if (!existing) {
        return fail(state, `No mod attached in ${cmd.slot} slot`);
      }

      next.stash.push(existing);
      const attachedMods: AttachedMods = { ...weapon.attachedMods };
      delete attachedMods[cmd.slot];
      weapon.attachedMods = attachedMods;

      return succeed(next);
    }

    case 'MOVE_ITEM_TO_OPERATOR': {
      const next = cloneCampaignState(state);
      const op = findOperator(next, cmd.operatorId);
      if (!op) {
        return fail(state, `Operator not found: ${cmd.operatorId}`);
      }
      const stashIdx = next.stash.findIndex((item) => item.id === cmd.itemId);
      if (stashIdx === -1) {
        return fail(state, `Item not found in stash: ${cmd.itemId}`);
      }
      const item = next.stash[stashIdx];
      if (!item) {
        return fail(state, `Item not found in stash: ${cmd.itemId}`);
      }
      const def = getItemDef(item.defId);
      if (!def) {
        return fail(state, `Unknown item definition: ${item.defId}`);
      }

      const expectedCategory =
        cmd.bucket === 'meds'
          ? 'med'
          : cmd.bucket === 'ammoPool'
            ? 'ammo'
            : cmd.bucket === 'throwables'
              ? 'throwable'
              : cmd.bucket === 'keys'
                ? 'key'
                : 'magazine';
      if (def.category !== expectedCategory) {
        return fail(state, `Cannot move ${def.category} item into ${cmd.bucket}`);
      }

      if (cmd.bucket === 'ammoPool') {
        const available = Math.max(0, Math.trunc(item.quantity ?? 0));
        const moveQty = cmd.quantity === undefined ? available : Math.trunc(cmd.quantity);
        if (moveQty <= 0 || moveQty > available) {
          return fail(state, `Invalid ammo quantity to move: ${moveQty}`);
        }
        if (!canFitItemInRig(op.loadout, item, moveQty, op.perks)) {
          const space = getOperatorRigSpace(op.loadout, op.perks);
          return fail(
            state,
            `Not enough rig/pocket slots (${space.usedSlots}/${space.maxSlots}). Equip a larger rig.`
          );
        }
        if (moveQty === available) {
          next.stash.splice(stashIdx, 1);
        } else {
          item.quantity = available - moveQty;
        }
        next.nextItemSeq = addAmmoToStacks(op.loadout.ammoPool, item.defId, moveQty, next.nextItemSeq);
        if (
          !op.activeAmmoDefId &&
          op.loadout.weapon &&
          isAmmoCompatibleWithWeapon(item.defId, op.loadout.weapon.defId)
        ) {
          op.activeAmmoDefId = item.defId;
        }
        return succeed(next);
      }

      if (!canFitItemInRig(op.loadout, item, undefined, op.perks)) {
        const space = getOperatorRigSpace(op.loadout, op.perks);
        return fail(
          state,
          `Not enough rig/pocket slots (${space.usedSlots}/${space.maxSlots}). Equip a larger rig.`
        );
      }

      next.stash.splice(stashIdx, 1);
      if (cmd.bucket === 'throwables') {
        op.loadout.throwables = op.loadout.throwables ?? [];
        op.loadout.throwables.push(item);
      } else if (cmd.bucket === 'keys') {
        op.loadout.keys = op.loadout.keys ?? [];
        op.loadout.keys.push(item);
      } else {
        op.loadout[cmd.bucket].push(item);
      }
      if (cmd.bucket === 'rigMags') {
        refreshOperatorActiveMag(op);
      }
      return succeed(next);
    }

    case 'MOVE_ITEM_TO_STASH': {
      const next = cloneCampaignState(state);
      const op = findOperator(next, cmd.operatorId);
      if (!op) {
        return fail(state, `Operator not found: ${cmd.operatorId}`);
      }
      const bucketArr =
        cmd.bucket === 'throwables'
          ? (op.loadout.throwables = op.loadout.throwables ?? [])
          : cmd.bucket === 'keys'
            ? (op.loadout.keys = op.loadout.keys ?? [])
            : op.loadout[cmd.bucket];
      const idx = bucketArr.findIndex((item) => item.id === cmd.itemId);
      if (idx === -1) {
        return fail(state, `Item not found in operator ${cmd.bucket}: ${cmd.itemId}`);
      }
      const item = bucketArr[idx];
      if (!item) {
        return fail(state, `Item not found in operator ${cmd.bucket}: ${cmd.itemId}`);
      }

      if (cmd.bucket === 'ammoPool') {
        const available = Math.max(0, Math.trunc(item.quantity ?? 0));
        const moveQty = cmd.quantity === undefined ? available : Math.trunc(cmd.quantity);
        if (moveQty <= 0 || moveQty > available) {
          return fail(state, `Invalid ammo quantity to move: ${moveQty}`);
        }
        if (moveQty === available) {
          bucketArr.splice(idx, 1);
        } else {
          item.quantity = available - moveQty;
        }
        next.nextItemSeq = addAmmoToStacks(next.stash, item.defId, moveQty, next.nextItemSeq);
        return succeed(next);
      }

      bucketArr.splice(idx, 1);
      next.stash.push(item);
      if (cmd.bucket === 'rigMags' && op.activeMagItemId === item.id) {
        delete op.activeMagItemId;
        refreshOperatorActiveMag(op);
      }
      return succeed(next);
    }

    case 'AUTO_PACK_MAGS': {
      if (cmd.operatorId !== undefined) {
        const next = cloneCampaignState(state);
        const opIdx = next.roster.findIndex((op) => op.id === cmd.operatorId);
        if (opIdx === -1) {
          return fail(state, `Operator not found: ${cmd.operatorId}`);
        }
        const op = next.roster[opIdx];
        if (!op) {
          return fail(state, `Operator not found: ${cmd.operatorId}`);
        }
        const packed = autoPackOperatorMags(op, next.stash, next.nextItemSeq);
        next.roster[opIdx] = packed.operator;
        next.stash = packed.stash;
        next.nextItemSeq = packed.nextItemSeq;
        return succeed(next);
      }
      return succeed(autoPackAllSquadMags(state));
    }

    case 'UNLOAD_MAG': {
      const next = cloneCampaignState(state);
      let op: OperatorRosterEntry | undefined;
      let mag: ItemInstance | undefined;

      if (cmd.operatorId !== undefined) {
        op = findOperator(next, cmd.operatorId);
        if (!op) {
          return fail(state, `Operator not found: ${cmd.operatorId}`);
        }
        mag = op.loadout.rigMags.find((m) => m.id === cmd.magItemId);
        if (!mag) {
          return fail(state, `Magazine not found in operator rig: ${cmd.magItemId}`);
        }
      } else {
        mag = next.stash.find((item) => item.id === cmd.magItemId && getMagDef(item.defId) !== undefined);
        if (!mag) {
          return fail(state, `Magazine not found in stash: ${cmd.magItemId}`);
        }
      }

      const loadedCount = Math.max(0, Math.trunc(mag.loadedCount ?? 0));
      const ammoDefId = mag.loadedAmmoDefId;
      if (loadedCount <= 0 || !ammoDefId) {
        return fail(state, 'Magazine is already empty');
      }
      const ammoDef = getAmmoDef(ammoDefId);
      if (!ammoDef) {
        return fail(state, `Unknown ammo definition in magazine: ${ammoDefId}`);
      }

      mag.loadedCount = 0;
      delete mag.loadedAmmoDefId;

      if (op) {
        const maxStack = Math.max(1, ammoDef.maxStack ?? ammoDef.defaultStack);
        let remaining = loadedCount;

        // First top up existing partial stacks of the same ammo inside the operator's rig (0 extra slots).
        for (const stack of op.loadout.ammoPool) {
          if (remaining <= 0) break;
          if (stack.defId !== ammoDefId) continue;
          const cur = Math.max(0, Math.trunc(stack.quantity ?? 0));
          if (cur >= maxStack) continue;
          const add = Math.min(maxStack - cur, remaining);
          stack.quantity = cur + add;
          remaining -= add;
        }

        // Next create new stacks in the operator's rig while free slots permit.
        while (remaining > 0 && getOperatorRigSpace(op.loadout, op.perks).freeSlots >= Math.max(1, ammoDef.slotSize)) {
          const add = Math.min(maxStack, remaining);
          op.loadout.ammoPool.push(createItemInstance(ammoDefId, next.nextItemSeq, { quantity: add }));
          next.nextItemSeq++;
          remaining -= add;
        }

        // Spill any remainder safely to Hideout stash so zero rounds are lost.
        if (remaining > 0) {
          next.nextItemSeq = addAmmoToStacks(next.stash, ammoDefId, remaining, next.nextItemSeq);
        }

        if (op.activeMagItemId === mag.id) {
          delete op.activeAmmoDefId;
        }
      } else {
        next.nextItemSeq = addAmmoToStacks(next.stash, ammoDefId, loadedCount, next.nextItemSeq);
      }

      return succeed(next);
    }

    case 'LOAD_MAG': {
      const next = cloneCampaignState(state);
      let op: OperatorRosterEntry | undefined;
      let mag: ItemInstance | undefined;

      if (cmd.operatorId !== undefined) {
        op = findOperator(next, cmd.operatorId);
        if (!op) {
          return fail(state, `Operator not found: ${cmd.operatorId}`);
        }
        mag = op.loadout.rigMags.find((m) => m.id === cmd.magItemId);
        if (!mag) {
          return fail(state, `Magazine not found in operator rig: ${cmd.magItemId}`);
        }
      } else {
        mag = next.stash.find((item) => item.id === cmd.magItemId && getMagDef(item.defId) !== undefined);
        if (!mag) {
          return fail(state, `Magazine not found in stash: ${cmd.magItemId}`);
        }
      }

      const magDef = getMagDef(mag.defId);
      if (!magDef) {
        return fail(state, `Item is not a magazine: ${mag.defId}`);
      }
      const ammoDef = getAmmoDef(cmd.ammoDefId);
      if (!ammoDef) {
        return fail(state, `Unknown ammo definition: ${cmd.ammoDefId}`);
      }
      if (ammoDef.caliber !== magDef.caliber) {
        return fail(state, `${ammoDef.shortName} is incompatible with ${magDef.shortName}`);
      }

      const currentCount = Math.max(0, Math.trunc(mag.loadedCount ?? 0));
      if (currentCount >= magDef.capacity) {
        return fail(state, `${magDef.shortName} is already full`);
      }
      if (currentCount > 0 && mag.loadedAmmoDefId && mag.loadedAmmoDefId !== cmd.ammoDefId) {
        const existingDef = getAmmoDef(mag.loadedAmmoDefId);
        return fail(
          state,
          `Unload existing ${existingDef?.shortName ?? mag.loadedAmmoDefId} before loading ${ammoDef.shortName}`
        );
      }

      const spaceLeft = magDef.capacity - currentCount;
      const requested = cmd.count !== undefined ? Math.max(0, Math.trunc(cmd.count)) : spaceLeft;
      const needed = Math.min(spaceLeft, requested);
      if (needed <= 0) {
        return fail(state, 'Load count must be at least 1 round');
      }

      let taken = 0;
      if (op) {
        taken += consumeAmmoFromStacks(op.loadout.ammoPool, cmd.ammoDefId, needed);
      }
      if (taken < needed) {
        taken += consumeAmmoFromStacks(next.stash, cmd.ammoDefId, needed - taken);
      }

      if (taken <= 0) {
        return fail(state, `No ${ammoDef.shortName} available in rig or stash`);
      }

      mag.loadedAmmoDefId = cmd.ammoDefId;
      mag.loadedCount = currentCount + taken;

      if (
        op &&
        op.loadout.weapon &&
        isMagCompatibleWithWeapon(mag.defId, op.loadout.weapon.defId) &&
        (!op.activeMagItemId || op.activeMagItemId === mag.id)
      ) {
        op.activeMagItemId = mag.id;
        op.activeAmmoDefId = cmd.ammoDefId;
      }

      return succeed(next);
    }

    case 'SET_RAID_SEED': {
      const sanitized = sanitizeRaidSeed(cmd.seed);
      if (sanitized.length === 0) {
        return fail(state, 'Raid seed cannot be empty');
      }
      const next = cloneCampaignState(state);
      next.raidSeed = sanitized;
      return succeed(next);
    }

    case 'REFRESH_RAID_SEED': {
      const next = cloneCampaignState(state);
      if (cmd.seed !== undefined) {
        const sanitized = sanitizeRaidSeed(cmd.seed);
        if (sanitized.length === 0) {
          return fail(state, 'Raid seed cannot be empty');
        }
        next.raidSeed = sanitized;
        return succeed(next);
      }
      next.raidSeed = deriveRefreshedSeed(state.raidSeed, state.nextRaidSeq, state.raidHistory.length);
      return succeed(next);
    }

    case 'TRADER_BUY': {
      const offer = state.traderOffers.find((entry) => entry.id === cmd.offerId);
      if (!offer) {
        return fail(state, `Trader offer not found: ${cmd.offerId}`);
      }
      const currentLl = getTraderLoyaltyLevel(state.traderRep);
      const requiredLl = offer.requiredLoyaltyLevel ?? getOfferRequiredLoyaltyLevel(offer.defId);
      if (currentLl < requiredLl) {
        return fail(state, `Requires Trader LL${requiredLl} (currently LL${currentLl}).`);
      }
      const qty = cmd.quantity === undefined ? 1 : Math.trunc(cmd.quantity);
      if (qty <= 0) {
        return fail(state, `Invalid purchase quantity: ${qty}`);
      }
      if (offer.stock !== undefined && offer.stock < qty) {
        return fail(state, `Insufficient trader stock for ${offer.defId}`);
      }
      const totalCost = Math.trunc(offer.priceCredits) * qty;
      if (state.credits < totalCost) {
        return fail(state, 'Insufficient credits');
      }

      const next = cloneCampaignState(state);
      next.credits -= totalCost;

      if (offer.category === 'ammo') {
        const ammoDef = getAmmoDef(offer.defId);
        const roundsPerOffer = offer.quantity ?? ammoDef?.defaultStack ?? 1;
        next.nextItemSeq = addAmmoToStacks(
          next.stash,
          offer.defId,
          roundsPerOffer * qty,
          next.nextItemSeq
        );
      } else {
        for (let i = 0; i < qty; i++) {
          const item = createItemInstance(
            offer.defId,
            next.nextItemSeq,
            offer.quantity !== undefined ? { quantity: offer.quantity } : {}
          );
          next.nextItemSeq++;
          next.stash.push(item);
        }
      }

      const nextOffer = next.traderOffers.find((entry) => entry.id === offer.id);
      if (nextOffer && nextOffer.stock !== undefined) {
        nextOffer.stock -= qty;
      }

      return succeed(next);
    }

    case 'TRADER_SELL': {
      const idx = state.stash.findIndex((item) => item.id === cmd.itemId);
      if (idx === -1) {
        return fail(state, `Item not found in stash: ${cmd.itemId}`);
      }
      const next = cloneCampaignState(state);
      const [removed] = next.stash.splice(idx, 1);
      if (!removed) {
        return fail(state, `Item not found in stash: ${cmd.itemId}`);
      }
      const sellCredits = getItemSellPrice(removed, next.hideout);
      next.credits += sellCredits;
      next.traderRep = Math.max(0, Math.trunc(next.traderRep ?? 0) + Math.floor(sellCredits / 200));
      return succeed(next);
    }

    case 'CLINIC_HEAL': {
      const next = cloneCampaignState(state);
      let targets: OperatorRosterEntry[];
      if (cmd.fullSquad || !cmd.operatorId) {
        targets = next.roster.filter((op) => getClinicHealCost(op, next.hideout) > 0);
      } else {
        const op = findOperator(next, cmd.operatorId);
        if (!op) {
          return fail(state, `Operator not found: ${cmd.operatorId}`);
        }
        targets = getClinicHealCost(op, next.hideout) > 0 ? [op] : [];
      }

      const totalCost = targets.reduce((sum, op) => sum + getClinicHealCost(op, next.hideout), 0);
      if (totalCost === 0) {
        return succeed(state);
      }
      if (next.credits < totalCost) {
        return fail(state, 'Insufficient credits for clinic treatment');
      }

      next.credits -= totalCost;
      for (const op of targets) {
        for (const zone of LIMB_ZONES) {
          const limb = op.limbs[zone];
          limb.hp = limb.maxHp;
          limb.bleeding = false;
          limb.fractured = false;
          limb.blacked = false;
        }
        op.analgesiaTurns = 0;
      }

      return succeed(next);
    }

    case 'CLAIM_CONTRACT': {
      const next = cloneCampaignState(state);
      const board = getCampaignContracts(next).map((c) => ({ ...c }));
      let targetIdx = -1;
      if (cmd.contractId) {
        targetIdx = board.findIndex((c) => c.id === cmd.contractId);
        if (targetIdx === -1) {
          return fail(state, `Contract not found: ${cmd.contractId}`);
        }
      } else {
        targetIdx = board.findIndex((c) => c.id === next.contract.id && c.active && c.completed && !c.claimed);
        if (targetIdx === -1) {
          targetIdx = board.findIndex((c) => c.active && c.completed && !c.claimed);
        }
        if (targetIdx === -1) {
          targetIdx = 0;
        }
      }

      const target = board[targetIdx]!;
      if (!target.active) {
        return fail(state, 'No active contract to claim');
      }
      if (!target.completed) {
        return fail(state, 'Contract objective is not yet completed');
      }
      if (target.claimed) {
        return fail(state, 'Contract reward has already been claimed');
      }

      const mods = getHideoutModifiers(next.hideout);
      const boostedCredits = Math.floor(
        (Math.trunc(target.rewardCredits) * (10000 + mods.contractCreditBonusBp)) / 10000
      );
      const baseRep = Math.trunc(target.rewardRep ?? 120);
      const boostedRep = Math.floor((baseRep * (10000 + mods.repBonusBp)) / 10000);

      next.credits += boostedCredits;
      next.traderRep = Math.max(0, Math.trunc(next.traderRep ?? 0) + boostedRep);
      const rewardItem = createItemInstance(target.rewardItemDefId, next.nextItemSeq);
      next.nextItemSeq++;
      next.stash.push(rewardItem);

      let nextSeq = Math.max(
        Math.trunc(next.nextContractSeq ?? 1),
        parseContractIndex(target.id) + 1,
        ...board.map((c) => parseContractIndex(c.id) + 1)
      );
      const otherSigs = new Set(
        board
          .filter((_, idx) => idx !== targetIdx)
          .map((c: ContractState) => `${c.objectiveKind ?? 'recover_item'}:${c.zoneId ?? 'any'}`)
      );
      let replacement = createInitialContract(nextSeq);
      nextSeq++;
      for (let tries = 0; tries < 6; tries++) {
        const repSig = `${replacement.objectiveKind ?? 'recover_item'}:${replacement.zoneId ?? 'any'}`;
        if (!otherSigs.has(repSig)) break;
        replacement = createInitialContract(nextSeq);
        nextSeq++;
      }
      board[targetIdx] = replacement;
      next.contracts = board;
      next.nextContractSeq = nextSeq;
      next.contract = { ...board[0]! };

      return succeed(next);
    }

    case 'UPGRADE_HIDEOUT': {
      const def = getHideoutStationDef(cmd.stationId);
      if (!def) {
        return fail(state, `Unknown hideout station: ${String(cmd.stationId)}`);
      }
      const next = cloneCampaignState(state);
      next.hideout = sanitizeHideoutState(next.hideout);
      const quote = getHideoutUpgradeQuote(next, cmd.stationId);
      if (quote.nextLevel === null) {
        return fail(state, `${def.name} is already at max level (${quote.maxLevel}).`);
      }

      let cost = quote.baseCredits;
      let salvageIdx = -1;
      if (cmd.useSalvage && quote.salvageDefId) {
        salvageIdx = next.stash.findIndex((i) => i.defId === quote.salvageDefId);
        if (salvageIdx === -1) {
          const salvageDef = getItemDef(quote.salvageDefId);
          return fail(state, `Missing salvage item in stash: ${salvageDef?.shortName ?? quote.salvageDefId}.`);
        }
        cost = quote.discountedCredits;
      }

      if (next.credits < cost) {
        return fail(state, `Insufficient credits for ${def.name} Lv ${quote.nextLevel} (need ${cost} ₽).`);
      }

      if (salvageIdx !== -1) {
        const salvageItem = next.stash[salvageIdx]!;
        const qty = Math.max(1, Math.trunc(salvageItem.quantity ?? 1));
        if (qty > 1) {
          salvageItem.quantity = qty - 1;
        } else {
          next.stash.splice(salvageIdx, 1);
        }
      }

      next.credits -= cost;
      next.hideout[cmd.stationId] = quote.nextLevel;
      return succeed(next);
    }

    case 'CRAFT_ITEM': {
      const recipe = getWorkbenchRecipe(cmd.recipeId);
      if (!recipe) {
        return fail(state, `Unknown crafting recipe: ${cmd.recipeId}`);
      }
      const next = cloneCampaignState(state);
      next.hideout = sanitizeHideoutState(next.hideout);
      if (next.hideout.workbench < recipe.requiredWorkbenchLevel) {
        return fail(state, `Requires Workbench Lv ${recipe.requiredWorkbenchLevel}.`);
      }
      const creditCost = getWorkbenchRecipeCreditCost(recipe, next.hideout);
      if (next.credits < creditCost) {
        return fail(state, `Insufficient credits to craft ${recipe.name} (need ${creditCost} ₽).`);
      }

      // Verify all stash inputs exist before consuming any.
      for (const inp of recipe.inputs) {
        const inpDef = getItemDef(inp.defId);
        if (!inpDef) {
          return fail(state, `Unknown recipe input: ${inp.defId}`);
        }
        if (inpDef.category === 'ammo') {
          const available = next.stash
            .filter((i) => i.defId === inp.defId)
            .reduce((sum, i) => sum + Math.max(0, Math.trunc(i.quantity ?? 0)), 0);
          if (available < inp.quantity) {
            return fail(state, `Need ${inp.quantity}× ${inpDef.shortName} in stash (have ${available}).`);
          }
        } else {
          const available = next.stash.filter((i) => i.defId === inp.defId).length;
          if (available < inp.quantity) {
            return fail(state, `Need ${inp.quantity}× ${inpDef.shortName} in stash (have ${available}).`);
          }
        }
      }

      // Consume inputs and credits.
      for (const inp of recipe.inputs) {
        const inpDef = getItemDef(inp.defId)!;
        if (inpDef.category === 'ammo') {
          consumeAmmoFromStacks(next.stash, inp.defId, inp.quantity);
        } else {
          let remaining = inp.quantity;
          for (let i = next.stash.length - 1; i >= 0 && remaining > 0; i--) {
            if (next.stash[i]!.defId === inp.defId) {
              next.stash.splice(i, 1);
              remaining--;
            }
          }
        }
      }
      next.credits -= creditCost;

      const outDef = getItemDef(recipe.outputDefId);
      if (outDef?.category === 'ammo') {
        next.nextItemSeq = addAmmoToStacks(
          next.stash,
          recipe.outputDefId,
          recipe.outputQuantity,
          next.nextItemSeq
        );
      } else {
        for (let i = 0; i < recipe.outputQuantity; i++) {
          next.stash.push(createItemInstance(recipe.outputDefId, next.nextItemSeq));
          next.nextItemSeq++;
        }
      }
      return succeed(next);
    }

    case 'INSURE_ITEM': {
      if (!INSURABLE_SLOTS.includes(cmd.slot)) {
        return fail(state, `Slot is not insurable: ${String(cmd.slot)}`);
      }
      const next = cloneCampaignState(state);
      const op = findOperator(next, cmd.operatorId);
      if (!op) {
        return fail(state, `Operator not found: ${cmd.operatorId}`);
      }
      const item = op.loadout[cmd.slot];
      if (!item) {
        return fail(state, `No item equipped in ${cmd.slot} slot.`);
      }
      if (item.insured === true) {
        return fail(state, 'Item is already insured.');
      }
      const cost = getItemInsuranceCost(item, next.hideout);
      if (next.credits < cost) {
        return fail(state, `Insufficient credits for insurance (need ${cost} ₽).`);
      }
      next.credits -= cost;
      item.insured = true;
      return succeed(next);
    }

    case 'INSURE_SQUAD': {
      const next = cloneCampaignState(state);
      const targets = cmd.operatorId
        ? (() => {
            const op = findOperator(next, cmd.operatorId);
            return op ? [op] : null;
          })()
        : next.roster;
      if (!targets) {
        return fail(state, `Operator not found: ${String(cmd.operatorId)}`);
      }
      const totalCost = cmd.operatorId
        ? getOperatorInsuranceCost(targets[0]!, next.hideout)
        : getSquadInsuranceCost(next);
      if (totalCost <= 0) {
        return fail(state, 'All equipped gear is already insured.');
      }
      if (next.credits < totalCost) {
        return fail(state, `Insufficient credits for gear insurance (need ${totalCost} ₽).`);
      }
      next.credits -= totalCost;
      for (const op of targets) {
        for (const slot of INSURABLE_SLOTS) {
          const item = op.loadout[slot];
          if (item && item.insured !== true) {
            item.insured = true;
          }
        }
      }
      return succeed(next);
    }

    case 'SELECT_PERK': {
      const targetOp = state.roster.find((entry) => entry.id === cmd.operatorId);
      if (!targetOp) {
        return fail(state, `Operator not found: ${cmd.operatorId}`);
      }
      const perkDef = getPerkDef(cmd.perkId);
      if (!perkDef) {
        return fail(state, `Unknown perk: ${cmd.perkId}`);
      }
      if (targetOp.level < perkDef.unlockLevel) {
        return fail(
          state,
          `${perkDef.name} requires level ${perkDef.unlockLevel} (operator is level ${targetOp.level}).`
        );
      }
      const currentPerks = sanitizePerks(targetOp.level, targetOp.perks);
      if (currentPerks.some((id) => getPerkDef(id)?.tier === perkDef.tier)) {
        return fail(state, `Tier ${perkDef.tier} perk already selected for ${targetOp.name}.`);
      }

      const next = cloneCampaignState(state);
      const op = next.roster.find((entry) => entry.id === cmd.operatorId);
      if (!op) {
        return fail(state, `Operator not found: ${cmd.operatorId}`);
      }
      op.perks = sanitizePerks(op.level, [...currentPerks, perkDef.id]);

      if (perkDef.thoraxHpBonus > 0 || perkDef.otherLimbHpBonus > 0) {
        for (const zone of LIMB_ZONES) {
          const delta = zone === 'THORAX' ? perkDef.thoraxHpBonus : perkDef.otherLimbHpBonus;
          if (delta <= 0) continue;
          const limb = op.limbs[zone];
          limb.maxHp += delta;
          if (!limb.blacked && limb.hp > 0) {
            limb.hp = Math.min(limb.maxHp, limb.hp + delta);
          }
        }
      }

      return succeed(next);
    }

    case 'SET_RAID_ZONE': {
      if (cmd.zoneId !== 'depot' && cmd.zoneId !== 'clinic' && cmd.zoneId !== 'bunker') {
        return fail(state, `Unknown raid zone: ${String(cmd.zoneId)}`);
      }
      const next = cloneCampaignState(state);
      next.selectedZoneId = cmd.zoneId;
      return succeed(next);
    }

    case 'REPAIR_ARMOR': {
      const next = cloneCampaignState(state);
      const restoreItem = (item: ItemInstance | null | undefined): void => {
        if (!item) return;
        const armorDef = getArmorDef(item.defId);
        if (!armorDef) return;
        const maxDur = Math.max(1, Math.trunc(item.maxDurability ?? armorDef.maxDurability));
        item.maxDurability = maxDur;
        item.durability = maxDur;
      };

      if (cmd.fullSquad) {
        const totalCost = getSquadArmorRepairCost(next);
        if (totalCost <= 0) {
          return fail(state, 'All equipped armor is at full durability.');
        }
        if (next.credits < totalCost) {
          return fail(state, 'Insufficient credits for armor repair.');
        }
        next.credits -= totalCost;
        for (const op of next.roster) {
          restoreItem(op.loadout.vest);
          restoreItem(op.loadout.helmet);
        }
        return succeed(next);
      }

      if (cmd.itemId) {
        let targetItem: ItemInstance | undefined;
        const stashHit = next.stash.find((item) => item.id === cmd.itemId);
        if (stashHit) {
          targetItem = stashHit;
        } else {
          const opsToCheck = cmd.operatorId
            ? next.roster.filter((op) => op.id === cmd.operatorId)
            : next.roster;
          for (const op of opsToCheck) {
            if (op.loadout.vest?.id === cmd.itemId) {
              targetItem = op.loadout.vest;
              break;
            }
            if (op.loadout.helmet?.id === cmd.itemId) {
              targetItem = op.loadout.helmet;
              break;
            }
          }
        }
        if (!targetItem) {
          return fail(state, `Armor item not found: ${cmd.itemId}`);
        }
        if (!getArmorDef(targetItem.defId)) {
          return fail(state, `Item ${cmd.itemId} is not repairable armor.`);
        }
        const cost = getArmorRepairCost(targetItem, next.hideout);
        if (cost <= 0) {
          return fail(state, 'Armor is already at full durability.');
        }
        if (next.credits < cost) {
          return fail(state, 'Insufficient credits for armor repair.');
        }
        next.credits -= cost;
        restoreItem(targetItem);
        return succeed(next);
      }

      if (cmd.operatorId) {
        const op = findOperator(next, cmd.operatorId);
        if (!op) {
          return fail(state, `Operator not found: ${cmd.operatorId}`);
        }
        const cost = getOperatorArmorRepairCost(op, next.hideout);
        if (cost <= 0) {
          return fail(state, `${op.name}'s equipped armor is already at full durability.`);
        }
        if (next.credits < cost) {
          return fail(state, 'Insufficient credits for armor repair.');
        }
        next.credits -= cost;
        restoreItem(op.loadout.vest);
        restoreItem(op.loadout.helmet);
        return succeed(next);
      }

      return fail(state, 'Specify an armor item, operator, or fullSquad to repair.');
    }

    case 'EMERGENCY_GRANT': {
      if (!isEmergencyGrantEligible(state)) {
        return fail(state, 'Campaign is not eligible for an emergency grant');
      }

      const next = cloneCampaignState(state);
      const ammoCounts = countTotalAmmoByDefId(next);

      for (const op of next.roster) {
        for (const zone of LIMB_ZONES) {
          const limb = op.limbs[zone];
          const minHp = Math.ceil((limb.maxHp * EMERGENCY_HP_RATIO_BP) / 10000);
          if (limb.hp < minHp) {
            limb.hp = minHp;
          }
          limb.bleeding = false;
          limb.fractured = false;
          limb.blacked = false;
        }
        op.analgesiaTurns = 0;

        if (!op.loadout.weapon) {
          grantEmergencyWeaponKit(next, op);
        } else if (!hasAnyUsableAmmoForWeapon(ammoCounts, op.loadout.weapon.defId)) {
          const weaponDef = getWeaponDef(op.loadout.weapon.defId);
          const magDefId = weaponDef?.compatibleMagDefIds[0];
          const magDef = magDefId ? getMagDef(magDefId) : undefined;
          const fallbackAmmo = weaponDef
            ? (next.traderOffers.find((offer) => {
                if (offer.category !== 'ammo') return false;
                const g = getAmmoDef(offer.defId)?.grade;
                return (
                  (g === 'fmj' || g === 'buckshot') &&
                  isAmmoCompatibleWithWeapon(offer.defId, weaponDef.id)
                );
              })?.defId ?? undefined)
            : undefined;
          if (weaponDef && fallbackAmmo && magDef) {
            op.activeAmmoDefId = fallbackAmmo;
            const mag1 = createItemInstance(magDef.id, next.nextItemSeq, {
              loadedAmmoDefId: fallbackAmmo,
              loadedCount: magDef.capacity,
            });
            next.nextItemSeq++;
            const mag2 = createItemInstance(magDef.id, next.nextItemSeq, {
              loadedAmmoDefId: fallbackAmmo,
              loadedCount: magDef.capacity,
            });
            next.nextItemSeq++;
            op.loadout.rigMags.push(mag1, mag2);
            op.activeMagItemId = mag1.id;
            ammoCounts[fallbackAmmo] = (ammoCounts[fallbackAmmo] ?? 0) + magDef.capacity * 2;
          }
        }
      }

      return succeed(next);
    }
  }
}
