import type { Vec2, Vec3 } from '../types/common';
import { OVERWATCH_CONE_HALF_ANGLE_DEG } from '../types/unit';
import type { OverwatchState } from '../types/unit';

export const MIN_OVERWATCH_AP = 4;
export const AIMED_OVERWATCH_AP = 6;
export const OVERWATCH_HALF_ANGLE_DEG = OVERWATCH_CONE_HALF_ANGLE_DEG;
export const ENEMY_PATROL_VISION_HALF_ANGLE_DEG = 60;
export const ENEMY_PROXIMITY_DETECT_SQ = 2;

/**
 * Checks whether `target` lies inside the 90-degree (+/- 45 deg) overwatch cone
 * using exact integer vector dot-product math (`cos^2(45 deg) = 1/2`), with `|dz| <= 1`.
 */
export function isInOverwatchCone(origin: Vec3, facing: Vec2, target: Vec3): boolean {
  const dz = Math.abs(Math.trunc(target.z) - Math.trunc(origin.z));
  if (dz > 1) {
    return false;
  }

  const fx = Math.trunc(facing.x);
  const fy = Math.trunc(facing.y);
  const dx = Math.trunc(target.x) - Math.trunc(origin.x);
  const dy = Math.trunc(target.y) - Math.trunc(origin.y);

  const facingMagSq = fx * fx + fy * fy;
  const deltaMagSq = dx * dx + dy * dy;
  if (facingMagSq === 0 || deltaMagSq === 0) {
    return false;
  }

  const dot = fx * dx + fy * dy;
  return dot > 0 && dot * dot * 2 >= facingMagSq * deltaMagSq;
}

/**
 * Checks whether `target` lies inside an unalerted enemy's 120-degree (+/- 60 deg)
 * forward vision cone using exact integer math (`cos^2(60 deg) = 1/4`), with `|dz| <= 1`.
 */
export function isInForwardVisionCone(origin: Vec3, facing: Vec2, target: Vec3): boolean {
  const dz = Math.abs(Math.trunc(target.z) - Math.trunc(origin.z));
  if (dz > 1) {
    return false;
  }

  const fx = Math.trunc(facing.x);
  const fy = Math.trunc(facing.y);
  const dx = Math.trunc(target.x) - Math.trunc(origin.x);
  const dy = Math.trunc(target.y) - Math.trunc(origin.y);

  const facingMagSq = fx * fx + fy * fy;
  const deltaMagSq = dx * dx + dy * dy;
  if (facingMagSq === 0 || deltaMagSq === 0) {
    return false;
  }

  const dot = fx * dx + fy * dy;
  return dot > 0 && dot * dot * 4 >= facingMagSq * deltaMagSq;
}

export function getOverwatchFireMode(reservedAp: number): 'AIMED' | 'SNAP' {
  return Math.trunc(reservedAp) >= AIMED_OVERWATCH_AP ? 'AIMED' : 'SNAP';
}

export function createOverwatchState(reservedAp: number, facing: Vec2): OverwatchState {
  const ap = Math.max(0, Math.trunc(reservedAp));
  const fx = Math.trunc(facing.x);
  const fy = Math.trunc(facing.y);
  const active = ap >= MIN_OVERWATCH_AP && (fx !== 0 || fy !== 0);
  return {
    reservedAp: ap,
    facing: { x: fx, y: fy },
    coneHalfAngleDeg: OVERWATCH_HALF_ANGLE_DEG,
    active,
  };
}

export function clearOverwatchState(): OverwatchState {
  return {
    reservedAp: 0,
    facing: { x: 0, y: 0 },
    coneHalfAngleDeg: OVERWATCH_HALF_ANGLE_DEG,
    active: false,
  };
}

export function shouldTriggerOverwatch(
  overwatch: OverwatchState,
  origin: Vec3,
  targetPos: Vec3,
  hasLos: boolean
): boolean {
  if (!overwatch.active || overwatch.reservedAp < MIN_OVERWATCH_AP || !hasLos) {
    return false;
  }
  return isInOverwatchCone(origin, overwatch.facing, targetPos);
}
