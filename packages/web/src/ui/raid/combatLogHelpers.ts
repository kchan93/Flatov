import type { EntityId, RaidEvent, RaidState } from '@flatov/sim';

export interface CombatLogEntry {
  id: string;
  turn: number;
  side: 'player' | 'enemy';
  kind: 'shot' | 'grenade';
  attackerName: string;
  targetSummary: string;
  modeLabel: string;
  outcomeText: string;
  tone: 'hit' | 'kill' | 'miss' | 'blocked' | 'suppress';
  badges: string[];
}

interface UnitMeta {
  name: string;
  side: 'player' | 'enemy';
}

function buildUnitMap(
  stateBefore: RaidState,
  stateAfter: RaidState
): Map<EntityId, UnitMeta> {
  const map = new Map<EntityId, UnitMeta>();
  for (const state of [stateBefore, stateAfter]) {
    for (const op of state.operators) {
      map.set(op.id, { name: op.name, side: 'player' });
    }
    for (const enemy of state.enemies) {
      map.set(enemy.id, { name: enemy.name, side: 'enemy' });
    }
  }
  return map;
}

function pushUnique(arr: string[], badge: string): void {
  if (!arr.includes(badge)) {
    arr.push(badge);
  }
}

export function buildCombatLogEntriesFromEvents(
  events: readonly RaidEvent[],
  stateBefore: RaidState,
  stateAfter: RaidState,
  startSeq: number
): { entries: CombatLogEntry[]; nextSeq: number } {
  const unitMap = buildUnitMap(stateBefore, stateAfter);
  const entries: CombatLogEntry[] = [];
  let seq = startSeq;
  let currentTurn = stateBefore.turn;
  let pendingOverwatch: { shooterId: EntityId; targetId: EntityId } | null = null;

  const getName = (id: EntityId): string => unitMap.get(id)?.name ?? id;
  const getSide = (id: EntityId): 'player' | 'enemy' => unitMap.get(id)?.side ?? 'enemy';

  let i = 0;
  while (i < events.length) {
    const ev = events[i];
    if (!ev) {
      i++;
      continue;
    }

    if (ev.type === 'TURN_PHASE_CHANGED') {
      currentTurn = ev.turn;
      pendingOverwatch = null;
      i++;
      continue;
    }

    if (ev.type === 'OVERWATCH_TRIGGERED') {
      pendingOverwatch = { shooterId: ev.unitId, targetId: ev.targetId };
      i++;
      continue;
    }

    if (ev.type === 'SHOT_FIRED') {
      const isOverwatch =
        pendingOverwatch !== null &&
        pendingOverwatch.shooterId === ev.shooterId &&
        pendingOverwatch.targetId === ev.targetId;
      pendingOverwatch = null;

      const rounds: Array<Extract<RaidEvent, { type: 'SHOT_ROUND_RESULT' }>> = [];
      let suppressed = false;
      let killed = false;

      let j = i + 1;
      while (j < events.length) {
        const nextEv = events[j];
        if (!nextEv) {
          j++;
          continue;
        }
        if (
          nextEv.type === 'SHOT_FIRED' ||
          nextEv.type === 'GRENADE_THROWN' ||
          nextEv.type === 'TURN_PHASE_CHANGED' ||
          nextEv.type === 'OVERWATCH_TRIGGERED'
        ) {
          break;
        }
        if (
          nextEv.type === 'SHOT_ROUND_RESULT' &&
          nextEv.shooterId === ev.shooterId &&
          nextEv.targetId === ev.targetId
        ) {
          rounds.push(nextEv);
          if (nextEv.targetKilled) {
            killed = true;
          }
        } else if (nextEv.type === 'UNIT_SUPPRESSED' && nextEv.unitId === ev.targetId) {
          suppressed = true;
        } else if (nextEv.type === 'UNIT_KIA' && nextEv.unitId === ev.targetId) {
          killed = true;
        }
        j++;
      }

      const totalRounds = rounds.length > 0 ? rounds.length : ev.rounds;
      let hits = 0;
      let totalDmg = 0;
      let totalSpread = 0;
      let blockedHits = 0;
      let anyBleed = false;
      let anyFracture = false;
      let anyBlacked = false;
      const hitSummaries: string[] = [];

      for (const r of rounds) {
        if (!r.hit) {
          continue;
        }
        hits++;
        const rDmg = r.fleshDamage + r.bluntDamage;
        totalDmg += rDmg;
        totalSpread += r.overflowDamage;
        if (r.armorPenetrated === false) {
          blockedHits++;
        }
        if (r.bleedApplied) anyBleed = true;
        if (r.fractureApplied) anyFracture = true;
        if (r.limbBlacked) anyBlacked = true;
        const limbLabel = r.limb ?? 'BODY';
        hitSummaries.push(
          r.armorPenetrated === false
            ? `${limbLabel} BLK -${r.bluntDamage}`
            : `${limbLabel} -${rDmg}`
        );
      }

      const pelletsPerShot = Math.max(1, Math.trunc(ev.pelletsPerShot ?? 1));
      const isMultiPellet = pelletsPerShot > 1;
      const baseMode = isOverwatch
        ? isMultiPellet
          ? `OVERWATCH (${pelletsPerShot}p)`
          : 'OVERWATCH'
        : ev.mode === 'BURST'
          ? isMultiPellet
            ? `BURST ×${ev.rounds} (${pelletsPerShot}p)`
            : `BURST ×${totalRounds}`
          : isMultiPellet
            ? `${ev.mode} (${pelletsPerShot}p)`
            : ev.mode;
      const modeLabel = ev.targetLimb ? `${baseMode} · ${ev.targetLimb}` : baseMode;

      let outcomeText: string;
      if (isMultiPellet) {
        outcomeText =
          hits === 0
            ? `0/${totalRounds} PELLETS MISS`
            : `${hits}/${totalRounds} PELLETS (-${totalDmg} dmg)`;
      } else if (totalRounds <= 1) {
        const single = rounds[0];
        if (!single || !single.hit) {
          outcomeText = 'MISS';
        } else if (single.armorPenetrated === false) {
          outcomeText = `BLOCKED ${single.limb ?? 'BODY'} -${single.bluntDamage}`;
        } else {
          outcomeText = `HIT ${single.limb ?? 'BODY'} -${single.fleshDamage + single.bluntDamage}`;
        }
      } else if (hits === 0) {
        outcomeText = `0/${totalRounds} MISS`;
      } else {
        const detail = hitSummaries.slice(0, 3).join(', ');
        outcomeText =
          hitSummaries.length <= 3
            ? `${hits}/${totalRounds} HIT: ${detail}`
            : `${hits}/${totalRounds} HIT (-${totalDmg} dmg)`;
      }

      const badges: string[] = [];
      if (killed) pushUnique(badges, 'KIA');
      if (suppressed) pushUnique(badges, 'SUPPRESSED');
      if (totalSpread > 0) pushUnique(badges, `SPREAD -${totalSpread}`);
      if (anyBlacked) pushUnique(badges, 'BLK');
      if (anyBleed) pushUnique(badges, 'BLD');
      if (anyFracture) pushUnique(badges, 'FRC');

      let tone: CombatLogEntry['tone'];
      if (killed) {
        tone = 'kill';
      } else if (hits === 0 && suppressed) {
        tone = 'suppress';
      } else if (hits > 0 && blockedHits === hits) {
        tone = 'blocked';
      } else if (hits > 0) {
        tone = 'hit';
      } else {
        tone = 'miss';
      }

      entries.push({
        id: `clog_${seq++}`,
        turn: currentTurn,
        side: getSide(ev.shooterId),
        kind: 'shot',
        attackerName: getName(ev.shooterId),
        targetSummary: getName(ev.targetId),
        modeLabel,
        outcomeText,
        tone,
        badges,
      });

      i = j;
      continue;
    }

    if (ev.type === 'GRENADE_THROWN') {
      const hitEvents: Array<Extract<RaidEvent, { type: 'GRENADE_HIT_UNIT' }>> = [];
      let smokeDeployed = false;

      let j = i + 1;
      while (j < events.length) {
        const nextEv = events[j];
        if (!nextEv) {
          j++;
          continue;
        }
        if (
          nextEv.type === 'SHOT_FIRED' ||
          nextEv.type === 'GRENADE_THROWN' ||
          nextEv.type === 'TURN_PHASE_CHANGED' ||
          nextEv.type === 'OVERWATCH_TRIGGERED'
        ) {
          break;
        }
        if (nextEv.type === 'GRENADE_HIT_UNIT' && nextEv.throwerId === ev.unitId) {
          hitEvents.push(nextEv);
        } else if (nextEv.type === 'SMOKE_DEPLOYED') {
          smokeDeployed = true;
        }
        j++;
      }

      const modeLabel =
        ev.throwableKind === 'frag'
          ? 'FRAG'
          : ev.throwableKind === 'flash'
            ? 'FLASH'
            : 'SMOKE';
      const targetSummary =
        ev.throwableKind === 'frag'
          ? 'Frag Grenade'
          : ev.throwableKind === 'flash'
            ? 'Flashbang'
            : 'Smoke Grenade';

      const badges: string[] = [];
      let outcomeText = 'No targets hit';
      let tone: CombatLogEntry['tone'] = 'miss';

      if (ev.throwableKind === 'smoke' || smokeDeployed) {
        outcomeText = 'Smoke screen deployed (3t)';
        tone = 'suppress';
      } else if (ev.throwableKind === 'flash') {
        if (hitEvents.length > 0) {
          const penalty = hitEvents[0]?.staggerApPenalty ?? 4;
          const names = hitEvents.map((h) => getName(h.targetId)).join(', ');
          outcomeText = `${names} STAGGERED (-${penalty} AP)`;
          pushUnique(badges, 'STAGGER');
          tone = 'suppress';
        } else {
          outcomeText = 'No targets affected';
          tone = 'miss';
        }
      } else if (hitEvents.length > 0) {
        const anyKilled = hitEvents.some((h) => h.targetKilled);
        const anyBleed = hitEvents.some((h) => h.bleedApplied);
        const anyFracture = hitEvents.some((h) => h.fractureApplied);
        outcomeText = hitEvents
          .map((h) => `${getName(h.targetId)} -${h.damage}${h.targetKilled ? ' KIA' : ''}`)
          .join(', ');
        if (anyKilled) pushUnique(badges, 'KIA');
        if (anyBleed) pushUnique(badges, 'BLD');
        if (anyFracture) pushUnique(badges, 'FRC');
        tone = anyKilled ? 'kill' : 'hit';
      }

      entries.push({
        id: `clog_${seq++}`,
        turn: currentTurn,
        side: getSide(ev.unitId),
        kind: 'grenade',
        attackerName: getName(ev.unitId),
        targetSummary,
        modeLabel,
        outcomeText,
        tone,
        badges,
      });

      i = j;
      continue;
    }

    i++;
  }

  return { entries, nextSeq: seq };
}
