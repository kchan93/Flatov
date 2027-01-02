import {
  INSURABLE_SLOTS,
  getHideoutModifiers,
} from '../data/hideout';
import { sanitizePerks } from '../data/perks';
import { getLevelFromXp, getOperatorLimbMaxHp } from '../data/roles';
import type { CampaignState, ContractState, RaidSummary } from '../types/campaign';
import type { EntityId, ItemDefId, ItemInstanceId } from '../types/common';
import type { ItemInstance } from '../types/items';
import { LIMB_ZONES } from '../types/unit';
import type { LimbState, LimbZone, Loadout, OperatorState } from '../types/unit';
import {
  cloneCampaignState,
  cloneItemInstance,
  cloneLimbs,
  cloneLoadout,
  getCampaignContracts,
} from './factory';

export const KIA_COMBAT_XP_KEEP_BP = 2500;
export const INJURED_RETURN_HEAD_HP = 10;
export const INJURED_RETURN_THORAX_HP = 25;
export const INJURED_RETURN_ARMS_HP = 20;
export const INJURED_RETURN_LEGS_HP = 20;

export function evaluateContractCompletion(
  contract: Pick<ContractState, 'objectiveKind' | 'targetItemDefId' | 'targetCount' | 'zoneId'>,
  summary: RaidSummary
): boolean {
  if (summary.extractedOperatorCount <= 0) {
    return false;
  }
  if (contract.zoneId && summary.zoneId && contract.zoneId !== summary.zoneId) {
    return false;
  }
  const kind = contract.objectiveKind ?? 'recover_item';
  switch (kind) {
    case 'recover_item':
      return summary.extractedLoot.some((item) => item.defId === contract.targetItemDefId);
    case 'eliminate_boss':
      return summary.bossKilled;
    case 'eliminate_enemies': {
      const target = Math.max(1, Math.trunc(contract.targetCount ?? 5));
      const totalKills = summary.operatorOutcomes.reduce(
        (sum, outcome) => sum + Math.max(0, Math.trunc(outcome.kills)),
        0
      );
      return totalKills >= target;
    }
    case 'power_extract':
      return summary.powerActivated;
  }
}

export interface ReturnedOperatorSnapshot {
  id: EntityId;
  limbs?: Record<LimbZone, LimbState>;
  analgesiaTurns?: number;
  loadout?: Loadout;
  activeAmmoDefId?: ItemDefId;
  activeMagItemId?: ItemInstanceId;
  pendingRaidXp?: number;
  pendingCombatXp?: number;
}

export interface ApplyRaidResultOptions {
  /** Optional post-raid operator snapshots (e.g., from final RaidState.operators). */
  returnedOperators?: readonly (OperatorState | ReturnedOperatorSnapshot)[];
  /** Optional final RaidState.nextItemSeq so campaign item IDs remain globally unique. */
  nextItemSeq?: number;
}

function advanceSeqFromItemId(id: string, currentSeq: number): number {
  const match = /^item_(\d+)$/.exec(id);
  if (!match) {
    return currentSeq;
  }
  const parsed = Number(match[1]);
  if (!Number.isFinite(parsed)) {
    return currentSeq;
  }
  return Math.max(currentSeq, Math.trunc(parsed) + 1);
}

function collectUsedItemIds(campaign: CampaignState): { ids: Set<string>; nextSeq: number } {
  const ids = new Set<string>();
  let nextSeq = campaign.nextItemSeq;

  const track = (item: ItemInstance | null | undefined): void => {
    if (!item) {
      return;
    }
    ids.add(item.id);
    nextSeq = advanceSeqFromItemId(item.id, nextSeq);
    if (item.attachedMods?.muzzle) {
      track(item.attachedMods.muzzle);
    }
    if (item.attachedMods?.optic) {
      track(item.attachedMods.optic);
    }
    if (item.attachedMods?.underbarrel) {
      track(item.attachedMods.underbarrel);
    }
    if (item.attachedMods?.stock) {
      track(item.attachedMods.stock);
    }
    if (item.attachedMods?.magazine) {
      track(item.attachedMods.magazine);
    }
  };

  for (const item of campaign.stash) {
    track(item);
  }
  for (const op of campaign.roster) {
    track(op.loadout.weapon);
    track(op.loadout.helmet);
    track(op.loadout.vest);
    track(op.loadout.rig);
    track(op.loadout.backpack);
    for (const item of op.loadout.meds) {
      track(item);
    }
    for (const item of op.loadout.ammoPool) {
      track(item);
    }
    for (const item of op.loadout.rigMags) {
      track(item);
    }
    for (const item of op.loadout.throwables ?? []) {
      track(item);
    }
    for (const item of op.loadout.keys ?? []) {
      track(item);
    }
  }

  return { ids, nextSeq };
}

function createInjuredReturnLimbs(maxHps: Record<LimbZone, number>): Record<LimbZone, LimbState> {
  return {
    HEAD: {
      hp: Math.min(INJURED_RETURN_HEAD_HP, maxHps.HEAD),
      maxHp: maxHps.HEAD,
      bleeding: false,
      fractured: false,
      blacked: false,
    },
    THORAX: {
      hp: Math.min(INJURED_RETURN_THORAX_HP, maxHps.THORAX),
      maxHp: maxHps.THORAX,
      bleeding: false,
      fractured: false,
      blacked: false,
    },
    ARMS: {
      hp: Math.min(INJURED_RETURN_ARMS_HP, maxHps.ARMS),
      maxHp: maxHps.ARMS,
      bleeding: false,
      fractured: true,
      blacked: false,
    },
    LEGS: {
      hp: Math.min(INJURED_RETURN_LEGS_HP, maxHps.LEGS),
      maxHp: maxHps.LEGS,
      bleeding: false,
      fractured: true,
      blacked: false,
    },
  };
}

function cloneSummary(summary: RaidSummary): RaidSummary {
  return {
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
  };
}

/**
 * Applies a completed RaidSummary back into CampaignState without operator permadeath.
 * Leaves `campaign.raidSeed` unchanged so the player can toggle reload modes and replay
 * the exact same raid seed immediately.
 */
export function applyRaidResult(
  campaign: CampaignState,
  summary: RaidSummary,
  options?: ApplyRaidResultOptions
): CampaignState {
  const next = cloneCampaignState(campaign);
  const hideoutMods = getHideoutModifiers(next.hideout);
  const preRaidInsuredByOp = new Map<EntityId, ItemInstance[]>();
  for (const op of campaign.roster) {
    const insuredList: ItemInstance[] = [];
    for (const slot of INSURABLE_SLOTS) {
      const item = op.loadout[slot];
      if (item?.insured === true) {
        insuredList.push(cloneItemInstance(item));
      }
    }
    if (insuredList.length > 0) {
      preRaidInsuredByOp.set(op.id, insuredList);
    }
  }

  const returnedById = new Map<EntityId, OperatorState | ReturnedOperatorSnapshot>();
  if (options?.returnedOperators) {
    for (const snap of options.returnedOperators) {
      returnedById.set(snap.id, snap);
    }
  }

  for (const outcome of summary.operatorOutcomes) {
    const op = next.roster.find((entry) => entry.id === outcome.operatorId);
    if (!op) {
      continue;
    }

    const returned = returnedById.get(op.id);
    const oldLevel = op.level;

    if (outcome.status === 'EXTRACTED') {
      const rawGainedXp =
        returned?.pendingRaidXp !== undefined && returned.pendingRaidXp > 0
          ? Math.trunc(returned.pendingRaidXp)
          : Math.max(0, Math.trunc(outcome.xpKept > 0 ? outcome.xpKept : outcome.xpEarned));
      const gainedXp = Math.floor((rawGainedXp * (10000 + hideoutMods.extractedXpBonusBp)) / 10000);

      op.xp += gainedXp;
      op.level = Math.max(oldLevel, getLevelFromXp(op.xp));
      op.perks = sanitizePerks(op.level, op.perks);

      const expectedMax = getOperatorLimbMaxHp(op.level, op.perks);

      if (returned?.limbs) {
        op.limbs = cloneLimbs(returned.limbs);
      }
      for (const zone of LIMB_ZONES) {
        const limb = op.limbs[zone];
        if (limb.maxHp < expectedMax[zone]) {
          const appliedDelta = expectedMax[zone] - limb.maxHp;
          limb.maxHp = expectedMax[zone];
          if (!limb.blacked && limb.hp > 0) {
            limb.hp = Math.min(expectedMax[zone], limb.hp + appliedDelta);
          }
        }
        if (hideoutMods.postRaidHpRecoveryBp > 0 && !limb.blacked && limb.hp < limb.maxHp) {
          const heal = Math.ceil(((limb.maxHp - limb.hp) * hideoutMods.postRaidHpRecoveryBp) / 10000);
          limb.hp = Math.min(limb.maxHp, limb.hp + heal);
        }
        if (hideoutMods.postRaidCureBleed) {
          limb.bleeding = false;
        }
        if (hideoutMods.postRaidCureFracture) {
          limb.fractured = false;
        }
      }

      if (returned) {
        if (returned.analgesiaTurns !== undefined) {
          op.analgesiaTurns = Math.max(0, Math.trunc(returned.analgesiaTurns));
        }
        if (returned.loadout) {
          op.loadout = cloneLoadout(returned.loadout);
        }
        if (returned.activeAmmoDefId !== undefined) {
          op.activeAmmoDefId = returned.activeAmmoDefId;
        } else if (returned.loadout) {
          delete op.activeAmmoDefId;
        }
        if (returned.activeMagItemId !== undefined) {
          op.activeMagItemId = returned.activeMagItemId;
        } else if (returned.loadout) {
          delete op.activeMagItemId;
        }
      }
    } else {
      // KIA / MIA: no permadeath; keep 25% of pending combat XP, never lose earned levels.
      const gainedXp =
        returned?.pendingCombatXp !== undefined && returned.pendingCombatXp > 0
          ? Math.floor((Math.trunc(returned.pendingCombatXp) * KIA_COMBAT_XP_KEEP_BP) / 10000)
          : Math.max(0, Math.trunc(outcome.xpKept));

      op.xp += gainedXp;
      op.level = Math.max(oldLevel, getLevelFromXp(op.xp));
      op.perks = sanitizePerks(op.level, op.perks);

      const expectedMax = getOperatorLimbMaxHp(op.level, op.perks);
      op.limbs = createInjuredReturnLimbs(expectedMax);
      op.analgesiaTurns = 0;
      op.loadout = {
        weapon: null,
        helmet: null,
        vest: null,
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
        throwables: [],
        keys: [],
      };
      delete op.activeAmmoDefId;
      delete op.activeMagItemId;
    }
  }

  // Synchronize nextItemSeq before appending extracted loot so all IDs stay globally unique.
  const tracked = collectUsedItemIds(next);
  let nextItemSeq = Math.max(tracked.nextSeq, Math.trunc(options?.nextItemSeq ?? 0));

  for (const rawLoot of summary.extractedLoot) {
    const loot = cloneItemInstance(rawLoot);
    delete loot.carrierOperatorId;
    nextItemSeq = advanceSeqFromItemId(loot.id, nextItemSeq);
    if (tracked.ids.has(loot.id)) {
      loot.id = `item_${nextItemSeq}`;
      nextItemSeq++;
    }
    tracked.ids.add(loot.id);
    next.stash.push(loot);
  }

  // Recover insured gear lost by KIA/MIA operators (without duplicating items looted & extracted by squadmates).
  const insuredCandidates: ItemInstance[] = [];
  if (summary.insuredRecoveredItems) {
    for (const item of summary.insuredRecoveredItems) {
      insuredCandidates.push(item);
    }
  }
  for (const outcome of summary.operatorOutcomes) {
    if (outcome.status === 'EXTRACTED') continue;
    const preInsured = preRaidInsuredByOp.get(outcome.operatorId);
    if (preInsured) {
      for (const item of preInsured) {
        insuredCandidates.push(item);
      }
    }
  }

  const recoveredForSummary: ItemInstance[] = [];
  const recoveredIds = new Set<ItemInstanceId>();
  for (const rawItem of insuredCandidates) {
    if (tracked.ids.has(rawItem.id) || recoveredIds.has(rawItem.id)) {
      continue;
    }
    const recovered = cloneItemInstance(rawItem);
    delete recovered.insured;
    delete recovered.carrierOperatorId;
    nextItemSeq = advanceSeqFromItemId(recovered.id, nextItemSeq);
    tracked.ids.add(recovered.id);
    recoveredIds.add(recovered.id);
    next.stash.push(recovered);
    recoveredForSummary.push(cloneItemInstance(recovered));
  }

  next.nextItemSeq = nextItemSeq;
  next.credits = Math.max(0, Math.trunc(next.credits) + Math.trunc(summary.creditDelta));

  // Evaluate every contract on the board simultaneously.
  const board = getCampaignContracts(next).map((c) => ({ ...c }));
  const completedContractIds: string[] = [];
  for (const c of board) {
    if (!c.active || c.claimed) {
      continue;
    }
    const met = evaluateContractCompletion(c, summary);
    if (met || (summary.contractCompleted && c.id === next.contract.id)) {
      c.completed = true;
      completedContractIds.push(c.id);
    }
  }
  next.contracts = board;
  if (board[0]) {
    next.contract = { ...board[0] };
  }

  // Award Trader Reputation on extraction.
  let repEarned = 0;
  if (summary.extractedOperatorCount > 0) {
    const baseRep = summary.zoneId === 'bunker' ? 60 : summary.zoneId === 'clinic' ? 40 : 25;
    repEarned = Math.floor((baseRep * (10000 + hideoutMods.repBonusBp)) / 10000);
    next.traderRep = Math.max(0, Math.trunc(next.traderRep ?? 0) + repEarned);
  }

  const historySummary = cloneSummary(summary);
  if (recoveredForSummary.length > 0) {
    historySummary.insuredRecoveredItems = recoveredForSummary;
  }
  if (completedContractIds.length > 0) {
    historySummary.completedContractIds = completedContractIds;
  }
  if (repEarned > 0) {
    historySummary.repEarned = repEarned;
  }
  if (completedContractIds.length > 0) {
    historySummary.contractCompleted = true;
  }

  next.raidHistory.push(historySummary);
  next.nextRaidSeq = Math.trunc(campaign.nextRaidSeq) + 1;
  // Preserve next.raidSeed so the player can toggle reload modes and replay the exact same seed.

  return next;
}
