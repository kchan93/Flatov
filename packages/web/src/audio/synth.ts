import { getWeaponDef } from '@flatov/sim';
import type { RaidEvent, WeaponClass } from '@flatov/sim';

type AudioContextCtor = new () => AudioContext;

interface WindowWithWebAudio extends Window {
  webkitAudioContext?: AudioContextCtor;
}

/**
 * Procedural Web Audio tactical foley synthesizer.
 * Unlocks lazily on first user gesture and safely no-ops when Web Audio is unavailable.
 */
export class AudioSynth {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  public unlock(): void {
    if (typeof window === 'undefined') {
      return;
    }
    if (!this.ctx) {
      const win = window as WindowWithWebAudio;
      const Ctor = window.AudioContext ?? win.webkitAudioContext;
      if (!Ctor) {
        return;
      }
      try {
        this.ctx = new Ctor();
        this.createNoiseBuffer();
      } catch {
        this.ctx = null;
        return;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private getReadyContext(): AudioContext | null {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') {
      return null;
    }
    return this.ctx;
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) {
      return;
    }
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * 1.0);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      channel[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  private playNoiseBurst(
    durationSec: number,
    filterFreq: number,
    filterType: BiquadFilterType,
    gainPeak: number,
    q = 1.0,
    pitchEndFreq?: number
  ): void {
    const ctx = this.getReadyContext();
    if (!ctx || !this.noiseBuffer) {
      return;
    }
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, now);
    if (pitchEndFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, pitchEndFreq), now + durationSec);
    }
    filter.Q.setValueAtTime(q, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + durationSec + 0.02);
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    type: OscillatorType,
    gainPeak: number,
    delaySec = 0
  ): void {
    const ctx = this.getReadyContext();
    if (!ctx) {
      return;
    }
    const start = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, start);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), start + durationSec);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(gainPeak, start + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationSec + 0.02);
  }

  public gunshot(weaponClass: WeaponClass = 'ar'): void {
    if (weaponClass === 'shotgun') {
      this.playNoiseBurst(0.26, 1200, 'lowpass', 0.36, 0.8, 120);
      this.playTone(130, 38, 0.16, 'triangle', 0.32);
      return;
    }
    if (weaponClass === 'dmr') {
      this.playNoiseBurst(0.24, 2400, 'lowpass', 0.34, 0.9, 180);
      this.playTone(190, 48, 0.14, 'sawtooth', 0.24);
      return;
    }
    if (weaponClass === 'smg') {
      this.playNoiseBurst(0.11, 2800, 'bandpass', 0.24, 0.8, 420);
      this.playTone(240, 75, 0.07, 'triangle', 0.18);
      return;
    }
    // AR default
    this.playNoiseBurst(0.17, 2000, 'lowpass', 0.3, 0.8, 220);
    this.playTone(170, 52, 0.1, 'sawtooth', 0.2);
  }

  public suppressedShot(): void {
    this.playNoiseBurst(0.085, 1900, 'bandpass', 0.13, 1.5, 520);
    this.playTone(320, 120, 0.045, 'triangle', 0.08);
  }

  public armorClink(): void {
    this.playTone(1480, 920, 0.09, 'triangle', 0.14);
    this.playTone(2620, 2100, 0.06, 'sine', 0.08, 0.01);
  }

  public fleshHit(): void {
    this.playNoiseBurst(0.09, 620, 'lowpass', 0.18, 0.9, 180);
    this.playTone(140, 55, 0.07, 'sine', 0.16);
  }

  public footstep(sprint = false): void {
    const gain = sprint ? 0.11 : 0.06;
    const freq = sprint ? 480 : 340;
    this.playNoiseBurst(0.055, freq, 'bandpass', gain, 1.4, 150);
  }

  public doorOpen(): void {
    this.playNoiseBurst(0.14, 900, 'bandpass', 0.1, 1.2, 320);
    this.playTone(180, 260, 0.09, 'triangle', 0.06, 0.02);
  }

  public doorBreach(): void {
    this.playNoiseBurst(0.32, 1100, 'lowpass', 0.38, 0.7, 90);
    this.playTone(115, 34, 0.22, 'sawtooth', 0.28);
  }

  public reload(): void {
    this.playTone(540, 420, 0.045, 'square', 0.06);
    this.playTone(760, 980, 0.05, 'triangle', 0.07, 0.09);
  }

  public powerSwitch(): void {
    this.playTone(220, 440, 0.14, 'square', 0.08);
    this.playTone(440, 660, 0.18, 'triangle', 0.1, 0.1);
  }

  public extractChime(): void {
    this.playTone(523.25, 523.25, 0.18, 'sine', 0.12, 0);
    this.playTone(659.25, 659.25, 0.2, 'sine', 0.12, 0.11);
    this.playTone(783.99, 783.99, 0.28, 'sine', 0.13, 0.22);
  }

  public medUse(): void {
    this.playNoiseBurst(0.12, 2200, 'bandpass', 0.07, 2.0, 900);
    this.playTone(420, 580, 0.12, 'sine', 0.09, 0.06);
  }

  public alertPing(): void {
    this.playTone(880, 740, 0.09, 'triangle', 0.1);
    this.playTone(1046, 880, 0.11, 'triangle', 0.09, 0.08);
  }

  public explosion(): void {
    this.playNoiseBurst(0.55, 650, 'lowpass', 0.45, 0.6, 55);
    this.playTone(95, 28, 0.36, 'sawtooth', 0.34);
  }

  public flashbang(): void {
    this.playNoiseBurst(0.28, 3200, 'bandpass', 0.38, 0.8, 900);
    this.playTone(2200, 1480, 0.35, 'sine', 0.12, 0.02);
  }

  public smokeHiss(): void {
    this.playNoiseBurst(0.45, 1900, 'bandpass', 0.16, 0.7, 650);
  }

  public uiClick(): void {
    this.playTone(900, 620, 0.025, 'triangle', 0.05);
  }

  public playForRaidEvent(event: RaidEvent): void {
    switch (event.type) {
      case 'MOVE_STEP':
        this.footstep(event.sprint);
        break;
      case 'STAIR_TRAVERSE':
        this.footstep(false);
        break;
      case 'DOOR_TOGGLED':
        this.doorOpen();
        break;
      case 'DOOR_BREACHED':
        this.doorBreach();
        break;
      case 'SHOT_FIRED': {
        if (event.suppressed) {
          this.suppressedShot();
        } else {
          const weapon = getWeaponDef(event.weaponDefId);
          this.gunshot(weapon?.weaponClass ?? 'ar');
        }
        break;
      }
      case 'SHOT_ROUND_RESULT': {
        if (event.hit) {
          if (event.armorPenetrated === false) {
            this.armorClink();
          } else {
            this.fleshHit();
          }
        }
        break;
      }
      case 'GRENADE_THROWN': {
        if (event.throwableKind === 'frag') {
          this.explosion();
        } else if (event.throwableKind === 'flash') {
          this.flashbang();
        } else {
          this.smokeHiss();
        }
        break;
      }
      case 'RELOAD_POOL_DONE':
      case 'RELOAD_TACTICAL_DONE':
      case 'RELOAD_FAST_DROP_DONE':
      case 'MAG_PACKED':
      case 'MAG_UNLOADED':
        this.reload();
        break;
      case 'RAID_ITEM_EQUIPPED':
        this.uiClick();
        break;
      case 'MED_USED':
        this.medUse();
        break;
      case 'POWER_SWITCH_ACTIVATED':
        this.powerSwitch();
        break;
      case 'EXTRACT_UNLOCKED':
      case 'OPERATOR_EXTRACTED':
        this.extractChime();
        break;
      case 'ENEMY_SPOTTED':
      case 'OVERWATCH_TRIGGERED':
        this.alertPing();
        break;
      default:
        break;
    }
  }
}
