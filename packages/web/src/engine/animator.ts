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
    this.updateShake(dtMs);

    const hasPendingWork =
      this.active !== null ||
      this.queue.length > 0 ||
      this.popups.length > 0 ||
      this.ripples.length > 0 ||
      this.tracers.length > 0 ||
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
        return 175;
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
        this.spawnPopup(pt.sx, pt.sy - 30, 'BREACH!', PALETTE.overlay.noiseAmber, 780);
        this.triggerShake(5.5, 210);
        break;
      }
      case 'SHOT_FIRED': {
        const shooterPt = this.getUnitScreen(ev.shooterId);
        const targetPt = this.getUnitScreen(ev.targetId);
        if (shooterPt && targetPt) {
          this.spawnTracer(shooterPt.sx, shooterPt.sy - 16, targetPt.sx, targetPt.sy - 16, ev.suppressed);
          this.spawnMuzzleFlash(shooterPt.sx, shooterPt.sy - 16, ev.suppressed);
        }
        if (!ev.suppressed) {
          this.triggerShake(2.2, 95);
        }
        break;
      }
      case 'SHOT_ROUND_RESULT': {
        const targetPt = this.getUnitScreen(ev.targetId);
        const shooterPt = this.getUnitScreen(ev.shooterId);
        if (ev.roundIndex > 0 && shooterPt && targetPt) {
          this.spawnTracer(shooterPt.sx, shooterPt.sy - 16, targetPt.sx, targetPt.sy - 16, false);
        }
        if (targetPt) {
          if (!ev.hit) {
            this.spawnPopup(targetPt.sx, targetPt.sy - 36, 'MISS', 0x94a3b8, 650);
          } else {
            const color = ev.armorPenetrated === false ? PALETTE.overlay.reachable : PALETTE.overlay.shotLine;
            const totalDmg = ev.fleshDamage + ev.bluntDamage;
            const limbTag = ev.limb ? `${ev.limb} ` : '';
            const label =
              ev.armorPenetrated === false
                ? ev.bluntDamage > 0
                  ? `${limbTag}BLK -${ev.bluntDamage}`
                  : `${limbTag}BLK`
                : `${limbTag}-${totalDmg}`;
            this.spawnPopup(targetPt.sx, targetPt.sy - 36, label, color, 820);

            let stackOffset = 14;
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
        this.spawnTracer(fromPt.sx, fromPt.sy - 16, toPt.sx, toPt.sy, false);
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
      this.anchors.setUnitVisualOverride(ev.targetId, {
        hitFlash: flash,
        hitColor: ev.armorPenetrated === false ? PALETTE.overlay.reachable : 0xffffff,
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

  private spawnTracer(x1: number, y1: number, x2: number, y2: number, suppressed: boolean): void {
    if (!this.anchors) return;
    const gfx = new Graphics();
    gfx.moveTo(x1, y1)
      .lineTo(x2, y2)
      .stroke({
        width: suppressed ? 1.6 : 2.8,
        color: suppressed ? 0xbae6fd : 0xfde68a,
        alpha: 0.95,
        cap: 'round',
      });
    this.anchors.fxLayer.addChild(gfx);
    this.tracers.push({ gfx, elapsedMs: 0, durationMs: 120 });
  }

  private spawnMuzzleFlash(x: number, y: number, suppressed: boolean): void {
    if (!this.anchors) return;
    const gfx = new Graphics();
    gfx.circle(x, y, suppressed ? 5 : 10).fill({
      color: suppressed ? 0x7dd3fc : 0xfef08a,
      alpha: 0.9,
    });
    if (!suppressed) {
      gfx.circle(x, y, 16).fill({ color: 0xf97316, alpha: 0.35 });
    }
    this.anchors.fxLayer.addChild(gfx);
    this.tracers.push({ gfx, elapsedMs: 0, durationMs: 90 });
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
    this.popups.length = 0;
    this.ripples.length = 0;
    this.tracers.length = 0;
  }
}
