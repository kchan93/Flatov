import { describe, expect, it } from 'vitest';
import { createInitialCampaign, createInitialRaidState } from '@flatov/sim';
import type { RaidEvent } from '@flatov/sim';
import { buildCombatLogEntriesFromEvents } from '../src/ui/raid/combatLogHelpers';

describe('combatLogHelpers', () => {
  it('formats a single aimed headshot resulting in KIA', () => {
    const before = createInitialRaidState(createInitialCampaign('LOG-HEAD'));
    const op = before.operators[0]!;
    const enemy = before.enemies[0]!;

    const events: RaidEvent[] = [
      {
        type: 'SHOT_FIRED',
        shooterId: op.id,
        targetId: enemy.id,
        weaponDefId: 'wpn_sr25',
        ammoDefId: 'ammo_762_fmj',
        mode: 'AIMED',
        rounds: 1,
        noiseRadius: 15,
        suppressed: false,
        targetLimb: 'HEAD',
      },
      {
        type: 'SHOT_ROUND_RESULT',
        shooterId: op.id,
        targetId: enemy.id,
        roundIndex: 0,
        hit: true,
        roll: 1200,
        hitChanceBp: 7500,
        coverLevel: 'NONE',
        limb: 'HEAD',
        fleshDamage: 62,
        bluntDamage: 0,
        bleedApplied: false,
        fractureApplied: false,
        limbBlacked: true,
        overflowDamage: 0,
        targetKilled: true,
        targetHpAfter: 0,
      },
      {
        type: 'UNIT_KIA',
        unitId: enemy.id,
        killerId: op.id,
        corpseContainerId: 'corpse_1',
      },
    ];

    const res = buildCombatLogEntriesFromEvents(events, before, before, 1);
    expect(res.entries.length).toBe(1);
    expect(res.nextSeq).toBe(2);
    const entry = res.entries[0]!;
    expect(entry.side).toBe('player');
    expect(entry.kind).toBe('shot');
    expect(entry.attackerName).toBe(op.name);
    expect(entry.targetSummary).toBe(enemy.name);
    expect(entry.modeLabel).toBe('AIMED · HEAD');
    expect(entry.outcomeText).toBe('HIT HEAD -62');
    expect(entry.tone).toBe('kill');
    expect(entry.badges).toContain('KIA');
    expect(entry.badges).toContain('BLK');
  });

  it('formats a 3-round missed burst that triggers UNIT_SUPPRESSED', () => {
    const before = createInitialRaidState(createInitialCampaign('LOG-SUPP'));
    const op = before.operators[1]!;
    const enemy = before.enemies[0]!;

    const events: RaidEvent[] = [
      {
        type: 'SHOT_FIRED',
        shooterId: op.id,
        targetId: enemy.id,
        weaponDefId: 'wpn_ak74m',
        ammoDefId: 'ammo_545_fmj',
        mode: 'BURST',
        rounds: 3,
        noiseRadius: 14,
        suppressed: false,
      },
      {
        type: 'SHOT_ROUND_RESULT',
        shooterId: op.id,
        targetId: enemy.id,
        roundIndex: 0,
        hit: false,
        roll: 9000,
        hitChanceBp: 5000,
        coverLevel: 'HALF',
        fleshDamage: 0,
        bluntDamage: 0,
        bleedApplied: false,
        fractureApplied: false,
        limbBlacked: false,
        overflowDamage: 0,
        targetKilled: false,
        targetHpAfter: 100,
      },
      {
        type: 'SHOT_ROUND_RESULT',
        shooterId: op.id,
        targetId: enemy.id,
        roundIndex: 1,
        hit: false,
        roll: 9200,
        hitChanceBp: 4500,
        coverLevel: 'HALF',
        fleshDamage: 0,
        bluntDamage: 0,
        bleedApplied: false,
        fractureApplied: false,
        limbBlacked: false,
        overflowDamage: 0,
        targetKilled: false,
        targetHpAfter: 100,
      },
      {
        type: 'SHOT_ROUND_RESULT',
        shooterId: op.id,
        targetId: enemy.id,
        roundIndex: 2,
        hit: false,
        roll: 9500,
        hitChanceBp: 4000,
        coverLevel: 'HALF',
        fleshDamage: 0,
        bluntDamage: 0,
        bleedApplied: false,
        fractureApplied: false,
        limbBlacked: false,
        overflowDamage: 0,
        targetKilled: false,
        targetHpAfter: 100,
      },
      {
        type: 'UNIT_SUPPRESSED',
        unitId: enemy.id,
        turnsRemaining: 1,
        suppressionPoints: 3,
      },
    ];

    const res = buildCombatLogEntriesFromEvents(events, before, before, 5);
    expect(res.entries.length).toBe(1);
    expect(res.nextSeq).toBe(6);
    const entry = res.entries[0]!;
    expect(entry.modeLabel).toBe('BURST ×3');
    expect(entry.outcomeText).toBe('0/3 MISS');
    expect(entry.tone).toBe('suppress');
    expect(entry.badges).toContain('SUPPRESSED');
  });

  it('formats a frag grenade hitting multiple targets with a KIA', () => {
    const before = createInitialRaidState(createInitialCampaign('LOG-GREN'));
    const op = before.operators[0]!;
    const enemy0 = before.enemies[0]!;
    const enemy1 = before.enemies[1]!;

    const events: RaidEvent[] = [
      {
        type: 'GRENADE_THROWN',
        unitId: op.id,
        itemId: 'gren_1',
        defId: 'gren_frag_rgo',
        throwableKind: 'frag',
        from: op.pos,
        targetPos: enemy0.pos,
        affectedTiles: [enemy0.pos, enemy1.pos],
        noiseRadius: 16,
      },
      {
        type: 'GRENADE_HIT_UNIT',
        throwerId: op.id,
        targetId: enemy0.id,
        throwableKind: 'frag',
        damage: 90,
        armorDamage: 0,
        bleedApplied: true,
        fractureApplied: false,
        staggerApPenalty: 0,
        overwatchCleared: false,
        targetKilled: true,
        targetHpAfter: 0,
      },
      {
        type: 'GRENADE_HIT_UNIT',
        throwerId: op.id,
        targetId: enemy1.id,
        throwableKind: 'frag',
        damage: 55,
        armorDamage: 30,
        bleedApplied: false,
        fractureApplied: true,
        staggerApPenalty: 0,
        overwatchCleared: false,
        targetKilled: false,
        targetHpAfter: 30,
      },
    ];

    const res = buildCombatLogEntriesFromEvents(events, before, before, 10);
    expect(res.entries.length).toBe(1);
    const entry = res.entries[0]!;
    expect(entry.kind).toBe('grenade');
    expect(entry.modeLabel).toBe('FRAG');
    expect(entry.tone).toBe('kill');
    expect(entry.outcomeText).toBe(`${enemy0.name} -90 KIA, ${enemy1.name} -55`);
    expect(entry.badges).toContain('KIA');
    expect(entry.badges).toContain('BLD');
    expect(entry.badges).toContain('FRC');
  });

  it('formats multi-pellet shotgun shells concisely with pellet count', () => {
    const before = createInitialRaidState(createInitialCampaign('LOG-BUCK'));
    const op = before.operators[0]!;
    const enemy = before.enemies[0]!;

    const events: RaidEvent[] = [
      {
        type: 'SHOT_FIRED',
        shooterId: op.id,
        targetId: enemy.id,
        weaponDefId: 'wpn_saiga12',
        ammoDefId: 'ammo_12ga_buck',
        mode: 'SNAP',
        rounds: 1,
        pelletsPerShot: 5,
        noiseRadius: 15,
        suppressed: false,
      },
      ...[0, 1, 2, 3, 4].map((pelletIndex): RaidEvent => ({
        type: 'SHOT_ROUND_RESULT',
        shooterId: op.id,
        targetId: enemy.id,
        roundIndex: pelletIndex,
        shotIndex: 0,
        pelletIndex,
        hit: pelletIndex < 3,
        roll: pelletIndex < 3 ? 1000 : 9500,
        hitChanceBp: 7000,
        coverLevel: 'NONE',
        ...(pelletIndex < 3 ? { limb: 'THORAX' as const } : {}),
        fleshDamage: pelletIndex < 3 ? 18 : 0,
        bluntDamage: 0,
        bleedApplied: false,
        fractureApplied: false,
        limbBlacked: false,
        overflowDamage: 0,
        targetKilled: false,
        targetHpAfter: 100,
      })),
    ];

    const res = buildCombatLogEntriesFromEvents(events, before, before, 2);
    expect(res.entries.length).toBe(1);
    const entry = res.entries[0]!;
    expect(entry.modeLabel).toBe('SNAP (5p)');
    expect(entry.outcomeText).toBe('3/5 PELLETS (-54 dmg)');
    expect(entry.tone).toBe('hit');
  });
});

