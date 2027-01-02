import { describe, expect, it } from 'vitest';
import {
  ALL_ITEM_DEFS,
  AMMO_DEFS,
  ARMOR_DEFS,
  BACKPACK_DEFS,
  BASE_CARRY_CAPACITY_G,
  BASE_MAX_AP,
  BASE_OPERATOR_LIMBS,
  BASE_VISION_RANGE,
  CATALOG,
  ENEMY_TEMPLATE_LIST,
  ENEMY_TEMPLATES,
  KEY_DEFS,
  MAGAZINE_DEFS,
  MED_DEFS,
  MOD_DEFS,
  OPERATOR_ROLE_LIST,
  PERK_DEFS,
  PERK_TIERS,
  RAID_ZONE_LIST,
  RIG_DEFS,
  THROWABLE_DEFS,
  VALUABLE_DEFS,
  WEAPON_DEFS,
  XP_LEVEL_THRESHOLDS,
  canonicalStringify,
  createBaseLimbs,
  createRng,
  fnv1a32,
  getAmmoDef,
  getArmorDef,
  getBackpackDef,
  getItemDef,
  getKeyDef,
  getLevelBonuses,
  getLevelFromXp,
  getMagDef,
  getMedDef,
  getModDef,
  getOperatorLimbMaxHp,
  getOperatorMaxAp,
  getOperatorMaxCarryCapacityG,
  getOperatorVisionRange,
  getPerkDef,
  getPerkModifiers,
  getRaidZoneDef,
  getRigDef,
  getRoleDef,
  getUnspentPerkTiers,
  getValuableDef,
  getWeaponDef,
  hashRaidState,
  hashState,
  isAmmoCompatibleWithWeapon,
  isMagCompatibleWithWeapon,
  isModCompatibleWithWeapon,
  listCatalogByCategory,
  nextRange,
  nextUint32,
  rollBp,
  sanitizePerks,
  splitmix32,
} from '../src/index';
import type { RaidState, Tile } from '../src/index';

describe('deterministic PRNG', () => {
  it('computes stable unsigned 32-bit FNV-1a hashes', () => {
    expect(fnv1a32('')).toBe(0x811c9dc5);
    expect(fnv1a32('foobar')).toBe(0xbf9cf968);
    expect(fnv1a32('flatov-raid-01')).toBe(fnv1a32('flatov-raid-01'));
    expect(fnv1a32('flatov-raid-01')).not.toBe(fnv1a32('flatov-raid-02'));
    expect(Number.isInteger(fnv1a32('utf8-✓-test'))).toBe(true);
    expect(fnv1a32('utf8-✓-test')).toBeGreaterThanOrEqual(0);
    expect(fnv1a32('utf8-✓-test')).toBeLessThanOrEqual(0xffffffff);
  });

  it('produces deterministic uint32 streams from splitmix32', () => {
    const a = splitmix32(123456);
    const b = splitmix32(123456);
    const c = splitmix32(123457);
    const seqA = [a(), a(), a(), a()];
    const seqB = [b(), b(), b(), b()];
    const seqC = [c(), c(), c(), c()];
    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(0xffffffff);
    }
  });

  it('guarantees non-all-zero xoshiro128** state and pure immutable transitions', () => {
    const seeds = ['', '0', 'flatov', 'alpha-1', 'omega-999'];
    for (const seed of seeds) {
      const state = createRng(seed);
      expect(state).toHaveLength(4);
      expect(state[0] | state[1] | state[2] | state[3]).not.toBe(0);
    }

    const initial = createRng('determinism-seed');
    const snapshot = [...initial];
    const r1 = nextUint32(initial);
    const r2 = nextUint32(r1.next);
    const replay1 = nextUint32(initial);
    const replay2 = nextUint32(replay1.next);

    expect([...initial]).toEqual(snapshot);
    expect(r1).toEqual(replay1);
    expect(r2).toEqual(replay2);

    // Even if passed an invalid zero state directly, nextUint32 recovers cleanly.
    const zeroRecovered = nextUint32([0, 0, 0, 0]);
    expect(zeroRecovered.next[0] | zeroRecovered.next[1] | zeroRecovered.next[2] | zeroRecovered.next[3]).not.toBe(0);
  });

  it('keeps nextRange strictly within inclusive bounds', () => {
    let rng = createRng('range-bounds');
    for (let i = 0; i < 500; i++) {
      const res = nextRange(rng, 3, 9);
      expect(res.value).toBeGreaterThanOrEqual(3);
      expect(res.value).toBeLessThanOrEqual(9);
      expect(Number.isInteger(res.value)).toBe(true);
      rng = res.next;
    }

    const single = nextRange(rng, 7, 7);
    expect(single.value).toBe(7);
    expect(() => nextRange(rng, 10, 5)).toThrow(RangeError);
  });

  it('handles rollBp exact extremes and range invariants', () => {
    let rng = createRng('bp-extremes');
    for (let i = 0; i < 250; i++) {
      const zero = rollBp(rng, 0);
      expect(zero.hit).toBe(false);
      expect(zero.roll).toBeGreaterThanOrEqual(0);
      expect(zero.roll).toBeLessThanOrEqual(9999);
      rng = zero.next;

      const full = rollBp(rng, 10000);
      expect(full.hit).toBe(true);
      expect(full.roll).toBeGreaterThanOrEqual(0);
      expect(full.roll).toBeLessThanOrEqual(9999);
      rng = full.next;
    }
  });
});

describe('catalog integrity', () => {
  it('contains exact locked counts and unique IDs', () => {
    expect(WEAPON_DEFS).toHaveLength(25);
    expect(AMMO_DEFS).toHaveLength(31);
    expect(MAGAZINE_DEFS).toHaveLength(28);
    expect(MOD_DEFS).toHaveLength(24);
    expect(ARMOR_DEFS).toHaveLength(10); // 5 vests + 5 helmets (Classes 2-5)
    expect(RIG_DEFS).toHaveLength(4);
    expect(BACKPACK_DEFS).toHaveLength(4);
    expect(MED_DEFS).toHaveLength(9);
    expect(THROWABLE_DEFS).toHaveLength(5);
    expect(VALUABLE_DEFS).toHaveLength(25);
    expect(KEY_DEFS).toHaveLength(3);

    const ids = ALL_ITEM_DEFS.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Object.keys(CATALOG)).toHaveLength(ALL_ITEM_DEFS.length);
    expect(listCatalogByCategory('weapon')).toHaveLength(25);
    expect(listCatalogByCategory('ammo')).toHaveLength(31);
    expect(listCatalogByCategory('armor')).toHaveLength(5);
    expect(listCatalogByCategory('helmet')).toHaveLength(5);
    expect(listCatalogByCategory('rig')).toHaveLength(4);
    expect(listCatalogByCategory('backpack')).toHaveLength(4);
    expect(listCatalogByCategory('med')).toHaveLength(9);
    expect(listCatalogByCategory('throwable')).toHaveLength(5);
    expect(listCatalogByCategory('valuable')).toHaveLength(25);
    expect(listCatalogByCategory('key')).toHaveLength(3);
    for (const keyDef of KEY_DEFS) {
      expect(keyDef.maxUses).toBe(3);
      expect(getKeyDef(keyDef.id)).toBe(keyDef);
      expect(keyDef.roomName.length).toBeGreaterThan(0);
    }
    expect(RAID_ZONE_LIST).toHaveLength(3);
    expect(getRaidZoneDef('bunker').tier).toBe(3);
    expect(getRaidZoneDef('bunker').objectiveItemDefId).toBe('val_encrypted_drive');
    for (const tplId of [
      'scav_shotgun',
      'raider_sniper',
      'raider_shotgun',
      'boss_bunker_juggernaut',
    ]) {
      const tpl = ENEMY_TEMPLATES[tplId];
      expect(tpl).toBeDefined();
      expect(tpl!.tacticalRole).toBeDefined();
      expect(getWeaponDef(tpl!.weaponDefId)).toBeDefined();
      expect(getMagDef(tpl!.magDefId)).toBeDefined();
      for (const modId of tpl!.modDefIds) {
        expect(getModDef(modId)).toBeDefined();
      }
      for (const tId of tpl!.throwableDefIds ?? []) {
        expect(getItemDef(tId)).toBeDefined();
      }
    }
    // Expanded weapon roster across 6 classes + 24 weapon mods across 4 attachable slots.
    const expectedByClass = { smg: 5, ar: 8, dmr: 4, shotgun: 4, sniper: 2, lmg: 2 } as const;
    for (const [cls, count] of Object.entries(expectedByClass)) {
      expect(WEAPON_DEFS.filter((w) => w.weaponClass === cls)).toHaveLength(count);
    }
    expect(MOD_DEFS.filter((m) => m.slot === 'muzzle')).toHaveLength(7);
    expect(MOD_DEFS.filter((m) => m.slot === 'optic')).toHaveLength(7);
    expect(MOD_DEFS.filter((m) => m.slot === 'underbarrel')).toHaveLength(5);
    expect(MOD_DEFS.filter((m) => m.slot === 'stock')).toHaveLength(5);
  });

  it('validates positive weights, slot sizes, and integer prices across all items', () => {
    for (const def of ALL_ITEM_DEFS) {
      expect(getItemDef(def.id)).toBe(def);
      expect(def.weightG).toBeGreaterThan(0);
      expect(Number.isInteger(def.weightG)).toBe(true);
      expect(def.valueCredits).toBeGreaterThan(0);
      expect(Number.isInteger(def.valueCredits)).toBe(true);
      expect(def.slotSize).toBeGreaterThanOrEqual(1);
      expect(Number.isInteger(def.slotSize)).toBe(true);
    }
    for (const rig of RIG_DEFS) {
      expect(getRigDef(rig.id)).toBe(rig);
      expect(rig.rigSlots).toBeGreaterThan(0);
    }
    for (const pack of BACKPACK_DEFS) {
      expect(getBackpackDef(pack.id)).toBe(pack);
      expect(pack.backpackSlots).toBeGreaterThan(0);
    }
  });

  it('ensures every weapon has diverse compatible ammo, buckshot vs slug separation, compatible mags, and valid mods', () => {
    for (const weapon of WEAPON_DEFS) {
      expect(getWeaponDef(weapon.id)).toBe(weapon);
      const compatibleAmmo = AMMO_DEFS.filter((a) => isAmmoCompatibleWithWeapon(a.id, weapon.id));
      expect(compatibleAmmo.length).toBeGreaterThanOrEqual(5);
      expect(compatibleAmmo.some((a) => a.grade === 'ap')).toBe(true);

      if (weapon.weaponClass === 'shotgun') {
        const buckshots = compatibleAmmo.filter((a) => a.grade === 'buckshot');
        const slugs = compatibleAmmo.filter((a) => a.grade === 'slug' || a.grade === 'ap');
        expect(buckshots.length).toBeGreaterThanOrEqual(2);
        expect(slugs.length).toBeGreaterThanOrEqual(2);
        for (const b of buckshots) {
          expect(b.pelletCount ?? 1).toBeGreaterThanOrEqual(5);
          expect(b.maxRangeDelta ?? 0).toBeLessThan(0);
        }
        for (const s of slugs) {
          expect(s.pelletCount ?? 1).toBe(1);
          expect(s.maxRangeDelta ?? 0).toBeGreaterThan(0);
        }
      } else {
        expect(compatibleAmmo.some((a) => a.grade === 'fmj')).toBe(true);
        expect(compatibleAmmo.some((a) => a.grade === 'hp')).toBe(true);
        for (const fmj of compatibleAmmo.filter((a) => a.grade === 'fmj')) {
          expect(fmj.penPower).toBeGreaterThanOrEqual(15);
          expect(fmj.penPower).toBeLessThanOrEqual(20);
        }
      }

      for (const ap of compatibleAmmo.filter((a) => a.grade === 'ap')) {
        expect(ap.penPower).toBeGreaterThanOrEqual(32);
        expect(ap.penPower).toBeLessThanOrEqual(50);
      }

      expect(weapon.compatibleMagDefIds.length).toBeGreaterThanOrEqual(1);
      const defaultMag = getMagDef(weapon.compatibleMagDefIds[0]!);
      expect(defaultMag?.capacity).toBe(weapon.magCapacity);
      for (const magId of weapon.compatibleMagDefIds) {
        const mag = getMagDef(magId);
        expect(mag).toBeDefined();
        expect(mag!.capacity).toBeGreaterThan(0);
        expect(mag!.caliber).toBe(weapon.caliber);
        expect(mag!.compatibleWeaponDefIds.includes(weapon.id)).toBe(true);
        expect(isMagCompatibleWithWeapon(magId, weapon.id)).toBe(true);
      }

      for (const modId of weapon.compatibleMods) {
        expect(getModDef(modId)).toBeDefined();
        expect(isModCompatibleWithWeapon(modId, weapon.id)).toBe(true);
      }
    }

    // Verify interchangeable magazine families and exclusive platforms.
    for (const wpnId of ['wpn_ak74m', 'wpn_aks74u', 'wpn_an94']) {
      for (const magId of ['mag_aks74u_20', 'mag_ak74_30', 'mag_an94_45']) {
        expect(isMagCompatibleWithWeapon(magId, wpnId)).toBe(true);
      }
    }
    expect(isMagCompatibleWithWeapon('mag_sr25_10', 'wpn_rfb')).toBe(true);
    expect(isMagCompatibleWithWeapon('mag_rfb_15', 'wpn_sr25')).toBe(true);
    expect(isMagCompatibleWithWeapon('mag_mk14_20', 'wpn_mk14_ebr')).toBe(true);
    expect(isMagCompatibleWithWeapon('mag_mk14_20', 'wpn_sr25')).toBe(false);
    expect(isMagCompatibleWithWeapon('mag_mk14_20', 'wpn_rfb')).toBe(false);
    expect(isMagCompatibleWithWeapon('mag_sr25_10', 'wpn_mk14_ebr')).toBe(false);
    expect(isMagCompatibleWithWeapon('mag_rfb_15', 'wpn_mk14_ebr')).toBe(false);

    expect(isMagCompatibleWithWeapon('mag_mp5_24', 'wpn_mp9')).toBe(true);
    expect(isMagCompatibleWithWeapon('mag_mp9_30', 'wpn_mp5k')).toBe(true);
    expect(isMagCompatibleWithWeapon('mag_pp19_30', 'wpn_pp19')).toBe(true);
    expect(isMagCompatibleWithWeapon('mag_pp19_30', 'wpn_mp5k')).toBe(false);
    expect(isMagCompatibleWithWeapon('mag_pp19_30', 'wpn_mp9')).toBe(false);
    expect(isMagCompatibleWithWeapon('mag_mp5_24', 'wpn_pp19')).toBe(false);
    expect(isMagCompatibleWithWeapon('mag_mp9_30', 'wpn_pp19')).toBe(false);

    expect(isMagCompatibleWithWeapon('mag_saiga_8', 'wpn_m870')).toBe(false);
    expect(isMagCompatibleWithWeapon('mag_saiga_8', 'wpn_aa12')).toBe(false);
    expect(isMagCompatibleWithWeapon('mag_m870_6', 'wpn_aa12')).toBe(false);

    // Expanded interchangeable magazine families.
    for (const wpnId of ['wpn_m4a1', 'wpn_scar_l', 'wpn_hk416']) {
      for (const magId of ['mag_stanag_20', 'mag_stanag_30', 'mag_stanag_60']) {
        expect(isMagCompatibleWithWeapon(magId, wpnId)).toBe(true);
      }
    }
    for (const wpnId of ['wpn_akm', 'wpn_rd704']) {
      for (const magId of ['mag_akm_10', 'mag_akm_30', 'mag_akm_40']) {
        expect(isMagCompatibleWithWeapon(magId, wpnId)).toBe(true);
      }
    }
    for (const wpnId of ['wpn_stm9', 'wpn_vector9']) {
      for (const magId of ['mag_stm9_20', 'mag_vector_33', 'mag_vector_50']) {
        expect(isMagCompatibleWithWeapon(magId, wpnId)).toBe(true);
      }
    }
    for (const wpnId of ['wpn_m700', 'wpn_dvl10']) {
      for (const magId of ['mag_m700_5', 'mag_m700_10']) {
        expect(isMagCompatibleWithWeapon(magId, wpnId)).toBe(true);
      }
    }
    for (const wpnId of ['wpn_rpk16', 'wpn_ak74m', 'wpn_an94']) {
      expect(isMagCompatibleWithWeapon('mag_rpk16_95', wpnId)).toBe(true);
    }

    // Validate varied weapon AP economies and burst counts.
    for (const weapon of WEAPON_DEFS) {
      expect(weapon.snapAp).toBeGreaterThanOrEqual(2);
      expect(weapon.aimedAp).toBeGreaterThanOrEqual(4);
      expect(weapon.reloadTacticalAp).toBeGreaterThanOrEqual(2);
      expect(weapon.reloadFastDropAp).toBeGreaterThanOrEqual(1);
      if (weapon.burstCount === 0) {
        expect(weapon.burstAp).toBe(0);
      } else {
        expect(weapon.burstAp).toBeGreaterThanOrEqual(4);
      }
    }
    const checkWpn = (id: string, snapAp: number, aimedAp: number, burstAp: number, burstCount: number) => {
      const w = getWeaponDef(id);
      expect(w?.snapAp).toBe(snapAp);
      expect(w?.aimedAp).toBe(aimedAp);
      expect(w?.burstAp).toBe(burstAp);
      expect(w?.burstCount).toBe(burstCount);
    };
    checkWpn('wpn_mp9', 2, 6, 4, 4);
    checkWpn('wpn_an94', 4, 4, 5, 2);
    checkWpn('wpn_mk14_ebr', 4, 6, 7, 2);
    checkWpn('wpn_aa12', 4, 6, 7, 3);
    checkWpn('wpn_sr25', 3, 5, 0, 0);
    checkWpn('wpn_rfb', 2, 4, 0, 0);
    checkWpn('wpn_m870', 2, 4, 0, 0);

    // Attachment rail variance checks.
    for (const w of WEAPON_DEFS) {
      if (w.weaponClass === 'shotgun') {
        expect(isModCompatibleWithWeapon('mod_choke', w.id)).toBe(true);
        expect(isModCompatibleWithWeapon('mod_shotgun_brake', w.id)).toBe(true);
      } else {
        expect(isModCompatibleWithWeapon('mod_choke', w.id)).toBe(false);
        expect(isModCompatibleWithWeapon('mod_shotgun_brake', w.id)).toBe(false);
      }
      if (
        w.id === 'wpn_sr25' ||
        w.id === 'wpn_mk14_ebr' ||
        w.id === 'wpn_m700' ||
        w.id === 'wpn_dvl10'
      ) {
        expect(isModCompatibleWithWeapon('mod_scope_8x', w.id)).toBe(true);
      } else {
        expect(isModCompatibleWithWeapon('mod_scope_8x', w.id)).toBe(false);
      }
      expect(
        w.compatibleMods.some((modId) => getModDef(modId)?.slot === 'stock')
      ).toBe(true);
    }
    for (const noSupp of [
      'wpn_an94',
      'wpn_mk14_ebr',
      'wpn_m870',
      'wpn_aa12',
      'wpn_dvl10',
      'wpn_rpd',
    ]) {
      expect(isModCompatibleWithWeapon('mod_suppressor', noSupp)).toBe(false);
      expect(isModCompatibleWithWeapon('mod_hybrid_suppressor', noSupp)).toBe(false);
    }
    for (const noGrip of ['wpn_mp9', 'wpn_aks74u', 'wpn_m870']) {
      expect(isModCompatibleWithWeapon('mod_foregrip', noGrip)).toBe(false);
    }

    expect(getWeaponDef('wpn_mp5k')?.noiseRadius).toBe(12);
    expect(getWeaponDef('wpn_ak74m')?.noiseRadius).toBe(14);
    expect(getWeaponDef('wpn_sr25')?.noiseRadius).toBe(15);
    expect(getWeaponDef('wpn_saiga12')?.noiseRadius).toBe(15);
    expect(getWeaponDef('wpn_saiga12')?.burstCount).toBe(2);
    expect(getAmmoDef('ammo_762_ap')?.penPower).toBe(42);
    expect(getModDef('mod_suppressor')?.noiseOverride).toBe(5);
    expect(getModDef('mod_compensator')?.burstRecoilMultBp).toBe(5000);
    expect(getModDef('mod_red_dot')?.snapAccBonusBp).toBe(600);
    expect(getModDef('mod_red_dot')?.aimedAccBonusBp).toBe(600);
    expect(getModDef('mod_acog_4x')?.aimedAccBonusBp).toBe(1200);
    expect(getModDef('mod_acog_4x')?.visionBonus).toBe(2);
    expect(getModDef('mod_acog_4x')?.cqbPenaltyBp).toBe(500);
    expect(getArmorDef('arm_c4_heavy')?.protectedZones).toEqual(['THORAX', 'ARMS']);
    expect(getArmorDef('hlm_c4_altyn')?.protectedZones).toEqual(['HEAD']);
    expect(getMedDef('med_bandage')?.apCost).toBe(2);
    expect(getMedDef('med_splint')?.apCost).toBe(3);
    expect(getMedDef('med_ifak')?.apCost).toBe(3);
    expect(getMedDef('med_ifak')?.charges).toBe(2);
    expect(getMedDef('med_ifak')?.healAmount).toBe(45);
    expect(getMedDef('med_painkiller')?.apCost).toBe(2);
    expect(getMedDef('med_painkiller')?.analgesiaTurns).toBe(3);
    expect(getValuableDef('val_intel_folder')?.isContractItem).toBe(true);
  });

  it('validates role progression and enemy template references', () => {
    expect(OPERATOR_ROLE_LIST).toHaveLength(4);
    expect(BASE_MAX_AP).toBe(12);
    expect(BASE_VISION_RANGE).toBe(10);
    expect(XP_LEVEL_THRESHOLDS).toEqual([0, 150, 350, 650, 1000, 1450, 2000, 2650, 3400, 4250]);
    expect(getLevelFromXp(0)).toBe(1);
    expect(getLevelFromXp(150)).toBe(2);
    expect(getLevelFromXp(350)).toBe(3);
    expect(getLevelFromXp(650)).toBe(4);
    expect(getLevelFromXp(1000)).toBe(5);
    expect(getLevelFromXp(1450)).toBe(6);
    expect(getLevelFromXp(2000)).toBe(7);
    expect(getLevelFromXp(2650)).toBe(8);
    expect(getLevelFromXp(3400)).toBe(9);
    expect(getLevelFromXp(4250)).toBe(10);
    expect(getLevelFromXp(9999)).toBe(10);

    expect(getLevelBonuses(5)).toEqual({
      level: 5,
      accuracyBonusBp: 1600,
      carryCapacityBonusG: 4000,
      thoraxHpBonus: 20,
      maxApBonus: 3,
    });
    expect(getLevelBonuses(10)).toEqual({
      level: 10,
      accuracyBonusBp: 2600,
      carryCapacityBonusG: 9000,
      thoraxHpBonus: 45,
      maxApBonus: 6,
    });
    expect(getOperatorMaxAp(1)).toBe(12);
    expect(getOperatorMaxAp(2)).toBe(13);
    expect(getOperatorMaxAp(3)).toBe(13);
    expect(getOperatorMaxAp(4)).toBe(14);
    expect(getOperatorMaxAp(5)).toBe(15);
    expect(getOperatorMaxAp(10)).toBe(18);
    expect(getOperatorMaxAp(5, ['perk_quickdraw'])).toBe(16);
    expect(
      getOperatorMaxAp(10, ['perk_quickdraw', 'perk_marathon_runner', 'perk_apex_operator'])
    ).toBe(23);
    expect(getOperatorMaxCarryCapacityG('medic', 1)).toBe(BASE_CARRY_CAPACITY_G + 4000);
    expect(getRoleDef('pointman').breachApDiscount).toBe(1);
    expect(getRoleDef('pointman').cqbAccBonusBp).toBe(1000);
    expect(getRoleDef('rifleman').reloadApDiscount).toBe(1);
    expect(getRoleDef('rifleman').burstRecoilMultBp).toBe(5000);
    expect(getRoleDef('marksman').visionBonus).toBe(2);
    expect(getRoleDef('marksman').aimedAccBonusBp).toBe(1000);
    expect(getRoleDef('marksman').highGroundAccBonusBp).toBe(1000);
    expect(getRoleDef('medic').medApDiscount).toBe(1);
    expect(getRoleDef('medic').ifakHealMultBp).toBe(12500);
    expect(getRoleDef('medic').carryCapacityBonusG).toBe(4000);
    expect(createBaseLimbs(12).THORAX.maxHp).toBe(BASE_OPERATOR_LIMBS.THORAX + 12);

    for (const tpl of ENEMY_TEMPLATE_LIST) {
      const weapon = getWeaponDef(tpl.weaponDefId);
      expect(weapon).toBeDefined();
      if (weapon) {
        expect(tpl.maxAp).toBeGreaterThanOrEqual(weapon.snapAp);
        expect(tpl.maxAp).toBeGreaterThanOrEqual(weapon.aimedAp);
        if (weapon.burstCount > 0) {
          expect(tpl.maxAp).toBeGreaterThanOrEqual(weapon.burstAp);
        }
      }
      expect(isAmmoCompatibleWithWeapon(tpl.ammoDefId, tpl.weaponDefId)).toBe(true);
      expect(isMagCompatibleWithWeapon(tpl.magDefId, tpl.weaponDefId)).toBe(true);
      for (const modId of tpl.modDefIds) {
        expect(isModCompatibleWithWeapon(modId, tpl.weaponDefId)).toBe(true);
      }
      if (tpl.vestDefId) {
        expect(getArmorDef(tpl.vestDefId)?.category).toBe('armor');
      }
      if (tpl.helmetDefId) {
        expect(getArmorDef(tpl.helmetDefId)?.category).toBe('helmet');
      }
      for (const medId of tpl.medDefIds) {
        expect(getMedDef(medId)).toBeDefined();
      }
      for (const lootId of tpl.guaranteedLootDefIds) {
        expect(getItemDef(lootId)).toBeDefined();
      }
    }
    const scavLight = ENEMY_TEMPLATE_LIST.find((tpl) => tpl.id === 'scav_light');
    expect(scavLight?.maxAp).toBe(6);
    expect(scavLight?.visionRange).toBe(7);
    expect(scavLight?.limbsMaxHp.THORAX).toBe(50);
    expect(scavLight?.accuracyBonusBp).toBe(-1400);
    expect(scavLight?.medDefIds).toEqual([]);

    const scavMedium = ENEMY_TEMPLATE_LIST.find((tpl) => tpl.id === 'scav_medium');
    expect(scavMedium?.maxAp).toBe(7);
    expect(scavMedium?.visionRange).toBe(8);
    expect(scavMedium?.limbsMaxHp.THORAX).toBe(60);
    expect(scavMedium?.vestDefId).toBeNull();
    expect(scavMedium?.accuracyBonusBp).toBe(-1100);
  });

  it('validates perk catalog, sanitization, modifiers, limb HP, and vision range helpers', () => {
    expect(PERK_DEFS).toHaveLength(27);
    expect(new Set(PERK_DEFS.map((p) => p.id)).size).toBe(27);
    expect(PERK_TIERS).toHaveLength(9);
    expect(PERK_TIERS.map((t) => t.unlockLevel)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const tier of PERK_TIERS) {
      expect(tier.choices).toHaveLength(3);
      for (const choice of tier.choices) {
        expect(getPerkDef(choice.id)).toBe(choice);
      }
    }

    expect(
      sanitizePerks(3, [
        'perk_ghost_step',
        'unknown_perk',
        'perk_deadeye',
        'perk_tactical_stride', // duplicate tier 1 -> ignored
        'perk_quickdraw', // locked at Lv 3 -> ignored
      ])
    ).toEqual(['perk_deadeye', 'perk_ghost_step']);
    expect(
      sanitizePerks(10, ['perk_apex_operator', 'perk_eagle_eye', 'perk_unbreakable'])
    ).toEqual(['perk_eagle_eye', 'perk_unbreakable', 'perk_apex_operator']);

    expect(getUnspentPerkTiers(1, [])).toEqual([]);
    expect(getUnspentPerkTiers(3, [])).toEqual([1, 2]);
    expect(getUnspentPerkTiers(3, ['perk_deadeye'])).toEqual([2]);
    expect(getUnspentPerkTiers(10, ['perk_deadeye'])).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);

    const mods = getPerkModifiers([
      'perk_tactical_stride',
      'perk_ghost_step',
      'perk_mule_frame',
      'perk_quickdraw',
    ]);
    expect(mods.walkApDiscount).toBe(1);
    expect(mods.visionBonus).toBe(2);
    expect(mods.silentHeavyAndStairs).toBe(true);
    expect(mods.sprintNoiseReduction).toBe(3);
    expect(mods.carryCapacityBonusG).toBe(6000);
    expect(mods.backpackSlotsBonus).toBe(4);
    expect(mods.heavyApPenaltyReduction).toBe(1);
    expect(mods.shotApDiscount).toBe(1);
    expect(mods.maxApBonus).toBe(1);

    expect(getOperatorLimbMaxHp(4, ['perk_iron_nerves'])).toEqual({
      HEAD: 45,
      THORAX: 115,
      ARMS: 80,
      LEGS: 80,
    });
    expect(getOperatorVisionRange('marksman', 2, ['perk_ghost_step'])).toBe(16);
  });
});

describe('canonical hashing', () => {
  it('produces identical strings and hashes regardless of object key insertion order', () => {
    const a = { z: 1, a: { d: undefined, c: [true, false, null, -0], b: 'x' } };
    const b = { a: { b: 'x', c: [true, false, null, 0] }, z: 1 };
    expect(canonicalStringify(a)).toBe(canonicalStringify(b));
    expect(hashState(a)).toBe(hashState(b));
    expect(hashState(a)).toMatch(/^[0-9a-f]{8}$/);
  });

  it('produces stable hashRaidState across reordered RaidState keys', () => {
    const tile: Tile = {
      pos: { x: 0, y: 0, z: 0 },
      walkable: true,
      hasFloor: true,
      surface: 'concrete',
      edges: { N: 'open', E: 'open', S: 'open', W: 'open' },
    };
    const rng = createRng('hash-test');

    const stateA: RaidState = {
      raidId: 'raid-1',
      seed: 'hash-test',
      rulesConfig: { reloadMode: 'magazines', maxTurns: 24, holdExtractTurns: 2 },
      turn: 1,
      phase: 'PLAYER_TURN',
      rng,
      map: { width: 1, height: 1, floors: 1, tiles: [[[tile]]] },
      operators: [],
      enemies: [],
      containers: [],
      extracts: [],
      powerSwitch: { id: 'sw-1', pos: { x: 0, y: 0, z: 0 }, activated: false },
      fog: [[['VISIBLE']]],
      squadLoot: [],
      recentNoise: [],
      activeOperatorId: null,
      commandCount: 0,
      nextItemSeq: 1,
      contractItemRecovered: false,
      raidOver: false,
    };

    const stateB: RaidState = {
      raidOver: false,
      contractItemRecovered: false,
      nextItemSeq: 1,
      commandCount: 0,
      activeOperatorId: null,
      recentNoise: [],
      squadLoot: [],
      fog: [[['VISIBLE']]],
      powerSwitch: { activated: false, pos: { z: 0, y: 0, x: 0 }, id: 'sw-1' },
      extracts: [],
      containers: [],
      enemies: [],
      operators: [],
      map: { tiles: [[[tile]]], floors: 1, height: 1, width: 1 },
      rng,
      phase: 'PLAYER_TURN',
      turn: 1,
      rulesConfig: { holdExtractTurns: 2, maxTurns: 24, reloadMode: 'magazines' },
      seed: 'hash-test',
      raidId: 'raid-1',
      summary: undefined,
    };

    expect(hashRaidState(stateA)).toBe(hashRaidState(stateB));
    expect(hashRaidState(stateA)).not.toBe(hashRaidState({ ...stateA, turn: 2 }));
  });

  it('defines buffed frag grenade stats in catalog', async () => {
    const { getThrowableDef } = await import('../src/data/catalog');
    const frag = getThrowableDef('gren_frag_rgo');
    expect(frag).toBeDefined();
    expect(frag?.damage).toBe(90);
    expect(frag?.outerDamagePctBp).toBe(7500);
    expect(frag?.armorDamage).toBe(30);
    expect(frag?.bleedChanceBp).toBe(6000);
    expect(frag?.fractureChanceBp).toBe(3500);
  });
});
