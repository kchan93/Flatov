import { sanitizePerks } from '../data/perks';
import { getLevelFromXp, getOperatorLimbMaxHp } from '../data/roles';
import type { CampaignState, ContractState, RaidSummary } from '../types/campaign';
import type { EntityId, ItemDefId, ItemInstanceId } from '../types/common';
import type { ItemInstance } from '../types/items';
import { LIMB_ZONES } from '../types/unit';
import type { LimbState, LimbZone, Loadout, OperatorState } from '../types/unit';
import { cloneCampaignState, cloneItemInstance, cloneLimbs, cloneLoadout } from './factory';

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
  poolLoadedAmmoDefId?: ItemDefId;
  poolLoadedCount?: number;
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
      const gainedXp =
        returned?.pendingRaidXp !== undefined && returned.pendingRaidXp > 0
          ? Math.trunc(returned.pendingRaidXp)
          : Math.max(0, Math.trunc(outcome.xpKept > 0 ? outcome.xpKept : outcome.xpEarned));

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
        if (returned.poolLoadedAmmoDefId !== undefined) {
          op.poolLoadedAmmoDefId = returned.poolLoadedAmmoDefId;
        } else if (returned.loadout) {
          delete op.poolLoadedAmmoDefId;
        }
        if (returned.poolLoadedCount !== undefined) {
          op.poolLoadedCount = Math.max(0, Math.trunc(returned.poolLoadedCount));
        } else if (returned.loadout) {
          op.poolLoadedCount = 0;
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
      };
      delete op.activeAmmoDefId;
      delete op.activeMagItemId;
      delete op.poolLoadedAmmoDefId;
      op.poolLoadedCount = 0;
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

  next.nextItemSeq = nextItemSeq;
  next.credits = Math.max(0, Math.trunc(next.credits) + Math.trunc(summary.creditDelta));

  const objectiveMet =
    next.contract.active &&
    !next.contract.claimed &&
    evaluateContractCompletion(next.contract, summary);

  if (summary.contractCompleted || objectiveMet) {
    next.contract.completed = true;
  }

  next.raidHistory.push(cloneSummary(summary));
  next.nextRaidSeq = Math.trunc(campaign.nextRaidSeq) + 1;
  // Preserve next.raidSeed so the player can toggle reload modes and replay the exact same seed.

  return next;
}
