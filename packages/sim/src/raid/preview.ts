import { computeShotBreakdown, getGunshotNoiseRadius, getLoadedAmmoState, getMoveStepNoise, getOverwatchFireMode, integerDistanceTiles, isInOverwatchCone, MIN_OVERWATCH_AP, shouldTriggerOverwatch } from '../combat';
import { getAmmoDef, getAttachedModDefs, getThrowableDef, getWeaponDef } from '../data/catalog';
import {
  getItemInstanceWeightG,
  getOperatorBackpackSpace,
  getOperatorRigSpace,
} from '../data/inventory';
import { getPerkModifiers } from '../data/perks';
import { getOperatorMaxCarryCapacityG } from '../data/roles';
import { buildSmokeTileKeySet, findPath, hasLineOfSight, posKey, resolveEffectiveCover } from '../map';
import type { MoveCostOptions } from '../map';
import type { BasisPoints, EntityId, Grams, ItemInstanceId, Vec2, Vec3 } from '../types/common';
import type { ItemInstance } from '../types/items';
import type { CoverLevel, ExtractStatus, MapGrid } from '../types/map';
import type {
  MoveDestinationTarget,
  MovePreview,
  RaidState,
  ShotPreview,
  ThrowPreview,
} from '../types/raid';
import type { FireMode, LimbZone, OperatorState, UnitState } from '../types/unit';

export type EncumbranceTier = 'NORMAL' | 'HEAVY' | 'OVERWEIGHT';

export interface OperatorEncumbrance {
  carriedWeightG: Grams;
  maxWeightG: Grams;
  lootWeightG: Grams;
  lootItemCount: number;
  lootUsedSlots: number;
  backpackMaxSlots: number;
  rigUsedSlots: number;
  rigMaxSlots: number;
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
  destinationTargets: MoveDestinationTarget[];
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

export function getOperatorEncumbrance(
  operator: OperatorState,
  squadLoot: readonly ItemInstance[]
): OperatorEncumbrance {
  let carriedWeightG = 0;
  carriedWeightG += getItemInstanceWeightG(operator.loadout.weapon);
  carriedWeightG += getItemInstanceWeightG(operator.loadout.helmet);
  carriedWeightG += getItemInstanceWeightG(operator.loadout.vest);
  carriedWeightG += getItemInstanceWeightG(operator.loadout.rig);
  carriedWeightG += getItemInstanceWeightG(operator.loadout.backpack);

  for (const med of operator.loadout.meds) {
    carriedWeightG += getItemInstanceWeightG(med);
  }
  for (const ammo of operator.loadout.ammoPool) {
    carriedWeightG += getItemInstanceWeightG(ammo);
  }
  for (const mag of operator.loadout.rigMags) {
    carriedWeightG += getItemInstanceWeightG(mag);
  }
  for (const thr of operator.loadout.throwables ?? []) {
    carriedWeightG += getItemInstanceWeightG(thr);
  }
  for (const key of operator.loadout.keys ?? []) {
    carriedWeightG += getItemInstanceWeightG(key);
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

  const rigSpace = getOperatorRigSpace(operator.loadout, operator.perks);
  const backpackSpace = getOperatorBackpackSpace(
    operator.id,
    operator.loadout,
    squadLoot,
    operator.perks
  );

  const maxWeightG = Math.max(
    1,
    Math.trunc(
      operator.carryCapacityG > 0
        ? operator.carryCapacityG
        : getOperatorMaxCarryCapacityG(
            operator.role,
            operator.level,
            operator.loadout,
            operator.perks
          )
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
    apPenalty = Math.max(0, 2 - getPerkModifiers(operator.perks).heavyApPenaltyReduction);
    canSprint = true;
  }

  return {
    carriedWeightG,
    maxWeightG,
    lootWeightG,
    lootItemCount,
    lootUsedSlots: backpackSpace.usedSlots,
    backpackMaxSlots: backpackSpace.maxSlots,
    rigUsedSlots: rigSpace.usedSlots,
    rigMaxSlots: rigSpace.maxSlots,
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
      destinationTargets: [],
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
    walkApDiscount: isOperator ? getPerkModifiers(unit.perks).walkApDiscount : 0,
  };

  if (samePos(unit.pos, targetPos)) {
    return {
      ok: false,
      error: 'Already at target tile.',
      path: [{ ...unit.pos }],
      apCost: 0,
      remainingAp: unit.ap,
      triggersOverwatchUnitIds: [],
      destinationTargets: [],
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
      destinationTargets: [],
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

  const smokeKeys = buildSmokeTileKeySet(state.smokeClouds);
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
    const stepNoise = getMoveStepNoise(
      isStair,
      sprint,
      Boolean(isOperator && enc && enc.tier !== 'NORMAL'),
      isOperator ? unit.perks : undefined
    );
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
      const hasLos = hasLineOfSight(state.map, watcher.pos, curr, smokeKeys);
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
  const destinationTargets: MoveDestinationTarget[] = [];
  const weaponDef = unit.loadout.weapon ? getWeaponDef(unit.loadout.weapon.defId) : undefined;
  const modRangeBonus = unit.loadout.weapon
    ? getAttachedModDefs(unit.loadout.weapon).reduce((sum, m) => sum + (m.rangeBonus ?? 0), 0)
    : 0;
  const loadedForMove = getLoadedAmmoState(unit, state.rulesConfig.reloadMode);
  const moveAmmoDef = loadedForMove.ammoDefId ? getAmmoDef(loadedForMove.ammoDefId) : undefined;
  const weaponMaxRange = weaponDef
    ? Math.max(1, weaponDef.rangeTiles + modRangeBonus + Math.trunc(moveAmmoDef?.maxRangeDelta ?? 0))
    : unit.visionRange;

  for (const watcher of watchers) {
    if (isOperator) {
      const fogState = state.fog[watcher.pos.z]?.[watcher.pos.y]?.[watcher.pos.x];
      if (fogState !== 'VISIBLE') {
        continue;
      }
    } else {
      if (!hasLineOfSight(state.map, unit.pos, watcher.pos, smokeKeys)) {
        continue;
      }
    }
    const cov = resolveEffectiveCover(state.map, watcher.pos, targetPos);
    destinationCoverByEnemyId[watcher.id] = cov;
    if (coverRank(cov) > coverRank(destinationCover)) {
      destinationCover = cov;
    }
    if (isOperator && hasLineOfSight(state.map, targetPos, watcher.pos, smokeKeys)) {
      const targetCover = resolveEffectiveCover(state.map, targetPos, watcher.pos);
      const distanceTiles = integerDistanceTiles(targetPos, watcher.pos);
      destinationTargets.push({
        unitId: watcher.id,
        coverLevel: targetCover,
        flanked: targetCover === 'NONE',
        distanceTiles,
        inWeaponRange: distanceTiles <= weaponMaxRange,
      });
    }
  }
  destinationTargets.sort((a, b) => (a.unitId < b.unitId ? -1 : a.unitId > b.unitId ? 1 : 0));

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
    destinationTargets,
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
  mode: FireMode,
  targetLimb?: LimbZone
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
  const smokeKeys = buildSmokeTileKeySet(state.smokeClouds);
  const hasLos = hasLineOfSight(state.map, attacker.pos, target.pos, smokeKeys);
  const coverLevel = resolveEffectiveCover(state.map, attacker.pos, target.pos);

  if (!ammoDef || loaded.count <= 0) {
    return {
      ...emptyResult('No ammunition loaded.'),
      hasLos,
      coverLevel,
      baseAccBp: weaponDef.baseAccBp,
      noiseRadius: getGunshotNoiseRadius(weaponDef, weaponItem, ammoDef),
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
    targetLimb,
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
    ...(breakdown.targetLimb ? { targetLimb: breakdown.targetLimb } : {}),
    baseAccBp: breakdown.baseAccBp,
    finalHitChanceBp: breakdown.hitChanceBp,
    hitChanceBp: breakdown.hitChanceBp,
    penChanceBp: breakdown.penChanceBp,
    rounds: breakdown.shotsFired,
    shotsFired: breakdown.shotsFired,
    pelletsPerShot: breakdown.pelletsPerShot,
    effectiveOptimalRange: breakdown.effectiveOptimalRange,
    effectiveMaxRange: breakdown.effectiveMaxRange,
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

  const smokeKeys = buildSmokeTileKeySet(state.smokeClouds);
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
        if (hasLineOfSight(state.map, unit.pos, tilePos, smokeKeys)) {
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

export function getThrowableAoeTiles(
  map: MapGrid,
  center: Vec3,
  radiusTiles: number,
  shape: 'circle' | 'square'
): Vec3[] {
  const tiles: Vec3[] = [];
  const r = Math.max(0, Math.trunc(radiusTiles));
  const rSq = r * r;
  const z = center.z;
  if (z < 0 || z >= map.floors) {
    return tiles;
  }
  const minX = Math.max(0, center.x - r);
  const maxX = Math.min(map.width - 1, center.x + r);
  const minY = Math.max(0, center.y - r);
  const maxY = Math.min(map.height - 1, center.y + r);

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const dx = x - center.x;
      const dy = y - center.y;
      if (shape === 'circle' && dx * dx + dy * dy > rSq) {
        continue;
      }
      const tile = map.tiles[z]?.[y]?.[x];
      if (!tile || !tile.hasFloor) {
        continue;
      }
      const tilePos: Vec3 = { x, y, z };
      // No smoke blocking here: walls block blasts/smoke/flashes, not smoke itself.
      if (hasLineOfSight(map, center, tilePos)) {
        tiles.push(tilePos);
      }
    }
  }
  return tiles;
}

export function previewThrow(
  state: RaidState,
  unitId: EntityId,
  itemId: ItemInstanceId,
  targetPos: Vec3
): ThrowPreview {
  const found = findUnitWithTeam(state, unitId);
  const emptyPreview = (
    error: string,
    defId = '',
    throwableKind: ThrowPreview['throwableKind'] = 'frag'
  ): ThrowPreview => ({
    ok: false,
    error,
    throwerId: unitId,
    itemId,
    defId,
    throwableKind,
    apCost: 0,
    distanceTiles: 0,
    maxRangeTiles: 0,
    hasLos: false,
    targetPos: { x: targetPos.x, y: targetPos.y, z: targetPos.z },
    affectedTiles: [],
    affectedUnitIds: [],
    friendlyFireUnitIds: [],
    noiseRadius: 0,
  });

  if (!found || found.unit.status !== 'ACTIVE') {
    return emptyPreview('Unit not found or inactive.');
  }
  const thrower = found.unit;
  const item = found.isOperator
    ? (thrower.loadout.throwables ?? []).find((t) => t.id === itemId) ??
      state.squadLoot.find((t) => t.id === itemId && t.carrierOperatorId === thrower.id)
    : (thrower.loadout.throwables ?? []).find((t) => t.id === itemId);
  if (!item) {
    return emptyPreview('Throwable not carried by unit.');
  }
  const def = getThrowableDef(item.defId);
  if (!def) {
    return emptyPreview(`Unknown throwable definition: ${item.defId}`, item.defId);
  }

  const dx = Math.trunc(targetPos.x) - thrower.pos.x;
  const dy = Math.trunc(targetPos.y) - thrower.pos.y;
  const dz = Math.trunc(targetPos.z) - thrower.pos.z;
  const distSq = dx * dx + dy * dy;
  const distanceTiles = integerDistanceTiles(thrower.pos, targetPos);
  const targetTile = state.map.tiles[targetPos.z]?.[targetPos.y]?.[targetPos.x];
  const hasLos =
    Boolean(targetTile && targetTile.hasFloor) &&
    hasLineOfSight(state.map, thrower.pos, targetPos);
  const affectedTiles =
    targetTile && targetTile.hasFloor
      ? getThrowableAoeTiles(state.map, targetPos, def.aoeRadiusTiles, def.aoeShape)
      : [];
  const aoeKeySet = new Set(affectedTiles.map(posKey));

  const affectedUnitIds: EntityId[] = [];
  const friendlyFireUnitIds: EntityId[] = [];

  if (found.isOperator) {
    for (const unit of state.operators) {
      if (unit.status !== 'ACTIVE') continue;
      if (aoeKeySet.has(posKey(unit.pos))) {
        affectedUnitIds.push(unit.id);
        friendlyFireUnitIds.push(unit.id);
      }
    }
    for (const enemy of state.enemies) {
      if (enemy.status !== 'ACTIVE') continue;
      const fogState = state.fog[enemy.pos.z]?.[enemy.pos.y]?.[enemy.pos.x];
      if (fogState === 'VISIBLE' && aoeKeySet.has(posKey(enemy.pos))) {
        affectedUnitIds.push(enemy.id);
      }
    }
  } else {
    for (const enemy of state.enemies) {
      if (enemy.status !== 'ACTIVE') continue;
      if (aoeKeySet.has(posKey(enemy.pos))) {
        affectedUnitIds.push(enemy.id);
        friendlyFireUnitIds.push(enemy.id);
      }
    }
    for (const unit of state.operators) {
      if (unit.status !== 'ACTIVE') continue;
      if (aoeKeySet.has(posKey(unit.pos))) {
        affectedUnitIds.push(unit.id);
      }
    }
  }

  const pMods = found.isOperator ? getPerkModifiers(thrower.perks) : null;
  const effMaxRange = def.maxRangeTiles + (pMods?.grenadeRangeBonus ?? 0);
  const effApCost = Math.max(1, def.apCost - (pMods?.grenadeApDiscount ?? 0));

  let error: string | undefined;
  if (!targetTile || !targetTile.hasFloor) {
    error = 'Target tile has no floor.';
  } else if (Math.abs(dz) > 1) {
    error = 'Cannot throw across more than 1 floor.';
  } else if (distSq > effMaxRange * effMaxRange) {
    error = `Target out of range (max ${effMaxRange} tiles).`;
  } else if (!hasLos) {
    error = 'No line of sight to target tile.';
  } else if (thrower.ap < effApCost) {
    error = `Insufficient AP (need ${effApCost}, have ${thrower.ap}).`;
  }

  const preview: ThrowPreview = {
    ok: error === undefined,
    throwerId: thrower.id,
    itemId: item.id,
    defId: def.id,
    throwableKind: def.throwableKind,
    apCost: effApCost,
    distanceTiles,
    maxRangeTiles: effMaxRange,
    hasLos,
    targetPos: { x: targetPos.x, y: targetPos.y, z: targetPos.z },
    affectedTiles,
    affectedUnitIds,
    friendlyFireUnitIds,
    noiseRadius: def.noiseRadius,
  };
  if (error !== undefined) {
    preview.error = error;
  }
  return preview;
}
