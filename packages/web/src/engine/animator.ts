import { Graphics, Text } from 'pixi.js';
import type { RaidEvent, Vec3 } from '@flatov/sim';
import type { AudioSynth } from '../audio/synth';
import { ISO_TILE_H, ISO_TILE_W } from './projection';
import type { AnimatorAnchors } from './renderer';
import { PALETTE } from './textures';

export interface RaidAnimatorOptions {
  audio?: AudioSynth;
  anchors?: AnimatorAnchors;
  onBusyChange?: (busy: boolean) => void;
}

interface ActivePopup {
  label: Text;
  startX: number;
  startY: number;
  elapsedMs: number;
  durationMs: number;
}

interface ActiveRipple {
  gfx: Graphics;
  cx: number;
  cy: number;
  maxRx: number;
  maxRy: number;
  color: number;
  maxAlpha: number;
  strokeWidth: number;
  elapsedMs: number;
  durationMs: number;
}

interface ActiveTracer {
  gfx: Graphics;
  elapsedMs: number;
  durationMs: number;
}

interface ActiveParticle {
  gfx: Graphics;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  drag: number;
  startScale: number;
  endScale: number;
  elapsedMs: number;
  durationMs: number;
  rotSpeed?: number;
}

interface ActiveArc {
  gfx: Graphics;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  arcHeight: number;
  color: number;
  elapsedMs: number;
  durationMs: number;
}

interface ParticleBurstOptions {
  count: number;
  colors: readonly number[];
  speedMin: number;
  speedMax: number;
  gravity?: number;
  drag?: number;
  radiusMin?: number;
  radiusMax?: number;
  startScale?: number;
  endScale?: number;
  durationMinMs?: number;
  durationMaxMs?: number;
  angleCenter?: number;
  angleSpread?: number;
  shape?: 'circle' | 'rect' | 'streak';
  alpha?: number;
}

interface ActiveEventPlayback {
  event: RaidEvent;
  elapsedMs: number;
  durationMs: number;
  started: boolean;
}

/**
 * Purely visual sequential RaidEvent playback queue.
 * Never mutates canonical RaidState.
 */
export class RaidAnimator {
  private audio: AudioSynth | null;
  private anchors: AnimatorAnchors | null;
  private busyListeners: Set<(busy: boolean) => void> = new Set();

  private queue: RaidEvent[] = [];
  private active: ActiveEventPlayback | null = null;
  private popups: ActivePopup[] = [];
  private ripples: ActiveRipple[] = [];
  private tracers: ActiveTracer[] = [];
  private particles: ActiveParticle[] = [];
  private arcs: ActiveArc[] = [];
  private trackedUnitPos: Map<string, Vec3> = new Map();

  private busy = false;
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private shakeIntensity = 0;
  private shakeElapsedMs = 0;
  private shakeDurationMs = 0;
  private disposed = false;

  constructor(options: RaidAnimatorOptions = {}) {
    this.audio = options.audio ?? null;
    this.anchors = options.anchors ?? null;
    if (options.onBusyChange) {
      this.busyListeners.add(options.onBusyChange);
    }
  }

  public setAnchors(anchors: AnimatorAnchors | null): void {
    this.anchors = anchors;
  }

  public setAudio(audio: AudioSynth | null): void {
    this.audio = audio;
  }

  public onBusyChange(cb: (busy: boolean) => void): () => void {
    this.busyListeners.add(cb);
    return () => {
      this.busyListeners.delete(cb);
    };
  }

  public isBusy(): boolean {
    return this.busy;
  }

  public enqueue(events: RaidEvent[]): void {
    if (this.disposed || events.length === 0) {
      return;
    }
    this.queue.push(...events);
    this.updateBusyState(true);
    this.ensureLoop();
  }

  public fastForward(): void {
    // Clear pending queue, visual overlays, camera shake, and unit overrides immediately
    this.queue.length = 0;
    if (this.active && this.anchors) {
      this.clearUnitOverrideForEvent(this.active.event);
    }
    this.active = null;
    this.clearFxObjects();
    this.shakeIntensity = 0;
    this.shakeDurationMs = 0;
    this.anchors?.applyCameraShake(0, 0);
    this.trackedUnitPos.clear();
    this.stopLoop();
    this.updateBusyState(false);
  }

  public dispose(): void {
    this.disposed = true;
    this.fastForward();
    this.busyListeners.clear();
    this.anchors = null;
    this.audio = null;
  }

  private updateBusyState(nextBusy: boolean): void {
    if (this.busy === nextBusy) {
      return;
    }
    this.busy = nextBusy;
    for (const listener of this.busyListeners) {
      listener(nextBusy);
    }
  }

  private ensureLoop(): void {
    if (this.rafId !== null || this.disposed) {
      return;
    }
    if (typeof requestAnimationFrame !== 'function') {
      // Headless environment fallback: drain synchronously
      this.fastForward();
      return;
    }
    this.lastTimestamp = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.rafId = requestAnimationFrame((ts) => this.tick(ts));
  }

  private stopLoop(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
    }
    this.rafId = null;
  }

  private tick(timestamp: number): void {
    this.rafId = null;
    if (this.disposed) {
      return;
    }

    const rawDt = timestamp - this.lastTimestamp;
    this.lastTimestamp = timestamp;
    const dtMs = Math.max(0, Math.min(80, rawDt));

    // Advance active event queue
    let remainingDt = dtMs;
    while (remainingDt >= 0) {
      if (!this.active) {
        const nextEvent = this.queue.shift();
        if (!nextEvent) {
          break;
        }
        const durationMs = this.getEventDurationMs(nextEvent);
        this.active = { event: nextEvent, elapsedMs: 0, durationMs, started: false };
      }

      if (!this.active.started) {
        this.active.started = true;
        this.onEventStart(this.active.event);
      }

      if (this.active.durationMs === 0) {
        this.onEventComplete(this.active.event);
        this.active = null;
        continue;
      }

      this.active.elapsedMs += remainingDt;
      const t = Math.min(1, this.active.elapsedMs / this.active.durationMs);
      this.onEventProgress(this.active.event, t);

      if (this.active.elapsedMs >= this.active.durationMs) {
        remainingDt = this.active.elapsedMs - this.active.durationMs;
        this.onEventComplete(this.active.event);
        this.active = null;
      } else {
        break;
      }
    }

    this.updatePopups(dtMs);
    this.updateRipples(dtMs);
    this.updateTracers(dtMs);
    this.updateParticles(dtMs);
    this.updateArcs(dtMs);
    this.updateShake(dtMs);

    const hasPendingWork =
      this.active !== null ||
      this.queue.length > 0 ||
      this.popups.length > 0 ||
      this.ripples.length > 0 ||
      this.tracers.length > 0 ||
      this.particles.length > 0 ||
      this.arcs.length > 0 ||
      this.shakeDurationMs > 0;

    if (this.active === null && this.queue.length === 0) {
      this.trackedUnitPos.clear();
      this.updateBusyState(false);
    }

    if (hasPendingWork) {
      this.rafId = requestAnimationFrame((ts) => this.tick(ts));
    }
  }

  private getEventDurationMs(ev: RaidEvent): number {
    switch (ev.type) {
      case 'MOVE_STEP':
        return ev.sprint ? 90 : 125;
      case 'STAIR_TRAVERSE':
        return 220;
      case 'DOOR_TOGGLED':
        return 110;
      case 'DOOR_UNLOCKED':
        return 210;
      case 'DOOR_BREACHED':
        return 250;
      case 'SHOT_FIRED':
        return 135;
      case 'SHOT_ROUND_RESULT':
        return (ev.pelletIndex ?? 0) > 0 ? 45 : 175;
      case 'NOISE_EMITTED':
        return 50;
      case 'RELOAD_TACTICAL_DONE':
      case 'RELOAD_FAST_DROP_DONE':
      case 'MAG_PACKED':
      case 'MAG_UNLOADED':
        return 140;
      case 'RAID_ITEM_EQUIPPED':
        return 120;
      case 'MED_USED':
        return 220;
      case 'BLEED_TICK':
        return 200;
      case 'POWER_SWITCH_ACTIVATED':
        return 260;
      case 'EXTRACT_UNLOCKED':
        return 280;
      case 'OPERATOR_EXTRACTED':
        return 300;
      case 'OPERATOR_MIA':
      case 'UNIT_KIA':
        return 280;
      case 'ENEMY_SPOTTED':
      case 'ENEMY_ALERTED':
      case 'OVERWATCH_TRIGGERED':
        return 160;
      case 'UNIT_STAGGERED':
        return 150;
      case 'UNIT_SUPPRESSED':
        return 120;
      case 'GRENADE_THROWN':
        return 320;
      case 'GRENADE_HIT_UNIT':
        return 160;
      case 'SMOKE_DEPLOYED':
        return 180;
      default:
        return 0;
    }
  }

  private getUnitScreen(unitId: string): { sx: number; sy: number } | null {
    if (!this.anchors) {
      return null;
    }
    const tracked = this.trackedUnitPos.get(unitId);
    if (tracked) {
      return this.anchors.getTileScreenPos(tracked);
    }
    const live = this.anchors.getUnitScreenPos(unitId);
    return live ? { sx: live.sx, sy: live.sy } : null;
  }

  private onEventStart(ev: RaidEvent): void {
    this.audio?.playForRaidEvent(ev);
    if (!this.anchors) {
      return;
    }

    switch (ev.type) {
      case 'MOVE_STEP':
        this.trackedUnitPos.set(ev.unitId, ev.from);
        break;
      case 'STAIR_TRAVERSE':
        this.trackedUnitPos.set(ev.unitId, ev.from);
        break;
      case 'DOOR_UNLOCKED': {
        const pt = this.anchors.getTileScreenPos(ev.pos);
        this.spawnRipple(pt.sx, pt.sy, 1.8, PALETTE.door.lockedFrame, 380, 0.72, 1.8);
        const label = ev.chargesLeft > 0 ? `UNLOCKED (${ev.chargesLeft})` : 'UNLOCKED';
        this.spawnPopup(pt.sx, pt.sy - 30, label, PALETTE.door.lockedBadge, 860);
        break;
      }
      case 'DOOR_BREACHED': {
        const pt = this.anchors.getTileScreenPos(ev.pos);
        this.spawnRipple(pt.sx, pt.sy, 2.5, PALETTE.overlay.noiseLoud, 420, 0.72, 2.0);
        this.spawnParticleBurst(pt.sx, pt.sy - 10, {
          count: 10,
          colors: [0x8a5838, 0xd6b48a, 0x5b4a3b],
          speedMin: 45,
          speedMax: 120,
          gravity: 210,
          drag: 0.96,
          radiusMin: 2,
          radiusMax: 4,
          durationMinMs: 280,
          durationMaxMs: 520,
          shape: 'rect',
        });
        this.spawnPopup(pt.sx, pt.sy - 30, 'BREACH!', PALETTE.overlay.noiseAmber, 780);
        this.triggerShake(5.5, 210);
        break;
      }
      case 'SHOT_FIRED': {
        const shooterPt = this.getUnitScreen(ev.shooterId);
        const targetPt = this.getUnitScreen(ev.targetId);
        if (shooterPt && targetPt) {
          const angle = Math.atan2(targetPt.sy - shooterPt.sy, targetPt.sx - shooterPt.sx);
          const pellets = Math.max(1, Math.trunc(ev.pelletsPerShot ?? 1));
          if (pellets > 1) {
            const fanCount = Math.min(5, pellets);
            const perpX = -Math.sin(angle);
            const perpY = Math.cos(angle);
            for (let f = 0; f < fanCount; f++) {
              const offset = (f - (fanCount - 1) / 2) * 7;
              this.spawnEnhancedTracer(
                shooterPt.sx,
                shooterPt.sy - 16,
                targetPt.sx + perpX * offset,
                targetPt.sy - 16 + perpY * offset,
                ev.suppressed
              );
            }
          } else {
            this.spawnEnhancedTracer(
              shooterPt.sx,
              shooterPt.sy - 16,
              targetPt.sx,
              targetPt.sy - 16,
              ev.suppressed
            );
          }
          this.spawnDirectionalMuzzleFlash(shooterPt.sx, shooterPt.sy - 16, angle, ev.suppressed);
        }
        if (!ev.suppressed) {
          this.triggerShake(2.2, 95);
        }
        break;
      }
      case 'SHOT_ROUND_RESULT': {
        const targetPt = this.getUnitScreen(ev.targetId);
        const shooterPt = this.getUnitScreen(ev.shooterId);
        const pelletOffsetY = (ev.pelletIndex ?? 0) * 11;
        if (ev.roundIndex > 0 && (ev.pelletIndex ?? 0) === 0 && shooterPt && targetPt) {
          const angle = Math.atan2(targetPt.sy - shooterPt.sy, targetPt.sx - shooterPt.sx);
          this.spawnEnhancedTracer(shooterPt.sx, shooterPt.sy - 16, targetPt.sx, targetPt.sy - 16, false);
          this.spawnDirectionalMuzzleFlash(shooterPt.sx, shooterPt.sy - 16, angle, false);
        }
        if (targetPt) {
          if (!ev.hit) {
            this.spawnParticleBurst(targetPt.sx, targetPt.sy - 12, {
              count: 5,
              colors: [0x94a3b8, 0xcbd5e1, 0x64748b],
              speedMin: 20,
              speedMax: 55,
              gravity: -15,
              drag: 0.92,
              radiusMin: 2.5,
              radiusMax: 5,
              startScale: 0.7,
              endScale: 1.6,
              durationMinMs: 240,
              durationMaxMs: 420,
              alpha: 0.65,
            });
            this.spawnPopup(targetPt.sx, targetPt.sy - 36 - pelletOffsetY, 'MISS', 0x94a3b8, 650);
          } else {
            if (ev.armorPenetrated === false) {
              this.spawnParticleBurst(targetPt.sx, targetPt.sy - 16, {
                count: 7,
                colors: [0x7dd3fc, 0xffffff, 0x38bdf8],
                speedMin: 55,
                speedMax: 135,
                gravity: 190,
                drag: 0.96,
                radiusMin: 1.8,
                radiusMax: 3.2,
                durationMinMs: 180,
                durationMaxMs: 340,
                shape: 'streak',
              });
            } else {
              this.spawnParticleBurst(targetPt.sx, targetPt.sy - 16, {
                count: ev.targetKilled ? 12 : 7,
                colors: [0xef4444, 0xb91c1c, 0xf87171],
                speedMin: 35,
                speedMax: ev.targetKilled ? 120 : 90,
                gravity: 170,
                drag: 0.94,
                radiusMin: 1.8,
                radiusMax: 3.4,
                durationMinMs: 220,
                durationMaxMs: 420,
              });
            }

            const color = ev.armorPenetrated === false ? PALETTE.overlay.reachable : PALETTE.overlay.shotLine;
            const totalDmg = ev.fleshDamage + ev.bluntDamage;
            const limbTag = ev.limb ? `${ev.limb} ` : '';
            const label =
              ev.armorPenetrated === false
                ? ev.bluntDamage > 0
                  ? `${limbTag}BLK -${ev.bluntDamage}`
                  : `${limbTag}BLK`
                : `${limbTag}-${totalDmg}`;
            this.spawnPopup(targetPt.sx, targetPt.sy - 36 - pelletOffsetY, label, color, 820);

            let stackOffset = 14 + pelletOffsetY;
            if (ev.overflowDamage > 0) {
              this.spawnPopup(
                targetPt.sx,
                targetPt.sy - 36 - stackOffset,
                `SPREAD -${ev.overflowDamage}`,
                0xf59e0b,
                880
              );
              stackOffset += 13;
            }
            if (ev.bleedApplied) {
              this.spawnPopup(targetPt.sx, targetPt.sy - 36 - stackOffset, 'BLEED', PALETTE.overlay.bleed, 880);
              stackOffset += 13;
            }
            if (ev.fractureApplied) {
              this.spawnPopup(targetPt.sx, targetPt.sy - 36 - stackOffset, 'FRACTURE', PALETTE.overlay.fracture, 880);
              stackOffset += 13;
            }
            if (ev.limbBlacked) {
              this.spawnPopup(targetPt.sx, targetPt.sy - 36 - stackOffset, 'BLACKED', 0xf97316, 920);
              stackOffset += 13;
            }
            if (ev.targetKilled) {
              this.spawnRipple(targetPt.sx, targetPt.sy, 1.5, PALETTE.overlay.bleed, 420, 0.7, 2.2);
              this.spawnPopup(targetPt.sx, targetPt.sy - 36 - stackOffset, 'KIA', PALETTE.overlay.bleed, 1050);
              this.triggerShake(4.2, 160);
            }
          }
        }
        break;
      }
      case 'NOISE_EMITTED': {
        const pt = this.anchors.getTileScreenPos(ev.noise.pos);
        const loud = ev.noise.kind === 'gunshot' || ev.noise.kind === 'breach';
        if (loud) {
          this.spawnRipple(
            pt.sx,
            pt.sy,
            Math.min(ev.noise.radius, 11),
            PALETTE.overlay.noiseLoud,
            680,
            0.7,
            2.0
          );
        } else if (ev.noise.kind === 'power_switch') {
          this.spawnRipple(
            pt.sx,
            pt.sy,
            Math.min(ev.noise.radius, 11),
            PALETTE.overlay.noiseAmber,
            700,
            0.7,
            2.0
          );
        } else {
          this.spawnRipple(
            pt.sx,
            pt.sy,
            Math.min(ev.noise.radius, 7),
            PALETTE.overlay.noiseQuiet,
            420,
            0.4,
            1.4
          );
        }
        break;
      }
      case 'RELOAD_TACTICAL_DONE':
      case 'RELOAD_FAST_DROP_DONE':
      case 'MAG_PACKED':
      case 'MAG_UNLOADED': {
        const pt = this.getUnitScreen(ev.unitId);
        if (pt) {
          const text =
            ev.type === 'RELOAD_FAST_DROP_DONE'
              ? 'DROP MAG'
              : ev.type === 'MAG_PACKED'
                ? 'MAG PACKED'
                : ev.type === 'MAG_UNLOADED'
                  ? 'UNLOADED'
                  : 'RELOAD';
          this.spawnPopup(pt.sx, pt.sy - 34, text, PALETTE.overlay.reachable, 640);
        }
        break;
      }
      case 'RAID_ITEM_EQUIPPED': {
        const pt = this.getUnitScreen(ev.unitId);
        if (pt) {
          this.spawnPopup(pt.sx, pt.sy - 34, 'EQUIPPED', PALETTE.overlay.extractOpen, 620);
        }
        break;
      }
      case 'MED_USED': {
        const pt = this.getUnitScreen(ev.targetUnitId);
        if (pt) {
          this.spawnParticleBurst(pt.sx, pt.sy - 14, {
            count: 6,
            colors: [0x3fb950, 0x86efac, 0x22c55e],
            speedMin: 18,
            speedMax: 44,
            gravity: -65,
            drag: 0.94,
            radiusMin: 1.8,
            radiusMax: 3.2,
            startScale: 1,
            endScale: 0.4,
            durationMinMs: 420,
            durationMaxMs: 680,
            angleCenter: -Math.PI * 0.5,
            angleSpread: Math.PI * 0.7,
          });
          const text =
            ev.healedHp > 0
              ? `+${ev.healedHp} HP`
              : ev.bleedCleared
                ? 'BANDAGED'
                : ev.fractureCleared
                  ? 'SPLINTED'
                  : 'PAINKILLER';
          this.spawnPopup(pt.sx, pt.sy - 36, text, PALETTE.overlay.extractOpen, 820);
        }
        break;
      }
      case 'BLEED_TICK': {
        const pt = this.getUnitScreen(ev.unitId);
        if (pt) {
          this.spawnPopup(pt.sx, pt.sy - 36, `-${ev.damage} BLEED`, PALETTE.overlay.bleed, 780);
        }
        break;
      }
      case 'POWER_SWITCH_ACTIVATED': {
        const pt = this.anchors.getTileScreenPos(ev.pos);
        this.spawnRipple(pt.sx, pt.sy, 4.5, PALETTE.overlay.noiseAmber, 680, 0.7, 2.0);
        this.spawnPopup(pt.sx, pt.sy - 34, 'POWER ON', PALETTE.overlay.extractOpen, 920);
        break;
      }
      case 'EXTRACT_UNLOCKED': {
        const centerPt = this.anchors.getTileScreenPos({
          x: Math.floor(this.anchors.mapW / 2),
          y: Math.floor(this.anchors.mapH / 2),
          z: 0,
        });
        this.spawnPopup(centerPt.sx, centerPt.sy - 20, `${ev.name} OPEN`, PALETTE.overlay.extractOpen, 1100);
        break;
      }
      case 'OPERATOR_EXTRACTED': {
        const pt = this.getUnitScreen(ev.unitId);
        if (pt) {
          this.spawnPopup(pt.sx, pt.sy - 36, 'EXTRACTED', PALETTE.overlay.extractOpen, 1050);
        }
        break;
      }
      case 'OPERATOR_MIA': {
        const pt = this.getUnitScreen(ev.unitId);
        if (pt) {
          this.spawnPopup(pt.sx, pt.sy - 36, 'MIA', PALETTE.overlay.movePathWarn, 950);
        }
        break;
      }
      case 'UNIT_KIA': {
        const pt = this.getUnitScreen(ev.unitId);
        if (pt) {
          this.spawnPopup(pt.sx, pt.sy - 42, 'KIA', PALETTE.overlay.bleed, 980);
        }
        this.triggerShake(4.0, 180);
        break;
      }
      case 'OVERWATCH_TRIGGERED': {
        const pt = this.getUnitScreen(ev.unitId);
        if (pt) {
          this.spawnPopup(pt.sx, pt.sy - 38, 'OVERWATCH!', PALETTE.overlay.overwatch, 820);
        }
        break;
      }
      case 'ENEMY_ALERTED': {
        if (!this.anchors.isUnitVisible?.(ev.enemyId)) {
          break;
        }
        const pt = this.getUnitScreen(ev.enemyId);
        if (pt) {
          const isCombat = ev.aiState === 'COMBAT';
          this.spawnPopup(
            pt.sx,
            pt.sy - 46,
            isCombat ? '! ALERTED' : '? HEARD',
            isCombat ? 0xef4444 : 0xf59e0b,
            850
          );
        }
        break;
      }
      case 'UNIT_STAGGERED': {
        const pt = this.getUnitScreen(ev.unitId);
        if (pt) {
          this.spawnPopup(pt.sx, pt.sy - 36, 'STAGGERED', PALETTE.overlay.overwatch, 740);
        }
        break;
      }
      case 'UNIT_SUPPRESSED': {
        const pt = this.getUnitScreen(ev.unitId);
        if (pt) {
          this.spawnPopup(pt.sx, pt.sy - 48, 'SUPPRESSED', 0x38bdf8, 950);
        }
        break;
      }
      case 'ENEMY_SPOTTED': {
        const pt = this.anchors.getTileScreenPos(ev.pos);
        this.spawnPopup(pt.sx, pt.sy - 36, 'SPOTTED!', PALETTE.overlay.overwatch, 760);
        break;
      }
      case 'GRENADE_THROWN': {
        const fromPt = this.anchors.getTileScreenPos(ev.from);
        const toPt = this.anchors.getTileScreenPos(ev.targetPos);
        const color =
          ev.throwableKind === 'frag'
            ? 0xf97316
            : ev.throwableKind === 'flash'
              ? 0xfef08a
              : 0xcbd5e1;
        this.spawnGrenadeArc(fromPt.sx, fromPt.sy - 16, toPt.sx, toPt.sy, color);
        this.spawnExplosionVfx(toPt.sx, toPt.sy, ev.throwableKind);
        this.spawnRipple(
          toPt.sx,
          toPt.sy,
          ev.throwableKind === 'smoke' ? 2.2 : 2.8,
          color,
          ev.throwableKind === 'frag' ? 580 : 480,
          0.85,
          ev.throwableKind === 'frag' ? 3.2 : 2.2
        );
        const text =
          ev.throwableKind === 'frag'
            ? 'BOOM!'
            : ev.throwableKind === 'flash'
              ? 'FLASH!'
              : 'SMOKE';
        this.spawnPopup(toPt.sx, toPt.sy - 34, text, color, 820);
        if (ev.throwableKind === 'frag') {
          this.triggerShake(7.5, 260);
        } else if (ev.throwableKind === 'flash') {
          this.triggerShake(4.0, 180);
        }
        break;
      }
      case 'GRENADE_HIT_UNIT': {
        const pt = this.getUnitScreen(ev.targetId);
        if (pt) {
          if (ev.throwableKind === 'flash') {
            const label = ev.overwatchCleared
              ? `FLASHED -${ev.staggerApPenalty} AP · OW`
              : `FLASHED -${ev.staggerApPenalty} AP`;
            this.spawnPopup(pt.sx, pt.sy - 44, label, 0xfacc15, 920);
          } else {
            this.spawnPopup(
              pt.sx,
              pt.sy - 40,
              ev.targetKilled ? `BLAST -${ev.damage} KIA` : `BLAST -${ev.damage}`,
              0xef4444,
              920
            );
            if (ev.bleedApplied) {
              this.spawnPopup(pt.sx, pt.sy - 54, 'BLEED', PALETTE.overlay.bleed, 920);
            }
            if (ev.fractureApplied) {
              this.spawnPopup(pt.sx, pt.sy - 68, 'FRACTURE', PALETTE.overlay.fracture, 920);
            }
          }
        }
        break;
      }
      case 'SMOKE_DEPLOYED': {
        const pt = this.anchors.getTileScreenPos(ev.center);
        this.spawnRipple(pt.sx, pt.sy, 2.0, 0xe2e8f0, 520, 0.55, 2.0);
        break;
      }
      default:
        break;
    }
  }

  private onEventProgress(ev: RaidEvent, t: number): void {
    if (!this.anchors) {
      return;
    }

    if (ev.type === 'MOVE_STEP') {
      const worldPos: Vec3 = {
        x: ev.from.x + (ev.to.x - ev.from.x) * t,
        y: ev.from.y + (ev.to.y - ev.from.y) * t,
        z: ev.from.z + (ev.to.z - ev.from.z) * t,
      };
      const hopY = -Math.sin(t * Math.PI) * (ev.sprint ? 9 : 5.5);
      this.anchors.setUnitVisualOverride(ev.unitId, { worldPos, offsetY: hopY });
      return;
    }

    if (ev.type === 'STAIR_TRAVERSE') {
      const worldPos: Vec3 = {
        x: ev.from.x + (ev.to.x - ev.from.x) * t,
        y: ev.from.y + (ev.to.y - ev.from.y) * t,
        z: ev.from.z + (ev.to.z - ev.from.z) * t,
      };
      this.anchors.setUnitVisualOverride(ev.unitId, {
        worldPos,
        alpha: 0.65 + Math.abs(t - 0.5) * 0.7,
      });
      return;
    }

    if (ev.type === 'SHOT_ROUND_RESULT' && ev.hit) {
      const flash = Math.max(0, 1 - t * 2.2);
      const kick = Math.max(0, 1 - t * 2.8) * 5;
      let offsetX = 0;
      let offsetY = 0;
      const shooterPt = this.getUnitScreen(ev.shooterId);
      const targetPt = this.getUnitScreen(ev.targetId);
      if (shooterPt && targetPt && kick > 0.1) {
        const dx = targetPt.sx - shooterPt.sx;
        const dy = targetPt.sy - shooterPt.sy;
        const len = Math.hypot(dx, dy);
        if (len > 0.5) {
          offsetX = (dx / len) * kick;
          offsetY = (dy / len) * kick * 0.6;
        }
      }
      this.anchors.setUnitVisualOverride(ev.targetId, {
        hitFlash: flash,
        hitColor: ev.armorPenetrated === false ? PALETTE.overlay.reachable : 0xffffff,
        offsetX,
        offsetY,
      });
      return;
    }

    if (ev.type === 'BLEED_TICK') {
      this.anchors.setUnitVisualOverride(ev.unitId, {
        hitFlash: Math.max(0, 1 - t * 2) * 0.6,
        hitColor: PALETTE.overlay.bleed,
      });
    }
  }

  private onEventComplete(ev: RaidEvent): void {
    if (ev.type === 'MOVE_STEP' || ev.type === 'STAIR_TRAVERSE') {
      this.trackedUnitPos.set(ev.unitId, ev.to);
    }
    this.clearUnitOverrideForEvent(ev);
  }

  private clearUnitOverrideForEvent(ev: RaidEvent): void {
    if (!this.anchors) {
      return;
    }
    if (ev.type === 'MOVE_STEP' || ev.type === 'STAIR_TRAVERSE' || ev.type === 'BLEED_TICK') {
      this.anchors.setUnitVisualOverride(ev.unitId, null);
    } else if (ev.type === 'SHOT_ROUND_RESULT') {
      this.anchors.setUnitVisualOverride(ev.targetId, null);
    }
  }

  private spawnEnhancedTracer(x1: number, y1: number, x2: number, y2: number, suppressed: boolean): void {
    if (!this.anchors) return;
    const gfx = new Graphics();
    // Outer soft glow streak
    gfx.moveTo(x1, y1)
      .lineTo(x2, y2)
      .stroke({
        width: suppressed ? 3.2 : 5.2,
        color: suppressed ? 0x38bdf8 : 0xf97316,
        alpha: suppressed ? 0.32 : 0.42,
        cap: 'round',
      });
    // Bright narrow core streak
    gfx.moveTo(x1, y1)
      .lineTo(x2, y2)
      .stroke({
        width: suppressed ? 1.3 : 2.1,
        color: suppressed ? 0xe0f2fe : 0xfef9c3,
        alpha: 0.96,
        cap: 'round',
      });
    this.anchors.fxLayer.addChild(gfx);
    this.tracers.push({ gfx, elapsedMs: 0, durationMs: 135 });
  }

  private spawnDirectionalMuzzleFlash(x: number, y: number, angleRad: number, suppressed: boolean): void {
    if (!this.anchors) return;
    const gfx = new Graphics();
    const cos = Math.cos(angleRad);
    const sin = Math.sin(angleRad);
    const px = -sin;
    const py = cos;
    const mx = x + cos * 12;
    const my = y + sin * 12;

    if (suppressed) {
      gfx.circle(mx, my, 5).fill({ color: 0x7dd3fc, alpha: 0.55 });
      gfx.poly([
        mx,
        my,
        mx + cos * 10 + px * 3,
        my + sin * 10 + py * 3,
        mx + cos * 10 - px * 3,
        my + sin * 10 - py * 3,
      ]).fill({ color: 0xe0f2fe, alpha: 0.65 });
    } else {
      // Soft outer amber bloom
      gfx.circle(mx + cos * 3, my + sin * 3, 13).fill({ color: 0xf97316, alpha: 0.36 });
      // 3-prong directional muzzle cone
      const prongAngles = [angleRad, angleRad - 0.38, angleRad + 0.38];
      const prongLens = [18, 12, 12];
      for (let i = 0; i < prongAngles.length; i++) {
        const a = prongAngles[i]!;
        const len = prongLens[i]!;
        const cx = Math.cos(a);
        const cy = Math.sin(a);
        const ox = -cy * (i === 0 ? 4.2 : 2.6);
        const oy = cx * (i === 0 ? 4.2 : 2.6);
        gfx.poly([
          mx + ox,
          my + oy,
          mx + cx * len,
          my + cy * len,
          mx - ox,
          my - oy,
        ]).fill({ color: i === 0 ? 0xfef08a : 0xfb923c, alpha: 0.92 });
      }
      gfx.circle(mx, my, 5.5).fill({ color: 0xffffff, alpha: 0.95 });
    }
    this.anchors.fxLayer.addChild(gfx);
    this.tracers.push({ gfx, elapsedMs: 0, durationMs: 90 });

    // Eject 1-2 spinning brass casings perpendicular to barrel
    this.spawnParticleBurst(x + cos * 4, y + sin * 4, {
      count: suppressed ? 1 : 2,
      colors: [0xfbbf24, 0xf59e0b],
      speedMin: 32,
      speedMax: 60,
      gravity: 230,
      drag: 0.97,
      radiusMin: 1.6,
      radiusMax: 2.2,
      durationMinMs: 260,
      durationMaxMs: 380,
      angleCenter: angleRad + Math.PI * 0.55,
      angleSpread: 0.45,
      shape: 'rect',
    });
  }

  private spawnParticleBurst(x: number, y: number, opts: ParticleBurstOptions): void {
    if (!this.anchors || opts.count <= 0) return;
    const gravity = opts.gravity ?? 0;
    const drag = opts.drag ?? 0.95;
    const rMin = opts.radiusMin ?? 1.5;
    const rMax = opts.radiusMax ?? 3.5;
    const sScale = opts.startScale ?? 1;
    const eScale = opts.endScale ?? 0.5;
    const dMin = opts.durationMinMs ?? 200;
    const dMax = opts.durationMaxMs ?? 450;
    const aCenter = opts.angleCenter ?? 0;
    const aSpread = opts.angleSpread ?? Math.PI * 2;
    const shape = opts.shape ?? 'circle';
    const baseAlpha = opts.alpha ?? 0.92;

    for (let i = 0; i < opts.count; i++) {
      const angle = aCenter + (Math.random() - 0.5) * aSpread;
      const speed = opts.speedMin + Math.random() * Math.max(0, opts.speedMax - opts.speedMin);
      const radius = rMin + Math.random() * Math.max(0, rMax - rMin);
      const durationMs = dMin + Math.random() * Math.max(0, dMax - dMin);
      const color = opts.colors[i % opts.colors.length] ?? 0xffffff;

      const gfx = new Graphics();
      if (shape === 'rect') {
        gfx.rect(-radius, -radius * 0.6, radius * 2, radius * 1.2).fill({ color, alpha: baseAlpha });
      } else if (shape === 'streak') {
        const vx = Math.cos(angle);
        const vy = Math.sin(angle);
        gfx.moveTo(-vx * radius * 1.8, -vy * radius * 1.8)
          .lineTo(vx * radius * 1.8, vy * radius * 1.8)
          .stroke({ width: 1.6, color, alpha: baseAlpha, cap: 'round' });
      } else {
        gfx.circle(0, 0, radius).fill({ color, alpha: baseAlpha });
      }
      gfx.position.set(x, y);
      gfx.scale.set(sScale);
      this.anchors.fxLayer.addChild(gfx);

      this.particles.push({
        gfx,
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity,
        drag,
        startScale: sScale,
        endScale: eScale,
        elapsedMs: 0,
        durationMs,
        rotSpeed: shape === 'rect' ? (Math.random() - 0.5) * 14 : undefined,
      });
    }
  }

  private spawnGrenadeArc(x1: number, y1: number, x2: number, y2: number, color: number): void {
    if (!this.anchors) return;
    const gfx = new Graphics();
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const arcHeight = Math.max(28, Math.min(72, dist * 0.28));
    this.anchors.fxLayer.addChild(gfx);
    this.arcs.push({
      gfx,
      x1,
      y1,
      x2,
      y2,
      arcHeight,
      color,
      elapsedMs: 0,
      durationMs: 200,
    });
  }

  private spawnExplosionVfx(x: number, y: number, kind: 'frag' | 'flash' | 'smoke'): void {
    if (!this.anchors) return;
    if (kind === 'frag') {
      const core = new Graphics();
      core.circle(x, y - 6, 30).fill({ color: 0xf97316, alpha: 0.45 });
      core.circle(x, y - 6, 19).fill({ color: 0xfef08a, alpha: 0.85 });
      core.circle(x, y - 6, 10).fill({ color: 0xffffff, alpha: 0.95 });
      this.anchors.fxLayer.addChild(core);
      this.tracers.push({ gfx: core, elapsedMs: 0, durationMs: 210 });

      this.spawnParticleBurst(x, y - 6, {
        count: 14,
        colors: [0xf97316, 0xfef08a, 0xef4444],
        speedMin: 60,
        speedMax: 165,
        gravity: 165,
        drag: 0.94,
        radiusMin: 2,
        radiusMax: 4,
        durationMinMs: 260,
        durationMaxMs: 520,
        shape: 'streak',
      });
      this.spawnParticleBurst(x, y - 8, {
        count: 6,
        colors: [0x64748b, 0x475569, 0x94a3b8],
        speedMin: 18,
        speedMax: 48,
        gravity: -45,
        drag: 0.92,
        radiusMin: 5,
        radiusMax: 9,
        startScale: 0.8,
        endScale: 2.0,
        durationMinMs: 420,
        durationMaxMs: 740,
        alpha: 0.55,
      });
      return;
    }

    if (kind === 'flash') {
      const burst = new Graphics();
      burst.circle(x, y - 6, 34).fill({ color: 0xfef08a, alpha: 0.5 });
      burst.circle(x, y - 6, 16).fill({ color: 0xffffff, alpha: 0.98 });
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const inner = 8;
        const outer = i % 2 === 0 ? 40 : 28;
        burst
          .moveTo(x + Math.cos(a) * inner, y - 6 + Math.sin(a) * inner)
          .lineTo(x + Math.cos(a) * outer, y - 6 + Math.sin(a) * outer)
          .stroke({ width: i % 2 === 0 ? 2.4 : 1.5, color: i % 2 === 0 ? 0xffffff : 0xfef08a, alpha: 0.92 });
      }
      this.anchors.fxLayer.addChild(burst);
      this.tracers.push({ gfx: burst, elapsedMs: 0, durationMs: 240 });
      return;
    }

    // Smoke grenade billowing plume
    this.spawnParticleBurst(x, y - 6, {
      count: 10,
      colors: [0xcbd5e1, 0xe2e8f0, 0x94a3b8],
      speedMin: 16,
      speedMax: 52,
      gravity: -35,
      drag: 0.91,
      radiusMin: 6,
      radiusMax: 12,
      startScale: 0.6,
      endScale: 1.9,
      durationMinMs: 450,
      durationMaxMs: 820,
      alpha: 0.58,
    });
  }

  private spawnRipple(
    cx: number,
    cy: number,
    radiusTiles: number,
    color: number,
    durationMs: number,
    maxAlpha = 0.65,
    strokeWidth = 1.8
  ): void {
    if (!this.anchors) return;
    const gfx = new Graphics();
    this.anchors.fxLayer.addChild(gfx);
    this.ripples.push({
      gfx,
      cx,
      cy,
      maxRx: radiusTiles * ISO_TILE_W * 0.5,
      maxRy: radiusTiles * ISO_TILE_H * 0.5,
      color,
      maxAlpha,
      strokeWidth,
      elapsedMs: 0,
      durationMs,
    });
  }

  private spawnPopup(x: number, y: number, text: string, color: number, durationMs: number): void {
    if (!this.anchors) return;
    const label = new Text({
      text,
      style: {
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 12,
        fontWeight: '800',
        fill: color,
        stroke: { color: 0x05070a, width: 3 },
      },
    });
    label.anchor.set(0.5, 0.5);
    label.position.set(x, y);
    this.anchors.fxLayer.addChild(label);
    this.popups.push({ label, startX: x, startY: y, elapsedMs: 0, durationMs });
  }

  private triggerShake(intensity: number, durationMs: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeDurationMs = Math.max(this.shakeDurationMs, durationMs);
    this.shakeElapsedMs = 0;
  }

  private updatePopups(dtMs: number): void {
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      if (!p) continue;
      p.elapsedMs += dtMs;
      const t = p.elapsedMs / p.durationMs;
      if (t >= 1) {
        p.label.destroy();
        this.popups.splice(i, 1);
      } else {
        p.label.position.set(p.startX, p.startY - t * 24);
        p.label.alpha = t > 0.65 ? (1 - t) / 0.35 : 1;
      }
    }
  }

  private updateRipples(dtMs: number): void {
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      if (!r) continue;
      r.elapsedMs += dtMs;
      const t = r.elapsedMs / r.durationMs;
      if (t >= 1) {
        r.gfx.removeFromParent();
        r.gfx.destroy();
        this.ripples.splice(i, 1);
      } else {
        const eased = 1 - (1 - t) * (1 - t);
        const fade = (1 - t) * (1 - t);
        r.gfx.clear();
        r.gfx
          .ellipse(r.cx, r.cy, Math.max(2, r.maxRx * eased), Math.max(1, r.maxRy * eased))
          .stroke({ width: r.strokeWidth, color: r.color, alpha: fade * r.maxAlpha });
      }
    }
  }

  private updateTracers(dtMs: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      if (!tr) continue;
      tr.elapsedMs += dtMs;
      const t = tr.elapsedMs / tr.durationMs;
      if (t >= 1) {
        tr.gfx.destroy();
        this.tracers.splice(i, 1);
      } else {
        tr.gfx.alpha = 1 - t;
      }
    }
  }

  private updateParticles(dtMs: number): void {
    const dtSec = dtMs / 1000;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      if (!p) continue;
      p.elapsedMs += dtMs;
      const t = p.elapsedMs / p.durationMs;
      if (t >= 1) {
        p.gfx.removeFromParent();
        p.gfx.destroy();
        this.particles.splice(i, 1);
      } else {
        const dragStep = Math.pow(p.drag, dtSec * 60);
        p.vx *= dragStep;
        p.vy = p.vy * dragStep + p.gravity * dtSec;
        p.x += p.vx * dtSec;
        p.y += p.vy * dtSec;
        p.gfx.position.set(p.x, p.y);
        const scale = p.startScale + (p.endScale - p.startScale) * t;
        p.gfx.scale.set(scale);
        p.gfx.alpha = 1 - t * t;
        if (p.rotSpeed !== undefined) {
          p.gfx.rotation += p.rotSpeed * dtSec;
        }
      }
    }
  }

  private updateArcs(dtMs: number): void {
    for (let i = this.arcs.length - 1; i >= 0; i--) {
      const a = this.arcs[i];
      if (!a) continue;
      a.elapsedMs += dtMs;
      const t = Math.min(1, a.elapsedMs / a.durationMs);
      if (a.elapsedMs >= a.durationMs) {
        a.gfx.removeFromParent();
        a.gfx.destroy();
        this.arcs.splice(i, 1);
      } else {
        const px = a.x1 + (a.x2 - a.x1) * t;
        const py = a.y1 + (a.y2 - a.y1) * t - Math.sin(t * Math.PI) * a.arcHeight;
        const trailT = Math.max(0, t - 0.18);
        const tx = a.x1 + (a.x2 - a.x1) * trailT;
        const ty = a.y1 + (a.y2 - a.y1) * trailT - Math.sin(trailT * Math.PI) * a.arcHeight;
        a.gfx.clear();
        a.gfx
          .moveTo(tx, ty)
          .lineTo(px, py)
          .stroke({ width: 2.2, color: a.color, alpha: 0.65, cap: 'round' });
        a.gfx.circle(px, py, 3.6)
          .fill({ color: a.color, alpha: 0.96 })
          .stroke({ width: 1, color: 0x0b0f14 });
      }
    }
  }

  private updateShake(dtMs: number): void {
    if (!this.anchors || this.shakeDurationMs <= 0) {
      return;
    }
    this.shakeElapsedMs += dtMs;
    if (this.shakeElapsedMs >= this.shakeDurationMs) {
      this.shakeDurationMs = 0;
      this.shakeIntensity = 0;
      this.anchors.applyCameraShake(0, 0);
      return;
    }
    const decay = 1 - this.shakeElapsedMs / this.shakeDurationMs;
    const dx = (Math.random() * 2 - 1) * this.shakeIntensity * decay;
    const dy = (Math.random() * 2 - 1) * this.shakeIntensity * decay;
    this.anchors.applyCameraShake(dx, dy);
  }

  private clearFxObjects(): void {
    for (const p of this.popups) {
      p.label.removeFromParent();
      p.label.destroy();
    }
    for (const r of this.ripples) {
      r.gfx.removeFromParent();
      r.gfx.destroy();
    }
    for (const t of this.tracers) {
      t.gfx.removeFromParent();
      t.gfx.destroy();
    }
    for (const pt of this.particles) {
      pt.gfx.removeFromParent();
      pt.gfx.destroy();
    }
    for (const a of this.arcs) {
      a.gfx.removeFromParent();
      a.gfx.destroy();
    }
    this.popups.length = 0;
    this.ripples.length = 0;
    this.tracers.length = 0;
    this.particles.length = 0;
    this.arcs.length = 0;
  }
}
