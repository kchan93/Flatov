import { describe, expect, it } from 'vitest';
import {
  AMMO_DEFS,
  ARMOR_DEFS,
  BACKPACK_DEFS,
  BASE_OPERATOR_LIMBS,
  KEY_DEFS,
  MAGAZINE_DEFS,
  MED_DEFS,
  MOD_DEFS,
  RIG_DEFS,
  THROWABLE_DEFS,
  WEAPON_DEFS,
  getBackpackCapacitySlots,
  getHideoutModifiers,
  getHideoutUpgradeQuote,
  getItemInstanceWeightG,
  getItemInsuranceCost,
  getLevelBonuses,
  getMagDef,
  getOperatorInsuranceCost,
  getOperatorLimbMaxHp,
  getOperatorMaxCarryCapacityG,
  getOperatorRigSpace,
  getTraderLoyaltyLevel,
  getUnspentPerkTiers,
  getWeaponDef,
  getWeaponMagCapacity,
  isMagCompatibleWithWeapon,
} from '../src/data/index';
import {
  CLINIC_BASE_COST,
  CLINIC_HEAL_COST_PER_HP,
  DEFAULT_INITIAL_CREDITS,
  DEFAULT_INITIAL_RAID_SEED,
  applyRaidResult,
  autoPackAllSquadMags,
  autoPackOperatorMags,
  countTotalAmmoByDefId,
  createInitialCampaign,
  createInitialContract,
  createInitialTraderOffers,
  createItemInstance,
  evaluateContractCompletion,
  getArmorRepairCost,
  getArmorRepairRatePerPoint,
  getClinicHealCost,
  getItemSellPrice,
  getOperatorArmorRepairCost,
  getSquadArmorRepairCost,
  getSquadClinicHealCost,
  isEmergencyGrantEligible,
  sanitizeCampaignState,
  stepCampaign,
  syncCampaignToReloadMode,
} from '../src/campaign/index';
import type { CampaignState, RaidSummary } from '../src/types/campaign';
import type { ItemInstance } from '../src/types/items';

function collectAllItemIds(state: CampaignState): string[] {
  const ids: string[] = [];
  const push = (item: ItemInstance | null | undefined): void => {
    if (!item) {
      return;
    }
    ids.push(item.id);
    push(item.attachedMods?.muzzle);
    push(item.attachedMods?.optic);
    push(item.attachedMods?.underbarrel);
    push(item.attachedMods?.stock);
    push(item.attachedMods?.magazine);
  };
  for (const item of state.stash) {
    push(item);
  }
  for (const op of state.roster) {
    push(op.loadout.weapon);
    push(op.loadout.helmet);
    push(op.loadout.vest);
    push(op.loadout.rig);
    push(op.loadout.backpack);
    for (const item of op.loadout.meds) {
      push(item);
    }
    for (const item of op.loadout.ammoPool) {
      push(item);
    }
    for (const item of op.loadout.rigMags) {
      push(item);
    }
    for (const item of op.loadout.throwables ?? []) {
      push(item);
    }
    for (const item of op.loadout.keys ?? []) {
      push(item);
    }
  }
  return ids;
}

describe('campaign factory', () => {
  it('creates a valid initial campaign with 4 roles, starter kits, stash, contract, and trader offers', () => {
    const campaign = createInitialCampaign();

    expect(campaign.credits).toBe(DEFAULT_INITIAL_CREDITS);
    expect(campaign.reloadMode).toBe('magazines');
    expect(campaign.raidSeed).toBe(DEFAULT_INITIAL_RAID_SEED);
    expect(campaign.roster.map((op) => op.role)).toEqual([
      'pointman',
      'rifleman',
      'marksman',
      'medic',
    ]);
    expect(campaign.raidHistory).toEqual([]);
    expect(campaign.nextRaidSeq).toBe(1);

    for (const op of campaign.roster) {
      expect(op.level).toBe(1);
      expect(op.xp).toBe(0);
      expect(op.loadout.weapon).not.toBeNull();
      expect(op.loadout.vest?.defId).toBe('arm_c2_light');
      expect(op.loadout.helmet?.defId).toBe('hlm_c2_pasgt');
      expect(op.loadout.rig?.defId).toBe('rig_commando');
      expect(op.loadout.backpack?.defId).toBe('pack_daypack');
      expect(op.loadout.meds.length).toBeGreaterThanOrEqual(2);
      expect(op.loadout.ammoPool.length).toBe(2);
      expect(op.loadout.rigMags.length).toBe(3);

      const weaponDef = getWeaponDef(op.loadout.weapon!.defId)!;
      expect(op.activeMagItemId).toBeDefined();
      expect(op.loadout.rigMags.some((m) => m.id === op.activeMagItemId)).toBe(true);

      for (const mag of op.loadout.rigMags) {
        expect(isMagCompatibleWithWeapon(mag.defId, weaponDef.id)).toBe(true);
        const magDef = getMagDef(mag.defId)!;
        expect(mag.loadedCount).toBe(magDef.capacity);
        expect(mag.loadedAmmoDefId).toBe(op.activeAmmoDefId);
      }
    }

    // Stash contains full backup squad weapons/armor/helmets/rigs/packs, spare meds, FMJ/AP ammo, mods, spare mags, plus SKS/5.56/7.62x39 starter samples
    expect(campaign.stash.filter((i) => getWeaponDef(i.defId) !== undefined)).toHaveLength(5);
    expect(campaign.stash.some((i) => i.defId === 'wpn_sks')).toBe(true);
    expect(campaign.stash.filter((i) => i.defId === 'mag_sks_10')).toHaveLength(2);
    expect(campaign.stash.some((i) => i.defId === 'ammo_762x39_fmj')).toBe(true);
    expect(campaign.stash.some((i) => i.defId === 'ammo_556_fmj')).toBe(true);
    expect(campaign.stash.filter((i) => i.defId === 'arm_c2_light')).toHaveLength(4);
    expect(campaign.stash.filter((i) => i.defId === 'hlm_c2_pasgt')).toHaveLength(4);
    expect(campaign.stash.filter((i) => i.defId === 'rig_commando')).toHaveLength(2);
    expect(campaign.stash.filter((i) => i.defId === 'rig_scav_vest')).toHaveLength(2);
    expect(campaign.stash.filter((i) => i.defId === 'pack_daypack')).toHaveLength(2);
    expect(campaign.stash.filter((i) => i.defId === 'pack_sling')).toHaveLength(2);
    expect(campaign.stash.filter((i) => i.defId === 'med_ifak')).toHaveLength(4);
    expect(campaign.stash.filter((i) => i.defId === 'med_bandage')).toHaveLength(4);
    expect(campaign.stash.filter((i) => i.defId === 'ammo_545_ap')).toHaveLength(1);
    expect(campaign.stash.filter((i) => i.defId === 'ammo_9x19_fmj')).toHaveLength(2);
    expect(campaign.stash.some((i) => i.defId === 'mod_red_dot')).toBe(true);
    expect(campaign.stash.some((i) => i.defId === 'mod_suppressor')).toBe(true);
    expect(campaign.stash.filter((i) => i.defId === 'mag_ak74_30')).toHaveLength(2);

    // Active starter contract
    expect(campaign.contract.active).toBe(true);
    expect(campaign.contract.completed).toBe(false);
    expect(campaign.contract.claimed).toBe(false);
    expect(campaign.contract.targetItemDefId).toBe('val_intel_folder');
    expect(campaign.contract.rewardCredits).toBe(4500);
    expect(campaign.contract.rewardItemDefId).toBe('arm_c4_heavy');

    // Contract rotation
    expect(createInitialContract(2).rewardItemDefId).toBe('mod_suppressor');
    expect(createInitialContract(3).rewardItemDefId).toBe('hlm_c4_altyn');
    expect(createInitialContract(4).rewardItemDefId).toBe('wpn_an94');
    expect(createInitialContract(5).rewardItemDefId).toBe('rig_assault');
    expect(createInitialContract(6).zoneId).toBe('bunker');
    expect(createInitialContract(6).targetItemDefId).toBe('val_encrypted_drive');

    // Trader stocks every weapon, ammo, mag, mod, vest, helmet, rig, backpack, med, throwable, and key
    const expectedOfferCount =
      WEAPON_DEFS.length +
      AMMO_DEFS.length +
      MAGAZINE_DEFS.length +
      MOD_DEFS.length +
      ARMOR_DEFS.length +
      RIG_DEFS.length +
      BACKPACK_DEFS.length +
      MED_DEFS.length +
      THROWABLE_DEFS.length +
      KEY_DEFS.length;
    const offers = createInitialTraderOffers();
    expect(offers.length).toBe(expectedOfferCount);
    expect(campaign.traderOffers.length).toBe(expectedOfferCount);

    // All item instance IDs across roster + stash are unique and < nextItemSeq
    const allIds = collectAllItemIds(campaign);
    expect(new Set(allIds).size).toBe(allIds.length);
    for (const id of allIds) {
      const seq = Number(id.replace('item_', ''));
      expect(seq).toBeGreaterThanOrEqual(1);
      expect(seq).toBeLessThan(campaign.nextItemSeq);
    }

    expect(isEmergencyGrantEligible(campaign)).toBe(false);
  });

  it('initializes category defaults and overrides in createItemInstance', () => {
    const vest = createItemInstance('arm_c3_tac', 10);
    expect(vest).toEqual({
      id: 'item_10',
      defId: 'arm_c3_tac',
      durability: 65,
      maxDurability: 65,
    });

    const damagedVest = createItemInstance('arm_c3_tac', 11, { durability: 30 });
    expect(damagedVest.durability).toBe(30);
    expect(damagedVest.maxDurability).toBe(65);

    const ifak = createItemInstance('med_ifak', 12);
    expect(ifak.charges).toBe(2);

    const ammo = createItemInstance('ammo_545_ap', 13);
    expect(ammo.quantity).toBe(60);

    const mag = createItemInstance('mag_ak74_30', 14);
    expect(mag.loadedCount).toBe(0);
    expect(mag.loadedAmmoDefId).toBeUndefined();

    const loadedMag = createItemInstance('mag_ak74_30', 15, {
      loadedAmmoDefId: 'ammo_545_ap',
      loadedCount: 99,
    });
    expect(loadedMag.loadedCount).toBe(30);
    expect(loadedMag.loadedAmmoDefId).toBe('ammo_545_ap');

    expect(() => createItemInstance('does_not_exist', 16)).toThrow();
  });
});

describe('hideout loadout, mods, and seed management', () => {
  it('supports hideout-only mod attach, swap, detach, and rejects incompatible mods', () => {
    let state = createInitialCampaign();
    state.traderRep = 750;
    const redDot = state.stash.find((i) => i.defId === 'mod_red_dot')!;
    const rifleman = state.roster.find((op) => op.role === 'rifleman')!;
    const pointman = state.roster.find((op) => op.role === 'pointman')!;

    // Buy ACOG 4x and suppressor
    state = stepCampaign(state, { type: 'TRADER_BUY', offerId: 'offer_mod_acog_4x' }).nextState;
    state = stepCampaign(state, { type: 'TRADER_BUY', offerId: 'offer_mod_suppressor' }).nextState;
    state = stepCampaign(state, { type: 'TRADER_BUY', offerId: 'offer_mod_compensator' }).nextState;
    const acog = state.stash.find((i) => i.defId === 'mod_acog_4x')!;
    const suppressor = state.stash.find((i) => i.defId === 'mod_suppressor')!;
    const comp = state.stash.find((i) => i.defId === 'mod_compensator')!;

    // Reject ACOG 4x on Saiga-12 (pointman)
    const badAttach = stepCampaign(state, {
      type: 'ATTACH_MOD',
      operatorId: pointman.id,
      modItemId: acog.id,
    });
    expect(badAttach.ok).toBe(false);
    expect(badAttach.nextState).toBe(state);

    // Attach Red Dot onto rifleman AK-74M
    const attach1 = stepCampaign(state, {
      type: 'ATTACH_MOD',
      operatorId: rifleman.id,
      modItemId: redDot.id,
    });
    expect(attach1.ok).toBe(true);
    state = attach1.nextState;
    expect(state.stash.some((i) => i.id === redDot.id)).toBe(false);
    expect(
      state.roster.find((op) => op.id === rifleman.id)!.loadout.weapon!.attachedMods!.optic!.id
    ).toBe(redDot.id);

    // Swap optic with ACOG 4x -> Red Dot returns to stash
    const attach2 = stepCampaign(state, {
      type: 'ATTACH_MOD',
      operatorId: rifleman.id,
      modItemId: acog.id,
    });
    expect(attach2.ok).toBe(true);
    state = attach2.nextState;
    expect(state.stash.some((i) => i.id === redDot.id)).toBe(true);
    expect(
      state.roster.find((op) => op.id === rifleman.id)!.loadout.weapon!.attachedMods!.optic!.id
    ).toBe(acog.id);

    // Attach Suppressor then swap with Compensator on muzzle slot
    state = stepCampaign(state, {
      type: 'ATTACH_MOD',
      operatorId: rifleman.id,
      modItemId: suppressor.id,
    }).nextState;
    state = stepCampaign(state, {
      type: 'ATTACH_MOD',
      operatorId: rifleman.id,
      modItemId: comp.id,
    }).nextState;
    expect(state.stash.some((i) => i.id === suppressor.id)).toBe(true);
    expect(
      state.roster.find((op) => op.id === rifleman.id)!.loadout.weapon!.attachedMods!.muzzle!.id
    ).toBe(comp.id);

    // Detach optic back to stash
    const detached = stepCampaign(state, {
      type: 'DETACH_MOD',
      operatorId: rifleman.id,
      slot: 'optic',
    });
    expect(detached.ok).toBe(true);
    state = detached.nextState;
    expect(state.stash.some((i) => i.id === acog.id)).toBe(true);
    expect(
      state.roster.find((op) => op.id === rifleman.id)!.loadout.weapon!.attachedMods!.optic
    ).toBeUndefined();

    // Attach starter stock mod (mod_folding_stock), verify weight/value/sanitize, then detach
    const bareRflWeapon = state.roster.find((op) => op.id === rifleman.id)!.loadout.weapon!;
    const baseWeight = getItemInstanceWeightG(bareRflWeapon);
    const baseSell = getItemSellPrice(bareRflWeapon, state.hideout);
    const foldStock = state.stash.find((i) => i.defId === 'mod_folding_stock')!;
    const stockAttach = stepCampaign(state, {
      type: 'ATTACH_MOD',
      operatorId: rifleman.id,
      modItemId: foldStock.id,
    });
    expect(stockAttach.ok).toBe(true);
    state = stockAttach.nextState;
    const stockedWeapon = state.roster.find((op) => op.id === rifleman.id)!.loadout.weapon!;
    expect(stockedWeapon.attachedMods!.stock!.id).toBe(foldStock.id);
    expect(getItemInstanceWeightG(stockedWeapon)).toBe(baseWeight + 260);
    expect(getItemSellPrice(stockedWeapon, state.hideout)).toBeGreaterThan(baseSell);
    const sanitized = sanitizeCampaignState(state);
    expect(
      sanitized.roster.find((op) => op.id === rifleman.id)!.loadout.weapon!.attachedMods!.stock!.id
    ).toBe(foldStock.id);
    const stockDetach = stepCampaign(state, {
      type: 'DETACH_MOD',
      operatorId: rifleman.id,
      slot: 'stock',
    });
    expect(stockDetach.ok).toBe(true);
    state = stockDetach.nextState;
    expect(state.stash.some((i) => i.id === foldStock.id)).toBe(true);
    expect(
      state.roster.find((op) => op.id === rifleman.id)!.loadout.weapon!.attachedMods!.stock
    ).toBeUndefined();
  });

  it('supports equip/unequip and partial ammo stack transfers without mutating prior state', () => {
    const initial = createInitialCampaign();
    const snapshot = JSON.stringify(initial);

    const rifleman = initial.roster.find((op) => op.role === 'rifleman')!;
    const apStack = initial.stash.find((i) => i.defId === 'ammo_545_ap')!;

    const moved = stepCampaign(initial, {
      type: 'MOVE_ITEM_TO_OPERATOR',
      operatorId: rifleman.id,
      itemId: apStack.id,
      bucket: 'ammoPool',
      quantity: 25,
    });
    expect(moved.ok).toBe(true);
    expect(JSON.stringify(initial)).toBe(snapshot);
    expect(moved.nextState.stash.find((i) => i.id === apStack.id)!.quantity).toBe(35);
    expect(countTotalAmmoByDefId(moved.nextState)).toEqual(countTotalAmmoByDefId(initial));

    const movedBack = stepCampaign(moved.nextState, {
      type: 'MOVE_ITEM_TO_STASH',
      operatorId: rifleman.id,
      itemId: moved.nextState.roster
        .find((op) => op.id === rifleman.id)!
        .loadout.ammoPool.find((i) => i.defId === 'ammo_545_ap')!.id,
      bucket: 'ammoPool',
      quantity: 25,
    });
    expect(movedBack.ok).toBe(true);
    expect(movedBack.nextState.stash.find((i) => i.defId === 'ammo_545_ap')!.quantity).toBe(60);

    // Unequip weapon preserves total ammo cleanly in magazines mode
    const unequipped = stepCampaign(movedBack.nextState, {
      type: 'UNEQUIP_ITEM',
      operatorId: rifleman.id,
      slot: 'weapon',
    });
    expect(unequipped.ok).toBe(true);
    expect(countTotalAmmoByDefId(unequipped.nextState)).toEqual(countTotalAmmoByDefId(initial));
    expect(
      unequipped.nextState.roster.find((op) => op.id === rifleman.id)!.loadout.weapon
    ).toBeNull();
  });

  it('sanitizes and deterministically refreshes raid seeds', () => {
    const state = createInitialCampaign();
    expect(stepCampaign(state, { type: 'SET_RAID_SEED', seed: '   ' }).ok).toBe(false);

    const setRes = stepCampaign(state, { type: 'SET_RAID_SEED', seed: '  depot-77  ' });
    expect(setRes.ok).toBe(true);
    expect(setRes.nextState.raidSeed).toBe('DEPOT-77');

    const ref1 = stepCampaign(setRes.nextState, { type: 'REFRESH_RAID_SEED' });
    const ref2 = stepCampaign(setRes.nextState, { type: 'REFRESH_RAID_SEED' });
    expect(ref1.ok).toBe(true);
    expect(ref1.nextState.raidSeed).toBe(ref2.nextState.raidSeed);
    expect(ref1.nextState.raidSeed).not.toBe('DEPOT-77');
  });
});

describe('legacy pool migration and magazine auto-pack', () => {
  it('losslessly migrates legacy v5 pool-mode saves into v6 magazines mode', () => {
    const start = createInitialCampaign();
    const initialTotals = countTotalAmmoByDefId(start);

    // Construct a legacy v5 pool-mode save with poolLoaded rounds and an attached magazine mod.
    const legacyV5 = JSON.parse(JSON.stringify(start)) as CampaignState;
    legacyV5.version = 5;
    (legacyV5 as unknown as Record<string, unknown>).reloadMode = 'pool';
    const rfl = legacyV5.roster.find((op) => op.role === 'rifleman')!;
    const legacyAmmoDefId = 'ammo_545_fmj';
    const legacyLoadedRounds = 17;
    const rflLegacy = rfl as unknown as Record<string, unknown>;
    rflLegacy.poolLoadedAmmoDefId = legacyAmmoDefId;
    rflLegacy.poolLoadedCount = legacyLoadedRounds;
    delete rflLegacy.activeMagItemId;
    const attachedMag = createItemInstance('mag_an94_45', legacyV5.nextItemSeq++);
    rfl.loadout.weapon!.attachedMods = {
      ...(rfl.loadout.weapon!.attachedMods ?? {}),
      magazine: attachedMag,
    };

    const migrated = sanitizeCampaignState(legacyV5);
    expect(migrated.version).toBe(11);
    expect(migrated.reloadMode).toBe('magazines');

    const expectedTotals = { ...initialTotals };
    expectedTotals[legacyAmmoDefId] = (expectedTotals[legacyAmmoDefId] ?? 0) + legacyLoadedRounds;
    expect(countTotalAmmoByDefId(migrated)).toEqual(expectedTotals);

    const migRfl = migrated.roster.find((op) => op.role === 'rifleman')!;
    expect(migRfl.loadout.weapon?.attachedMods?.magazine).toBeUndefined();
    expect(
      migRfl.loadout.rigMags.some((m) => m.id === attachedMag.id) ||
        migrated.stash.some((m) => m.id === attachedMag.id)
    ).toBe(true);

    for (const op of migrated.roster) {
      const opRec = op as unknown as Record<string, unknown>;
      expect('poolLoadedAmmoDefId' in opRec).toBe(false);
      expect('poolLoadedCount' in opRec).toBe(false);
      expect(op.activeMagItemId).toBeDefined();
      expect(op.loadout.rigMags.some((m) => m.id === op.activeMagItemId)).toBe(true);
    }
  });

  it('auto-grants empty starter mags only when zero compatible mags exist and pulls from stash first', () => {
    const start = createInitialCampaign();
    const rifleman = start.roster.find((op) => op.role === 'rifleman')!;
    const marksman = start.roster.find((op) => op.role === 'marksman')!;

    // Strip all rig mags from rifleman (2 compatible mags remain in stash) and marksman (also remove stash mags)
    rifleman.loadout.rigMags = [];
    marksman.loadout.rigMags = [];
    start.stash = start.stash.filter((i) => i.defId !== 'mag_sr25_10');

    const beforeTotals = countTotalAmmoByDefId(start);
    const synced = syncCampaignToReloadMode(start, 'magazines');
    expect(countTotalAmmoByDefId(synced)).toEqual(beforeTotals);

    const syncedRifleman = synced.roster.find((op) => op.role === 'rifleman')!;
    expect(syncedRifleman.loadout.rigMags.length).toBe(2);
    expect(synced.stash.some((i) => i.defId === 'mag_ak74_30')).toBe(false);

    const syncedMarksman = synced.roster.find((op) => op.role === 'marksman')!;
    expect(syncedMarksman.loadout.rigMags.length).toBe(2);
    expect(syncedMarksman.activeMagItemId).toBeDefined();
  });

  it('packs magazines from operator ammoPool before stash without mixing AP and FMJ in one mag', () => {
    let state = createInitialCampaign();
    const rifleman = state.roster.find((op) => op.role === 'rifleman')!;

    // Set up partially loaded AP mag (10/30) and empty mag (0/30), with FMJ in pool and AP in stash
    rifleman.loadout.rigMags = [
      createItemInstance('mag_ak74_30', state.nextItemSeq++, {
        loadedAmmoDefId: 'ammo_545_ap',
        loadedCount: 10,
      }),
      createItemInstance('mag_ak74_30', state.nextItemSeq++, { loadedCount: 0 }),
    ];
    rifleman.loadout.ammoPool = [
      createItemInstance('ammo_545_fmj', state.nextItemSeq++, { quantity: 30 }),
    ];
    rifleman.activeAmmoDefId = 'ammo_545_fmj';

    const beforeTotals = countTotalAmmoByDefId(state);
    const packedOp = autoPackOperatorMags(rifleman, state.stash, state.nextItemSeq);
    expect(packedOp.roundsPacked).toBe(50);

    // Partial AP mag stayed pure AP, topped up from stash (60 -> 40)
    expect(packedOp.operator.loadout.rigMags[0]!.loadedAmmoDefId).toBe('ammo_545_ap');
    expect(packedOp.operator.loadout.rigMags[0]!.loadedCount).toBe(30);
    expect(packedOp.stash.find((i) => i.defId === 'ammo_545_ap')!.quantity).toBe(40);

    // Empty mag pulled FMJ from operator's own ammoPool first
    expect(packedOp.operator.loadout.rigMags[1]!.loadedAmmoDefId).toBe('ammo_545_fmj');
    expect(packedOp.operator.loadout.rigMags[1]!.loadedCount).toBe(30);
    expect(packedOp.operator.loadout.ammoPool.length).toBe(0);

    // Verify AUTO_PACK_MAGS reducer command conserves ammo too
    const cmdRes = stepCampaign(state, { type: 'AUTO_PACK_MAGS' });
    expect(cmdRes.ok).toBe(true);
    expect(countTotalAmmoByDefId(cmdRes.nextState)).toEqual(beforeTotals);
    expect(countTotalAmmoByDefId(autoPackAllSquadMags(state))).toEqual(beforeTotals);
  });
});

describe('trader, clinic, and contract economy', () => {
  it('handles trader buy/sell including insufficient funds and durability/valuable pricing', () => {
    let state = createInitialCampaign();
    state.traderRep = 750;

    // Buy Class 3 vest
    const buyOk = stepCampaign(state, { type: 'TRADER_BUY', offerId: 'offer_arm_c3_tac' });
    expect(buyOk.ok).toBe(true);
    expect(buyOk.nextState.credits).toBe(DEFAULT_INITIAL_CREDITS - 1800);
    state = buyOk.nextState;

    // Insufficient funds rejected
    const tooExpensive = stepCampaign(state, {
      type: 'TRADER_BUY',
      offerId: 'offer_arm_c4_heavy',
      quantity: 10,
    });
    expect(tooExpensive.ok).toBe(false);

    // Selling damaged armor scales 60% by remaining durability
    const halfVest = createItemInstance('arm_c3_tac', state.nextItemSeq++, { durability: 32 });
    const fullVest = createItemInstance('arm_c3_tac', state.nextItemSeq++, { durability: 65 });
    const gpu = createItemInstance('val_gpu', state.nextItemSeq++);
    const usedIfak = createItemInstance('med_ifak', state.nextItemSeq++, { charges: 1 });
    state.stash.push(halfVest, fullVest, gpu, usedIfak);

    expect(getItemSellPrice(fullVest)).toBe(Math.floor((1800 * 6000) / 10000));
    expect(getItemSellPrice(halfVest)).toBe(Math.floor((1800 * 6000 * 32) / (10000 * 65)));
    expect(getItemSellPrice(gpu)).toBe(3600);
    expect(getItemSellPrice(usedIfak)).toBe(Math.floor((650 * 6000 * 1) / (10000 * 2)));

    const sellGpu = stepCampaign(state, { type: 'TRADER_SELL', itemId: gpu.id });
    expect(sellGpu.ok).toBe(true);
    expect(sellGpu.nextState.credits).toBe(state.credits + 3600);
    expect(sellGpu.nextState.stash.some((i) => i.id === gpu.id)).toBe(false);
  });

  it('calculates clinic heal costs accurately and heals single operator or whole squad', () => {
    let state = createInitialCampaign();
    const op0 = state.roster[0]!;
    const op1 = state.roster[1]!;

    expect(getClinicHealCost(op0)).toBe(0);
    expect(getSquadClinicHealCost(state)).toBe(0);

    // Healthy heal is a 0-cost no-op
    const noop = stepCampaign(state, { type: 'CLINIC_HEAL', operatorId: op0.id });
    expect(noop.ok).toBe(true);
    expect(noop.nextState.credits).toBe(state.credits);

    // Injure op0 (20 missing HP + bleeding) and op1 (50 missing HP + fractured)
    op0.limbs.THORAX.hp -= 20;
    op0.limbs.ARMS.bleeding = true;
    op1.limbs.LEGS.hp -= 50;
    op1.limbs.LEGS.fractured = true;

    const cost0 = CLINIC_BASE_COST + 20 * CLINIC_HEAL_COST_PER_HP;
    const cost1 = CLINIC_BASE_COST + 50 * CLINIC_HEAL_COST_PER_HP;
    expect(getClinicHealCost(op0)).toBe(cost0);
    expect(getClinicHealCost(op1)).toBe(cost1);
    expect(getSquadClinicHealCost(state)).toBe(cost0 + cost1);

    // Insufficient credits check
    const broke = { ...state, credits: 50 };
    expect(stepCampaign(broke, { type: 'CLINIC_HEAL', fullSquad: true }).ok).toBe(false);

    // Heal op0 only
    const healed0 = stepCampaign(state, { type: 'CLINIC_HEAL', operatorId: op0.id });
    expect(healed0.ok).toBe(true);
    expect(healed0.nextState.credits).toBe(state.credits - cost0);
    expect(getClinicHealCost(healed0.nextState.roster[0]!)).toBe(0);
    expect(getClinicHealCost(healed0.nextState.roster[1]!)).toBe(cost1);

    // Heal full squad (only injured op1 charged)
    const healedAll = stepCampaign(healed0.nextState, { type: 'CLINIC_HEAL', fullSquad: true });
    expect(healedAll.ok).toBe(true);
    expect(healedAll.nextState.credits).toBe(healed0.nextState.credits - cost1);
    expect(getSquadClinicHealCost(healedAll.nextState)).toBe(0);
  });

  it('claims completed contracts, grants reward item/credits, and replaces the claimed slot on the 3-contract board', () => {
    let state = createInitialCampaign();
    expect(stepCampaign(state, { type: 'CLAIM_CONTRACT' }).ok).toBe(false);

    state.contracts![0]!.completed = true;
    state.contract.completed = true;
    const claim1 = stepCampaign(state, { type: 'CLAIM_CONTRACT', contractId: state.contracts![0]!.id });
    expect(claim1.ok).toBe(true);
    expect(claim1.nextState.credits).toBe(DEFAULT_INITIAL_CREDITS + 4500);
    expect(claim1.nextState.stash.some((i) => i.defId === 'arm_c4_heavy')).toBe(true);
    expect(claim1.nextState.contracts).toHaveLength(3);
    expect(claim1.nextState.contract.id).toBe('contract_4');
    expect(claim1.nextState.contract.completed).toBe(false);
    expect(claim1.nextState.contract.claimed).toBe(false);
    expect(claim1.nextState.contract.rewardItemDefId).toBe('wpn_an94');

    state = claim1.nextState;
    state.contracts![0]!.completed = true;
    state.contract.completed = true;
    const claim2 = stepCampaign(state, { type: 'CLAIM_CONTRACT', contractId: state.contracts![0]!.id });
    expect(claim2.ok).toBe(true);
    expect(claim2.nextState.stash.some((i) => i.defId === 'wpn_an94')).toBe(true);
    expect(claim2.nextState.contract.id).toBe('contract_5');
    expect(claim2.nextState.contract.rewardItemDefId).toBe('rig_assault');
  });
});

describe('applyRaidResult and emergency grant recovery', () => {
  it('applies extracted loot, 100% XP, level-up Thorax HP bump, contract completion, and keeps raidSeed', () => {
    const start = createInitialCampaign('FLATOV-9001');
    const op0 = start.roster[0]!;
    const intel = createItemInstance('val_intel_folder', start.nextItemSeq, {
      carrierOperatorId: op0.id,
    });
    const gpu = createItemInstance('val_gpu', start.nextItemSeq + 1);
    // Deliberate colliding ID to prove collision-safe loot insertion
    const collidingItem = createItemInstance('val_gold_watch', 1);

    const summary: RaidSummary = {
      raidId: 'raid_1',
      seed: start.raidSeed,
      reloadMode: start.reloadMode,
      turnsElapsed: 14,
      extractedOperatorCount: 2,
      kiaOperatorCount: 1,
      miaOperatorCount: 1,
      contractItemRecovered: true,
      contractCompleted: true,
      extractedLoot: [intel, gpu, collidingItem],
      extractedLootValueCredits: 8550,
      creditDelta: 250,
      totalXpEarned: 600,
      totalXpKept: 250,
      bossKilled: true,
      powerActivated: true,
      operatorOutcomes: [
        {
          operatorId: start.roster[0]!.id,
          name: start.roster[0]!.name,
          role: start.roster[0]!.role,
          status: 'EXTRACTED',
          kills: 3,
          xpEarned: 200,
          xpKept: 200,
          levelBefore: 1,
          levelAfter: 2,
          lostGearIds: [],
        },
        {
          operatorId: start.roster[1]!.id,
          name: start.roster[1]!.name,
          role: start.roster[1]!.role,
          status: 'EXTRACTED',
          kills: 1,
          xpEarned: 100,
          xpKept: 100,
          levelBefore: 1,
          levelAfter: 1,
          lostGearIds: [],
        },
        {
          operatorId: start.roster[2]!.id,
          name: start.roster[2]!.name,
          role: start.roster[2]!.role,
          status: 'KIA',
          kills: 2,
          xpEarned: 160,
          xpKept: 40,
          levelBefore: 1,
          levelAfter: 1,
          lostGearIds: [start.roster[2]!.loadout.weapon!.id],
        },
        {
          operatorId: start.roster[3]!.id,
          name: start.roster[3]!.name,
          role: start.roster[3]!.role,
          status: 'MIA',
          kills: 1,
          xpEarned: 140,
          xpKept: 35,
          levelBefore: 1,
          levelAfter: 1,
          lostGearIds: [start.roster[3]!.loadout.weapon!.id],
        },
      ],
    };

    const next = applyRaidResult(start, summary, {
      returnedOperators: [
        {
          id: start.roster[0]!.id,
          limbs: {
            HEAD: { hp: 30, maxHp: 35, bleeding: false, fractured: false, blacked: false },
            THORAX: { hp: 60, maxHp: 85, bleeding: true, fractured: false, blacked: false },
            ARMS: { hp: 55, maxHp: 70, bleeding: false, fractured: false, blacked: false },
            LEGS: { hp: 70, maxHp: 70, bleeding: false, fractured: false, blacked: false },
          },
          pendingRaidXp: 200,
        },
        {
          id: start.roster[2]!.id,
          pendingCombatXp: 160,
        },
      ],
      nextItemSeq: start.nextItemSeq + 5,
    });

    // Raid seed preserved for immediate same-seed replay across reload modes
    expect(next.raidSeed).toBe('FLATOV-9001');
    expect(next.nextRaidSeq).toBe(2);
    expect(next.raidHistory.length).toBe(1);
    expect(next.credits).toBe(DEFAULT_INITIAL_CREDITS + 250);
    expect(next.contract.completed).toBe(true);

    // Extracted op0 banked 100% XP -> Lv 2 -> Thorax maxHp 85 + 5 = 90, hp bumped 60 -> 65, bleed kept
    const nextOp0 = next.roster[0]!;
    expect(nextOp0.xp).toBe(200);
    expect(nextOp0.level).toBe(2);
    expect(nextOp0.limbs.THORAX.maxHp).toBe(BASE_OPERATOR_LIMBS.THORAX + getLevelBonuses(2).thoraxHpBonus);
    expect(nextOp0.limbs.THORAX.hp).toBe(65);
    expect(nextOp0.limbs.THORAX.bleeding).toBe(true);
    expect(nextOp0.loadout.weapon).not.toBeNull();

    // KIA op2 lost all carried gear, returned injured, kept 25% of pendingCombatXp (40)
    const nextOp2 = next.roster[2]!;
    expect(nextOp2.xp).toBe(40);
    expect(nextOp2.level).toBe(1);
    expect(nextOp2.loadout.weapon).toBeNull();
    expect(nextOp2.loadout.helmet).toBeNull();
    expect(nextOp2.loadout.vest).toBeNull();
    expect(nextOp2.loadout.rig).toBeNull();
    expect(nextOp2.loadout.backpack).toBeNull();
    expect(nextOp2.loadout.meds).toEqual([]);
    expect(nextOp2.loadout.ammoPool).toEqual([]);
    expect(nextOp2.loadout.rigMags).toEqual([]);
    expect(nextOp2.limbs.HEAD.hp).toBe(10);
    expect(nextOp2.limbs.THORAX.hp).toBe(25);
    expect(nextOp2.limbs.ARMS.hp).toBe(20);
    expect(nextOp2.limbs.LEGS.hp).toBe(20);
    expect(nextOp2.limbs.HEAD.bleeding).toBe(false);
    expect(nextOp2.limbs.LEGS.fractured).toBe(true);

    // MIA op3 also returned injured without permadeath, kept outcome.xpKept (35)
    const nextOp3 = next.roster[3]!;
    expect(nextOp3.xp).toBe(35);
    expect(nextOp3.loadout.weapon).toBeNull();
    expect(nextOp3.limbs.THORAX.hp).toBe(25);

    // Extracted loot in stash with carrierOperatorId stripped and no colliding IDs
    const lootIntel = next.stash.find((i) => i.defId === 'val_intel_folder')!;
    expect(lootIntel.carrierOperatorId).toBeUndefined();
    const allIds = collectAllItemIds(next);
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it('never loses earned operator levels on KIA/MIA and restores wiped broke squads via EMERGENCY_GRANT', () => {
    let state = createInitialCampaign();
    state.credits = 0;
    state.stash = [];

    // Pre-promote op0 to Lv 3 (400 XP)
    state.roster[0]!.xp = 400;
    state.roster[0]!.level = 3;

    // Healthy armed squad with 0 credits is NOT soft-locked
    expect(isEmergencyGrantEligible(state)).toBe(false);

    // Total squad wipe
    const wipeSummary: RaidSummary = {
      raidId: 'raid_wipe',
      seed: state.raidSeed,
      reloadMode: state.reloadMode,
      turnsElapsed: 8,
      extractedOperatorCount: 0,
      kiaOperatorCount: 4,
      miaOperatorCount: 0,
      contractItemRecovered: false,
      contractCompleted: false,
      extractedLoot: [],
      extractedLootValueCredits: 0,
      creditDelta: 0,
      totalXpEarned: 120,
      totalXpKept: 30,
      bossKilled: false,
      powerActivated: false,
      operatorOutcomes: state.roster.map((op) => ({
        operatorId: op.id,
        name: op.name,
        role: op.role,
        status: 'KIA',
        kills: 0,
        xpEarned: 30,
        xpKept: 7,
        levelBefore: op.level,
        levelAfter: op.level,
        lostGearIds: op.loadout.weapon ? [op.loadout.weapon.id] : [],
      })),
    };

    state = applyRaidResult(state, wipeSummary);
    expect(state.roster[0]!.level).toBe(3);
    expect(state.roster[0]!.xp).toBe(407);
    expect(state.roster[0]!.limbs.THORAX.maxHp).toBe(BASE_OPERATOR_LIMBS.THORAX + getLevelBonuses(3).thoraxHpBonus);

    // Total wipe + 3000 credits + empty stash => still eligible (cannot afford heal + 4 weapons)
    expect(isEmergencyGrantEligible({ ...state, credits: 3000 })).toBe(true);

    // Total wipe + zero credits + empty stash => eligible for emergency grant
    expect(isEmergencyGrantEligible(state)).toBe(true);

    const granted = stepCampaign(state, { type: 'EMERGENCY_GRANT' });
    expect(granted.ok).toBe(true);
    state = granted.nextState;

    for (const op of state.roster) {
      expect(op.limbs.HEAD.hp).toBeGreaterThanOrEqual(Math.ceil(op.limbs.HEAD.maxHp * 0.6));
      expect(op.limbs.THORAX.hp).toBeGreaterThanOrEqual(Math.ceil(op.limbs.THORAX.maxHp * 0.6));
      expect(op.limbs.ARMS.hp).toBeGreaterThanOrEqual(Math.ceil(op.limbs.ARMS.maxHp * 0.6));
      expect(op.limbs.LEGS.hp).toBeGreaterThanOrEqual(Math.ceil(op.limbs.LEGS.maxHp * 0.6));
      expect(op.limbs.HEAD.bleeding).toBe(false);
      expect(op.limbs.ARMS.fractured).toBe(false);
      expect(op.limbs.LEGS.fractured).toBe(false);
      expect(op.loadout.weapon?.defId).toBe('wpn_mp5k');
      expect(op.loadout.rig?.defId).toBe('rig_scav_vest');
      expect(op.loadout.backpack?.defId).toBe('pack_sling');
      expect(op.loadout.meds.some((m) => m.defId === 'med_bandage')).toBe(true);
      expect(op.loadout.rigMags.length).toBe(2);
      for (const mag of op.loadout.rigMags) {
        expect(mag.defId).toBe('mag_mp5_24');
        expect(mag.loadedAmmoDefId).toBe('ammo_9x19_fmj');
        expect(mag.loadedCount).toBe(24);
      }
      expect(op.activeMagItemId).toBe(op.loadout.rigMags[0]!.id);
    }

    // No longer eligible immediately after grant
    expect(isEmergencyGrantEligible(state)).toBe(false);
  });
});

describe('equipable rigs/backpacks, v1 save migration, and Hideout mag unload/load', () => {
  it('updates capacities when swapping rigs/packs, spills excess rig items safely, and enforces rig slots', () => {
    let state = createInitialCampaign();
    const initialAmmo = countTotalAmmoByDefId(state);
    const rifleman = state.roster.find((op) => op.role === 'rifleman')!;

    const baseCapG = getOperatorMaxCarryCapacityG(rifleman.role, rifleman.level);
    expect(getOperatorMaxCarryCapacityG(rifleman.role, rifleman.level, rifleman.loadout)).toBe(
      baseCapG + 2000 + 6000
    );
    expect(getOperatorRigSpace(rifleman.loadout).maxSlots).toBe(14);
    expect(getBackpackCapacitySlots(rifleman.loadout)).toBe(14);

    // Unequipping rig spills excess items cleanly to stash with zero ammo loss.
    const unequipRig = stepCampaign(state, {
      type: 'UNEQUIP_ITEM',
      operatorId: rifleman.id,
      slot: 'rig',
    });
    expect(unequipRig.ok).toBe(true);
    state = unequipRig.nextState;
    const bareRfl = state.roster.find((op) => op.id === rifleman.id)!;
    expect(bareRfl.loadout.rig).toBeNull();
    expect(getOperatorRigSpace(bareRfl.loadout).maxSlots).toBe(4);
    expect(getOperatorRigSpace(bareRfl.loadout).usedSlots).toBeLessThanOrEqual(4);
    expect(countTotalAmmoByDefId(state)).toEqual(initialAmmo);

    // Moving extra bulky IFAK (2s) into a nearly-full pockets-only loadout must be rejected.
    while (getOperatorRigSpace(state.roster.find((op) => op.id === rifleman.id)!.loadout).freeSlots >= 2) {
      const stashIfak = state.stash.find((i) => i.defId === 'med_ifak');
      if (!stashIfak) break;
      const mv = stepCampaign(state, {
        type: 'MOVE_ITEM_TO_OPERATOR',
        operatorId: rifleman.id,
        itemId: stashIfak.id,
        bucket: 'meds',
      });
      expect(mv.ok).toBe(true);
      state = mv.nextState;
    }
    const extraIfak = state.stash.find((i) => i.defId === 'med_ifak')!;
    const overflowMove = stepCampaign(state, {
      type: 'MOVE_ITEM_TO_OPERATOR',
      operatorId: rifleman.id,
      itemId: extraIfak.id,
      bucket: 'meds',
    });
    expect(overflowMove.ok).toBe(false);

    // Equipping Assault Rig & Raid Pack raises slot and weight caps immediately.
    state.traderRep = 750;
    state = stepCampaign(state, { type: 'TRADER_BUY', offerId: 'offer_rig_assault' }).nextState;
    state = stepCampaign(state, { type: 'TRADER_BUY', offerId: 'offer_pack_raid' }).nextState;
    const assaultRig = state.stash.find((i) => i.defId === 'rig_assault')!;
    const raidPack = state.stash.find((i) => i.defId === 'pack_raid')!;
    state = stepCampaign(state, {
      type: 'EQUIP_ITEM',
      operatorId: rifleman.id,
      itemId: assaultRig.id,
      slot: 'rig',
    }).nextState;
    state = stepCampaign(state, {
      type: 'EQUIP_ITEM',
      operatorId: rifleman.id,
      itemId: raidPack.id,
      slot: 'backpack',
    }).nextState;
    const gearedRfl = state.roster.find((op) => op.id === rifleman.id)!;
    expect(getOperatorRigSpace(gearedRfl.loadout).maxSlots).toBe(20);
    expect(getBackpackCapacitySlots(gearedRfl.loadout)).toBe(22);
    expect(getOperatorMaxCarryCapacityG(gearedRfl.role, gearedRfl.level, gearedRfl.loadout)).toBe(
      baseCapG + 4000 + 12000
    );
  });

  it('upgrades v1 saves seamlessly via sanitizeCampaignState', () => {
    const v2 = createInitialCampaign();
    const v1 = JSON.parse(JSON.stringify(v2)) as CampaignState;
    v1.version = 1;
    v1.traderOffers = v1.traderOffers.filter((o) => o.category !== 'rig' && o.category !== 'backpack');
    for (const op of v1.roster) {
      const legacy = op.loadout as unknown as Record<string, unknown>;
      delete legacy.rig;
      delete legacy.backpack;
    }

    const migrated = sanitizeCampaignState(v1);
    expect(migrated.version).toBe(11);
    for (const op of migrated.roster) {
      expect(op.loadout.rig?.defId).toBe('rig_commando');
      expect(op.loadout.backpack?.defId).toBe('pack_daypack');
    }
    expect(migrated.traderOffers.some((o) => o.defId === 'rig_assault')).toBe(true);
    expect(migrated.traderOffers.some((o) => o.defId === 'pack_raid')).toBe(true);
  });

  it('unloads and loads chosen ammo grades in both operator rigs and stash while conserving rounds', () => {
    let state = createInitialCampaign();
    const initialTotals = countTotalAmmoByDefId(state);

    const rifleman = state.roster.find((op) => op.role === 'rifleman')!;
    const fmjMag = rifleman.loadout.rigMags[0]!;
    expect(fmjMag.loadedAmmoDefId).toBe('ammo_545_fmj');
    expect(fmjMag.loadedCount).toBe(30);

    // Reject loading AP into a loaded FMJ mag without unloading first.
    const badMix = stepCampaign(state, {
      type: 'LOAD_MAG',
      operatorId: rifleman.id,
      magItemId: fmjMag.id,
      ammoDefId: 'ammo_545_ap',
    });
    expect(badMix.ok).toBe(false);

    // Unload FMJ mag, then load AP rounds chosen by player.
    const unloaded = stepCampaign(state, {
      type: 'UNLOAD_MAG',
      operatorId: rifleman.id,
      magItemId: fmjMag.id,
    });
    expect(unloaded.ok).toBe(true);
    state = unloaded.nextState;
    expect(countTotalAmmoByDefId(state)).toEqual(initialTotals);
    expect(
      state.roster.find((op) => op.id === rifleman.id)!.loadout.rigMags[0]!.loadedCount
    ).toBe(0);

    const loadedAp = stepCampaign(state, {
      type: 'LOAD_MAG',
      operatorId: rifleman.id,
      magItemId: fmjMag.id,
      ammoDefId: 'ammo_545_ap',
    });
    expect(loadedAp.ok).toBe(true);
    state = loadedAp.nextState;
    const afterMag = state.roster.find((op) => op.id === rifleman.id)!.loadout.rigMags[0]!;
    expect(afterMag.loadedAmmoDefId).toBe('ammo_545_ap');
    expect(afterMag.loadedCount).toBe(30);
    expect(countTotalAmmoByDefId(state)).toEqual(initialTotals);

    // Also load and unload an empty magazine inside stash directly.
    const stashMag = state.stash.find((i) => i.defId === 'mag_ak74_30')!;
    const loadStash = stepCampaign(state, {
      type: 'LOAD_MAG',
      magItemId: stashMag.id,
      ammoDefId: 'ammo_545_ap',
      count: 15,
    });
    expect(loadStash.ok).toBe(true);
    state = loadStash.nextState;
    expect(state.stash.find((i) => i.id === stashMag.id)!.loadedCount).toBe(15);
    expect(state.stash.find((i) => i.id === stashMag.id)!.loadedAmmoDefId).toBe('ammo_545_ap');
    expect(countTotalAmmoByDefId(state)).toEqual(initialTotals);

    const unloadStash = stepCampaign(state, {
      type: 'UNLOAD_MAG',
      magItemId: stashMag.id,
    });
    expect(unloadStash.ok).toBe(true);
    state = unloadStash.nextState;
    expect(state.stash.find((i) => i.id === stashMag.id)!.loadedCount).toBe(0);
    expect(countTotalAmmoByDefId(state)).toEqual(initialTotals);
  });
});

describe('operator perks and v2 -> v3 save migration', () => {
  it('validates SELECT_PERK unlock levels, duplicate tiers, immediate HP and rig slot effects', () => {
    let state = createInitialCampaign();
    const op0Id = state.roster[0]!.id;

    // Lv 1 cannot pick any perk, and unknown perk IDs are rejected.
    expect(
      stepCampaign(state, { type: 'SELECT_PERK', operatorId: op0Id, perkId: 'perk_deadeye' }).ok
    ).toBe(false);
    expect(
      stepCampaign(state, {
        type: 'SELECT_PERK',
        operatorId: op0Id,
        perkId: 'perk_missing' as unknown as 'perk_deadeye',
      }).ok
    ).toBe(false);

    // Promote op0 to Lv 4 (650 XP -> Tiers 1, 2, 3 unlocked).
    state.roster[0]!.xp = 650;
    state.roster[0]!.level = 4;
    const baseLimbs = getOperatorLimbMaxHp(4);
    state.roster[0]!.limbs = {
      HEAD: { hp: baseLimbs.HEAD, maxHp: baseLimbs.HEAD, bleeding: false, fractured: false, blacked: false },
      THORAX: { hp: baseLimbs.THORAX, maxHp: baseLimbs.THORAX, bleeding: false, fractured: false, blacked: false },
      ARMS: { hp: baseLimbs.ARMS, maxHp: baseLimbs.ARMS, bleeding: false, fractured: false, blacked: false },
      LEGS: { hp: baseLimbs.LEGS, maxHp: baseLimbs.LEGS, bleeding: false, fractured: false, blacked: false },
    };
    const rigSlotsBefore = getOperatorRigSpace(
      state.roster[0]!.loadout,
      state.roster[0]!.perks
    ).maxSlots;

    // Pick Tier 1, duplicate Tier 1 rejected, Tier 2 (+2 rig slots), Tier 3 (+HP).
    const pick1 = stepCampaign(state, {
      type: 'SELECT_PERK',
      operatorId: op0Id,
      perkId: 'perk_tactical_stride',
    });
    expect(pick1.ok).toBe(true);
    state = pick1.nextState;

    expect(
      stepCampaign(state, { type: 'SELECT_PERK', operatorId: op0Id, perkId: 'perk_deadeye' }).ok
    ).toBe(false);
    // Tier 4 still locked at Lv 4.
    expect(
      stepCampaign(state, { type: 'SELECT_PERK', operatorId: op0Id, perkId: 'perk_quickdraw' }).ok
    ).toBe(false);

    const pick2 = stepCampaign(state, {
      type: 'SELECT_PERK',
      operatorId: op0Id,
      perkId: 'perk_sleight_of_hand',
    });
    expect(pick2.ok).toBe(true);
    state = pick2.nextState;

    const pick3 = stepCampaign(state, {
      type: 'SELECT_PERK',
      operatorId: op0Id,
      perkId: 'perk_iron_nerves',
    });
    expect(pick3.ok).toBe(true);
    state = pick3.nextState;

    const op0 = state.roster[0]!;
    expect(op0.perks).toEqual(['perk_tactical_stride', 'perk_sleight_of_hand', 'perk_iron_nerves']);
    expect(getOperatorRigSpace(op0.loadout, op0.perks).maxSlots).toBe(rigSlotsBefore + 2);
    expect(op0.limbs.HEAD.maxHp).toBe(baseLimbs.HEAD + 10);
    expect(op0.limbs.HEAD.hp).toBe(baseLimbs.HEAD + 10);
    expect(op0.limbs.THORAX.maxHp).toBe(baseLimbs.THORAX + 15);
    expect(op0.limbs.THORAX.hp).toBe(baseLimbs.THORAX + 15);
    expect(op0.limbs.ARMS.maxHp).toBe(baseLimbs.ARMS + 10);
    expect(op0.limbs.ARMS.hp).toBe(baseLimbs.ARMS + 10);
    expect(op0.limbs.LEGS.maxHp).toBe(baseLimbs.LEGS + 10);
    expect(op0.limbs.LEGS.hp).toBe(baseLimbs.LEGS + 10);

    // applyRaidResult preserves perks and upgraded maxHp for both EXTRACTED and KIA operators.
    state.roster[1]!.xp = 200;
    state.roster[1]!.level = 2;
    state.roster[1]!.perks = ['perk_deadeye'];
    const summary: RaidSummary = {
      raidId: 'raid_perks',
      seed: state.raidSeed,
      reloadMode: state.reloadMode,
      turnsElapsed: 4,
      extractedOperatorCount: 1,
      kiaOperatorCount: 1,
      miaOperatorCount: 2,
      contractItemRecovered: false,
      contractCompleted: false,
      extractedLoot: [],
      extractedLootValueCredits: 0,
      creditDelta: 0,
      totalXpEarned: 100,
      totalXpKept: 50,
      bossKilled: false,
      powerActivated: false,
      operatorOutcomes: state.roster.map((op, i) => ({
        operatorId: op.id,
        name: op.name,
        role: op.role,
        status: i === 0 ? 'EXTRACTED' : i === 1 ? 'KIA' : 'MIA',
        kills: 0,
        xpEarned: 25,
        xpKept: i === 0 ? 25 : 6,
        levelBefore: op.level,
        levelAfter: op.level,
        lostGearIds: [],
      })),
    };
    const after = applyRaidResult(state, summary, {
      returnedOperators: [
        { id: op0.id, limbs: op0.limbs, pendingRaidXp: 25 },
      ],
    });
    expect(after.roster[0]!.perks).toEqual([
      'perk_tactical_stride',
      'perk_sleight_of_hand',
      'perk_iron_nerves',
    ]);
    expect(after.roster[0]!.limbs.THORAX.maxHp).toBe(getOperatorLimbMaxHp(4, after.roster[0]!.perks).THORAX);
    expect(after.roster[1]!.perks).toEqual(['perk_deadeye']);
    expect(after.roster[1]!.limbs.THORAX.maxHp).toBe(getOperatorLimbMaxHp(2, ['perk_deadeye']).THORAX);
  });

  it('migrates legacy v2 saves with Lv 3 operators to v3 and upgrades Thorax maxHp', () => {
    const base = createInitialCampaign();
    const v2 = JSON.parse(JSON.stringify(base)) as CampaignState;
    v2.version = 2;
    const op0 = v2.roster[0]!;
    op0.xp = 400;
    op0.level = 3;
    op0.limbs.THORAX.maxHp = 91; // old Lv 3 Thorax (85 + 6)
    op0.limbs.THORAX.hp = 91;
    delete (op0 as unknown as Record<string, unknown>).perks;

    const migrated = sanitizeCampaignState(v2);
    expect(migrated.version).toBe(11);
    const migOp = migrated.roster[0]!;
    expect(migOp.level).toBe(3);
    expect(migOp.limbs.THORAX.maxHp).toBe(95); // new Lv 3 Thorax (85 + 10)
    expect(migOp.limbs.THORAX.hp).toBe(95);
    expect(migOp.perks).toEqual([]);
    expect(getUnspentPerkTiers(migOp.level, migOp.perks)).toEqual([1, 2]);
  });

  it('supports underbarrel attach/swap/detach, enforces rail variance, prices underbarrel mods, and migrates v3 saves to v4', () => {
    let state = createInitialCampaign();
    const rfl = state.roster.find((op) => op.role === 'rifleman')!;
    const ptm = state.roster.find((op) => op.role === 'pointman')!;
    const laser = state.stash.find((i) => i.defId === 'mod_laser_sight')!;
    const grip = state.stash.find((i) => i.defId === 'mod_foregrip')!;

    // Buy new weapons & mods to validate rail variance.
    state.traderRep = 750;
    state = stepCampaign(state, { type: 'TRADER_BUY', offerId: 'offer_wpn_mp9' }).nextState;
    state = stepCampaign(state, { type: 'TRADER_BUY', offerId: 'offer_wpn_an94' }).nextState;
    state = stepCampaign(state, { type: 'TRADER_BUY', offerId: 'offer_mod_choke' }).nextState;
    const mp9 = state.stash.find((i) => i.defId === 'wpn_mp9')!;
    const an94 = state.stash.find((i) => i.defId === 'wpn_an94')!;
    const choke = state.stash.find((i) => i.defId === 'mod_choke')!;
    const supp = state.stash.find((i) => i.defId === 'mod_suppressor')!;

    // Incompatible rail checks: choke on AK-74M, suppressor on AN-94, foregrip on MP9.
    expect(
      stepCampaign(state, { type: 'ATTACH_MOD', operatorId: rfl.id, modItemId: choke.id }).ok
    ).toBe(false);
    expect(
      stepCampaign(state, {
        type: 'ATTACH_MOD',
        operatorId: rfl.id,
        weaponItemId: an94.id,
        modItemId: supp.id,
      }).ok
    ).toBe(false);
    expect(
      stepCampaign(state, {
        type: 'ATTACH_MOD',
        operatorId: rfl.id,
        weaponItemId: mp9.id,
        modItemId: grip.id,
      }).ok
    ).toBe(false);

    // Choke attaches cleanly to Pointman's Saiga-12.
    expect(
      stepCampaign(state, { type: 'ATTACH_MOD', operatorId: ptm.id, modItemId: choke.id }).ok
    ).toBe(true);

    // Attach laser, swap to foregrip (laser returns to stash), verify resale price includes underbarrel, detach.
    const baseWeaponPrice = getItemSellPrice(rfl.loadout.weapon!);
    const gripSellPrice = getItemSellPrice(grip);
    const attached1 = stepCampaign(state, {
      type: 'ATTACH_MOD',
      operatorId: rfl.id,
      modItemId: laser.id,
    });
    expect(attached1.ok).toBe(true);
    state = attached1.nextState;
    expect(
      state.roster.find((op) => op.id === rfl.id)!.loadout.weapon!.attachedMods!.underbarrel!.id
    ).toBe(laser.id);

    const attached2 = stepCampaign(state, {
      type: 'ATTACH_MOD',
      operatorId: rfl.id,
      modItemId: grip.id,
    });
    expect(attached2.ok).toBe(true);
    state = attached2.nextState;
    expect(state.stash.some((i) => i.id === laser.id)).toBe(true);
    const moddedWeapon = state.roster.find((op) => op.id === rfl.id)!.loadout.weapon!;
    expect(moddedWeapon.attachedMods!.underbarrel!.id).toBe(grip.id);
    expect(getItemSellPrice(moddedWeapon)).toBe(baseWeaponPrice + gripSellPrice);

    const detached = stepCampaign(state, {
      type: 'DETACH_MOD',
      operatorId: rfl.id,
      slot: 'underbarrel',
    });
    expect(detached.ok).toBe(true);
    expect(detached.nextState.stash.some((i) => i.id === grip.id)).toBe(true);

    // Migrate legacy v3 save -> v4 auto-merges all new weapon, magazine, and mod offers.
    const v3 = JSON.parse(JSON.stringify(createInitialCampaign())) as CampaignState;
    v3.version = 3;
    v3.traderOffers = v3.traderOffers.filter(
      (o) =>
        o.defId !== 'wpn_mp9' &&
        o.defId !== 'wpn_an94' &&
        o.defId !== 'wpn_mk14_ebr' &&
        o.defId !== 'wpn_aa12' &&
        o.defId !== 'mod_foregrip' &&
        o.defId !== 'mod_scope_8x' &&
        o.defId !== 'mod_choke'
    );
    const migrated = sanitizeCampaignState(v3);
    expect(migrated.version).toBe(11);
    for (const offerId of [
      'offer_wpn_mp9',
      'offer_wpn_an94',
      'offer_wpn_mk14_ebr',
      'offer_wpn_aa12',
      'offer_mod_foregrip',
      'offer_mod_scope_8x',
      'offer_mod_choke',
    ]) {
      expect(migrated.traderOffers.some((o) => o.id === offerId)).toBe(true);
    }
  });
});

describe('magazines as weapon attachments', () => {
  it('seats and ejects interchangeable magazines in magazines mode with lossless ammo conservation and rejects EBR/Vityaz cross-fit', () => {
    let state = createInitialCampaign();
    const rfl = state.roster.find((op) => op.role === 'rifleman')!;
    const mrk = state.roster.find((op) => op.role === 'marksman')!;
    const ptm = state.roster.find((op) => op.role === 'pointman')!;
    const mag45 = createItemInstance('mag_an94_45', state.nextItemSeq++);
    const magRfb = createItemInstance('mag_rfb_15', state.nextItemSeq++, {
      loadedAmmoDefId: 'ammo_762_ap',
      loadedCount: 15,
    });
    const magEbr = createItemInstance('mag_mk14_20', state.nextItemSeq++);
    const magPp19 = createItemInstance('mag_pp19_30', state.nextItemSeq++);
    state.stash.push(mag45, magRfb, magEbr, magPp19);
    const totalsBefore = countTotalAmmoByDefId(state);

    // Seat AN-94 45rd mag onto AK-74M from stash.
    const fitted = stepCampaign(state, {
      type: 'ATTACH_MOD',
      operatorId: rfl.id,
      modItemId: mag45.id,
    });
    expect(fitted.ok).toBe(true);
    state = fitted.nextState;
    expect(countTotalAmmoByDefId(state)).toEqual(totalsBefore);
    const rflMags = state.roster.find((op) => op.id === rfl.id)!;
    expect(rflMags.loadout.weapon!.attachedMods?.magazine).toBeUndefined();
    expect(rflMags.activeMagItemId).toBe(mag45.id);
    expect(rflMags.loadout.rigMags.some((m) => m.id === mag45.id)).toBe(true);

    // Insert RFB 15rd mag into SR-25 from stash; reject EBR & Vityaz cross-fits.
    const mrkTotals = countTotalAmmoByDefId(state);
    expect(
      stepCampaign(state, { type: 'ATTACH_MOD', operatorId: mrk.id, modItemId: magEbr.id }).ok
    ).toBe(false);
    expect(
      stepCampaign(state, { type: 'ATTACH_MOD', operatorId: ptm.id, modItemId: magPp19.id }).ok
    ).toBe(false);
    const insertRfb = stepCampaign(state, {
      type: 'ATTACH_MOD',
      operatorId: mrk.id,
      modItemId: magRfb.id,
    });
    expect(insertRfb.ok).toBe(true);
    state = insertRfb.nextState;
    expect(countTotalAmmoByDefId(state)).toEqual(mrkTotals);
    const mrkAfterInsert = state.roster.find((op) => op.id === mrk.id)!;
    expect(mrkAfterInsert.activeMagItemId).toBe(magRfb.id);
    expect(mrkAfterInsert.activeAmmoDefId).toBe('ammo_762_ap');

    // Eject active mag via DETACH_MOD -> moves to stash and promotes next compatible mag.
    const ejected = stepCampaign(state, {
      type: 'DETACH_MOD',
      operatorId: mrk.id,
      slot: 'magazine',
    });
    expect(ejected.ok).toBe(true);
    state = ejected.nextState;
    expect(state.stash.some((i) => i.id === magRfb.id)).toBe(true);
    expect(countTotalAmmoByDefId(state)).toEqual(mrkTotals);
    const mrkAfterEject = state.roster.find((op) => op.id === mrk.id)!;
    expect(mrkAfterEject.activeMagItemId).toBeDefined();
    expect(mrkAfterEject.activeMagItemId).not.toBe(magRfb.id);
  });
});

describe('Track 1: armor repair, throwables, zones, contracts, and v5 migration', () => {
  it('computes armor repair rates and repairs stash, single operator, and full squad with guards', () => {
    expect(getArmorRepairRatePerPoint(2)).toBe(12);
    expect(getArmorRepairRatePerPoint(3)).toBe(22);
    expect(getArmorRepairRatePerPoint(4)).toBe(35);

    let state = createInitialCampaign();
    const op0 = state.roster[0]!;
    const op1 = state.roster[1]!;

    // Full-durability armor costs 0 and rejects repair
    expect(getArmorRepairCost(op0.loadout.vest)).toBe(0);
    expect(
      stepCampaign(state, { type: 'REPAIR_ARMOR', itemId: op0.loadout.vest!.id }).ok
    ).toBe(false);

    // Non-armor item rejected
    expect(
      stepCampaign(state, { type: 'REPAIR_ARMOR', itemId: op0.loadout.weapon!.id }).ok
    ).toBe(false);

    // Damage op0 vest (C2, -10 dur = 120), op1 helmet (C2, -5 dur = 60), and stash vest (C2, -20 dur = 240)
    const vestMax = op0.loadout.vest!.maxDurability ?? 45;
    op0.loadout.vest!.durability = vestMax - 10;
    const helmMax = op1.loadout.helmet!.maxDurability ?? 35;
    op1.loadout.helmet!.durability = helmMax - 5;
    const stashVest = state.stash.find((i) => i.defId === 'arm_c2_light')!;
    const stashVestMax = stashVest.maxDurability ?? 45;
    stashVest.durability = stashVestMax - 20;

    expect(getArmorRepairCost(op0.loadout.vest)).toBe(120);
    expect(getOperatorArmorRepairCost(op0)).toBe(120);
    expect(getOperatorArmorRepairCost(op1)).toBe(60);
    expect(getSquadArmorRepairCost(state)).toBe(120 + 60);

    // Insufficient credits guard
    const broke = JSON.parse(JSON.stringify(state)) as CampaignState;
    broke.credits = 10;
    expect(stepCampaign(broke, { type: 'REPAIR_ARMOR', fullSquad: true }).ok).toBe(false);

    // Repair single stash item
    const credits0 = state.credits;
    const repStash = stepCampaign(state, { type: 'REPAIR_ARMOR', itemId: stashVest.id });
    expect(repStash.ok).toBe(true);
    expect(repStash.nextState.credits).toBe(credits0 - 240);
    expect(repStash.nextState.stash.find((i) => i.id === stashVest.id)!.durability).toBe(stashVestMax);
    state = repStash.nextState;

    // Repair single operator
    const repOp0 = stepCampaign(state, { type: 'REPAIR_ARMOR', operatorId: op0.id });
    expect(repOp0.ok).toBe(true);
    expect(repOp0.nextState.credits).toBe(credits0 - 240 - 120);
    expect(repOp0.nextState.roster[0]!.loadout.vest!.durability).toBe(vestMax);
    state = repOp0.nextState;

    // Repair remaining damaged armor via fullSquad
    const repAll = stepCampaign(state, { type: 'REPAIR_ARMOR', fullSquad: true });
    expect(repAll.ok).toBe(true);
    expect(repAll.nextState.credits).toBe(credits0 - 240 - 120 - 60);
    expect(getSquadArmorRepairCost(repAll.nextState)).toBe(0);
    expect(repAll.nextState.roster[1]!.loadout.helmet!.durability).toBe(helmMax);
  });

  it('switches raid zones via SET_RAID_ZONE and transfers throwables stash <-> rig', () => {
    let state = createInitialCampaign();
    expect(state.selectedZoneId).toBe('depot');

    const toClinic = stepCampaign(state, { type: 'SET_RAID_ZONE', zoneId: 'clinic' });
    expect(toClinic.ok).toBe(true);
    expect(toClinic.nextState.selectedZoneId).toBe('clinic');

    const badZone = stepCampaign(toClinic.nextState, {
      type: 'SET_RAID_ZONE',
      zoneId: 'invalid_zone' as 'depot',
    });
    expect(badZone.ok).toBe(false);

    // Move a stash grenade into Marksman's rig, then back to stash
    state = toClinic.nextState;
    const mrk = state.roster[2]!;
    const stashGren = state.stash.find((i) => i.defId === 'gren_frag_rgo')!;
    const mrkGrenBefore = (mrk.loadout.throwables ?? []).length;

    const toRig = stepCampaign(state, {
      type: 'MOVE_ITEM_TO_OPERATOR',
      operatorId: mrk.id,
      itemId: stashGren.id,
      bucket: 'throwables',
    });
    expect(toRig.ok).toBe(true);
    state = toRig.nextState;
    expect(state.roster[2]!.loadout.throwables!.length).toBe(mrkGrenBefore + 1);
    expect(state.stash.some((i) => i.id === stashGren.id)).toBe(false);

    const toStash = stepCampaign(state, {
      type: 'MOVE_ITEM_TO_STASH',
      operatorId: mrk.id,
      itemId: stashGren.id,
      bucket: 'throwables',
    });
    expect(toStash.ok).toBe(true);
    expect(toStash.nextState.roster[2]!.loadout.throwables!.length).toBe(mrkGrenBefore);
    expect(toStash.nextState.stash.some((i) => i.id === stashGren.id)).toBe(true);
  });

  it('rotates 6 contract types deterministically and evaluates completion accurately', () => {
    const c1 = createInitialContract(1);
    const c2 = createInitialContract(2);
    const c3 = createInitialContract(3);
    const c4 = createInitialContract(4);
    const c5 = createInitialContract(5);
    const c6 = createInitialContract(6);
    const c7 = createInitialContract(7);

    expect(c1.objectiveKind).toBe('recover_item');
    expect(c1.zoneId).toBe('depot');
    expect(c2.objectiveKind).toBe('eliminate_boss');
    expect(c3.objectiveKind).toBe('recover_item');
    expect(c3.zoneId).toBe('clinic');
    expect(c3.targetItemDefId).toBe('val_bio_sample');
    expect(c4.objectiveKind).toBe('eliminate_enemies');
    expect(c4.targetCount).toBe(5);
    expect(c5.objectiveKind).toBe('power_extract');
    expect(c6.objectiveKind).toBe('recover_item');
    expect(c6.zoneId).toBe('bunker');
    expect(c6.targetItemDefId).toBe('val_encrypted_drive');
    expect(c7.objectiveKind).toBe(c1.objectiveKind);
    expect(c7.zoneId).toBe(c1.zoneId);

    const baseSummary: RaidSummary = {
      raidId: 'raid_1',
      seed: 'FLATOV-TEST',
      zoneId: 'depot',
      reloadMode: 'magazines',
      turnsElapsed: 6,
      extractedOperatorCount: 4,
      kiaOperatorCount: 0,
      miaOperatorCount: 0,
      contractItemRecovered: false,
      contractCompleted: false,
      extractedLoot: [],
      extractedLootValueCredits: 0,
      creditDelta: 0,
      totalXpEarned: 0,
      totalXpKept: 0,
      bossKilled: false,
      powerActivated: false,
      operatorOutcomes: [
        {
          operatorId: 'op_pointman',
          name: 'Vanguard',
          role: 'pointman',
          status: 'EXTRACTED',
          kills: 3,
          xpEarned: 100,
          xpKept: 100,
          levelBefore: 1,
          levelAfter: 1,
          lostGearIds: [],
        },
        {
          operatorId: 'op_rifleman',
          name: 'Vector',
          role: 'rifleman',
          status: 'EXTRACTED',
          kills: 2,
          xpEarned: 100,
          xpKept: 100,
          levelBefore: 1,
          levelAfter: 1,
          lostGearIds: [],
        },
      ],
    };

    expect(evaluateContractCompletion(c1, baseSummary)).toBe(false);
    expect(
      evaluateContractCompletion(c1, {
        ...baseSummary,
        extractedLoot: [createItemInstance('val_intel_folder', 1)],
      })
    ).toBe(true);
    expect(evaluateContractCompletion(c2, baseSummary)).toBe(false);
    expect(evaluateContractCompletion(c2, { ...baseSummary, bossKilled: true })).toBe(true);
    expect(
      evaluateContractCompletion(c3, {
        ...baseSummary,
        zoneId: 'clinic',
        extractedLoot: [createItemInstance('val_bio_sample', 2)],
      })
    ).toBe(true);
    expect(evaluateContractCompletion(c4, baseSummary)).toBe(true);
    expect(
      evaluateContractCompletion(c4, {
        ...baseSummary,
        extractedOperatorCount: 0,
      })
    ).toBe(false);
    expect(evaluateContractCompletion(c5, baseSummary)).toBe(false);
    expect(evaluateContractCompletion(c5, { ...baseSummary, powerActivated: true })).toBe(true);
    expect(
      evaluateContractCompletion(c6, {
        ...baseSummary,
        zoneId: 'bunker',
        extractedLoot: [createItemInstance('val_encrypted_drive', 3)],
      })
    ).toBe(true);
  });

  it('migrates v4 saves to v7 with default zone, throwables arrays, and throwable trader offers', () => {
    const v4 = JSON.parse(JSON.stringify(createInitialCampaign())) as CampaignState;
    v4.version = 4;
    delete v4.selectedZoneId;
    v4.traderOffers = v4.traderOffers.filter((o) => o.category !== 'throwable');
    for (const op of v4.roster) {
      delete (op.loadout as unknown as Record<string, unknown>).throwables;
    }

    const migrated = sanitizeCampaignState(v4);
    expect(migrated.version).toBe(11);
    expect(migrated.selectedZoneId).toBe('depot');
    for (const op of migrated.roster) {
      expect(Array.isArray(op.loadout.throwables)).toBe(true);
    }
    for (const tDef of THROWABLE_DEFS) {
      expect(migrated.traderOffers.some((o) => o.defId === tDef.id)).toBe(true);
    }
  });

  it('migrates v6 saves to v7 with key arrays/offers, supports bunker zone selection, key moves, and charge-scaled sell prices', () => {
    const base = createInitialCampaign('FLATOV-M1B-CAMP');
    const v6 = JSON.parse(JSON.stringify(base)) as CampaignState;
    v6.version = 6;
    v6.traderOffers = v6.traderOffers.filter((o) => o.category !== 'key');
    for (const op of v6.roster) {
      delete (op.loadout as unknown as Record<string, unknown>).keys;
    }

    const migrated = sanitizeCampaignState(v6);
    expect(migrated.version).toBe(11);
    for (const op of migrated.roster) {
      expect(Array.isArray(op.loadout.keys)).toBe(true);
    }
    for (const kDef of KEY_DEFS) {
      expect(migrated.traderOffers.some((o) => o.defId === kDef.id)).toBe(true);
    }

    // SET_RAID_ZONE accepts 'bunker'
    const zoneRes = stepCampaign(migrated, { type: 'SET_RAID_ZONE', zoneId: 'bunker' });
    expect(zoneRes.ok).toBe(true);
    expect(zoneRes.nextState.selectedZoneId).toBe('bunker');

    // Starter stash includes key_depot_vault; move to operator rig and back to stash
    const starterKey = zoneRes.nextState.stash.find((i) => i.defId === 'key_depot_vault');
    expect(starterKey).toBeDefined();
    const op = zoneRes.nextState.roster[0]!;
    const toOp = stepCampaign(zoneRes.nextState, {
      type: 'MOVE_ITEM_TO_OPERATOR',
      operatorId: op.id,
      itemId: starterKey!.id,
      bucket: 'keys',
    });
    expect(toOp.ok).toBe(true);
    expect(toOp.nextState.roster[0]!.loadout.keys!.some((k) => k.id === starterKey!.id)).toBe(true);

    const toStash = stepCampaign(toOp.nextState, {
      type: 'MOVE_ITEM_TO_STASH',
      operatorId: op.id,
      itemId: starterKey!.id,
      bucket: 'keys',
    });
    expect(toStash.ok).toBe(true);
    expect(toStash.nextState.stash.some((k) => k.id === starterKey!.id)).toBe(true);

    // Charge-scaled sell price
    const fullKey = createItemInstance('key_bunker_armory', 901, { charges: 3 });
    const wornKey = createItemInstance('key_bunker_armory', 902, { charges: 1 });
    expect(getItemSellPrice(fullKey)).toBeGreaterThan(getItemSellPrice(wornKey));
    expect(getItemSellPrice(wornKey)).toBeGreaterThan(0);
  });
});

describe('Milestone 1C: Hideout upgrades, loyalty levels, crafting, multi-contracts, and insurance', () => {
  it('migrates v7 saves to v8 with hideout state, traderRep, 3-contract board, and offer loyalty levels', () => {
    const base = createInitialCampaign('FLATOV-M1C-MIG');
    const v7 = JSON.parse(JSON.stringify(base)) as CampaignState;
    v7.version = 7;
    delete v7.hideout;
    delete v7.traderRep;
    delete v7.contracts;
    delete v7.nextContractSeq;
    for (const offer of v7.traderOffers) {
      delete offer.requiredLoyaltyLevel;
    }

    const migrated = sanitizeCampaignState(v7);
    expect(migrated.version).toBe(11);
    expect(migrated.hideout).toEqual({
      medstation: 0,
      workbench: 0,
      intel_center: 0,
      locker: 0,
    });
    expect(migrated.traderRep).toBe(0);
    expect(migrated.contracts).toHaveLength(3);
    expect(migrated.traderOffers.every((o) => o.requiredLoyaltyLevel !== undefined)).toBe(true);
  });

  it('supports full-credit and salvage-discounted Hideout upgrades and applies discounts/bonuses', () => {
    let state = createInitialCampaign('FLATOV-M1C-UPG');
    state.credits = 100000;
    const bolts = createItemInstance('val_bolts', state.nextItemSeq++);
    state.stash.push(bolts);

    // Upgrade Workbench Lv1 with salvage discount (consumes val_bolts)
    const wbQuote = getHideoutUpgradeQuote(state, 'workbench');
    expect(wbQuote.hasSalvageInStash).toBe(true);
    expect(wbQuote.discountedCredits).toBe(wbQuote.baseCredits - wbQuote.salvageDiscountCredits);
    const wbRes = stepCampaign(state, {
      type: 'UPGRADE_HIDEOUT',
      stationId: 'workbench',
      useSalvage: true,
    });
    expect(wbRes.ok).toBe(true);
    expect(wbRes.nextState.hideout?.workbench).toBe(1);
    expect(wbRes.nextState.credits).toBe(state.credits - wbQuote.discountedCredits);
    expect(wbRes.nextState.stash.some((i) => i.id === bolts.id)).toBe(false);
    state = wbRes.nextState;

    // Upgrade Medstation, Intel Center, and Locker at full credits
    const medRes = stepCampaign(state, { type: 'UPGRADE_HIDEOUT', stationId: 'medstation' });
    expect(medRes.ok).toBe(true);
    state = medRes.nextState;
    const intelRes = stepCampaign(state, { type: 'UPGRADE_HIDEOUT', stationId: 'intel_center' });
    expect(intelRes.ok).toBe(true);
    state = intelRes.nextState;
    const lockerRes = stepCampaign(state, { type: 'UPGRADE_HIDEOUT', stationId: 'locker' });
    expect(lockerRes.ok).toBe(true);
    state = lockerRes.nextState;

    const mods = getHideoutModifiers(state.hideout);
    expect(mods.clinicDiscountBp).toBe(2000);
    expect(mods.repairDiscountBp).toBe(2000);
    expect(mods.contractCreditBonusBp).toBe(1500);
    expect(mods.sellRatioBp).toBe(6500);
    expect(mods.extractedXpBonusBp).toBe(1000);

    // Verify Clinic, Armor Repair, and Trader Sell reflect active hideout bonuses
    const op = state.roster[0]!;
    op.limbs.THORAX.hp -= 20;
    const baseHeal = getClinicHealCost(op);
    const discHeal = getClinicHealCost(op, state.hideout);
    expect(discHeal).toBeLessThan(baseHeal);

    op.loadout.vest!.durability = 20;
    const baseRepair = getArmorRepairCost(op.loadout.vest);
    const discRepair = getArmorRepairCost(op.loadout.vest, state.hideout);
    expect(discRepair).toBeLessThan(baseRepair);

    const wpn = createItemInstance('wpn_ak74m', state.nextItemSeq++);
    expect(getItemSellPrice(wpn, state.hideout)).toBeGreaterThan(getItemSellPrice(wpn));
  });

  it('enforces Workbench level gating and crafts AP ammo/grenades/IFAK from stash inputs', () => {
    let state = createInitialCampaign('FLATOV-M1C-CRAFT');
    state.credits = 50000;
    expect(stepCampaign(state, { type: 'CRAFT_ITEM', recipeId: 'craft_9x19_ap' }).ok).toBe(false);

    state = stepCampaign(state, { type: 'UPGRADE_HIDEOUT', stationId: 'workbench' }).nextState;
    const fmjBefore = state.stash
      .filter((i) => i.defId === 'ammo_9x19_fmj')
      .reduce((s, i) => s + (i.quantity ?? 0), 0);
    const apBefore = state.stash
      .filter((i) => i.defId === 'ammo_9x19_ap')
      .reduce((s, i) => s + (i.quantity ?? 0), 0);

    const craftAp = stepCampaign(state, { type: 'CRAFT_ITEM', recipeId: 'craft_9x19_ap' });
    expect(craftAp.ok).toBe(true);
    const fmjAfter = craftAp.nextState.stash
      .filter((i) => i.defId === 'ammo_9x19_fmj')
      .reduce((s, i) => s + (i.quantity ?? 0), 0);
    const apAfter = craftAp.nextState.stash
      .filter((i) => i.defId === 'ammo_9x19_ap')
      .reduce((s, i) => s + (i.quantity ?? 0), 0);
    expect(fmjAfter).toBe(fmjBefore - 24);
    expect(apAfter).toBe(apBefore + 24);

    // Lv 2 & Lv 3 recipes locked at Lv 1
    expect(stepCampaign(craftAp.nextState, { type: 'CRAFT_ITEM', recipeId: 'craft_frag' }).ok).toBe(false);
    expect(stepCampaign(craftAp.nextState, { type: 'CRAFT_ITEM', recipeId: 'craft_ifak' }).ok).toBe(false);

    // Upgrade to Lv 3 and craft IFAK
    state = stepCampaign(craftAp.nextState, { type: 'UPGRADE_HIDEOUT', stationId: 'workbench' }).nextState;
    state = stepCampaign(state, { type: 'UPGRADE_HIDEOUT', stationId: 'workbench' }).nextState;
    const ifakBefore = state.stash.filter((i) => i.defId === 'med_ifak').length;
    const craftIfak = stepCampaign(state, { type: 'CRAFT_ITEM', recipeId: 'craft_ifak' });
    expect(craftIfak.ok).toBe(true);
    expect(craftIfak.nextState.stash.filter((i) => i.defId === 'med_ifak').length).toBe(ifakBefore + 1);
  });

  it('enforces Trader Loyalty Level gating at LL1/LL2/LL3', () => {
    let state = createInitialCampaign('FLATOV-M1C-LL');
    state.credits = 50000;
    expect(getTraderLoyaltyLevel(state.traderRep)).toBe(1);
    expect(stepCampaign(state, { type: 'TRADER_BUY', offerId: 'offer_wpn_mp5k' }).ok).toBe(true);
    expect(stepCampaign(state, { type: 'TRADER_BUY', offerId: 'offer_wpn_an94' }).ok).toBe(false);
    expect(stepCampaign(state, { type: 'TRADER_BUY', offerId: 'offer_wpn_mk14_ebr' }).ok).toBe(false);

    state.traderRep = 250;
    expect(getTraderLoyaltyLevel(state.traderRep)).toBe(2);
    expect(stepCampaign(state, { type: 'TRADER_BUY', offerId: 'offer_wpn_an94' }).ok).toBe(true);
    expect(stepCampaign(state, { type: 'TRADER_BUY', offerId: 'offer_wpn_mk14_ebr' }).ok).toBe(false);

    state.traderRep = 600;
    expect(getTraderLoyaltyLevel(state.traderRep)).toBe(3);
    expect(stepCampaign(state, { type: 'TRADER_BUY', offerId: 'offer_wpn_mk14_ebr' }).ok).toBe(true);
  });

  it('completes multiple contracts simultaneously in one raid and applies Medstation recovery, XP bonus, and insurance', () => {
    let state = createInitialCampaign('FLATOV-M1C-BOARD');
    state.credits = 50000;
    // Upgrade Medstation Lv1 (+15% HP recovery, cures bleeds) & Locker Lv1 (+10% XP)
    state = stepCampaign(state, { type: 'UPGRADE_HIDEOUT', stationId: 'medstation' }).nextState;
    state = stepCampaign(state, { type: 'UPGRADE_HIDEOUT', stationId: 'locker' }).nextState;

    const op0 = state.roster[0]!;
    const op1 = state.roster[1]!;
    const insItem = op1.loadout.weapon!;
    const insCost = getItemInsuranceCost(insItem, state.hideout);
    expect(insCost).toBeGreaterThan(0);
    const insOp1 = stepCampaign(state, { type: 'INSURE_ITEM', operatorId: op1.id, slot: 'weapon' });
    expect(insOp1.ok).toBe(true);
    state = insOp1.nextState;
    expect(getItemInsuranceCost(state.roster[1]!.loadout.weapon, state.hideout)).toBe(0);

    // Ensure op0 has an uninsured kit we can bulk-insure with INSURE_SQUAD
    const op0Fee = getOperatorInsuranceCost(state.roster[0]!, state.hideout);
    expect(op0Fee).toBeGreaterThan(0);
    const insSquad = stepCampaign(state, { type: 'INSURE_SQUAD', operatorId: op0.id });
    expect(insSquad.ok).toBe(true);
    state = insSquad.nextState;
    expect(getOperatorInsuranceCost(state.roster[0]!, state.hideout)).toBe(0);

    const intel = createItemInstance('val_intel_folder', state.nextItemSeq++);
    const returnedOp0 = JSON.parse(JSON.stringify(state.roster[0]!));
    returnedOp0.limbs.THORAX.hp = 45;
    returnedOp0.limbs.ARMS.bleeding = true;
    returnedOp0.pendingRaidXp = 100;

    // Initial board: contract_1 (Depot intel), contract_2 (eliminate boss), contract_3 (Clinic bio-sample)
    const summary: RaidSummary = {
      raidId: 'raid_m1c',
      seed: state.raidSeed,
      zoneId: 'depot',
      reloadMode: 'magazines',
      turnsElapsed: 10,
      extractedOperatorCount: 1,
      kiaOperatorCount: 1,
      miaOperatorCount: 0,
      contractItemRecovered: true,
      contractCompleted: true,
      extractedLoot: [intel],
      extractedLootValueCredits: 3000,
      creditDelta: 0,
      totalXpEarned: 100,
      totalXpKept: 100,
      bossKilled: true,
      powerActivated: false,
      operatorOutcomes: [
        {
          operatorId: op0.id,
          name: op0.name,
          role: op0.role,
          status: 'EXTRACTED',
          kills: 3,
          xpEarned: 100,
          xpKept: 100,
          levelBefore: 1,
          levelAfter: 1,
          lostGearIds: [],
        },
        {
          operatorId: op1.id,
          name: op1.name,
          role: op1.role,
          status: 'KIA',
          kills: 0,
          xpEarned: 0,
          xpKept: 0,
          levelBefore: 1,
          levelAfter: 1,
          lostGearIds: [insItem.id],
        },
      ],
    };

    const resolved = applyRaidResult(state, summary, { returnedOperators: [returnedOp0] });
    // Both contract_1 and contract_2 complete simultaneously!
    expect(resolved.contracts![0]!.completed).toBe(true);
    expect(resolved.contracts![1]!.completed).toBe(true);
    expect(resolved.contracts![2]!.completed).toBe(false);
    // Trader rep gained on Depot extraction (+25)
    expect(resolved.traderRep).toBe(25);
    // Locker Lv1 gives +10% XP (100 -> 110)
    expect(resolved.roster[0]!.xp).toBe(110);
    // Medstation Lv1 heals Thorax HP passively & clears bleed
    expect(resolved.roster[0]!.limbs.THORAX.hp).toBeGreaterThan(45);
    expect(resolved.roster[0]!.limbs.ARMS.bleeding).toBe(false);
    // Insured weapon from KIA op1 returned to stash without insured flag
    const recoveredWpn = resolved.stash.find((i) => i.id === insItem.id);
    expect(recoveredWpn).toBeDefined();
    expect(recoveredWpn!.insured).toBeUndefined();
    // Extracted insured weapon on op0 stays insured
    expect(resolved.roster[0]!.loadout.weapon!.insured).toBe(true);

    // Claim contract_2 directly — only slot 1 gets replaced, contract_1 stays completed!
    const claimedC2 = stepCampaign(resolved, { type: 'CLAIM_CONTRACT', contractId: 'contract_2' });
    expect(claimedC2.ok).toBe(true);
    expect(claimedC2.nextState.contracts![0]!.id).toBe('contract_1');
    expect(claimedC2.nextState.contracts![0]!.completed).toBe(true);
    expect(claimedC2.nextState.contracts![1]!.id).not.toBe('contract_2');
    expect(claimedC2.nextState.contracts![1]!.completed).toBe(false);
    expect(claimedC2.nextState.contracts![2]!.id).toBe('contract_3');
  });
});
