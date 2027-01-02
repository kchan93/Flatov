import {
  ENEMY_PROXIMITY_DETECT_SQ,
  MIN_OVERWATCH_AP,
  computeShotBreakdown,
  getLoadedAmmoState,
  getMedApCost,
  getReloadApCost,
  isInForwardVisionCone,
  isInOverwatchCone,
} from '../combat';
import {
  getAmmoDef,
  getMagDef,
  getMedDef,
  getThrowableDef,
  getWeaponDef,
  isMagCompatibleWithWeapon,
} from '../data/catalog';
import {
  buildSmokeTileKeySet,
  findPath,
  getReachableTiles,
  hasLineOfSight,
  posKey,
  resolveEffectiveCover,
} from '../map';
import type { ReachableTile } from '../map';
import { previewThrow } from '../raid/preview';
import { EDGE_DELTAS, EDGE_DIRS } from '../types/common';
import type { EdgeDir, EntityId, Vec2, Vec3 } from '../types/common';
import type { CoverLevel, MapGrid } from '../types/map';
import type { RaidCommand, RaidState } from '../types/raid';
import type { EnemyState, FireMode, OperatorState } from '../types/unit';

export const MAX_AI_ACTIONS_PER_TURN = 8;

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function tileIndex(map: MapGrid, pos: Vec3): number {
  return (pos.z * map.height + pos.y) * map.width + pos.x;
}

function samePos(a: Vec3, b: Vec3): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

function distSq(a: Vec3, b: Vec3): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  return dx * dx + dy * dy + dz * dz * 4;
}

function sign(v: number): number {
  if (v > 0) return 1;
  if (v < 0) return -1;
  return 0;
}

function coverScore(cover: CoverLevel): number {
  if (cover === 'FULL') return 30;
  if (cover === 'HALF') return 16;
  return 0;
}

function buildOccupiedKeys(state: RaidState, excludeId: EntityId): Set<string> {
  const keys = new Set<string>();
  for (const op of state.operators) {
    if (op.status === 'ACTIVE' && op.id !== excludeId) {
      keys.add(posKey(op.pos));
    }
  }
  for (const enemy of state.enemies) {
    if (enemy.status === 'ACTIVE' && enemy.id !== excludeId) {
      keys.add(posKey(enemy.pos));
    }
  }
  return keys;
}

export function getSortedActiveEnemies(state: RaidState): EnemyState[] {
  return state.enemies
    .filter((enemy) => enemy.status === 'ACTIVE')
    .sort((a, b) => compareIds(a.id, b.id));
}

export function canEnemySeePos(
  map: MapGrid,
  enemy: Pick<EnemyState, 'pos' | 'facing' | 'visionRange' | 'aiState'>,
  targetPos: Vec3,
  smokeKeys?: ReadonlySet<string>
): boolean {
  const dx = Math.trunc(targetPos.x) - Math.trunc(enemy.pos.x);
  const dy = Math.trunc(targetPos.y) - Math.trunc(enemy.pos.y);
  const dz = Math.trunc(targetPos.z) - Math.trunc(enemy.pos.z);
  const rangeSq = enemy.visionRange * enemy.visionRange;
  if (dx * dx + dy * dy + dz * dz > rangeSq) {
    return false;
  }
  if (!hasLineOfSight(map, enemy.pos, targetPos, smokeKeys)) {
    return false;
  }
  if (enemy.aiState === 'PATROL') {
    if (dz === 0 && dx * dx + dy * dy <= ENEMY_PROXIMITY_DETECT_SQ) {
      return true;
    }
    return isInForwardVisionCone(enemy.pos, enemy.facing, targetPos);
  }
  return true;
}

function getVisibleOperators(state: RaidState, enemy: EnemyState): OperatorState[] {
  const smokeKeys = buildSmokeTileKeySet(state.smokeClouds);
  const visible: OperatorState[] = [];
  for (const op of state.operators) {
    if (op.status !== 'ACTIVE') {
      continue;
    }
    if (canEnemySeePos(state.map, enemy, op.pos, smokeKeys)) {
      visible.push(op);
    }
  }
  return visible.sort((a, b) => compareIds(a.id, b.id));
}

function isBleeding(enemy: EnemyState): boolean {
  return (
    enemy.limbs.HEAD.bleeding ||
    enemy.limbs.THORAX.bleeding ||
    enemy.limbs.ARMS.bleeding ||
    enemy.limbs.LEGS.bleeding
  );
}

function findUsableBleedMed(enemy: EnemyState): { itemId: EntityId; apCost: number } | null {
  for (const item of enemy.loadout.meds) {
    const def = getMedDef(item.defId);
    if (!def || !def.clearsBleed) {
      continue;
    }
    const charges = Math.trunc(item.charges ?? def.charges);
    if (charges <= 0) {
      continue;
    }
    const apCost = getMedApCost(def, enemy.role);
    if (def.medKind === 'bandage') {
      return { itemId: item.id, apCost };
    }
  }
  for (const item of enemy.loadout.meds) {
    const def = getMedDef(item.defId);
    if (!def || !def.clearsBleed) {
      continue;
    }
    const charges = Math.trunc(item.charges ?? def.charges);
    if (charges <= 0) {
      continue;
    }
    return { itemId: item.id, apCost: getMedApCost(def, enemy.role) };
  }
  return null;
}

function chooseReloadCommand(state: RaidState, enemy: EnemyState): RaidCommand | null {
  const weapon = enemy.loadout.weapon;
  if (!weapon) {
    return null;
  }
  const weaponDef = getWeaponDef(weapon.defId);
  if (!weaponDef) {
    return null;
  }

  const apCost = getReloadApCost('RELOAD_TACTICAL', enemy, weaponDef);
  if (enemy.ap < apCost) {
    return null;
  }
  let bestMagId: EntityId | undefined;
  let bestCount = 0;
  for (const mag of enemy.loadout.rigMags) {
    if (mag.id === enemy.activeMagItemId) {
      continue;
    }
    if (!isMagCompatibleWithWeapon(mag.defId, weaponDef.id)) {
      continue;
    }
    const magDef = getMagDef(mag.defId);
    if (!magDef) {
      continue;
    }
    const cnt = Math.trunc(mag.loadedCount ?? 0);
    if (cnt > bestCount) {
      bestCount = cnt;
      bestMagId = mag.id;
    }
  }
  if (!bestMagId) {
    return null;
  }
  return { type: 'RELOAD_TACTICAL', unitId: enemy.id, magItemId: bestMagId };
}

function chooseBestShot(
  state: RaidState,
  enemy: EnemyState,
  visibleOps: readonly OperatorState[],
  fromPos: Vec3 = enemy.pos,
  availableAp: number = enemy.ap
): { cmd: RaidCommand; score: number; apCost: number; hitChanceBp: number } | null {
  const weapon = enemy.loadout.weapon;
  if (!weapon) {
    return null;
  }
  const weaponDef = getWeaponDef(weapon.defId);
  if (!weaponDef) {
    return null;
  }
  const loaded = getLoadedAmmoState(enemy, state.rulesConfig.reloadMode);
  const ammoDef = loaded.ammoDefId ? getAmmoDef(loaded.ammoDefId) : undefined;
  if (!ammoDef || loaded.count <= 0) {
    return null;
  }

  const attackerView: EnemyState = { ...enemy, pos: fromPos };
  const modes: readonly FireMode[] =
    weaponDef.burstCount > 0 ? ['BURST', 'AIMED', 'SNAP'] : ['AIMED', 'SNAP'];

  let best: {
    cmd: RaidCommand;
    score: number;
    apCost: number;
    hitChanceBp: number;
    targetIdx: number;
    modeRank: number;
  } | null = null;

  const smokeKeys = buildSmokeTileKeySet(state.smokeClouds);
  for (const target of visibleOps) {
    if (!hasLineOfSight(state.map, fromPos, target.pos, smokeKeys)) {
      continue;
    }
    const coverLevel = resolveEffectiveCover(state.map, fromPos, target.pos);
    const targetIdx = tileIndex(state.map, target.pos);
    const targetLowHp = target.limbs.THORAX.hp <= 35 || target.limbs.HEAD.hp <= 20 ? 15 : 0;

    for (let m = 0; m < modes.length; m++) {
      const mode = modes[m]!;
      const breakdown = computeShotBreakdown({
        attacker: attackerView,
        defender: target,
        weaponDef,
        ammoDef,
        mode,
        coverLevel,
        hasLos: true,
        availableRounds: loaded.count,
      });
      if (!breakdown.ok || availableAp < breakdown.apCost) {
        continue;
      }
      // Integer utility: prioritize expected damage, hit chance, low-HP finishes, and AP efficiency.
      const score =
        breakdown.expectedDamage * 4 +
        Math.floor(breakdown.hitChanceBp / 200) +
        targetLowHp +
        (enemy.pos.z > target.pos.z ? 12 : 0);

      const modeRank = mode === 'BURST' ? 0 : mode === 'AIMED' ? 1 : 2;
      if (
        !best ||
        score > best.score ||
        (score === best.score && targetIdx < best.targetIdx) ||
        (score === best.score && targetIdx === best.targetIdx && modeRank < best.modeRank)
      ) {
        best = {
          cmd: { type: 'SHOOT', unitId: enemy.id, targetId: target.id, mode },
          score,
          apCost: breakdown.apCost,
          hitChanceBp: breakdown.hitChanceBp,
          targetIdx,
          modeRank,
        };
      }
    }
  }

  return best
    ? { cmd: best.cmd, score: best.score, apCost: best.apCost, hitChanceBp: best.hitChanceBp }
    : null;
}

function getFloorTwoStairTiles(map: MapGrid): Vec3[] {
  const stairs: Vec3[] = [];
  const z = 1;
  if (z >= map.floors) {
    return stairs;
  }
  const layer = map.tiles[z];
  if (!layer) {
    return stairs;
  }
  for (let y = 0; y < map.height; y++) {
    const row = layer[y];
    if (!row) continue;
    for (let x = 0; x < map.width; x++) {
      const tile = row[x];
      if (tile && tile.walkable && tile.hasFloor && tile.stairTo) {
        stairs.push({ x, y, z });
      }
    }
  }
  return stairs;
}

function getNearestStairFacing(
  map: MapGrid,
  origin: Vec3,
  visionRange: number,
  stairTiles: readonly Vec3[]
): { facing: Vec2; distSq: number } | null {
  const rangeSq = visionRange * visionRange;
  let best: { facing: Vec2; distSq: number; idx: number } | null = null;
  for (const st of stairTiles) {
    if (samePos(origin, st)) {
      continue;
    }
    const dx = st.x - origin.x;
    const dy = st.y - origin.y;
    const dz = st.z - origin.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > rangeSq) {
      continue;
    }
    if (!hasLineOfSight(map, origin, st)) {
      continue;
    }
    const facing: Vec2 = { x: sign(dx), y: sign(dy) };
    if (facing.x === 0 && facing.y === 0) {
      continue;
    }
    if (!isInOverwatchCone(origin, facing, st)) {
      continue;
    }
    const idx = tileIndex(map, st);
    if (!best || d2 < best.distSq || (d2 === best.distSq && idx < best.idx)) {
      best = { facing, distSq: d2, idx };
    }
  }
  return best ? { facing: best.facing, distSq: best.distSq } : null;
}

function getAdjacentClosedDoorToStep(
  map: MapGrid,
  from: Vec3,
  next: Vec3
): { pos: Vec3; dir: EdgeDir } | null {
  if (from.z !== next.z) {
    return null;
  }
  const dx = next.x - from.x;
  const dy = next.y - from.y;
  if (Math.abs(dx) + Math.abs(dy) !== 1) {
    return null;
  }
  const tile = map.tiles[from.z]?.[from.y]?.[from.x];
  if (!tile) {
    return null;
  }
  for (const dir of EDGE_DIRS) {
    const delta = EDGE_DELTAS[dir];
    if (delta.x === dx && delta.y === dy && tile.edges[dir] === 'door_closed') {
      return { pos: { ...from }, dir };
    }
  }
  return null;
}

function sliceAffordablePath(
  map: MapGrid,
  fullPath: readonly Vec3[],
  maxAp: number
): Vec3[] | null {
  if (fullPath.length < 2 || maxAp <= 0) {
    return null;
  }
  let usedAp = 0;
  const prefix: Vec3[] = [{ ...fullPath[0]! }];
  for (let i = 1; i < fullPath.length; i++) {
    const prev = fullPath[i - 1]!;
    const curr = fullPath[i]!;
    const stepAp =
      prev.z !== curr.z
        ? 3
        : Math.abs(curr.x - prev.x) === 1 && Math.abs(curr.y - prev.y) === 1
          ? 3
          : 2;
    if (usedAp + stepAp > maxAp) {
      break;
    }
    const tile = map.tiles[curr.z]?.[curr.y]?.[curr.x];
    if (!tile || !tile.walkable || !tile.hasFloor) {
      break;
    }
    if (getAdjacentClosedDoorToStep(map, prev, curr)) {
      break;
    }
    usedAp += stepAp;
    prefix.push({ ...curr });
  }
  return prefix.length >= 2 ? prefix : null;
}

function planMoveTowardGoal(
  state: RaidState,
  enemy: EnemyState,
  goal: Vec3,
  occupiedKeys: ReadonlySet<string>
): RaidCommand | null {
  if (samePos(enemy.pos, goal) || enemy.ap <= 0) {
    return null;
  }

  const direct = findPath(state.map, enemy.pos, goal, {
    occupiedKeys,
    allowClosedDoors: false,
  });
  if (direct && direct.path.length >= 2) {
    const prefix = sliceAffordablePath(state.map, direct.path, enemy.ap);
    if (prefix) {
      return { type: 'MOVE', unitId: enemy.id, path: prefix, sprint: false };
    }
    return null;
  }

  // Fallback: check if a closed door lies on the optimal path and open it if affordable.
  const viaDoors = findPath(state.map, enemy.pos, goal, {
    occupiedKeys,
    allowClosedDoors: true,
  });
  if (viaDoors && viaDoors.path.length >= 2) {
    const door = getAdjacentClosedDoorToStep(state.map, viaDoors.path[0]!, viaDoors.path[1]!);
    if (door && enemy.ap >= 1) {
      return { type: 'TOGGLE_DOOR', unitId: enemy.id, pos: door.pos, dir: door.dir };
    }
    const prefix = sliceAffordablePath(state.map, viaDoors.path, enemy.ap);
    if (prefix) {
      return { type: 'MOVE', unitId: enemy.id, path: prefix, sprint: false };
    }
  }

  return null;
}

function bestCoverAtPos(
  map: MapGrid,
  pos: Vec3,
  threats: readonly Vec3[]
): CoverLevel {
  if (threats.length === 0) {
    return 'NONE';
  }
  let worst: CoverLevel = 'FULL';
  for (const threat of threats) {
    const cov = resolveEffectiveCover(map, threat, pos);
    if (cov === 'NONE') {
      return 'NONE';
    }
    if (cov === 'HALF') {
      worst = 'HALF';
    }
  }
  return worst;
}

function pickBestCoverTile(
  state: RaidState,
  enemy: EnemyState,
  reachable: readonly ReachableTile[],
  threats: readonly Vec3[],
  reserveAp: number,
  preferHighGround: boolean
): ReachableTile | null {
  let bestTile: ReachableTile | null = null;
  let bestScore = -100000;
  let bestIdx = Number.MAX_SAFE_INTEGER;

  for (const cand of reachable) {
    if (enemy.ap - cand.apCost < reserveAp) {
      continue;
    }
    const cov = bestCoverAtPos(state.map, cand.pos, threats);
    let score = coverScore(cov) * 3;
    if (preferHighGround && cand.pos.z === 1) {
      score += 36;
    }
    if (threats.length > 0) {
      let minDist = Number.MAX_SAFE_INTEGER;
      for (const threat of threats) {
        const d2 = distSq(cand.pos, threat);
        if (d2 < minDist) minDist = d2;
      }
      // Prefer staying within safe midrange (4..10 tiles) rather than point-blank.
      if (minDist >= 16 && minDist <= 100) {
        score += 18;
      } else if (minDist < 9) {
        score -= 10;
      }
    }
    const idx = tileIndex(state.map, cand.pos);
    if (score > bestScore || (score === bestScore && idx < bestIdx)) {
      bestScore = score;
      bestTile = cand;
      bestIdx = idx;
    }
  }

  return bestTile;
}

function chooseTacticalGuardTile(
  state: RaidState,
  enemy: EnemyState,
  reachable: readonly ReachableTile[],
  stairTiles: readonly Vec3[],
  alertPos: Vec3 | undefined
): { tile: ReachableTile; facing: Vec2; score: number } | null {
  let best: { tile: ReachableTile; facing: Vec2; score: number; idx: number } | null = null;

  for (const cand of reachable) {
    const remainingAp = enemy.ap - cand.apCost;
    if (remainingAp < MIN_OVERWATCH_AP) {
      continue;
    }
    const stairWatch = getNearestStairFacing(state.map, cand.pos, enemy.visionRange, stairTiles);
    let facing: Vec2 | null = stairWatch ? stairWatch.facing : null;
    let score = 0;

    if (cand.pos.z === 1) {
      score += 50;
    }
    if (stairWatch) {
      score += 40 - Math.min(20, Math.floor(stairWatch.distSq / 4));
    }
    if (alertPos) {
      const cov = resolveEffectiveCover(state.map, alertPos, cand.pos);
      score += coverScore(cov) * 2;
      if (!facing) {
        const dx = alertPos.x - cand.pos.x;
        const dy = alertPos.y - cand.pos.y;
        if (dx !== 0 || dy !== 0) {
          facing = { x: sign(dx), y: sign(dy) };
        }
      }
    } else if (stairTiles.length > 0 && !facing) {
      const st = stairTiles[0]!;
      const dx = st.x - cand.pos.x;
      const dy = st.y - cand.pos.y;
      if (dx !== 0 || dy !== 0) {
        facing = { x: sign(dx), y: sign(dy) };
      }
    }
    if (!facing) {
      continue;
    }
    // Prefer remaining AP >= 6 for AIMED overwatch.
    if (remainingAp >= 6) {
      score += 12;
    }

    const idx = tileIndex(state.map, cand.pos);
    if (!best || score > best.score || (score === best.score && idx < best.idx)) {
      best = { tile: cand, facing, score, idx };
    }
  }

  return best ? { tile: best.tile, facing: best.facing, score: best.score } : null;
}

function hasAnyThreatLos(
  map: MapGrid,
  tilePos: Vec3,
  threats: readonly Vec3[],
  smokeKeys: ReadonlySet<string>
): boolean {
  for (let i = 0; i < threats.length; i++) {
    if (hasLineOfSight(map, threats[i]!, tilePos, smokeKeys)) {
      return true;
    }
  }
  return false;
}

function chooseBestGrenadeThrow(
  state: RaidState,
  enemy: EnemyState,
  visibleOps: readonly OperatorState[]
): { itemId: string; targetPos: Vec3; score: number } | null {
  const throwables = enemy.loadout.throwables ?? [];
  if (throwables.length === 0 || visibleOps.length === 0) {
    return null;
  }

  let best: { itemId: string; targetPos: Vec3; score: number; idx: number } | null = null;
  for (const item of throwables) {
    const def = getThrowableDef(item.defId);
    if (!def || (def.throwableKind !== 'frag' && def.throwableKind !== 'flash')) {
      continue;
    }
    if (enemy.ap < def.apCost) {
      continue;
    }
    for (const op of visibleOps) {
      const prev = previewThrow(state, enemy.id, item.id, op.pos);
      if (!prev.ok || prev.friendlyFireUnitIds.length > 0) {
        continue;
      }
      const affectedSet = new Set(prev.affectedUnitIds);
      let hitOpCount = 0;
      for (const candOp of visibleOps) {
        if (affectedSet.has(candOp.id)) {
          hitOpCount++;
        }
      }
      const targetInFullCover =
        resolveEffectiveCover(state.map, enemy.pos, op.pos) === 'FULL';
      if (hitOpCount < 2 && !(hitOpCount >= 1 && targetInFullCover)) {
        continue;
      }
      const basePerOp = def.throwableKind === 'frag' ? (def.damage ?? 0) * 3 : 140;
      const score = hitOpCount * basePerOp + (targetInFullCover ? 80 : 0);
      const idx = tileIndex(state.map, op.pos);
      if (!best || score > best.score || (score === best.score && idx < best.idx)) {
        best = { itemId: item.id, targetPos: { ...op.pos }, score, idx };
      }
    }
  }

  return best ? { itemId: best.itemId, targetPos: best.targetPos, score: best.score } : null;
}

/**
 * Pure deterministic utility-scored AI planner choosing the next single command for `enemyId`.
 * Guarantees integer scoring and lowest `(z, y, x)` tile-index tie-breaking.
 */
export function chooseNextEnemyCommand(state: RaidState, enemyId: EntityId): RaidCommand | null {
  const enemy = state.enemies.find((e) => e.id === enemyId);
  if (!enemy || enemy.status !== 'ACTIVE' || enemy.ap <= 0 || enemy.overwatch.active) {
    return null;
  }

  const isElite = enemy.isBoss || enemy.archetype === 'raider';
  const isSuppressed = (enemy.suppressedTurns ?? 0) > 0;
  const role = enemy.tacticalRole ?? 'standard';
  const smokeKeys = buildSmokeTileKeySet(state.smokeClouds);
  const loaded = getLoadedAmmoState(enemy, state.rulesConfig.reloadMode);
  const occupiedKeys = buildOccupiedKeys(state, enemy.id);
  const visibleOps = getVisibleOperators(state, enemy);
  const threatPositions = visibleOps.map((op) => op.pos);

  // 1. Heal bleed behind cover (prioritized strongly for Boss & Raiders).
  if (isBleeding(enemy)) {
    const med = findUsableBleedMed(enemy);
    if (med && enemy.ap >= med.apCost) {
      const currentCover = bestCoverAtPos(state.map, enemy.pos, threatPositions);
      if (currentCover !== 'NONE' || visibleOps.length === 0) {
        return {
          type: 'USE_MED',
          unitId: enemy.id,
          medItemId: med.itemId,
          targetUnitId: enemy.id,
        };
      }
      if (isElite) {
        const reachable = getReachableTiles(state.map, enemy.pos, enemy.ap, {
          occupiedKeys,
          allowClosedDoors: false,
        });
        const safeTile = pickBestCoverTile(
          state,
          enemy,
          reachable,
          threatPositions,
          med.apCost,
          true
        );
        if (safeTile && !samePos(safeTile.pos, enemy.pos)) {
          const safeCover = bestCoverAtPos(state.map, safeTile.pos, threatPositions);
          if (safeCover !== 'NONE') {
            return { type: 'MOVE', unitId: enemy.id, path: safeTile.path, sprint: false };
          }
        }
      }
      // Fallback: still stop bleeding if standing still is risky.
      if (isElite) {
        return {
          type: 'USE_MED',
          unitId: enemy.id,
          medItemId: med.itemId,
          targetUnitId: enemy.id,
        };
      }
    }
  }

  // 2. Reload if weapon is empty.
  if (loaded.count <= 0) {
    const reloadCmd = chooseReloadCommand(state, enemy);
    if (reloadCmd) {
      return reloadCmd;
    }
  }

  // 3. Visible operators: score staying to shoot/grenade vs repositioning for cover/flanks/range.
  if (visibleOps.length > 0) {
    const currentShot = chooseBestShot(state, enemy, visibleOps, enemy.pos, enemy.ap);
    const currentCover = bestCoverAtPos(state.map, enemy.pos, threatPositions);
    const exposed = currentCover === 'NONE';
    const coverWeight = isSuppressed ? 4 : isElite && exposed ? 3 : 2;
    const highGroundBonus = role === 'sniper' ? 40 : isElite ? 28 : 0;
    const bestGrenade = isElite ? chooseBestGrenadeThrow(state, enemy, visibleOps) : null;

    let currentNearestDistSq = Number.MAX_SAFE_INTEGER;
    for (const t of threatPositions) {
      const d2 = distSq(enemy.pos, t);
      if (d2 < currentNearestDistSq) currentNearestDistSq = d2;
    }

    const currentTileScore =
      (currentShot ? currentShot.score : -40) +
      coverScore(currentCover) * coverWeight +
      (enemy.pos.z === 1 ? highGroundBonus : 0) +
      (role === 'heavy' && currentCover === 'FULL' ? 16 : 0) +
      (role === 'sniper'
        ? currentNearestDistSq >= 49
          ? 24
          : currentNearestDistSq < 25
            ? -24
            : 0
        : role === 'cqb' && currentNearestDistSq <= 25
          ? 20
          : 0);

    const reachable = getReachableTiles(state.map, enemy.pos, enemy.ap, {
      occupiedKeys,
      allowClosedDoors: false,
    });

    let bestMove: { tile: ReachableTile; score: number; idx: number } | null = null;
    const weaponDef = enemy.loadout.weapon ? getWeaponDef(enemy.loadout.weapon.defId) : undefined;
    const loadedAmmo = getLoadedAmmoState(enemy, state.rulesConfig.reloadMode);
    const loadedAmmoDef = loadedAmmo.ammoDefId ? getAmmoDef(loadedAmmo.ammoDefId) : undefined;
    const optimalRange = Math.max(
      1,
      (weaponDef?.optimalRangeTiles ?? 7) + Math.trunc(loadedAmmoDef?.optimalRangeDelta ?? 0)
    );

    for (const cand of reachable) {
      if (samePos(cand.pos, enemy.pos)) {
        continue;
      }
      const remainingAp = enemy.ap - cand.apCost;
      const moveShot = chooseBestShot(state, enemy, visibleOps, cand.pos, remainingAp);
      const cov = bestCoverAtPos(state.map, cand.pos, threatPositions);
      let score = coverScore(cov) * coverWeight;
      if (moveShot) {
        score += moveShot.score;
      } else {
        score -= isSuppressed ? 5 : 25;
      }
      if (isSuppressed && !hasAnyThreatLos(state.map, cand.pos, threatPositions, smokeKeys)) {
        score += 65;
      }
      if (cand.pos.z === 1) {
        score += highGroundBonus;
      }
      if (role === 'heavy' && cov === 'FULL') {
        score += 16;
      }
      // Reward flanking angles against visible operators when not pinned down.
      if (!isSuppressed) {
        let grantsFlank = false;
        for (const op of visibleOps) {
          if (
            hasLineOfSight(state.map, cand.pos, op.pos, smokeKeys) &&
            resolveEffectiveCover(state.map, cand.pos, op.pos) === 'NONE'
          ) {
            grantsFlank = true;
            break;
          }
        }
        if (grantsFlank) {
          score += 22;
        }
      }
      // Archetype range positioning
      let nearestDistSq = Number.MAX_SAFE_INTEGER;
      for (const t of threatPositions) {
        const d2 = distSq(cand.pos, t);
        if (d2 < nearestDistSq) nearestDistSq = d2;
      }
      if (role === 'sniper') {
        if (nearestDistSq >= 49) score += 24;
        else if (nearestDistSq < 25) score -= 24;
      } else if (role === 'cqb') {
        if (nearestDistSq <= 25) score += 20;
        if (nearestDistSq < currentNearestDistSq) score += 12;
      } else {
        const optSq = optimalRange * optimalRange;
        if (nearestDistSq > optSq && nearestDistSq <= (optimalRange + 6) * (optimalRange + 6)) {
          score += 8;
        }
      }

      const idx = tileIndex(state.map, cand.pos);
      if (!bestMove || score > bestMove.score || (score === bestMove.score && idx < bestMove.idx)) {
        bestMove = { tile: cand, score, idx };
      }
    }

    const moveThreshold = isSuppressed && exposed ? 1 : exposed ? 10 : 18;

    // When suppressed and exposed in the open, dive for cover before trading inaccurate fire.
    if (isSuppressed && exposed && bestMove && bestMove.score >= currentTileScore + moveThreshold) {
      return { type: 'MOVE', unitId: enemy.id, path: bestMove.tile.path, sprint: false };
    }

    // Elite grenade throw when operators cluster or sit in heavy cover.
    if (
      bestGrenade &&
      (!currentShot || bestGrenade.score > currentShot.score + 15) &&
      !(isSuppressed && exposed)
    ) {
      return {
        type: 'THROW_GRENADE',
        unitId: enemy.id,
        itemId: bestGrenade.itemId,
        targetPos: bestGrenade.targetPos,
      };
    }

    // Relocate only if meaningfully better (prevents aimless shuffling).
    if (bestMove && bestMove.score >= currentTileScore + moveThreshold) {
      return { type: 'MOVE', unitId: enemy.id, path: bestMove.tile.path, sprint: false };
    }

    // When suppressed behind cover with a poor shot, prefer holding overwatch instead of wasting ammo.
    if (
      isSuppressed &&
      !exposed &&
      currentShot &&
      currentShot.hitChanceBp < 3500 &&
      enemy.ap >= MIN_OVERWATCH_AP &&
      loaded.count > 0
    ) {
      const target = visibleOps[0]!;
      const facing: Vec2 = { x: sign(target.pos.x - enemy.pos.x), y: sign(target.pos.y - enemy.pos.y) };
      if (facing.x !== 0 || facing.y !== 0) {
        return { type: 'SET_OVERWATCH', unitId: enemy.id, facing };
      }
    }

    if (currentShot) {
      return currentShot.cmd;
    }

    if (bestMove && bestMove.score > currentTileScore) {
      return { type: 'MOVE', unitId: enemy.id, path: bestMove.tile.path, sprint: false };
    }

    // If out of shot AP but still have >= 4 AP and loaded ammo, hold overwatch toward nearest visible op.
    if (enemy.ap >= MIN_OVERWATCH_AP && loaded.count > 0) {
      const target = visibleOps[0]!;
      const facing: Vec2 = { x: sign(target.pos.x - enemy.pos.x), y: sign(target.pos.y - enemy.pos.y) };
      if (facing.x !== 0 || facing.y !== 0) {
        return { type: 'SET_OVERWATCH', unitId: enemy.id, facing };
      }
    }

    return null;
  }

  // 4. No visible operators: alerted Boss/Raiders defend 2F and overwatch stair choke points!
  const alertPos = enemy.investigateTarget ?? enemy.lastKnownTargetPos;
  if (isElite && (enemy.aiState === 'INVESTIGATING' || enemy.aiState === 'COMBAT' || alertPos)) {
    const stairTiles = getFloorTwoStairTiles(state.map);
    const reachable = getReachableTiles(state.map, enemy.pos, enemy.ap, {
      occupiedKeys,
      allowClosedDoors: false,
    });
    const guard = chooseTacticalGuardTile(state, enemy, reachable, stairTiles, alertPos);

    if (guard) {
      if (!samePos(guard.tile.pos, enemy.pos)) {
        const currentWatch = getNearestStairFacing(state.map, enemy.pos, enemy.visionRange, stairTiles);
        const stayScore =
          (enemy.pos.z === 1 ? 50 : 0) +
          (currentWatch ? 40 - Math.min(20, Math.floor(currentWatch.distSq / 4)) : 0) +
          (alertPos ? coverScore(resolveEffectiveCover(state.map, alertPos, enemy.pos)) * 2 : 0) +
          (enemy.ap >= 6 ? 12 : 0);
        if (guard.score >= stayScore + 10) {
          return { type: 'MOVE', unitId: enemy.id, path: guard.tile.path, sprint: false };
        }
      }
      if (enemy.ap >= MIN_OVERWATCH_AP && loaded.count > 0) {
        return { type: 'SET_OVERWATCH', unitId: enemy.id, facing: guard.facing };
      }
    }

    // If unable to reach a stair guard spot yet, stay on 2F or move toward nearest 2F stair.
    if (enemy.pos.z === 1 && stairTiles.length > 0 && enemy.ap >= MIN_OVERWATCH_AP && loaded.count > 0) {
      const watch = getNearestStairFacing(state.map, enemy.pos, enemy.visionRange, stairTiles);
      const facing = watch
        ? watch.facing
        : alertPos
          ? { x: sign(alertPos.x - enemy.pos.x), y: sign(alertPos.y - enemy.pos.y) }
          : { x: 0, y: 1 };
      if (facing.x !== 0 || facing.y !== 0) {
        return { type: 'SET_OVERWATCH', unitId: enemy.id, facing };
      }
    }

    if (alertPos && enemy.pos.z === alertPos.z) {
      const moveCmd = planMoveTowardGoal(state, enemy, alertPos, occupiedKeys);
      if (moveCmd) {
        return moveCmd;
      }
    }
    return null;
  }

  // 5. Alerted Scavs investigate noise / last known target position.
  if (alertPos) {
    if (!samePos(enemy.pos, alertPos)) {
      const moveCmd = planMoveTowardGoal(state, enemy, alertPos, occupiedKeys);
      if (moveCmd) {
        return moveCmd;
      }
    }
    if (enemy.ap >= MIN_OVERWATCH_AP && loaded.count > 0) {
      const facing: Vec2 = { x: sign(alertPos.x - enemy.pos.x), y: sign(alertPos.y - enemy.pos.y) };
      if (facing.x !== 0 || facing.y !== 0) {
        return { type: 'SET_OVERWATCH', unitId: enemy.id, facing };
      }
    }
    return null;
  }

  // 6. Patrol waypoints.
  if (enemy.patrolWaypoints.length > 1) {
    const startIdx = Math.max(0, Math.trunc(enemy.patrolIndex ?? 0)) % enemy.patrolWaypoints.length;
    let targetWp = enemy.patrolWaypoints[startIdx]!;
    if (samePos(enemy.pos, targetWp)) {
      const nextIdx = (startIdx + 1) % enemy.patrolWaypoints.length;
      targetWp = enemy.patrolWaypoints[nextIdx]!;
    }
    return planMoveTowardGoal(state, enemy, targetWp, occupiedKeys);
  }

  return null;
}

/**
 * Generates up to MAX_AI_ACTIONS_PER_TURN deterministic commands for one enemy turn
 * without mutating the input state.
 */
export function planEnemyTurnCommands(state: RaidState, enemyId: EntityId): RaidCommand[] {
  const cmds: RaidCommand[] = [];
  let simEnemies = state.enemies.map((e) => ({
    ...e,
    pos: { ...e.pos },
    loadout: {
      ...e.loadout,
      throwables: (e.loadout.throwables ?? []).map((t) => ({ ...t })),
    },
    overwatch: { ...e.overwatch, facing: { ...e.overwatch.facing } },
  }));
  let simState: RaidState = { ...state, enemies: simEnemies };

  for (let i = 0; i < MAX_AI_ACTIONS_PER_TURN; i++) {
    const cmd = chooseNextEnemyCommand(simState, enemyId);
    if (!cmd) {
      break;
    }
    cmds.push(cmd);

    const idx = simEnemies.findIndex((e) => e.id === enemyId);
    if (idx < 0) break;
    const cur = simEnemies[idx]!;
    if (cmd.type === 'SET_OVERWATCH') {
      break;
    }
    if (cmd.type === 'MOVE') {
      const dest = cmd.path[cmd.path.length - 1];
      if (!dest || samePos(dest, cur.pos)) break;
      let spent = 0;
      for (let s = 1; s < cmd.path.length; s++) {
        const a = cmd.path[s - 1]!;
        const b = cmd.path[s]!;
        spent += a.z !== b.z ? 3 : Math.abs(b.x - a.x) === 1 && Math.abs(b.y - a.y) === 1 ? 3 : 2;
      }
      simEnemies = simEnemies.map((e, k) =>
        k === idx ? { ...e, pos: { ...dest }, ap: Math.max(0, e.ap - spent) } : e
      );
      simState = { ...simState, enemies: simEnemies };
    } else if (cmd.type === 'TOGGLE_DOOR') {
      simEnemies = simEnemies.map((e, k) => (k === idx ? { ...e, ap: Math.max(0, e.ap - 1) } : e));
      simState = { ...simState, enemies: simEnemies };
    } else if (cmd.type === 'THROW_GRENADE') {
      const thr = (cur.loadout.throwables ?? []).find((t) => t.id === cmd.itemId);
      const tDef = thr ? getThrowableDef(thr.defId) : undefined;
      const cost = tDef ? tDef.apCost : 3;
      simEnemies = simEnemies.map((e, k) =>
        k === idx
          ? {
              ...e,
              ap: Math.max(0, e.ap - cost),
              loadout: {
                ...e.loadout,
                throwables: (e.loadout.throwables ?? []).filter((t) => t.id !== cmd.itemId),
              },
            }
          : e
      );
      simState = { ...simState, enemies: simEnemies };
    } else if (cmd.type === 'SHOOT') {
      const wDef = cur.loadout.weapon ? getWeaponDef(cur.loadout.weapon.defId) : undefined;
      const cost = wDef
        ? cmd.mode === 'BURST'
          ? wDef.burstAp
          : cmd.mode === 'AIMED'
            ? wDef.aimedAp
            : wDef.snapAp
        : 3;
      simEnemies = simEnemies.map((e, k) => (k === idx ? { ...e, ap: Math.max(0, e.ap - cost) } : e));
      simState = { ...simState, enemies: simEnemies };
    } else if (cmd.type === 'USE_MED') {
      const med = cur.loadout.meds.find((m) => m.id === cmd.medItemId);
      const mDef = med ? getMedDef(med.defId) : undefined;
      const cost = mDef ? getMedApCost(mDef, cur.role) : 2;
      simEnemies = simEnemies.map((e, k) => (k === idx ? { ...e, ap: Math.max(0, e.ap - cost) } : e));
      simState = { ...simState, enemies: simEnemies };
    } else {
      simEnemies = simEnemies.map((e, k) => (k === idx ? { ...e, ap: Math.max(0, e.ap - 3) } : e));
      simState = { ...simState, enemies: simEnemies };
    }
  }

  return cmds;
}
