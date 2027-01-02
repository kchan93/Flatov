import { getPerkModifiers } from '../data/perks';
import { ROLE_DEFS } from '../data/roles';
import type { ItemInstance, MedDef } from '../types/items';
import { LIMB_ZONES } from '../types/unit';
import type { LimbState, LimbZone, OperatorRole, PerkId } from '../types/unit';

export const BLEED_DAMAGE_PER_TURN = 4;

const BLEED_CLEAR_PRIORITY: readonly LimbZone[] = ['THORAX', 'HEAD', 'ARMS', 'LEGS'];
const FRACTURE_CLEAR_PRIORITY: readonly LimbZone[] = ['LEGS', 'ARMS', 'THORAX', 'HEAD'];
const HEAL_PRIORITY: readonly LimbZone[] = ['THORAX', 'HEAD', 'ARMS', 'LEGS'];

function cloneLimbs(limbs: Record<LimbZone, LimbState>): Record<LimbZone, LimbState> {
  return {
    HEAD: { ...limbs.HEAD },
    THORAX: { ...limbs.THORAX },
    ARMS: { ...limbs.ARMS },
    LEGS: { ...limbs.LEGS },
  };
}

export function getMedApCost(
  medDef: MedDef,
  userRole?: OperatorRole,
  userPerks?: readonly PerkId[]
): number {
  const roleDiscount = userRole ? ROLE_DEFS[userRole].medApDiscount : 0;
  const perkDiscount = getPerkModifiers(userPerks).medApDiscount;
  return Math.max(1, Math.trunc(medDef.apCost) - roleDiscount - perkDiscount);
}

export function hasEffectiveArmPenalty(
  limbs: Record<LimbZone, LimbState>,
  analgesiaTurns: number
): boolean {
  if (Math.trunc(analgesiaTurns) > 0) {
    return false;
  }
  return limbs.ARMS.fractured || limbs.ARMS.blacked;
}

export function hasEffectiveLegPenalty(
  limbs: Record<LimbZone, LimbState>,
  analgesiaTurns: number
): boolean {
  if (Math.trunc(analgesiaTurns) > 0) {
    return false;
  }
  return limbs.LEGS.fractured || limbs.LEGS.blacked;
}

export interface ApplyMedResult {
  ok: boolean;
  error?: string;
  limbs: Record<LimbZone, LimbState>;
  analgesiaTurns: number;
  updatedMedItem: ItemInstance | null;
  consumed: boolean;
  chargesLeft: number;
  healedHp: number;
  healedByLimb: Record<LimbZone, number>;
  bleedCleared: boolean;
  fractureCleared: boolean;
  clearedLimb?: LimbZone;
  apCost: number;
}

function emptyHealedMap(): Record<LimbZone, number> {
  return { HEAD: 0, THORAX: 0, ARMS: 0, LEGS: 0 };
}

function findPriorityLimb(
  limbs: Record<LimbZone, LimbState>,
  priority: readonly LimbZone[],
  predicate: (limb: LimbState) => boolean,
  preferred?: LimbZone
): LimbZone | undefined {
  if (preferred !== undefined && predicate(limbs[preferred])) {
    return preferred;
  }
  for (const zone of priority) {
    if (predicate(limbs[zone])) {
      return zone;
    }
  }
  return undefined;
}

export function applyMedItem(
  medItem: ItemInstance,
  medDef: MedDef,
  userRole: OperatorRole | undefined,
  targetLimbs: Record<LimbZone, LimbState>,
  targetAnalgesiaTurns: number,
  targetLimb?: LimbZone,
  userPerks?: readonly PerkId[]
): ApplyMedResult {
  const nextLimbs = cloneLimbs(targetLimbs);
  const currentAnalgesia = Math.max(0, Math.trunc(targetAnalgesiaTurns));
  const apCost = getMedApCost(medDef, userRole, userPerks);
  const perkHealMultBp = getPerkModifiers(userPerks).medHealMultBp;
  const currentCharges = Math.trunc(medItem.charges ?? medDef.charges);

  if (currentCharges <= 0) {
    return {
      ok: false,
      error: 'Medical item has no charges remaining.',
      limbs: nextLimbs,
      analgesiaTurns: currentAnalgesia,
      updatedMedItem: null,
      consumed: true,
      chargesLeft: 0,
      healedHp: 0,
      healedByLimb: emptyHealedMap(),
      bleedCleared: false,
      fractureCleared: false,
      apCost,
    };
  }

  let nextAnalgesia = currentAnalgesia;
  let healedHp = 0;
  const healedByLimb = emptyHealedMap();
  let bleedCleared = false;
  let fractureCleared = false;
  let clearedLimb: LimbZone | undefined;

  if (medDef.medKind === 'bandage') {
    const chosen = findPriorityLimb(
      nextLimbs,
      BLEED_CLEAR_PRIORITY,
      (limb) => limb.bleeding,
      targetLimb
    );
    if (chosen !== undefined) {
      nextLimbs[chosen].bleeding = false;
      bleedCleared = true;
      clearedLimb = chosen;
    }
  } else if (medDef.medKind === 'splint') {
    const chosen = findPriorityLimb(
      nextLimbs,
      FRACTURE_CLEAR_PRIORITY,
      (limb) => limb.fractured,
      targetLimb
    );
    if (chosen !== undefined) {
      nextLimbs[chosen].fractured = false;
      fractureCleared = true;
      clearedLimb = chosen;
    }
  } else if (medDef.medKind === 'ifak') {
    const roleHealMultBp = userRole ? ROLE_DEFS[userRole].ifakHealMultBp : 10000;
    const baseAfterRole = Math.floor((medDef.healAmount * roleHealMultBp) / 10000);
    let remainingHeal =
      perkHealMultBp !== 10000
        ? Math.floor((baseAfterRole * perkHealMultBp) / 10000)
        : baseAfterRole;

    const healOrder: LimbZone[] = [];
    if (targetLimb !== undefined) {
      healOrder.push(targetLimb);
    }
    for (const zone of HEAL_PRIORITY) {
      if (!healOrder.includes(zone)) {
        healOrder.push(zone);
      }
    }

    for (const zone of healOrder) {
      if (remainingHeal <= 0) {
        break;
      }
      const limb = nextLimbs[zone];
      if (limb.blacked || limb.hp >= limb.maxHp) {
        continue;
      }
      const missing = limb.maxHp - limb.hp;
      const gain = Math.min(missing, remainingHeal);
      limb.hp += gain;
      healedByLimb[zone] += gain;
      healedHp += gain;
      remainingHeal -= gain;
    }

    if (medDef.clearsBleed) {
      const bleedZone = findPriorityLimb(
        nextLimbs,
        BLEED_CLEAR_PRIORITY,
        (limb) => limb.bleeding,
        targetLimb
      );
      if (bleedZone !== undefined) {
        nextLimbs[bleedZone].bleeding = false;
        bleedCleared = true;
        clearedLimb = bleedZone;
      }
    }

    if (medDef.clearsFracture) {
      const fracZone = findPriorityLimb(
        nextLimbs,
        FRACTURE_CLEAR_PRIORITY,
        (limb) => limb.fractured,
        targetLimb
      );
      if (fracZone !== undefined) {
        nextLimbs[fracZone].fractured = false;
        fractureCleared = true;
        if (clearedLimb === undefined) {
          clearedLimb = fracZone;
        }
      }
    }
  } else if (medDef.medKind === 'painkiller') {
    nextAnalgesia = Math.max(currentAnalgesia, Math.trunc(medDef.analgesiaTurns));
    if (medDef.healAmount > 0) {
      const roleHealMultBp = userRole ? ROLE_DEFS[userRole].ifakHealMultBp : 10000;
      const baseAfterRole = Math.floor((medDef.healAmount * roleHealMultBp) / 10000);
      let remainingHeal =
        perkHealMultBp !== 10000
          ? Math.floor((baseAfterRole * perkHealMultBp) / 10000)
          : baseAfterRole;
      const healOrder: LimbZone[] = [];
      if (targetLimb !== undefined) {
        healOrder.push(targetLimb);
      }
      for (const zone of HEAL_PRIORITY) {
        if (!healOrder.includes(zone)) {
          healOrder.push(zone);
        }
      }
      for (const zone of healOrder) {
        if (remainingHeal <= 0) {
          break;
        }
        const limb = nextLimbs[zone];
        if (limb.blacked || limb.hp >= limb.maxHp) {
          continue;
        }
        const missing = limb.maxHp - limb.hp;
        const gain = Math.min(missing, remainingHeal);
        limb.hp += gain;
        healedByLimb[zone] += gain;
        healedHp += gain;
        remainingHeal -= gain;
      }
    }
  }

  const chargesLeft = Math.max(0, currentCharges - 1);
  const consumed = chargesLeft === 0;
  const updatedMedItem: ItemInstance | null = consumed
    ? null
    : { ...medItem, charges: chargesLeft };

  const result: ApplyMedResult = {
    ok: true,
    limbs: nextLimbs,
    analgesiaTurns: nextAnalgesia,
    updatedMedItem,
    consumed,
    chargesLeft,
    healedHp,
    healedByLimb,
    bleedCleared,
    fractureCleared,
    apCost,
  };
  if (clearedLimb !== undefined) {
    result.clearedLimb = clearedLimb;
  }
  return result;
}

export interface BleedTickEntry {
  limb: LimbZone;
  damage: number;
  hpAfter: number;
  limbBlacked: boolean;
  killed: boolean;
}

export interface TickUnitMedicalResult {
  limbs: Record<LimbZone, LimbState>;
  analgesiaTurns: number;
  bleedTicks: BleedTickEntry[];
  totalBleedDamage: number;
  killed: boolean;
}

export function tickUnitMedical(
  limbs: Record<LimbZone, LimbState>,
  analgesiaTurns: number
): TickUnitMedicalResult {
  const nextLimbs = cloneLimbs(limbs);
  const bleedTicks: BleedTickEntry[] = [];
  let totalBleedDamage = 0;
  let killed = false;

  for (const zone of LIMB_ZONES) {
    const limb = nextLimbs[zone];
    if (!limb.bleeding || limb.hp <= 0) {
      continue;
    }

    const prevHp = limb.hp;
    const nextHp = Math.max(0, prevHp - BLEED_DAMAGE_PER_TURN);
    const damage = prevHp - nextHp;
    limb.hp = nextHp;
    totalBleedDamage += damage;

    let limbBlacked = false;
    let tickKilled = false;
    if (nextHp === 0) {
      limb.blacked = true;
      limbBlacked = true;
      if (zone === 'HEAD' || zone === 'THORAX') {
        killed = true;
        tickKilled = true;
      }
    }

    bleedTicks.push({
      limb: zone,
      damage,
      hpAfter: nextHp,
      limbBlacked,
      killed: tickKilled,
    });
  }

  return {
    limbs: nextLimbs,
    analgesiaTurns: Math.max(0, Math.trunc(analgesiaTurns) - 1),
    bleedTicks,
    totalBleedDamage,
    killed,
  };
}
