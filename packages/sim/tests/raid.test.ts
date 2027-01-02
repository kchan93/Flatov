import { describe, expect, it } from 'vitest';
import {
  BASE_LOOT_POUCH_SLOTS,
  BASE_POCKET_SLOTS,
  CONTRACT_INTEL_DEF_ID,
  MAX_AI_ACTIONS_PER_TURN,
  NOISE_DOOR_BREACH,
  NOISE_DOOR_QUIET,
  NOISE_POWER_SWITCH,
  NOISE_UNLOAD_MAG,
  SEARCH_CONTAINER_AP_COST,
  TAKE_ITEM_AP_COST,
  applyRaidResult,
  canEnemySeePos,
  chooseNextEnemyCommand,
  createInitialCampaign,
  createInitialRaidState,
  createItemInstance,
  createReplayLog,
  edgeStep,
  findPath,
  getBackpackCapacitySlots,
  getExtractStatus,
  getItemSlotSize,
  getOperatorBackpackSpace,
  getOperatorEncumbrance,
  getOperatorLootUsedSlots,
  getOperatorMaxCarryCapacityG,
  getOperatorRigSpace,
  getOperatorVisionRange,
  getRigUsedSlots,
  getSearchContainerApCost,
  getShotApCost,
  getSquadWeightSummary,
  getThrowableAoeTiles,
  getThrowableDef,
  getWeaponDef,
  hashRaidState,
  planEnemyTurnCommands,
  previewMove,
  previewOverwatch,
  previewShot,
  previewThrow,
  sanitizeCampaignState,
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
  it('initializes 40x40x2 map, squad, enemies, 2F intel desk, switch, extracts, and FoW', () => {
    const campaign = createInitialCampaign('FLATOV-1042');
    const state = createInitialRaidState(campaign);

    expect(state.map.width).toBe(40);
    expect(state.map.height).toBe(40);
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
    expect(scavs.length).toBeGreaterThanOrEqual(8);
    expect(scavs.length).toBeLessThanOrEqual(10);
    expect(raiders.length).toBe(2);
    expect(bosses.length).toBe(1);

    const intelDesk = state.containers.find((c) => c.kind === 'intel_desk' && c.pos.z === 1);
    expect(intelDesk).toBeDefined();
    expect(intelDesk!.items.some((it) => it.defId === CONTRACT_INTEL_DEF_ID)).toBe(true);

    expect(state.extracts.length).toBe(2);
    expect(state.extracts.some((e) => e.kind === 'always' && e.status === 'OPEN')).toBe(true);
    expect(state.extracts.some((e) => e.kind === 'conditional' && e.status === 'LOCKED')).toBe(true);
    expect(state.powerSwitch.activated).toBe(false);

    // Every operator starts with visible tile under foot and loaded physical magazine.
    let visibleCount = 0;
    for (const op of state.operators) {
      expect(state.fog[op.pos.z]![op.pos.y]![op.pos.x]).toBe('VISIBLE');
      expect(op.activeMagItemId).toBeDefined();
      const activeMag = op.loadout.rigMags.find((m) => m.id === op.activeMagItemId);
      expect(activeMag?.loadedCount ?? 0).toBeGreaterThan(0);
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

    expect(campaign.reloadMode).toBe('magazines');
  });
});

describe('magazines replay determinism', () => {
  it('replays identical scripted raids with byte-identical hashes in magazines mode', () => {
    const campaign = createInitialCampaign('REPLAY-77');
    const initial = createInitialRaidState(campaign, 'REPLAY-77', { reloadMode: 'magazines' });
    const op = initial.operators[0]!;
    const op2 = initial.operators[1]!;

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
        if (cand.x < 0 || cand.y < 0 || cand.x >= cur.map.width || cand.y >= cur.map.height) continue;
        if (occupied.has(`${cand.x},${cand.y},${cand.z}`)) continue;
        const p = findPath(cur.map, op.pos, cand, { occupiedKeys: occupied });
        if (p && p.totalAp <= 4) dest = cand;
      }
    }
    expect(dest).not.toBeNull();
    const mvPreview = previewMove(cur, op.id, dest!, false);
    expect(mvPreview.ok).toBe(true);
    apply({ type: 'MOVE', unitId: op.id, path: mvPreview.path, sprint: false });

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
      const eMag = kiaState.enemies[0]!.loadout.rigMags.find(
        (m) => m.id === kiaState.enemies[0]!.activeMagItemId
      );
      if (eMag) eMag.loadedCount = 24;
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

describe('Tarkov rigs, backpacks, mid-raid equip, transfers, and mag unload/load', () => {
  it('enforces per-operator backpack and rig slot limits on TAKE_ITEM and REASSIGN_LOOT_CARRIER', () => {
    const campaign = syncCampaignToReloadMode(createInitialCampaign('FLATOV-INV-SLOTS'), 'magazines');
    const state = createInitialRaidState(campaign);
    const op0 = state.operators[0]!;
    const op1 = state.operators[1]!;
    const op2 = state.operators[2]!;

    // Strip op0 and op1 backpacks so both only have BASE_LOOT_POUCH_SLOTS (2s).
    op0.loadout.backpack = null;
    op1.loadout.backpack = null;
    expect(getBackpackCapacitySlots(op0.loadout)).toBe(BASE_LOOT_POUCH_SLOTS);
    expect(getBackpackCapacitySlots(op1.loadout)).toBe(BASE_LOOT_POUCH_SLOTS);

    // Strip op0's rig so op0 only has BASE_POCKET_SLOTS (4s) and clear rig contents to test cleanly.
    op0.loadout.rig = null;
    op0.loadout.rigMags = [];
    op0.loadout.meds = [];
    op0.loadout.ammoPool = [];
    op0.loadout.throwables = [];
    op0.ap = 20;

    const intel = createItemInstance('val_intel_folder', 9001); // 2s valuable
    const radio = createItemInstance('val_radio', 9002); // 2s valuable
    const ifak1 = createItemInstance('med_ifak', 9003, { charges: 2 }); // 2s med
    const ifak2 = createItemInstance('med_ifak', 9004, { charges: 2 }); // 2s med
    const bandage = createItemInstance('med_bandage', 9005, { charges: 1 }); // 1s med

    state.containers.push({
      id: 'ctr_slot_test',
      pos: { ...op0.pos },
      kind: 'crate',
      label: 'Slot Test Crate',
      searched: true,
      items: [intel, radio, ifak1, ifak2, bandage],
    });

    // First 2-slot item fits in op0 base pouch (2/2).
    const take1 = runCmd(state, {
      type: 'TAKE_ITEM',
      unitId: op0.id,
      containerId: 'ctr_slot_test',
      itemId: intel.id,
    });
    expect(getOperatorBackpackSpace(op0.id, take1.nextState.operators[0]!.loadout, take1.nextState.squadLoot).usedSlots).toBe(2);

    // Second 2-slot item is rejected because base pouch is full (2/2).
    const take2Fail = stepRaid(take1.nextState, {
      type: 'TAKE_ITEM',
      unitId: op0.id,
      containerId: 'ctr_slot_test',
      itemId: radio.id,
    });
    expect(take2Fail.ok).toBe(false);
    expect(take2Fail.error).toMatch(/backpack/i);

    // Taking a non-rig valuable into rig is rejected.
    const takeValToRig = stepRaid(take1.nextState, {
      type: 'TAKE_ITEM',
      unitId: op0.id,
      containerId: 'ctr_slot_test',
      itemId: radio.id,
      destination: 'rig',
    });
    expect(takeValToRig.ok).toBe(false);
    expect(takeValToRig.error).toMatch(/rig/i);

    // Taking two 2s IFAKs into 4s base pockets succeeds; extra 1s bandage fails.
    const rig1 = runCmd(take1.nextState, {
      type: 'TAKE_ITEM',
      unitId: op0.id,
      containerId: 'ctr_slot_test',
      itemId: ifak1.id,
      destination: 'rig',
    });
    const rig2 = runCmd(rig1.nextState, {
      type: 'TAKE_ITEM',
      unitId: op0.id,
      containerId: 'ctr_slot_test',
      itemId: ifak2.id,
      destination: 'rig',
    });
    expect(getRigUsedSlots(rig2.nextState.operators[0]!.loadout)).toBe(BASE_POCKET_SLOTS);

    const rigFull = stepRaid(rig2.nextState, {
      type: 'TAKE_ITEM',
      unitId: op0.id,
      containerId: 'ctr_slot_test',
      itemId: bandage.id,
      destination: 'rig',
    });
    expect(rigFull.ok).toBe(false);
    expect(rigFull.error).toMatch(/rig/i);

    // Reassigning intel to op1 when op1's base pouch is already full fails.
    const prefilled = rig2.nextState;
    prefilled.squadLoot.push(createItemInstance('val_radio', 9006, { carrierOperatorId: op1.id }));
    const reassignFail = stepRaid(prefilled, {
      type: 'REASSIGN_LOOT_CARRIER',
      itemId: intel.id,
      newCarrierOperatorId: op1.id,
    });
    expect(reassignFail.ok).toBe(false);
    expect(reassignFail.error).toMatch(/full/i);

    // Reassigning intel to op2 (who still has pack_daypack: 14 slots) succeeds.
    const reassignOk = runCmd(prefilled, {
      type: 'REASSIGN_LOOT_CARRIER',
      itemId: intel.id,
      newCarrierOperatorId: op2.id,
    });
    expect(reassignOk.nextState.squadLoot.find((it) => it.id === intel.id)?.carrierOperatorId).toBe(op2.id);
  });

  it('supports mid-raid EQUIP_RAID_ITEM swaps and blocks unsafe downgrades or drops', () => {
    const campaign = syncCampaignToReloadMode(createInitialCampaign('FLATOV-INV-EQUIP'), 'magazines');
    const state = createInitialRaidState(campaign);
    const op0 = state.operators[0]!;
    op0.ap = 20;

    const prevRigId = op0.loadout.rig!.id;
    const prevPackId = op0.loadout.backpack!.id;

    const assaultRig = createItemInstance('rig_assault', 9101);
    const raidPack = createItemInstance('pack_raid', 9102);
    const scavRig = createItemInstance('rig_scav_vest', 9103);
    const slingPack = createItemInstance('pack_sling', 9104);

    state.containers.push({
      id: 'ctr_equip_test',
      pos: { ...op0.pos },
      kind: 'corpse',
      label: 'Commander Rig',
      searched: true,
      items: [assaultRig, raidPack, scavRig, slingPack],
    });

    const equipRig = runCmd(state, {
      type: 'EQUIP_RAID_ITEM',
      unitId: op0.id,
      slot: 'rig',
      source: 'container',
      containerId: 'ctr_equip_test',
      itemId: assaultRig.id,
    });
    const afterRigOp = equipRig.nextState.operators[0]!;
    expect(afterRigOp.ap).toBe(19);
    expect(afterRigOp.loadout.rig?.defId).toBe('rig_assault');
    expect(getOperatorRigSpace(afterRigOp.loadout).maxSlots).toBe(BASE_POCKET_SLOTS + 16);
    expect(
      equipRig.nextState.containers.find((c) => c.id === 'ctr_equip_test')!.items.some((i) => i.id === prevRigId)
    ).toBe(true);

    const equipPack = runCmd(equipRig.nextState, {
      type: 'EQUIP_RAID_ITEM',
      unitId: op0.id,
      slot: 'backpack',
      source: 'container',
      containerId: 'ctr_equip_test',
      itemId: raidPack.id,
    });
    const cur = equipPack.nextState;
    const afterPackOp = cur.operators[0]!;
    expect(afterPackOp.ap).toBe(18);
    expect(afterPackOp.loadout.backpack?.defId).toBe('pack_raid');
    expect(getBackpackCapacitySlots(afterPackOp.loadout)).toBe(BASE_LOOT_POUCH_SLOTS + 20);
    expect(afterPackOp.carryCapacityG).toBe(
      getOperatorMaxCarryCapacityG(afterPackOp.role, afterPackOp.level, afterPackOp.loadout)
    );
    expect(
      cur.containers.find((c) => c.id === 'ctr_equip_test')!.items.some((i) => i.id === prevPackId)
    ).toBe(true);

    // Fill backpack with 12 slots (> sling pack's 8 slots and > base pouch 2 slots).
    for (let i = 0; i < 4; i++) {
      cur.squadLoot.push(
        createItemInstance('val_gpu', 9200 + i, { carrierOperatorId: op0.id }) // 3s each = 12s
      );
    }
    expect(getOperatorLootUsedSlots(op0.id, cur.squadLoot)).toBe(12);

    const packDowngradeFail = stepRaid(cur, {
      type: 'EQUIP_RAID_ITEM',
      unitId: op0.id,
      slot: 'backpack',
      source: 'container',
      containerId: 'ctr_equip_test',
      itemId: slingPack.id,
    });
    expect(packDowngradeFail.ok).toBe(false);
    expect(packDowngradeFail.error).toMatch(/too small/i);

    const packDropFail = stepRaid(cur, {
      type: 'DROP_ITEM',
      unitId: op0.id,
      itemId: raidPack.id,
    });
    expect(packDropFail.ok).toBe(false);
    expect(packDropFail.error).toMatch(/backpack/i);

    // Fill rig beyond scavRig's 10 slots (4 base + 6 rig) and verify downgrade & drop fail.
    afterPackOp.loadout.meds.push(
      createItemInstance('med_ifak', 9210, { charges: 2 }),
      createItemInstance('med_ifak', 9211, { charges: 2 })
    );
    expect(getRigUsedSlots(afterPackOp.loadout)).toBeGreaterThan(BASE_POCKET_SLOTS + 6);

    const rigDowngradeFail = stepRaid(cur, {
      type: 'EQUIP_RAID_ITEM',
      unitId: op0.id,
      slot: 'rig',
      source: 'container',
      containerId: 'ctr_equip_test',
      itemId: scavRig.id,
    });
    expect(rigDowngradeFail.ok).toBe(false);
    expect(rigDowngradeFail.error).toMatch(/too small/i);

    const rigDropFail = stepRaid(cur, {
      type: 'DROP_ITEM',
      unitId: op0.id,
      itemId: assaultRig.id,
    });
    expect(rigDropFail.ok).toBe(false);
    expect(rigDropFail.error).toMatch(/rig/i);
  });

  it('transfers items between rig and backpack at 0 AP without silently auto-reloading', () => {
    const campaign = syncCampaignToReloadMode(createInitialCampaign('FLATOV-INV-XFER'), 'magazines');
    const state = createInitialRaidState(campaign);
    const op0 = state.operators[0]!;
    const startAp = op0.ap;
    const med = op0.loadout.meds[0]!;
    const activeMagId = op0.activeMagItemId!;
    expect(activeMagId).toBeTruthy();

    // Transfer med Rig -> Backpack (0 AP)
    const toPack = runCmd(state, {
      type: 'TRANSFER_RAID_ITEM',
      unitId: op0.id,
      itemId: med.id,
      to: 'backpack',
    });
    expect(toPack.nextState.operators[0]!.ap).toBe(startAp);
    expect(toPack.nextState.operators[0]!.loadout.meds.some((m) => m.id === med.id)).toBe(false);
    expect(
      toPack.nextState.squadLoot.some((it) => it.id === med.id && it.carrierOperatorId === op0.id)
    ).toBe(true);

    // Transfer med Backpack -> Rig (0 AP)
    const backToRig = runCmd(toPack.nextState, {
      type: 'TRANSFER_RAID_ITEM',
      unitId: op0.id,
      itemId: med.id,
      to: 'rig',
    });
    expect(backToRig.nextState.operators[0]!.ap).toBe(startAp);
    expect(backToRig.nextState.operators[0]!.loadout.meds.some((m) => m.id === med.id)).toBe(true);
    expect(backToRig.nextState.squadLoot.some((it) => it.id === med.id)).toBe(false);

    // Moving the active mag to backpack clears activeMagItemId without auto-seating another mag for 0 AP.
    const movedActive = runCmd(backToRig.nextState, {
      type: 'TRANSFER_RAID_ITEM',
      unitId: op0.id,
      itemId: activeMagId,
      to: 'backpack',
    });
    expect(movedActive.nextState.operators[0]!.ap).toBe(startAp);
    expect(movedActive.nextState.operators[0]!.activeMagItemId).toBeUndefined();

    // Moving it back to rig also does NOT silently auto-seat it at 0 AP.
    const restored = runCmd(movedActive.nextState, {
      type: 'TRANSFER_RAID_ITEM',
      unitId: op0.id,
      itemId: activeMagId,
      to: 'rig',
    });
    expect(restored.nextState.operators[0]!.activeMagItemId).toBeUndefined();

    // Slot enforcement rejects transfers when destination is full.
    const fullState = restored.nextState;
    fullState.operators[0]!.loadout.backpack = null;
    fullState.squadLoot.push(
      createItemInstance('val_intel_folder', 9301, { carrierOperatorId: op0.id })
    );
    const fullFail = stepRaid(fullState, {
      type: 'TRANSFER_RAID_ITEM',
      unitId: op0.id,
      itemId: med.id,
      to: 'backpack',
    });
    expect(fullFail.ok).toBe(false);
    expect(fullFail.error).toMatch(/backpack/i);
  });

  it('supports in-raid UNLOAD_MAG (2 AP) followed by PACK_MAG (4 AP) ammo grade swap', () => {
    const campaign = syncCampaignToReloadMode(createInitialCampaign('FLATOV-INV-MAG'), 'magazines');
    const state = createInitialRaidState(campaign);
    const op0 = state.operators[0]!;
    op0.ap = 8;

    const targetMag = op0.loadout.rigMags[0]!;
    const initialLoaded = targetMag.loadedCount ?? 0;
    const initialAmmo = targetMag.loadedAmmoDefId!;
    expect(initialLoaded).toBeGreaterThan(0);

    // Give op0 compatible AP rounds (Pointman uses 12ga Saiga-12).
    const apAmmoId = 'ammo_12ga_ap20';
    op0.loadout.ammoPool.push(createItemInstance(apAmmoId, 9401, { quantity: 16 }));
    const fmjBefore = op0.loadout.ammoPool
      .filter((a) => a.defId === initialAmmo)
      .reduce((sum, a) => sum + (a.quantity ?? 0), 0);

    const unloaded = runCmd(state, {
      type: 'UNLOAD_MAG',
      unitId: op0.id,
      magItemId: targetMag.id,
    });
    const afterUnloadOp = unloaded.nextState.operators[0]!;
    expect(afterUnloadOp.ap).toBe(6);
    expect(unloaded.events.some((e) => e.type === 'MAG_UNLOADED' && e.roundsRemoved === initialLoaded)).toBe(true);
    expect(
      unloaded.events.some((e) => e.type === 'NOISE_EMITTED' && e.noise.radius === NOISE_UNLOAD_MAG)
    ).toBe(true);

    const emptiedMag = afterUnloadOp.loadout.rigMags.find((m) => m.id === targetMag.id)!;
    expect(emptiedMag.loadedCount).toBe(0);
    expect(emptiedMag.loadedAmmoDefId).toBeUndefined();
    const fmjAfter = afterUnloadOp.loadout.ammoPool
      .filter((a) => a.defId === initialAmmo)
      .reduce((sum, a) => sum + (a.quantity ?? 0), 0);
    expect(fmjAfter).toBe(fmjBefore + initialLoaded);

    const packed = runCmd(unloaded.nextState, {
      type: 'PACK_MAG',
      unitId: op0.id,
      magItemId: targetMag.id,
      ammoDefId: apAmmoId,
    });
    const afterPackOp = packed.nextState.operators[0]!;
    expect(afterPackOp.ap).toBe(2);
    expect(packed.events.some((e) => e.type === 'MAG_PACKED' && e.ammoDefId === apAmmoId)).toBe(true);
    const apMag = afterPackOp.loadout.rigMags.find((m) => m.id === targetMag.id)!;
    expect(apMag.loadedAmmoDefId).toBe(apAmmoId);
    expect(apMag.loadedCount).toBeGreaterThan(0);

    // Overflow check: if rig is full on UNLOAD_MAG, rounds spill into operator's backpack.
    const overflowState = createInitialRaidState(
      syncCampaignToReloadMode(createInitialCampaign('FLATOV-INV-OVF'), 'magazines')
    );
    const ovfOp = overflowState.operators[0]!;
    ovfOp.ap = 6;
    ovfOp.loadout.ammoPool = [];
    ovfOp.loadout.meds = [
      createItemInstance('med_ifak', 9450, { charges: 2 }),
      createItemInstance('med_ifak', 9451, { charges: 2 }),
      createItemInstance('med_ifak', 9452, { charges: 2 }),
      createItemInstance('med_ifak', 9453, { charges: 2 }),
    ];
    expect(getOperatorRigSpace(ovfOp.loadout).freeSlots).toBe(0);
    const ovfMag = ovfOp.loadout.rigMags[0]!;
    const ovfRounds = ovfMag.loadedCount ?? 0;
    const ovfRes = runCmd(overflowState, {
      type: 'UNLOAD_MAG',
      unitId: ovfOp.id,
      magItemId: ovfMag.id,
    });
    expect(
      ovfRes.nextState.squadLoot.some(
        (it) => it.carrierOperatorId === ovfOp.id && it.defId === ovfMag.loadedAmmoDefId && it.quantity === ovfRounds
      )
    ).toBe(true);
  });

  it('replays UNLOAD_MAG, TRANSFER_RAID_ITEM, and EQUIP_RAID_ITEM deterministically', () => {
    const campaign = syncCampaignToReloadMode(createInitialCampaign('FLATOV-INV-01'), 'magazines');
    const initial = createInitialRaidState(campaign);
    const op0 = initial.operators[0]!;
    const medId = op0.loadout.meds[0]!.id;
    const spareMagId = op0.loadout.rigMags[1]!.id;
    const packId = op0.loadout.backpack!.id;
    expect(getItemSlotSize(op0.loadout.backpack!)).toBeGreaterThan(0);

    const cmds: RaidCommand[] = [];
    let cur = initial;
    const push = (cmd: RaidCommand) => {
      const res = runCmd(cur, cmd);
      cmds.push(cmd);
      cur = res.nextState;
    };

    push({ type: 'TRANSFER_RAID_ITEM', unitId: op0.id, itemId: medId, to: 'backpack' });
    push({ type: 'UNLOAD_MAG', unitId: op0.id, magItemId: spareMagId });
    push({ type: 'TRANSFER_RAID_ITEM', unitId: op0.id, itemId: medId, to: 'rig' });
    push({ type: 'DROP_ITEM', unitId: op0.id, itemId: packId });
    const dropContainer = cur.containers.find(
      (c) => c.kind === 'ground_drop' && c.items.some((i) => i.id === packId)
    )!;
    expect(dropContainer).toBeTruthy();
    push({
      type: 'EQUIP_RAID_ITEM',
      unitId: op0.id,
      slot: 'backpack',
      source: 'container',
      containerId: dropContainer.id,
      itemId: packId,
    });
    push({ type: 'END_TURN' });

    const hashBefore = hashRaidState(cur);
    const replayLog = createReplayLog(initial, cmds, cur);
    const verified = verifyReplay(JSON.parse(JSON.stringify(replayLog)));
    expect(verified.ok).toBe(true);
    expect(verified.actualHash).toBe(hashBefore);
    expect(verified.expectedHash).toBe(hashBefore);
  });

  it('keeps SEARCH_CONTAINER at 3 AP, makes TAKE_ITEM 0 AP for rig and backpack, and restricts DROP_ITEM to the carrier', () => {
    expect(SEARCH_CONTAINER_AP_COST).toBe(3);
    expect(TAKE_ITEM_AP_COST).toBe(0);

    const campaign = syncCampaignToReloadMode(createInitialCampaign('FLATOV-LOOT-0AP'), 'magazines');
    const state = createInitialRaidState(campaign);
    const op0 = state.operators[0]!;
    const op1 = state.operators[1]!;
    op0.ap = 3;
    op0.loadout.meds = [];
    op0.loadout.ammoPool = [];

    const valuable = createItemInstance('val_gold_watch', 9501);
    const bandage = createItemInstance('med_bandage', 9502, { charges: 1 });
    state.containers.push({
      id: 'ctr_free_pickup',
      pos: { ...op0.pos },
      kind: 'crate',
      label: 'Free Pickup Crate',
      searched: false,
      items: [valuable, bandage],
    });

    // Searching costs 3 AP, leaving op0 at 0 AP.
    const searched = runCmd(state, {
      type: 'SEARCH_CONTAINER',
      unitId: op0.id,
      containerId: 'ctr_free_pickup',
    });
    expect(searched.nextState.operators[0]!.ap).toBe(0);

    // Picking up to backpack costs 0 AP and works at 0 AP.
    const tookPack = runCmd(searched.nextState, {
      type: 'TAKE_ITEM',
      unitId: op0.id,
      containerId: 'ctr_free_pickup',
      itemId: valuable.id,
      destination: 'backpack',
    });
    expect(tookPack.nextState.operators[0]!.ap).toBe(0);
    expect(
      tookPack.nextState.squadLoot.some(
        (it) => it.id === valuable.id && it.carrierOperatorId === op0.id
      )
    ).toBe(true);

    // Picking up to rig also costs 0 AP and works at 0 AP.
    const tookRig = runCmd(tookPack.nextState, {
      type: 'TAKE_ITEM',
      unitId: op0.id,
      containerId: 'ctr_free_pickup',
      itemId: bandage.id,
      destination: 'rig',
    });
    expect(tookRig.nextState.operators[0]!.ap).toBe(0);
    expect(tookRig.nextState.operators[0]!.loadout.meds.some((m) => m.id === bandage.id)).toBe(true);

    // Non-carrier operator cannot drop an item held by op0; carrier op0 can.
    const wrongCarrierDrop = stepRaid(tookRig.nextState, {
      type: 'DROP_ITEM',
      unitId: op1.id,
      itemId: valuable.id,
    });
    expect(wrongCarrierDrop.ok).toBe(false);

    const carrierDrop = runCmd(tookRig.nextState, {
      type: 'DROP_ITEM',
      unitId: op0.id,
      itemId: valuable.id,
    });
    expect(carrierDrop.nextState.squadLoot.some((it) => it.id === valuable.id)).toBe(false);
  });
});

describe('enemy directional vision alerts and in-raid perks', () => {
  function clearCorridorRow(state: RaidState, xStart: number, xEnd: number, y: number, z = 0): void {
    for (let x = xStart; x <= xEnd; x++) {
      const tile = state.map.tiles[z]![y]![x]!;
      tile.walkable = true;
      tile.hasFloor = true;
      tile.stairTo = undefined;
      if (x < xEnd) {
        setMirroredEdge(state.map, { x, y, z }, 'E', 'open');
      }
    }
  }

  it('keeps patrol enemies unalerted behind their 120° cone, alerts on forward sight/proximity, and rotates on noise', () => {
    const campaign = syncCampaignToReloadMode(createInitialCampaign('FLATOV-VISION-01'), 'magazines');
    const state = createInitialRaidState(campaign);

    // Clear a flat open corridor at y = 12, x = 4..12 on floor 0, and place one PATROL enemy at (8,12,0) facing East (+1,0).
    clearCorridorRow(state, 4, 12, 12, 0);
    // Keep other operators & enemies far away / inactive so alerts are isolated.
    for (let i = 1; i < state.operators.length; i++) {
      state.operators[i]!.status = 'EXTRACTED';
    }
    const enemy = state.enemies[0]!;
    for (let i = 1; i < state.enemies.length; i++) {
      state.enemies[i]!.status = 'KIA';
    }
    enemy.status = 'ACTIVE';
    enemy.aiState = 'PATROL';
    enemy.pos = { x: 8, y: 12, z: 0 };
    enemy.facing = { x: 1, y: 0 };
    enemy.visionRange = 7;
    enemy.lastKnownTargetPos = undefined;
    enemy.investigateTarget = undefined;

    const op0 = state.operators[0]!;
    op0.pos = { x: 4, y: 12, z: 0 };
    op0.ap = 20;

    // Move behind the enemy (4,12 -> 5,12): 3 tiles behind, outside 120° cone and > 1 tile proximity.
    expect(canEnemySeePos(state.map, enemy, { x: 5, y: 12, z: 0 })).toBe(false);
    const sneak = runCmd(state, {
      type: 'MOVE',
      unitId: op0.id,
      path: [
        { x: 4, y: 12, z: 0 },
        { x: 5, y: 12, z: 0 },
      ],
      sprint: false,
    });
    const sneakEnemy = sneak.nextState.enemies[0]!;
    expect(sneakEnemy.aiState).toBe('PATROL');
    expect(sneakEnemy.facing).toEqual({ x: 1, y: 0 });
    expect(sneak.events.some((e) => e.type === 'ENEMY_ALERTED' && e.enemyId === enemy.id)).toBe(false);

    // Emit noise behind the enemy (sprinting 5,12 -> 6,12) -> switches to INVESTIGATING and turns West (-1,0).
    const noisy = runCmd(sneak.nextState, {
      type: 'MOVE',
      unitId: op0.id,
      path: [
        { x: 5, y: 12, z: 0 },
        { x: 6, y: 12, z: 0 },
      ],
      sprint: true,
    });
    const heardEnemy = noisy.nextState.enemies[0]!;
    expect(heardEnemy.aiState).toBe('INVESTIGATING');
    expect(heardEnemy.facing).toEqual({ x: -1, y: 0 });
    expect(noisy.events.some((e) => e.type === 'ENEMY_ALERTED' && e.enemyId === enemy.id && e.aiState === 'INVESTIGATING')).toBe(true);

    // Test forward 120° sight transition directly from PATROL.
    const frontState = createInitialRaidState(campaign);
    clearCorridorRow(frontState, 4, 13, 12, 0);
    for (let i = 1; i < frontState.operators.length; i++) {
      frontState.operators[i]!.status = 'EXTRACTED';
    }
    const fEnemy = frontState.enemies[0]!;
    for (let i = 1; i < frontState.enemies.length; i++) {
      frontState.enemies[i]!.status = 'KIA';
    }
    fEnemy.status = 'ACTIVE';
    fEnemy.aiState = 'PATROL';
    fEnemy.pos = { x: 8, y: 12, z: 0 };
    fEnemy.facing = { x: 1, y: 0 };
    fEnemy.visionRange = 7;
    fEnemy.lastKnownTargetPos = undefined;
    fEnemy.investigateTarget = undefined;

    const fOp = frontState.operators[0]!;
    fOp.pos = { x: 13, y: 12, z: 0 }; // 5 tiles ahead inside cone
    fOp.ap = 20;
    const spotted = runCmd(frontState, {
      type: 'MOVE',
      unitId: fOp.id,
      path: [
        { x: 13, y: 12, z: 0 },
        { x: 12, y: 12, z: 0 },
      ],
      sprint: false,
    });
    const combEnemy = spotted.nextState.enemies[0]!;
    expect(combEnemy.aiState).toBe('COMBAT');
    expect(combEnemy.facing).toEqual({ x: 1, y: 0 });
    expect(combEnemy.lastKnownTargetPos).toEqual({ x: 12, y: 12, z: 0 });
    expect(
      spotted.events.some((e) => e.type === 'ENEMY_ALERTED' && e.enemyId === fEnemy.id && e.aiState === 'COMBAT')
    ).toBe(true);

    // Test 1-tile proximity alert from behind a PATROL enemy.
    const proxState = createInitialRaidState(campaign);
    clearCorridorRow(proxState, 4, 12, 12, 0);
    for (let i = 1; i < proxState.operators.length; i++) {
      proxState.operators[i]!.status = 'EXTRACTED';
    }
    const pEnemy = proxState.enemies[0]!;
    for (let i = 1; i < proxState.enemies.length; i++) {
      proxState.enemies[i]!.status = 'KIA';
    }
    pEnemy.status = 'ACTIVE';
    pEnemy.aiState = 'PATROL';
    pEnemy.pos = { x: 8, y: 12, z: 0 };
    pEnemy.facing = { x: 1, y: 0 };
    pEnemy.visionRange = 7;
    pEnemy.lastKnownTargetPos = undefined;
    pEnemy.investigateTarget = undefined;

    const pOp = proxState.operators[0]!;
    pOp.pos = { x: 6, y: 12, z: 0 };
    pOp.ap = 20;
    const proxRes = runCmd(proxState, {
      type: 'MOVE',
      unitId: pOp.id,
      path: [
        { x: 6, y: 12, z: 0 },
        { x: 7, y: 12, z: 0 },
      ],
      sprint: false,
    });
    const alertedProx = proxRes.nextState.enemies[0]!;
    expect(alertedProx.aiState).toBe('COMBAT');
    expect(alertedProx.facing).toEqual({ x: -1, y: 0 });
    expect(alertedProx.lastKnownTargetPos).toEqual({ x: 7, y: 12, z: 0 });
    expect(
      proxRes.events.some((e) => e.type === 'ENEMY_ALERTED' && e.enemyId === pEnemy.id && e.aiState === 'COMBAT')
    ).toBe(true);
  });

  it('applies Lv 5 operator perks in raid previews/actions and replays deterministically', () => {
    const campaign = syncCampaignToReloadMode(createInitialCampaign('FLATOV-PERKS-01'), 'magazines');
    const op0Def = campaign.roster[0]!;
    op0Def.xp = 1000;
    op0Def.level = 5;
    op0Def.perks = ['perk_tactical_stride', 'perk_sleight_of_hand', 'perk_mule_frame', 'perk_quickdraw'];

    const op1Def = campaign.roster[1]!;
    op1Def.xp = 1000;
    op1Def.level = 5;
    op1Def.perks = ['perk_deadeye', 'perk_ghost_step', 'perk_iron_nerves', 'perk_armor_piercer'];

    const initial = createInitialRaidState(sanitizeCampaignState(campaign));
    const op0 = initial.operators[0]!;
    const op1 = initial.operators[1]!;

    // Lv 5 (15 AP) + Quickdraw (+1 AP) = 16 Max AP.
    expect(op0.maxAp).toBe(16);
    expect(op0.ap).toBe(16);
    expect(op0.carryCapacityG).toBe(
      getOperatorMaxCarryCapacityG(op0.role, 5, op0.loadout, op0.perks)
    );
    expect(op0.carryCapacityG).toBe(
      getOperatorMaxCarryCapacityG(op0.role, 5, op0.loadout) + 6000
    );

    // Lv 5 Thorax (85 + 20 = 105) + Iron Nerves (+15) = 120 maxHp; Ghost Step adds +2 vision.
    expect(op1.limbs.THORAX.maxHp).toBe(120);
    expect(op1.visionRange).toBe(
      getOperatorVisionRange(
        op1.role,
        op1.loadout.weapon?.attachedMods?.optic ? 2 : 0,
        op1.perks
      )
    );
    expect(op1.visionRange).toBe(
      getOperatorVisionRange(op1.role, op1.loadout.weapon?.attachedMods?.optic ? 2 : 0) + 2
    );

    // Tactical Stride reduces orthogonal walk cost 2 -> 1 AP in previewMove & MOVE.
    const dirs: Vec3[] = [
      { x: op0.pos.x + 1, y: op0.pos.y, z: op0.pos.z },
      { x: op0.pos.x - 1, y: op0.pos.y, z: op0.pos.z },
      { x: op0.pos.x, y: op0.pos.y + 1, z: op0.pos.z },
      { x: op0.pos.x, y: op0.pos.y - 1, z: op0.pos.z },
    ];
    const adj = dirs.find((p) => {
      const m = previewMove(initial, op0.id, p, false);
      return m.ok && m.path.length === 2;
    })!;
    expect(adj).toBeDefined();
    const movePreview = previewMove(initial, op0.id, adj, false);
    expect(movePreview.apCost).toBe(1);

    // Quickdraw reflected in previewShot (on a clone so `initial` stays pure for verifyReplay).
    const shotState = JSON.parse(JSON.stringify(initial)) as RaidState;
    const enemy = shotState.enemies[0]!;
    enemy.status = 'ACTIVE';
    enemy.pos = { x: op0.pos.x + 4, y: op0.pos.y, z: op0.pos.z };
    clearCorridorRow(shotState, op0.pos.x, op0.pos.x + 4, op0.pos.y, op0.pos.z);
    const shotPrev = previewShot(shotState, op0.id, enemy.id, 'SNAP');
    expect(shotPrev.ok).toBe(true);
    expect(shotPrev.apCost).toBe(
      getShotApCost(getWeaponDef(op0.loadout.weapon!.defId)!, 'SNAP', op0.perks)
    );

    const cmds: RaidCommand[] = [];
    let cur = initial;
    const push = (cmd: RaidCommand) => {
      const res = runCmd(cur, cmd);
      cmds.push(cmd);
      cur = res.nextState;
    };

    push({ type: 'MOVE', unitId: op0.id, path: movePreview.path, sprint: false });
    expect(cur.operators[0]!.ap).toBe(15);

    // Sleight of Hand reduces UNLOAD_MAG 2 -> 1 AP.
    const spareMagId = cur.operators[0]!.loadout.rigMags[1]!.id;
    push({ type: 'UNLOAD_MAG', unitId: op0.id, magItemId: spareMagId });
    expect(cur.operators[0]!.ap).toBe(14);

    push({ type: 'END_TURN' });

    const hashBefore = hashRaidState(cur);
    const replayLog = createReplayLog(initial, cmds, cur);
    const verified = verifyReplay(JSON.parse(JSON.stringify(replayLog)));
    expect(verified.ok).toBe(true);
    expect(verified.actualHash).toBe(hashBefore);
    expect(verified.expectedHash).toBe(hashBefore);
  });

  it('deploys new weapons and 3-slot modded builds with exact vision, AP/burst costs, and replay determinism', () => {
    const campaign = syncCampaignToReloadMode(createInitialCampaign('FLATOV-ARSENAL-01'), 'magazines');

    // Equip op3 (medic) with MP9-N (2 AP Snap, 4 AP 4-rd Burst, 6 AP Aimed) + Holo + Laser + Suppressor.
    const medic = campaign.roster[3]!;
    medic.loadout.weapon = createItemInstance('wpn_mp9', campaign.nextItemSeq++, {
      attachedMods: {
        muzzle: createItemInstance('mod_suppressor', campaign.nextItemSeq++),
        optic: createItemInstance('mod_holo_sight', campaign.nextItemSeq++),
        underbarrel: createItemInstance('mod_laser_sight', campaign.nextItemSeq++),
      },
    });
    const mp9Mag = createItemInstance('mag_mp9_30', campaign.nextItemSeq++, {
      loadedAmmoDefId: 'ammo_9x19_fmj',
      loadedCount: 30,
    });
    medic.loadout.rigMags = [mp9Mag];
    medic.activeMagItemId = mp9Mag.id;

    // Equip op2 (marksman) with SR-25 + Marksman 8x Scope (+4 vision) + Bipod.
    const mrk = campaign.roster[2]!;
    mrk.loadout.weapon!.attachedMods = {
      optic: createItemInstance('mod_scope_8x', campaign.nextItemSeq++),
      underbarrel: createItemInstance('mod_bipod', campaign.nextItemSeq++),
    };

    const initial = createInitialRaidState(sanitizeCampaignState(campaign));
    const raidMedic = initial.operators[3]!;
    const raidMrk = initial.operators[2]!;

    // Marksman base 10 + role 2 + 8x scope 4 = 16 vision.
    expect(raidMrk.visionRange).toBe(16);

    // MP9 AP/burst preview on cloned state so initial stays unmutated for verifyReplay.
    const shotState = JSON.parse(JSON.stringify(initial)) as RaidState;
    const enemy = shotState.enemies[0]!;
    enemy.status = 'ACTIVE';
    const dirX = raidMedic.pos.x + 3 < shotState.map.width ? 1 : -1;
    enemy.pos = { x: raidMedic.pos.x + 3 * dirX, y: raidMedic.pos.y, z: raidMedic.pos.z };
    clearCorridorRow(
      shotState,
      Math.min(raidMedic.pos.x, enemy.pos.x),
      Math.max(raidMedic.pos.x, enemy.pos.x),
      raidMedic.pos.y,
      raidMedic.pos.z
    );

    const snapPrev = previewShot(shotState, raidMedic.id, enemy.id, 'SNAP');
    expect(snapPrev.ok).toBe(true);
    expect(snapPrev.apCost).toBe(2);
    expect(snapPrev.noiseRadius).toBe(5); // suppressed MP9

    const burstPrev = previewShot(shotState, raidMedic.id, enemy.id, 'BURST');
    expect(burstPrev.ok).toBe(true);
    expect(burstPrev.apCost).toBe(4);
    expect(burstPrev.shotsFired).toBe(4);

    // Replay determinism with 3-slot attached mods preserved across snapshot/rebuild.
    const cmds: RaidCommand[] = [{ type: 'END_TURN' }];
    const endRes = runCmd(initial, cmds[0]!);
    const hashBefore = hashRaidState(endRes.nextState);
    const replayLog = createReplayLog(initial, cmds, endRes.nextState);
    const verified = verifyReplay(JSON.parse(JSON.stringify(replayLog)));
    expect(verified.ok).toBe(true);
    expect(verified.actualHash).toBe(hashBefore);
    expect(verified.expectedHash).toBe(hashBefore);
  });

  it('reloads SR-25 into interchangeable RFB 15rd mag in magazines mode with replay determinism', () => {
    // Magazines mode: Marksman deploys with SR-25 holding both SR-25 10rd and RFB 15rd loaded mags.
    const magCampaign = createInitialCampaign('FLATOV-MAG-TACTICAL');
    const mrk = magCampaign.roster[2]!;
    const srMag = createItemInstance('mag_sr25_10', magCampaign.nextItemSeq++, {
      loadedAmmoDefId: 'ammo_762_fmj',
      loadedCount: 10,
    });
    const rfbMag = createItemInstance('mag_rfb_15', magCampaign.nextItemSeq++, {
      loadedAmmoDefId: 'ammo_762_ap',
      loadedCount: 15,
    });
    mrk.loadout.rigMags = [srMag, rfbMag];
    mrk.activeMagItemId = srMag.id;

    const magRaid = createInitialRaidState(sanitizeCampaignState(magCampaign));
    expect(magRaid.operators[2]!.activeMagItemId).toBe(srMag.id);
    const magCmds: RaidCommand[] = [
      { type: 'RELOAD_TACTICAL', unitId: mrk.id, magItemId: rfbMag.id },
      { type: 'END_TURN' },
    ];
    let cur = magRaid;
    for (const cmd of magCmds) {
      cur = runCmd(cur, cmd).nextState;
    }
    expect(cur.operators[2]!.activeMagItemId).toBe(rfbMag.id);
    expect(cur.operators[2]!.activeAmmoDefId).toBe('ammo_762_ap');

    const magHash = hashRaidState(cur);
    const magLog = createReplayLog(magRaid, magCmds, cur);
    const magVerified = verifyReplay(JSON.parse(JSON.stringify(magLog)));
    expect(magVerified.ok).toBe(true);
    expect(magVerified.actualHash).toBe(magHash);
    expect(magVerified.expectedHash).toBe(magHash);
  });
});

describe('throwables (frag, smoke, flashbang) and Clinic replay determinism', () => {
  it('resolves frag AoE damage/armor shred/kill/friendly fire, smoke LoS expiry, and flashbang stagger', () => {
    const campaign = createInitialCampaign('FLATOV-THROW-TEST');
    campaign.selectedZoneId = 'clinic';
    const baseState = createInitialRaidState(campaign);
    expect(baseState.zoneId).toBe('clinic');
    expect(baseState.containers.some((c) => c.items.some((i) => i.defId === 'val_bio_sample'))).toBe(true);

    const op0 = baseState.operators[0]!;
    const op1 = baseState.operators[1]!;
    const enemy0 = baseState.enemies[0]!;

    // Place operator, teammate, and enemy on open flat ground for deterministic testing.
    op0.ap = 20;
    const center: Vec3 = { x: op0.pos.x + 2, y: op0.pos.y, z: op0.pos.z };
    // Ensure tiles around op0 are walkable and clear of walls for clean AoE test.
    for (let dx = 0; dx <= 4; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const tx = op0.pos.x + dx;
        const ty = op0.pos.y + dy;
        const tile = baseState.map.tiles[op0.pos.z]?.[ty]?.[tx];
        if (tile) {
          tile.walkable = true;
          tile.hasFloor = true;
          tile.edges = { N: 'open', E: 'open', S: 'open', W: 'open' };
        }
      }
    }
    enemy0.pos = { ...center };
    enemy0.overwatch = { active: true, facing: { x: -1, y: 0 }, remainingAp: 4 };
    enemy0.ap = 6;
    enemy0.maxAp = 6;
    enemy0.alerted = true;
    op1.pos = { x: center.x + 1, y: center.y, z: center.z };

    // Equip all 3 grenade types onto op0.
    const frag = createItemInstance('gren_frag_rgo', 9501);
    const smoke = createItemInstance('gren_smoke_rdg', 9502);
    const flash = createItemInstance('gren_flash_zarya', 9503);
    op0.loadout.throwables = [frag, smoke, flash];

    // Preview throw detects friendly fire for frag
    const fragPrev = previewThrow(baseState, op0.id, frag.id, center);
    expect(fragPrev.ok).toBe(true);
    expect(fragPrev.friendlyFireUnitIds).toContain(op1.id);
    expect(fragPrev.affectedUnitIds).toContain(enemy0.id);
    expect(getThrowableAoeTiles(baseState.map, center, 2).length).toBeGreaterThan(1);

    // 1) Flashbang staggers enemy AP and clears overwatch without killing
    const afterFlash = runCmd(baseState, {
      type: 'THROW_GRENADE',
      unitId: op0.id,
      itemId: flash.id,
      targetPos: center,
    });
    expect(afterFlash.events.some((e) => e.type === 'GRENADE_THROWN')).toBe(true);
    const flashedEnemy = afterFlash.nextState.enemies[0]!;
    expect(flashedEnemy.overwatch.active).toBe(false);
    expect(flashedEnemy.ap).toBeLessThan(6);

    // 2) Smoke deploys a cloud that blocks LoS and expires after 3 WORLD_TICKs
    const afterSmoke = runCmd(afterFlash.nextState, {
      type: 'THROW_GRENADE',
      unitId: op0.id,
      itemId: smoke.id,
      targetPos: center,
    });
    expect(afterSmoke.nextState.smokeClouds?.length).toBe(1);
    expect(afterSmoke.nextState.smokeClouds![0]!.turnsRemaining).toBe(3);
    expect(afterSmoke.events.some((e) => e.type === 'SMOKE_DEPLOYED')).toBe(true);

    // 3) Frag damages enemy (and teammate in AoE)
    const enemyHpBefore =
      afterSmoke.nextState.enemies[0]!.limbs.THORAX.hp +
      afterSmoke.nextState.enemies[0]!.limbs.HEAD.hp;
    const afterFrag = runCmd(afterSmoke.nextState, {
      type: 'THROW_GRENADE',
      unitId: op0.id,
      itemId: frag.id,
      targetPos: center,
    });
    expect(afterFrag.events.some((e) => e.type === 'GRENADE_HIT_UNIT')).toBe(true);
    const enemyAfter = afterFrag.nextState.enemies[0]!;
    const enemyHpAfter = enemyAfter.limbs.THORAX.hp + enemyAfter.limbs.HEAD.hp;
    expect(enemyHpAfter < enemyHpBefore || enemyAfter.status === 'KIA').toBe(true);

    // 4) Smoke expires after 3 END_TURN ticks (emitting SMOKE_EXPIRED)
    let tickState = afterFrag.nextState;
    let expiredEventSeen = false;
    for (let i = 0; i < 3; i++) {
      const tickRes = runCmd(tickState, { type: 'END_TURN' });
      if (tickRes.events.some((e) => e.type === 'SMOKE_EXPIRED')) {
        expiredEventSeen = true;
      }
      tickState = tickRes.nextState;
    }
    expect(expiredEventSeen).toBe(true);
    expect(tickState.smokeClouds?.length ?? 0).toBe(0);

    // Full replay verification on a fresh Clinic raid throwing op0's starter flashbang
    const cleanCampaign = createInitialCampaign('FLATOV-CLINIC-REPLAY');
    cleanCampaign.selectedZoneId = 'clinic';
    const cleanRaid = createInitialRaidState(cleanCampaign);
    const starterGren = cleanRaid.operators[0]!.loadout.throwables![0]!;
    const targetTile = {
      x: cleanRaid.operators[0]!.pos.x,
      y: cleanRaid.operators[0]!.pos.y,
      z: cleanRaid.operators[0]!.pos.z,
    };
    const cmds: RaidCommand[] = [
      {
        type: 'THROW_GRENADE',
        unitId: cleanRaid.operators[0]!.id,
        itemId: starterGren.id,
        targetPos: targetTile,
      },
      { type: 'END_TURN' },
    ];
    let cur = cleanRaid;
    for (const cmd of cmds) {
      cur = runCmd(cur, cmd).nextState;
    }
    const log = createReplayLog(cleanRaid, cmds, cur);
    const verified = verifyReplay(JSON.parse(JSON.stringify(log)));
    expect(verified.ok).toBe(true);
    expect(verified.actualHash).toBe(hashRaidState(cur));
  });

  it('kills an unarmored scav with a direct frag blast and shreds Raider vest armor by 30', () => {
    const campaign = createInitialCampaign('FLATOV-FRAG-BUFF');
    const baseState = createInitialRaidState(campaign);
    const op0 = baseState.operators[0]!;
    op0.ap = 20;

    // Clear a flat patch in front of op0.
    const center: Vec3 = { x: op0.pos.x + 3, y: op0.pos.y, z: op0.pos.z };
    for (let dx = 0; dx <= 5; dx++) {
      for (let dy = -2; dy <= 2; dy++) {
        const tile = baseState.map.tiles[op0.pos.z]?.[op0.pos.y + dy]?.[op0.pos.x + dx];
        if (tile) {
          tile.walkable = true;
          tile.hasFloor = true;
          tile.edges = { N: 'open', E: 'open', S: 'open', W: 'open' };
        }
      }
    }

    // Place unarmored scav directly at center and armored raider adjacent (1 tile away).
    const scav = baseState.enemies.find((e) => !e.loadout.vest) ?? baseState.enemies[0]!;
    scav.pos = { ...center };
    scav.loadout.vest = null;
    scav.loadout.helmet = null;
    scav.status = 'ACTIVE';

    const raider = baseState.enemies.find((e) => e.id !== scav.id) ?? baseState.enemies[1]!;
    raider.pos = { x: center.x + 1, y: center.y, z: center.z };
    raider.status = 'ACTIVE';
    const vestBefore = createItemInstance('arm_c3_tac', 9600, {
      durability: 60,
      maxDurability: 60,
    });
    raider.loadout.vest = vestBefore;
    const durBefore = vestBefore.durability!;

    // Keep other teammates far away.
    for (let i = 1; i < baseState.operators.length; i++) {
      baseState.operators[i]!.pos = { x: 0, y: 0, z: 0 };
    }

    const frag = createItemInstance('gren_frag_rgo', 9601);
    op0.loadout.throwables = [frag];

    const res = runCmd(baseState, {
      type: 'THROW_GRENADE',
      unitId: op0.id,
      itemId: frag.id,
      targetPos: center,
    });

    const scavAfter = res.nextState.enemies.find((e) => e.id === scav.id)!;
    expect(scavAfter.status).toBe('KIA');

    const raiderAfter = res.nextState.enemies.find((e) => e.id === raider.id)!;
    expect(raiderAfter.loadout.vest?.durability).toBe(durBefore - 30);
  });
});

describe('END_RAID_EARLY testing command', () => {
  it('extracts all active operators cleanly, preserves gear/loot in applyRaidResult, and replays deterministically', () => {
    const campaign = createInitialCampaign('FLATOV-EARLY-EXT');
    const initial = createInitialRaidState(campaign);
    const cmds: RaidCommand[] = [{ type: 'END_RAID_EARLY', outcome: 'extract' }];
    const res = runCmd(initial, cmds[0]!);
    const after = res.nextState;

    expect(after.raidOver).toBe(true);
    expect(after.phase).toBe('RAID_OVER');
    expect(after.summary).toBeDefined();
    expect(after.summary?.extractedOperatorCount).toBe(after.operators.length);
    for (const op of after.operators) {
      expect(op.status).toBe('EXTRACTED');
    }

    const log = createReplayLog(initial, cmds, after);
    const verified = verifyReplay(JSON.parse(JSON.stringify(log)));
    expect(verified.ok).toBe(true);
    expect(verified.actualHash).toBe(hashRaidState(after));
    expect(verified.expectedHash).toBe(hashRaidState(after));

    const updatedCampaign = applyRaidResult(campaign, after.summary!);
    expect(updatedCampaign.roster.length).toBe(campaign.roster.length);
    for (const op of updatedCampaign.roster) {
      expect(op.loadout.weapon).not.toBeNull();
    }
  });

  it('marks all active operators MIA and replays deterministically on early abort', () => {
    const campaign = createInitialCampaign('FLATOV-EARLY-MIA');
    const initial = createInitialRaidState(campaign);
    const cmds: RaidCommand[] = [{ type: 'END_RAID_EARLY', outcome: 'mia' }];
    const res = runCmd(initial, cmds[0]!);
    const after = res.nextState;

    expect(after.raidOver).toBe(true);
    expect(after.phase).toBe('RAID_OVER');
    expect(after.summary).toBeDefined();
    expect(after.summary?.miaOperatorCount).toBe(after.operators.length);
    expect(after.summary?.extractedOperatorCount).toBe(0);
    for (const op of after.operators) {
      expect(op.status).toBe('MIA');
    }

    const log = createReplayLog(initial, cmds, after);
    const verified = verifyReplay(JSON.parse(JSON.stringify(log)));
    expect(verified.ok).toBe(true);
    expect(verified.actualHash).toBe(hashRaidState(after));
    expect(verified.expectedHash).toBe(hashRaidState(after));
  });
});

describe('targeted body-part aiming end-to-end', () => {
  it('weights previewShot, emits SHOT_FIRED targetLimb, and replays deterministically', () => {
    const campaign = createInitialCampaign('FLATOV-AIM-LIMB');
    const initial = createInitialRaidState(campaign);
    const shooter = initial.operators[2]!; // Marksman
    const target = initial.enemies[0]!;

    // Clear a short flat line of sight between shooter and target.
    shooter.pos = { x: 4, y: 4, z: 0 };
    target.pos = { x: 7, y: 4, z: 0 };
    target.status = 'ACTIVE';
    shooter.ap = 12;
    for (let x = 4; x <= 7; x++) {
      const tile = initial.map.tiles[0]?.[4]?.[x];
      if (tile) {
        tile.walkable = true;
        tile.hasFloor = true;
        tile.edges = { N: 'open', E: 'open', S: 'open', W: 'open' };
      }
    }

    const autoPrev = previewShot(initial, shooter.id, target.id, 'AIMED');
    const headPrev = previewShot(initial, shooter.id, target.id, 'AIMED', 'HEAD');
    expect(headPrev.ok).toBe(true);
    expect(headPrev.targetLimb).toBe('HEAD');
    const autoHeadChance = autoPrev.limbOdds.find((o) => o.limb === 'HEAD')!.chanceBp;
    const focusedHeadChance = headPrev.limbOdds.find((o) => o.limb === 'HEAD')!.chanceBp;
    expect(focusedHeadChance).toBeGreaterThan(autoHeadChance);

    const shotCmd: RaidCommand = {
      type: 'SHOOT',
      unitId: shooter.id,
      targetId: target.id,
      mode: 'AIMED',
      targetLimb: 'HEAD',
    };
    const resA = runCmd(cloneForSetup(initial), shotCmd);
    const resB = runCmd(cloneForSetup(initial), shotCmd);
    const shotFired = resA.events.find((e) => e.type === 'SHOT_FIRED');
    expect(shotFired?.type === 'SHOT_FIRED' ? shotFired.targetLimb : undefined).toBe('HEAD');
    expect(hashRaidState(resA.nextState)).toBe(hashRaidState(resB.nextState));

    // Also verify replay JSON round-trip preserves targetLimb in RaidCommand cleanly.
    const replayInitial = cloneForSetup(initial);
    const replayLog = createReplayLog(
      replayInitial,
      [shotCmd],
      runCmd(replayInitial, shotCmd).nextState
    );
    const parsedLog = JSON.parse(JSON.stringify(replayLog));
    expect(parsedLog.commands[0].targetLimb).toBe('HEAD');
  });
});

describe('enemy suppression from incoming fire', () => {
  it('suppresses an enemy after 3+ rounds (even misses), applies -20% accuracy penalty, and decays after END_TURN', () => {
    const campaign = createInitialCampaign('FLATOV-SUPPRESS');
    const initial = createInitialRaidState(campaign);
    const shooter = initial.operators[1]!; // Rifleman with AK-74M burst x3
    const enemy = initial.enemies[0]!;

    // Place shooter far enough with full cover so missed rounds still trigger suppression reliably.
    shooter.pos = { x: 2, y: 4, z: 0 };
    enemy.pos = { x: 14, y: 4, z: 0 };
    enemy.status = 'ACTIVE';
    enemy.aiState = 'COMBAT';
    // Buff enemy HP so enemy survives even if any round connects.
    enemy.limbs.HEAD.hp = 200;
    enemy.limbs.HEAD.maxHp = 200;
    enemy.limbs.THORAX.hp = 200;
    enemy.limbs.THORAX.maxHp = 200;
    enemy.limbs.ARMS.hp = 200;
    enemy.limbs.ARMS.maxHp = 200;
    enemy.limbs.LEGS.hp = 200;
    enemy.limbs.LEGS.maxHp = 200;
    shooter.ap = 12;

    for (let x = 2; x <= 14; x++) {
      const tile = initial.map.tiles[0]?.[4]?.[x];
      if (tile) {
        tile.walkable = true;
        tile.hasFloor = true;
        tile.edges = { N: 'open', E: 'open', S: 'open', W: 'open' };
      }
    }

    const beforeEnemyPrev = previewShot(initial, enemy.id, shooter.id, 'SNAP');
    const burstRes = runCmd(initial, {
      type: 'SHOOT',
      unitId: shooter.id,
      targetId: enemy.id,
      mode: 'BURST',
    });

    const supEv = burstRes.events.find((e) => e.type === 'UNIT_SUPPRESSED');
    expect(supEv).toBeDefined();
    expect(supEv?.type === 'UNIT_SUPPRESSED' ? supEv.unitId : undefined).toBe(enemy.id);

    const enemyAfter = burstRes.nextState.enemies.find((e) => e.id === enemy.id)!;
    expect(enemyAfter.suppressionPoints).toBe(3);
    expect(enemyAfter.suppressedTurns).toBe(1);

    const afterEnemyPrev = previewShot(burstRes.nextState, enemy.id, shooter.id, 'SNAP');
    expect(afterEnemyPrev.modifiers.some((m) => m.label === 'Suppressed' && m.bp === -2000)).toBe(true);
    expect(afterEnemyPrev.finalHitChanceBp).toBeLessThanOrEqual(beforeEnemyPrev.finalHitChanceBp);

    // After END_TURN (enemy acts suppressed, then WORLD_TICK runs), suppression expires.
    const ended = runCmd(burstRes.nextState, { type: 'END_TURN' });
    const enemyNextTurn = ended.nextState.enemies.find((e) => e.id === enemy.id)!;
    expect(enemyNextTurn.suppressedTurns ?? 0).toBe(0);
    expect(enemyNextTurn.suppressionPoints ?? 0).toBe(0);
  });
});

describe('Milestone 1B: move LoS/flank preview, locked doors, Bunker zone, and smarter AI', () => {
  it('computes previewMove destinationTargets for visible enemies (flanked vs covered) and omits hidden enemies', () => {
    const campaign = createInitialCampaign('FLATOV-M1B-LOS');
    const state = createInitialRaidState(campaign, 'FLATOV-M1B-LOS');
    const op = state.operators[0]!;
    const visEnemy = state.enemies[0]!;
    const hidEnemy = state.enemies[1]!;

    for (let y = 2; y <= 10; y++) {
      for (let x = 2; x <= 12; x++) {
        const tile = state.map.tiles[0]?.[y]?.[x];
        if (tile) {
          tile.walkable = true;
          tile.hasFloor = true;
          tile.edges = { N: 'open', E: 'open', S: 'open', W: 'open' };
        }
      }
    }

    op.pos = { x: 4, y: 5, z: 0 };
    op.ap = 12;
    visEnemy.pos = { x: 8, y: 5, z: 0 };
    visEnemy.status = 'ACTIVE';
    visEnemy.visibility = 'VISIBLE';
    visEnemy.facing = { x: 1, y: 0 };
    hidEnemy.pos = { x: 8, y: 8, z: 0 };
    hidEnemy.status = 'ACTIVE';
    hidEnemy.visibility = 'HIDDEN';

    // Put high_cover on W edge of visEnemy so (5,5,0) sees covered target, while (8,2,0) flanks it.
    setMirroredEdge(state.map, { x: 8, y: 5, z: 0 }, 'W', 'high_cover');
    state.fog[0]![5]![8] = 'VISIBLE';
    state.fog[0]![8]![8] = 'UNEXPLORED';

    // Clear other enemies from interfering
    for (let i = 2; i < state.enemies.length; i++) {
      state.enemies[i]!.status = 'KIA';
    }

    const coveredPrev = previewMove(state, op.id, { x: 5, y: 5, z: 0 }, false);
    expect(coveredPrev.ok).toBe(true);
    const coveredTarget = coveredPrev.destinationTargets?.find((t) => t.unitId === visEnemy.id);
    expect(coveredTarget).toBeDefined();
    expect(coveredTarget!.flanked).toBe(false);
    expect(coveredTarget!.coverLevel).toBe('FULL');
    expect(coveredTarget!.inWeaponRange).toBe(true);
    expect(coveredPrev.destinationTargets?.some((t) => t.unitId === hidEnemy.id)).toBe(false);

    op.pos = { x: 7, y: 2, z: 0 };
    const flankPrev = previewMove(state, op.id, { x: 8, y: 2, z: 0 }, false);
    expect(flankPrev.ok).toBe(true);
    const flankTarget = flankPrev.destinationTargets?.find((t) => t.unitId === visEnemy.id);
    expect(flankTarget).toBeDefined();
    expect(flankTarget!.flanked).toBe(true);
    expect(flankTarget!.coverLevel).toBe('NONE');
    expect(flankTarget!.inWeaponRange).toBe(true);
    expect(flankPrev.destinationTargets?.some((t) => t.unitId === hidEnemy.id)).toBe(false);
  });

  it('enforces key-only UNLOCK_DOOR, consumes/deletes charges from rig and backpack, and replays deterministically', () => {
    const campaign = createInitialCampaign('FLATOV-M1B-LOCK');
    const state = createInitialRaidState(campaign, 'FLATOV-M1B-LOCK');
    expect(state.lockedDoors && state.lockedDoors.length > 0).toBe(true);

    const door = state.lockedDoors![0]!;
    const op = state.operators[0]!;
    op.pos = { ...door.pos };
    op.ap = 12;

    // TOGGLE_DOOR and BREACH_DOOR must reject locked doors
    expect(stepRaid(state, { type: 'TOGGLE_DOOR', unitId: op.id, pos: door.pos, dir: door.dir }).ok).toBe(false);
    expect(stepRaid(state, { type: 'BREACH_DOOR', unitId: op.id, pos: door.pos, dir: door.dir }).ok).toBe(false);

    // Fails without key
    op.loadout.keys = [];
    state.squadLoot = [];
    expect(stepRaid(state, { type: 'UNLOCK_DOOR', unitId: op.id, pos: door.pos, dir: door.dir }).ok).toBe(false);

    // Succeeds with 1-charge key in rig and deletes it when reaching 0
    const rigKey = createItemInstance(door.keyDefId, 9001, { charges: 1 });
    op.loadout.keys = [rigKey];

    const initialCopy = JSON.parse(JSON.stringify(state)) as RaidState;
    const unlockCmd: RaidCommand = {
      type: 'UNLOCK_DOOR',
      unitId: op.id,
      pos: door.pos,
      dir: door.dir,
    };
    const unlocked = runCmd(state, unlockCmd);
    const ev = unlocked.events.find((e) => e.type === 'DOOR_UNLOCKED');
    expect(ev).toBeDefined();
    expect(ev?.type === 'DOOR_UNLOCKED' ? ev.chargesLeft : -1).toBe(0);

    const opposite = { N: 'S', S: 'N', E: 'W', W: 'E' } as const;
    const other = edgeStep(door.pos, door.dir);
    expect(unlocked.nextState.map.tiles[door.pos.z]![door.pos.y]![door.pos.x]!.edges[door.dir]).toBe('door_open');
    expect(unlocked.nextState.map.tiles[other.z]![other.y]![other.x]!.edges[opposite[door.dir]]).toBe('door_open');
    expect(unlocked.nextState.lockedDoors?.length ?? 0).toBe(state.lockedDoors!.length - 1);
    expect(unlocked.nextState.operators[0]!.loadout.keys?.length ?? 0).toBe(0);

    // Deterministic replay serialization check (state was teleported to door, so replay commands from initialCopy)
    const replay = createReplayLog(initialCopy, [unlockCmd], unlocked.nextState);
    const roundTripped = JSON.parse(JSON.stringify(replay));
    expect(roundTripped.commands).toEqual([unlockCmd]);
    const replayed = runCmd(initialCopy, roundTripped.commands[0]!);
    expect(hashRaidState(replayed.nextState)).toBe(roundTripped.finalStateHash);

    // Also works from backpack squadLoot (decrements from 3 -> 2)
    const bpState = JSON.parse(JSON.stringify(initialCopy)) as RaidState;
    bpState.operators[0]!.loadout.keys = [];
    const bpKey = createItemInstance(door.keyDefId, 9002, {
      charges: 3,
      carrierOperatorId: bpState.operators[0]!.id,
    });
    bpState.squadLoot = [bpKey];
    const bpUnlock = runCmd(bpState, unlockCmd);
    const bpKeyAfter = bpUnlock.nextState.squadLoot.find((k) => k.id === bpKey.id);
    expect(bpKeyAfter).toBeDefined();
    expect(bpKeyAfter!.charges).toBe(2);
  });

  it('creates a Tier 3 Bunker raid with Commandant Gromov, 4 raiders, encrypted drive, and locked armory vault', () => {
    const campaign = createInitialCampaign('FLATOV-M1B-BUNKER');
    campaign.selectedZoneId = 'bunker';
    const state = createInitialRaidState(campaign, 'FLATOV-M1B-BUNKER');

    expect(state.zoneId).toBe('bunker');
    const bosses = state.enemies.filter((e) => e.archetype === 'boss');
    const raiders = state.enemies.filter((e) => e.archetype === 'raider');
    expect(bosses.length).toBe(1);
    expect(bosses[0]!.name).toBe('Commandant Gromov');
    expect(raiders.length).toBe(4);

    const intelDesk = state.containers.find((c) => c.kind === 'intel_desk');
    expect(intelDesk).toBeDefined();
    expect(intelDesk!.items.some((i) => i.defId === 'val_encrypted_drive')).toBe(true);
    expect(state.lockedDoors?.some((d) => d.keyDefId === 'key_bunker_armory')).toBe(true);
  });

  it('makes suppressed exposed AI seek cover and elite AI throw frag grenades at clustered operators without friendly fire', () => {
    // (a) Suppressed exposed enemy moves to cover / breaks LoS
    const c1 = createInitialCampaign('FLATOV-M1B-AI-SUP');
    const supState = createInitialRaidState(c1, 'FLATOV-M1B-AI-SUP');
    for (let y = 2; y <= 10; y++) {
      for (let x = 2; x <= 14; x++) {
        const tile = supState.map.tiles[0]?.[y]?.[x];
        if (tile) {
          tile.walkable = true;
          tile.hasFloor = true;
          tile.edges = { N: 'open', E: 'open', S: 'open', W: 'open' };
        }
      }
    }
    const op = supState.operators[0]!;
    op.pos = { x: 3, y: 5, z: 0 };
    for (let i = 1; i < supState.operators.length; i++) {
      supState.operators[i]!.status = 'EXTRACTED';
    }
    const enemy = supState.enemies[0]!;
    enemy.pos = { x: 8, y: 5, z: 0 };
    enemy.ap = 8;
    enemy.status = 'ACTIVE';
    enemy.aiState = 'COMBAT';
    enemy.suppressedTurns = 1;
    enemy.suppressionPoints = 3;
    for (let i = 1; i < supState.enemies.length; i++) {
      supState.enemies[i]!.status = 'KIA';
    }
    // Adjacent wall on W side of (8,4,0) breaks LoS & grants full cover from (3,5,0)
    setMirroredEdge(supState.map, { x: 8, y: 4, z: 0 }, 'W', 'wall');
    const supCmds = planEnemyTurnCommands(supState, enemy.id);
    expect(supCmds.some((cmd) => cmd.type === 'MOVE')).toBe(true);

    // (b) Elite enemy carrying gren_frag_rgo throws at 2 clustered operators without friendly fire
    const c2 = createInitialCampaign('FLATOV-M1B-AI-GREN');
    const grenState = createInitialRaidState(c2, 'FLATOV-M1B-AI-GREN');
    for (let y = 2; y <= 12; y++) {
      for (let x = 2; x <= 14; x++) {
        const tile = grenState.map.tiles[0]?.[y]?.[x];
        if (tile) {
          tile.walkable = true;
          tile.hasFloor = true;
          tile.edges = { N: 'open', E: 'open', S: 'open', W: 'open' };
        }
      }
    }
    grenState.operators[0]!.pos = { x: 8, y: 5, z: 0 };
    grenState.operators[1]!.pos = { x: 9, y: 5, z: 0 };
    grenState.operators[2]!.status = 'EXTRACTED';
    grenState.operators[3]!.status = 'EXTRACTED';

    const raider = grenState.enemies.find((e) => e.archetype === 'raider' || e.archetype === 'boss')!;
    raider.pos = { x: 3, y: 5, z: 0 };
    raider.ap = 8;
    raider.status = 'ACTIVE';
    raider.aiState = 'COMBAT';
    raider.suppressedTurns = 0;
    const frag = createItemInstance('gren_frag_rgo', 9501);
    raider.loadout.throwables = [frag];
    const ally = grenState.enemies.find((e) => e.id !== raider.id)!;
    for (const other of grenState.enemies) {
      if (other.id !== raider.id) {
        other.status = 'KIA';
      }
    }

    // With an ally standing inside blast radius of the clustered operators, AI must hold the grenade.
    ally.status = 'ACTIVE';
    ally.pos = { x: 8, y: 6, z: 0 };
    const ffCmds = planEnemyTurnCommands(grenState, raider.id);
    expect(ffCmds.some((cmd) => cmd.type === 'THROW_GRENADE')).toBe(false);

    // Once the ally is gone, AI throws the frag at the clustered operators and consumes it.
    ally.status = 'KIA';
    const grenCmds = planEnemyTurnCommands(grenState, raider.id);
    const throwCmd = grenCmds.find((cmd) => cmd.type === 'THROW_GRENADE');
    expect(throwCmd).toBeDefined();
    if (throwCmd && throwCmd.type === 'THROW_GRENADE') {
      const thrown = runCmd(grenState, throwCmd);
      const raiderAfter = thrown.nextState.enemies.find((e) => e.id === raider.id)!;
      expect(raiderAfter.loadout.throwables?.length ?? 0).toBe(0);
      expect(thrown.events.some((e) => e.type === 'GRENADE_THROWN' && e.unitId === raider.id)).toBe(true);
    }
  });
});

describe('Milestone 1C: end-to-end KIA corpse insurance recovery', () => {
  it('recovers insured gear from a KIA corpse without duplicating when a squadmate extracts an insured weapon', () => {
    const campaign = createInitialCampaign('FLATOV-M1C-INS');
    const op0 = campaign.roster[0]!;

    // Insure op0's weapon and vest directly on the campaign roster.
    op0.loadout.weapon!.insured = true;
    op0.loadout.vest!.insured = true;
    const insuredWeaponId = op0.loadout.weapon!.id;
    const insuredVestId = op0.loadout.vest!.id;

    // Build a raid and simulate op0 going KIA (gear moves into corpse container).
    const raid = createInitialRaidState(campaign, 'FLATOV-M1C-INS');
    const rOp0 = raid.operators[0]!;
    const rOp1 = raid.operators[1]!;
    rOp0.status = 'KIA';
    const corpseWeapon = rOp0.loadout.weapon!;
    const corpseVest = rOp0.loadout.vest!;
    rOp0.loadout.weapon = null;
    rOp0.loadout.vest = null;
    raid.containers.push({
      id: `corpse_${rOp0.id}`,
      pos: { ...rOp0.pos },
      kind: 'corpse',
      label: `${rOp0.name}'s Body`,
      searched: false,
      ownerOperatorId: rOp0.id,
      items: [corpseWeapon, corpseVest],
    });
    rOp1.status = 'EXTRACTED';
    raid.operators[2]!.status = 'EXTRACTED';
    raid.operators[3]!.status = 'EXTRACTED';

    // Case A: neither item looted -> END_RAID_EARLY recovers both via insuredRecoveredItems.
    const ended = runCmd(raid, { type: 'END_RAID_EARLY', outcome: 'extract' });
    const summaryA = ended.nextState.summary!;
    expect(summaryA.insuredRecoveredItems?.some((i) => i.id === insuredWeaponId)).toBe(true);
    expect(summaryA.insuredRecoveredItems?.some((i) => i.id === insuredVestId)).toBe(true);

    const afterA = applyRaidResult(campaign, summaryA, {
      returnedOperators: ended.nextState.operators,
      nextItemSeq: ended.nextState.nextItemSeq,
    });
    const recWpn = afterA.stash.find((i) => i.id === insuredWeaponId);
    const recVest = afterA.stash.find((i) => i.id === insuredVestId);
    expect(recWpn).toBeDefined();
    expect(recVest).toBeDefined();
    expect(recWpn!.insured).toBeUndefined();
    expect(recVest!.insured).toBeUndefined();

    // Case B: squadmate loots & extracts op0's insured weapon -> vest recovered via insurance, weapon NOT duplicated.
    const raidB = createInitialRaidState(campaign, 'FLATOV-M1C-INS');
    const bOp0 = raidB.operators[0]!;
    const bOp1 = raidB.operators[1]!;
    bOp0.status = 'KIA';
    const bWeapon = bOp0.loadout.weapon!;
    const bVest = bOp0.loadout.vest!;
    bOp0.loadout.weapon = null;
    bOp0.loadout.vest = null;
    raidB.containers.push({
      id: `corpse_${bOp0.id}`,
      pos: { ...bOp0.pos },
      kind: 'corpse',
      label: `${bOp0.name}'s Body`,
      searched: false,
      ownerOperatorId: bOp0.id,
      items: [bVest],
    });
    bOp1.status = 'EXTRACTED';
    bWeapon.carrierOperatorId = bOp1.id;
    raidB.squadLoot.push(bWeapon);
    raidB.operators[2]!.status = 'EXTRACTED';
    raidB.operators[3]!.status = 'EXTRACTED';

    const endedB = runCmd(raidB, { type: 'END_RAID_EARLY', outcome: 'extract' });
    const summaryB = endedB.nextState.summary!;
    expect(summaryB.insuredRecoveredItems?.some((i) => i.id === insuredWeaponId) ?? false).toBe(false);
    expect(summaryB.insuredRecoveredItems?.some((i) => i.id === insuredVestId)).toBe(true);

    const afterB = applyRaidResult(campaign, summaryB, {
      returnedOperators: endedB.nextState.operators,
      nextItemSeq: endedB.nextState.nextItemSeq,
    });
    expect(afterB.stash.filter((i) => i.id === insuredWeaponId).length).toBe(1);
    expect(afterB.stash.filter((i) => i.id === insuredVestId).length).toBe(1);
  });
});

describe('expanded ammo & shotgun buckshot vs slug raid integration', () => {
  it('consumes 1 shell when firing multi-pellet 12ga buckshot and replays deterministically', () => {
    const campaign = createInitialCampaign('FLATOV-BUCK-1');
    const initial = createInitialRaidState(campaign, 'FLATOV-BUCK-1');
    const op = initial.operators[0]!; // Pointman with Saiga-12 + 00 Buckshot
    const enemy = initial.enemies[0]!;

    op.pos = { x: 4, y: 4, z: 0 };
    enemy.pos = { x: 6, y: 4, z: 0 };
    enemy.status = 'ACTIVE';
    op.ap = 12;
    for (let x = 4; x <= 6; x++) {
      const tile = initial.map.tiles[0]?.[4]?.[x];
      if (tile) {
        tile.walkable = true;
        tile.hasFloor = true;
        tile.edges = { N: 'open', E: 'open', S: 'open', W: 'open' };
      }
    }
    const activeMagBefore = op.loadout.rigMags.find((m) => m.id === op.activeMagItemId)!;
    const loadedBefore = activeMagBefore.loadedCount!;
    expect(activeMagBefore.loadedAmmoDefId).toBe('ammo_12ga_buck');

    const cmd: RaidCommand = {
      type: 'SHOOT',
      unitId: op.id,
      targetId: enemy.id,
      mode: 'SNAP',
    };
    const resA = runCmd(cloneForSetup(initial), cmd);
    const resB = runCmd(cloneForSetup(initial), cmd);
    expect(hashRaidState(resA.nextState)).toBe(hashRaidState(resB.nextState));

    const shotEv = resA.events.find((e) => e.type === 'SHOT_FIRED');
    expect(shotEv?.type === 'SHOT_FIRED' ? shotEv.rounds : 0).toBe(1);
    expect(shotEv?.type === 'SHOT_FIRED' ? shotEv.pelletsPerShot : 0).toBe(5);
    const pelletEvents = resA.events.filter((e) => e.type === 'SHOT_ROUND_RESULT');
    expect(pelletEvents.length).toBeGreaterThanOrEqual(1);
    expect(pelletEvents.length).toBeLessThanOrEqual(5);

    const activeMagAfter = resA.nextState.operators[0]!.loadout.rigMags.find(
      (m) => m.id === activeMagBefore.id
    )!;
    expect(activeMagAfter.loadedCount).toBe(loadedBefore - 1);
  });
});

describe('expanded perks raid integration (Fast Hands & Grenadier)', () => {
  it('reduces SEARCH_CONTAINER AP with perk_scavenger_hands and buffs throw range/AP with perk_grenadier', () => {
    const campaign = createInitialCampaign('FLATOV-PERK-INT');
    const state = createInitialRaidState(campaign, 'FLATOV-PERK-INT');
    const op = state.operators[0]!;
    const container = state.containers[0]!;

    expect(getSearchContainerApCost()).toBe(SEARCH_CONTAINER_AP_COST);
    expect(getSearchContainerApCost(['perk_scavenger_hands'])).toBe(2);

    op.perks = ['perk_scavenger_hands', 'perk_grenadier'];
    op.pos = { ...container.pos };
    op.ap = 12;
    container.searched = false;

    const searched = runCmd(state, {
      type: 'SEARCH_CONTAINER',
      unitId: op.id,
      containerId: container.id,
    });
    expect(searched.nextState.operators[0]!.ap).toBe(10);

    // Ensure operator carries a frag grenade and clear an open corridor for throw LoS.
    const throwState = cloneForSetup(searched.nextState);
    const tOp = throwState.operators[0]!;
    const frag = createItemInstance('gren_frag_rgo', throwState.nextItemSeq++);
    const fragDef = getThrowableDef('gren_frag_rgo')!;
    tOp.loadout.throwables = [frag];
    tOp.pos = { x: 4, y: 4, z: 0 };
    tOp.ap = 12;
    const targetDist = fragDef.maxRangeTiles + 2; // beyond base range, inside Grenadier (+3t)
    const targetPos: Vec3 = { x: 4 + targetDist, y: 4, z: 0 };
    for (let x = 4; x <= targetPos.x; x++) {
      const tile = throwState.map.tiles[0]?.[4]?.[x];
      if (tile) {
        tile.walkable = true;
        tile.hasFloor = true;
        tile.cover = { N: 'none', E: 'none', S: 'none', W: 'none' };
        tile.edges = { N: 'open', E: 'open', S: 'open', W: 'open' };
      }
    }

    const preview = previewThrow(throwState, tOp.id, frag.id, targetPos);
    expect(preview.ok).toBe(true);
    expect(preview.maxRangeTiles).toBe(fragDef.maxRangeTiles + 3);
    expect(preview.apCost).toBe(Math.max(1, fragDef.apCost - 1));

    const thrown = runCmd(throwState, {
      type: 'THROW_GRENADE',
      unitId: tOp.id,
      itemId: frag.id,
      targetPos,
    });
    expect(thrown.nextState.operators[0]!.ap).toBe(12 - preview.apCost);
    const throwEv = thrown.events.find((e) => e.type === 'GRENADE_THROWN');
    expect(throwEv?.type === 'GRENADE_THROWN' ? throwEv.apCost : -1).toBe(preview.apCost);
  });
});
