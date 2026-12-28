import { computeShotBreakdown, getGunshotNoiseRadius, getLoadedAmmoState, getOverwatchFireMode, isInOverwatchCone, NOISE_SPRINT, NOISE_STAIRS_SPRINT, NOISE_STAIRS_WALK, NOISE_WALK, NOISE_WALK_HEAVY, MIN_OVERWATCH_AP, shouldTriggerOverwatch } from '../combat';
import { getAmmoDef, getItemDef, getWeaponDef } from '../data/catalog';
import { getOperatorMaxCarryCapacityG } from '../data/roles';
import { findPath, hasLineOfSight, posKey, resolveEffectiveCover } from '../map';
import type { MoveCostOptions } from '../map';
import type { BasisPoints, EntityId, Grams, Vec2, Vec3 } from '../types/common';
import type { ItemInstance } from '../types/items';
import type { CoverLevel, ExtractStatus } from '../types/map';
import type { MovePreview, RaidState, ShotPreview } from '../types/raid';
import type { FireMode, OperatorState, UnitState } from '../types/unit';

export type EncumbranceTier = 'NORMAL' | 'HEAVY' | 'OVERWEIGHT';

export interface OperatorEncumbrance {
  carriedWeightG: Grams;
  maxWeightG: Grams;
  lootWeightG: Grams;
  lootItemCount: number;
  ratioBp: BasisPoints;
  tier: EncumbranceTier;
  apPenalty: number;
  canSprint: boolean;
}

export interface OperatorWeightEntry extends OperatorEncumbrance {
  operatorId: EntityId;
  name: string;
  status: OperatorState['status'];
}

export interface SquadWeightSummary {
  totalCarriedWeightG: Grams;
  totalMaxWeightG: Grams;
  totalLootWeightG: Grams;
  ratioBp: BasisPoints;
  operators: OperatorWeightEntry[];
}

export interface ExtractOperatorHoldStatus {
  operatorId: EntityId;
  name: string;
  holdTurns: number;
  requiredTurns: number;
}

export interface ExtractZoneStatus {
  id: EntityId;
  name: string;
  kind: 'always' | 'conditional';
  status: ExtractStatus;
  tiles: Vec3[];
  operatorIdsInside: EntityId[];
  operators: ExtractOperatorHoldStatus[];
  maxHoldTurns: number;
  requiredTurns: number;
}

export interface RaidExtractStatus {
  powerActivated: boolean;
  holdExtractTurns: number;
  extracts: ExtractZoneStatus[];
}

export interface DetailedMovePreview extends MovePreview {
  destinationCover: CoverLevel;
  destinationCoverByEnemyId: Record<EntityId, CoverLevel>;
  entersSwitch: boolean;
}

export interface DetailedShotPreview extends ShotPreview {
  hitChanceBp: BasisPoints;
  penChanceBp: BasisPoints;
  shotsFired: number;
  burstRoundChancesBp: BasisPoints[];
  suppressed: boolean;
}

export interface OverwatchPreview {
  ok: boolean;
  error?: string;
  reservedAp: number;
  fireMode: 'AIMED' | 'SNAP';
  coveredTiles: Vec3[];
}

export function getItemInstanceWeightG(item: ItemInstance | null | undefined): Grams {
  if (!item) {
    return 0;
  }
  const def = getItemDef(item.defId);
  if (!def) {
    return 0;
  }
  if (def.category === 'ammo') {
    return def.weightG * Math.max(0, Math.trunc(item.quantity ?? 0));
  }
  if (def.category === 'weapon') {
    let total = def.weightG;
    if (item.attachedMods?.muzzle) {
      total += getItemInstanceWeightG(item.attachedMods.muzzle);
    }
    if (item.attachedMods?.optic) {
      total += getItemInstanceWeightG(item.attachedMods.optic);
    }
    return total;
  }
  if (def.category === 'magazine') {
    let total = def.weightG;
    const loadedCount = Math.max(0, Math.trunc(item.loadedCount ?? 0));
    if (loadedCount > 0 && item.loadedAmmoDefId !== undefined) {
      const ammoDef = getAmmoDef(item.loadedAmmoDefId);
      if (ammoDef) {
        total += ammoDef.weightG * loadedCount;
      }
    }
    return total;
  }
  return def.weightG * Math.max(1, Math.trunc(item.quantity ?? 1));
}

export function getOperatorEncumbrance(
  operator: OperatorState,
  squadLoot: readonly ItemInstance[]
): OperatorEncumbrance {
  let carriedWeightG = 0;
  carriedWeightG += getItemInstanceWeightG(operator.loadout.weapon);
  carriedWeightG += getItemInstanceWeightG(operator.loadout.helmet);
  carriedWeightG += getItemInstanceWeightG(operator.loadout.vest);

  for (const med of operator.loadout.meds) {
    carriedWeightG += getItemInstanceWeightG(med);
  }
  for (const ammo of operator.loadout.ammoPool) {
    carriedWeightG += getItemInstanceWeightG(ammo);
  }
  for (const mag of operator.loadout.rigMags) {
    carriedWeightG += getItemInstanceWeightG(mag);
  }

  const poolLoaded = Math.max(0, Math.trunc(operator.poolLoadedCount ?? 0));
  if (poolLoaded > 0 && operator.poolLoadedAmmoDefId !== undefined) {
    const ammoDef = getAmmoDef(operator.poolLoadedAmmoDefId);
    if (ammoDef) {
      carriedWeightG += ammoDef.weightG * poolLoaded;
    }
  }

  let lootWeightG = 0;
  let lootItemCount = 0;
  for (const item of squadLoot) {
    if (item.carrierOperatorId === operator.id) {
      const w = getItemInstanceWeightG(item);
      lootWeightG += w;
      carriedWeightG += w;
      lootItemCount++;
    }
  }

  const maxWeightG = Math.max(
    1,
    Math.trunc(
      operator.carryCapacityG > 0
        ? operator.carryCapacityG
        : getOperatorMaxCarryCapacityG(operator.role, operator.level)
    )
  );
  const ratioBp = Math.floor((carriedWeightG * 10000) / maxWeightG);

  let tier: EncumbranceTier = 'NORMAL';
  let apPenalty = 0;
  let canSprint = true;
  if (ratioBp > 10000) {
    tier = 'OVERWEIGHT';
    apPenalty = 4;
    canSprint = false;
  } else if (ratioBp > 7000) {
    tier = 'HEAVY';
    apPenalty = 2;
    canSprint = true;
  }

  return {
    carriedWeightG,
    maxWeightG,
    lootWeightG,
    lootItemCount,
    ratioBp,
    tier,
    apPenalty,
    canSprint,
  };
}

export function getSquadWeightSummary(state: RaidState): SquadWeightSummary {
  let totalCarriedWeightG = 0;
  let totalMaxWeightG = 0;
  let totalLootWeightG = 0;
  const operators: OperatorWeightEntry[] = [];

  for (const op of state.operators) {
    const enc = getOperatorEncumbrance(op, state.squadLoot);
    operators.push({
      operatorId: op.id,
      name: op.name,
      status: op.status,
      ...enc,
    });
    if (op.status === 'ACTIVE') {
      totalCarriedWeightG += enc.carriedWeightG;
      totalMaxWeightG += enc.maxWeightG;
      totalLootWeightG += enc.lootWeightG;
    }
  }

  const ratioBp =
    totalMaxWeightG > 0 ? Math.floor((totalCarriedWeightG * 10000) / totalMaxWeightG) : 0;

  return {
    totalCarriedWeightG,
    totalMaxWeightG,
    totalLootWeightG,
    ratioBp,
    operators,
  };
}

function samePos(a: Vec3, b: Vec3): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

export function getExtractStatus(state: RaidState): RaidExtractStatus {
  const requiredTurns = Math.max(1, Math.trunc(state.rulesConfig.holdExtractTurns));
  const extracts: ExtractZoneStatus[] = state.extracts.map((zone) => {
    const operatorIdsInside: EntityId[] = [];
    const operators: ExtractOperatorHoldStatus[] = [];
    let maxHoldTurns = 0;

    for (const op of state.operators) {
      if (op.status !== 'ACTIVE') {
        continue;
      }
      if (!zone.tiles.some((tile) => samePos(tile, op.pos))) {
        continue;
      }
      operatorIdsInside.push(op.id);
      const holdTurns =
        zone.status === 'OPEN' && op.extractZoneId === zone.id
          ? Math.max(0, Math.trunc(op.extractHoldTurns))
          : 0;
      if (holdTurns > maxHoldTurns) {
        maxHoldTurns = holdTurns;
      }
      operators.push({
        operatorId: op.id,
        name: op.name,
        holdTurns,
        requiredTurns,
      });
    }

    return {
      id: zone.id,
      name: zone.name,
      kind: zone.kind,
      status: zone.status,
      tiles: zone.tiles.map((t) => ({ ...t })),
      operatorIdsInside,
      operators,
      maxHoldTurns,
      requiredTurns,
    };
  });

  return {
    powerActivated: state.powerSwitch.activated,
    holdExtractTurns: requiredTurns,
    extracts,
  };
}

function findUnitWithTeam(
  state: RaidState,
  unitId: EntityId
): { unit: UnitState; isOperator: boolean } | undefined {
  const op = state.operators.find((entry) => entry.id === unitId);
  if (op) {
    return { unit: op, isOperator: true };
  }
  const enemy = state.enemies.find((entry) => entry.id === unitId);
  if (enemy) {
    return { unit: enemy, isOperator: false };
  }
  return undefined;
}

function buildOccupiedKeysExcluding(state: RaidState, excludeUnitId: EntityId): Set<string> {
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

function coverRank(cover: CoverLevel): number {
  if (cover === 'FULL') return 2;
  if (cover === 'HALF') return 1;
  return 0;
}

export function previewMove(
  state: RaidState,
  unitId: EntityId,
  targetPos: Vec3,
  sprint = false
): DetailedMovePreview {
  const found = findUnitWithTeam(state, unitId);
  if (!found || found.unit.status !== 'ACTIVE') {
    return {
      ok: false,
      error: 'Unit not found or inactive.',
      path: [],
      apCost: 0,
      remainingAp: 0,
      triggersOverwatchUnitIds: [],
      usesStairs: false,
      noiseRadius: 0,
      destinationCover: 'NONE',
      destinationCoverByEnemyId: {},
      entersSwitch: false,
    };
  }

  const { unit, isOperator } = found;
  const enc = isOperator
    ? getOperatorEncumbrance(unit as OperatorState, state.squadLoot)
    : undefined;
  const overweight = enc?.tier === 'OVERWEIGHT';
  const analgesiaActive = Math.trunc(unit.analgesiaTurns) > 0;
  const occupiedKeys = buildOccupiedKeysExcluding(state, unit.id);

  const opts: MoveCostOptions = {
    sprint,
    overweight,
    fracturedLegs: unit.limbs.LEGS.fractured,
    blackedLegs: unit.limbs.LEGS.blacked,
    analgesiaActive,
    allowClosedDoors: false,
    occupiedKeys,
  };

  if (samePos(unit.pos, targetPos)) {
    return {
      ok: false,
      error: 'Already at target tile.',
      path: [{ ...unit.pos }],
      apCost: 0,
      remainingAp: unit.ap,
      triggersOverwatchUnitIds: [],
      usesStairs: false,
      noiseRadius: 0,
      destinationCover: 'NONE',
      destinationCoverByEnemyId: {},
      entersSwitch: samePos(targetPos, state.powerSwitch.pos),
    };
  }

  const pathResult = findPath(state.map, unit.pos, targetPos, opts);
  if (!pathResult) {
    let error = 'No valid path to target tile.';
    if (sprint && overweight) {
      error = 'Cannot sprint while overweight.';
    } else if (sprint && (unit.limbs.LEGS.fractured || unit.limbs.LEGS.blacked) && !analgesiaActive) {
      error = 'Cannot sprint with injured legs.';
    }
    return {
      ok: false,
      error,
      path: [],
      apCost: 0,
      remainingAp: unit.ap,
      triggersOverwatchUnitIds: [],
      usesStairs: false,
      noiseRadius: 0,
      destinationCover: 'NONE',
      destinationCoverByEnemyId: {},
      entersSwitch: false,
    };
  }

  const watchers: UnitState[] = isOperator
    ? state.enemies.filter((enemy) => enemy.status === 'ACTIVE')
    : state.operators.filter((op) => op.status === 'ACTIVE');

  let usesStairs = false;
  let maxNoise = 0;
  const triggerSet = new Set<EntityId>();

  for (let i = 1; i < pathResult.path.length; i++) {
    const prev = pathResult.path[i - 1]!;
    const curr = pathResult.path[i]!;
    const isStair = prev.z !== curr.z;
    if (isStair) {
      usesStairs = true;
    }
    const stepNoise = isStair
      ? sprint
        ? NOISE_STAIRS_SPRINT
        : NOISE_STAIRS_WALK
      : sprint
        ? NOISE_SPRINT
        : isOperator && enc && enc.tier !== 'NORMAL'
          ? NOISE_WALK_HEAVY
          : NOISE_WALK;
    if (stepNoise > maxNoise) {
      maxNoise = stepNoise;
    }

    for (const watcher of watchers) {
      if (!watcher.overwatch.active || triggerSet.has(watcher.id)) {
        continue;
      }
      const loaded = getLoadedAmmoState(watcher, state.rulesConfig.reloadMode);
      if (loaded.count <= 0) {
        continue;
      }
      const hasLos = hasLineOfSight(state.map, watcher.pos, curr);
      if (shouldTriggerOverwatch(watcher.overwatch, watcher.pos, curr, hasLos)) {
        triggerSet.add(watcher.id);
      }
    }
  }

  const triggersOverwatchUnitIds = Array.from(triggerSet).sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0
  );

  const destinationCoverByEnemyId: Record<EntityId, CoverLevel> = {};
  let destinationCover: CoverLevel = 'NONE';
  for (const watcher of watchers) {
    if (isOperator) {
      const fogState = state.fog[watcher.pos.z]?.[watcher.pos.y]?.[watcher.pos.x];
      if (fogState !== 'VISIBLE') {
        continue;
      }
    } else {
      if (!hasLineOfSight(state.map, unit.pos, watcher.pos)) {
        continue;
      }
    }
    const cov = resolveEffectiveCover(state.map, watcher.pos, targetPos);
    destinationCoverByEnemyId[watcher.id] = cov;
    if (coverRank(cov) > coverRank(destinationCover)) {
      destinationCover = cov;
    }
  }

  const extractZone = state.extracts.find((zone) =>
    zone.tiles.some((tile) => samePos(tile, targetPos))
  );
  const entersSwitch = samePos(targetPos, state.powerSwitch.pos);
  const remainingAp = unit.ap - pathResult.totalAp;
  const ok = remainingAp >= 0;

  const preview: DetailedMovePreview = {
    ok,
    path: pathResult.path,
    apCost: pathResult.totalAp,
    remainingAp,
    triggersOverwatchUnitIds,
    usesStairs,
    noiseRadius: maxNoise,
    destinationCover,
    destinationCoverByEnemyId,
    entersSwitch,
  };
  if (!ok) {
    preview.error = 'Insufficient AP for move.';
  }
  if (extractZone) {
    preview.entersExtractId = extractZone.id;
  }
  return preview;
}

export function previewShot(
  state: RaidState,
  attackerId: EntityId,
  targetId: EntityId,
  mode: FireMode
): DetailedShotPreview {
  const attackerFound = findUnitWithTeam(state, attackerId);
  const targetFound = findUnitWithTeam(state, targetId);

  const emptyResult = (error: string): DetailedShotPreview => ({
    ok: false,
    error,
    shooterId: attackerId,
    targetId,
    mode,
    apCost: 0,
    distanceTiles: 0,
    hasLos: false,
    coverLevel: 'NONE',
    baseAccBp: 0,
    finalHitChanceBp: 0,
    hitChanceBp: 0,
    penChanceBp: 0,
    rounds: 0,
    shotsFired: 0,
    burstRoundChancesBp: [],
    expectedDamage: 0,
    noiseRadius: 0,
    suppressed: false,
    limbOdds: [],
    modifiers: [],
  });

  if (!attackerFound || attackerFound.unit.status !== 'ACTIVE') {
    return emptyResult('Attacker not found or inactive.');
  }
  if (!targetFound || targetFound.unit.status !== 'ACTIVE') {
    return emptyResult('Target not found or inactive.');
  }
  if (attackerFound.unit.id === targetFound.unit.id) {
    return emptyResult('Cannot shoot self.');
  }
  if (attackerFound.isOperator === targetFound.isOperator) {
    return emptyResult('Cannot target friendly unit.');
  }

  const attacker = attackerFound.unit;
  const target = targetFound.unit;
  const weaponItem = attacker.loadout.weapon;
  if (!weaponItem) {
    return emptyResult('No weapon equipped.');
  }
  const weaponDef = getWeaponDef(weaponItem.defId);
  if (!weaponDef) {
    return emptyResult(`Unknown weapon definition: ${weaponItem.defId}`);
  }

  const loaded = getLoadedAmmoState(attacker, state.rulesConfig.reloadMode);
  const ammoDef = loaded.ammoDefId ? getAmmoDef(loaded.ammoDefId) : undefined;
  const hasLos = hasLineOfSight(state.map, attacker.pos, target.pos);
  const coverLevel = resolveEffectiveCover(state.map, attacker.pos, target.pos);

  if (!ammoDef || loaded.count <= 0) {
    return {
      ...emptyResult('No ammunition loaded.'),
      hasLos,
      coverLevel,
      baseAccBp: weaponDef.baseAccBp,
      noiseRadius: getGunshotNoiseRadius(weaponDef, weaponItem),
      ammoDefId: loaded.ammoDefId,
    };
  }

  const breakdown = computeShotBreakdown({
    attacker,
    defender: target,
    weaponDef,
    ammoDef,
    mode,
    coverLevel,
    hasLos,
    availableRounds: loaded.count,
  });

  const hasEnoughAp = attacker.ap >= breakdown.apCost;
  const ok = breakdown.ok && hasEnoughAp;
  const result: DetailedShotPreview = {
    ok,
    shooterId: attacker.id,
    targetId: target.id,
    mode,
    apCost: breakdown.apCost,
    distanceTiles: breakdown.distanceTiles,
    hasLos,
    coverLevel: breakdown.coverLevel,
    baseAccBp: breakdown.baseAccBp,
    finalHitChanceBp: breakdown.hitChanceBp,
    hitChanceBp: breakdown.hitChanceBp,
    penChanceBp: breakdown.penChanceBp,
    rounds: breakdown.shotsFired,
    shotsFired: breakdown.shotsFired,
    burstRoundChancesBp: [...breakdown.burstRoundChancesBp],
    ammoDefId: ammoDef.id,
    expectedDamage: breakdown.expectedDamage,
    noiseRadius: breakdown.noiseRadius,
    suppressed: breakdown.suppressed,
    limbOdds: breakdown.limbOdds.map((entry) => ({ ...entry })),
    modifiers: breakdown.modifiers.map((entry) => ({ ...entry })),
  };
  if (!breakdown.ok && breakdown.error) {
    result.error = breakdown.error;
  } else if (!hasEnoughAp) {
    result.error = `Insufficient AP (need ${breakdown.apCost}, have ${attacker.ap}).`;
  }
  return result;
}

export function previewOverwatch(
  state: RaidState,
  unitId: EntityId,
  facing: Vec2
): OverwatchPreview {
  const found = findUnitWithTeam(state, unitId);
  if (!found || found.unit.status !== 'ACTIVE') {
    return {
      ok: false,
      error: 'Unit not found or inactive.',
      reservedAp: 0,
      fireMode: 'SNAP',
      coveredTiles: [],
    };
  }
  const unit = found.unit;
  const fx = Math.trunc(facing.x);
  const fy = Math.trunc(facing.y);
  if (fx === 0 && fy === 0) {
    return {
      ok: false,
      error: 'Overwatch facing vector must be non-zero.',
      reservedAp: Math.max(0, Math.trunc(unit.ap)),
      fireMode: getOverwatchFireMode(unit.ap),
      coveredTiles: [],
    };
  }
  if (unit.ap < MIN_OVERWATCH_AP) {
    return {
      ok: false,
      error: `Overwatch requires at least ${MIN_OVERWATCH_AP} AP.`,
      reservedAp: Math.max(0, Math.trunc(unit.ap)),
      fireMode: 'SNAP',
      coveredTiles: [],
    };
  }

  const loaded = getLoadedAmmoState(unit, state.rulesConfig.reloadMode);
  if (!unit.loadout.weapon || loaded.count <= 0) {
    return {
      ok: false,
      error: 'Overwatch requires a loaded weapon.',
      reservedAp: unit.ap,
      fireMode: getOverwatchFireMode(unit.ap),
      coveredTiles: [],
    };
  }

  const range = Math.max(0, Math.floor(unit.visionRange));
  const rangeSq = range * range;
  const coveredTiles: Vec3[] = [];
  const minX = Math.max(0, unit.pos.x - range);
  const maxX = Math.min(state.map.width - 1, unit.pos.x + range);
  const minY = Math.max(0, unit.pos.y - range);
  const maxY = Math.min(state.map.height - 1, unit.pos.y + range);

  for (let z = 0; z < state.map.floors; z++) {
    if (Math.abs(z - unit.pos.z) > 1) {
      continue;
    }
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (x === unit.pos.x && y === unit.pos.y && z === unit.pos.z) {
          continue;
        }
        const dx = x - unit.pos.x;
        const dy = y - unit.pos.y;
        const dz = z - unit.pos.z;
        if (dx * dx + dy * dy + dz * dz > rangeSq) {
          continue;
        }
        const tilePos: Vec3 = { x, y, z };
        if (!isInOverwatchCone(unit.pos, { x: fx, y: fy }, tilePos)) {
          continue;
        }
        const tile = state.map.tiles[z]?.[y]?.[x];
        if (!tile || !tile.hasFloor) {
          continue;
        }
        if (hasLineOfSight(state.map, unit.pos, tilePos)) {
          coveredTiles.push(tilePos);
        }
      }
    }
  }

  return {
    ok: true,
    reservedAp: unit.ap,
    fireMode: getOverwatchFireMode(unit.ap),
    coveredTiles,
  };
}
