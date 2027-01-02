import {
  MAX_AI_ACTIONS_PER_TURN,
  canEnemySeePos,
  chooseNextEnemyCommand,
  getSortedActiveEnemies,
} from '../ai/planner';
import {
  CONTRACT_INTEL_DEF_ID,
  cloneItemInstance,
  cloneLimbs,
  cloneLoadout,
  createItemInstance,
} from '../campaign/factory';
import { getItemSellPrice } from '../campaign/reducer';
import { addAmmoToStacks } from '../campaign/reloadSync';
import { KIA_COMBAT_XP_KEEP_BP, evaluateContractCompletion } from '../campaign/resolveRaid';
import {
  MIN_OVERWATCH_AP,
  NOISE_DOOR_BREACH,
  NOISE_DOOR_QUIET,
  NOISE_MED,
  NOISE_POWER_SWITCH,
  NOISE_RELOAD,
  NOISE_RELOAD_DROP,
  NOISE_SEARCH,
  NOISE_UNLOAD_MAG,
  SUPPRESSED_DURATION_TURNS,
  SUPPRESSION_THRESHOLD,
  applyLimbDamage,
  applyMedItem,
  clearOverwatchState,
  computeShotBreakdown,
  consumeLoadedRound,
  createOverwatchState,
  getAlertedEnemyIds,
  getLoadedAmmoState,
  getMedApCost,
  getMoveStepNoise,
  getOverwatchFireMode,
  getPackMagApCost,
  getReloadApCost,
  getUnloadMagApCost,
  makeNoiseRecord,
  resolvePackMag,
  resolveReloadFastDrop,
  resolveReloadTactical,
  resolveShot,
  resolveUnloadMag,
  shouldTriggerOverwatch,
  tickUnitMedical,
} from '../combat';
import {
  getAmmoDef,
  getArmorDef,
  getItemDef,
  getKeyDef,
  getMagDef,
  getMedDef,
  getThrowableDef,
  getWeaponDef,
  isAmmoCompatibleWithWeapon,
  isMagCompatibleWithWeapon,
} from '../data/catalog';
import {
  canFitItemInBackpack,
  canFitItemInRig,
  getBackpackCapacitySlots,
  getItemSlotSize,
  getOperatorBackpackSpace,
  getOperatorLootUsedSlots,
  getOperatorRigSpace,
  getRigCapacitySlots,
  getRigUsedSlots,
} from '../data/inventory';
import { getPerkModifiers } from '../data/perks';
import { ENEMY_TEMPLATE_LIST } from '../data/enemies';
import { getLevelFromXp, getOperatorMaxCarryCapacityG, getRoleDef } from '../data/roles';
import {
  buildSmokeTileKeySet,
  computeFogOfWar,
  edgeBlocksMovement,
  edgeStep,
  findLockedDoorRecord,
  getCanonicalDoorEdgeKey,
  getMoveStepApCost,
  hasLineOfSight,
  posKey,
  resolveEffectiveCover,
  setMirroredEdge,
} from '../map';
import type { MoveCostOptions } from '../map';
import { nextRange } from '../rng';
import { OPPOSITE_EDGE } from '../types/common';
import type { EdgeDir, EntityId, ItemInstanceId, Vec3 } from '../types/common';
import type { OperatorRaidOutcome, RaidSummary } from '../types/campaign';
import type { ItemInstance } from '../types/items';
import type { LootContainer, MapGrid, Tile } from '../types/map';
import type {
  NoiseKind,
  RaidCommand,
  RaidEvent,
  RaidState,
  SmokeCloud,
  StepResult,
} from '../types/raid';
import type { EnemyState, FireMode, LimbZone, OperatorState, PerkId, UnitState } from '../types/unit';
import { getOperatorEncumbrance, previewThrow } from './preview';

export const HIT_XP_BONUS = 15;
export const KILL_XP_SCAV = 60;
export const KILL_XP_RAIDER = 100;
export const KILL_XP_BOSS = 200;
export const DOOR_TOGGLE_AP_COST = 1;
export const DOOR_UNLOCK_AP_COST = 1;
export const NOISE_DOOR_UNLOCK = 3;
export const DOOR_BREACH_BASE_AP_COST = 2;
export const BREACH_STAGGER_AP_PENALTY = 3;
export const SEARCH_CONTAINER_AP_COST = 3;
export const TAKE_ITEM_AP_COST = 0;
export const DROP_ITEM_AP_COST = 0;
export const EQUIP_RAID_ITEM_AP_COST = 1;
export const POWER_SWITCH_AP_COST = 2;

export function getSearchContainerApCost(perks?: readonly PerkId[]): number {
  return Math.max(1, SEARCH_CONTAINER_AP_COST - getPerkModifiers(perks).searchApDiscount);
}

const MAX_RECENT_NOISE = 32;

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function samePos(a: Vec3, b: Vec3): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

function sign(v: number): number {
  if (v > 0) return 1;
  if (v < 0) return -1;
  return 0;
}

function isWithinChebyshev1(a: Vec3, b: Vec3): boolean {
  return a.z === b.z && Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1;
}

function cloneMap(map: MapGrid): MapGrid {
  return {
    width: map.width,
    height: map.height,
    floors: map.floors,
    tiles: map.tiles.map((floor) =>
      floor.map((row) =>
        row.map((tile) => ({
          ...tile,
          pos: { ...tile.pos },
          edges: { ...tile.edges },
          ...(tile.stairTo ? { stairTo: { ...tile.stairTo } } : {}),
        }))
      )
    ),
  };
}

function cloneOperator(op: OperatorState): OperatorState {
  const cloned: OperatorState = {
    ...op,
    perks: [...(op.perks ?? [])],
    pos: { ...op.pos },
    limbs: cloneLimbs(op.limbs),
    loadout: cloneLoadout(op.loadout),
    overwatch: { ...op.overwatch, facing: { ...op.overwatch.facing } },
    facing: { ...op.facing },
  };
  return cloned;
}

function cloneEnemy(enemy: EnemyState): EnemyState {
  const cloned: EnemyState = {
    ...enemy,
    pos: { ...enemy.pos },
    limbs: cloneLimbs(enemy.limbs),
    loadout: cloneLoadout(enemy.loadout),
    overwatch: { ...enemy.overwatch, facing: { ...enemy.overwatch.facing } },
    facing: { ...enemy.facing },
    patrolWaypoints: enemy.patrolWaypoints.map((pt) => ({ ...pt })),
  };
  if (enemy.investigateTarget) {
    cloned.investigateTarget = { ...enemy.investigateTarget };
  }
  if (enemy.lastKnownTargetPos) {
    cloned.lastKnownTargetPos = { ...enemy.lastKnownTargetPos };
  }
  return cloned;
}

function cloneContainer(c: LootContainer): LootContainer {
  const cloned: LootContainer = {
    ...c,
    pos: { ...c.pos },
    items: c.items.map(cloneItemInstance),
  };
  return cloned;
}

function cloneRaidStateForStep(state: RaidState): RaidState {
  return {
    ...state,
    rulesConfig: {
      ...state.rulesConfig,
      ...(state.rulesConfig.contractObjective
        ? { contractObjective: { ...state.rulesConfig.contractObjective } }
        : {}),
    },
    rng: [state.rng[0], state.rng[1], state.rng[2], state.rng[3]],
    map: state.map,
    operators: state.operators.map(cloneOperator),
    enemies: state.enemies.map(cloneEnemy),
    containers: state.containers.map(cloneContainer),
    extracts: state.extracts.map((z) => ({ ...z, tiles: z.tiles.map((t) => ({ ...t })) })),
    powerSwitch: { ...state.powerSwitch, pos: { ...state.powerSwitch.pos } },
    lockedDoors: (state.lockedDoors ?? []).map((ld) => ({ ...ld, pos: { ...ld.pos } })),
    fog: state.fog,
    squadLoot: state.squadLoot.map(cloneItemInstance),
    recentNoise: state.recentNoise.map((n) => ({ ...n, pos: { ...n.pos } })),
    smokeClouds: (state.smokeClouds ?? []).map((cloud) => ({
      ...cloud,
      center: { ...cloud.center },
      tiles: cloud.tiles.map((t) => ({ ...t })),
    })),
    nextSmokeSeq: state.nextSmokeSeq ?? 1,
  };
}

function findUnit(
  state: RaidState,
  unitId: EntityId
): { unit: OperatorState; isOperator: true; index: number } | { unit: EnemyState; isOperator: false; index: number } | null {
  const opIdx = state.operators.findIndex((o) => o.id === unitId);
  if (opIdx >= 0) {
    return { unit: state.operators[opIdx]!, isOperator: true, index: opIdx };
  }
  const enIdx = state.enemies.findIndex((e) => e.id === unitId);
  if (enIdx >= 0) {
    return { unit: state.enemies[enIdx]!, isOperator: false, index: enIdx };
  }
  return null;
}

function buildOccupiedKeys(state: RaidState, excludeUnitId: EntityId): Set<string> {
  const keys = new Set<string>();
  for (const op of state.operators) {
    if (op.status === 'ACTIVE' && op.id !== excludeUnitId) {
      keys.add(posKey(op.pos));
    }
  }
  for (const enemy of state.enemies) {
    if (enemy.status === 'ACTIVE' && enemy.id !== excludeUnitId) {
      keys.add(posKey(enemy.pos));
    }
  }
  return keys;
}

function getKillXpForEnemy(enemy: EnemyState): number {
  if (enemy.isBoss || enemy.archetype === 'boss') {
    return KILL_XP_BOSS;
  }
  if (enemy.archetype === 'raider') {
    return KILL_XP_RAIDER;
  }
  return KILL_XP_SCAV;
}

function ensureActiveOperatorId(state: RaidState): void {
  if (
    state.activeOperatorId !== null &&
    state.operators.some((op) => op.id === state.activeOperatorId && op.status === 'ACTIVE')
  ) {
    return;
  }
  const nextActive = state.operators.find((op) => op.status === 'ACTIVE');
  state.activeOperatorId = nextActive ? nextActive.id : null;
}

function isContractItemDef(defId: string): boolean {
  const def = getItemDef(defId);
  return Boolean(def && def.category === 'valuable' && def.isContractItem);
}

function recomputeContractRecovered(state: RaidState): void {
  const targetDefId = state.rulesConfig.contractObjective?.targetItemDefId;
  state.contractItemRecovered = state.squadLoot.some((item) =>
    targetDefId ? item.defId === targetDefId : isContractItemDef(item.defId)
  );
}

function updateFogAndSpotEnemies(state: RaidState, events: RaidEvent[]): number {
  const activeOps = state.operators.filter((op) => op.status === 'ACTIVE');
  const smokeKeys = buildSmokeTileKeySet(state.smokeClouds);
  const prevFog = state.fog;
  const nextFog = computeFogOfWar(state.map, prevFog, activeOps, smokeKeys);
  state.fog = nextFog;

  let newlySpotted = 0;
  for (const enemy of state.enemies) {
    if (enemy.status !== 'ACTIVE') {
      continue;
    }
    const before = prevFog[enemy.pos.z]?.[enemy.pos.y]?.[enemy.pos.x];
    const after = nextFog[enemy.pos.z]?.[enemy.pos.y]?.[enemy.pos.x];
    if (before !== 'VISIBLE' && after === 'VISIBLE') {
      newlySpotted++;
      const spotter = activeOps.find((op) => {
        const dx = enemy.pos.x - op.pos.x;
        const dy = enemy.pos.y - op.pos.y;
        const dz = enemy.pos.z - op.pos.z;
        return (
          dx * dx + dy * dy + dz * dz <= op.visionRange * op.visionRange &&
          hasLineOfSight(state.map, op.pos, enemy.pos, smokeKeys)
        );
      });
      events.push({
        type: 'ENEMY_SPOTTED',
        observerId: spotter?.id ?? activeOps[0]?.id ?? '',
        enemyId: enemy.id,
        pos: { ...enemy.pos },
      });
    }
  }
  return newlySpotted;
}

function updateEnemySightAlerts(state: RaidState, events: RaidEvent[]): void {
  const activeOps = state.operators
    .filter((op) => op.status === 'ACTIVE')
    .sort((a, b) => compareIds(a.id, b.id));
  if (activeOps.length === 0) {
    return;
  }
  const smokeKeys = buildSmokeTileKeySet(state.smokeClouds);

  for (const enemy of state.enemies) {
    if (enemy.status !== 'ACTIVE') {
      continue;
    }
    let bestOp: OperatorState | null = null;
    let bestDistSq = Number.MAX_SAFE_INTEGER;
    for (const op of activeOps) {
      if (!canEnemySeePos(state.map, enemy, op.pos, smokeKeys)) {
        continue;
      }
      const dx = op.pos.x - enemy.pos.x;
      const dy = op.pos.y - enemy.pos.y;
      const dz = op.pos.z - enemy.pos.z;
      const d2 = dx * dx + dy * dy + dz * dz * 4;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestOp = op;
      }
    }
    if (!bestOp) {
      continue;
    }
    const dx = bestOp.pos.x - enemy.pos.x;
    const dy = bestOp.pos.y - enemy.pos.y;
    if (dx !== 0 || dy !== 0) {
      enemy.facing = { x: sign(dx), y: sign(dy) };
    }
    enemy.lastKnownTargetPos = { ...bestOp.pos };
    if (enemy.aiState !== 'COMBAT') {
      enemy.aiState = 'COMBAT';
      events.push({
        type: 'ENEMY_ALERTED',
        enemyId: enemy.id,
        aiState: 'COMBAT',
        targetPos: { ...bestOp.pos },
      });
    }
  }
}

function emitNoiseAndAlertEnemies(
  state: RaidState,
  events: RaidEvent[],
  pos: Vec3,
  radius: number,
  kind: NoiseKind,
  sourceUnitId?: EntityId,
  excludeAlertId?: EntityId
): void {
  const r = Math.trunc(radius);
  if (r <= 0) {
    return;
  }
  const noiseSeq = Math.max(1, Math.trunc(state.nextNoiseSeq ?? 1));
  state.nextNoiseSeq = noiseSeq + 1;
  const noise = makeNoiseRecord(`noise_${noiseSeq}`, pos, r, kind, state.turn, sourceUnitId);
  state.recentNoise.push(noise);
  if (state.recentNoise.length > MAX_RECENT_NOISE) {
    state.recentNoise.splice(0, state.recentNoise.length - MAX_RECENT_NOISE);
  }
  events.push({ type: 'NOISE_EMITTED', noise });

  const alertedIds = getAlertedEnemyIds(state.enemies, pos, r);
  for (const enemyId of alertedIds) {
    if (enemyId === sourceUnitId || enemyId === excludeAlertId) {
      continue;
    }
    const enemy = state.enemies.find((e) => e.id === enemyId);
    if (!enemy || enemy.status !== 'ACTIVE') {
      continue;
    }
    // Don't let enemy-generated movement noises alert enemies to chase their own teammates.
    if (sourceUnitId && state.enemies.some((e) => e.id === sourceUnitId)) {
      continue;
    }
    const targetPos = { x: pos.x, y: pos.y, z: pos.z };
    const changed =
      enemy.aiState === 'PATROL' ||
      !enemy.investigateTarget ||
      !samePos(enemy.investigateTarget, targetPos);
    if (enemy.aiState === 'PATROL') {
      enemy.aiState = 'INVESTIGATING';
    }
    if (enemy.aiState !== 'COMBAT') {
      const fdx = targetPos.x - enemy.pos.x;
      const fdy = targetPos.y - enemy.pos.y;
      if (fdx !== 0 || fdy !== 0) {
        enemy.facing = { x: sign(fdx), y: sign(fdy) };
      }
    }
    enemy.investigateTarget = targetPos;
    if (changed) {
      events.push({
        type: 'ENEMY_ALERTED',
        enemyId: enemy.id,
        aiState: enemy.aiState,
        targetPos: { ...targetPos },
      });
    }
  }
}

function collectLoadoutItems(unit: UnitState): ItemInstance[] {
  const items: ItemInstance[] = [];
  if (unit.loadout.weapon) {
    items.push(cloneItemInstance(unit.loadout.weapon));
  }
  if (unit.loadout.helmet) {
    items.push(cloneItemInstance(unit.loadout.helmet));
  }
  if (unit.loadout.vest) {
    items.push(cloneItemInstance(unit.loadout.vest));
  }
  if (unit.loadout.rig) {
    items.push(cloneItemInstance(unit.loadout.rig));
  }
  if (unit.loadout.backpack) {
    items.push(cloneItemInstance(unit.loadout.backpack));
  }
  for (const med of unit.loadout.meds) {
    items.push(cloneItemInstance(med));
  }
  for (const ammo of unit.loadout.ammoPool) {
    items.push(cloneItemInstance(ammo));
  }
  for (const mag of unit.loadout.rigMags) {
    items.push(cloneItemInstance(mag));
  }
  for (const thr of unit.loadout.throwables ?? []) {
    items.push(cloneItemInstance(thr));
  }
  for (const key of unit.loadout.keys ?? []) {
    items.push(cloneItemInstance(key));
  }
  return items;
}

function refreshRaidOperatorActiveMag(op: OperatorState): void {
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
    if (!candidate) continue;
    const loaded = Math.trunc(candidate.loadedCount ?? 0);
    if (loaded > bestLoaded) {
      best = candidate;
      bestLoaded = loaded;
    }
  }
  if (best) {
    op.activeMagItemId = best.id;
    if (best.loadedAmmoDefId && Math.trunc(best.loadedCount ?? 0) > 0) {
      op.activeAmmoDefId = best.loadedAmmoDefId;
    }
  }
}

function spawnCorpseForUnit(
  state: RaidState,
  unit: UnitState,
  isOperator: boolean
): EntityId {
  const items = collectLoadoutItems(unit);
  if (isOperator) {
    const remainingLoot: ItemInstance[] = [];
    for (const lootItem of state.squadLoot) {
      if (lootItem.carrierOperatorId === unit.id) {
        const dropped = cloneItemInstance(lootItem);
        delete dropped.carrierOperatorId;
        items.push(dropped);
      } else {
        remainingLoot.push(lootItem);
      }
    }
    state.squadLoot = remainingLoot;
    recomputeContractRecovered(state);
    unit.loadout = {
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
    delete unit.activeAmmoDefId;
    delete unit.activeMagItemId;
  } else {
    const tpl = ENEMY_TEMPLATE_LIST.find((t) => t.name === unit.name);
    if (tpl) {
      for (const defId of tpl.guaranteedLootDefIds) {
        const item = createItemInstance(defId, state.nextItemSeq);
        state.nextItemSeq++;
        items.push(item);
      }
    }
    unit.loadout = {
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
  }

  const containerId = `corpse_${unit.id}`;
  const corpse: LootContainer = {
    id: containerId,
    pos: { x: unit.pos.x, y: unit.pos.y, z: unit.pos.z },
    kind: 'corpse',
    label: `${unit.name}'s Body`,
    searched: false,
    items,
  };
  if (isOperator) {
    corpse.ownerOperatorId = unit.id;
  }
  state.containers.push(corpse);
  return containerId;
}

function getAllOperatorGearIds(op: OperatorState): ItemInstanceId[] {
  const ids: ItemInstanceId[] = [];
  if (op.loadout.weapon) ids.push(op.loadout.weapon.id);
  if (op.loadout.helmet) ids.push(op.loadout.helmet.id);
  if (op.loadout.vest) ids.push(op.loadout.vest.id);
  if (op.loadout.rig) ids.push(op.loadout.rig.id);
  if (op.loadout.backpack) ids.push(op.loadout.backpack.id);
  for (const m of op.loadout.meds) ids.push(m.id);
  for (const a of op.loadout.ammoPool) ids.push(a.id);
  for (const mag of op.loadout.rigMags) ids.push(mag.id);
  for (const thr of op.loadout.throwables ?? []) ids.push(thr.id);
  for (const key of op.loadout.keys ?? []) ids.push(key.id);
  return ids;
}

function buildRaidSummary(state: RaidState): RaidSummary {
  const extractedIds = new Set<EntityId>();
  let extractedOperatorCount = 0;
  let kiaOperatorCount = 0;
  let miaOperatorCount = 0;
  let totalXpEarned = 0;
  let totalXpKept = 0;
  const operatorOutcomes: OperatorRaidOutcome[] = [];

  for (const op of state.operators) {
    if (op.status === 'EXTRACTED') {
      extractedOperatorCount++;
      extractedIds.add(op.id);
      const xpEarned = Math.max(0, Math.trunc(op.pendingRaidXp));
      const xpKept = xpEarned;
      totalXpEarned += xpEarned;
      totalXpKept += xpKept;
      operatorOutcomes.push({
        operatorId: op.id,
        name: op.name,
        role: op.role,
        status: op.status,
        kills: Math.max(0, Math.trunc(op.kills ?? 0)),
        xpEarned,
        xpKept,
        levelBefore: op.level,
        levelAfter: Math.max(op.level, getLevelFromXp(op.xp + xpKept)),
        lostGearIds: [],
      });
    } else {
      if (op.status === 'KIA') {
        kiaOperatorCount++;
      } else {
        miaOperatorCount++;
      }
      const xpEarned = Math.max(0, Math.trunc(op.pendingRaidXp));
      const xpKept = Math.floor(
        (Math.max(0, Math.trunc(op.pendingCombatXp)) * KIA_COMBAT_XP_KEEP_BP) / 10000
      );
      totalXpEarned += xpEarned;
      totalXpKept += xpKept;
      const lostGearIds = getAllOperatorGearIds(op);
      for (const loot of state.squadLoot) {
        if (loot.carrierOperatorId === op.id) {
          lostGearIds.push(loot.id);
        }
      }
      operatorOutcomes.push({
        operatorId: op.id,
        name: op.name,
        role: op.role,
        status: op.status,
        kills: Math.max(0, Math.trunc(op.kills ?? 0)),
        xpEarned,
        xpKept,
        levelBefore: op.level,
        levelAfter: Math.max(op.level, getLevelFromXp(op.xp + xpKept)),
        lostGearIds,
      });
    }
  }

  const extractedLoot: ItemInstance[] = [];
  let extractedLootValueCredits = 0;
  for (const loot of state.squadLoot) {
    if (loot.carrierOperatorId && extractedIds.has(loot.carrierOperatorId)) {
      const cleaned = cloneItemInstance(loot);
      delete cleaned.carrierOperatorId;
      extractedLoot.push(cleaned);
      extractedLootValueCredits += getItemSellPrice(cleaned);
    }
  }

  const extractedItemIds = new Set<ItemInstanceId>();
  const recordItemTreeIds = (item: ItemInstance | null | undefined): void => {
    if (!item) return;
    extractedItemIds.add(item.id);
    recordItemTreeIds(item.attachedMods?.muzzle);
    recordItemTreeIds(item.attachedMods?.optic);
    recordItemTreeIds(item.attachedMods?.underbarrel);
    recordItemTreeIds(item.attachedMods?.stock);
    recordItemTreeIds(item.attachedMods?.magazine);
  };
  for (const op of state.operators) {
    if (!extractedIds.has(op.id)) continue;
    recordItemTreeIds(op.loadout.weapon);
    recordItemTreeIds(op.loadout.helmet);
    recordItemTreeIds(op.loadout.vest);
    recordItemTreeIds(op.loadout.rig);
    recordItemTreeIds(op.loadout.backpack);
    for (const m of op.loadout.meds) recordItemTreeIds(m);
    for (const a of op.loadout.ammoPool) recordItemTreeIds(a);
    for (const mag of op.loadout.rigMags) recordItemTreeIds(mag);
    for (const thr of op.loadout.throwables ?? []) recordItemTreeIds(thr);
    for (const key of op.loadout.keys ?? []) recordItemTreeIds(key);
  }
  for (const item of extractedLoot) {
    recordItemTreeIds(item);
  }

  const insuredRecoveredItems: ItemInstance[] = [];
  const recoveredIds = new Set<ItemInstanceId>();
  const collectInsured = (item: ItemInstance | null | undefined): void => {
    if (!item || !item.insured) return;
    if (extractedItemIds.has(item.id) || recoveredIds.has(item.id)) return;
    const cleaned = cloneItemInstance(item);
    delete cleaned.insured;
    delete cleaned.carrierOperatorId;
    recoveredIds.add(cleaned.id);
    insuredRecoveredItems.push(cleaned);
  };
  for (const op of state.operators) {
    if (extractedIds.has(op.id)) continue;
    collectInsured(op.loadout.weapon);
    collectInsured(op.loadout.helmet);
    collectInsured(op.loadout.vest);
    collectInsured(op.loadout.rig);
    collectInsured(op.loadout.backpack);
  }
  for (const container of state.containers) {
    if (container.kind !== 'corpse' && container.kind !== 'ground_drop') continue;
    for (const item of container.items) {
      collectInsured(item);
    }
  }

  const bossKilled = state.enemies.some((e) => e.isBoss && e.status === 'KIA');
  const zoneId = state.zoneId ?? state.rulesConfig.zoneId ?? 'depot';
  const summary: RaidSummary = {
    raidId: state.raidId,
    seed: state.seed,
    zoneId,
    reloadMode: state.rulesConfig.reloadMode,
    turnsElapsed: Math.min(state.turn, state.rulesConfig.maxTurns),
    extractedOperatorCount,
    kiaOperatorCount,
    miaOperatorCount,
    contractItemRecovered: state.contractItemRecovered,
    contractCompleted: false,
    extractedLoot,
    extractedLootValueCredits,
    ...(insuredRecoveredItems.length > 0 ? { insuredRecoveredItems } : {}),
    creditDelta: 0,
    totalXpEarned,
    totalXpKept,
    bossKilled,
    powerActivated: state.powerSwitch.activated,
    operatorOutcomes,
  };
  const obj = state.rulesConfig.contractObjective;
  summary.contractCompleted = obj
    ? evaluateContractCompletion(
        {
          objectiveKind: obj.kind,
          targetItemDefId: obj.targetItemDefId ?? CONTRACT_INTEL_DEF_ID,
          targetCount: obj.targetCount,
          zoneId: obj.zoneId,
        },
        summary
      )
    : extractedLoot.some((item) => isContractItemDef(item.defId));
  return summary;
}

function finalizeRaidIfNoActiveOperators(state: RaidState, events: RaidEvent[]): boolean {
  if (state.raidOver) {
    return true;
  }
  const hasActive = state.operators.some((op) => op.status === 'ACTIVE');
  if (hasActive) {
    return false;
  }
  state.phase = 'RAID_OVER';
  state.raidOver = true;
  state.activeOperatorId = null;
  const summary = buildRaidSummary(state);
  state.summary = summary;
  events.push({ type: 'TURN_PHASE_CHANGED', turn: state.turn, phase: 'RAID_OVER' });
  events.push({ type: 'RAID_ENDED', summary });
  return true;
}

function executeShotBetweenUnits(
  state: RaidState,
  events: RaidEvent[],
  attackerId: EntityId,
  targetId: EntityId,
  mode: FireMode,
  isOverwatchReaction: boolean,
  targetLimb?: LimbZone
): { ok: boolean; error?: string } {
  const attackerFound = findUnit(state, attackerId);
  const targetFound = findUnit(state, targetId);
  if (!attackerFound || attackerFound.unit.status !== 'ACTIVE') {
    return { ok: false, error: 'Attacker not found or inactive.' };
  }
  if (!targetFound || targetFound.unit.status !== 'ACTIVE') {
    return { ok: false, error: 'Target not found or inactive.' };
  }
  if (attackerFound.unit.id === targetFound.unit.id) {
    return { ok: false, error: 'Cannot shoot self.' };
  }
  if (attackerFound.isOperator === targetFound.isOperator) {
    return { ok: false, error: 'Cannot target friendly unit.' };
  }

  const attacker = attackerFound.unit;
  const target = targetFound.unit;
  const weaponItem = attacker.loadout.weapon;
  if (!weaponItem) {
    return { ok: false, error: 'No weapon equipped.' };
  }
  const weaponDef = getWeaponDef(weaponItem.defId);
  if (!weaponDef) {
    return { ok: false, error: `Unknown weapon definition: ${weaponItem.defId}` };
  }

  const loaded = getLoadedAmmoState(attacker, state.rulesConfig.reloadMode);
  const ammoDef = loaded.ammoDefId ? getAmmoDef(loaded.ammoDefId) : undefined;
  if (!ammoDef || loaded.count <= 0) {
    return { ok: false, error: 'No ammunition loaded.' };
  }

  const smokeKeys = buildSmokeTileKeySet(state.smokeClouds);
  const hasLos = hasLineOfSight(state.map, attacker.pos, target.pos, smokeKeys);
  const coverLevel = resolveEffectiveCover(state.map, attacker.pos, target.pos);
  const breakdown = computeShotBreakdown({
    attacker,
    defender: target,
    weaponDef,
    ammoDef,
    mode,
    coverLevel,
    targetLimb,
    hasLos,
    availableRounds: loaded.count,
    isOverwatchReaction,
  });

  if (!breakdown.ok) {
    return { ok: false, error: breakdown.error ?? 'Shot invalid.' };
  }
  if (!isOverwatchReaction && attacker.ap < breakdown.apCost) {
    return { ok: false, error: `Insufficient AP (need ${breakdown.apCost}, have ${attacker.ap}).` };
  }

  const shotResult = resolveShot({
    attacker,
    defender: target,
    weaponDef,
    ammoDef,
    mode,
    coverLevel,
    targetLimb,
    hasLos,
    availableRounds: loaded.count,
    isOverwatchReaction,
    rng: state.rng,
  });
  if (!shotResult.ok) {
    return { ok: false, error: shotResult.error ?? 'Shot failed.' };
  }

  state.rng = shotResult.nextRng;
  if (!isOverwatchReaction) {
    attacker.ap -= shotResult.apCost;
  }
  if (!attackerFound.isOperator) {
    (attacker as EnemyState).aiState = 'COMBAT';
  }
  const dx = target.pos.x - attacker.pos.x;
  const dy = target.pos.y - attacker.pos.y;
  if (dx !== 0 || dy !== 0) {
    attacker.facing = { x: sign(dx), y: sign(dy) };
  }

  // Consume rounds fired from attacker's loaded pool or magazine.
  let updatedAttacker: UnitState = attacker;
  for (let r = 0; r < shotResult.roundsFired; r++) {
    const consumed = consumeLoadedRound(updatedAttacker, state.rulesConfig.reloadMode);
    if (!consumed.ok) {
      break;
    }
    updatedAttacker = consumed.unit;
  }
  if (attackerFound.isOperator) {
    state.operators[attackerFound.index] = updatedAttacker as OperatorState;
  } else {
    state.enemies[attackerFound.index] = updatedAttacker as EnemyState;
  }

  // Apply damage and armor wear to target.
  target.limbs = shotResult.limbs;
  target.loadout.helmet = shotResult.helmet;
  target.loadout.vest = shotResult.vest;

  events.push({
    type: 'SHOT_FIRED',
    shooterId: attacker.id,
    targetId: target.id,
    weaponDefId: weaponDef.id,
    ammoDefId: ammoDef.id,
    mode,
    rounds: shotResult.roundsFired,
    ...(shotResult.breakdown.pelletsPerShot > 1
      ? { pelletsPerShot: shotResult.breakdown.pelletsPerShot }
      : {}),
    noiseRadius: shotResult.noiseRadius,
    suppressed: shotResult.suppressed,
    ...(shotResult.breakdown.targetLimb ? { targetLimb: shotResult.breakdown.targetLimb } : {}),
  });

  let anyHit = false;
  for (const round of shotResult.rounds) {
    if (round.hit) {
      anyHit = true;
    }
    events.push({
      type: 'SHOT_ROUND_RESULT',
      shooterId: attacker.id,
      targetId: target.id,
      ...round,
    });
  }

  // Incoming gunfire suppresses enemies after receiving enough fire, even on misses.
  if (!targetFound.isOperator && !shotResult.killed && shotResult.roundsFired > 0) {
    const prevPoints = Math.max(0, Math.trunc(target.suppressionPoints ?? 0));
    const nextPoints = prevPoints + shotResult.roundsFired;
    target.suppressionPoints = nextPoints;
    const prevTurns = Math.max(0, Math.trunc(target.suppressedTurns ?? 0));
    const wasSuppressed = prevTurns > 0;
    if (nextPoints >= SUPPRESSION_THRESHOLD) {
      target.suppressedTurns = Math.max(prevTurns, SUPPRESSED_DURATION_TURNS);
      if (!wasSuppressed) {
        events.push({
          type: 'UNIT_SUPPRESSED',
          unitId: target.id,
          turnsRemaining: target.suppressedTurns,
          suppressionPoints: nextPoints,
        });
      }
    }
  }

  emitNoiseAndAlertEnemies(
    state,
    events,
    attacker.pos,
    shotResult.noiseRadius,
    shotResult.suppressed ? 'suppressed_shot' : 'gunshot',
    attacker.id,
    shotResult.killed ? target.id : undefined
  );

  // Alert enemy target directly into COMBAT when fired upon by an operator.
  if (attackerFound.isOperator && !targetFound.isOperator && !shotResult.killed) {
    const enemyTarget = target as EnemyState;
    enemyTarget.aiState = 'COMBAT';
    enemyTarget.lastKnownTargetPos = { ...attacker.pos };
    enemyTarget.investigateTarget = { ...attacker.pos };
    events.push({
      type: 'ENEMY_ALERTED',
      enemyId: enemyTarget.id,
      aiState: 'COMBAT',
      targetPos: { ...attacker.pos },
    });
  }

  // Award XP for hits & kills.
  if (attackerFound.isOperator && anyHit) {
    const op = state.operators[attackerFound.index]!;
    op.pendingCombatXp += HIT_XP_BONUS;
    op.pendingRaidXp += HIT_XP_BONUS;
  }

  if (shotResult.killed) {
    target.status = 'KIA';
    target.overwatch = clearOverwatchState();
    const corpseContainerId = spawnCorpseForUnit(state, target, targetFound.isOperator);
    if (attackerFound.isOperator && !targetFound.isOperator) {
      const op = state.operators[attackerFound.index]!;
      const killXp = getKillXpForEnemy(target as EnemyState);
      op.pendingCombatXp += killXp;
      op.pendingRaidXp += killXp;
      op.kills = (op.kills ?? 0) + 1;
    }
    events.push({
      type: 'UNIT_KIA',
      unitId: target.id,
      killerId: attacker.id,
      corpseContainerId,
    });
    ensureActiveOperatorId(state);
  }

  if (attackerFound.isOperator || shotResult.killed) {
    updateFogAndSpotEnemies(state, events);
  }
  finalizeRaidIfNoActiveOperators(state, events);

  return { ok: true };
}

function orthoDir(dx: number, dy: number): EdgeDir {
  if (dx === 1) return 'E';
  if (dx === -1) return 'W';
  if (dy === 1) return 'S';
  return 'N';
}

function canStepEdges(map: MapGrid, fromTile: Tile, toTile: Tile): boolean {
  if (!toTile.walkable || !toTile.hasFloor) {
    return false;
  }
  if (fromTile.stairTo && samePos(fromTile.stairTo, toTile.pos)) {
    return true;
  }
  if (fromTile.pos.z !== toTile.pos.z) {
    return false;
  }
  const dx = toTile.pos.x - fromTile.pos.x;
  const dy = toTile.pos.y - fromTile.pos.y;
  if (Math.abs(dx) + Math.abs(dy) === 1) {
    const dir = orthoDir(dx, dy);
    return (
      !edgeBlocksMovement(fromTile.edges[dir]) &&
      !edgeBlocksMovement(toTile.edges[OPPOSITE_EDGE[dir]])
    );
  }
  if (Math.abs(dx) === 1 && Math.abs(dy) === 1) {
    const dirX: EdgeDir = dx > 0 ? 'E' : 'W';
    const dirY: EdgeDir = dy > 0 ? 'S' : 'N';
    const cornerX = map.tiles[fromTile.pos.z]?.[fromTile.pos.y]?.[toTile.pos.x];
    const cornerY = map.tiles[fromTile.pos.z]?.[toTile.pos.y]?.[fromTile.pos.x];
    if (!cornerX || !cornerY) return false;
    if (!cornerX.walkable || !cornerX.hasFloor || !cornerY.walkable || !cornerY.hasFloor) {
      return false;
    }
    const path1Blocked =
      edgeBlocksMovement(fromTile.edges[dirX]) ||
      edgeBlocksMovement(cornerX.edges[OPPOSITE_EDGE[dirX]]) ||
      edgeBlocksMovement(cornerX.edges[dirY]) ||
      edgeBlocksMovement(toTile.edges[OPPOSITE_EDGE[dirY]]);
    const path2Blocked =
      edgeBlocksMovement(fromTile.edges[dirY]) ||
      edgeBlocksMovement(cornerY.edges[OPPOSITE_EDGE[dirY]]) ||
      edgeBlocksMovement(cornerY.edges[dirX]) ||
      edgeBlocksMovement(toTile.edges[OPPOSITE_EDGE[dirX]]);
    return !path1Blocked && !path2Blocked;
  }
  return false;
}

function validateAndGetDoorTile(
  state: RaidState,
  unit: UnitState,
  pos: Vec3,
  dir: EdgeDir
): { ok: true; tile: Tile; oppositePos: Vec3 } | { ok: false; error: string } {
  const neighbor = edgeStep(pos, dir);
  const tile = state.map.tiles[pos.z]?.[pos.y]?.[pos.x];
  if (!tile) {
    return { ok: false, error: 'Door tile out of bounds.' };
  }
  if (samePos(unit.pos, pos)) {
    return { ok: true, tile, oppositePos: neighbor };
  }
  if (samePos(unit.pos, neighbor)) {
    return { ok: true, tile, oppositePos: pos };
  }
  return { ok: false, error: 'Unit must be adjacent to the door edge.' };
}

function findContainer(state: RaidState, containerId: EntityId): LootContainer | undefined {
  return state.containers.find((c) => c.id === containerId);
}

function executeCommandInternal(
  state: RaidState,
  cmd: RaidCommand,
  events: RaidEvent[]
): { ok: boolean; error?: string } {
  switch (cmd.type) {
    case 'SELECT_OPERATOR': {
      const op = state.operators.find((o) => o.id === cmd.operatorId);
      if (!op || op.status !== 'ACTIVE') {
        return { ok: false, error: 'Operator not found or inactive.' };
      }
      state.activeOperatorId = op.id;
      events.push({ type: 'OPERATOR_SELECTED', operatorId: op.id });
      return { ok: true };
    }

    case 'MOVE': {
      const found = findUnit(state, cmd.unitId);
      if (!found || found.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Unit not found or inactive.' };
      }
      const { unit, isOperator } = found;
      const steps =
        cmd.path.length > 0 && samePos(cmd.path[0]!, unit.pos)
          ? cmd.path.slice(1)
          : cmd.path;
      if (steps.length === 0) {
        return { ok: false, error: 'Move path is empty.' };
      }

      const enc = isOperator
        ? getOperatorEncumbrance(unit as OperatorState, state.squadLoot)
        : undefined;
      const moveOpts: MoveCostOptions = {
        sprint: cmd.sprint,
        overweight: enc?.tier === 'OVERWEIGHT',
        fracturedLegs: unit.limbs.LEGS.fractured,
        blackedLegs: unit.limbs.LEGS.blacked,
        analgesiaActive: Math.trunc(unit.analgesiaTurns) > 0,
        walkApDiscount: isOperator ? getPerkModifiers(unit.perks).walkApDiscount : 0,
      };
      const occupiedKeys = buildOccupiedKeys(state, unit.id);

      // Pre-validate every step and total AP cost upfront so invalid moves mutate nothing.
      let totalApCost = 0;
      let prevPos = { ...unit.pos };
      const stepCosts: number[] = [];
      for (const targetStep of steps) {
        const fromTile = state.map.tiles[prevPos.z]?.[prevPos.y]?.[prevPos.x];
        const toTile = state.map.tiles[targetStep.z]?.[targetStep.y]?.[targetStep.x];
        if (!fromTile || !toTile) {
          return { ok: false, error: 'Move step out of bounds.' };
        }
        if (occupiedKeys.has(posKey(targetStep))) {
          return { ok: false, error: 'Destination tile is occupied.' };
        }
        if (!canStepEdges(state.map, fromTile, toTile)) {
          return { ok: false, error: 'Move step blocked by wall, cover, or closed door.' };
        }
        const stepAp = getMoveStepApCost(fromTile, toTile, moveOpts);
        if (stepAp === null) {
          return {
            ok: false,
            error: cmd.sprint ? 'Cannot sprint with current weight or leg injury.' : 'Invalid move step.',
          };
        }
        stepCosts.push(stepAp);
        totalApCost += stepAp;
        prevPos = { x: targetStep.x, y: targetStep.y, z: targetStep.z };
      }

      if (totalApCost > unit.ap) {
        return {
          ok: false,
          error: `Insufficient AP for move (need ${totalApCost}, have ${unit.ap}).`,
        };
      }

      // Execute step-by-step with FoW, noise, extract zone tracking, and Overwatch interrupts.
      for (let i = 0; i < steps.length; i++) {
        const liveFound = findUnit(state, cmd.unitId);
        if (!liveFound || liveFound.unit.status !== 'ACTIVE') {
          break;
        }
        const liveUnit = liveFound.unit;
        const from = { ...liveUnit.pos };
        const to = { x: steps[i]!.x, y: steps[i]!.y, z: steps[i]!.z };
        const stepAp = stepCosts[i]!;
        const isStair = from.z !== to.z;

        liveUnit.ap -= stepAp;
        liveUnit.pos = to;
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        if (dx !== 0 || dy !== 0) {
          liveUnit.facing = { x: sign(dx), y: sign(dy) };
        }

        events.push({
          type: 'MOVE_STEP',
          unitId: liveUnit.id,
          from,
          to: { ...to },
          apCost: stepAp,
          sprint: cmd.sprint,
        });
        if (isStair) {
          events.push({
            type: 'STAIR_TRAVERSE',
            unitId: liveUnit.id,
            from,
            to: { ...to },
          });
        }

        let spottedInterrupt = false;
        if (isOperator) {
          const op = liveUnit as OperatorState;
          const zone = state.extracts.find((z) => z.tiles.some((t) => samePos(t, to)));
          if (zone) {
            if (op.extractZoneId !== zone.id) {
              op.extractZoneId = zone.id;
              op.extractHoldTurns = 0;
            }
          } else {
            op.extractHoldTurns = 0;
            delete op.extractZoneId;
          }
          const newlySpotted = updateFogAndSpotEnemies(state, events);
          updateEnemySightAlerts(state, events);
          if (newlySpotted > 0) {
            spottedInterrupt = true;
          }
        } else {
          const wasVisible = state.fog[from.z]?.[from.y]?.[from.x] === 'VISIBLE';
          const nowVisible = state.fog[to.z]?.[to.y]?.[to.x] === 'VISIBLE';
          if (!wasVisible && nowVisible) {
            const smokeKeys = buildSmokeTileKeySet(state.smokeClouds);
            const activeOps = state.operators.filter((op) => op.status === 'ACTIVE');
            const spotter = activeOps.find((op) => {
              const dx = to.x - op.pos.x;
              const dy = to.y - op.pos.y;
              const dz = to.z - op.pos.z;
              return (
                dx * dx + dy * dy + dz * dz <= op.visionRange * op.visionRange &&
                hasLineOfSight(state.map, op.pos, to, smokeKeys)
              );
            });
            events.push({
              type: 'ENEMY_SPOTTED',
              observerId: spotter?.id ?? activeOps[0]?.id ?? '',
              enemyId: liveUnit.id,
              pos: { ...to },
            });
          }
        }

        const stepNoise = getMoveStepNoise(
          isStair,
          cmd.sprint,
          Boolean(isOperator && enc && enc.tier !== 'NORMAL'),
          isOperator ? liveUnit.perks : undefined
        );
        if (stepNoise > 0) {
          emitNoiseAndAlertEnemies(state, events, to, stepNoise, 'sprint', liveUnit.id);
        }

        // Check opposing active units' Overwatch interrupts sorted strictly by ID.
        const opposingUnits: readonly UnitState[] = isOperator ? state.enemies : state.operators;
        const watchers: UnitState[] = opposingUnits
          .filter((u) => u.status === 'ACTIVE' && u.overwatch.active)
          .sort((a, b) => compareIds(a.id, b.id));
        const smokeKeysForOw = buildSmokeTileKeySet(state.smokeClouds);

        let interrupted = false;
        for (const watcher of watchers) {
          const liveMoving = findUnit(state, cmd.unitId);
          if (!liveMoving || liveMoving.unit.status !== 'ACTIVE') {
            interrupted = true;
            break;
          }
          const loaded = getLoadedAmmoState(watcher, state.rulesConfig.reloadMode);
          if (!watcher.loadout.weapon || loaded.count <= 0) {
            continue;
          }
          const hasLos = hasLineOfSight(state.map, watcher.pos, liveMoving.unit.pos, smokeKeysForOw);
          if (!shouldTriggerOverwatch(watcher.overwatch, watcher.pos, liveMoving.unit.pos, hasLos)) {
            continue;
          }
          const owMode = getOverwatchFireMode(watcher.overwatch.reservedAp);
          watcher.overwatch = clearOverwatchState();
          events.push({
            type: 'OVERWATCH_TRIGGERED',
            unitId: watcher.id,
            targetId: liveMoving.unit.id,
            mode: owMode,
          });
          executeShotBetweenUnits(state, events, watcher.id, liveMoving.unit.id, owMode, true);
          interrupted = true;
        }
        if (interrupted || spottedInterrupt || state.raidOver) {
          break;
        }
      }

      // Enemy waypoint / investigation arrival bookkeeping.
      if (!isOperator) {
        const enemy = state.enemies.find((e) => e.id === cmd.unitId);
        if (enemy && enemy.status === 'ACTIVE') {
          if (enemy.patrolWaypoints.length > 0) {
            const pIdx = Math.max(0, Math.trunc(enemy.patrolIndex ?? 0)) % enemy.patrolWaypoints.length;
            const wp = enemy.patrolWaypoints[pIdx];
            if (wp && samePos(enemy.pos, wp)) {
              enemy.patrolIndex = (pIdx + 1) % enemy.patrolWaypoints.length;
            }
          }
          if (
            enemy.aiState === 'INVESTIGATING' &&
            enemy.investigateTarget &&
            samePos(enemy.pos, enemy.investigateTarget)
          ) {
            const smokeKeys = buildSmokeTileKeySet(state.smokeClouds);
            const seesOp = state.operators.some(
              (op) => op.status === 'ACTIVE' && hasLineOfSight(state.map, enemy.pos, op.pos, smokeKeys)
            );
            if (!seesOp) {
              delete enemy.investigateTarget;
              enemy.aiState = 'PATROL';
            }
          }
        }
      }

      return { ok: true };
    }

    case 'TOGGLE_DOOR': {
      const found = findUnit(state, cmd.unitId);
      if (!found || found.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Unit not found or inactive.' };
      }
      const door = validateAndGetDoorTile(state, found.unit, cmd.pos, cmd.dir);
      if (!door.ok) {
        return door;
      }
      const current = door.tile.edges[cmd.dir];
      if (current === 'door_locked') {
        return { ok: false, error: 'Door is locked — requires a matching key.' };
      }
      if (current !== 'door_closed' && current !== 'door_open') {
        return { ok: false, error: 'Edge is not a toggleable door.' };
      }
      if (found.unit.ap < DOOR_TOGGLE_AP_COST) {
        return { ok: false, error: `Insufficient AP (need ${DOOR_TOGGLE_AP_COST}).` };
      }
      const newState: 'door_open' | 'door_closed' =
        current === 'door_closed' ? 'door_open' : 'door_closed';
      found.unit.ap -= DOOR_TOGGLE_AP_COST;
      const nextMap = cloneMap(state.map);
      setMirroredEdge(nextMap, cmd.pos, cmd.dir, newState);
      state.map = nextMap;

      events.push({
        type: 'DOOR_TOGGLED',
        unitId: found.unit.id,
        pos: { ...cmd.pos },
        dir: cmd.dir,
        newState,
      });
      emitNoiseAndAlertEnemies(state, events, cmd.pos, NOISE_DOOR_QUIET, 'door', found.unit.id);
      if (found.isOperator) {
        updateFogAndSpotEnemies(state, events);
        updateEnemySightAlerts(state, events);
      }
      return { ok: true };
    }

    case 'BREACH_DOOR': {
      const found = findUnit(state, cmd.unitId);
      if (!found || found.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Unit not found or inactive.' };
      }
      const door = validateAndGetDoorTile(state, found.unit, cmd.pos, cmd.dir);
      if (!door.ok) {
        return door;
      }
      if (door.tile.edges[cmd.dir] === 'door_locked') {
        return { ok: false, error: 'Door is locked — requires a matching key.' };
      }
      if (door.tile.edges[cmd.dir] !== 'door_closed') {
        return { ok: false, error: 'Can only breach a closed door.' };
      }
      const roleDiscount = found.unit.role ? getRoleDef(found.unit.role).breachApDiscount : 0;
      const apCost = Math.max(1, DOOR_BREACH_BASE_AP_COST - roleDiscount);
      if (found.unit.ap < apCost) {
        return { ok: false, error: `Insufficient AP to breach (need ${apCost}).` };
      }

      found.unit.ap -= apCost;
      const nextMap = cloneMap(state.map);
      setMirroredEdge(nextMap, cmd.pos, cmd.dir, 'door_breached');
      state.map = nextMap;

      const staggeredUnitIds: EntityId[] = [];
      for (const enemy of state.enemies) {
        if (enemy.status !== 'ACTIVE') {
          continue;
        }
        if (isWithinChebyshev1(enemy.pos, door.oppositePos)) {
          enemy.staggeredApPenalty = Math.max(enemy.staggeredApPenalty, BREACH_STAGGER_AP_PENALTY);
          enemy.aiState = 'COMBAT';
          enemy.lastKnownTargetPos = { ...found.unit.pos };
          enemy.investigateTarget = { ...found.unit.pos };
          staggeredUnitIds.push(enemy.id);
        }
      }

      events.push({
        type: 'DOOR_BREACHED',
        unitId: found.unit.id,
        pos: { ...cmd.pos },
        dir: cmd.dir,
        staggeredUnitIds,
      });
      for (const staggeredId of staggeredUnitIds) {
        events.push({
          type: 'UNIT_STAGGERED',
          unitId: staggeredId,
          apPenalty: BREACH_STAGGER_AP_PENALTY,
          reason: 'Door breached',
        });
      }
      emitNoiseAndAlertEnemies(
        state,
        events,
        door.oppositePos,
        NOISE_DOOR_BREACH,
        'breach',
        found.unit.id
      );
      if (found.isOperator) {
        updateFogAndSpotEnemies(state, events);
        updateEnemySightAlerts(state, events);
      }
      return { ok: true };
    }

    case 'UNLOCK_DOOR': {
      const found = findUnit(state, cmd.unitId);
      if (!found || !found.isOperator || found.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Active operator required to unlock a door.' };
      }
      const op = found.unit;
      const door = validateAndGetDoorTile(state, op, cmd.pos, cmd.dir);
      if (!door.ok) {
        return door;
      }
      if (door.tile.edges[cmd.dir] !== 'door_locked') {
        return { ok: false, error: 'Door is not locked.' };
      }
      const record = findLockedDoorRecord(state.lockedDoors, cmd.pos, cmd.dir);
      if (!record) {
        return { ok: false, error: 'Locked door metadata not found.' };
      }
      if (op.ap < DOOR_UNLOCK_AP_COST) {
        return { ok: false, error: `Insufficient AP to unlock door (need ${DOOR_UNLOCK_AP_COST}).` };
      }
      const keyDef = getKeyDef(record.keyDefId);
      op.loadout.keys = op.loadout.keys ?? [];
      let keySource: 'rig' | 'backpack' | null = null;
      let keyIdx = op.loadout.keys.findIndex(
        (k) =>
          k.defId === record.keyDefId &&
          Math.trunc(k.charges ?? keyDef?.maxUses ?? 1) > 0
      );
      if (keyIdx >= 0) {
        keySource = 'rig';
      } else {
        keyIdx = state.squadLoot.findIndex(
          (k) =>
            k.carrierOperatorId === op.id &&
            k.defId === record.keyDefId &&
            Math.trunc(k.charges ?? keyDef?.maxUses ?? 1) > 0
        );
        if (keyIdx >= 0) {
          keySource = 'backpack';
        }
      }
      if (keySource === null || keyIdx < 0) {
        return {
          ok: false,
          error: `Requires ${keyDef?.name ?? record.keyDefId} to unlock.`,
        };
      }

      const keyArr = keySource === 'rig' ? op.loadout.keys : state.squadLoot;
      const keyItem = keyArr[keyIdx]!;
      const curCharges = Math.max(0, Math.trunc(keyItem.charges ?? keyDef?.maxUses ?? 1));
      const chargesLeft = Math.max(0, curCharges - 1);
      const keyItemId = keyItem.id;
      const keyDefId = keyItem.defId;
      if (chargesLeft <= 0) {
        keyArr.splice(keyIdx, 1);
      } else {
        keyItem.charges = chargesLeft;
      }

      op.ap -= DOOR_UNLOCK_AP_COST;
      const nextMap = cloneMap(state.map);
      setMirroredEdge(nextMap, cmd.pos, cmd.dir, 'door_open');
      state.map = nextMap;

      const unlockedCanonical = getCanonicalDoorEdgeKey(cmd.pos, cmd.dir);
      state.lockedDoors = (state.lockedDoors ?? []).filter(
        (ld) => getCanonicalDoorEdgeKey(ld.pos, ld.dir) !== unlockedCanonical
      );

      events.push({
        type: 'DOOR_UNLOCKED',
        unitId: op.id,
        pos: { ...cmd.pos },
        dir: cmd.dir,
        keyItemId,
        keyDefId,
        chargesLeft,
        label: record.label,
      });
      emitNoiseAndAlertEnemies(state, events, cmd.pos, NOISE_DOOR_UNLOCK, 'door', op.id);
      updateFogAndSpotEnemies(state, events);
      updateEnemySightAlerts(state, events);
      return { ok: true };
    }

    case 'SHOOT': {
      return executeShotBetweenUnits(
        state,
        events,
        cmd.unitId,
        cmd.targetId,
        cmd.mode,
        false,
        cmd.targetLimb
      );
    }

    case 'THROW_GRENADE': {
      const preview = previewThrow(state, cmd.unitId, cmd.itemId, cmd.targetPos);
      if (!preview.ok) {
        return { ok: false, error: preview.error ?? 'Cannot throw grenade there.' };
      }
      const found = findUnit(state, cmd.unitId);
      if (!found || found.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Active unit required to throw grenade.' };
      }
      const thrower = found.unit;
      const def = getThrowableDef(preview.defId);
      if (!def) {
        return { ok: false, error: `Unknown throwable definition: ${preview.defId}` };
      }

      // Consume throwable from rig pockets first, else operator-owned squadLoot.
      thrower.loadout.throwables = thrower.loadout.throwables ?? [];
      const rigIdx = thrower.loadout.throwables.findIndex((t) => t.id === cmd.itemId);
      if (rigIdx >= 0) {
        thrower.loadout.throwables.splice(rigIdx, 1);
      } else if (found.isOperator) {
        const lootIdx = state.squadLoot.findIndex(
          (t) => t.id === cmd.itemId && t.carrierOperatorId === thrower.id
        );
        if (lootIdx < 0) {
          return { ok: false, error: 'Throwable not carried by operator.' };
        }
        state.squadLoot.splice(lootIdx, 1);
      } else {
        return { ok: false, error: 'Throwable not carried by unit.' };
      }

      thrower.ap -= preview.apCost;
      const fdx = cmd.targetPos.x - thrower.pos.x;
      const fdy = cmd.targetPos.y - thrower.pos.y;
      if (fdx !== 0 || fdy !== 0) {
        thrower.facing = { x: sign(fdx), y: sign(fdy) };
      }

      const targetPos: Vec3 = {
        x: Math.trunc(cmd.targetPos.x),
        y: Math.trunc(cmd.targetPos.y),
        z: Math.trunc(cmd.targetPos.z),
      };
      const affectedTiles = preview.affectedTiles.map((t) => ({ x: t.x, y: t.y, z: t.z }));
      const aoeKeys = new Set(affectedTiles.map(posKey));

      events.push({
        type: 'GRENADE_THROWN',
        unitId: thrower.id,
        itemId: cmd.itemId,
        defId: def.id,
        throwableKind: def.throwableKind,
        from: { ...thrower.pos },
        targetPos,
        affectedTiles,
        apCost: preview.apCost,
      });

      const noiseKind: NoiseKind =
        def.throwableKind === 'frag'
          ? 'explosion'
          : def.throwableKind === 'flash'
            ? 'flashbang'
            : 'smoke';
      emitNoiseAndAlertEnemies(state, events, targetPos, def.noiseRadius, noiseKind, thrower.id);

      if (def.throwableKind === 'smoke') {
        const seq = Math.max(1, Math.trunc(state.nextSmokeSeq ?? 1));
        state.nextSmokeSeq = seq + 1;
        const cloud: SmokeCloud = {
          id: `smoke_${seq}`,
          center: { ...targetPos },
          tiles: affectedTiles,
          turnsRemaining: Math.max(1, Math.trunc(def.smokeDurationTurns ?? 3)),
        };
        state.smokeClouds = state.smokeClouds ?? [];
        state.smokeClouds.push(cloud);
        events.push({
          type: 'SMOKE_DEPLOYED',
          smokeId: cloud.id,
          center: { ...cloud.center },
          tiles: cloud.tiles.map((t) => ({ ...t })),
          turnsRemaining: cloud.turnsRemaining,
        });
        updateFogAndSpotEnemies(state, events);
        return { ok: true };
      }

      // Affect all active units (enemies & operators) inside AoE, deterministically sorted by id.
      const targets: Array<{ unit: UnitState; isOperator: boolean }> = [];
      for (const candidateOp of state.operators) {
        if (candidateOp.status === 'ACTIVE' && aoeKeys.has(posKey(candidateOp.pos))) {
          targets.push({ unit: candidateOp, isOperator: true });
        }
      }
      for (const candidateEnemy of state.enemies) {
        if (candidateEnemy.status === 'ACTIVE' && aoeKeys.has(posKey(candidateEnemy.pos))) {
          targets.push({ unit: candidateEnemy, isOperator: false });
        }
      }
      targets.sort((a, b) => compareIds(a.unit.id, b.unit.id));

      if (def.throwableKind === 'flash') {
        const penalty = Math.max(1, Math.trunc(def.staggerApPenalty ?? 4));
        for (const entry of targets) {
          const tUnit = entry.unit;
          const hadOw = tUnit.overwatch.active;
          const overwatchCleared = Boolean(def.clearsOverwatch && hadOw);
          if (overwatchCleared) {
            tUnit.overwatch = clearOverwatchState();
          }
          tUnit.staggeredApPenalty = Math.max(tUnit.staggeredApPenalty, penalty);
          tUnit.ap = Math.max(0, tUnit.ap - penalty);
          events.push({
            type: 'GRENADE_HIT_UNIT',
            throwerId: thrower.id,
            targetId: tUnit.id,
            throwableKind: 'flash',
            damage: 0,
            armorDamage: 0,
            bleedApplied: false,
            fractureApplied: false,
            staggerApPenalty: penalty,
            overwatchCleared,
            targetKilled: false,
            targetHpAfter: tUnit.limbs.THORAX.hp,
          });
          events.push({
            type: 'UNIT_STAGGERED',
            unitId: tUnit.id,
            apPenalty: penalty,
            reason: 'flashbang',
          });
        }
        return { ok: true };
      }

      // Frag grenade resolution: distance falloff, vest armor mitigation + shred, limb damage, bleed/fracture RNG.
      const baseDamage = Math.max(0, Math.trunc(def.damage ?? 90));
      const outerPctBp = Math.max(1000, Math.min(10000, Math.trunc(def.outerDamagePctBp ?? 7500)));
      const armorDmg = Math.max(0, Math.trunc(def.armorDamage ?? 30));
      const bleedBp = Math.max(0, Math.min(10000, Math.trunc(def.bleedChanceBp ?? 6000)));
      const fractureBp = Math.max(0, Math.min(10000, Math.trunc(def.fractureChanceBp ?? 3500)));

      for (const entry of targets) {
        const tUnit = entry.unit;
        const dx = tUnit.pos.x - targetPos.x;
        const dy = tUnit.pos.y - targetPos.y;
        const dSq = dx * dx + dy * dy;
        const falloffBp = dSq <= 1 ? 10000 : outerPctBp;
        let dmg = Math.floor((baseDamage * falloffBp) / 10000);
        let appliedArmorDmg = 0;

        if (tUnit.loadout.vest) {
          const vestDef = getArmorDef(tUnit.loadout.vest.defId);
          const curDur = Math.max(0, Math.trunc(tUnit.loadout.vest.durability ?? vestDef?.maxDurability ?? 0));
          if (vestDef && curDur > 0) {
            const mitigationBp = Math.min(2500, vestDef.armorClass * 600);
            dmg = Math.max(1, Math.floor((dmg * (10000 - mitigationBp)) / 10000));
            const nextDur = Math.max(0, curDur - armorDmg);
            appliedArmorDmg = curDur - nextDur;
            tUnit.loadout.vest.durability = nextDur;
          }
        }

        const limbRes = applyLimbDamage(tUnit.limbs, 'THORAX', dmg);
        tUnit.limbs = limbRes.limbs;
        let bleedApplied = false;
        let fractureApplied = false;

        if (!limbRes.killed) {
          const bleedRoll = nextRange(state.rng, 1, 10000);
          state.rng = bleedRoll.next;
          if (bleedRoll.value <= bleedBp) {
            tUnit.limbs.THORAX.bleeding = true;
            bleedApplied = true;
          }
          const fracRoll = nextRange(state.rng, 1, 10000);
          state.rng = fracRoll.next;
          if (fracRoll.value <= fractureBp) {
            tUnit.limbs.LEGS.fractured = true;
            fractureApplied = true;
          }
          if (!entry.isOperator && found.isOperator) {
            const en = tUnit as EnemyState;
            en.aiState = 'COMBAT';
            en.lastKnownTargetPos = { ...thrower.pos };
            thrower.pendingRaidXp += HIT_XP_BONUS;
            thrower.pendingCombatXp += HIT_XP_BONUS;
          }
        } else {
          tUnit.status = 'KIA';
          tUnit.overwatch = clearOverwatchState();
          const corpseContainerId = spawnCorpseForUnit(state, tUnit, entry.isOperator);
          if (!entry.isOperator && found.isOperator) {
            const killXp = getKillXpForEnemy(tUnit as EnemyState);
            thrower.pendingRaidXp += killXp;
            thrower.pendingCombatXp += killXp;
            thrower.kills = Math.max(0, Math.trunc(thrower.kills ?? 0)) + 1;
          }
          events.push({
            type: 'UNIT_KIA',
            unitId: tUnit.id,
            killerId: thrower.id,
            corpseContainerId,
          });
        }

        events.push({
          type: 'GRENADE_HIT_UNIT',
          throwerId: thrower.id,
          targetId: tUnit.id,
          throwableKind: 'frag',
          damage: limbRes.appliedDamage,
          armorDamage: appliedArmorDmg,
          bleedApplied,
          fractureApplied,
          staggerApPenalty: 0,
          overwatchCleared: false,
          targetKilled: limbRes.killed,
          targetHpAfter: tUnit.limbs.THORAX.hp,
        });
      }

      updateFogAndSpotEnemies(state, events);
      finalizeRaidIfNoActiveOperators(state, events);
      return { ok: true };
    }

    case 'SET_OVERWATCH': {
      const found = findUnit(state, cmd.unitId);
      if (!found || found.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Unit not found or inactive.' };
      }
      const fx = Math.trunc(cmd.facing.x);
      const fy = Math.trunc(cmd.facing.y);
      if (fx === 0 && fy === 0) {
        return { ok: false, error: 'Overwatch facing vector must be non-zero.' };
      }
      if (found.unit.ap < MIN_OVERWATCH_AP) {
        return { ok: false, error: `Overwatch requires at least ${MIN_OVERWATCH_AP} AP.` };
      }
      const loaded = getLoadedAmmoState(found.unit, state.rulesConfig.reloadMode);
      if (!found.unit.loadout.weapon || loaded.count <= 0) {
        return { ok: false, error: 'Overwatch requires a loaded weapon.' };
      }
      const reservedAp = found.unit.ap;
      found.unit.overwatch = createOverwatchState(reservedAp, { x: fx, y: fy });
      found.unit.facing = { x: fx, y: fy };
      found.unit.ap = 0;
      events.push({
        type: 'OVERWATCH_SET',
        unitId: found.unit.id,
        facing: { x: fx, y: fy },
        reservedAp,
      });
      return { ok: true };
    }

    case 'RELOAD_TACTICAL': {
      const found = findUnit(state, cmd.unitId);
      if (!found || found.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Unit not found or inactive.' };
      }
      const weapon = found.unit.loadout.weapon;
      if (!weapon) {
        return { ok: false, error: 'No weapon equipped.' };
      }
      const weaponDef = getWeaponDef(weapon.defId);
      if (!weaponDef) {
        return { ok: false, error: 'Unknown weapon definition.' };
      }
      const apCost = getReloadApCost('RELOAD_TACTICAL', found.unit, weaponDef);
      if (found.unit.ap < apCost) {
        return { ok: false, error: `Insufficient AP to reload (need ${apCost}).` };
      }
      const res = resolveReloadTactical(found.unit, weaponDef, cmd.magItemId);
      if (!res.ok || !res.newMagItemId) {
        return { ok: false, error: res.error ?? 'Tactical reload failed.' };
      }
      res.unit.ap -= res.apCost;
      if (found.isOperator) {
        state.operators[found.index] = res.unit as OperatorState;
      } else {
        state.enemies[found.index] = res.unit as EnemyState;
      }
      const ev: Extract<RaidEvent, { type: 'RELOAD_TACTICAL_DONE' }> = {
        type: 'RELOAD_TACTICAL_DONE',
        unitId: res.unit.id,
        newMagItemId: res.newMagItemId,
        loadedCount: res.loadedCount,
        apCost: res.apCost,
      };
      if (res.oldMagItemId !== undefined) {
        ev.oldMagItemId = res.oldMagItemId;
      }
      events.push(ev);
      emitNoiseAndAlertEnemies(state, events, res.unit.pos, NOISE_RELOAD, 'reload_drop', res.unit.id);
      return { ok: true };
    }

    case 'RELOAD_FAST_DROP': {
      const found = findUnit(state, cmd.unitId);
      if (!found || found.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Unit not found or inactive.' };
      }
      const weapon = found.unit.loadout.weapon;
      if (!weapon) {
        return { ok: false, error: 'No weapon equipped.' };
      }
      const weaponDef = getWeaponDef(weapon.defId);
      if (!weaponDef) {
        return { ok: false, error: 'Unknown weapon definition.' };
      }
      const apCost = getReloadApCost('RELOAD_FAST_DROP', found.unit, weaponDef);
      if (found.unit.ap < apCost) {
        return { ok: false, error: `Insufficient AP for fast-drop reload (need ${apCost}).` };
      }
      const res = resolveReloadFastDrop(found.unit, weaponDef, cmd.magItemId);
      if (!res.ok || !res.newMagItemId) {
        return { ok: false, error: res.error ?? 'Fast-drop reload failed.' };
      }
      res.unit.ap -= res.apCost;
      if (found.isOperator) {
        state.operators[found.index] = res.unit as OperatorState;
      } else {
        state.enemies[found.index] = res.unit as EnemyState;
      }

      let containerId: EntityId | undefined;
      if (res.droppedMagItem) {
        containerId = `drop_mag_${res.droppedMagItem.id}_${state.nextItemSeq}`;
        state.nextItemSeq++;
        state.containers.push({
          id: containerId,
          pos: { x: res.unit.pos.x, y: res.unit.pos.y, z: res.unit.pos.z },
          kind: 'ground_drop',
          label: 'Dropped Magazine',
          searched: false,
          items: [cloneItemInstance(res.droppedMagItem)],
        });
      }

      const ev: Extract<RaidEvent, { type: 'RELOAD_FAST_DROP_DONE' }> = {
        type: 'RELOAD_FAST_DROP_DONE',
        unitId: res.unit.id,
        newMagItemId: res.newMagItemId,
        loadedCount: res.loadedCount,
        apCost: res.apCost,
      };
      if (res.droppedMagItem) {
        ev.droppedMagItemId = res.droppedMagItem.id;
      }
      if (containerId !== undefined) {
        ev.containerId = containerId;
      }
      events.push(ev);
      emitNoiseAndAlertEnemies(
        state,
        events,
        res.unit.pos,
        NOISE_RELOAD_DROP,
        'reload_drop',
        res.unit.id
      );
      return { ok: true };
    }

    case 'PACK_MAG': {
      const found = findUnit(state, cmd.unitId);
      if (!found || found.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Unit not found or inactive.' };
      }
      const apCost = getPackMagApCost(found.unit);
      if (found.unit.ap < apCost) {
        return { ok: false, error: `Insufficient AP to pack magazine (need ${apCost}).` };
      }
      const res = resolvePackMag(found.unit, cmd.magItemId, cmd.ammoDefId);
      if (!res.ok || !res.ammoDefId) {
        return { ok: false, error: res.error ?? 'Pack mag failed.' };
      }
      res.unit.ap -= res.apCost;
      if (found.isOperator) {
        state.operators[found.index] = res.unit as OperatorState;
      } else {
        state.enemies[found.index] = res.unit as EnemyState;
      }
      events.push({
        type: 'MAG_PACKED',
        unitId: res.unit.id,
        magItemId: res.magItemId,
        ammoDefId: res.ammoDefId,
        roundsAdded: res.roundsAdded,
        loadedCount: res.loadedCount,
        apCost: res.apCost,
      });
      emitNoiseAndAlertEnemies(state, events, res.unit.pos, res.noiseRadius, 'reload_drop', res.unit.id);
      return { ok: true };
    }

    case 'UNLOAD_MAG': {
      const found = findUnit(state, cmd.unitId);
      if (!found || found.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Unit not found or inactive.' };
      }
      const apCost = getUnloadMagApCost(found.unit);
      if (found.unit.ap < apCost) {
        return { ok: false, error: `Insufficient AP to unload magazine (need ${apCost}).` };
      }

      const inRig = found.unit.loadout.rigMags.some((m) => m.id === cmd.magItemId);
      if (inRig) {
        const res = resolveUnloadMag(found.unit, cmd.magItemId);
        if (!res.ok || !res.ammoDefId) {
          return { ok: false, error: res.error ?? 'Unload mag failed.' };
        }
        if (res.overflowRounds > 0) {
          if (!found.isOperator) {
            return { ok: false, error: 'No space to hold unloaded rounds.' };
          }
          const packSpace = getOperatorBackpackSpace(
            found.unit.id,
            found.unit.loadout,
            state.squadLoot,
            found.unit.perks
          );
          if (packSpace.freeSlots < getItemSlotSize(res.ammoDefId)) {
            return {
              ok: false,
              error: `Not enough rig or backpack slots for unloaded rounds.`,
            };
          }
          const stack = createItemInstance(res.ammoDefId, state.nextItemSeq, {
            quantity: res.overflowRounds,
            carrierOperatorId: found.unit.id,
          });
          state.nextItemSeq++;
          state.squadLoot.push(stack);
        }
        res.unit.ap -= res.apCost;
        if (found.isOperator) {
          state.operators[found.index] = res.unit as OperatorState;
        } else {
          state.enemies[found.index] = res.unit as EnemyState;
        }
        events.push({
          type: 'MAG_UNLOADED',
          unitId: res.unit.id,
          magItemId: res.magItemId,
          ammoDefId: res.ammoDefId,
          roundsRemoved: res.roundsRemoved,
          apCost: res.apCost,
        });
        emitNoiseAndAlertEnemies(
          state,
          events,
          res.unit.pos,
          NOISE_UNLOAD_MAG,
          'reload_drop',
          res.unit.id
        );
        return { ok: true };
      }

      if (!found.isOperator) {
        return { ok: false, error: `Magazine ${cmd.magItemId} not found in rig.` };
      }
      const lootMag = state.squadLoot.find(
        (it) =>
          it.id === cmd.magItemId &&
          it.carrierOperatorId === found.unit.id &&
          getMagDef(it.defId) !== undefined
      );
      if (!lootMag) {
        return { ok: false, error: `Magazine ${cmd.magItemId} not found.` };
      }
      const roundsRemoved = Math.max(0, Math.trunc(lootMag.loadedCount ?? 0));
      const ammoDefId = lootMag.loadedAmmoDefId;
      if (roundsRemoved <= 0 || !ammoDefId) {
        return { ok: false, error: 'Magazine is already empty.' };
      }
      const tempAmmo: ItemInstance = {
        id: 'tmp_unload',
        defId: ammoDefId,
        quantity: roundsRemoved,
      };
      if (canFitItemInRig(found.unit.loadout, tempAmmo, roundsRemoved, found.unit.perks)) {
        state.nextItemSeq = addAmmoToStacks(
          found.unit.loadout.ammoPool,
          ammoDefId,
          roundsRemoved,
          state.nextItemSeq
        );
      } else if (
        canFitItemInBackpack(
          found.unit.id,
          found.unit.loadout,
          state.squadLoot,
          tempAmmo,
          found.unit.perks
        )
      ) {
        const stack = createItemInstance(ammoDefId, state.nextItemSeq, {
          quantity: roundsRemoved,
          carrierOperatorId: found.unit.id,
        });
        state.nextItemSeq++;
        state.squadLoot.push(stack);
      } else {
        return { ok: false, error: 'Not enough rig or backpack slots for unloaded rounds.' };
      }
      lootMag.loadedCount = 0;
      delete lootMag.loadedAmmoDefId;
      found.unit.ap -= apCost;
      events.push({
        type: 'MAG_UNLOADED',
        unitId: found.unit.id,
        magItemId: lootMag.id,
        ammoDefId,
        roundsRemoved,
        apCost,
      });
      emitNoiseAndAlertEnemies(
        state,
        events,
        found.unit.pos,
        NOISE_UNLOAD_MAG,
        'reload_drop',
        found.unit.id
      );
      return { ok: true };
    }

    case 'SEARCH_CONTAINER': {
      const found = findUnit(state, cmd.unitId);
      if (!found || found.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Unit not found or inactive.' };
      }
      const container = findContainer(state, cmd.containerId);
      if (!container) {
        return { ok: false, error: 'Container not found.' };
      }
      if (!isWithinChebyshev1(found.unit.pos, container.pos)) {
        return { ok: false, error: 'Unit must be on or adjacent to container.' };
      }
      if (container.searched) {
        return { ok: false, error: 'Container has already been searched.' };
      }
      const searchApCost = found.isOperator
        ? getSearchContainerApCost(found.unit.perks)
        : SEARCH_CONTAINER_AP_COST;
      if (found.unit.ap < searchApCost) {
        return { ok: false, error: `Insufficient AP to search (need ${searchApCost}).` };
      }
      found.unit.ap -= searchApCost;
      container.searched = true;
      events.push({
        type: 'CONTAINER_SEARCHED',
        unitId: found.unit.id,
        containerId: container.id,
        itemCount: container.items.length,
      });
      emitNoiseAndAlertEnemies(state, events, container.pos, NOISE_SEARCH, 'door', found.unit.id);
      return { ok: true };
    }

    case 'TAKE_ITEM': {
      const found = findUnit(state, cmd.unitId);
      if (!found || !found.isOperator || found.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Active operator required to take items.' };
      }
      const container = findContainer(state, cmd.containerId);
      if (!container) {
        return { ok: false, error: 'Container not found.' };
      }
      if (!container.searched) {
        return { ok: false, error: 'Container must be searched first.' };
      }
      if (!isWithinChebyshev1(found.unit.pos, container.pos)) {
        return { ok: false, error: 'Operator must be on or adjacent to container.' };
      }
      if (TAKE_ITEM_AP_COST > 0 && found.unit.ap < TAKE_ITEM_AP_COST) {
        return { ok: false, error: `Insufficient AP to take item (need ${TAKE_ITEM_AP_COST}).` };
      }
      const itemIdx = container.items.findIndex((it) => it.id === cmd.itemId);
      if (itemIdx < 0) {
        return { ok: false, error: 'Item not found in container.' };
      }
      const candidate = container.items[itemIdx];
      if (!candidate) {
        return { ok: false, error: 'Item not found in container.' };
      }
      const destination = cmd.destination ?? 'backpack';
      const itemDef = getItemDef(candidate.defId);
      if (!itemDef) {
        return { ok: false, error: `Unknown item definition: ${candidate.defId}` };
      }

      if (destination === 'rig') {
        if (
          itemDef.category !== 'med' &&
          itemDef.category !== 'ammo' &&
          itemDef.category !== 'magazine' &&
          itemDef.category !== 'throwable' &&
          itemDef.category !== 'key'
        ) {
          return {
            ok: false,
            error: `Only meds, ammo, magazines, throwables, and keys fit in rig slots.`,
          };
        }
        if (!canFitItemInRig(found.unit.loadout, candidate, undefined, found.unit.perks)) {
          const rigSpace = getOperatorRigSpace(found.unit.loadout, found.unit.perks);
          return {
            ok: false,
            error: `Not enough rig/pocket slots (${rigSpace.usedSlots}/${rigSpace.maxSlots}). Equip a larger rig.`,
          };
        }
      } else {
        if (
          !canFitItemInBackpack(
            found.unit.id,
            found.unit.loadout,
            state.squadLoot,
            candidate,
            found.unit.perks
          )
        ) {
          const packSpace = getOperatorBackpackSpace(
            found.unit.id,
            found.unit.loadout,
            state.squadLoot,
            found.unit.perks
          );
          return {
            ok: false,
            error: `Not enough backpack space (${packSpace.usedSlots}/${packSpace.maxSlots} slots). Equip a larger backpack or reassign loot.`,
          };
        }
      }

      const [item] = container.items.splice(itemIdx, 1);
      if (!item) {
        return { ok: false, error: 'Item not found in container.' };
      }
      found.unit.ap -= TAKE_ITEM_AP_COST;
      const carried = cloneItemInstance(item);
      delete carried.carrierOperatorId;

      if (destination === 'rig') {
        if (itemDef.category === 'med') {
          found.unit.loadout.meds.push(carried);
        } else if (itemDef.category === 'ammo') {
          state.nextItemSeq = addAmmoToStacks(
            found.unit.loadout.ammoPool,
            carried.defId,
            Math.max(0, Math.trunc(carried.quantity ?? 0)),
            state.nextItemSeq
          );
        } else if (itemDef.category === 'magazine') {
          found.unit.loadout.rigMags.push(carried);
        } else if (itemDef.category === 'throwable') {
          found.unit.loadout.throwables = found.unit.loadout.throwables ?? [];
          found.unit.loadout.throwables.push(carried);
        } else if (itemDef.category === 'key') {
          found.unit.loadout.keys = found.unit.loadout.keys ?? [];
          found.unit.loadout.keys.push(carried);
        }
      } else {
        carried.carrierOperatorId = found.unit.id;
        state.squadLoot.push(carried);
        if (isContractItemDef(carried.defId)) {
          recomputeContractRecovered(state);
        }
      }
      events.push({
        type: 'ITEM_TAKEN',
        unitId: found.unit.id,
        containerId: container.id,
        itemId: carried.id,
        defId: carried.defId,
        quantity: Math.max(1, Math.trunc(carried.quantity ?? 1)),
      });
      return { ok: true };
    }

    case 'DROP_ITEM': {
      const found = findUnit(state, cmd.unitId);
      if (!found || !found.isOperator || found.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Active operator required to drop items.' };
      }
      const op = found.unit;
      if (op.ap < DROP_ITEM_AP_COST) {
        return { ok: false, error: `Insufficient AP to drop item (need ${DROP_ITEM_AP_COST}).` };
      }

      let droppedItem: ItemInstance | undefined;
      const lootIdx = state.squadLoot.findIndex(
        (it) => it.id === cmd.itemId && it.carrierOperatorId === op.id
      );
      if (lootIdx >= 0) {
        const [removed] = state.squadLoot.splice(lootIdx, 1);
        droppedItem = removed;
      } else if (op.loadout.weapon?.id === cmd.itemId) {
        droppedItem = op.loadout.weapon;
        op.loadout.weapon = null;
        delete op.activeMagItemId;
      } else if (op.loadout.helmet?.id === cmd.itemId) {
        droppedItem = op.loadout.helmet;
        op.loadout.helmet = null;
      } else if (op.loadout.vest?.id === cmd.itemId) {
        droppedItem = op.loadout.vest;
        op.loadout.vest = null;
      } else if (op.loadout.rig?.id === cmd.itemId) {
        if (getRigUsedSlots(op.loadout) > getRigCapacitySlots({ rig: null }, op.perks)) {
          return {
            ok: false,
            error: 'Move or drop rig items before dropping your rig.',
          };
        }
        droppedItem = op.loadout.rig;
        op.loadout.rig = null;
        op.carryCapacityG = getOperatorMaxCarryCapacityG(op.role, op.level, op.loadout, op.perks);
      } else if (op.loadout.backpack?.id === cmd.itemId) {
        if (
          getOperatorLootUsedSlots(op.id, state.squadLoot) >
          getBackpackCapacitySlots({ backpack: null }, op.perks)
        ) {
          return {
            ok: false,
            error: 'Drop or reassign backpack loot before dropping your backpack.',
          };
        }
        droppedItem = op.loadout.backpack;
        op.loadout.backpack = null;
        op.carryCapacityG = getOperatorMaxCarryCapacityG(op.role, op.level, op.loadout, op.perks);
      } else {
        const medIdx = op.loadout.meds.findIndex((m) => m.id === cmd.itemId);
        if (medIdx >= 0) {
          droppedItem = op.loadout.meds.splice(medIdx, 1)[0];
        } else {
          const ammoIdx = op.loadout.ammoPool.findIndex((a) => a.id === cmd.itemId);
          if (ammoIdx >= 0) {
            droppedItem = op.loadout.ammoPool.splice(ammoIdx, 1)[0];
          } else {
            const magIdx = op.loadout.rigMags.findIndex((m) => m.id === cmd.itemId);
            if (magIdx >= 0) {
              droppedItem = op.loadout.rigMags.splice(magIdx, 1)[0];
              if (op.activeMagItemId === cmd.itemId) {
                delete op.activeMagItemId;
              }
            } else {
              op.loadout.throwables = op.loadout.throwables ?? [];
              const thrIdx = op.loadout.throwables.findIndex((t) => t.id === cmd.itemId);
              if (thrIdx >= 0) {
                droppedItem = op.loadout.throwables.splice(thrIdx, 1)[0];
              } else {
                op.loadout.keys = op.loadout.keys ?? [];
                const keyIdx = op.loadout.keys.findIndex((k) => k.id === cmd.itemId);
                if (keyIdx >= 0) {
                  droppedItem = op.loadout.keys.splice(keyIdx, 1)[0];
                }
              }
            }
          }
        }
      }

      if (!droppedItem) {
        return { ok: false, error: 'Item not carried by operator.' };
      }
      op.ap -= DROP_ITEM_AP_COST;
      const cleaned = cloneItemInstance(droppedItem);
      delete cleaned.carrierOperatorId;

      let dropContainer = state.containers.find(
        (c) => c.kind === 'ground_drop' && c.searched && samePos(c.pos, op.pos)
      );
      if (!dropContainer) {
        dropContainer = {
          id: `drop_${state.nextItemSeq}`,
          pos: { x: op.pos.x, y: op.pos.y, z: op.pos.z },
          kind: 'ground_drop',
          label: 'Dropped Gear',
          searched: true,
          items: [],
        };
        state.nextItemSeq++;
        state.containers.push(dropContainer);
      }
      dropContainer.items.push(cleaned);
      recomputeContractRecovered(state);

      events.push({
        type: 'ITEM_DROPPED',
        unitId: op.id,
        containerId: dropContainer.id,
        itemId: cleaned.id,
        defId: cleaned.defId,
        quantity: Math.max(1, Math.trunc(cleaned.quantity ?? 1)),
      });
      return { ok: true };
    }

    case 'EQUIP_RAID_ITEM': {
      const found = findUnit(state, cmd.unitId);
      if (!found || !found.isOperator || found.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Active operator required to equip items.' };
      }
      const op = found.unit;
      if (op.ap < EQUIP_RAID_ITEM_AP_COST) {
        return {
          ok: false,
          error: `Insufficient AP to equip item (need ${EQUIP_RAID_ITEM_AP_COST}).`,
        };
      }

      let sourceContainer: LootContainer | undefined;
      let sourceIdx = -1;
      let sourceItem: ItemInstance | undefined;

      if (cmd.source === 'container') {
        if (!cmd.containerId) {
          return { ok: false, error: 'Container ID required to equip from container.' };
        }
        sourceContainer = findContainer(state, cmd.containerId);
        if (!sourceContainer || !sourceContainer.searched) {
          return { ok: false, error: 'Searched container required to equip item.' };
        }
        if (!isWithinChebyshev1(op.pos, sourceContainer.pos)) {
          return { ok: false, error: 'Operator must be on or adjacent to container.' };
        }
        sourceIdx = sourceContainer.items.findIndex((it) => it.id === cmd.itemId);
        sourceItem = sourceIdx >= 0 ? sourceContainer.items[sourceIdx] : undefined;
      } else {
        sourceIdx = state.squadLoot.findIndex(
          (it) => it.id === cmd.itemId && it.carrierOperatorId === op.id
        );
        sourceItem = sourceIdx >= 0 ? state.squadLoot[sourceIdx] : undefined;
      }

      if (!sourceItem) {
        return { ok: false, error: 'Item not found in selected source.' };
      }
      const def = getItemDef(sourceItem.defId);
      if (!def) {
        return { ok: false, error: `Unknown item definition: ${sourceItem.defId}` };
      }
      const expectedCategory = cmd.slot === 'vest' ? 'armor' : cmd.slot;
      if (def.category !== expectedCategory) {
        return { ok: false, error: `Cannot equip ${def.category} item into ${cmd.slot} slot.` };
      }

      if (cmd.slot === 'rig') {
        const newCap = getRigCapacitySlots({ rig: sourceItem }, op.perks);
        const usedRig = getRigUsedSlots(op.loadout);
        if (usedRig > newCap) {
          return {
            ok: false,
            error: `Rig too small: carrying ${usedRig} rig slots, new rig holds ${newCap}.`,
          };
        }
      } else if (cmd.slot === 'backpack') {
        const newCap = getBackpackCapacitySlots({ backpack: sourceItem }, op.perks);
        const currentUsed = getOperatorLootUsedSlots(op.id, state.squadLoot);
        const remainingUsed =
          cmd.source === 'backpack' ? currentUsed - getItemSlotSize(sourceItem) : currentUsed;
        if (remainingUsed > newCap) {
          return {
            ok: false,
            error: `Backpack too small: carrying ${remainingUsed} loot slots, new pack holds ${newCap}.`,
          };
        }
      }

      // Remove new item from source
      if (cmd.source === 'container' && sourceContainer) {
        sourceContainer.items.splice(sourceIdx, 1);
      } else {
        state.squadLoot.splice(sourceIdx, 1);
      }

      const newItem = cloneItemInstance(sourceItem);
      delete newItem.carrierOperatorId;
      const previous = op.loadout[cmd.slot];
      op.loadout[cmd.slot] = newItem;
      op.carryCapacityG = getOperatorMaxCarryCapacityG(op.role, op.level, op.loadout, op.perks);

      if (previous) {
        const cleanedPrev = cloneItemInstance(previous);
        delete cleanedPrev.carrierOperatorId;
        if (cmd.source === 'container' && sourceContainer) {
          sourceContainer.items.push(cleanedPrev);
        } else if (canFitItemInBackpack(op.id, op.loadout, state.squadLoot, cleanedPrev, op.perks)) {
          cleanedPrev.carrierOperatorId = op.id;
          state.squadLoot.push(cleanedPrev);
        } else {
          let dropContainer = state.containers.find(
            (c) => c.kind === 'ground_drop' && c.searched && samePos(c.pos, op.pos)
          );
          if (!dropContainer) {
            dropContainer = {
              id: `drop_${state.nextItemSeq}`,
              pos: { x: op.pos.x, y: op.pos.y, z: op.pos.z },
              kind: 'ground_drop',
              label: 'Dropped Gear',
              searched: true,
              items: [],
            };
            state.nextItemSeq++;
            state.containers.push(dropContainer);
          }
          dropContainer.items.push(cleanedPrev);
        }
      }

      if (cmd.slot === 'weapon') {
        if (op.activeAmmoDefId && !isAmmoCompatibleWithWeapon(op.activeAmmoDefId, newItem.defId)) {
          delete op.activeAmmoDefId;
        }
        delete op.activeMagItemId;
        refreshRaidOperatorActiveMag(op);
      }

      op.ap -= EQUIP_RAID_ITEM_AP_COST;
      recomputeContractRecovered(state);

      const ev: Extract<RaidEvent, { type: 'RAID_ITEM_EQUIPPED' }> = {
        type: 'RAID_ITEM_EQUIPPED',
        unitId: op.id,
        slot: cmd.slot,
        itemId: newItem.id,
        defId: newItem.defId,
        apCost: EQUIP_RAID_ITEM_AP_COST,
      };
      if (previous) {
        ev.previousItemId = previous.id;
      }
      events.push(ev);
      return { ok: true };
    }

    case 'TRANSFER_RAID_ITEM': {
      const found = findUnit(state, cmd.unitId);
      if (!found || !found.isOperator || found.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Active operator required to transfer items.' };
      }
      const op = found.unit;

      if (cmd.to === 'rig') {
        const lootIdx = state.squadLoot.findIndex(
          (it) => it.id === cmd.itemId && it.carrierOperatorId === op.id
        );
        if (lootIdx < 0) {
          return { ok: false, error: 'Item not found in operator backpack.' };
        }
        const candidate = state.squadLoot[lootIdx]!;
        const def = getItemDef(candidate.defId);
        if (
          !def ||
          (def.category !== 'med' &&
            def.category !== 'ammo' &&
            def.category !== 'magazine' &&
            def.category !== 'throwable' &&
            def.category !== 'key')
        ) {
          return {
            ok: false,
            error: 'Only meds, ammo, magazines, throwables, and keys can be placed in rig.',
          };
        }
        if (!canFitItemInRig(op.loadout, candidate, undefined, op.perks)) {
          const rigSpace = getOperatorRigSpace(op.loadout, op.perks);
          return {
            ok: false,
            error: `Not enough rig/pocket slots (${rigSpace.usedSlots}/${rigSpace.maxSlots}).`,
          };
        }
        const [moved] = state.squadLoot.splice(lootIdx, 1);
        if (!moved) {
          return { ok: false, error: 'Item not found in operator backpack.' };
        }
        const clean = cloneItemInstance(moved);
        delete clean.carrierOperatorId;
        if (def.category === 'med') {
          op.loadout.meds.push(clean);
        } else if (def.category === 'ammo') {
          state.nextItemSeq = addAmmoToStacks(
            op.loadout.ammoPool,
            clean.defId,
            Math.max(0, Math.trunc(clean.quantity ?? 0)),
            state.nextItemSeq
          );
        } else if (def.category === 'throwable') {
          op.loadout.throwables = op.loadout.throwables ?? [];
          op.loadout.throwables.push(clean);
        } else if (def.category === 'key') {
          op.loadout.keys = op.loadout.keys ?? [];
          op.loadout.keys.push(clean);
        } else {
          op.loadout.rigMags.push(clean);
        }
        events.push({
          type: 'RAID_ITEM_TRANSFERRED',
          unitId: op.id,
          itemId: clean.id,
          defId: clean.defId,
          to: 'rig',
        });
        return { ok: true };
      }

      // to === 'backpack'
      let sourceBucket: 'meds' | 'ammoPool' | 'rigMags' | 'throwables' | 'keys' | null = null;
      let idx = op.loadout.meds.findIndex((m) => m.id === cmd.itemId);
      if (idx >= 0) {
        sourceBucket = 'meds';
      } else {
        idx = op.loadout.ammoPool.findIndex((a) => a.id === cmd.itemId);
        if (idx >= 0) {
          sourceBucket = 'ammoPool';
        } else {
          idx = op.loadout.rigMags.findIndex((m) => m.id === cmd.itemId);
          if (idx >= 0) {
            sourceBucket = 'rigMags';
          } else {
            op.loadout.throwables = op.loadout.throwables ?? [];
            idx = op.loadout.throwables.findIndex((t) => t.id === cmd.itemId);
            if (idx >= 0) {
              sourceBucket = 'throwables';
            } else {
              op.loadout.keys = op.loadout.keys ?? [];
              idx = op.loadout.keys.findIndex((k) => k.id === cmd.itemId);
              if (idx >= 0) {
                sourceBucket = 'keys';
              }
            }
          }
        }
      }
      if (!sourceBucket || idx < 0) {
        return { ok: false, error: 'Item not found in operator rig.' };
      }
      const sourceArr =
        sourceBucket === 'throwables'
          ? (op.loadout.throwables = op.loadout.throwables ?? [])
          : sourceBucket === 'keys'
            ? (op.loadout.keys = op.loadout.keys ?? [])
            : op.loadout[sourceBucket];
      const candidate = sourceArr[idx]!;
      if (!canFitItemInBackpack(op.id, op.loadout, state.squadLoot, candidate, op.perks)) {
        const packSpace = getOperatorBackpackSpace(op.id, op.loadout, state.squadLoot, op.perks);
        return {
          ok: false,
          error: `Not enough backpack space (${packSpace.usedSlots}/${packSpace.maxSlots} slots).`,
        };
      }
      const [moved] = sourceArr.splice(idx, 1);
      if (!moved) {
        return { ok: false, error: 'Item not found in operator rig.' };
      }
      const clean = cloneItemInstance(moved);
      clean.carrierOperatorId = op.id;
      state.squadLoot.push(clean);
      if (sourceBucket === 'rigMags' && op.activeMagItemId === clean.id) {
        delete op.activeMagItemId;
      }
      events.push({
        type: 'RAID_ITEM_TRANSFERRED',
        unitId: op.id,
        itemId: clean.id,
        defId: clean.defId,
        to: 'backpack',
      });
      return { ok: true };
    }

    case 'REASSIGN_LOOT_CARRIER': {
      const item = state.squadLoot.find((it) => it.id === cmd.itemId);
      if (!item) {
        return { ok: false, error: 'Item not found in squadLoot.' };
      }
      const newCarrier = state.operators.find((op) => op.id === cmd.newCarrierOperatorId);
      if (!newCarrier || newCarrier.status !== 'ACTIVE') {
        return { ok: false, error: 'Target carrier operator not found or inactive.' };
      }
      if (
        item.carrierOperatorId !== newCarrier.id &&
        !canFitItemInBackpack(
          newCarrier.id,
          newCarrier.loadout,
          state.squadLoot,
          item,
          newCarrier.perks
        )
      ) {
        const packSpace = getOperatorBackpackSpace(
          newCarrier.id,
          newCarrier.loadout,
          state.squadLoot,
          newCarrier.perks
        );
        return {
          ok: false,
          error: `${newCarrier.name}'s backpack is full (${packSpace.usedSlots}/${packSpace.maxSlots} slots).`,
        };
      }
      const oldCarrierOperatorId = item.carrierOperatorId;
      item.carrierOperatorId = newCarrier.id;
      const ev: Extract<RaidEvent, { type: 'LOOT_CARRIER_REASSIGNED' }> = {
        type: 'LOOT_CARRIER_REASSIGNED',
        itemId: item.id,
        newCarrierOperatorId: newCarrier.id,
      };
      if (oldCarrierOperatorId !== undefined) {
        ev.oldCarrierOperatorId = oldCarrierOperatorId;
      }
      events.push(ev);
      return { ok: true };
    }

    case 'USE_MED': {
      const actorFound = findUnit(state, cmd.unitId);
      if (!actorFound || actorFound.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Unit not found or inactive.' };
      }
      const targetId = cmd.targetUnitId ?? actorFound.unit.id;
      const targetFound = findUnit(state, targetId);
      if (!targetFound || targetFound.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Target unit not found or inactive.' };
      }
      if (actorFound.isOperator !== targetFound.isOperator) {
        return { ok: false, error: 'Cannot use medical item on enemy unit.' };
      }
      if (!isWithinChebyshev1(actorFound.unit.pos, targetFound.unit.pos)) {
        return { ok: false, error: 'Target must be self or adjacent ally.' };
      }

      const actor = actorFound.unit;
      let medSource: 'loadout' | 'squadLoot' = 'loadout';
      let medIdx = actor.loadout.meds.findIndex((m) => m.id === cmd.medItemId);
      let medItem: ItemInstance | undefined = medIdx >= 0 ? actor.loadout.meds[medIdx] : undefined;

      if (!medItem && actorFound.isOperator) {
        const lootIdx = state.squadLoot.findIndex(
          (it) => it.id === cmd.medItemId && it.carrierOperatorId === actor.id
        );
        if (lootIdx >= 0) {
          medSource = 'squadLoot';
          medIdx = lootIdx;
          medItem = state.squadLoot[lootIdx];
        }
      }

      if (!medItem) {
        return { ok: false, error: 'Medical item not found on unit.' };
      }
      const medDef = getMedDef(medItem.defId);
      if (!medDef) {
        return { ok: false, error: 'Item is not a medical supply.' };
      }
      const apCost = getMedApCost(medDef, actor.role, actor.perks);
      if (actor.ap < apCost) {
        return { ok: false, error: `Insufficient AP to use med (need ${apCost}).` };
      }

      const res = applyMedItem(
        medItem,
        medDef,
        actor.role,
        targetFound.unit.limbs,
        targetFound.unit.analgesiaTurns,
        cmd.targetLimb,
        actor.perks
      );
      if (!res.ok) {
        return { ok: false, error: res.error ?? 'Failed to use medical item.' };
      }

      actor.ap -= res.apCost;
      targetFound.unit.limbs = res.limbs;
      targetFound.unit.analgesiaTurns = res.analgesiaTurns;

      if (medSource === 'loadout') {
        if (res.consumed || !res.updatedMedItem) {
          actor.loadout.meds.splice(medIdx, 1);
        } else {
          actor.loadout.meds[medIdx] = res.updatedMedItem;
        }
      } else {
        if (res.consumed || !res.updatedMedItem) {
          state.squadLoot.splice(medIdx, 1);
        } else {
          state.squadLoot[medIdx] = {
            ...res.updatedMedItem,
            carrierOperatorId: actor.id,
          };
        }
      }

      const ev: Extract<RaidEvent, { type: 'MED_USED' }> = {
        type: 'MED_USED',
        unitId: actor.id,
        targetUnitId: targetFound.unit.id,
        medItemId: medItem.id,
        medDefId: medDef.id,
        healedHp: res.healedHp,
        bleedCleared: res.bleedCleared,
        fractureCleared: res.fractureCleared,
        analgesiaTurns: res.analgesiaTurns,
        chargesLeft: res.chargesLeft,
        apCost: res.apCost,
      };
      if (cmd.targetLimb !== undefined) {
        ev.targetLimb = cmd.targetLimb;
      } else if (res.clearedLimb !== undefined) {
        ev.targetLimb = res.clearedLimb;
      }
      events.push(ev);
      emitNoiseAndAlertEnemies(state, events, actor.pos, NOISE_MED, 'door', actor.id);
      return { ok: true };
    }

    case 'ACTIVATE_POWER_SWITCH': {
      const found = findUnit(state, cmd.unitId);
      if (!found || !found.isOperator || found.unit.status !== 'ACTIVE') {
        return { ok: false, error: 'Active operator required to activate power switch.' };
      }
      if (state.powerSwitch.activated) {
        return { ok: false, error: 'Power switch is already activated.' };
      }
      if (!isWithinChebyshev1(found.unit.pos, state.powerSwitch.pos)) {
        return { ok: false, error: 'Operator must be on or adjacent to the power switch.' };
      }
      if (found.unit.ap < POWER_SWITCH_AP_COST) {
        return { ok: false, error: `Insufficient AP to activate power switch (need ${POWER_SWITCH_AP_COST}).` };
      }

      found.unit.ap -= POWER_SWITCH_AP_COST;
      state.powerSwitch.activated = true;
      events.push({
        type: 'POWER_SWITCH_ACTIVATED',
        unitId: found.unit.id,
        switchId: state.powerSwitch.id,
        pos: { ...state.powerSwitch.pos },
      });

      for (const zone of state.extracts) {
        if (zone.kind === 'conditional' && zone.status === 'LOCKED') {
          zone.status = 'OPEN';
          events.push({
            type: 'EXTRACT_UNLOCKED',
            extractId: zone.id,
            name: zone.name,
          });
        }
      }

      emitNoiseAndAlertEnemies(
        state,
        events,
        state.powerSwitch.pos,
        NOISE_POWER_SWITCH,
        'power_switch',
        found.unit.id
      );
      return { ok: true };
    }

    case 'END_RAID_EARLY': {
      if (cmd.outcome !== 'extract' && cmd.outcome !== 'mia') {
        return { ok: false, error: `Invalid early raid outcome: ${String(cmd.outcome)}` };
      }
      for (const op of state.operators) {
        if (op.status !== 'ACTIVE') {
          continue;
        }
        op.overwatch = clearOverwatchState();
        if (cmd.outcome === 'extract') {
          op.status = 'EXTRACTED';
          events.push({
            type: 'OPERATOR_EXTRACTED',
            unitId: op.id,
            extractId: 'test_early_extract',
          });
        } else {
          op.status = 'MIA';
          events.push({
            type: 'OPERATOR_MIA',
            unitId: op.id,
          });
        }
      }
      finalizeRaidIfNoActiveOperators(state, events);
      return { ok: true };
    }

    case 'END_TURN': {
      if (state.phase !== 'PLAYER_TURN') {
        return { ok: false, error: 'Can only end turn during PLAYER_TURN.' };
      }

      // 1. ENEMY_TURN
      state.phase = 'ENEMY_TURN';
      events.push({ type: 'TURN_PHASE_CHANGED', turn: state.turn, phase: 'ENEMY_TURN' });

      const activeEnemyIds = getSortedActiveEnemies(state).map((e) => e.id);
      for (const enemyId of activeEnemyIds) {
        if (state.raidOver) {
          break;
        }
        const enemy = state.enemies.find((e) => e.id === enemyId);
        if (!enemy || enemy.status !== 'ACTIVE') {
          continue;
        }
        enemy.overwatch = clearOverwatchState();
        const penalty = Math.max(0, Math.trunc(enemy.staggeredApPenalty));
        enemy.ap = Math.max(0, enemy.maxAp - penalty);
        enemy.staggeredApPenalty = 0;

        for (let step = 0; step < MAX_AI_ACTIONS_PER_TURN; step++) {
          if (state.raidOver) {
            break;
          }
          const liveEnemy = state.enemies.find((e) => e.id === enemyId);
          if (!liveEnemy || liveEnemy.status !== 'ACTIVE' || liveEnemy.overwatch.active || liveEnemy.ap <= 0) {
            break;
          }
          updateEnemySightAlerts(state, events);
          const aiCmd = chooseNextEnemyCommand(state, enemyId);
          if (!aiCmd) {
            break;
          }
          const prevPos = { ...liveEnemy.pos };
          const aiRes = executeCommandInternal(state, aiCmd, events);
          if (!aiRes.ok) {
            break;
          }
          if (aiCmd.type === 'SET_OVERWATCH') {
            break;
          }
          if (aiCmd.type === 'MOVE') {
            updateEnemySightAlerts(state, events);
            const afterEnemy = state.enemies.find((e) => e.id === enemyId);
            if (!afterEnemy || samePos(afterEnemy.pos, prevPos)) {
              break;
            }
          }
        }
      }

      if (finalizeRaidIfNoActiveOperators(state, events)) {
        return { ok: true };
      }

      // 2. WORLD_TICK
      state.phase = 'WORLD_TICK';
      events.push({ type: 'TURN_PHASE_CHANGED', turn: state.turn, phase: 'WORLD_TICK' });

      const opOrder = state.operators
        .filter((op) => op.status === 'ACTIVE')
        .sort((a, b) => compareIds(a.id, b.id));
      for (const op of opOrder) {
        const prevAnalgesia = op.analgesiaTurns;
        const medTick = tickUnitMedical(op.limbs, op.analgesiaTurns);
        op.limbs = medTick.limbs;
        op.analgesiaTurns = medTick.analgesiaTurns;
        if (prevAnalgesia > 0) {
          events.push({
            type: 'ANALGESIA_TICK',
            unitId: op.id,
            turnsRemaining: op.analgesiaTurns,
          });
        }
        for (const bt of medTick.bleedTicks) {
          events.push({
            type: 'BLEED_TICK',
            unitId: op.id,
            limb: bt.limb,
            damage: bt.damage,
            targetKilled: bt.killed,
          });
        }
        if (medTick.killed) {
          op.status = 'KIA';
          op.overwatch = clearOverwatchState();
          const corpseContainerId = spawnCorpseForUnit(state, op, true);
          events.push({
            type: 'UNIT_KIA',
            unitId: op.id,
            corpseContainerId,
          });
        }
      }

      const enemyOrder = getSortedActiveEnemies(state);
      for (const enemy of enemyOrder) {
        const prevAnalgesia = enemy.analgesiaTurns;
        const medTick = tickUnitMedical(enemy.limbs, enemy.analgesiaTurns);
        enemy.limbs = medTick.limbs;
        enemy.analgesiaTurns = medTick.analgesiaTurns;
        if (prevAnalgesia > 0) {
          events.push({
            type: 'ANALGESIA_TICK',
            unitId: enemy.id,
            turnsRemaining: enemy.analgesiaTurns,
          });
        }
        for (const bt of medTick.bleedTicks) {
          events.push({
            type: 'BLEED_TICK',
            unitId: enemy.id,
            limb: bt.limb,
            damage: bt.damage,
            targetKilled: bt.killed,
          });
        }
        if (medTick.killed) {
          enemy.status = 'KIA';
          enemy.overwatch = clearOverwatchState();
          const corpseContainerId = spawnCorpseForUnit(state, enemy, false);
          events.push({
            type: 'UNIT_KIA',
            unitId: enemy.id,
            corpseContainerId,
          });
        } else {
          const prevSupTurns = Math.max(0, Math.trunc(enemy.suppressedTurns ?? 0));
          if (prevSupTurns > 0) {
            enemy.suppressedTurns = prevSupTurns - 1;
          }
          if ((enemy.suppressedTurns ?? 0) <= 0) {
            enemy.suppressionPoints = 0;
          }
        }
      }

      if (finalizeRaidIfNoActiveOperators(state, events)) {
        return { ok: true };
      }

      // Tick active smoke clouds and expire any whose duration reaches 0.
      if (state.smokeClouds && state.smokeClouds.length > 0) {
        const survivingClouds: SmokeCloud[] = [];
        for (const cloud of state.smokeClouds) {
          const nextTurns = Math.trunc(cloud.turnsRemaining) - 1;
          if (nextTurns <= 0) {
            events.push({
              type: 'SMOKE_EXPIRED',
              smokeId: cloud.id,
              center: { ...cloud.center },
            });
          } else {
            survivingClouds.push({ ...cloud, turnsRemaining: nextTurns });
          }
        }
        state.smokeClouds = survivingClouds;
      }

      // Per-operator hold-to-extract tick on OPEN extract zones.
      const requiredHold = Math.max(1, Math.trunc(state.rulesConfig.holdExtractTurns));
      for (const op of state.operators) {
        if (op.status !== 'ACTIVE') {
          continue;
        }
        const openZone = state.extracts.find(
          (z) => z.status === 'OPEN' && z.tiles.some((t) => samePos(t, op.pos))
        );
        if (!openZone) {
          op.extractHoldTurns = 0;
          delete op.extractZoneId;
          continue;
        }
        if (op.extractZoneId === openZone.id) {
          op.extractHoldTurns = Math.max(0, Math.trunc(op.extractHoldTurns)) + 1;
        } else {
          op.extractZoneId = openZone.id;
          op.extractHoldTurns = 1;
        }
        events.push({
          type: 'EXTRACT_HOLD_TICK',
          unitId: op.id,
          extractId: openZone.id,
          holdTurns: op.extractHoldTurns,
          requiredTurns: requiredHold,
        });
        if (op.extractHoldTurns >= requiredHold) {
          op.status = 'EXTRACTED';
          op.overwatch = clearOverwatchState();
          events.push({
            type: 'OPERATOR_EXTRACTED',
            unitId: op.id,
            extractId: openZone.id,
          });
        }
      }

      // 3. Advance turn counter & check maxTurns MIA timer.
      const nextTurn = state.turn + 1;
      if (nextTurn > state.rulesConfig.maxTurns) {
        for (const op of state.operators) {
          if (op.status === 'ACTIVE') {
            op.status = 'MIA';
            op.overwatch = clearOverwatchState();
            events.push({ type: 'OPERATOR_MIA', unitId: op.id });
          }
        }
      }

      if (finalizeRaidIfNoActiveOperators(state, events)) {
        return { ok: true };
      }

      // 4. Refresh active operators for next PLAYER_TURN.
      state.turn = nextTurn;
      state.phase = 'PLAYER_TURN';
      for (const op of state.operators) {
        if (op.status !== 'ACTIVE') {
          continue;
        }
        op.overwatch = clearOverwatchState();
        const enc = getOperatorEncumbrance(op, state.squadLoot);
        const stagger = Math.max(0, Math.trunc(op.staggeredApPenalty));
        op.staggeredApPenalty = 0;
        op.ap = Math.max(1, op.maxAp - enc.apPenalty - stagger);
      }
      ensureActiveOperatorId(state);
      updateFogAndSpotEnemies(state, events);
      events.push({ type: 'TURN_PHASE_CHANGED', turn: state.turn, phase: 'PLAYER_TURN' });
      return { ok: true };
    }
  }
}

export function stepRaid(state: RaidState, cmd: RaidCommand): StepResult {
  if (state.raidOver || state.phase === 'RAID_OVER') {
    return {
      ok: false,
      error: 'Raid is over',
      nextState: state,
      events: [],
    };
  }

  const nextState = cloneRaidStateForStep(state);
  const events: RaidEvent[] = [];
  const result = executeCommandInternal(nextState, cmd, events);
  if (!result.ok) {
    return {
      ok: false,
      error: result.error,
      nextState: state,
      events: [],
    };
  }

  nextState.commandCount = Math.max(0, Math.trunc(state.commandCount)) + 1;
  return {
    ok: true,
    nextState,
    events,
  };
}
