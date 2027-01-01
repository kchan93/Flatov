import {
  DEFAULT_INITIAL_RAID_SEED,
  cloneItemInstance,
  cloneLimbs,
  cloneLoadout,
  createItemInstance,
  sanitizeRaidSeed,
} from '../campaign/factory';
import { clearOverwatchState } from '../combat';
import {
  getAmmoDef,
  getAttachedModDefs,
  getMagDef,
  getModDef,
  getWeaponDef,
  getWeaponMagCapacity,
  isAmmoCompatibleWithWeapon,
  isMagCompatibleWithWeapon,
} from '../data/catalog';
import { getEnemyTemplate } from '../data/enemies';
import { sanitizeLoadout } from '../data/inventory';
import { sanitizePerks } from '../data/perks';
import {
  getOperatorMaxAp,
  getOperatorMaxCarryCapacityG,
  getOperatorVisionRange,
} from '../data/roles';
import { computeFogOfWar, createEmptyFog, generateRaidMap } from '../map';
import type { GeneratedContainerSpawn } from '../map';
import { nextRange } from '../rng';
import type { RngState } from '../rng';
import type { CampaignState, OperatorRosterEntry } from '../types/campaign';
import type { ItemDefId, Vec2, Vec3 } from '../types/common';
import type { AttachedMods, ItemInstance } from '../types/items';
import type { LootContainer } from '../types/map';
import type { RaidRulesConfig, RaidState } from '../types/raid';
import type { EnemyState, LimbState, LimbZone, OperatorState } from '../types/unit';
import { getOperatorEncumbrance } from './preview';

export const DEFAULT_MAX_RAID_TURNS = 24;
export const DEFAULT_HOLD_EXTRACT_TURNS = 2;

const LOOT_POOL_CRATE_T1: readonly ItemDefId[] = [
  'val_bolts',
  'med_bandage',
  'ammo_9x19_fmj',
  'ammo_12ga_buck',
];

const LOOT_POOL_CRATE_T2: readonly ItemDefId[] = [
  'val_radio',
  'val_vintage_optics',
  'val_meds_case',
  'ammo_545_fmj',
  'ammo_762_fmj',
  'med_splint',
  'med_painkiller',
  'gren_smoke_rdg',
  'gren_flash_zarya',
  'rig_scav_vest',
  'pack_sling',
  'mod_laser_sight',
  'wpn_mp9',
  'wpn_aks74u',
  'wpn_m870',
];

const LOOT_POOL_CRATE_T3: readonly ItemDefId[] = [
  'val_gold_watch',
  'val_encrypted_ssd',
  'ammo_545_ap',
  'ammo_9x19_ap',
  'ammo_12ga_ap20',
  'gren_frag_rgo',
  'gren_flash_zarya',
  'arm_c3_tac',
  'hlm_c3_ach',
  'rig_commando',
  'pack_daypack',
  'mod_red_dot',
  'mod_compensator',
  'mod_holo_sight',
  'mod_foregrip',
  'mod_choke',
  'mod_muzzle_brake',
  'wpn_pp19',
];

const LOOT_POOL_CRATE_T4: readonly ItemDefId[] = [
  'val_gpu',
  'val_encrypted_ssd',
  'ammo_762_ap',
  'ammo_545_ap',
  'gren_frag_rgo',
  'mod_suppressor',
  'mod_acog_4x',
  'mod_scope_8x',
  'mod_bipod',
  'wpn_an94',
  'wpn_rfb',
  'wpn_aa12',
  'wpn_mk14_ebr',
  'arm_c4_heavy',
  'hlm_c4_altyn',
  'rig_assault',
  'pack_raid',
];

const LOOT_POOL_SAFE: readonly ItemDefId[] = [
  'val_gold_watch',
  'val_encrypted_ssd',
  'val_gpu',
  'mod_suppressor',
  'mod_acog_4x',
  'mod_red_dot',
  'mod_scope_8x',
  'mod_holo_sight',
  'mod_muzzle_brake',
  'mod_bipod',
  'arm_c3_tac',
  'hlm_c4_altyn',
];

const LOOT_POOL_MEDCASE: readonly ItemDefId[] = [
  'med_ifak',
  'med_bandage',
  'med_splint',
  'med_painkiller',
  'val_meds_case',
];

const LOOT_POOL_INTEL_BONUS: readonly ItemDefId[] = [
  'val_encrypted_ssd',
  'val_gold_watch',
  'ammo_545_ap',
  'ammo_762_ap',
  'mod_suppressor',
  'mod_scope_8x',
  'mod_bipod',
  'mod_foregrip',
];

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

function scanMaxItemSeqFromRoster(roster: readonly OperatorRosterEntry[]): number {
  let nextSeq = 1;
  const track = (item: ItemInstance | null | undefined): void => {
    if (!item) {
      return;
    }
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
  for (const op of roster) {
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
  return nextSeq;
}

function facingTowardCenter(pos: Vec3, width: number, height: number): Vec2 {
  const dx = Math.floor(width / 2) - pos.x;
  const dy = Math.floor(height / 2) - pos.y;
  const sx = dx === 0 ? 0 : dx > 0 ? 1 : -1;
  const sy = dy === 0 ? 0 : dy > 0 ? 1 : -1;
  if (sx === 0 && sy === 0) {
    return { x: 0, y: -1 };
  }
  return { x: sx, y: sy };
}

function deductLooseAmmo(
  ammoPool: ItemInstance[],
  ammoDefId: ItemDefId,
  amount: number
): ItemInstance[] {
  let remaining = Math.max(0, Math.trunc(amount));
  const next: ItemInstance[] = [];
  for (const stack of ammoPool) {
    if (stack.defId !== ammoDefId || remaining <= 0) {
      next.push(cloneItemInstance(stack));
      continue;
    }
    const qty = Math.max(0, Math.trunc(stack.quantity ?? 0));
    const take = Math.min(qty, remaining);
    const left = qty - take;
    remaining -= take;
    if (left > 0) {
      next.push({ ...cloneItemInstance(stack), quantity: left });
    }
  }
  return next;
}

function buildOperatorFromRoster(
  entry: OperatorRosterEntry,
  spawnPos: Vec3,
  mapWidth: number,
  mapHeight: number,
  reloadMode: RaidRulesConfig['reloadMode']
): OperatorState {
  const perks = sanitizePerks(entry.level, entry.perks);
  const loadout = cloneLoadout(entry.loadout);
  const limbs = cloneLimbs(entry.limbs);
  const weaponDef = loadout.weapon ? getWeaponDef(loadout.weapon.defId) : undefined;
  const opticVision = getAttachedModDefs(loadout.weapon).reduce(
    (sum, mod) => sum + (mod.visionBonus ?? 0),
    0
  );

  const visionRange = getOperatorVisionRange(entry.role, opticVision, perks);
  const carryCapacityG = getOperatorMaxCarryCapacityG(entry.role, entry.level, loadout, perks);
  const maxAp = getOperatorMaxAp(entry.level, perks);

  let activeAmmoDefId = entry.activeAmmoDefId;
  let activeMagItemId = entry.activeMagItemId;
  let poolLoadedAmmoDefId = entry.poolLoadedAmmoDefId;
  let poolLoadedCount = Math.max(0, Math.trunc(entry.poolLoadedCount ?? 0));

  if (weaponDef) {
    if (reloadMode === 'pool') {
      const hasValidPool =
        poolLoadedCount > 0 &&
        poolLoadedAmmoDefId !== undefined &&
        isAmmoCompatibleWithWeapon(poolLoadedAmmoDefId, weaponDef.id);
      if (!hasValidPool) {
        let chosenAmmo: ItemDefId | undefined;
        if (
          activeAmmoDefId !== undefined &&
          isAmmoCompatibleWithWeapon(activeAmmoDefId, weaponDef.id) &&
          loadout.ammoPool.some((s) => s.defId === activeAmmoDefId && (s.quantity ?? 0) > 0)
        ) {
          chosenAmmo = activeAmmoDefId;
        } else {
          const fallback = loadout.ammoPool.find(
            (s) => isAmmoCompatibleWithWeapon(s.defId, weaponDef.id) && (s.quantity ?? 0) > 0
          );
          chosenAmmo = fallback?.defId;
        }

        if (chosenAmmo !== undefined) {
          const available = loadout.ammoPool
            .filter((s) => s.defId === chosenAmmo)
            .reduce((sum, s) => sum + Math.max(0, Math.trunc(s.quantity ?? 0)), 0);
          const magCap = getWeaponMagCapacity(loadout.weapon, weaponDef);
          const loadCount = Math.min(magCap, available);
          if (loadCount > 0) {
            loadout.ammoPool = deductLooseAmmo(loadout.ammoPool, chosenAmmo, loadCount);
            poolLoadedAmmoDefId = chosenAmmo;
            poolLoadedCount = loadCount;
            activeAmmoDefId = chosenAmmo;
          }
        } else {
          poolLoadedCount = 0;
          poolLoadedAmmoDefId = undefined;
        }
      } else {
        activeAmmoDefId = poolLoadedAmmoDefId;
      }
    } else {
      // 'magazines' mode: select active loaded mag cleanly if not already set.
      const currentMag =
        activeMagItemId !== undefined
          ? loadout.rigMags.find(
              (m) => m.id === activeMagItemId && isMagCompatibleWithWeapon(m.defId, weaponDef.id)
            )
          : undefined;
      if (currentMag && Math.trunc(currentMag.loadedCount ?? 0) > 0) {
        activeAmmoDefId = currentMag.loadedAmmoDefId;
      } else {
        let bestMag: ItemInstance | undefined;
        let bestCount = -1;
        for (const mag of loadout.rigMags) {
          if (!isMagCompatibleWithWeapon(mag.defId, weaponDef.id)) {
            continue;
          }
          const cnt = Math.max(0, Math.trunc(mag.loadedCount ?? 0));
          if (cnt > bestCount) {
            bestCount = cnt;
            bestMag = mag;
          }
        }
        if (bestMag) {
          activeMagItemId = bestMag.id;
          activeAmmoDefId = bestMag.loadedAmmoDefId;
        } else {
          activeMagItemId = undefined;
          activeAmmoDefId = undefined;
        }
      }
    }
  } else {
    activeMagItemId = undefined;
    activeAmmoDefId = undefined;
    poolLoadedAmmoDefId = undefined;
    poolLoadedCount = 0;
  }

  const op: OperatorState = {
    id: entry.id,
    name: entry.name,
    role: entry.role,
    pos: { x: spawnPos.x, y: spawnPos.y, z: spawnPos.z },
    limbs,
    analgesiaTurns: Math.max(0, Math.trunc(entry.analgesiaTurns)),
    staggeredApPenalty: 0,
    maxAp,
    ap: maxAp,
    visionRange,
    carryCapacityG,
    xp: Math.max(0, Math.trunc(entry.xp)),
    level: Math.max(1, Math.trunc(entry.level)),
    perks,
    pendingRaidXp: 0,
    pendingCombatXp: 0,
    loadout,
    overwatch: clearOverwatchState(),
    facing: facingTowardCenter(spawnPos, mapWidth, mapHeight),
    extractHoldTurns: 0,
    status: 'ACTIVE',
    poolLoadedCount,
    kills: 0,
  };

  if (activeAmmoDefId !== undefined) {
    op.activeAmmoDefId = activeAmmoDefId;
  }
  if (activeMagItemId !== undefined) {
    op.activeMagItemId = activeMagItemId;
  }
  if (poolLoadedAmmoDefId !== undefined) {
    op.poolLoadedAmmoDefId = poolLoadedAmmoDefId;
  }

  const enc = getOperatorEncumbrance(op, []);
  op.ap = Math.max(1, op.maxAp - enc.apPenalty);
  return op;
}

function createEnemyLimbs(maxHp: Record<LimbZone, number>): Record<LimbZone, LimbState> {
  return {
    HEAD: { hp: maxHp.HEAD, maxHp: maxHp.HEAD, bleeding: false, fractured: false, blacked: false },
    THORAX: {
      hp: maxHp.THORAX,
      maxHp: maxHp.THORAX,
      bleeding: false,
      fractured: false,
      blacked: false,
    },
    ARMS: { hp: maxHp.ARMS, maxHp: maxHp.ARMS, bleeding: false, fractured: false, blacked: false },
    LEGS: { hp: maxHp.LEGS, maxHp: maxHp.LEGS, bleeding: false, fractured: false, blacked: false },
  };
}

function pickFromPool(
  pool: readonly ItemDefId[],
  rng: RngState
): { defId: ItemDefId; next: RngState } {
  const step = nextRange(rng, 0, pool.length - 1);
  return { defId: pool[step.value] ?? pool[0]!, next: step.next };
}

function populateContainer(
  spawn: GeneratedContainerSpawn,
  rngStart: RngState,
  seqStart: number,
  zoneId: 'depot' | 'clinic' = 'depot'
): { container: LootContainer; rng: RngState; nextSeq: number } {
  let rng = rngStart;
  let nextSeq = seqStart;
  const items: ItemInstance[] = [];

  const pushDef = (defId: ItemDefId): void => {
    items.push(createItemInstance(defId, nextSeq));
    nextSeq++;
  };

  for (const defId of spawn.guaranteedItemDefIds) {
    pushDef(defId);
  }

  if (spawn.isIntelDesk || spawn.kind === 'intel_desk') {
    const hasContractItem =
      spawn.guaranteedItemDefIds.includes('val_intel_folder') ||
      spawn.guaranteedItemDefIds.includes('val_bio_sample');
    if (!hasContractItem) {
      pushDef(zoneId === 'clinic' ? 'val_bio_sample' : 'val_intel_folder');
    }
    const pick = pickFromPool(LOOT_POOL_INTEL_BONUS, rng);
    rng = pick.next;
    pushDef(pick.defId);
  } else if (spawn.kind === 'safe') {
    for (let i = 0; i < 2; i++) {
      const pick = pickFromPool(LOOT_POOL_SAFE, rng);
      rng = pick.next;
      pushDef(pick.defId);
    }
  } else if (spawn.kind === 'medcase') {
    for (let i = 0; i < 2; i++) {
      const pick = pickFromPool(LOOT_POOL_MEDCASE, rng);
      rng = pick.next;
      pushDef(pick.defId);
    }
  } else {
    const countRoll = nextRange(rng, 1, 2);
    rng = countRoll.next;
    const effectiveTier =
      zoneId === 'clinic' && spawn.lootTier >= 2
        ? Math.min(4, spawn.lootTier + 1)
        : spawn.lootTier;
    const pool =
      effectiveTier >= 4
        ? LOOT_POOL_CRATE_T4
        : effectiveTier === 3
          ? LOOT_POOL_CRATE_T3
          : effectiveTier === 2
            ? LOOT_POOL_CRATE_T2
            : LOOT_POOL_CRATE_T1;
    for (let i = 0; i < countRoll.value; i++) {
      const pick = pickFromPool(pool, rng);
      rng = pick.next;
      pushDef(pick.defId);
    }
  }

  return {
    container: {
      id: spawn.id,
      pos: { x: spawn.pos.x, y: spawn.pos.y, z: spawn.pos.z },
      kind: spawn.kind,
      label: spawn.label,
      searched: false,
      items,
    },
    rng,
    nextSeq,
  };
}

export function createInitialRaidState(
  campaign: CampaignState,
  seed?: string,
  rulesConfig?: Partial<RaidRulesConfig>
): RaidState {
  const effectiveSeed = sanitizeRaidSeed(seed ?? campaign.raidSeed) || DEFAULT_INITIAL_RAID_SEED;
  const zoneId =
    rulesConfig?.zoneId === 'clinic' ||
    (!rulesConfig?.zoneId && campaign.selectedZoneId === 'clinic')
      ? 'clinic'
      : 'depot';
  const mergedRules: RaidRulesConfig = {
    reloadMode: rulesConfig?.reloadMode ?? campaign.reloadMode,
    maxTurns: Math.max(1, Math.trunc(rulesConfig?.maxTurns ?? DEFAULT_MAX_RAID_TURNS)),
    holdExtractTurns: Math.max(
      1,
      Math.trunc(rulesConfig?.holdExtractTurns ?? DEFAULT_HOLD_EXTRACT_TURNS)
    ),
    ...(zoneId === 'clinic' || rulesConfig?.zoneId ? { zoneId } : {}),
    ...(rulesConfig?.contractObjective
      ? { contractObjective: { ...rulesConfig.contractObjective } }
      : {}),
  };

  const gen = generateRaidMap(effectiveSeed, zoneId);
  let rng = gen.rngAfterGen;
  let nextItemSeq = Math.max(
    1,
    Math.trunc(campaign.nextItemSeq || 1),
    scanMaxItemSeqFromRoster(campaign.roster)
  );

  const allocItem = (
    defId: ItemDefId,
    overrides?: { loadedAmmoDefId?: ItemDefId; loadedCount?: number; attachedMods?: AttachedMods; quantity?: number }
  ): ItemInstance => {
    const item = createItemInstance(defId, nextItemSeq, overrides);
    nextItemSeq++;
    return item;
  };

  const operators: OperatorState[] = campaign.roster.map((entry, idx) => {
    const spawnPos = gen.spawnTiles[idx] ?? gen.spawnTiles[0] ?? { x: 1, y: 1, z: 0 };
    return buildOperatorFromRoster(
      entry,
      spawnPos,
      gen.map.width,
      gen.map.height,
      mergedRules.reloadMode
    );
  });

  const sortedEnemySpawns = [...gen.enemySpawns].sort((a, b) => {
    const rank = (e: typeof a): number => (e.isBoss ? 0 : e.archetype === 'raider' ? 1 : 2);
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (a.pos.z !== b.pos.z) return a.pos.z - b.pos.z;
    if (a.pos.y !== b.pos.y) return a.pos.y - b.pos.y;
    return a.pos.x - b.pos.x;
  });

  const enemies: EnemyState[] = sortedEnemySpawns.map((spawn, idx) => {
    const tpl = getEnemyTemplate(spawn.templateId);
    if (!tpl) {
      throw new Error(`Unknown enemy template id: ${spawn.templateId}`);
    }

    const attachedMods: AttachedMods = {};
    for (const modDefId of tpl.modDefIds) {
      const modDef = getModDef(modDefId);
      if (!modDef) {
        continue;
      }
      attachedMods[modDef.slot] = allocItem(modDefId);
    }

    const weapon = allocItem(tpl.weaponDefId, { attachedMods });
    const weaponDef = getWeaponDef(tpl.weaponDefId);
    const magDef = getMagDef(tpl.magDefId);
    const ammoDef = getAmmoDef(tpl.ammoDefId);
    const magCap = magDef?.capacity ?? weaponDef?.magCapacity ?? 10;

    const vest = tpl.vestDefId ? allocItem(tpl.vestDefId) : null;
    const helmet = tpl.helmetDefId ? allocItem(tpl.helmetDefId) : null;
    const rig = tpl.rigDefId ? allocItem(tpl.rigDefId) : null;
    const backpack = tpl.backpackDefId ? allocItem(tpl.backpackDefId) : null;
    const meds = tpl.medDefIds.map((medId) => allocItem(medId));
    const rigMags: ItemInstance[] = [];
    for (let m = 0; m < tpl.magCount; m++) {
      rigMags.push(
        allocItem(tpl.magDefId, {
          loadedAmmoDefId: tpl.ammoDefId,
          loadedCount: magCap,
        })
      );
    }
    const reserveQty = Math.max(magCap * 2, ammoDef?.defaultStack ?? magCap * 2);
    const ammoPool = [allocItem(tpl.ammoDefId, { quantity: reserveQty })];

    const enemyId = tpl.isBoss ? `enemy_boss_${idx + 1}` : `enemy_${tpl.archetype}_${idx + 1}`;
    const waypoints =
      spawn.patrolWaypoints.length > 0
        ? spawn.patrolWaypoints.map((pt) => ({ x: pt.x, y: pt.y, z: pt.z }))
        : [{ x: spawn.pos.x, y: spawn.pos.y, z: spawn.pos.z }];

    const enemyWpTarget = waypoints[1];
    const enemyFacing: Vec2 =
      enemyWpTarget && (enemyWpTarget.x !== spawn.pos.x || enemyWpTarget.y !== spawn.pos.y)
        ? {
            x: Math.sign(enemyWpTarget.x - spawn.pos.x),
            y: Math.sign(enemyWpTarget.y - spawn.pos.y),
          }
        : facingTowardCenter(spawn.pos, gen.map.width, gen.map.height);

    return {
      id: enemyId,
      name: tpl.name,
      archetype: tpl.archetype,
      isBoss: tpl.isBoss,
      pos: { x: spawn.pos.x, y: spawn.pos.y, z: spawn.pos.z },
      limbs: createEnemyLimbs(tpl.limbsMaxHp),
      analgesiaTurns: 0,
      staggeredApPenalty: 0,
      maxAp: tpl.maxAp,
      ap: tpl.maxAp,
      visionRange: tpl.visionRange,
      carryCapacityG: 40000,
      xp: 0,
      level: tpl.isBoss ? 4 : tpl.archetype === 'raider' ? 3 : 1,
      pendingRaidXp: 0,
      pendingCombatXp: 0,
      loadout: {
        weapon,
        helmet,
        vest,
        rig,
        backpack,
        meds,
        ammoPool,
        rigMags,
        throwables: [],
      },
      overwatch: clearOverwatchState(),
      facing: enemyFacing.x === 0 && enemyFacing.y === 0 ? { x: 0, y: 1 } : enemyFacing,
      extractHoldTurns: 0,
      status: 'ACTIVE',
      aiState: 'PATROL',
      patrolWaypoints: waypoints,
      patrolIndex: 0,
      activeAmmoDefId: tpl.ammoDefId,
      activeMagItemId: rigMags[0]?.id,
      poolLoadedAmmoDefId: tpl.ammoDefId,
      poolLoadedCount: magCap,
      xpReward: tpl.xpReward,
      accuracyBonusBp: tpl.accuracyBonusBp,
      kills: 0,
    };
  });

  const containers: LootContainer[] = [];
  for (const spawn of gen.containerSpawns) {
    const built = populateContainer(spawn, rng, nextItemSeq, zoneId);
    rng = built.rng;
    nextItemSeq = built.nextSeq;
    containers.push(built.container);
  }

  const extracts = gen.extracts.map((zone) => ({
    ...zone,
    tiles: zone.tiles.map((t) => ({ x: t.x, y: t.y, z: t.z })),
  }));

  const powerSwitch = {
    ...gen.powerSwitch,
    pos: { x: gen.powerSwitch.pos.x, y: gen.powerSwitch.pos.y, z: gen.powerSwitch.pos.z },
  };

  const fog = computeFogOfWar(
    gen.map,
    createEmptyFog(gen.map.width, gen.map.height, gen.map.floors),
    operators
  );

  const activeOperatorId = operators[0]?.id ?? null;

  return {
    raidId: `raid_${Math.max(1, Math.trunc(campaign.nextRaidSeq || 1))}_${effectiveSeed}`,
    seed: effectiveSeed,
    zoneId,
    rulesConfig: mergedRules,
    turn: 1,
    phase: 'PLAYER_TURN',
    rng,
    map: gen.map,
    operators,
    enemies,
    containers,
    extracts,
    powerSwitch,
    fog,
    squadLoot: [],
    recentNoise: [],
    smokeClouds: [],
    nextSmokeSeq: 1,
    activeOperatorId,
    commandCount: 0,
    nextItemSeq,
    nextNoiseSeq: 1,
    contractItemRecovered: false,
    raidOver: false,
  };
}

/**
 * Normalizes persisted RaidState loadouts so older in-progress saves missing
 * rig/backpack/throwables/smokeClouds fields load safely without runtime crashes.
 */
export function sanitizeRaidState(raw: RaidState): RaidState {
  return {
    ...raw,
    zoneId: raw.zoneId === 'clinic' ? 'clinic' : 'depot',
    operators: Array.isArray(raw.operators)
      ? raw.operators.map((op) => {
          const loadout = sanitizeLoadout(op.loadout);
          const perks = sanitizePerks(op.level, op.perks);
          return {
            ...op,
            perks,
            loadout,
            carryCapacityG:
              op.carryCapacityG > 0
                ? op.carryCapacityG
                : getOperatorMaxCarryCapacityG(op.role, op.level, loadout, perks),
          };
        })
      : [],
    enemies: Array.isArray(raw.enemies)
      ? raw.enemies.map((enemy) => ({
          ...enemy,
          loadout: sanitizeLoadout(enemy.loadout),
        }))
      : [],
    squadLoot: Array.isArray(raw.squadLoot) ? raw.squadLoot : [],
    smokeClouds: Array.isArray(raw.smokeClouds) ? raw.smokeClouds : [],
    nextSmokeSeq: Math.max(1, Math.trunc(raw.nextSmokeSeq ?? 1)),
  };
}
