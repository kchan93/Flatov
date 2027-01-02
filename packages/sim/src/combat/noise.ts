import { getAttachedModDefs, getWeaponDef } from '../data/catalog';
import { getPerkModifiers } from '../data/perks';
import type { EntityId, Vec3 } from '../types/common';
import type { AmmoDef, ItemInstance, WeaponDef } from '../types/items';
import type { NoiseEventRecord, NoiseKind } from '../types/raid';
import type { EnemyState, PerkId } from '../types/unit';

export const NOISE_WALK = 0;
export const NOISE_WALK_HEAVY = 2;
export const NOISE_SPRINT = 6;
export const NOISE_STAIRS_WALK = 2;
export const NOISE_STAIRS_SPRINT = 5;
export const NOISE_DOOR_QUIET = 2;
export const NOISE_DOOR_BREACH = 9;
export const NOISE_RELOAD = 2;
export const NOISE_RELOAD_DROP = 4;
export const NOISE_PACK_MAG = 2;
export const NOISE_UNLOAD_MAG = 1;
export const NOISE_SEARCH = 2;
export const NOISE_MED = 1;
export const NOISE_POWER_SWITCH = 16;
export const NOISE_SUPPRESSED = 5;

export function getMoveStepNoise(
  isStair: boolean,
  sprint: boolean,
  heavyEncumbered: boolean,
  perks?: readonly PerkId[]
): number {
  const mods = getPerkModifiers(perks);
  if (isStair) {
    if (sprint) {
      return Math.max(0, NOISE_STAIRS_SPRINT - mods.sprintNoiseReduction);
    }
    return mods.silentHeavyAndStairs ? 0 : NOISE_STAIRS_WALK;
  }
  if (sprint) {
    return Math.max(0, NOISE_SPRINT - mods.sprintNoiseReduction);
  }
  if (heavyEncumbered) {
    return mods.silentHeavyAndStairs ? 0 : NOISE_WALK_HEAVY;
  }
  return NOISE_WALK;
}

/**
 * Exact integer squared-distance hearing check across floors.
 * Vertical floor delta costs 2 horizontal tiles (`dz * dz * 4`).
 * A radius <= 0 is silent and never alerts listeners.
 */
export function isWithinNoiseRadius(origin: Vec3, listener: Vec3, radius: number): boolean {
  const r = Math.trunc(radius);
  if (r <= 0) {
    return false;
  }
  const dx = Math.trunc(listener.x) - Math.trunc(origin.x);
  const dy = Math.trunc(listener.y) - Math.trunc(origin.y);
  const dz = Math.trunc(listener.z) - Math.trunc(origin.z);
  return dx * dx + dy * dy + dz * dz * 4 <= r * r;
}

/**
 * Returns the effective gunshot noise radius, honoring integral suppression,
 * `noiseOverride` (suppressor), or summing `noiseDelta` across all attached mods and loaded ammo.
 */
export function getGunshotNoiseRadius(
  weaponDef: WeaponDef,
  weaponItem?: ItemInstance | null,
  ammoDef?: AmmoDef | null
): number {
  const attachedDefs = getAttachedModDefs(weaponItem);
  const ammoNoiseDelta = ammoDef?.noiseDelta ? Math.trunc(ammoDef.noiseDelta) : 0;
  if (weaponDef.integrallySuppressed) {
    return Math.max(2, weaponDef.noiseRadius + Math.min(0, ammoNoiseDelta));
  }
  let noiseDelta = 0;
  for (const modDef of attachedDefs) {
    if (modDef.noiseOverride !== undefined) {
      return Math.max(2, modDef.noiseOverride + Math.min(0, ammoNoiseDelta));
    }
    if (modDef.noiseDelta !== undefined) {
      noiseDelta += Math.trunc(modDef.noiseDelta);
    }
  }
  return Math.max(2, weaponDef.noiseRadius + noiseDelta + ammoNoiseDelta);
}

export function isWeaponSuppressed(weaponItem?: ItemInstance | null): boolean {
  if (weaponItem && getWeaponDef(weaponItem.defId)?.integrallySuppressed) {
    return true;
  }
  return getAttachedModDefs(weaponItem).some((modDef) => modDef.noiseOverride !== undefined);
}

export function getAlertedEnemyIds(
  enemies: readonly Pick<EnemyState, 'id' | 'pos' | 'status'>[],
  noiseOrigin: Vec3,
  radius: number
): EntityId[] {
  if (Math.trunc(radius) <= 0) {
    return [];
  }
  const alerted: EntityId[] = [];
  for (const enemy of enemies) {
    if (enemy.status === 'ACTIVE' && isWithinNoiseRadius(noiseOrigin, enemy.pos, radius)) {
      alerted.push(enemy.id);
    }
  }
  return alerted;
}

export function makeNoiseRecord(
  id: string,
  pos: Vec3,
  radius: number,
  source: NoiseKind,
  turn: number,
  sourceUnitId?: EntityId
): NoiseEventRecord {
  const record: NoiseEventRecord = {
    id,
    pos: {
      x: Math.trunc(pos.x),
      y: Math.trunc(pos.y),
      z: Math.trunc(pos.z),
    },
    radius: Math.max(0, Math.trunc(radius)),
    turn: Math.trunc(turn),
    kind: source,
  };
  if (sourceUnitId !== undefined) {
    record.sourceUnitId = sourceUnitId;
  }
  return record;
}
