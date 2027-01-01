import {
  CAMPAIGN_VERSION,
  cloneLimbs,
  cloneLoadout,
  createInitialContract,
  createInitialTraderOffers,
} from '../campaign/factory';
import type { CampaignState, OperatorRosterEntry } from '../types/campaign';
import type { ItemInstance } from '../types/items';
import type { RaidCommand, RaidState } from '../types/raid';
import type { RaidReplayLog, ReplayVerificationResult } from '../types/replay';
import { createInitialRaidState } from './factory';
import { hashRaidState } from './hash';
import { stepRaid } from './reducer';

export const REPLAY_LOG_VERSION = 1;

export interface SerializedRaidReplayLog extends RaidReplayLog {
  initialItemSeq?: number;
  initialRaidSeq?: number;
}

function countItemTree(item: ItemInstance | null | undefined): number {
  if (!item) {
    return 0;
  }
  let count = 1;
  if (item.attachedMods?.muzzle) {
    count += countItemTree(item.attachedMods.muzzle);
  }
  if (item.attachedMods?.optic) {
    count += countItemTree(item.attachedMods.optic);
  }
  if (item.attachedMods?.underbarrel) {
    count += countItemTree(item.attachedMods.underbarrel);
  }
  if (item.attachedMods?.magazine) {
    count += countItemTree(item.attachedMods.magazine);
  }
  return count;
}

function inferInitialItemSeq(initialState: RaidState): number {
  let generatedCount = 0;
  for (const enemy of initialState.enemies) {
    generatedCount += countItemTree(enemy.loadout.weapon);
    generatedCount += countItemTree(enemy.loadout.helmet);
    generatedCount += countItemTree(enemy.loadout.vest);
    generatedCount += countItemTree(enemy.loadout.rig);
    generatedCount += countItemTree(enemy.loadout.backpack);
    for (const m of enemy.loadout.meds) generatedCount += countItemTree(m);
    for (const a of enemy.loadout.ammoPool) generatedCount += countItemTree(a);
    for (const mag of enemy.loadout.rigMags) generatedCount += countItemTree(mag);
    for (const thr of enemy.loadout.throwables ?? []) generatedCount += countItemTree(thr);
  }
  for (const container of initialState.containers) {
    for (const item of container.items) {
      generatedCount += countItemTree(item);
    }
  }
  return Math.max(1, Math.trunc(initialState.nextItemSeq) - generatedCount);
}

function inferInitialRaidSeq(raidId: string): number {
  const match = /^raid_(\d+)_/.exec(raidId);
  if (!match) {
    return 1;
  }
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.trunc(parsed) : 1;
}

function cloneCommand(cmd: RaidCommand): RaidCommand {
  if (cmd.type === 'MOVE') {
    return {
      ...cmd,
      path: cmd.path.map((pt) => ({ x: pt.x, y: pt.y, z: pt.z })),
    };
  }
  if (cmd.type === 'TOGGLE_DOOR' || cmd.type === 'BREACH_DOOR') {
    return {
      ...cmd,
      pos: { x: cmd.pos.x, y: cmd.pos.y, z: cmd.pos.z },
    };
  }
  if (cmd.type === 'THROW_GRENADE') {
    return {
      ...cmd,
      targetPos: { x: cmd.targetPos.x, y: cmd.targetPos.y, z: cmd.targetPos.z },
    };
  }
  if (cmd.type === 'SET_OVERWATCH') {
    return {
      ...cmd,
      facing: { x: cmd.facing.x, y: cmd.facing.y },
    };
  }
  return { ...cmd };
}

function snapshotSquadFromRaid(initialState: RaidState): OperatorRosterEntry[] {
  return initialState.operators.map((op) => {
    const entry: OperatorRosterEntry = {
      id: op.id,
      name: op.name,
      role: op.role,
      level: op.level,
      xp: op.xp,
      perks: [...(op.perks ?? [])],
      limbs: cloneLimbs(op.limbs),
      analgesiaTurns: op.analgesiaTurns,
      loadout: cloneLoadout(op.loadout),
    };
    if (op.activeAmmoDefId !== undefined) {
      entry.activeAmmoDefId = op.activeAmmoDefId;
    }
    if (op.activeMagItemId !== undefined) {
      entry.activeMagItemId = op.activeMagItemId;
    }
    if (op.poolLoadedAmmoDefId !== undefined) {
      entry.poolLoadedAmmoDefId = op.poolLoadedAmmoDefId;
    }
    if (op.poolLoadedCount !== undefined) {
      entry.poolLoadedCount = op.poolLoadedCount;
    }
    return entry;
  });
}

function scanMaxRosterSeq(roster: readonly OperatorRosterEntry[]): number {
  let nextSeq = 1;
  const track = (item: ItemInstance | null | undefined): void => {
    if (!item) return;
    const match = /^item_(\d+)$/.exec(item.id);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed)) {
        nextSeq = Math.max(nextSeq, Math.trunc(parsed) + 1);
      }
    }
    if (item.attachedMods?.muzzle) track(item.attachedMods.muzzle);
    if (item.attachedMods?.optic) track(item.attachedMods.optic);
    if (item.attachedMods?.underbarrel) track(item.attachedMods.underbarrel);
    if (item.attachedMods?.magazine) track(item.attachedMods.magazine);
  };
  for (const op of roster) {
    track(op.loadout.weapon);
    track(op.loadout.helmet);
    track(op.loadout.vest);
    track(op.loadout.rig);
    track(op.loadout.backpack);
    for (const m of op.loadout.meds) track(m);
    for (const a of op.loadout.ammoPool) track(a);
    for (const mag of op.loadout.rigMags) track(mag);
    for (const thr of op.loadout.throwables ?? []) track(thr);
  }
  return nextSeq;
}

export function createReplayLog(
  initialState: RaidState,
  commands: readonly RaidCommand[],
  finalState: RaidState
): SerializedRaidReplayLog {
  const rulesCopy = {
    ...initialState.rulesConfig,
    ...(initialState.rulesConfig.contractObjective
      ? { contractObjective: { ...initialState.rulesConfig.contractObjective } }
      : {}),
  };
  return {
    version: REPLAY_LOG_VERSION,
    seed: initialState.seed,
    rulesConfig: rulesCopy,
    initialStateHash: hashRaidState(initialState),
    initialSquadSnapshot: snapshotSquadFromRaid(initialState),
    commands: commands.map(cloneCommand),
    finalStateHash: hashRaidState(finalState),
    initialItemSeq: inferInitialItemSeq(initialState),
    initialRaidSeq: inferInitialRaidSeq(initialState.raidId),
  };
}

export function verifyReplay(log: RaidReplayLog): ReplayVerificationResult {
  const extended = log as SerializedRaidReplayLog;
  const roster = log.initialSquadSnapshot.map((entry) => {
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
    if (entry.poolLoadedAmmoDefId !== undefined) {
      cloned.poolLoadedAmmoDefId = entry.poolLoadedAmmoDefId;
    }
    if (entry.poolLoadedCount !== undefined) {
      cloned.poolLoadedCount = entry.poolLoadedCount;
    }
    return cloned;
  });

  const syntheticCampaign: CampaignState = {
    version: CAMPAIGN_VERSION,
    credits: 0,
    reloadMode: log.rulesConfig.reloadMode,
    raidSeed: log.seed,
    selectedZoneId: log.rulesConfig.zoneId ?? 'depot',
    stash: [],
    roster,
    contract: createInitialContract(1),
    traderOffers: createInitialTraderOffers(),
    raidHistory: [],
    nextItemSeq: Math.max(
      1,
      Math.trunc(extended.initialItemSeq ?? scanMaxRosterSeq(roster))
    ),
    nextRaidSeq: Math.max(1, Math.trunc(extended.initialRaidSeq ?? 1)),
  };

  let curState: RaidState;
  try {
    curState = createInitialRaidState(syntheticCampaign, log.seed, log.rulesConfig);
  } catch (err) {
    return {
      ok: false,
      expectedHash: log.finalStateHash,
      actualHash: '',
      error: err instanceof Error ? err.message : String(err),
    };
  }

  const initialHash = hashRaidState(curState);
  if (initialHash !== log.initialStateHash) {
    return {
      ok: false,
      expectedHash: log.initialStateHash,
      actualHash: initialHash,
      error: 'Initial state hash mismatch.',
      finalState: curState,
    };
  }

  for (let i = 0; i < log.commands.length; i++) {
    const cmd = log.commands[i]!;
    const res = stepRaid(curState, cmd);
    if (!res.ok) {
      return {
        ok: false,
        expectedHash: log.finalStateHash,
        actualHash: hashRaidState(curState),
        commandIndex: i,
        error: res.error ?? `Command at index ${i} failed.`,
        finalState: curState,
      };
    }
    curState = res.nextState;
  }

  const actualHash = hashRaidState(curState);
  if (actualHash !== log.finalStateHash) {
    return {
      ok: false,
      expectedHash: log.finalStateHash,
      actualHash,
      error: 'Final state hash mismatch.',
      finalState: curState,
    };
  }

  return {
    ok: true,
    expectedHash: log.finalStateHash,
    actualHash,
    finalState: curState,
  };
}
