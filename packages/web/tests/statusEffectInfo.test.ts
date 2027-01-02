import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  getArmorZoneTooltip,
  getCombatLogBadgeTooltip,
  getEnemyAlertTooltip,
  getLimbBlackedTooltip,
  getLimbBleedTooltip,
  getLimbFractureTooltip,
  getPainkillerTooltip,
  getSquadStatusTooltip,
  getSuppressedUnitTooltip,
  getSuppressedWeaponTooltip,
  getSuppressionPressureTooltip,
} from '../src/ui/raid/statusEffectInfo';

describe('statusEffectInfo tooltip descriptions', () => {
  it('explains fractured arms and legs with exact sim penalties and painkiller state', () => {
    const arms = getLimbFractureTooltip('ARMS', false);
    assert.equal(arms.tone, 'amber');
    assert.match(arms.summary, /-8%/);
    assert.match(arms.cure ?? '', /Splint/i);
    assert.doesNotMatch(arms.summary, /Currently suppressed/i);

    const armsPk = getLimbFractureTooltip('ARMS', true);
    assert.match(armsPk.summary, /Currently suppressed by Painkiller/i);

    const legs = getLimbFractureTooltip('LEGS', false);
    assert.match(legs.summary, /Disables sprinting/i);
    assert.match(legs.cure ?? '', /Splint/i);

    const legsPk = getLimbFractureTooltip('LEGS', true);
    assert.match(legsPk.summary, /Currently suppressed by Painkiller/i);

    const thorax = getLimbFractureTooltip('THORAX', false);
    assert.match(thorax.title, /Thorax/i);
    assert.match(thorax.cure ?? '', /Splint/i);
  });

  it('explains bleeding damage per turn and medical treatments', () => {
    const bleed = getLimbBleedTooltip('THORAX');
    assert.equal(bleed.tone, 'crimson');
    assert.match(bleed.summary, /-4 HP/);
    assert.match(bleed.summary, /THORAX/);
    assert.match(bleed.cure ?? '', /Bandage/i);
    assert.match(bleed.cure ?? '', /IFAK/i);
    assert.match(bleed.cure ?? '', /Salewa/i);
  });

  it('explains blacked limb penalties, reload/move costs, and overflow', () => {
    const arms = getLimbBlackedTooltip('ARMS', false);
    assert.equal(arms.tone, 'crimson');
    assert.match(arms.summary, /-15%/);
    assert.match(arms.summary, /\+1 AP reload/i);
    assert.match(arms.summary, /overflow 100%/i);

    const armsPk = getLimbBlackedTooltip('ARMS', true);
    assert.match(armsPk.summary, /suppressed by Painkiller/i);
    assert.match(armsPk.summary, /overflow still applies/i);

    const legs = getLimbBlackedTooltip('LEGS', false);
    assert.match(legs.summary, /Disables sprinting/i);
    assert.match(legs.summary, /\+1 AP per walk step/i);
    assert.match(legs.summary, /overflow 100%/i);

    const head = getLimbBlackedTooltip('HEAD', false);
    assert.match(head.summary, /KIA/i);
  });

  it('explains painkillers, armor, suppression, alert states, and squad statuses', () => {
    const pk = getPainkillerTooltip(3);
    assert.equal(pk.tone, 'teal');
    assert.match(pk.summary, /3 more turns/i);

    const pk1 = getPainkillerTooltip(1);
    assert.match(pk1.summary, /1 more turn\./i);

    const armor = getArmorZoneTooltip('THORAX', 4, 38, 45);
    assert.equal(armor.tone, 'cyan');
    assert.match(armor.summary, /38\/45/);
    assert.match(armor.summary, /15% blunt/i);

    const sup = getSuppressedUnitTooltip(1);
    assert.match(sup.summary, /-20%/);
    assert.match(sup.summary, /3\+ incoming rounds/i);

    const pressure = getSuppressionPressureTooltip(2);
    assert.match(pressure.title, /2\/3/);
    assert.match(pressure.summary, /-20%/);

    const wpnSup = getSuppressedWeaponTooltip(5);
    assert.equal(wpnSup.tone, 'emerald');
    assert.match(wpnSup.summary, /5 tiles/i);

    assert.equal(getEnemyAlertTooltip('COMBAT').tone, 'crimson');
    assert.equal(getEnemyAlertTooltip('INVESTIGATING').tone, 'amber');
    assert.equal(getEnemyAlertTooltip('PATROL').tone, 'emerald');

    assert.match(getSquadStatusTooltip('OVERWATCH')?.summary ?? '', /reaction fire/i);
    assert.match(getSquadStatusTooltip('EXTRACTING 1/2', 1, 2)?.summary ?? '', /1\/2/);
    assert.equal(getSquadStatusTooltip('UNKNOWN'), null);
  });

  it('explains all combat log status badges clearly', () => {
    assert.match(getCombatLogBadgeTooltip('FRC').summary, /-8%/);
    assert.match(getCombatLogBadgeTooltip('FRC').summary, /sprint/i);
    assert.match(getCombatLogBadgeTooltip('BLD').summary, /-4 HP/);
    assert.match(getCombatLogBadgeTooltip('BLK').summary, /overflow 100%/i);
    assert.match(getCombatLogBadgeTooltip('SUPPRESSED').summary, /-20%/);
    assert.match(getCombatLogBadgeTooltip('STAGGER').summary, /-3 AP/i);
    assert.match(getCombatLogBadgeTooltip('SPREAD (2)').summary, /redistributed/i);
    assert.match(getCombatLogBadgeTooltip('KIA').summary, /0 HP/);
  });
});
