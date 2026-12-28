import { BASE_OPERATOR_LIMBS, getLevelBonuses, getLevelFromXp } from '../data/roles';
import type { CampaignState, RaidSummary } from '../types/campaign';
import type { EntityId, ItemDefId, ItemInstanceId } from '../types/common';
import type { ItemInstance } from '../types/items';
import type { LimbState, LimbZone, Loadout, OperatorState } from '../types/unit';
import { cloneCampaignState, cloneItemInstance, cloneLimbs, cloneLoadout } from './factory';

export const KIA_COMBAT_XP_KEEP_BP = 2500;
export const INJURED_RETURN_HEAD_HP = 10;
export const INJURED_RETURN_THORAX_HP = 25;
export const INJURED_RETURN_ARMS_HP = 20;
export const INJURED_RETURN_LEGS_HP = 20;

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
  }

  return { ids, nextSeq };
}

function createInjuredReturnLimbs(thoraxMaxHp: number): Record<LimbZone, LimbState> {
  return {
    HEAD: {
      hp: Math.min(INJURED_RETURN_HEAD_HP, BASE_OPERATOR_LIMBS.HEAD),
      maxHp: BASE_OPERATOR_LIMBS.HEAD,
      bleeding: false,
      fractured: false,
      blacked: false,
    },
    THORAX: {
      hp: Math.min(INJURED_RETURN_THORAX_HP, thoraxMaxHp),
      maxHp: thoraxMaxHp,
      bleeding: false,
      fractured: false,
      blacked: false,
    },
    ARMS: {
      hp: Math.min(INJURED_RETURN_ARMS_HP, BASE_OPERATOR_LIMBS.ARMS),
      maxHp: BASE_OPERATOR_LIMBS.ARMS,
      bleeding: false,
      fractured: true,
      blacked: false,
    },
    LEGS: {
      hp: Math.min(INJURED_RETURN_LEGS_HP, BASE_OPERATOR_LIMBS.LEGS),
      maxHp: BASE_OPERATOR_LIMBS.LEGS,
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

      const newThoraxBonus = getLevelBonuses(op.level).thoraxHpBonus;
      const expectedThoraxMax = BASE_OPERATOR_LIMBS.THORAX + newThoraxBonus;

      if (returned?.limbs) {
        op.limbs = cloneLimbs(returned.limbs);
      }
      if (op.limbs.THORAX.maxHp < expectedThoraxMax) {
        const appliedDelta = expectedThoraxMax - op.limbs.THORAX.maxHp;
        op.limbs.THORAX.maxHp = expectedThoraxMax;
        if (!op.limbs.THORAX.blacked && op.limbs.THORAX.hp > 0) {
          op.limbs.THORAX.hp = Math.min(expectedThoraxMax, op.limbs.THORAX.hp + appliedDelta);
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

      const newThoraxMax = BASE_OPERATOR_LIMBS.THORAX + getLevelBonuses(op.level).thoraxHpBonus;
      op.limbs = createInjuredReturnLimbs(newThoraxMax);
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

  const extractedTargetItem =
    next.contract.active &&
    !next.contract.claimed &&
    summary.extractedLoot.some((item) => item.defId === next.contract.targetItemDefId);

  if (summary.contractCompleted || extractedTargetItem) {
    next.contract.completed = true;
  }

  next.raidHistory.push(cloneSummary(summary));
  next.nextRaidSeq = Math.trunc(campaign.nextRaidSeq) + 1;
  // Preserve next.raidSeed so the player can toggle reload modes and replay the exact same seed.

  return next;
}
