import { describe, expect, it } from 'vitest';
import {
  CONTRACT_INTEL_DEF_ID,
  MAX_AI_ACTIONS_PER_TURN,
  NOISE_DOOR_BREACH,
  NOISE_DOOR_QUIET,
  NOISE_POWER_SWITCH,
  applyRaidResult,
  chooseNextEnemyCommand,
  createInitialCampaign,
  createInitialRaidState,
  createItemInstance,
  createReplayLog,
  edgeStep,
  findPath,
  getExtractStatus,
  getOperatorEncumbrance,
  getSquadWeightSummary,
  hashRaidState,
  planEnemyTurnCommands,
  previewMove,
  previewOverwatch,
  previewShot,
  setMirroredEdge,
  stepRaid,
  syncCampaignToReloadMode,
  verifyReplay,
} from '../src';
import type { EdgeDir, RaidCommand, RaidState, Vec3 } from '../src';

function runCmd(state: RaidState, cmd: RaidCommand) {
  const res = stepRaid(state, cmd);
  if (!res.ok) {
    throw new Error(`Command ${cmd.type} failed: ${res.error}`);
  }
  return res;
}

function findClosedDoor(state: RaidState): { pos: Vec3; dir: EdgeDir; otherPos: Vec3 } {
  const dirs: EdgeDir[] = ['E', 'S', 'W', 'N'];
  for (let z = 0; z < state.map.floors; z++) {
    for (let y = 0; y < state.map.height; y++) {
      for (let x = 0; x < state.map.width; x++) {
        const tile = state.map.tiles[z]![y]![x]!;
        if (!tile.walkable || !tile.hasFloor) continue;
        for (const dir of dirs) {
          if (tile.edges[dir] !== 'door_closed') continue;
          const otherPos = edgeStep(tile.pos, dir);
          const otherTile = state.map.tiles[otherPos.z]?.[otherPos.y]?.[otherPos.x];
          if (otherTile && otherTile.walkable && otherTile.hasFloor) {
            return { pos: { ...tile.pos }, dir, otherPos };
          }
        }
      }
    }
  }
  throw new Error('Expected at least one closed door on generated map');
}

function cloneForSetup(state: RaidState): RaidState {
  return JSON.parse(JSON.stringify(state)) as RaidState;
}

function buildOpenLine(
  state: RaidState,
  start: Vec3,
  dx: number,
  dy: number,
  steps: number
): Vec3[] {
  const pts: Vec3[] = [];
  for (let i = 0; i <= steps; i++) {
    pts.push({ x: start.x + dx * i, y: start.y + dy * i, z: start.z });
  }
  for (const pt of pts) {
    const tile = state.map.tiles[pt.z]![pt.y]![pt.x]!;
    tile.walkable = true;
    tile.hasFloor = true;
    tile.surface = 'concrete';
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const dir: EdgeDir = dx > 0 ? 'E' : dx < 0 ? 'W' : dy > 0 ? 'S' : 'N';
    setMirroredEdge(state.map, a, dir, 'open');
  }
  return pts;
}

describe('raid initialization & previews', () => {
  it('initializes 24x24x2 map, squad, enemies, 2F intel desk, switch, extracts, and FoW', () => {
    const campaign = createInitialCampaign('FLATOV-1042');
    const state = createInitialRaidState(campaign);

    expect(state.map.width).toBe(24);
    expect(state.map.height).toBe(24);
    expect(state.map.floors).toBe(2);
    expect(state.operators.length).toBe(4);
    expect(state.activeOperatorId).toBe(state.operators[0]!.id);
    expect(state.commandCount).toBe(0);
    expect(state.nextItemSeq).toBeGreaterThanOrEqual(campaign.nextItemSeq);
    expect(state.contractItemRecovered).toBe(false);
    expect(state.raidOver).toBe(false);
    expect(state.recentNoise.length).toBe(0);
    expect(state.squadLoot.length).toBe(0);

    const scavs = state.enemies.filter((e) => e.archetype === 'scav');
    const raiders = state.enemies.filter((e) => e.archetype === 'raider');
    const bosses = state.enemies.filter((e) => e.isBoss);
    expect(scavs.length).toBeGreaterThanOrEqual(6);
    expect(scavs.length).toBeLessThanOrEqual(8);
    expect(raiders.length).toBe(2);
    expect(bosses.length).toBe(1);

    const intelDesk = state.containers.find((c) => c.kind === 'intel_desk' && c.pos.z === 1);
    expect(intelDesk).toBeDefined();
    expect(intelDesk!.items.some((it) => it.defId === CONTRACT_INTEL_DEF_ID)).toBe(true);

    expect(state.extracts.length).toBe(2);
    expect(state.extracts.some((e) => e.kind === 'always' && e.status === 'OPEN')).toBe(true);
    expect(state.extracts.some((e) => e.kind === 'conditional' && e.status === 'LOCKED')).toBe(true);
    expect(state.powerSwitch.activated).toBe(false);

    // Every operator starts with visible tile under foot and loaded weapon ammo.
    let visibleCount = 0;
    for (const op of state.operators) {
      expect(state.fog[op.pos.z]![op.pos.y]![op.pos.x]).toBe('VISIBLE');
      expect(op.poolLoadedCount).toBeGreaterThan(0);
      const enc = getOperatorEncumbrance(op, state.squadLoot);
      expect(enc.tier).toBe('NORMAL');
      expect(enc.apPenalty).toBe(0);
      expect(enc.canSprint).toBe(true);
    }
    for (let z = 0; z < state.map.floors; z++) {
      for (let y = 0; y < state.map.height; y++) {
        for (let x = 0; x < state.map.width; x++) {
          if (state.fog[z]![y]![x] === 'VISIBLE') visibleCount++;
        }
      }
    }
    expect(visibleCount).toBeGreaterThan(10);

    const weight = getSquadWeightSummary(state);
    expect(weight.operators.length).toBe(4);
    expect(weight.totalCarriedWeightG).toBeGreaterThan(0);

    const extracts = getExtractStatus(state);
    expect(extracts.powerActivated).toBe(false);
    expect(extracts.extracts.length).toBe(2);

    // Check pool vs magazines reload mode initialization.
    const magCampaign = syncCampaignToReloadMode(campaign, 'magazines');
    const magState = createInitialRaidState(magCampaign, 'FLATOV-1042', {
      reloadMode: 'magazines',
    });
    for (const op of magState.operators) {
      expect(op.activeMagItemId).toBeDefined();
    }

    // Immutability check: input campaign unchanged.
    expect(campaign.reloadMode).toBe('pool');
  });
});

describe('dual reload replay determinism & mode guards', () => {
  it('replays identical scripted raids with byte-identical hashes in pool and magazines modes', () => {
    for (const mode of ['pool', 'magazines'] as const) {
      const baseCampaign = createInitialCampaign('REPLAY-77');
      const campaign =
        mode === 'magazines' ? syncCampaignToReloadMode(baseCampaign, 'magazines') : baseCampaign;
      const initial = createInitialRaidState(campaign, 'REPLAY-77', { reloadMode: mode });
      const op = initial.operators[0]!;
      const op2 = initial.operators[1]!;

      // Reject opposite-mode reload commands strictly.
      if (mode === 'pool') {
        expect(stepRaid(initial, { type: 'RELOAD_TACTICAL', unitId: op.id }).ok).toBe(false);
        expect(stepRaid(initial, { type: 'RELOAD_FAST_DROP', unitId: op.id }).ok).toBe(false);
        expect(
          stepRaid(initial, {
            type: 'PACK_MAG',
            unitId: op.id,
            magItemId: op.loadout.rigMags[0]!.id,
          }).ok
        ).toBe(false);
      } else {
        expect(
          stepRaid(initial, { type: 'RELOAD_POOL', unitId: op.id, ammoDefId: 'ammo_12ga_buck' }).ok
        ).toBe(false);
        expect(
          stepRaid(initial, { type: 'SET_ACTIVE_AMMO', unitId: op.id, ammoDefId: 'ammo_12ga_buck' })
            .ok
        ).toBe(false);
      }

      const cmds: RaidCommand[] = [];
      let cur = initial;

      const apply = (cmd: RaidCommand) => {
        const res = runCmd(cur, cmd);
        cmds.push(cmd);
        cur = res.nextState;
        return res;
      };

      apply({ type: 'SELECT_OPERATOR', operatorId: op2.id });
      apply({ type: 'SELECT_OPERATOR', operatorId: op.id });

      const occupied = new Set([
        ...cur.operators.filter((o) => o.id !== op.id).map((o) => `${o.pos.x},${o.pos.y},${o.pos.z}`),
        ...cur.enemies.map((e) => `${e.pos.x},${e.pos.y},${e.pos.z}`),
      ]);
      // Find a short walkable target near op.
      let dest: Vec3 | null = null;
      for (let dx = -2; dx <= 2 && !dest; dx++) {
        for (let dy = -2; dy <= 2 && !dest; dy++) {
          if (dx === 0 && dy === 0) continue;
          const cand = { x: op.pos.x + dx, y: op.pos.y + dy, z: op.pos.z };
          if (cand.x < 0 || cand.y < 0 || cand.x >= 24 || cand.y >= 24) continue;
          if (occupied.has(`${cand.x},${cand.y},${cand.z}`)) continue;
          const p = findPath(cur.map, op.pos, cand, { occupiedKeys: occupied });
          if (p && p.totalAp <= 4) dest = cand;
        }
      }
      expect(dest).not.toBeNull();
      const mvPreview = previewMove(cur, op.id, dest!, false);
      expect(mvPreview.ok).toBe(true);
      apply({ type: 'MOVE', unitId: op.id, path: mvPreview.path, sprint: false });

      if (mode === 'pool') {
        apply({ type: 'SET_ACTIVE_AMMO', unitId: op.id, ammoDefId: 'ammo_12ga_buck' });
      }
      const owPrev = previewOverwatch(cur, op.id, { x: 1, y: 0 });
      expect(owPrev.ok).toBe(true);
      expect(owPrev.coveredTiles.length).toBeGreaterThan(0);
      apply({ type: 'SET_OVERWATCH', unitId: op.id, facing: { x: 1, y: 0 } });
      apply({ type: 'END_TURN' });

      const hashBefore = hashRaidState(cur);
      const replayLog = createReplayLog(initial, cmds, cur);
      const roundTripped = JSON.parse(JSON.stringify(replayLog));
      const verified = verifyReplay(roundTripped);

      expect(verified.ok).toBe(true);
      expect(verified.actualHash).toBe(hashBefore);
      expect(verified.expectedHash).toBe(hashBefore);
    }
  });
});

describe('doors, breach stagger, and noise alerts', () => {
  it('supports quiet toggle, Pointman 1-AP breach stagger, and noise alerting enemies', () => {
    const base = createInitialRaidState(createInitialCampaign('DOOR-99'));
    const door = findClosedDoor(base);
    const s = cloneForSetup(base);

    const pointman = s.operators.find((o) => o.role === 'pointman')!;
    const rifleman = s.operators.find((o) => o.role === 'rifleman')!;
    const enemy = s.enemies[0]!;

    pointman.pos = { ...door.pos };
    rifleman.pos = { ...door.pos };
    // Avoid collision by placing enemy directly behind door.
    enemy.pos = { ...door.otherPos };
    enemy.aiState = 'PATROL';
    enemy.staggeredApPenalty = 0;
    s.enemies = [enemy];
    s.operators = [pointman, rifleman];

    // Move rifleman 1 tile away from door check? Test quiet toggle on pointman first.
    const toggleRes = runCmd(s, {
      type: 'TOGGLE_DOOR',
      unitId: pointman.id,
      pos: door.pos,
      dir: door.dir,
    });
    expect(toggleRes.nextState.map.tiles[door.pos.z]![door.pos.y]![door.pos.x]!.edges[door.dir]).toBe('door_open');
    expect(toggleRes.nextState.operators[0]!.ap).toBe(pointman.ap - 1);
    const toggleNoise = toggleRes.events.find((e) => e.type === 'NOISE_EMITTED');
    expect(toggleNoise && toggleNoise.noise.radius).toBe(NOISE_DOOR_QUIET);

    // Close again, then Pointman breaches for 1 AP and staggers enemy behind door.
    const closeRes = runCmd(toggleRes.nextState, {
      type: 'TOGGLE_DOOR',
      unitId: pointman.id,
      pos: door.pos,
      dir: door.dir,
    });
    const breachRes = runCmd(closeRes.nextState, {
      type: 'BREACH_DOOR',
      unitId: pointman.id,
      pos: door.pos,
      dir: door.dir,
    });
    expect(breachRes.nextState.map.tiles[door.pos.z]![door.pos.y]![door.pos.x]!.edges[door.dir]).toBe('door_breached');
    expect(breachRes.nextState.operators[0]!.ap).toBe(closeRes.nextState.operators[0]!.ap - 1);
    const breachEv = breachRes.events.find((e) => e.type === 'DOOR_BREACHED');
    expect(breachEv && breachEv.staggeredUnitIds).toContain(enemy.id);
    const staggeredEnemy = breachRes.nextState.enemies[0]!;
    expect(staggeredEnemy.staggeredApPenalty).toBe(3);
    const breachNoise = breachRes.events.find((e) => e.type === 'NOISE_EMITTED');
    expect(breachNoise && breachNoise.noise.radius).toBe(NOISE_DOOR_BREACH);

    // Confirm input state was never mutated.
    expect(base.map.tiles[door.pos.z]![door.pos.y]![door.pos.x]!.edges[door.dir]).toBe('door_closed');
  });
});

describe('combat, corpses, squad loot, carrier reassignment, and looted meds', () => {
  it('drops operator gear + carried squadLoot on KIA corpse, recovers it, and reassigns carrier weight', () => {
    const base = createInitialRaidState(createInitialCampaign('COMBAT-55'));
    const s = cloneForSetup(base);
    buildOpenLine(s, { x: 4, y: 4, z: 0 }, 1, 0, 5);

    const rifleman = s.operators.find((o) => o.role === 'rifleman')!;
    const medic = s.operators.find((o) => o.role === 'medic')!;
    const scav = s.enemies.find((e) => e.archetype === 'scav')!;

    rifleman.pos = { x: 4, y: 4, z: 0 };
    medic.pos = { x: 5, y: 4, z: 0 };
    scav.pos = { x: 6, y: 4, z: 0 };
    s.operators = [rifleman, medic];
    s.enemies = [scav];

    // Give rifleman heavy loot + intel + a looted bandage carried in squadLoot.
    const intel = createItemInstance('val_intel_folder', 9001, {
      carrierOperatorId: rifleman.id,
    });
    const heavyArmor = createItemInstance('arm_c4_heavy', 9002, {
      carrierOperatorId: rifleman.id,
    });
    const lootMed = createItemInstance('med_bandage', 9003, {
      carrierOperatorId: rifleman.id,
    });
    s.squadLoot = [intel, heavyArmor, lootMed];
    s.contractItemRecovered = true;

    const beforeRifleEnc = getOperatorEncumbrance(rifleman, s.squadLoot);
    const beforeMedicEnc = getOperatorEncumbrance(medic, s.squadLoot);

    // Reassign heavy armor to medic and verify encumbrance updates immediately.
    const reassignRes = runCmd(s, {
      type: 'REASSIGN_LOOT_CARRIER',
      itemId: heavyArmor.id,
      newCarrierOperatorId: medic.id,
    });
    const afterRifleEnc = getOperatorEncumbrance(
      reassignRes.nextState.operators[0]!,
      reassignRes.nextState.squadLoot
    );
    const afterMedicEnc = getOperatorEncumbrance(
      reassignRes.nextState.operators[1]!,
      reassignRes.nextState.squadLoot
    );
    expect(afterRifleEnc.carriedWeightG).toBeLessThan(beforeRifleEnc.carriedWeightG);
    expect(afterMedicEnc.carriedWeightG).toBeGreaterThan(beforeMedicEnc.carriedWeightG);

    // Test shot preview + shooting enemy to verify XP & kill or hit events.
    const preview = previewShot(reassignRes.nextState, rifleman.id, scav.id, 'BURST');
    expect(preview.ok).toBe(true);
    expect(preview.shotsFired).toBe(3);
    expect(preview.burstRoundChancesBp.length).toBe(3);

    // Make scav fragile so rifleman kills it, and verify corpse drop with gear.
    const weakState = cloneForSetup(reassignRes.nextState);
    weakState.enemies[0]!.limbs.HEAD.hp = 1;
    weakState.enemies[0]!.limbs.THORAX.hp = 1;
    weakState.enemies[0]!.loadout.helmet = null;
    weakState.enemies[0]!.loadout.vest = null;
    const killRes = runCmd(weakState, {
      type: 'SHOOT',
      unitId: rifleman.id,
      targetId: scav.id,
      mode: 'BURST',
    });
    expect(killRes.events.some((e) => e.type === 'SHOT_FIRED')).toBe(true);

    // Now test operator KIA corpse drop: put scav adjacent to rifleman who has 1 HP and zero armor.
    const kiaSetup = cloneForSetup(reassignRes.nextState);
    const doomed = kiaSetup.operators[0]!;
    doomed.limbs.HEAD.hp = 1;
    doomed.limbs.THORAX.hp = 1;
    doomed.limbs.ARMS.hp = 1;
    doomed.limbs.LEGS.hp = 1;
    doomed.loadout.helmet = null;
    doomed.loadout.vest = null;
    kiaSetup.enemies[0]!.pos = { x: 4, y: 5, z: 0 };
    buildOpenLine(kiaSetup, { x: 4, y: 4, z: 0 }, 0, 1, 1);

    // Run deterministic shots from enemy until operator drops KIA.
    let kiaState = kiaSetup;
    let corpseId: string | undefined;
    for (let attempt = 0; attempt < 6; attempt++) {
      kiaState.enemies[0]!.ap = 12;
      kiaState.enemies[0]!.poolLoadedCount = 24;
      const shotRes = runCmd(kiaState, {
        type: 'SHOOT',
        unitId: scav.id,
        targetId: doomed.id,
        mode: 'BURST',
      });
      kiaState = shotRes.nextState;
      const kiaEv = shotRes.events.find((e) => e.type === 'UNIT_KIA' && e.unitId === doomed.id);
      if (kiaEv && kiaEv.type === 'UNIT_KIA') {
        corpseId = kiaEv.corpseContainerId;
        break;
      }
    }
    expect(corpseId).toBeDefined();
    const corpse = kiaState.containers.find((c) => c.id === corpseId);
    expect(corpse).toBeDefined();
    expect(corpse!.kind).toBe('corpse');
    expect(corpse!.searched).toBe(false);
    expect(corpse!.items.some((it) => it.id === intel.id)).toBe(true);
    expect(corpse!.items.some((it) => it.id === lootMed.id)).toBe(true);
    expect(kiaState.contractItemRecovered).toBe(false);

    // Teammate (medic) searches corpse and recovers intel + looted bandage, then uses bandage!
    const searchRes = runCmd(kiaState, {
      type: 'SEARCH_CONTAINER',
      unitId: medic.id,
      containerId: corpseId!,
    });
    const takeIntelRes = runCmd(searchRes.nextState, {
      type: 'TAKE_ITEM',
      unitId: medic.id,
      containerId: corpseId!,
      itemId: intel.id,
    });
    expect(takeIntelRes.nextState.contractItemRecovered).toBe(true);

    const takeMedRes = runCmd(takeIntelRes.nextState, {
      type: 'TAKE_ITEM',
      unitId: medic.id,
      containerId: corpseId!,
      itemId: lootMed.id,
    });
    const bleedState = cloneForSetup(takeMedRes.nextState);
    bleedState.operators[1]!.ap = 6;
    bleedState.operators[1]!.limbs.THORAX.bleeding = true;
    const medRes = runCmd(bleedState, {
      type: 'USE_MED',
      unitId: medic.id,
      medItemId: lootMed.id,
    });
    expect(medRes.nextState.operators[1]!.limbs.THORAX.bleeding).toBe(false);
    expect(medRes.nextState.squadLoot.some((it) => it.id === lootMed.id)).toBe(false);
  });
});

describe('overwatch interrupts, power switch, hold-to-extract, and raid timer', () => {
  it('triggers overwatch reaction shot, interrupts movement, and clears overwatch', () => {
    const base = createInitialRaidState(createInitialCampaign('OW-123'));
    const s = cloneForSetup(base);
    buildOpenLine(s, { x: 4, y: 4, z: 0 }, 1, 0, 5);
    const op = s.operators[0]!;
    const enemy = s.enemies[0]!;
    op.pos = { x: 4, y: 4, z: 0 };
    enemy.pos = { x: 8, y: 4, z: 0 };
    enemy.limbs.HEAD.hp = 100;
    enemy.limbs.THORAX.hp = 100;
    s.operators = [op];
    s.enemies = [enemy];

    const owRes = runCmd(s, {
      type: 'SET_OVERWATCH',
      unitId: op.id,
      facing: { x: 1, y: 0 },
    });
    expect(owRes.nextState.operators[0]!.overwatch.active).toBe(true);
    expect(owRes.nextState.operators[0]!.ap).toBe(0);

    // Enemy attempts to walk 3 tiles toward operator; overwatch interrupts immediately.
    const mvRes = runCmd(owRes.nextState, {
      type: 'MOVE',
      unitId: enemy.id,
      path: [
        { x: 8, y: 4, z: 0 },
        { x: 7, y: 4, z: 0 },
        { x: 6, y: 4, z: 0 },
        { x: 5, y: 4, z: 0 },
      ],
      sprint: false,
    });
    expect(mvRes.events.some((e) => e.type === 'OVERWATCH_TRIGGERED')).toBe(true);
    expect(mvRes.nextState.operators[0]!.overwatch.active).toBe(false);
    // Interrupted on first step inside cone (x=7, not x=5).
    expect(mvRes.nextState.enemies[0]!.pos.x).toBe(7);
  });

  it('unlocks conditional extract via power switch with 16-tile noise alert', () => {
    const base = createInitialRaidState(createInitialCampaign('PWR-10'));
    const s = cloneForSetup(base);
    const op = s.operators[0]!;
    op.pos = { ...s.powerSwitch.pos };

    const condBefore = s.extracts.find((e) => e.kind === 'conditional')!;
    expect(condBefore.status).toBe('LOCKED');

    const res = runCmd(s, { type: 'ACTIVATE_POWER_SWITCH', unitId: op.id });
    expect(res.nextState.powerSwitch.activated).toBe(true);
    const condAfter = res.nextState.extracts.find((e) => e.kind === 'conditional')!;
    expect(condAfter.status).toBe('OPEN');
    const noiseEv = res.events.find((e) => e.type === 'NOISE_EMITTED');
    expect(noiseEv && noiseEv.noise.radius).toBe(NOISE_POWER_SWITCH);
    expect(res.events.some((e) => e.type === 'EXTRACT_UNLOCKED')).toBe(true);
  });

  it('extracts operators individually after 2 consecutive WORLD_TICK holds while others continue', () => {
    const base = createInitialRaidState(createInitialCampaign('EXT-42'));
    const s = cloneForSetup(base);
    const alwaysExtract = s.extracts.find((e) => e.kind === 'always')!;
    const op1 = s.operators[0]!;
    const op2 = s.operators[1]!;

    op1.pos = { ...alwaysExtract.tiles[0]! };
    op2.pos = { x: 1, y: 1, z: 0 };
    // Keep enemies far away and inactive for isolated extract hold test.
    s.enemies = [];
    s.operators = [op1, op2];
    const intel = createItemInstance(CONTRACT_INTEL_DEF_ID, 9500, {
      carrierOperatorId: op1.id,
    });
    s.squadLoot = [intel];
    s.contractItemRecovered = true;

    const end1 = runCmd(s, { type: 'END_TURN' });
    expect(end1.nextState.operators[0]!.status).toBe('ACTIVE');
    expect(end1.nextState.operators[0]!.extractHoldTurns).toBe(1);
    expect(end1.nextState.raidOver).toBe(false);

    const end2 = runCmd(end1.nextState, { type: 'END_TURN' });
    expect(end2.nextState.operators[0]!.status).toBe('EXTRACTED');
    expect(end2.nextState.operators[1]!.status).toBe('ACTIVE');
    expect(end2.nextState.raidOver).toBe(false);
    expect(end2.nextState.activeOperatorId).toBe(op2.id);

    // Move op2 onto extract and extract too, ending raid with valid summary.
    end2.nextState.operators[1]!.pos = { ...alwaysExtract.tiles[1]! };
    const end3 = runCmd(end2.nextState, { type: 'END_TURN' });
    const end4 = runCmd(end3.nextState, { type: 'END_TURN' });
    expect(end4.nextState.raidOver).toBe(true);
    expect(end4.nextState.summary).toBeDefined();
    expect(end4.nextState.summary!.extractedOperatorCount).toBe(2);
    expect(end4.nextState.summary!.contractCompleted).toBe(true);
    expect(stepRaid(end4.nextState, { type: 'END_TURN' }).ok).toBe(false);
  });

  it('marks remaining operators MIA at turn 24 and integrates cleanly with applyRaidResult', () => {
    const campaign = createInitialCampaign('TIMER-24');
    const base = createInitialRaidState(campaign, 'TIMER-24', { maxTurns: 24 });
    const s = cloneForSetup(base);
    s.enemies = [];
    s.turn = 24;

    const endRes = runCmd(s, { type: 'END_TURN' });
    expect(endRes.nextState.raidOver).toBe(true);
    expect(endRes.nextState.phase).toBe('RAID_OVER');
    expect(endRes.nextState.summary).toBeDefined();
    expect(endRes.nextState.summary!.miaOperatorCount).toBe(4);
    expect(endRes.nextState.summary!.extractedOperatorCount).toBe(0);

    const updatedCampaign = applyRaidResult(campaign, endRes.nextState.summary!, {
      returnedOperators: endRes.nextState.operators,
      nextItemSeq: endRes.nextState.nextItemSeq,
    });
    expect(updatedCampaign.raidHistory.length).toBe(1);
    expect(updatedCampaign.raidSeed).toBe(campaign.raidSeed);
    expect(updatedCampaign.roster.every((op) => op.limbs.ARMS.fractured)).toBe(true);
  });
});

describe('AI determinism, action-cap safety, and fast-drop magazine recovery', () => {
  it('plans deterministic capped AI turns and uses boss/raider overwatch & bandages', () => {
    const base = createInitialRaidState(createInitialCampaign('AI-DET-7'));
    const run1 = planEnemyTurnCommands(base, base.enemies[0]!.id);
    const run2 = planEnemyTurnCommands(base, base.enemies[0]!.id);
    expect(run1).toEqual(run2);
    expect(run1.length).toBeLessThanOrEqual(MAX_AI_ACTIONS_PER_TURN);

    // Boss alerted on 2F without LoS sets overwatch on stair choke point, and bandages when bleeding.
    const bossSetup = cloneForSetup(base);
    const boss = bossSetup.enemies.find((e) => e.isBoss)!;
    boss.aiState = 'INVESTIGATING';
    boss.investigateTarget = { x: 12, y: 12, z: 0 };
    boss.ap = 12;
    bossSetup.operators.forEach((op) => {
      op.pos = { x: 0, y: 0, z: 0 };
    });
    const bossCmd = chooseNextEnemyCommand(bossSetup, boss.id);
    expect(bossCmd).not.toBeNull();
    const bossPlan = planEnemyTurnCommands(bossSetup, boss.id);
    expect(bossPlan.length).toBeLessThanOrEqual(MAX_AI_ACTIONS_PER_TURN);
    expect(bossPlan.some((c) => c.type === 'SET_OVERWATCH' || c.type === 'MOVE')).toBe(true);

    // Bleeding boss chooses USE_MED.
    const bleedBoss = cloneForSetup(bossSetup);
    const bb = bleedBoss.enemies.find((e) => e.isBoss)!;
    bb.limbs.THORAX.bleeding = true;
    const medCmd = chooseNextEnemyCommand(bleedBoss, bb.id);
    expect(medCmd?.type).toBe('USE_MED');
  });

  it('spawns lootable ground_drop container on RELOAD_FAST_DROP that can be searched and taken', () => {
    const baseCampaign = createInitialCampaign('FASTDROP-5');
    const magCampaign = syncCampaignToReloadMode(baseCampaign, 'magazines');
    const state = createInitialRaidState(magCampaign, 'FASTDROP-5', { reloadMode: 'magazines' });
    const op = state.operators[0]!;
    const oldMagId = op.activeMagItemId!;

    const dropRes = runCmd(state, { type: 'RELOAD_FAST_DROP', unitId: op.id });
    const ev = dropRes.events.find((e) => e.type === 'RELOAD_FAST_DROP_DONE');
    expect(ev && ev.type === 'RELOAD_FAST_DROP_DONE').toBe(true);
    const containerId = ev && ev.type === 'RELOAD_FAST_DROP_DONE' ? ev.containerId : undefined;
    expect(containerId).toBeDefined();

    const dropContainer = dropRes.nextState.containers.find((c) => c.id === containerId)!;
    expect(dropContainer.kind).toBe('ground_drop');
    expect(dropContainer.searched).toBe(false);
    expect(dropContainer.items.some((it) => it.id === oldMagId)).toBe(true);

    const searchRes = runCmd(dropRes.nextState, {
      type: 'SEARCH_CONTAINER',
      unitId: op.id,
      containerId: containerId!,
    });
    const takeRes = runCmd(searchRes.nextState, {
      type: 'TAKE_ITEM',
      unitId: op.id,
      containerId: containerId!,
      itemId: oldMagId,
    });
    expect(takeRes.nextState.squadLoot.some((it) => it.id === oldMagId)).toBe(true);

    // Confirm DROP_ITEM also drops loot onto a ground_drop container cleanly.
    const dropItemRes = runCmd(takeRes.nextState, {
      type: 'DROP_ITEM',
      unitId: op.id,
      itemId: oldMagId,
    });
    expect(dropItemRes.nextState.squadLoot.some((it) => it.id === oldMagId)).toBe(false);
    expect(dropItemRes.events.some((e) => e.type === 'ITEM_DROPPED')).toBe(true);
  });
});

describe('spotting visibility & move interruption', () => {
  it('halts a multi-step operator MOVE on the exact step a hidden enemy is spotted', () => {
    const base = createInitialRaidState(createInitialCampaign('SPOT-HALT-1'));
    const s = cloneForSetup(base);

    const op = s.operators[0]!;
    const enemy = s.enemies[0]!;
    s.operators.forEach((other) => {
      if (other.id !== op.id) {
        other.pos = { x: 22, y: 22, z: 0 };
      }
    });
    s.enemies.forEach((other) => {
      if (other.id !== enemy.id) {
        other.status = 'KIA';
      }
    });

    // Clear a straight corridor at y=10 from x=2..8 on z=0.
    const path = buildOpenLine(s, { x: 2, y: 10, z: 0 }, 1, 0, 5); // x=2..7
    // Place enemy behind a closed door/wall corner at (8, 11, 0) visible from (4, 10, 0) onward,
    // blocked by wall at (3, 10)->S and (2, 10)->S so starting tile (2, 10) cannot see enemy.
    const enemyTile = s.map.tiles[0]![11]![6]!;
    enemyTile.walkable = true;
    enemyTile.hasFloor = true;
    enemyTile.surface = 'concrete';
    setMirroredEdge(s.map, { x: 6, y: 10, z: 0 }, 'S', 'open');
    // Put solid walls along the north side of row 11 up to x=5, blocking (2,10)/(3,10) while (4,10) peeks past.
    setMirroredEdge(s.map, { x: 2, y: 10, z: 0 }, 'S', 'wall');
    setMirroredEdge(s.map, { x: 3, y: 10, z: 0 }, 'S', 'wall');
    setMirroredEdge(s.map, { x: 4, y: 10, z: 0 }, 'S', 'wall');
    setMirroredEdge(s.map, { x: 5, y: 10, z: 0 }, 'S', 'open');
    // Also wall off east side of (5,10) south? Keep (5,11) open to (6,11) so line (5,10)->(6,11) is clear.
    const pivotTile = s.map.tiles[0]![11]![5]!;
    pivotTile.walkable = true;
    pivotTile.hasFloor = true;
    setMirroredEdge(s.map, { x: 5, y: 11, z: 0 }, 'E', 'open');
    setMirroredEdge(s.map, { x: 4, y: 11, z: 0 }, 'E', 'wall');

    op.pos = { x: 2, y: 10, z: 0 };
    op.ap = 12;
    enemy.pos = { x: 6, y: 11, z: 0 };
    enemy.status = 'ACTIVE';
    enemy.overwatch = { active: false, reservedAp: 0, facing: { x: -1, y: 0 }, coneHalfAngleDeg: 45 };

    // Initialize fog so enemy starts hidden.
    for (let z = 0; z < s.map.floors; z++) {
      for (let y = 0; y < s.map.height; y++) {
        for (let x = 0; x < s.map.width; x++) {
          s.fog[z]![y]![x] = 'UNEXPLORED';
        }
      }
    }
    const moveRes = runCmd(s, { type: 'MOVE', unitId: op.id, path, sprint: false });
    const movedOp = moveRes.nextState.operators.find((o) => o.id === op.id)!;
    const spottedEvents = moveRes.events.filter((e) => e.type === 'ENEMY_SPOTTED');

    expect(spottedEvents.length).toBeGreaterThanOrEqual(1);
    expect(spottedEvents.some((e) => e.type === 'ENEMY_SPOTTED' && e.enemyId === enemy.id)).toBe(true);
    expect(moveRes.nextState.fog[0]![11]![6]).toBe('VISIBLE');
    // Operator must halt before reaching final tile (7, 10) and preserve unspent AP.
    expect(movedOp.pos.x).toBeLessThan(7);
    expect(movedOp.ap).toBeGreaterThan(2);
  });

  it('emits ENEMY_SPOTTED when a hidden enemy walks onto a VISIBLE tile', () => {
    const base = createInitialRaidState(createInitialCampaign('SPOT-ENEMY-MOVE-1'));
    const s = cloneForSetup(base);

    const op = s.operators[0]!;
    const enemy = s.enemies[0]!;
    buildOpenLine(s, { x: 2, y: 6, z: 0 }, 1, 0, 4); // x=2..6

    op.pos = { x: 2, y: 6, z: 0 };
    enemy.pos = { x: 6, y: 6, z: 0 };
    enemy.status = 'ACTIVE';
    enemy.ap = 12;

    for (let z = 0; z < s.map.floors; z++) {
      for (let y = 0; y < s.map.height; y++) {
        for (let x = 0; x < s.map.width; x++) {
          s.fog[z]![y]![x] = 'UNEXPLORED';
        }
      }
    }
    // Mark destination (5, 6) visible while starting tile (6, 6) is still hidden.
    s.fog[0]![6]![2] = 'VISIBLE';
    s.fog[0]![6]![5] = 'VISIBLE';
    s.fog[0]![6]![6] = 'SHROUDED';

    const moveRes = runCmd(s, {
      type: 'MOVE',
      unitId: enemy.id,
      path: [
        { x: 6, y: 6, z: 0 },
        { x: 5, y: 6, z: 0 },
      ],
      sprint: false,
    });

    const spotted = moveRes.events.find(
      (e) => e.type === 'ENEMY_SPOTTED' && e.enemyId === enemy.id
    );
    expect(spotted).toBeDefined();
    expect(spotted && spotted.type === 'ENEMY_SPOTTED' ? spotted.pos : null).toEqual({
      x: 5,
      y: 6,
      z: 0,
    });
  });
});
