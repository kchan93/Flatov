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
import type { ItemDefId, RaidZoneId, Vec2, Vec3 } from '../types/common';
import type { AttachedMods, ItemInstance } from '../types/items';
import type { GenerateRaidMapOptions, LootContainer } from '../types/map';
import type { RaidRulesConfig, RaidState } from '../types/raid';
import type { EnemyState, LimbState, LimbZone, OperatorState } from '../types/unit';
import { getOperatorEncumbrance } from './preview';

export const DEFAULT_MAX_RAID_TURNS = 36;
export const DEFAULT_HOLD_EXTRACT_TURNS = 2;

const LOOT_POOL_CRATE_T1: readonly ItemDefId[] = [
  'val_bolts',
  'val_duct_tape',
  'val_wires',
  'val_spark_plug',
  'val_gunpowder_kite',
  'med_bandage',
  'med_hemostat',
  'ammo_9x19_fmj',
  'ammo_545_hp',
  'ammo_556_fmj',
  'ammo_762x39_fmj',
  'ammo_12ga_buck',
  'ammo_12ga_slug',
];

const LOOT_POOL_CRATE_T2: readonly ItemDefId[] = [
  'val_radio',
  'val_vintage_optics',
  'val_meds_case',
  'val_car_battery',
  'val_fuel_cond',
  'val_military_cable',
  'ammo_9x19_subsonic',
  'ammo_9x19_rip',
  'ammo_545_fmj',
  'ammo_545_us',
  'ammo_556_hp',
  'ammo_762x39_hp',
  'ammo_762x39_us',
  'ammo_762_fmj',
  'ammo_762_m80',
  'ammo_12ga_slug',
  'ammo_12ga_magnum',
  'med_splint',
  'med_surv_splint',
  'med_painkiller',
  'gren_frag_v40',
  'gren_smoke_rdg',
  'gren_flash_zarya',
  'arm_c3_press',
  'rig_scav_vest',
  'pack_sling',
  'mod_laser_sight',
  'mod_flash_hider',
  'mod_cqb_reflex',
  'mod_recoil_pad',
  'mod_folding_stock',
  'wpn_mp9',
  'wpn_stm9',
  'wpn_aks74u',
  'wpn_akm',
  'wpn_sks',
  'wpn_m870',
  'wpn_mp153',
  'key_depot_vault',
];

const LOOT_POOL_CRATE_T3: readonly ItemDefId[] = [
  'val_gold_watch',
  'val_gold_chain',
  'val_tetriz',
  'val_defib',
  'val_encrypted_ssd',
  'ammo_545_ap',
  'ammo_556_ap',
  'ammo_762x39_ap',
  'ammo_9x19_ap',
  'ammo_762_ultra',
  'ammo_12ga_flechette',
  'ammo_12ga_rip',
  'ammo_12ga_ap20',
  'med_salewa',
  'med_morphine',
  'gren_frag_rgo',
  'gren_flash_zarya',
  'arm_c3_tac',
  'hlm_c3_ach',
  'hlm_c3_ulach',
  'rig_commando',
  'rig_tv110',
  'pack_daypack',
  'mod_red_dot',
  'mod_compensator',
  'mod_holo_sight',
  'mod_foregrip',
  'mod_choke',
  'mod_muzzle_brake',
  'mod_shotgun_brake',
  'mod_angled_grip',
  'mod_tactical_stock',
  'mod_breacher_grip',
  'wpn_pp19',
  'wpn_m4a1',
  'wpn_scar_l',
  'wpn_m700',
  'wpn_rpk16',
  'key_depot_vault',
  'key_clinic_lab',
];

const LOOT_POOL_CRATE_T4: readonly ItemDefId[] = [
  'val_gpu',
  'val_rolex',
  'val_ledx',
  'val_btc',
  'val_encrypted_ssd',
  'ammo_9x19_pbp',
  'ammo_545_ap',
  'ammo_545_igolnik',
  'ammo_556_m995',
  'ammo_762x39_mai',
  'ammo_762_ap',
  'ammo_762_m993',
  'med_grizzly',
  'gren_frag_rgo',
  'gren_frag_m67',
  'mod_suppressor',
  'mod_hybrid_suppressor',
  'mod_acog_4x',
  'mod_lpvo_1_6x',
  'mod_scope_8x',
  'mod_thermal_optic',
  'mod_tac_light',
  'mod_bipod',
  'mod_precision_stock',
  'wpn_vector9',
  'wpn_an94',
  'wpn_hk416',
  'wpn_rd704',
  'wpn_rfb',
  'wpn_aa12',
  'wpn_mk14_ebr',
  'wpn_dvl10',
  'wpn_rpd',
  'arm_c4_heavy',
  'arm_c5_slick',
  'hlm_c4_altyn',
  'hlm_c5_rys',
  'rig_assault',
  'pack_raid',
  'pack_pilgrim',
  'key_bunker_armory',
];

const LOOT_POOL_SAFE: readonly ItemDefId[] = [
  'val_gold_watch',
  'val_gold_chain',
  'val_rolex',
  'val_tetriz',
  'val_btc',
  'val_ledx',
  'val_encrypted_ssd',
  'val_gpu',
  'ammo_762_m993',
  'ammo_545_igolnik',
  'ammo_556_m995',
  'ammo_762x39_mai',
  'wpn_dvl10',
  'mod_suppressor',
  'mod_hybrid_suppressor',
  'mod_acog_4x',
  'mod_lpvo_1_6x',
  'mod_red_dot',
  'mod_scope_8x',
  'mod_thermal_optic',
  'mod_holo_sight',
  'mod_muzzle_brake',
  'mod_tac_light',
  'mod_bipod',
  'mod_precision_stock',
  'arm_c3_tac',
  'arm_c5_slick',
  'hlm_c4_altyn',
  'key_clinic_lab',
];

const LOOT_POOL_MEDCASE: readonly ItemDefId[] = [
  'med_ifak',
  'med_salewa',
  'med_grizzly',
  'med_morphine',
  'med_bandage',
  'med_hemostat',
  'med_splint',
  'med_surv_splint',
  'med_painkiller',
  'val_meds_case',
  'val_defib',
  'val_ledx',
];

const LOOT_POOL_INTEL_BONUS: readonly ItemDefId[] = [
  'val_encrypted_ssd',
  'val_gold_watch',
  'val_btc',
  'val_ledx',
  'ammo_9x19_pbp',
  'ammo_545_ap',
  'ammo_545_igolnik',
  'ammo_556_m995',
  'ammo_762x39_mai',
  'ammo_762_ap',
  'ammo_762_m993',
  'wpn_dvl10',
  'mod_suppressor',
  'mod_hybrid_suppressor',
  'mod_lpvo_1_6x',
  'mod_scope_8x',
  'mod_thermal_optic',
  'mod_tac_light',
  'mod_bipod',
  'mod_foregrip',
  'mod_precision_stock',
  'key_bunker_armory',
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
    if (item.attachedMods?.stock) {
      track(item.attachedMods.stock);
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
    for (const item of op.loadout.keys ?? []) {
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
  mapHeight: number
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

  if (weaponDef) {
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
  } else {
    activeMagItemId = undefined;
    activeAmmoDefId = undefined;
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
    kills: 0,
  };

  if (activeAmmoDefId !== undefined) {
    op.activeAmmoDefId = activeAmmoDefId;
  }
  if (activeMagItemId !== undefined) {
    op.activeMagItemId = activeMagItemId;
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
  zoneId: RaidZoneId = 'depot'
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
      spawn.guaranteedItemDefIds.includes('val_bio_sample') ||
      spawn.guaranteedItemDefIds.includes('val_encrypted_drive');
    if (!hasContractItem) {
      pushDef(
        zoneId === 'bunker'
          ? 'val_encrypted_drive'
          : zoneId === 'clinic'
            ? 'val_bio_sample'
            : 'val_intel_folder'
      );
    }
    const pick = pickFromPool(LOOT_POOL_INTEL_BONUS, rng);
    rng = pick.next;
    pushDef(pick.defId);
  } else if (spawn.requiresKey) {
    // Locked vault rooms guarantee rich 3-item high-tier payouts.
    for (let i = 0; i < 2; i++) {
      const pick = pickFromPool(LOOT_POOL_SAFE, rng);
      rng = pick.next;
      pushDef(pick.defId);
    }
    const bonusPick = pickFromPool(LOOT_POOL_CRATE_T4, rng);
    rng = bonusPick.next;
    pushDef(bonusPick.defId);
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
      (zoneId === 'clinic' || zoneId === 'bunker') && spawn.lootTier >= 2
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
  rulesConfig?: Partial<RaidRulesConfig>,
  mapOptions?: GenerateRaidMapOptions
): RaidState {
  const effectiveSeed = sanitizeRaidSeed(seed ?? campaign.raidSeed) || DEFAULT_INITIAL_RAID_SEED;
  const requestedZone = rulesConfig?.zoneId ?? campaign.selectedZoneId;
  const zoneId: RaidZoneId =
    requestedZone === 'bunker' ? 'bunker' : requestedZone === 'clinic' ? 'clinic' : 'depot';
  const mergedRules: RaidRulesConfig = {
    reloadMode: 'magazines',
    maxTurns: Math.max(1, Math.trunc(rulesConfig?.maxTurns ?? DEFAULT_MAX_RAID_TURNS)),
    holdExtractTurns: Math.max(
      1,
      Math.trunc(rulesConfig?.holdExtractTurns ?? DEFAULT_HOLD_EXTRACT_TURNS)
    ),
    ...(zoneId !== 'depot' || rulesConfig?.zoneId ? { zoneId } : {}),
    ...(rulesConfig?.contractObjective
      ? { contractObjective: { ...rulesConfig.contractObjective } }
      : {}),
  };

  const gen = generateRaidMap(effectiveSeed, zoneId, mapOptions);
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
      gen.map.height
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
    const throwables = (tpl.throwableDefIds ?? []).map((thrId) => allocItem(thrId));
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
      tacticalRole: tpl.tacticalRole ?? 'standard',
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
        throwables,
        keys: [],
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

  const lockedDoors = gen.lockedDoors.map((ld) => ({
    ...ld,
    pos: { x: ld.pos.x, y: ld.pos.y, z: ld.pos.z },
  }));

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
    lockedDoors,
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
 * rig/backpack/throwables/keys/lockedDoors/smokeClouds fields load safely without runtime crashes.
 */
export function sanitizeRaidState(raw: RaidState): RaidState {
  const stripLegacyPool = <T extends { [key: string]: unknown }>(unit: T): T => {
    const cleaned = { ...unit };
    delete cleaned.poolLoadedAmmoDefId;
    delete cleaned.poolLoadedCount;
    return cleaned;
  };
  return {
    ...raw,
    rulesConfig: {
      ...raw.rulesConfig,
      reloadMode: 'magazines',
    },
    zoneId:
      raw.zoneId === 'bunker' ? 'bunker' : raw.zoneId === 'clinic' ? 'clinic' : 'depot',
    lockedDoors: Array.isArray(raw.lockedDoors) ? raw.lockedDoors : [],
    operators: Array.isArray(raw.operators)
      ? raw.operators.map((op) => {
          const loadout = sanitizeLoadout(op.loadout);
          const perks = sanitizePerks(op.level, op.perks);
          return stripLegacyPool({
            ...op,
            perks,
            loadout,
            carryCapacityG:
              op.carryCapacityG > 0
                ? op.carryCapacityG
                : getOperatorMaxCarryCapacityG(op.role, op.level, loadout, perks),
          } as unknown as Record<string, unknown>) as unknown as OperatorState;
        })
      : [],
    enemies: Array.isArray(raw.enemies)
      ? raw.enemies.map((enemy) =>
          stripLegacyPool({
            ...enemy,
            loadout: sanitizeLoadout(enemy.loadout),
          } as unknown as Record<string, unknown>) as unknown as EnemyState
        )
      : [],
    squadLoot: Array.isArray(raw.squadLoot) ? raw.squadLoot : [],
    smokeClouds: Array.isArray(raw.smokeClouds) ? raw.smokeClouds : [],
    nextSmokeSeq: Math.max(1, Math.trunc(raw.nextSmokeSeq ?? 1)),
  };
}
