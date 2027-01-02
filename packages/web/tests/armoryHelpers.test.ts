import { describe, expect, it } from 'vitest';
import { createInitialCampaign, createItemInstance } from '@flatov/sim';
import type { ItemInstance } from '@flatov/sim';
import {
  getCategoryTag,
  getCompactItemSummary,
  getOperatorHealthPct,
  groupStashItems,
  matchesArmoryStashFilter,
} from '../src/ui/hideout/armoryHelpers';

describe('armoryHelpers', () => {
  it('groups identical stash items while separating modded weapons, damaged armor, and differently loaded mags', () => {
    const vest1: ItemInstance = createItemInstance('arm_c2_light', 1);
    const vest2: ItemInstance = createItemInstance('arm_c2_light', 2);
    const vestDamaged: ItemInstance = createItemInstance('arm_c2_light', 3, { durability: 25 });
    const magEmpty1: ItemInstance = createItemInstance('mag_ak74_30', 4, { loadedCount: 0 });
    const magEmpty2: ItemInstance = createItemInstance('mag_ak74_30', 5, { loadedCount: 0 });
    const magFmj: ItemInstance = createItemInstance('mag_ak74_30', 6, {
      loadedAmmoDefId: 'ammo_545_fmj',
      loadedCount: 30,
    });
    const magAp: ItemInstance = createItemInstance('mag_ak74_30', 7, {
      loadedAmmoDefId: 'ammo_545_ap',
      loadedCount: 30,
    });
    const akBare: ItemInstance = createItemInstance('wpn_ak74m', 8);
    const akOptic: ItemInstance = createItemInstance('wpn_ak74m', 9, {
      attachedMods: { optic: createItemInstance('mod_red_dot', 10) },
    });

    const groups = groupStashItems([
      vest1,
      vest2,
      vestDamaged,
      magEmpty1,
      magEmpty2,
      magFmj,
      magAp,
      akBare,
      akOptic,
    ]);

    expect(groups.length).toBe(7);
    expect(groups[0]?.count).toBe(2);
    expect(groups[0]?.representative.id).toBe(vest1.id);
    expect(groups[1]?.count).toBe(1);
    expect(groups[1]?.representative.id).toBe(vestDamaged.id);
    expect(groups[2]?.count).toBe(2);
    expect(groups[3]?.representative.id).toBe(magFmj.id);
    expect(groups[4]?.representative.id).toBe(magAp.id);
    expect(groups[5]?.representative.id).toBe(akBare.id);
    expect(groups[6]?.representative.id).toBe(akOptic.id);
  });

  it('filters interchangeable magazines and mods strictly by selected operator weapon slot', () => {
    const campaign = createInitialCampaign('FLATOV-ARMORY-TEST');
    const ptm = campaign.roster.find((op) => op.role === 'pointman')!;
    const rfl = campaign.roster.find((op) => op.role === 'rifleman')!;
    const mrk = campaign.roster.find((op) => op.role === 'marksman')!;
    const med = campaign.roster.find((op) => op.role === 'medic')!;

    const mag20 = createItemInstance('mag_aks74u_20', 100);
    const mag30 = createItemInstance('mag_ak74_30', 101);
    const mag45 = createItemInstance('mag_an94_45', 102);
    const magSr10 = createItemInstance('mag_sr25_10', 103);
    const magRfb15 = createItemInstance('mag_rfb_15', 104);
    const magEbr20 = createItemInstance('mag_mk14_20', 105);
    const magMp5 = createItemInstance('mag_mp5_24', 106);
    const magMp9 = createItemInstance('mag_mp9_30', 107);
    const magPp19 = createItemInstance('mag_pp19_30', 108);
    const choke = createItemInstance('mod_choke', 109);
    const suppressor = createItemInstance('mod_suppressor', 110);
    const optic = createItemInstance('mod_red_dot', 111);
    const grip = createItemInstance('mod_foregrip', 112);

    const magFilter = { kind: 'modSlot' as const, modSlot: 'magazine' as const, label: 'Mag' };
    // AK-74M accepts all 3 5.45 AK mags.
    expect(matchesArmoryStashFilter(mag20, rfl, magFilter, 'all', '')).toBe(true);
    expect(matchesArmoryStashFilter(mag30, rfl, magFilter, 'all', '')).toBe(true);
    expect(matchesArmoryStashFilter(mag45, rfl, magFilter, 'all', '')).toBe(true);
    expect(matchesArmoryStashFilter(magRfb15, rfl, magFilter, 'all', '')).toBe(false);

    // SR-25 accepts SR-25 & RFB mags, rejects Mk 14 EBR.
    expect(matchesArmoryStashFilter(magSr10, mrk, magFilter, 'all', '')).toBe(true);
    expect(matchesArmoryStashFilter(magRfb15, mrk, magFilter, 'all', '')).toBe(true);
    expect(matchesArmoryStashFilter(magEbr20, mrk, magFilter, 'all', '')).toBe(false);

    // MP5-K accepts MP5 & MP9 mags, rejects PP-19 Vityaz.
    expect(matchesArmoryStashFilter(magMp5, med, magFilter, 'all', '')).toBe(true);
    expect(matchesArmoryStashFilter(magMp9, med, magFilter, 'all', '')).toBe(true);
    expect(matchesArmoryStashFilter(magPp19, med, magFilter, 'all', '')).toBe(false);

    // Mod rail filtering matches only weapon-compatible mods for that slot.
    const muzzleFilter = { kind: 'modSlot' as const, modSlot: 'muzzle' as const, label: 'Muzzle' };
    expect(matchesArmoryStashFilter(choke, ptm, muzzleFilter, 'all', '')).toBe(true);
    expect(matchesArmoryStashFilter(choke, rfl, muzzleFilter, 'all', '')).toBe(false);
    expect(matchesArmoryStashFilter(suppressor, rfl, muzzleFilter, 'all', '')).toBe(true);
    expect(matchesArmoryStashFilter(optic, rfl, muzzleFilter, 'all', '')).toBe(false);

    const underFilter = {
      kind: 'modSlot' as const,
      modSlot: 'underbarrel' as const,
      label: 'Underbarrel',
    };
    expect(matchesArmoryStashFilter(grip, rfl, underFilter, 'all', '')).toBe(true);
    expect(matchesArmoryStashFilter(grip, mrk, underFilter, 'all', '')).toBe(false);

    // 'fits' category filter and text search.
    expect(matchesArmoryStashFilter(magRfb15, mrk, null, 'fits', '')).toBe(true);
    expect(matchesArmoryStashFilter(magEbr20, mrk, null, 'fits', '')).toBe(false);
    expect(matchesArmoryStashFilter(mag45, rfl, null, 'all', 'casket')).toBe(true);
    expect(matchesArmoryStashFilter(mag20, rfl, null, 'all', 'casket')).toBe(false);

    // Operator health percentage helper.
    expect(getOperatorHealthPct(rfl)).toBe(100);
  });

  it('supports throwables category filter, GREN tag, and compact summary formatting', () => {
    const campaign = createInitialCampaign('FLATOV-GREN-TEST');
    const rfl = campaign.roster.find((op) => op.role === 'rifleman')!;
    const frag = createItemInstance('gren_frag_rgo', 201);
    const smoke = createItemInstance('gren_smoke_rdg', 202);
    const flash = createItemInstance('gren_flash_zarya', 203);
    const med = createItemInstance('med_ifak', 204);

    expect(getCategoryTag('throwable')).toBe('GREN');
    expect(matchesArmoryStashFilter(frag, rfl, null, 'throwables', '')).toBe(true);
    expect(matchesArmoryStashFilter(smoke, rfl, null, 'throwables', '')).toBe(true);
    expect(matchesArmoryStashFilter(flash, rfl, null, 'throwables', '')).toBe(true);
    expect(matchesArmoryStashFilter(med, rfl, null, 'throwables', '')).toBe(false);

    const rigFilter = { kind: 'rigBucket' as const, label: 'Rig' };
    expect(matchesArmoryStashFilter(frag, rfl, rigFilter, 'all', '')).toBe(true);
    expect(getCompactItemSummary(frag)).toMatch(/FRAG/i);
    expect(getCompactItemSummary(smoke)).toMatch(/SMOKE|SMK/i);
    expect(getCompactItemSummary(flash)).toMatch(/FLASH/i);
  });

  it('supports keys category filter, KEY tag, rig bucket fit, and compact summary formatting', () => {
    const campaign = createInitialCampaign('FLATOV-KEY-TEST');
    const rfl = campaign.roster.find((op) => op.role === 'rifleman')!;
    const depotKey = createItemInstance('key_depot_vault', 301, { charges: 2 });
    const med = createItemInstance('med_ifak', 302);

    expect(getCategoryTag('key')).toBe('KEY');
    expect(matchesArmoryStashFilter(depotKey, rfl, null, 'keys', '')).toBe(true);
    expect(matchesArmoryStashFilter(med, rfl, null, 'keys', '')).toBe(false);
    expect(matchesArmoryStashFilter(depotKey, rfl, null, 'fits', '')).toBe(true);

    const rigFilter = { kind: 'rigBucket' as const, label: 'Rig' };
    expect(matchesArmoryStashFilter(depotKey, rfl, rigFilter, 'all', '')).toBe(true);
    expect(getCompactItemSummary(depotKey)).toMatch(/2\/3 uses/i);
    expect(getCompactItemSummary(depotKey)).toMatch(/DEPOT/i);
  });

  it('distinguishes weapons by attached stock mod and filters stock slot compatibility', () => {
    const campaign = createInitialCampaign('FLATOV-STOCK-TEST');
    const rfl = campaign.roster.find((op) => op.role === 'rifleman')!;
    const mrk = campaign.roster.find((op) => op.role === 'marksman')!;

    const akBare = createItemInstance('wpn_ak74m', 401);
    const akStock = createItemInstance('wpn_ak74m', 402, {
      attachedMods: { stock: createItemInstance('mod_folding_stock', 403) },
    });
    const groups = groupStashItems([akBare, akStock]);
    expect(groups).toHaveLength(2);

    const foldStock = createItemInstance('mod_folding_stock', 404);
    const prsStock = createItemInstance('mod_precision_stock', 405);
    const stockFilter = { kind: 'modSlot' as const, modSlot: 'stock' as const, label: 'Stock' };
    expect(matchesArmoryStashFilter(foldStock, rfl, stockFilter, 'all', '')).toBe(true);
    expect(matchesArmoryStashFilter(foldStock, mrk, stockFilter, 'all', '')).toBe(false);
    expect(matchesArmoryStashFilter(prsStock, mrk, stockFilter, 'all', '')).toBe(true);
    expect(matchesArmoryStashFilter(prsStock, rfl, stockFilter, 'all', '')).toBe(false);
    expect(getCompactItemSummary(foldStock)).toMatch(/STOCK/i);
    expect(getCompactItemSummary(foldStock)).toMatch(/-1 AP Rld/i);
  });
});
