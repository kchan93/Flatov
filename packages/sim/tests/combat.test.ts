import { describe, expect, it } from 'vitest';
import {
  AIMED_OVERWATCH_AP,
  BLEED_DAMAGE_PER_TURN,
  MIN_OVERWATCH_AP,
  NOISE_DOOR_BREACH,
  NOISE_DOOR_QUIET,
  NOISE_MED,
  NOISE_PACK_MAG,
  NOISE_POWER_SWITCH,
  NOISE_RELOAD,
  NOISE_RELOAD_DROP,
  NOISE_SEARCH,
  NOISE_SPRINT,
  NOISE_STAIRS_SPRINT,
  NOISE_STAIRS_WALK,
  NOISE_SUPPRESSED,
  NOISE_UNLOAD_MAG,
  NOISE_WALK,
  NOISE_WALK_HEAVY,
  OVERWATCH_HALF_ANGLE_DEG,
  PACK_MAG_AP_COST,
  PACK_MAG_MAX_ROUNDS,
  UNLOAD_MAG_AP_COST,
  applyLimbDamage,
  applyMedItem,
  clearOverwatchState,
  computeArmorPenChanceBp,
  computeShotBreakdown,
  consumeLoadedRound,
  createOverwatchState,
  getAlertedEnemyIds,
  TARGET_LIMB_ACC_MOD_BP,
  getCoverLimbWeights,
  getTargetedLimbWeights,
  getGunshotNoiseRadius,
  getLoadedAmmoState,
  getMedApCost,
  getMoveStepNoise,
  getOverwatchFireMode,
  getPackMagApCost,
  getReloadApCost,
  getShotApCost,
  getUnloadMagApCost,
  hasEffectiveArmPenalty,
  hasEffectiveLegPenalty,
  integerDistanceTiles,
  isInForwardVisionCone,
  isInOverwatchCone,
  isWeaponSuppressed,
  isWithinNoiseRadius,
  isqrt,
  makeNoiseRecord,
  resolvePackMag,
  resolveReloadFastDrop,
  resolveReloadTactical,
  resolveShot,
  resolveUnloadMag,
  shouldTriggerOverwatch,
  tickUnitMedical,
} from '../src/combat/index';
import { getAmmoDef, getArmorDef, getMedDef, getWeaponDef } from '../src/data/catalog';
import { createBaseLimbs } from '../src/data/roles';
import { createRng } from '../src/rng';
import type { ItemInstance } from '../src/types/items';
import type { EnemyState, OperatorRole, OperatorState } from '../src/types/unit';
import { LIMB_ZONES } from '../src/types/unit';

function makeOperator(overrides: Partial<OperatorState> = {}): OperatorState {
  const role: OperatorRole = overrides.role ?? 'rifleman';
  return {
    id: overrides.id ?? 'op_1',
    name: overrides.name ?? 'Alpha',
    role,
    pos: overrides.pos ?? { x: 0, y: 0, z: 0 },
    limbs: overrides.limbs ?? createBaseLimbs(),
    analgesiaTurns: overrides.analgesiaTurns ?? 0,
    staggeredApPenalty: overrides.staggeredApPenalty ?? 0,
    maxAp: overrides.maxAp ?? 12,
    ap: overrides.ap ?? 12,
    visionRange: overrides.visionRange ?? 10,
    carryCapacityG: overrides.carryCapacityG ?? 24000,
    xp: overrides.xp ?? 0,
    level: overrides.level ?? 1,
    pendingRaidXp: overrides.pendingRaidXp ?? 0,
    pendingCombatXp: overrides.pendingCombatXp ?? 0,
    loadout: overrides.loadout ?? {
      weapon: { id: 'wpn_inst_1', defId: 'wpn_ak74m' },
      helmet: null,
      vest: null,
      rig: null,
      backpack: null,
      meds: [],
      ammoPool: [],
      rigMags: [],
    },
    overwatch: overrides.overwatch ?? clearOverwatchState(),
    facing: overrides.facing ?? { x: 1, y: 0 },
    extractHoldTurns: overrides.extractHoldTurns ?? 0,
    status: overrides.status ?? 'ACTIVE',
    activeAmmoDefId: overrides.activeAmmoDefId,
    activeMagItemId: overrides.activeMagItemId,
    perks: overrides.perks,
    suppressedTurns: overrides.suppressedTurns,
  };
}

function makeEnemy(overrides: Partial<EnemyState> = {}): EnemyState {
  return {
    id: overrides.id ?? 'en_1',
    name: overrides.name ?? 'Raider',
    archetype: overrides.archetype ?? 'raider',
    isBoss: overrides.isBoss ?? false,
    aiState: overrides.aiState ?? 'PATROL',
    patrolWaypoints: overrides.patrolWaypoints ?? [],
    pos: overrides.pos ?? { x: 5, y: 0, z: 0 },
    limbs: overrides.limbs ?? createBaseLimbs(),
    analgesiaTurns: overrides.analgesiaTurns ?? 0,
    staggeredApPenalty: overrides.staggeredApPenalty ?? 0,
    maxAp: overrides.maxAp ?? 11,
    ap: overrides.ap ?? 11,
    visionRange: overrides.visionRange ?? 10,
    carryCapacityG: overrides.carryCapacityG ?? 24000,
    xp: overrides.xp ?? 0,
    level: overrides.level ?? 1,
    pendingRaidXp: overrides.pendingRaidXp ?? 0,
    pendingCombatXp: overrides.pendingCombatXp ?? 0,
    loadout: overrides.loadout ?? {
      weapon: { id: 'en_wpn_1', defId: 'wpn_ak74m' },
      helmet: null,
      vest: null,
      rig: null,
      backpack: null,
      meds: [],
      ammoPool: [],
      rigMags: [],
    },
    overwatch: overrides.overwatch ?? clearOverwatchState(),
    facing: overrides.facing ?? { x: -1, y: 0 },
    extractHoldTurns: overrides.extractHoldTurns ?? 0,
    status: overrides.status ?? 'ACTIVE',
    accuracyBonusBp: overrides.accuracyBonusBp,
    suppressionPoints: overrides.suppressionPoints,
    suppressedTurns: overrides.suppressedTurns,
    perks: overrides.perks,
  };
}

function makeArmorItem(id: string, defId: string, durability?: number): ItemInstance {
  const def = getArmorDef(defId);
  if (!def) {
    throw new Error(`Missing armor def ${defId}`);
  }
  return {
    id,
    defId,
    durability: durability ?? def.maxDurability,
    maxDurability: def.maxDurability,
  };
}

function makeMedItem(id: string, defId: string, charges?: number): ItemInstance {
  const def = getMedDef(defId);
  if (!def) {
    throw new Error(`Missing med def ${defId}`);
  }
  return {
    id,
    defId,
    charges: charges ?? def.charges,
  };
}

describe('ballistics', () => {
  it('computes integer sqrt and tile distance without floats', () => {
    expect(isqrt(0)).toBe(0);
    expect(isqrt(1)).toBe(1);
    expect(isqrt(15)).toBe(3);
    expect(isqrt(16)).toBe(4);
    expect(isqrt(25)).toBe(5);
    expect(integerDistanceTiles({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 })).toBe(5);
    expect(integerDistanceTiles({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 })).toBe(1);
  });

  it('weights cover hit zones to 10000 bp and sets FULL cover LEGS to 0', () => {
    const none = getCoverLimbWeights('NONE');
    const half = getCoverLimbWeights('HALF');
    const full = getCoverLimbWeights('FULL');

    expect(none).toEqual({ HEAD: 1000, THORAX: 4500, ARMS: 2000, LEGS: 2500 });
    expect(half).toEqual({ HEAD: 1800, THORAX: 5200, ARMS: 2500, LEGS: 500 });
    expect(full).toEqual({ HEAD: 3500, THORAX: 2500, ARMS: 4000, LEGS: 0 });

    for (const table of [none, half, full]) {
      const sum = LIMB_ZONES.reduce((acc, z) => acc + table[z], 0);
      expect(sum).toBe(10000);
    }

    // Verify FULL cover never rolls LEGS across many deterministic shots.
    const shooter = makeOperator({ pos: { x: 0, y: 0, z: 0 }, role: 'marksman' });
    const target = makeEnemy({ pos: { x: 1, y: 0, z: 0 } });
    const sr25 = getWeaponDef('wpn_sr25')!;
    const ammo = getAmmoDef('ammo_762_fmj')!;
    let rng = createRng('full-cover-no-legs');
    for (let i = 0; i < 120; i++) {
      const res = resolveShot({
        rng,
        attacker: shooter,
        defender: target,
        weaponDef: sr25,
        ammoDef: ammo,
        mode: 'AIMED',
        coverLevel: 'FULL',
      });
      rng = res.nextRng;
      for (const r of res.rounds) {
        if (r.hit) {
          expect(r.limb).not.toBe('LEGS');
        }
      }
    }
  });

  it('evaluates the armor pen curve boundaries and durability scaling', () => {
    // Class 4 full durability => effArmor = 40
    expect(computeArmorPenChanceBp(20, 4, 85, 85)).toBe(500); // diff = -20
    expect(computeArmorPenChanceBp(25, 4, 85, 85)).toBe(500); // diff = -15
    expect(computeArmorPenChanceBp(30, 4, 85, 85)).toBe(2000); // diff = -10
    expect(computeArmorPenChanceBp(40, 4, 85, 85)).toBe(5000); // diff = 0
    expect(computeArmorPenChanceBp(45, 4, 85, 85)).toBe(7250); // diff = +5
    expect(computeArmorPenChanceBp(50, 4, 85, 85)).toBe(9500); // diff = +10
    expect(computeArmorPenChanceBp(60, 4, 85, 85)).toBe(9500); // diff = +20

    // Durability scaling: half durability Class 4 (effArmor = floor(40 * 42 / 85) = 19)
    expect(computeArmorPenChanceBp(19, 4, 42, 85)).toBe(5000);
    // Zero durability => effArmor = 0 => diff = penPower >= 10 => 9500 bp
    expect(computeArmorPenChanceBp(15, 4, 0, 85)).toBe(9500);
    // Class 0 / no armor => 10000 bp
    expect(computeArmorPenChanceBp(15, 0, 0, 0)).toBe(10000);
  });

  it('protects ARMS with Class 4 Heavy Vest and distinguishes pen vs blunt wear', () => {
    const ak = getWeaponDef('wpn_ak74m')!;
    const fmj = getAmmoDef('ammo_545_fmj')!; // pen 19, dmg 46, armorDamage 15
    const ap = getAmmoDef('ammo_545_ap')!; // pen 38, dmg 34, armorDamage 24
    const shooter = makeOperator({ pos: { x: 0, y: 0, z: 0 } });
    const heavyDefender = makeEnemy({
      pos: { x: 2, y: 0, z: 0 },
      loadout: {
        weapon: null,
        helmet: makeArmorItem('h1', 'hlm_c4_altyn'),
        vest: makeArmorItem('v1', 'arm_c4_heavy'),
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
      },
    });

    const fmjBreakdown = computeShotBreakdown({
      attacker: shooter,
      defender: heavyDefender,
      weaponDef: ak,
      ammoDef: fmj,
      mode: 'SNAP',
      coverLevel: 'FULL',
    });
    const armsOdds = fmjBreakdown.limbOdds.find((o) => o.limb === 'ARMS');
    const thoraxOdds = fmjBreakdown.limbOdds.find((o) => o.limb === 'THORAX');
    const headOdds = fmjBreakdown.limbOdds.find((o) => o.limb === 'HEAD');
    expect(armsOdds?.armorClass).toBe(4);
    expect(thoraxOdds?.armorClass).toBe(4);
    expect(headOdds?.armorClass).toBe(4);
    expect(armsOdds?.penChanceBp).toBe(500); // 19 - 40 = -21 <= -15
    expect(fmjBreakdown.penChanceBp).toBe(500);

    // Search deterministic seeds to observe BOTH penetrated and blunt armor hits.
    let sawPen = false;
    let sawBlunt = false;
    const expectedPenWear = Math.floor((ap.armorDamage * 6000) / 10000); // 14
    const expectedBluntDmg = Math.max(2, Math.floor((ap.fleshDamage * 1500) / 10000)); // 5

    for (let s = 0; s < 100 && (!sawPen || !sawBlunt); s++) {
      const res = resolveShot({
        rng: createRng(`pen-blunt-${s}`),
        attacker: shooter,
        defender: heavyDefender,
        weaponDef: ak,
        ammoDef: ap,
        mode: 'AIMED',
        coverLevel: 'FULL',
      });
      const r = res.rounds[0];
      if (!r || !r.hit || r.armorPenetrated === undefined) {
        continue;
      }
      const startDurability = r.limb === 'HEAD' ? 55 : 85;
      if (r.armorPenetrated && !sawPen) {
        sawPen = true;
        expect(r.armorDurabilityAfter).toBe(startDurability - expectedPenWear);
        expect(r.fleshDamage).toBeGreaterThanOrEqual(Math.floor((ap.fleshDamage * 8500) / 10000));
        expect(r.fleshDamage).toBeLessThanOrEqual(ap.fleshDamage);
        expect(r.bluntDamage).toBe(0);
      } else if (!r.armorPenetrated && !sawBlunt) {
        sawBlunt = true;
        expect(r.armorDurabilityAfter).toBe(startDurability - ap.armorDamage);
        expect(r.bluntDamage).toBe(expectedBluntDmg);
        expect(r.fleshDamage).toBe(0);
        expect(r.bleedApplied).toBe(false);
      }
    }
    expect(sawPen).toBe(true);
    expect(sawBlunt).toBe(true);
  });

  it('handles blacked ARMS (100% overflow), overkill overflow, cascading distribution, and Head/Thorax KIA', () => {
    // Blacking ARMS with overkill (100 dmg on 70 HP ARMS) blacks ARMS AND spreads 30 excess evenly.
    const fresh = createBaseLimbs();
    const blackArms = applyLimbDamage(fresh, 'ARMS', 100);
    expect(blackArms.limbs.ARMS.hp).toBe(0);
    expect(blackArms.limbs.ARMS.blacked).toBe(true);
    expect(blackArms.limbBlacked).toBe(true);
    expect(blackArms.appliedDamage).toBe(70);
    expect(blackArms.overflowDamage).toBe(30);
    expect(blackArms.overflowByLimb).toEqual({ THORAX: 10, HEAD: 10, LEGS: 10 });
    expect(blackArms.limbs.THORAX.hp).toBe(75);
    expect(blackArms.limbs.HEAD.hp).toBe(25);
    expect(blackArms.limbs.LEGS.hp).toBe(60);
    expect(blackArms.killed).toBe(false);

    // Hitting already-blacked ARMS spreads 100% deterministically with no lost damage.
    const armsOverflow = applyLimbDamage(blackArms.limbs, 'ARMS', 10);
    expect(armsOverflow.overflowDamage).toBe(10);
    expect(armsOverflow.overflowByLimb).toEqual({ THORAX: 4, HEAD: 3, LEGS: 3 });
    expect(armsOverflow.limbs.THORAX.hp).toBe(71);
    expect(armsOverflow.limbs.HEAD.hp).toBe(22);
    expect(armsOverflow.limbs.LEGS.hp).toBe(57);
    expect(armsOverflow.killed).toBe(false);

    // Cascading overflow: LEGS at 4 HP blacks out mid-distribution and leftover 6 spreads to THORAX/HEAD.
    const cascadeBase = createBaseLimbs();
    cascadeBase.ARMS.hp = 0;
    cascadeBase.ARMS.blacked = true;
    cascadeBase.LEGS.hp = 4;
    const cascadeRes = applyLimbDamage(cascadeBase, 'ARMS', 30);
    expect(cascadeRes.overflowDamage).toBe(30);
    expect(cascadeRes.overflowByLimb).toEqual({ THORAX: 13, HEAD: 13, LEGS: 4 });
    expect(cascadeRes.limbs.LEGS.blacked).toBe(true);
    expect(cascadeRes.limbs.THORAX.hp).toBe(72);
    expect(cascadeRes.limbs.HEAD.hp).toBe(22);
    expect(cascadeRes.killed).toBe(false);

    // Overkill on blacking ARMS can kill when overflow zeroes HEAD.
    const lowHead = createBaseLimbs();
    lowHead.HEAD.hp = 5;
    const armOverkillKill = applyLimbDamage(lowHead, 'ARMS', 100);
    expect(armOverkillKill.limbs.ARMS.blacked).toBe(true);
    expect(armOverkillKill.limbs.HEAD.hp).toBe(0);
    expect(armOverkillKill.limbs.HEAD.blacked).toBe(true);
    expect(armOverkillKill.killed).toBe(true);

    // Hitting already-blacked LEGS spreads 100% and can cause overflow KIA.
    const withBlackLegs = createBaseLimbs();
    withBlackLegs.LEGS.hp = 0;
    withBlackLegs.LEGS.blacked = true;
    withBlackLegs.HEAD.hp = 10;
    const legOverflowKill = applyLimbDamage(withBlackLegs, 'LEGS', 30);
    expect(legOverflowKill.overflowDamage).toBe(30);
    expect(legOverflowKill.overflowByLimb).toEqual({ THORAX: 10, HEAD: 10, ARMS: 10 });
    expect(legOverflowKill.limbs.HEAD.hp).toBe(0);
    expect(legOverflowKill.limbs.HEAD.blacked).toBe(true);
    expect(legOverflowKill.killed).toBe(true);

    // Direct Thorax/Head lethal hit causes KIA.
    const directThorax = applyLimbDamage(createBaseLimbs(), 'THORAX', 85);
    expect(directThorax.limbs.THORAX.blacked).toBe(true);
    expect(directThorax.killed).toBe(true);

    const directHead = applyLimbDamage(createBaseLimbs(), 'HEAD', 35);
    expect(directHead.limbs.HEAD.blacked).toBe(true);
    expect(directHead.killed).toBe(true);
  });

  it('applies accuracy modifiers, burst recoil stacking, optics, roles, and analgesia', () => {
    const ak = getWeaponDef('wpn_ak74m')!; // base 7000, aimed +1600, burst 3, recoil 850, opt 8, range 14
    const ammo545 = getAmmoDef('ammo_545_fmj')!;
    const sr25 = getWeaponDef('wpn_sr25')!; // semi-only
    const ammo762 = getAmmoDef('ammo_762_fmj')!;
    const defender = makeEnemy({ pos: { x: 6, y: 0, z: 0 } });

    // SR-25 rejects BURST mode.
    const srBurst = computeShotBreakdown({
      attacker: makeOperator({ role: 'marksman' }),
      defender,
      weaponDef: sr25,
      ammoDef: ammo762,
      mode: 'BURST',
      coverLevel: 'NONE',
    });
    expect(srBurst.ok).toBe(false);

    // Rifleman + Compensator => 0.5x * 0.5x = 0.25x recoil => floor(850 * 2500 / 10000) = 212
    const rflComp = makeOperator({
      role: 'rifleman',
      pos: { x: 0, y: 0, z: 0 },
      loadout: {
        weapon: {
          id: 'w1',
          defId: 'wpn_ak74m',
          attachedMods: {
            muzzle: { id: 'm1', defId: 'mod_compensator' },
            optic: { id: 'o1', defId: 'mod_red_dot' },
          },
        },
        helmet: null,
        vest: null,
      rig: null,
      backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
      },
    });
    const burst = computeShotBreakdown({
      attacker: rflComp,
      defender,
      weaponDef: ak,
      ammoDef: ammo545,
      mode: 'BURST',
      coverLevel: 'NONE',
    });
    expect(burst.ok).toBe(true);
    expect(burst.burstRecoilPerRoundBp).toBe(212);
    // Red dot does not apply to BURST.
    expect(burst.burstRoundChancesBp).toEqual([7000, 6788, 6576]);
    expect(burst.expectedDamage).toBe(
      Math.floor(((7000 + 6788 + 6576) * ammo545.fleshDamage) / 10000)
    );

    // Red dot applies +600 bp on SNAP.
    const snapRedDot = computeShotBreakdown({
      attacker: rflComp,
      defender,
      weaponDef: ak,
      ammoDef: ammo545,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    expect(snapRedDot.hitChanceBp).toBe(7600);

    // Marksman + ACOG 4x + Aimed + High Ground at dist 10 (within SR-25 opt 12).
    // 7600 + 2000 (aimed) + 1200 (ACOG) + 1000 (Marksman aimed) + 1000 (HG) + 1000 (Marksman HG) => clamped 9800.
    const mrkAcog = makeOperator({
      role: 'marksman',
      pos: { x: 0, y: 0, z: 1 },
      loadout: {
        weapon: {
          id: 'w2',
          defId: 'wpn_sr25',
          attachedMods: { optic: { id: 'o2', defId: 'mod_acog_4x' } },
        },
        helmet: null,
        vest: null,
      rig: null,
      backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
      },
    });
    const mrkHigh = computeShotBreakdown({
      attacker: mrkAcog,
      defender: makeEnemy({ pos: { x: 10, y: 0, z: 0 } }),
      weaponDef: sr25,
      ammoDef: ammo762,
      mode: 'AIMED',
      coverLevel: 'FULL', // -2400 still leaves > 9800 => clamped 9800
    });
    expect(mrkHigh.hitChanceBp).toBe(9800);

    // ACOG CQB penalty (-500) at dist <= 3.
    const mrkCqb = computeShotBreakdown({
      attacker: makeOperator({
        role: 'rifleman',
        pos: { x: 0, y: 0, z: 0 },
        loadout: {
          weapon: {
            id: 'w3',
            defId: 'wpn_ak74m',
            attachedMods: { optic: { id: 'o3', defId: 'mod_acog_4x' } },
          },
          helmet: null,
          vest: null,
      rig: null,
      backpack: null,
          meds: [],
          ammoPool: [],
          rigMags: [],
        },
      }),
      defender: makeEnemy({ pos: { x: 3, y: 0, z: 0 } }),
      weaponDef: ak,
      ammoDef: ammo545,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    expect(mrkCqb.hitChanceBp).toBe(6500);

    // Pointman +1000 CQB at dist <= 5.
    const ptm = makeOperator({ role: 'pointman', pos: { x: 0, y: 0, z: 0 } });
    const ptmNear = computeShotBreakdown({
      attacker: ptm,
      defender: makeEnemy({ pos: { x: 5, y: 0, z: 0 } }),
      weaponDef: ak,
      ammoDef: ammo545,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    const ptmFar = computeShotBreakdown({
      attacker: ptm,
      defender: makeEnemy({ pos: { x: 6, y: 0, z: 0 } }),
      weaponDef: ak,
      ammoDef: ammo545,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    expect(ptmNear.hitChanceBp).toBe(8000);
    expect(ptmFar.hitChanceBp).toBe(7000);

    // Blacked Arms (-1500) and Fractured Arms (-800), suppressed when analgesiaTurns > 0.
    const injuredLimbs = createBaseLimbs();
    injuredLimbs.ARMS.hp = 0;
    injuredLimbs.ARMS.blacked = true;
    const blackedShooter = makeOperator({ limbs: injuredLimbs, analgesiaTurns: 0 });
    const painkillerShooter = makeOperator({ limbs: injuredLimbs, analgesiaTurns: 2 });
    expect(
      computeShotBreakdown({
        attacker: blackedShooter,
        defender,
        weaponDef: ak,
        ammoDef: ammo545,
        mode: 'SNAP',
        coverLevel: 'NONE',
      }).hitChanceBp
    ).toBe(5500);
    expect(
      computeShotBreakdown({
        attacker: painkillerShooter,
        defender,
        weaponDef: ak,
        ammoDef: ammo545,
        mode: 'SNAP',
        coverLevel: 'NONE',
      }).hitChanceBp
    ).toBe(7000);

    const fracLimbs = createBaseLimbs();
    fracLimbs.ARMS.fractured = true;
    expect(
      computeShotBreakdown({
        attacker: makeOperator({ limbs: fracLimbs, analgesiaTurns: 0 }),
        defender,
        weaponDef: ak,
        ammoDef: ammo545,
        mode: 'SNAP',
        coverLevel: 'NONE',
      }).hitChanceBp
    ).toBe(6200);

    // Range falloff + hard out-of-range clamp to >= 500 bp.
    const farTarget = makeEnemy({ pos: { x: 22, y: 0, z: 0 } });
    const farShot = computeShotBreakdown({
      attacker: makeOperator({ pos: { x: 0, y: 0, z: 0 } }),
      defender: farTarget,
      weaponDef: ak,
      ammoDef: ammo545,
      mode: 'SNAP',
      coverLevel: 'FULL',
    });
    expect(farShot.hitChanceBp).toBe(500);

    // Level 5 adds +1600 bp accuracy.
    const lv5 = makeOperator({ level: 5 });
    expect(
      computeShotBreakdown({
        attacker: lv5,
        defender,
        weaponDef: ak,
        ammoDef: ammo545,
        mode: 'SNAP',
        coverLevel: 'NONE',
      }).hitChanceBp
    ).toBe(8600);
  });

  it('applies Deadeye, Iron Nerves, Quickdraw, and Armor Piercer perks accurately', () => {
    const ak = getWeaponDef('wpn_ak74m')!; // base 7000, snap 3 AP, aimed 5 AP, burst 6 AP
    const fmj = getAmmoDef('ammo_545_fmj')!; // pen 19, dmg 46
    const target = makeEnemy({
      pos: { x: 6, y: 0, z: 0 },
      loadout: {
        weapon: null,
        helmet: makeArmorItem('h_perk', 'hlm_c4_altyn'),
        vest: makeArmorItem('v_perk', 'arm_c4_heavy'),
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
      },
    });
    const baseOp = makeOperator({ pos: { x: 0, y: 0, z: 0 } });
    const deadeyeOp = makeOperator({ pos: { x: 0, y: 0, z: 0 }, perks: ['perk_deadeye'] });
    const ironOp = makeOperator({ pos: { x: 0, y: 0, z: 0 }, perks: ['perk_iron_nerves'] });
    const apOp = makeOperator({ pos: { x: 0, y: 0, z: 0 }, perks: ['perk_armor_piercer'] });

    // Deadeye adds +800 bp across SNAP, AIMED, and BURST.
    for (const mode of ['SNAP', 'AIMED', 'BURST'] as const) {
      const b0 = computeShotBreakdown({
        attacker: baseOp,
        defender: target,
        weaponDef: ak,
        ammoDef: fmj,
        mode,
        coverLevel: 'NONE',
      });
      const b1 = computeShotBreakdown({
        attacker: deadeyeOp,
        defender: target,
        weaponDef: ak,
        ammoDef: fmj,
        mode,
        coverLevel: 'NONE',
      });
      expect(b1.hitChanceBp).toBe(Math.min(9800, b0.hitChanceBp + 800));
    }

    // Iron Nerves adds +1000 bp on AIMED and overwatch reaction SNAP, NOT regular SNAP.
    const snapBase = computeShotBreakdown({
      attacker: baseOp,
      defender: target,
      weaponDef: ak,
      ammoDef: fmj,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    const snapIron = computeShotBreakdown({
      attacker: ironOp,
      defender: target,
      weaponDef: ak,
      ammoDef: fmj,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    const owIron = computeShotBreakdown({
      attacker: ironOp,
      defender: target,
      weaponDef: ak,
      ammoDef: fmj,
      mode: 'SNAP',
      coverLevel: 'NONE',
      isOverwatchReaction: true,
    });
    const aimedBase = computeShotBreakdown({
      attacker: baseOp,
      defender: target,
      weaponDef: ak,
      ammoDef: fmj,
      mode: 'AIMED',
      coverLevel: 'NONE',
    });
    const aimedIron = computeShotBreakdown({
      attacker: ironOp,
      defender: target,
      weaponDef: ak,
      ammoDef: fmj,
      mode: 'AIMED',
      coverLevel: 'NONE',
    });
    expect(snapIron.hitChanceBp).toBe(snapBase.hitChanceBp);
    expect(owIron.hitChanceBp).toBe(snapBase.hitChanceBp + 1000);
    expect(aimedIron.hitChanceBp).toBe(aimedBase.hitChanceBp + 1000);

    // Quickdraw reduces SNAP/AIMED by 1 AP (min 2), leaves BURST unchanged.
    expect(getShotApCost(ak, 'SNAP', ['perk_quickdraw'])).toBe(2);
    expect(getShotApCost(ak, 'AIMED', ['perk_quickdraw'])).toBe(4);
    expect(getShotApCost(ak, 'BURST', ['perk_quickdraw'])).toBe(6);
    expect(getShotApCost({ ...ak, snapAp: 2 }, 'SNAP', ['perk_quickdraw'])).toBe(2);

    // Armor Piercer adds +8 penPower and +15% flesh damage (11500 bp) in breakdown & resolveShot.
    const baseBreak = computeShotBreakdown({
      attacker: baseOp,
      defender: target,
      weaponDef: ak,
      ammoDef: fmj,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    const apBreak = computeShotBreakdown({
      attacker: apOp,
      defender: target,
      weaponDef: ak,
      ammoDef: fmj,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    const baseThorax = baseBreak.limbOdds.find((l) => l.limb === 'THORAX')!;
    const apThorax = apBreak.limbOdds.find((l) => l.limb === 'THORAX')!;
    expect(apThorax.penChanceBp).toBeGreaterThan(baseThorax.penChanceBp);
    expect(apThorax.penChanceBp).toBe(
      computeArmorPenChanceBp(fmj.penPower + 8, 4, 85, 85)
    );
    const unarmored = makeEnemy({ pos: { x: 6, y: 0, z: 0 } });
    const baseFleshBreak = computeShotBreakdown({
      attacker: baseOp,
      defender: unarmored,
      weaponDef: ak,
      ammoDef: fmj,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    const apFleshBreak = computeShotBreakdown({
      attacker: apOp,
      defender: unarmored,
      weaponDef: ak,
      ammoDef: fmj,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    const expectedBoostedDmg = Math.floor((fmj.fleshDamage * 11500) / 10000);
    expect(apFleshBreak.expectedDamage).toBe(
      Math.floor((apFleshBreak.hitChanceBp * expectedBoostedDmg) / 10000)
    );
    expect(apFleshBreak.expectedDamage).toBeGreaterThan(baseFleshBreak.expectedDamage);

    // Confirm resolveShot applies the +15% flesh damage boost on a penetrating hit.
    const pointBlank = makeEnemy({ pos: { x: 1, y: 0, z: 0 } });
    let rng = createRng('perk-ap-resolve');
    let foundHit = false;
    for (let i = 0; i < 30; i++) {
      const res = resolveShot({
        rng,
        attacker: apOp,
        defender: pointBlank,
        weaponDef: ak,
        ammoDef: fmj,
        mode: 'AIMED',
        coverLevel: 'NONE',
      });
      rng = res.nextRng;
      const hitRound = res.rounds.find((r) => r.hit);
      if (hitRound) {
        foundHit = true;
        expect(hitRound.fleshDamage).toBe(expectedBoostedDmg);
        break;
      }
    }
    expect(foundHit).toBe(true);
  });

  it('applies Sleight of Hand reload/pack/unload discounts and Ghost Step noise reduction', () => {
    const ak = getWeaponDef('wpn_ak74m')!;
    const mrkSleight = makeOperator({ role: 'marksman', perks: ['perk_sleight_of_hand'] });
    const rflSleight = makeOperator({ role: 'rifleman', perks: ['perk_sleight_of_hand'] });

    expect(getReloadApCost('RELOAD_TACTICAL', mrkSleight, ak)).toBe(2);
    expect(getReloadApCost('RELOAD_FAST_DROP', rflSleight, ak)).toBe(1); // clamped min 1
    expect(getPackMagApCost(mrkSleight)).toBe(PACK_MAG_AP_COST - 1);
    expect(getUnloadMagApCost(mrkSleight)).toBe(UNLOAD_MAG_AP_COST - 1);

    // Ghost Step silences stairs and heavy walk, cuts sprint noise by 3 tiles.
    expect(getMoveStepNoise(true, false, false, ['perk_ghost_step'])).toBe(0);
    expect(getMoveStepNoise(false, false, true, ['perk_ghost_step'])).toBe(0);
    expect(getMoveStepNoise(false, true, false, ['perk_ghost_step'])).toBe(NOISE_SPRINT - 3);
    expect(getMoveStepNoise(true, true, false, ['perk_ghost_step'])).toBe(NOISE_STAIRS_SPRINT - 3);
  });

  it('evaluates exact 120-degree forward vision cone math for patrol enemies', () => {
    const origin = { x: 5, y: 5, z: 0 };
    expect(isInForwardVisionCone(origin, { x: 1, y: 0 }, { x: 9, y: 5, z: 0 })).toBe(true);
    expect(isInForwardVisionCone(origin, { x: 1, y: 0 }, { x: 8, y: 8, z: 0 })).toBe(true); // 45 deg
    expect(isInForwardVisionCone(origin, { x: 1, y: 0 }, { x: 6, y: 6, z: 0 })).toBe(true); // 45 deg
    expect(isInForwardVisionCone(origin, { x: 1, y: 0 }, { x: 5, y: 9, z: 0 })).toBe(false); // 90 deg
    expect(isInForwardVisionCone(origin, { x: 1, y: 0 }, { x: 2, y: 5, z: 0 })).toBe(false); // behind
    expect(isInForwardVisionCone(origin, { x: 1, y: 0 }, { x: 9, y: 5, z: 2 })).toBe(false); // |dz| > 1
    expect(isInForwardVisionCone(origin, { x: 1, y: 1 }, { x: 8, y: 8, z: 0 })).toBe(true);
    expect(isInForwardVisionCone(origin, { x: 1, y: 1 }, { x: 2, y: 2, z: 0 })).toBe(false);
  });

  it('supports varied weapon AP/burst economies and all 3 mod slots (muzzle, optic, underbarrel)', () => {
    const mp9 = getWeaponDef('wpn_mp9')!;
    const aa12 = getWeaponDef('wpn_aa12')!;
    const mk14 = getWeaponDef('wpn_mk14_ebr')!;
    const ak = getWeaponDef('wpn_ak74m')!;
    const saiga = getWeaponDef('wpn_saiga12')!;
    const sr25 = getWeaponDef('wpn_sr25')!;
    const ammo9 = getAmmoDef('ammo_9x19_fmj')!;
    const ammo545 = getAmmoDef('ammo_545_fmj')!;
    const buck = getAmmoDef('ammo_12ga_buck')!;
    const ammo762 = getAmmoDef('ammo_762_fmj')!;
    const target = makeEnemy({
      pos: { x: 5, y: 0, z: 0 },
      loadout: {
        weapon: null,
        helmet: makeArmorItem('h_m', 'hlm_c4_altyn'),
        vest: makeArmorItem('v_m', 'arm_c4_heavy'),
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
      },
    });

    // MP9: 2 AP Snap, 6 AP Aimed, 4 AP 4-rd Burst; Quickdraw clamps Snap at 2 AP and drops Aimed to 5 AP.
    expect(getShotApCost(mp9, 'SNAP')).toBe(2);
    expect(getShotApCost(mp9, 'AIMED')).toBe(6);
    expect(getShotApCost(mp9, 'BURST')).toBe(4);
    expect(getShotApCost(mp9, 'SNAP', ['perk_quickdraw'])).toBe(2);
    expect(getShotApCost(mp9, 'AIMED', ['perk_quickdraw'])).toBe(5);
    const mp9Burst = computeShotBreakdown({
      attacker: makeOperator({
        role: 'medic',
        pos: { x: 0, y: 0, z: 0 },
        loadout: {
          weapon: {
            id: 'w_mp9',
            defId: 'wpn_mp9',
            attachedMods: {
              optic: { id: 'o_holo', defId: 'mod_holo_sight' },
              underbarrel: { id: 'u_las', defId: 'mod_laser_sight' },
            },
          },
          helmet: null,
          vest: null,
          rig: null,
          backpack: null,
          meds: [],
          ammoPool: [],
          rigMags: [],
        },
      }),
      defender: target,
      weaponDef: mp9,
      ammoDef: ammo9,
      mode: 'BURST',
      coverLevel: 'NONE',
    });
    expect(mp9Burst.ok).toBe(true);
    expect(mp9Burst.apCost).toBe(4);
    expect(mp9Burst.shotsFired).toBe(4);
    expect(mp9Burst.burstRoundChancesBp).toHaveLength(4);
    // 6200 - 400 (range 5 vs opt 4) + 800 (holo burst) + 400 (holo CQB <=5) + 700 (laser CQB <=5) = 7700
    expect(mp9Burst.burstRoundChancesBp[0]).toBe(7700);

    // AA-12 fires 3-shell burst for 7 AP; Mk 14 fires 2-rd 7.62 burst for 7 AP.
    const aa12Burst = computeShotBreakdown({
      attacker: makeOperator({ role: 'pointman' }),
      defender: target,
      weaponDef: aa12,
      ammoDef: buck,
      mode: 'BURST',
      coverLevel: 'NONE',
    });
    expect(aa12Burst.ok).toBe(true);
    expect(aa12Burst.apCost).toBe(7);
    expect(aa12Burst.shotsFired).toBe(3);
    const mk14Burst = computeShotBreakdown({
      attacker: makeOperator({ role: 'marksman' }),
      defender: target,
      weaponDef: mk14,
      ammoDef: ammo762,
      mode: 'BURST',
      coverLevel: 'NONE',
    });
    expect(mk14Burst.ok).toBe(true);
    expect(mk14Burst.apCost).toBe(7);
    expect(mk14Burst.shotsFired).toBe(2);

    // Heavy Muzzle Brake increases noise by +2 (14 -> 16), cuts burst recoil by 35%, +5% aimed, +1 opt range.
    const brakeWeapon: ItemInstance = {
      id: 'w_brake',
      defId: 'wpn_ak74m',
      attachedMods: {
        muzzle: { id: 'm_brk', defId: 'mod_muzzle_brake' },
        underbarrel: { id: 'u_grip', defId: 'mod_foregrip' },
      },
    };
    expect(getGunshotNoiseRadius(ak, brakeWeapon)).toBe(16);
    expect(isWeaponSuppressed(brakeWeapon)).toBe(false);
    const brakeBurst = computeShotBreakdown({
      attacker: makeOperator({
        role: 'rifleman',
        pos: { x: 0, y: 0, z: 0 },
        loadout: {
          weapon: brakeWeapon,
          helmet: null,
          vest: null,
          rig: null,
          backpack: null,
          meds: [],
          ammoPool: [],
          rigMags: [],
        },
      }),
      defender: makeEnemy({ pos: { x: 9, y: 0, z: 0 } }), // opt 8+1 = 9 -> zero range falloff!
      weaponDef: ak,
      ammoDef: ammo545,
      mode: 'BURST',
      coverLevel: 'NONE',
    });
    // Recoil mult: 0.65 (brake) -> floor(10000*6500/10000)=6500; *0.65 (grip)=4225; *0.5 (RFL)=2112 -> floor(850*2112/10000)=179
    expect(brakeBurst.burstRecoilPerRoundBp).toBe(179);
    // 7000 + 500 (foregrip burst) = 7500 with no range falloff at tile 9.
    expect(brakeBurst.hitChanceBp).toBe(7500);

    // Extended Tactical Choke adds +2 opt/max range and +3 armorPen in breakdown & resolveShot.
    const chokeOp = makeOperator({
      role: 'pointman',
      pos: { x: 0, y: 0, z: 0 },
      loadout: {
        weapon: {
          id: 'w_chk',
          defId: 'wpn_saiga12',
          attachedMods: { muzzle: { id: 'm_chk', defId: 'mod_choke' } },
        },
        helmet: null,
        vest: null,
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
      },
    });
    const chokeBreak = computeShotBreakdown({
      attacker: chokeOp,
      defender: target, // distance 5 vs saiga opt 3 + choke 2 + buck -1 = 4 -> 1t buckshot falloff (-1000)
      weaponDef: saiga,
      ammoDef: buck,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    // 6500 + 500 (choke snap) + 1000 (PTM CQB <=5) - 1000 (1t buckshot falloff) = 7000
    expect(chokeBreak.hitChanceBp).toBe(7000);
    expect(chokeBreak.limbOdds.find((l) => l.limb === 'THORAX')!.penChanceBp).toBe(
      computeArmorPenChanceBp(buck.penPower + 3, 4, 85, 85)
    );

    // Marksman 8x Scope + Bipod: +18% Aimed + 10% Bipod + 3 opt/max range, heavy CQB penalty at dist <= 5.
    const sniperOp = makeOperator({
      role: 'marksman',
      pos: { x: 0, y: 0, z: 0 },
      loadout: {
        weapon: {
          id: 'w_snp',
          defId: 'wpn_sr25',
          attachedMods: {
            optic: { id: 'o_8x', defId: 'mod_scope_8x' },
            underbarrel: { id: 'u_bp', defId: 'mod_bipod' },
          },
        },
        helmet: null,
        vest: null,
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
      },
    });
    // Distance 15 == sr25 opt 12 + 8x scope 3 -> no falloff; 7600+2000+1800+1000+1000 = 13400 -> clamped 9800.
    expect(
      computeShotBreakdown({
        attacker: sniperOp,
        defender: makeEnemy({ pos: { x: 15, y: 0, z: 0 } }),
        weaponDef: sr25,
        ammoDef: ammo762,
        mode: 'AIMED',
        coverLevel: 'NONE',
      }).hitChanceBp
    ).toBe(9800);
    // At distance 3 (<=5 and <=3): 7600 (base) - 1200 (8x CQB) - 400 (bipod CQB) = 6000.
    expect(
      computeShotBreakdown({
        attacker: sniperOp,
        defender: makeEnemy({ pos: { x: 3, y: 0, z: 0 } }),
        weaponDef: sr25,
        ammoDef: ammo762,
        mode: 'SNAP',
        coverLevel: 'NONE',
      }).hitChanceBp
    ).toBe(6000);
  });
});

describe('reload (pool & magazines)', () => {
  it('computes AP costs with Rifleman discount and Blacked Arms penalty', () => {
    const ak = getWeaponDef('wpn_ak74m')!;
    const blackArms = createBaseLimbs();
    blackArms.ARMS.hp = 0;
    blackArms.ARMS.blacked = true;

    const rfl = makeOperator({ role: 'rifleman' });
    const mrk = makeOperator({ role: 'marksman' });
    const mrkBlack = makeOperator({ role: 'marksman', limbs: blackArms, analgesiaTurns: 0 });
    const mrkAnalgesia = makeOperator({ role: 'marksman', limbs: blackArms, analgesiaTurns: 1 });

    expect(getReloadApCost('RELOAD_TACTICAL', rfl, ak)).toBe(2);
    expect(getReloadApCost('RELOAD_FAST_DROP', rfl, ak)).toBe(1);
    expect(getReloadApCost('RELOAD_TACTICAL', mrk, ak)).toBe(3);
    expect(getReloadApCost('RELOAD_TACTICAL', mrkBlack, ak)).toBe(4);
    expect(getReloadApCost('RELOAD_TACTICAL', mrkAnalgesia, ak)).toBe(3);
    expect(getPackMagApCost()).toBe(PACK_MAG_AP_COST);
    expect(PACK_MAG_AP_COST).toBe(4);
  });

  it('supports tactical reload, fast drop reload, pack mag, and caliber/grade guards', () => {
    const ak = getWeaponDef('wpn_ak74m')!;
    const op = makeOperator({
      role: 'marksman',
      activeMagItemId: 'mag_1',
      activeAmmoDefId: 'ammo_545_fmj',
      loadout: {
        weapon: { id: 'w1', defId: 'wpn_ak74m' },
        helmet: null,
        vest: null,
      rig: null,
      backpack: null,
        meds: [],
        ammoPool: [
          { id: 'loose_fmj', defId: 'ammo_545_fmj', quantity: 25 },
          { id: 'loose_ap', defId: 'ammo_545_ap', quantity: 20 },
          { id: 'loose_9mm', defId: 'ammo_9x19_fmj', quantity: 30 },
        ],
        rigMags: [
          { id: 'mag_1', defId: 'mag_ak74_30', loadedAmmoDefId: 'ammo_545_fmj', loadedCount: 12 },
          { id: 'mag_2', defId: 'mag_ak74_30', loadedAmmoDefId: 'ammo_545_ap', loadedCount: 30 },
          { id: 'mag_3', defId: 'mag_ak74_30', loadedCount: 0 },
        ],
      },
    });

    // Tactical reload keeps partial old mag inside rigMags.
    const tac = resolveReloadTactical(op, ak);
    expect(tac.ok).toBe(true);
    expect(tac.newMagItemId).toBe('mag_2');
    expect(tac.oldMagItemId).toBe('mag_1');
    expect(tac.loadedCount).toBe(30);
    expect(tac.noiseRadius).toBe(NOISE_RELOAD);
    expect(tac.apCost).toBe(3);
    expect(tac.unit.loadout.rigMags.find((m) => m.id === 'mag_1')?.loadedCount).toBe(12);

    // Fire 1 round from mag_2.
    const shot = consumeLoadedRound(tac.unit, 'magazines');
    expect(shot.ok).toBe(true);
    expect(shot.ammoDefId).toBe('ammo_545_ap');
    expect(shot.remainingCount).toBe(29);
    expect(getLoadedAmmoState(shot.unit, 'magazines')).toEqual({
      mode: 'magazines',
      count: 29,
      ammoDefId: 'ammo_545_ap',
      magItemId: 'mag_2',
    });

    // Fast drop removes active mag (mag_2) and returns it as droppedMagItem, loading mag_1.
    const fast = resolveReloadFastDrop(shot.unit, ak);
    expect(fast.ok).toBe(true);
    expect(fast.noiseRadius).toBe(NOISE_RELOAD_DROP);
    expect(fast.apCost).toBe(2);
    expect(fast.newMagItemId).toBe('mag_1');
    expect(fast.droppedMagItem?.id).toBe('mag_2');
    expect(fast.droppedMagItem?.loadedCount).toBe(29);
    expect(fast.unit.loadout.rigMags.some((m) => m.id === 'mag_2')).toBe(false);

    // Packing rejects ammo grade mismatch on partial mag_1 (FMJ).
    const badGrade = resolvePackMag(fast.unit, 'mag_1', 'ammo_545_ap');
    expect(badGrade.ok).toBe(false);

    // Packing rejects wrong caliber on empty mag_3.
    const badCal = resolvePackMag(fast.unit, 'mag_3', 'ammo_9x19_fmj');
    expect(badCal.ok).toBe(false);

    // Packing loads at most 10 rounds per action.
    const packed = resolvePackMag(fast.unit, 'mag_1', 'ammo_545_fmj');
    expect(packed.ok).toBe(true);
    expect(packed.roundsAdded).toBe(PACK_MAG_MAX_ROUNDS);
    expect(packed.loadedCount).toBe(22);
    expect(packed.apCost).toBe(4);
    expect(packed.noiseRadius).toBe(NOISE_PACK_MAG);
    expect(packed.unit.loadout.ammoPool.find((s) => s.defId === 'ammo_545_fmj')?.quantity).toBe(15);

    // Second pack finishes mag_1 at capacity 30 (only 8 rounds added).
    const packed2 = resolvePackMag(packed.unit, 'mag_1');
    expect(packed2.ok).toBe(true);
    expect(packed2.roundsAdded).toBe(8);
    expect(packed2.loadedCount).toBe(30);

    // Emptying a 1-round mag clears loadedAmmoDefId so it can switch grades.
    const oneRoundOp = makeOperator({
      activeMagItemId: 'mag_last',
      loadout: {
        weapon: { id: 'w1', defId: 'wpn_ak74m' },
        helmet: null,
        vest: null,
      rig: null,
      backpack: null,
        meds: [],
        ammoPool: [{ id: 'ap_s', defId: 'ammo_545_ap', quantity: 10 }],
        rigMags: [
          {
            id: 'mag_last',
            defId: 'mag_ak74_30',
            loadedAmmoDefId: 'ammo_545_fmj',
            loadedCount: 1,
          },
        ],
      },
    });
    const lastRound = consumeLoadedRound(oneRoundOp, 'magazines');
    expect(lastRound.ok).toBe(true);
    expect(lastRound.ammoDefId).toBe('ammo_545_fmj');
    expect(lastRound.remainingCount).toBe(0);
    expect(lastRound.unit.loadout.rigMags[0]?.loadedAmmoDefId).toBeUndefined();
    const repackedAp = resolvePackMag(lastRound.unit, 'mag_last', 'ammo_545_ap');
    expect(repackedAp.ok).toBe(true);
    expect(repackedAp.ammoDefId).toBe('ammo_545_ap');
  });

  it('unloads loaded magazines back into ammoPool, clears grade lock, and reports rig overflow', () => {
    expect(getUnloadMagApCost()).toBe(UNLOAD_MAG_AP_COST);
    expect(UNLOAD_MAG_AP_COST).toBe(2);
    expect(NOISE_UNLOAD_MAG).toBe(1);

    const op = makeOperator({
      activeMagItemId: 'mag_fmj',
      activeAmmoDefId: 'ammo_545_fmj',
      loadout: {
        weapon: { id: 'w1', defId: 'wpn_ak74m' },
        helmet: null,
        vest: null,
        rig: null, // BASE_POCKET_SLOTS = 4
        backpack: null,
        meds: [],
        ammoPool: [{ id: 'ap_stack', defId: 'ammo_545_ap', quantity: 30 }], // 1s
        rigMags: [
          {
            id: 'mag_fmj',
            defId: 'mag_ak74_30', // 2s
            loadedAmmoDefId: 'ammo_545_fmj',
            loadedCount: 20,
          },
        ],
      },
    });

    const unloaded = resolveUnloadMag(op, 'mag_fmj');
    expect(unloaded.ok).toBe(true);
    expect(unloaded.roundsRemoved).toBe(20);
    expect(unloaded.overflowRounds).toBe(0);
    expect(unloaded.ammoDefId).toBe('ammo_545_fmj');
    expect(unloaded.apCost).toBe(2);
    expect(unloaded.noiseRadius).toBe(NOISE_UNLOAD_MAG);
    expect(unloaded.unit.loadout.rigMags[0]?.loadedCount).toBe(0);
    expect(unloaded.unit.loadout.rigMags[0]?.loadedAmmoDefId).toBeUndefined();
    expect(unloaded.unit.activeAmmoDefId).toBeUndefined();
    expect(unloaded.unit.loadout.ammoPool.find((s) => s.defId === 'ammo_545_fmj')?.quantity).toBe(20);

    // Can now pack chosen AP ammo into the emptied magazine.
    const packedAp = resolvePackMag(unloaded.unit, 'mag_fmj', 'ammo_545_ap');
    expect(packedAp.ok).toBe(true);
    expect(packedAp.ammoDefId).toBe('ammo_545_ap');
    expect(packedAp.loadedCount).toBe(10);

    // When rig has zero free slots and no matching ammo stack, overflowRounds is reported.
    const fullRigOp = makeOperator({
      loadout: {
        weapon: { id: 'w1', defId: 'wpn_ak74m' },
        helmet: null,
        vest: null,
        rig: null, // 4 slots total
        backpack: null,
        meds: [
          { id: 'm1', defId: 'med_bandage', charges: 1 }, // 1s
          { id: 'm2', defId: 'med_bandage', charges: 1 }, // 1s
        ],
        ammoPool: [],
        rigMags: [
          {
            id: 'mag_full',
            defId: 'mag_ak74_30', // 2s => total 4/4 slots
            loadedAmmoDefId: 'ammo_545_fmj',
            loadedCount: 15,
          },
        ],
      },
    });
    const overflow = resolveUnloadMag(fullRigOp, 'mag_full');
    expect(overflow.ok).toBe(true);
    expect(overflow.roundsRemoved).toBe(15);
    expect(overflow.overflowRounds).toBe(15);
    expect(overflow.unit.loadout.rigMags[0]?.loadedCount).toBe(0);
  });
});

describe('overwatch', () => {
  it('uses exact integer 90-degree cone math and Aimed/Snap AP thresholds', () => {
    expect(MIN_OVERWATCH_AP).toBe(4);
    expect(AIMED_OVERWATCH_AP).toBe(6);
    expect(OVERWATCH_HALF_ANGLE_DEG).toBe(45);

    const origin = { x: 5, y: 5, z: 0 };
    expect(isInOverwatchCone(origin, { x: 1, y: 0 }, { x: 8, y: 5, z: 0 })).toBe(true);
    expect(isInOverwatchCone(origin, { x: 1, y: 0 }, { x: 8, y: 8, z: 0 })).toBe(true); // exact 45 deg
    expect(isInOverwatchCone(origin, { x: 1, y: 0 }, { x: 8, y: 2, z: 0 })).toBe(true); // exact -45 deg
    expect(isInOverwatchCone(origin, { x: 1, y: 0 }, { x: 8, y: 9, z: 0 })).toBe(false); // > 45 deg
    expect(isInOverwatchCone(origin, { x: 1, y: 0 }, { x: 5, y: 8, z: 0 })).toBe(false); // 90 deg
    expect(isInOverwatchCone(origin, { x: 1, y: 0 }, { x: 2, y: 5, z: 0 })).toBe(false); // behind
    expect(isInOverwatchCone(origin, { x: 1, y: 0 }, { x: 5, y: 5, z: 0 })).toBe(false); // same tile
    expect(isInOverwatchCone(origin, { x: 1, y: 0 }, { x: 8, y: 5, z: 1 })).toBe(true); // |dz|=1
    expect(isInOverwatchCone(origin, { x: 1, y: 0 }, { x: 8, y: 5, z: 2 })).toBe(false); // |dz|>1

    // Diagonal facing (1, 1)
    expect(isInOverwatchCone(origin, { x: 1, y: 1 }, { x: 7, y: 7, z: 0 })).toBe(true);
    expect(isInOverwatchCone(origin, { x: 1, y: 1 }, { x: 7, y: 5, z: 0 })).toBe(true);
    expect(isInOverwatchCone(origin, { x: 1, y: 1 }, { x: 7, y: 4, z: 0 })).toBe(false);

    expect(getOverwatchFireMode(4)).toBe('SNAP');
    expect(getOverwatchFireMode(5)).toBe('SNAP');
    expect(getOverwatchFireMode(6)).toBe('AIMED');
    expect(getOverwatchFireMode(10)).toBe('AIMED');

    const inactive = createOverwatchState(3, { x: 1, y: 0 });
    expect(inactive.active).toBe(false);
    expect(shouldTriggerOverwatch(inactive, origin, { x: 8, y: 5, z: 0 }, true)).toBe(false);

    const active = createOverwatchState(6, { x: 1, y: 0 });
    expect(active.active).toBe(true);
    expect(shouldTriggerOverwatch(active, origin, { x: 8, y: 5, z: 0 }, true)).toBe(true);
    expect(shouldTriggerOverwatch(active, origin, { x: 8, y: 5, z: 0 }, false)).toBe(false);
    expect(shouldTriggerOverwatch(active, origin, { x: 2, y: 5, z: 0 }, true)).toBe(false);
  });
});

describe('noise', () => {
  it('enforces locked constants, floor penalties (dz*dz*4), and suppressor override', () => {
    expect(NOISE_WALK).toBe(0);
    expect(NOISE_WALK_HEAVY).toBe(2);
    expect(NOISE_SPRINT).toBe(6);
    expect(NOISE_STAIRS_WALK).toBe(2);
    expect(NOISE_STAIRS_SPRINT).toBe(5);
    expect(NOISE_DOOR_QUIET).toBe(2);
    expect(NOISE_DOOR_BREACH).toBe(9);
    expect(NOISE_RELOAD).toBe(2);
    expect(NOISE_RELOAD_DROP).toBe(4);
    expect(NOISE_PACK_MAG).toBe(2);
    expect(NOISE_SEARCH).toBe(2);
    expect(NOISE_MED).toBe(1);
    expect(NOISE_POWER_SWITCH).toBe(16);
    expect(NOISE_SUPPRESSED).toBe(5);

    const origin = { x: 0, y: 0, z: 0 };
    expect(isWithinNoiseRadius(origin, origin, NOISE_WALK)).toBe(false);
    // Floor difference 1 => dz*dz*4 = 4 => heard at radius 2, not radius 1.
    expect(isWithinNoiseRadius(origin, { x: 0, y: 0, z: 1 }, 2)).toBe(true);
    expect(isWithinNoiseRadius(origin, { x: 0, y: 0, z: 1 }, 1)).toBe(false);
    // Horizontal 4 + vertical 1 => 16 + 4 = 20 => heard at 5 (25), not 4 (16).
    expect(isWithinNoiseRadius(origin, { x: 4, y: 0, z: 1 }, 5)).toBe(true);
    expect(isWithinNoiseRadius(origin, { x: 4, y: 0, z: 1 }, 4)).toBe(false);

    const ak = getWeaponDef('wpn_ak74m')!;
    const unsuppressed: ItemInstance = { id: 'w1', defId: 'wpn_ak74m' };
    const suppressed: ItemInstance = {
      id: 'w2',
      defId: 'wpn_ak74m',
      attachedMods: { muzzle: { id: 'm1', defId: 'mod_suppressor' } },
    };
    expect(getGunshotNoiseRadius(ak)).toBe(14);
    expect(getGunshotNoiseRadius(ak, unsuppressed)).toBe(14);
    expect(isWeaponSuppressed(unsuppressed)).toBe(false);
    expect(getGunshotNoiseRadius(ak, suppressed)).toBe(NOISE_SUPPRESSED);
    expect(isWeaponSuppressed(suppressed)).toBe(true);

    const enemies = [
      makeEnemy({ id: 'e_near', pos: { x: 4, y: 0, z: 1 }, status: 'ACTIVE' }),
      makeEnemy({ id: 'e_dead', pos: { x: 1, y: 0, z: 0 }, status: 'KIA' }),
      makeEnemy({ id: 'e_far', pos: { x: 6, y: 0, z: 0 }, status: 'ACTIVE' }),
    ];
    expect(getAlertedEnemyIds(enemies, origin, NOISE_SUPPRESSED)).toEqual(['e_near']);
    expect(getAlertedEnemyIds(enemies, origin, NOISE_WALK)).toEqual([]);

    expect(makeNoiseRecord('n1', origin, 5, 'suppressed_shot', 3, 'op_1')).toEqual({
      id: 'n1',
      pos: origin,
      radius: 5,
      kind: 'suppressed_shot',
      turn: 3,
      sourceUnitId: 'op_1',
    });
  });
});

describe('medical', () => {
  it('applies all 4 meds, Medic bonuses, bleed ticks, bleed KIA, and analgesia decay', () => {
    const bandageDef = getMedDef('med_bandage')!;
    const splintDef = getMedDef('med_splint')!;
    const ifakDef = getMedDef('med_ifak')!;
    const painDef = getMedDef('med_painkiller')!;

    expect(getMedApCost(bandageDef, 'rifleman')).toBe(2);
    expect(getMedApCost(bandageDef, 'medic')).toBe(1);
    expect(getMedApCost(splintDef, 'medic')).toBe(2);
    expect(getMedApCost(ifakDef, 'medic')).toBe(2);
    expect(getMedApCost(painDef, 'medic')).toBe(1);

    // Bandage clears bleeding in priority order (THORAX before LEGS).
    const limbs = createBaseLimbs();
    limbs.THORAX.bleeding = true;
    limbs.LEGS.bleeding = true;
    limbs.LEGS.fractured = true;
    limbs.ARMS.fractured = true;

    const bandRes = applyMedItem(
      makeMedItem('b1', 'med_bandage'),
      bandageDef,
      'medic',
      limbs,
      0
    );
    expect(bandRes.ok).toBe(true);
    expect(bandRes.bleedCleared).toBe(true);
    expect(bandRes.clearedLimb).toBe('THORAX');
    expect(bandRes.limbs.THORAX.bleeding).toBe(false);
    expect(bandRes.limbs.LEGS.bleeding).toBe(true);
    expect(bandRes.updatedMedItem).toBeNull();
    expect(bandRes.consumed).toBe(true);
    expect(bandRes.apCost).toBe(1);

    // Splint clears fracture prioritizing LEGS over ARMS.
    const splintRes = applyMedItem(
      makeMedItem('s1', 'med_splint'),
      splintDef,
      'rifleman',
      bandRes.limbs,
      0
    );
    expect(splintRes.ok).toBe(true);
    expect(splintRes.fractureCleared).toBe(true);
    expect(splintRes.clearedLimb).toBe('LEGS');
    expect(splintRes.limbs.LEGS.fractured).toBe(false);
    expect(splintRes.limbs.ARMS.fractured).toBe(true);
    expect(splintRes.apCost).toBe(3);

    // IFAK heals 45 HP (56 HP for Medic), skips blacked limbs, decrements charges 2 -> 1 -> 0.
    const hurtLimbs = createBaseLimbs();
    hurtLimbs.THORAX.hp = 55; // missing 30
    hurtLimbs.HEAD.hp = 15; // missing 20
    hurtLimbs.ARMS.hp = 0;
    hurtLimbs.ARMS.blacked = true;
    hurtLimbs.LEGS.hp = 50; // missing 20
    hurtLimbs.LEGS.bleeding = true;

    const ifakRfl = applyMedItem(
      makeMedItem('i1', 'med_ifak'),
      ifakDef,
      'rifleman',
      hurtLimbs,
      0
    );
    expect(ifakRfl.ok).toBe(true);
    expect(ifakRfl.healedHp).toBe(45);
    expect(ifakRfl.healedByLimb).toEqual({ THORAX: 30, HEAD: 15, ARMS: 0, LEGS: 0 });
    expect(ifakRfl.bleedCleared).toBe(true);
    expect(ifakRfl.chargesLeft).toBe(1);
    expect(ifakRfl.consumed).toBe(false);
    expect(ifakRfl.updatedMedItem?.charges).toBe(1);

    const ifakMed = applyMedItem(
      makeMedItem('i2', 'med_ifak', 1),
      ifakDef,
      'medic',
      hurtLimbs,
      0
    );
    expect(ifakMed.ok).toBe(true);
    expect(ifakMed.healedHp).toBe(56);
    expect(ifakMed.healedByLimb).toEqual({ THORAX: 30, HEAD: 20, ARMS: 0, LEGS: 6 });
    expect(ifakMed.limbs.ARMS.hp).toBe(0);
    expect(ifakMed.chargesLeft).toBe(0);
    expect(ifakMed.consumed).toBe(true);
    expect(ifakMed.updatedMedItem).toBeNull();

    // Painkiller grants 3 turns of analgesia and suppresses arm/leg penalties.
    expect(hasEffectiveArmPenalty(splintRes.limbs, 0)).toBe(true);
    expect(hasEffectiveLegPenalty(bandRes.limbs, 0)).toBe(true);
    const painRes = applyMedItem(
      makeMedItem('p1', 'med_painkiller'),
      painDef,
      'rifleman',
      splintRes.limbs,
      0
    );
    expect(painRes.analgesiaTurns).toBe(3);
    expect(hasEffectiveArmPenalty(painRes.limbs, painRes.analgesiaTurns)).toBe(false);
    expect(hasEffectiveLegPenalty(bandRes.limbs, painRes.analgesiaTurns)).toBe(false);

    // Bleed tick applies -4 HP per bleeding limb, kills if HEAD/THORAX hits 0, decays analgesia.
    const bleedLimbs = createBaseLimbs();
    bleedLimbs.HEAD.hp = BLEED_DAMAGE_PER_TURN;
    bleedLimbs.HEAD.bleeding = true;
    bleedLimbs.LEGS.hp = 4;
    bleedLimbs.LEGS.bleeding = true;
    const tick = tickUnitMedical(bleedLimbs, 3);
    expect(tick.killed).toBe(true);
    expect(tick.limbs.HEAD.hp).toBe(0);
    expect(tick.limbs.HEAD.blacked).toBe(true);
    expect(tick.limbs.LEGS.hp).toBe(0);
    expect(tick.limbs.LEGS.blacked).toBe(true);
    expect(tick.totalBleedDamage).toBe(8);
    expect(tick.analgesiaTurns).toBe(2);

    const zeroTick = tickUnitMedical(createBaseLimbs(), 0);
    expect(zeroTick.analgesiaTurns).toBe(0);
    expect(zeroTick.killed).toBe(false);
  });
});

describe('interchangeable magazines and handling modifiers', () => {
  it('swaps between interchangeable mags in resolveReloadTactical and rejects EBR/Vityaz cross-fit', () => {
    const akDef = getWeaponDef('wpn_ak74m')!;
    const srDef = getWeaponDef('wpn_sr25')!;
    const mp5Def = getWeaponDef('wpn_mp5k')!;

    const akOp = makeOperator({
      activeMagItemId: 'm_20',
      loadout: {
        weapon: { id: 'w_ak', defId: 'wpn_ak74m' },
        helmet: null,
        vest: null,
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [
          { id: 'm_20', defId: 'mag_aks74u_20', loadedAmmoDefId: 'ammo_545_fmj', loadedCount: 20 },
          { id: 'm_45', defId: 'mag_an94_45', loadedAmmoDefId: 'ammo_545_ap', loadedCount: 45 },
        ],
      },
    });
    const akSwap = resolveReloadTactical(akOp, akDef, 'm_45');
    expect(akSwap.ok).toBe(true);
    expect(akSwap.newMagItemId).toBe('m_45');
    expect(akSwap.loadedCount).toBe(45);

    const srOp = makeOperator({
      activeMagItemId: 'm_sr10',
      loadout: {
        weapon: { id: 'w_sr', defId: 'wpn_sr25' },
        helmet: null,
        vest: null,
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [
          { id: 'm_sr10', defId: 'mag_sr25_10', loadedAmmoDefId: 'ammo_762_fmj', loadedCount: 10 },
          { id: 'm_rfb15', defId: 'mag_rfb_15', loadedAmmoDefId: 'ammo_762_ap', loadedCount: 15 },
          { id: 'm_ebr20', defId: 'mag_mk14_20', loadedAmmoDefId: 'ammo_762_ap', loadedCount: 20 },
        ],
      },
    });
    expect(resolveReloadTactical(srOp, srDef, 'm_rfb15').ok).toBe(true);
    expect(resolveReloadTactical(srOp, srDef, 'm_ebr20').ok).toBe(false);

    const mp5Op = makeOperator({
      loadout: {
        weapon: { id: 'w_mp5', defId: 'wpn_mp5k' },
        helmet: null,
        vest: null,
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [
          { id: 'm_pp19', defId: 'mag_pp19_30', loadedAmmoDefId: 'ammo_9x19_fmj', loadedCount: 30 },
          { id: 'm_mp9', defId: 'mag_mp9_30', loadedAmmoDefId: 'ammo_9x19_fmj', loadedCount: 30 },
        ],
      },
    });
    expect(resolveReloadTactical(mp5Op, mp5Def, 'm_mp9').ok).toBe(true);
    expect(resolveReloadTactical(mp5Op, mp5Def, 'm_pp19').ok).toBe(false);
  });

  it('applies magazine snapAccBonusBp only on SNAP shots', () => {
    const akDef = getWeaponDef('wpn_ak74m')!;
    const ammoDef = getAmmoDef('ammo_545_fmj')!;
    const defender = makeEnemy({ pos: { x: 5, y: 0, z: 0 } });

    const bareOp = makeOperator({
      pos: { x: 0, y: 0, z: 0 },
      loadout: {
        weapon: { id: 'w_ak', defId: 'wpn_ak74m' },
        helmet: null,
        vest: null,
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
      },
    });
    const compactOp = makeOperator({
      pos: { x: 0, y: 0, z: 0 },
      loadout: {
        weapon: {
          id: 'w_ak',
          defId: 'wpn_ak74m',
          attachedMods: { magazine: { id: 'm20', defId: 'mag_aks74u_20' } },
        },
        helmet: null,
        vest: null,
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
      },
    });
    const extendedOp = makeOperator({
      pos: { x: 0, y: 0, z: 0 },
      loadout: {
        weapon: {
          id: 'w_ak',
          defId: 'wpn_ak74m',
          attachedMods: { magazine: { id: 'm45', defId: 'mag_an94_45' } },
        },
        helmet: null,
        vest: null,
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
      },
    });

    const bareSnap = computeShotBreakdown({
      attacker: bareOp,
      defender,
      weaponDef: akDef,
      ammoDef,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    const compactSnap = computeShotBreakdown({
      attacker: compactOp,
      defender,
      weaponDef: akDef,
      ammoDef,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    const extendedSnap = computeShotBreakdown({
      attacker: extendedOp,
      defender,
      weaponDef: akDef,
      ammoDef,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    expect(compactSnap.hitChanceBp - bareSnap.hitChanceBp).toBe(300);
    expect(extendedSnap.hitChanceBp - bareSnap.hitChanceBp).toBe(-300);

    const bareAimed = computeShotBreakdown({
      attacker: bareOp,
      defender,
      weaponDef: akDef,
      ammoDef,
      mode: 'AIMED',
      coverLevel: 'NONE',
    });
    const compactAimed = computeShotBreakdown({
      attacker: compactOp,
      defender,
      weaponDef: akDef,
      ammoDef,
      mode: 'AIMED',
      coverLevel: 'NONE',
    });
    const extendedAimed = computeShotBreakdown({
      attacker: extendedOp,
      defender,
      weaponDef: akDef,
      ammoDef,
      mode: 'AIMED',
      coverLevel: 'NONE',
    });
    expect(compactAimed.hitChanceBp).toBe(bareAimed.hitChanceBp);
    expect(extendedAimed.hitChanceBp).toBe(bareAimed.hitChanceBp);
  });
});

describe('targeted body-part aiming', () => {
  it('normalizes targeted limb weights to 10000 bp, scales AIMED > SNAP > BURST > Auto, and keeps FULL cover LEGS at 0', () => {
    for (const cover of ['NONE', 'HALF', 'FULL'] as const) {
      for (const mode of ['BURST', 'SNAP', 'AIMED'] as const) {
        for (const limb of LIMB_ZONES) {
          const weights = getTargetedLimbWeights(cover, limb, mode);
          const sum = LIMB_ZONES.reduce((acc, z) => acc + weights[z], 0);
          expect(sum).toBe(10000);
          if (cover === 'FULL') {
            expect(weights.LEGS).toBe(0);
          }
        }
      }
    }

    const autoHead = getCoverLimbWeights('NONE').HEAD;
    const burstHead = getTargetedLimbWeights('NONE', 'HEAD', 'BURST').HEAD;
    const snapHead = getTargetedLimbWeights('NONE', 'HEAD', 'SNAP').HEAD;
    const aimedHead = getTargetedLimbWeights('NONE', 'HEAD', 'AIMED').HEAD;
    expect(burstHead).toBeGreaterThan(autoHead);
    expect(snapHead).toBeGreaterThan(burstHead);
    expect(aimedHead).toBeGreaterThan(snapHead);
  });

  it('applies accuracy modifiers, updates pen/expected damage, and biases resolveShot hits toward targetLimb', () => {
    const ak = getWeaponDef('wpn_ak74m')!;
    const fmj = getAmmoDef('ammo_545_fmj')!;
    const shooter = makeOperator({ pos: { x: 0, y: 0, z: 0 }, role: 'marksman' });
    const armoredTarget = makeEnemy({
      pos: { x: 4, y: 0, z: 0 },
      loadout: {
        weapon: null,
        helmet: makeArmorItem('h1', 'hlm_c4_altyn'),
        vest: makeArmorItem('v1', 'arm_c4_heavy'),
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
      },
    });

    const base = computeShotBreakdown({
      attacker: shooter,
      defender: armoredTarget,
      weaponDef: ak,
      ammoDef: fmj,
      mode: 'AIMED',
      coverLevel: 'NONE',
    });
    const aimHead = computeShotBreakdown({
      attacker: shooter,
      defender: armoredTarget,
      weaponDef: ak,
      ammoDef: fmj,
      mode: 'AIMED',
      coverLevel: 'NONE',
      targetLimb: 'HEAD',
    });
    const aimThorax = computeShotBreakdown({
      attacker: shooter,
      defender: armoredTarget,
      weaponDef: ak,
      ammoDef: fmj,
      mode: 'AIMED',
      coverLevel: 'NONE',
      targetLimb: 'THORAX',
    });
    const aimArms = computeShotBreakdown({
      attacker: shooter,
      defender: armoredTarget,
      weaponDef: ak,
      ammoDef: fmj,
      mode: 'AIMED',
      coverLevel: 'NONE',
      targetLimb: 'ARMS',
    });
    const aimLegs = computeShotBreakdown({
      attacker: shooter,
      defender: armoredTarget,
      weaponDef: ak,
      ammoDef: fmj,
      mode: 'AIMED',
      coverLevel: 'NONE',
      targetLimb: 'LEGS',
    });

    expect(aimHead.hitChanceBp - base.hitChanceBp).toBe(TARGET_LIMB_ACC_MOD_BP.HEAD);
    expect(aimThorax.hitChanceBp - base.hitChanceBp).toBe(TARGET_LIMB_ACC_MOD_BP.THORAX);
    expect(aimArms.hitChanceBp - base.hitChanceBp).toBe(TARGET_LIMB_ACC_MOD_BP.ARMS);
    expect(aimLegs.hitChanceBp - base.hitChanceBp).toBe(TARGET_LIMB_ACC_MOD_BP.LEGS);

    // Aiming unarmored LEGS on a C4-armored enemy dramatically increases pen % and expected damage.
    expect(aimLegs.penChanceBp).toBeGreaterThan(base.penChanceBp);
    expect(aimLegs.expectedDamage).toBeGreaterThan(base.expectedDamage);

    // Verify deterministic resolveShot hits HEAD much more often when aiming HEAD.
    let autoHeadHits = 0;
    let aimedHeadHits = 0;
    let rngAuto = createRng('bias-head-auto');
    let rngAimed = createRng('bias-head-aimed');
    const unarmored = makeEnemy({ pos: { x: 2, y: 0, z: 0 } });
    for (let i = 0; i < 120; i++) {
      const rA = resolveShot({
        rng: rngAuto,
        attacker: shooter,
        defender: unarmored,
        weaponDef: ak,
        ammoDef: fmj,
        mode: 'AIMED',
        coverLevel: 'NONE',
      });
      rngAuto = rA.nextRng;
      if (rA.rounds[0]?.hit && rA.rounds[0].limb === 'HEAD') autoHeadHits++;

      const rB = resolveShot({
        rng: rngAimed,
        attacker: shooter,
        defender: unarmored,
        weaponDef: ak,
        ammoDef: fmj,
        mode: 'AIMED',
        coverLevel: 'NONE',
        targetLimb: 'HEAD',
      });
      rngAimed = rB.nextRng;
      if (rB.rounds[0]?.hit && rB.rounds[0].limb === 'HEAD') aimedHeadHits++;
    }
    expect(aimedHeadHits).toBeGreaterThan(autoHeadHits * 2);
  });

  it('applies -20% accuracy penalty and Suppressed modifier when attacker is suppressed', () => {
    const ak = getWeaponDef('wpn_ak74m')!;
    const fmj = getAmmoDef('ammo_545_fmj')!;
    const target = makeOperator({ pos: { x: 4, y: 0, z: 0 } });
    const normalEnemy = makeEnemy({ pos: { x: 0, y: 0, z: 0 } });
    const suppressedEnemy = makeEnemy({ pos: { x: 0, y: 0, z: 0 }, suppressedTurns: 1, suppressionPoints: 3 });

    const normalBreakdown = computeShotBreakdown({
      attacker: normalEnemy,
      defender: target,
      weaponDef: ak,
      ammoDef: fmj,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    const suppressedBreakdown = computeShotBreakdown({
      attacker: suppressedEnemy,
      defender: target,
      weaponDef: ak,
      ammoDef: fmj,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });

    expect(suppressedBreakdown.hitChanceBp - normalBreakdown.hitChanceBp).toBe(-2000);
    expect(suppressedBreakdown.modifiers.some((m) => m.label === 'Suppressed' && m.bp === -2000)).toBe(true);
  });
});

describe('expanded ammo ballistics, buckshot vs slugs, Class 5 armor, and new meds', () => {
  it('separates short-range multi-pellet buckshot from long-range single-projectile slugs', () => {
    const saiga = getWeaponDef('wpn_saiga12')!;
    const buck = getAmmoDef('ammo_12ga_buck')!;
    const slug = getAmmoDef('ammo_12ga_slug')!;
    const ap20 = getAmmoDef('ammo_12ga_ap20')!;
    const attacker = makeOperator({ role: 'pointman', pos: { x: 0, y: 0, z: 0 } });
    const closeTarget = makeEnemy({ pos: { x: 2, y: 0, z: 0 } });
    const midTarget = makeEnemy({ pos: { x: 7, y: 0, z: 0 } });
    const farTarget = makeEnemy({ pos: { x: 10, y: 0, z: 0 } });

    const buckClose = computeShotBreakdown({
      attacker,
      defender: closeTarget,
      weaponDef: saiga,
      ammoDef: buck,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    expect(buckClose.pelletsPerShot).toBe(5);
    expect(buckClose.effectiveOptimalRange).toBe(2);
    expect(buckClose.effectiveMaxRange).toBe(5);

    const buckRes = resolveShot({
      rng: createRng('BUCK-MULTI'),
      attacker,
      defender: closeTarget,
      weaponDef: saiga,
      ammoDef: buck,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    expect(buckRes.ok).toBe(true);
    expect(buckRes.roundsFired).toBe(1); // consumes 1 shell, NOT 5!
    expect(buckRes.rounds.length).toBeGreaterThanOrEqual(1);
    expect(buckRes.rounds.length).toBeLessThanOrEqual(5);

    const buckMid = computeShotBreakdown({
      attacker,
      defender: midTarget,
      weaponDef: saiga,
      ammoDef: buck,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    const slugMid = computeShotBreakdown({
      attacker,
      defender: midTarget,
      weaponDef: saiga,
      ammoDef: slug,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    expect(slugMid.pelletsPerShot).toBe(1);
    expect(slugMid.effectiveOptimalRange).toBe(7);
    expect(slugMid.effectiveMaxRange).toBe(12);
    expect(slugMid.hitChanceBp).toBeGreaterThan(buckMid.hitChanceBp + 4000);

    const ap20Far = computeShotBreakdown({
      attacker,
      defender: farTarget,
      weaponDef: saiga,
      ammoDef: ap20,
      mode: 'AIMED',
      coverLevel: 'NONE',
    });
    expect(ap20Far.pelletsPerShot).toBe(1);
    expect(ap20Far.effectiveMaxRange).toBe(13);
    expect(ap20Far.hitChanceBp).toBeGreaterThan(6000);
  });

  it('reduces gunshot noise with subsonic ammo both unsuppressed and suppressed', () => {
    const mp5 = getWeaponDef('wpn_mp5k')!;
    const fmj = getAmmoDef('ammo_9x19_fmj')!;
    const sub = getAmmoDef('ammo_9x19_subsonic')!;
    const suppressedMp5: ItemInstance = {
      id: 'w_mp5_sup',
      defId: 'wpn_mp5k',
      attachedMods: { muzzle: { id: 'm_sup', defId: 'mod_suppressor' } },
    };

    expect(getGunshotNoiseRadius(mp5, null, fmj)).toBe(12);
    expect(getGunshotNoiseRadius(mp5, null, sub)).toBe(9);
    expect(getGunshotNoiseRadius(mp5, suppressedMp5, fmj)).toBe(5);
    expect(getGunshotNoiseRadius(mp5, suppressedMp5, sub)).toBe(2);
  });

  it('supports Class 5 armor resistance, Grizzly fracture+bleed+heal, and Morphine heal+analgesia', () => {
    const penLow = computeArmorPenChanceBp(20, 5, 95, 95);
    const penM993 = computeArmorPenChanceBp(48, 5, 95, 95);
    expect(penLow).toBe(500);
    expect(penM993).toBeGreaterThan(penLow);
    expect(penM993).toBeGreaterThan(3000);

    const injuredLimbs = {
      HEAD: { hp: 35, maxHp: 35, bleeding: false, fractured: false, blacked: false },
      THORAX: { hp: 30, maxHp: 85, bleeding: true, fractured: false, blacked: false },
      ARMS: { hp: 60, maxHp: 60, bleeding: false, fractured: false, blacked: false },
      LEGS: { hp: 40, maxHp: 65, bleeding: false, fractured: true, blacked: false },
    };
    const grizzlyDef = getMedDef('med_grizzly')!;
    const gRes = applyMedItem(
      makeMedItem('g1', 'med_grizzly'),
      grizzlyDef,
      'medic',
      injuredLimbs,
      0
    );
    expect(gRes.ok).toBe(true);
    expect(gRes.bleedCleared).toBe(true);
    expect(gRes.fractureCleared).toBe(true);
    expect(gRes.healedHp).toBeGreaterThanOrEqual(70);
    expect(gRes.limbs.THORAX.bleeding).toBe(false);
    expect(gRes.limbs.LEGS.fractured).toBe(false);

    const morphineDef = getMedDef('med_morphine')!;
    const mRes = applyMedItem(
      makeMedItem('m1', 'med_morphine'),
      morphineDef,
      'rifleman',
      injuredLimbs,
      0
    );
    expect(mRes.ok).toBe(true);
    expect(mRes.analgesiaTurns).toBe(5);
    expect(mRes.healedHp).toBe(15);
  });

  it('handles DVL-10 integral suppression, RPK-16/Vector 9 5-round bursts, and 5.56/7.62x39 breakdowns', () => {
    const dvl10 = getWeaponDef('wpn_dvl10')!;
    const rpk16 = getWeaponDef('wpn_rpk16')!;
    const vector9 = getWeaponDef('wpn_vector9')!;
    const m4a1 = getWeaponDef('wpn_m4a1')!;
    const akm = getWeaponDef('wpn_akm')!;

    const fmj762x51 = getAmmoDef('ammo_762_fmj')!;
    const ultra762x51 = getAmmoDef('ammo_762_ultra')!;
    const fmj545 = getAmmoDef('ammo_545_fmj')!;
    const fmj9 = getAmmoDef('ammo_9x19_fmj')!;
    const fmj556 = getAmmoDef('ammo_556_fmj')!;
    const ap556 = getAmmoDef('ammo_556_ap')!;
    const fmj762x39 = getAmmoDef('ammo_762x39_fmj')!;
    const us762x39 = getAmmoDef('ammo_762x39_us')!;

    // DVL-10 is integrally suppressed without any muzzle attachment.
    const bareDvl: ItemInstance = { id: 'w_dvl', defId: 'wpn_dvl10' };
    expect(dvl10.integrallySuppressed).toBe(true);
    expect(isWeaponSuppressed(bareDvl)).toBe(true);
    expect(getGunshotNoiseRadius(dvl10, bareDvl, fmj762x51)).toBe(5);
    expect(getGunshotNoiseRadius(dvl10, bareDvl, ultra762x51)).toBeLessThanOrEqual(5);

    const attacker = makeOperator({ pos: { x: 0, y: 0, z: 0 }, visionRange: 16 });
    const target = makeEnemy({
      pos: { x: 6, y: 0, z: 0 },
      limbs: {
        HEAD: { hp: 250, maxHp: 250, bleeding: false, fractured: false, blacked: false },
        THORAX: { hp: 250, maxHp: 250, bleeding: false, fractured: false, blacked: false },
        ARMS: { hp: 250, maxHp: 250, bleeding: false, fractured: false, blacked: false },
        LEGS: { hp: 250, maxHp: 250, bleeding: false, fractured: false, blacked: false },
      },
    });

    // RPK-16 fires a 5-round LMG burst for 6 AP.
    expect(getShotApCost(rpk16, 'BURST')).toBe(6);
    const rpkBurst = resolveShot({
      rng: createRng('RPK16-BURST'),
      attacker,
      defender: target,
      weaponDef: rpk16,
      ammoDef: fmj545,
      mode: 'BURST',
      coverLevel: 'NONE',
    });
    expect(rpkBurst.ok).toBe(true);
    expect(rpkBurst.apCost).toBe(6);
    expect(rpkBurst.roundsFired).toBe(5);

    // Vector 9 fires a 5-round SMG burst for 5 AP.
    expect(getShotApCost(vector9, 'BURST')).toBe(5);
    const vectorBurst = resolveShot({
      rng: createRng('VECTOR9-BURST'),
      attacker,
      defender: target,
      weaponDef: vector9,
      ammoDef: fmj9,
      mode: 'BURST',
      coverLevel: 'NONE',
    });
    expect(vectorBurst.ok).toBe(true);
    expect(vectorBurst.apCost).toBe(5);
    expect(vectorBurst.roundsFired).toBe(5);

    // M4A1 (5.56x45) and AKM (7.62x39) shot breakdowns.
    const armoredTarget = makeEnemy({
      pos: { x: 6, y: 0, z: 0 },
      loadout: {
        weapon: { id: 'en_w', defId: 'wpn_ak74m' },
        helmet: null,
        vest: { id: 'en_v', defId: 'arm_c3_tac', durability: 60, maxDurability: 60 },
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
      },
    });
    const m4Fmj = computeShotBreakdown({
      attacker,
      defender: armoredTarget,
      weaponDef: m4a1,
      ammoDef: fmj556,
      mode: 'AIMED',
      coverLevel: 'NONE',
    });
    const m4Ap = computeShotBreakdown({
      attacker,
      defender: armoredTarget,
      weaponDef: m4a1,
      ammoDef: ap556,
      mode: 'AIMED',
      coverLevel: 'NONE',
    });
    expect(m4Fmj.hitChanceBp).toBeGreaterThan(5000);
    expect(m4Ap.penChanceBp).toBeGreaterThan(m4Fmj.penChanceBp);

    const akmFmj = computeShotBreakdown({
      attacker,
      defender: armoredTarget,
      weaponDef: akm,
      ammoDef: fmj762x39,
      mode: 'AIMED',
      coverLevel: 'NONE',
    });
    expect(akmFmj.hitChanceBp).toBeGreaterThan(4000);
    expect(akmFmj.expectedDamage).toBeGreaterThan(m4Fmj.expectedDamage);
    expect(getGunshotNoiseRadius(akm, null, us762x39)).toBeLessThan(
      getGunshotNoiseRadius(akm, null, fmj762x39)
    );
  });

  it('applies overwatchAccBonusBp, reloadApDelta, Hybrid-46 suppressor, and Flash Hider mechanics', () => {
    const ak74m = getWeaponDef('wpn_ak74m')!;
    const fmj545 = getAmmoDef('ammo_545_fmj')!;
    const target = makeEnemy({ pos: { x: 6, y: 0, z: 0 } });

    // Overwatch bonus applies ONLY when isOverwatchReaction is true.
    const bareAttacker = makeOperator({
      pos: { x: 0, y: 0, z: 0 },
      visionRange: 14,
      loadout: {
        weapon: { id: 'w_bare', defId: 'wpn_ak74m' },
        helmet: null,
        vest: null,
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
      },
    });
    const microReflexAttacker = makeOperator({
      pos: { x: 0, y: 0, z: 0 },
      visionRange: 14,
      loadout: {
        weapon: {
          id: 'w_pk06',
          defId: 'wpn_ak74m',
          attachedMods: { optic: { id: 'o_pk', defId: 'mod_cqb_reflex' } },
        },
        helmet: null,
        vest: null,
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
      },
    });
    const thermalAttacker = makeOperator({
      pos: { x: 0, y: 0, z: 0 },
      visionRange: 14,
      loadout: {
        weapon: {
          id: 'w_reap',
          defId: 'wpn_ak74m',
          attachedMods: { optic: { id: 'o_reap', defId: 'mod_thermal_optic' } },
        },
        helmet: null,
        vest: null,
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
      },
    });

    const bareNormal = computeShotBreakdown({
      attacker: bareAttacker,
      defender: target,
      weaponDef: ak74m,
      ammoDef: fmj545,
      mode: 'AIMED',
      coverLevel: 'NONE',
    });
    const pkNormal = computeShotBreakdown({
      attacker: microReflexAttacker,
      defender: target,
      weaponDef: ak74m,
      ammoDef: fmj545,
      mode: 'AIMED',
      coverLevel: 'NONE',
    });
    const pkOw = computeShotBreakdown({
      attacker: microReflexAttacker,
      defender: target,
      weaponDef: ak74m,
      ammoDef: fmj545,
      mode: 'AIMED',
      coverLevel: 'NONE',
      isOverwatchReaction: true,
    });
    const thermalNormal = computeShotBreakdown({
      attacker: thermalAttacker,
      defender: target,
      weaponDef: ak74m,
      ammoDef: fmj545,
      mode: 'AIMED',
      coverLevel: 'NONE',
    });
    const thermalOw = computeShotBreakdown({
      attacker: thermalAttacker,
      defender: target,
      weaponDef: ak74m,
      ammoDef: fmj545,
      mode: 'AIMED',
      coverLevel: 'NONE',
      isOverwatchReaction: true,
    });

    // PK-06 has no aimedAccBonusBp, so normal aimed shot matches bare; OW gets +800 bp.
    expect(pkNormal.hitChanceBp).toBe(bareNormal.hitChanceBp);
    expect(pkOw.hitChanceBp).toBe(pkNormal.hitChanceBp + 800);
    expect(pkOw.modifiers.some((m) => m.label === 'PK-06 OW' && m.bp === 800)).toBe(true);
    // REAP-IR adds +1000 bp on OW reaction (clamped by MAX_HIT_CHANCE_BP if near cap).
    expect(thermalOw.modifiers.some((m) => m.label === 'REAP-IR OW' && m.bp === 1000)).toBe(true);
    expect(thermalNormal.modifiers.some((m) => m.label === 'REAP-IR OW')).toBe(false);

    // Folding stock (-1 Reload AP) lowers tactical/fast reload AP (min 1) without altering PACK_MAG.
    const mrkBare = makeOperator({
      role: 'marksman',
      loadout: {
        weapon: { id: 'w_b', defId: 'wpn_ak74m' },
        helmet: null,
        vest: null,
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
      },
    });
    const mrkFold = makeOperator({
      role: 'marksman',
      loadout: {
        weapon: {
          id: 'w_f',
          defId: 'wpn_ak74m',
          attachedMods: { stock: { id: 's_fold', defId: 'mod_folding_stock' } },
        },
        helmet: null,
        vest: null,
        rig: null,
        backpack: null,
        meds: [],
        ammoPool: [],
        rigMags: [],
      },
    });
    expect(getReloadApCost('RELOAD_TACTICAL', mrkBare, ak74m)).toBe(3);
    expect(getReloadApCost('RELOAD_TACTICAL', mrkFold, ak74m)).toBe(2);
    expect(getReloadApCost('RELOAD_FAST_DROP', mrkBare, ak74m)).toBe(2);
    expect(getReloadApCost('RELOAD_FAST_DROP', mrkFold, ak74m)).toBe(1);
    expect(getReloadApCost('PACK_MAG', mrkFold, ak74m)).toBe(
      getReloadApCost('PACK_MAG', mrkBare, ak74m)
    );

    // Hybrid-46 sets noiseOverride = 4 and marks suppressed; Flash Hider gives -2 noise unsuppressed.
    const hybridAk: ItemInstance = {
      id: 'w_hyb',
      defId: 'wpn_ak74m',
      attachedMods: { muzzle: { id: 'm_hyb', defId: 'mod_hybrid_suppressor' } },
    };
    const flashAk: ItemInstance = {
      id: 'w_fh',
      defId: 'wpn_ak74m',
      attachedMods: { muzzle: { id: 'm_fh', defId: 'mod_flash_hider' } },
    };
    expect(isWeaponSuppressed(hybridAk)).toBe(true);
    expect(getGunshotNoiseRadius(ak74m, hybridAk, fmj545)).toBe(4);
    expect(isWeaponSuppressed(flashAk)).toBe(false);
    expect(getGunshotNoiseRadius(ak74m, flashAk, fmj545)).toBe(ak74m.noiseRadius - 2);
  });

  it('applies expanded perk mechanics (CQB, recoil, Eagle Eye, Unbreakable, Field Surgeon, trauma resist)', () => {
    const ak74m = getWeaponDef('wpn_ak74m')!;
    const fmj545 = getAmmoDef('ammo_545_fmj')!;
    const hp545 = getAmmoDef('ammo_545_hp')!; // high bleed/fracture chance

    // Room Clearer (+12% CQB <=5t, -25% burst recoil) & Recoil Mastery (-40% burst recoil)
    const bareClose = makeOperator({ pos: { x: 0, y: 0, z: 0 }, visionRange: 14 });
    const cqbOp = makeOperator({
      pos: { x: 0, y: 0, z: 0 },
      visionRange: 14,
      perks: ['perk_point_blank'],
    });
    const recoilOp = makeOperator({
      pos: { x: 0, y: 0, z: 0 },
      visionRange: 14,
      perks: ['perk_point_blank', 'perk_stabilized_burst'],
    });
    const closeTarget = makeEnemy({ pos: { x: 4, y: 0, z: 0 } });
    const bareCqbBd = computeShotBreakdown({
      attacker: bareClose,
      defender: closeTarget,
      weaponDef: ak74m,
      ammoDef: fmj545,
      mode: 'BURST',
      coverLevel: 'NONE',
    });
    const cqbBd = computeShotBreakdown({
      attacker: cqbOp,
      defender: closeTarget,
      weaponDef: ak74m,
      ammoDef: fmj545,
      mode: 'BURST',
      coverLevel: 'NONE',
    });
    const recoilBd = computeShotBreakdown({
      attacker: recoilOp,
      defender: closeTarget,
      weaponDef: ak74m,
      ammoDef: fmj545,
      mode: 'BURST',
      coverLevel: 'NONE',
    });
    expect(cqbBd.modifiers.some((m) => m.label === 'CQB perk' && m.bp === 1200)).toBe(true);
    expect(cqbBd.burstRecoilPerRoundBp).toBeLessThan(bareCqbBd.burstRecoilPerRoundBp);
    expect(recoilBd.burstRecoilPerRoundBp).toBeLessThan(cqbBd.burstRecoilPerRoundBp);

    // Eagle Eye (+12% at >=10t or high ground)
    const farTarget = makeEnemy({ pos: { x: 11, y: 0, z: 0 } });
    const eagleOp = makeOperator({
      pos: { x: 0, y: 0, z: 0 },
      visionRange: 16,
      perks: ['perk_eagle_eye'],
    });
    const eagleFarBd = computeShotBreakdown({
      attacker: eagleOp,
      defender: farTarget,
      weaponDef: ak74m,
      ammoDef: fmj545,
      mode: 'AIMED',
      coverLevel: 'NONE',
    });
    const eagleCloseBd = computeShotBreakdown({
      attacker: eagleOp,
      defender: closeTarget,
      weaponDef: ak74m,
      ammoDef: fmj545,
      mode: 'AIMED',
      coverLevel: 'NONE',
    });
    expect(eagleFarBd.modifiers.some((m) => m.label === 'Long/High perk' && m.bp === 1200)).toBe(true);
    expect(eagleCloseBd.modifiers.some((m) => m.label === 'Long/High perk')).toBe(false);

    // Unbreakable (suppression immunity)
    const suppNormal = makeOperator({
      pos: { x: 0, y: 0, z: 0 },
      visionRange: 14,
      suppressedTurns: 1,
    });
    const suppImmune = makeOperator({
      pos: { x: 0, y: 0, z: 0 },
      visionRange: 14,
      suppressedTurns: 1,
      perks: ['perk_unbreakable'],
    });
    const suppNormalBd = computeShotBreakdown({
      attacker: suppNormal,
      defender: closeTarget,
      weaponDef: ak74m,
      ammoDef: fmj545,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    const suppImmuneBd = computeShotBreakdown({
      attacker: suppImmune,
      defender: closeTarget,
      weaponDef: ak74m,
      ammoDef: fmj545,
      mode: 'SNAP',
      coverLevel: 'NONE',
    });
    expect(suppNormalBd.modifiers.some((m) => m.label === 'Suppressed')).toBe(true);
    expect(suppImmuneBd.modifiers.some((m) => m.label === 'Suppressed')).toBe(false);
    expect(suppImmuneBd.hitChanceBp).toBeGreaterThan(suppNormalBd.hitChanceBp);

    // Field Surgeon (-1 Med AP, +25% heal)
    const ifakDef = getMedDef('med_ifak')!;
    const injured = {
      HEAD: { hp: 35, maxHp: 35, bleeding: false, fractured: false, blacked: false },
      THORAX: { hp: 10, maxHp: 85, bleeding: false, fractured: false, blacked: false },
      ARMS: { hp: 70, maxHp: 70, bleeding: false, fractured: false, blacked: false },
      LEGS: { hp: 70, maxHp: 70, bleeding: false, fractured: false, blacked: false },
    };
    const baseMed = applyMedItem(
      makeMedItem('m_b', 'med_ifak'),
      ifakDef,
      'rifleman',
      injured,
      0
    );
    const surgeonMed = applyMedItem(
      makeMedItem('m_s', 'med_ifak'),
      ifakDef,
      'rifleman',
      injured,
      0,
      undefined,
      ['perk_field_surgeon']
    );
    expect(getMedApCost(ifakDef, 'rifleman', ['perk_field_surgeon'])).toBe(
      Math.max(1, getMedApCost(ifakDef, 'rifleman') - 1)
    );
    expect(surgeonMed.healedHp).toBe(Math.floor((baseMed.healedHp * 12500) / 10000));

    // Trauma Hardened + Juggernaut Frame (bleedAndFractureResistBp capped at 90%)
    const attacker = makeOperator({ pos: { x: 0, y: 0, z: 0 }, visionRange: 14 });
    const fragileDef = makeEnemy({
      pos: { x: 4, y: 0, z: 0 },
      limbs: {
        HEAD: { hp: 100, maxHp: 100, bleeding: false, fractured: false, blacked: false },
        THORAX: { hp: 200, maxHp: 200, bleeding: false, fractured: false, blacked: false },
        ARMS: { hp: 150, maxHp: 150, bleeding: false, fractured: false, blacked: false },
        LEGS: { hp: 150, maxHp: 150, bleeding: false, fractured: false, blacked: false },
      },
    });
    const resistantDef = makeEnemy({
      pos: { x: 4, y: 0, z: 0 },
      perks: ['perk_trauma_hardened', 'perk_juggernaut_frame'],
      limbs: {
        HEAD: { hp: 100, maxHp: 100, bleeding: false, fractured: false, blacked: false },
        THORAX: { hp: 200, maxHp: 200, bleeding: false, fractured: false, blacked: false },
        ARMS: { hp: 150, maxHp: 150, bleeding: false, fractured: false, blacked: false },
        LEGS: { hp: 150, maxHp: 150, bleeding: false, fractured: false, blacked: false },
      },
    });
    let fragileTrauma = 0;
    let resistTrauma = 0;
    for (let i = 0; i < 80; i++) {
      const r1 = resolveShot({
        rng: createRng(`TRAUMA-${i}`),
        attacker,
        defender: fragileDef,
        weaponDef: ak74m,
        ammoDef: hp545,
        mode: 'AIMED',
        coverLevel: 'NONE',
      });
      const r2 = resolveShot({
        rng: createRng(`TRAUMA-${i}`),
        attacker,
        defender: resistantDef,
        weaponDef: ak74m,
        ammoDef: hp545,
        mode: 'AIMED',
        coverLevel: 'NONE',
      });
      if (r1.rounds[0]?.bleedApplied || r1.rounds[0]?.fractureApplied) fragileTrauma++;
      if (r2.rounds[0]?.bleedApplied || r2.rounds[0]?.fractureApplied) resistTrauma++;
    }
    expect(resistTrauma).toBeLessThan(fragileTrauma);
  });
});

