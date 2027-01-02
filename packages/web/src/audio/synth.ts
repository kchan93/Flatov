import { getWeaponDef } from '@flatov/sim';
import type { RaidEvent, RaidZoneId, WeaponClass } from '@flatov/sim';

type AudioContextCtor = new () => AudioContext;

interface WindowWithWebAudio extends Window {
  webkitAudioContext?: AudioContextCtor;
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * Procedural Web Audio tactical foley synthesizer with separate SFX and ambient buses.
 * Unlocks lazily on first user gesture and safely no-ops when Web Audio is unavailable.
 */
export class AudioSynth {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private sfxGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private muted = false;
  private sfxVolume = 0.8;
  private ambientVolume = 0.35;
  private ambientZone: RaidZoneId | null = null;
  private activeAmbientZone: RaidZoneId | null = null;
  private ambientNodes: AudioNode[] = [];
  private ambientStoppables: Array<{ stop: () => void }> = [];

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
        this.sfxGain = this.ctx.createGain();
        this.ambientGain = this.ctx.createGain();
        this.sfxGain.connect(this.ctx.destination);
        this.ambientGain.connect(this.ctx.destination);
        this.applyBusGains(true);
        this.createNoiseBuffer();
      } catch {
        this.ctx = null;
        this.sfxGain = null;
        this.ambientGain = null;
        return;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx
        .resume()
        .then(() => {
          this.syncAmbientBed();
        })
        .catch(() => {});
    } else {
      this.syncAmbientBed();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyBusGains(false);
    this.syncAmbientBed();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setSfxVolume(volume: number): void {
    this.sfxVolume = clampUnit(volume);
    this.applyBusGains(false);
  }

  public setAmbientVolume(volume: number): void {
    this.ambientVolume = clampUnit(volume);
    this.applyBusGains(false);
    this.syncAmbientBed();
  }

  public setAmbientZone(zoneId: RaidZoneId | null): void {
    this.ambientZone = zoneId;
    this.syncAmbientBed();
  }

  public dispose(): void {
    this.ambientZone = null;
    this.stopAmbientNodes();
    this.sfxGain?.disconnect();
    this.ambientGain?.disconnect();
    this.sfxGain = null;
    this.ambientGain = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.noiseBuffer = null;
  }

  private applyBusGains(immediate: boolean): void {
    if (!this.ctx || !this.sfxGain || !this.ambientGain) {
      return;
    }
    const targetSfx = this.muted ? 0 : this.sfxVolume;
    const targetAmbient = this.muted ? 0 : this.ambientVolume * 0.22;
    const now = this.ctx.currentTime;
    if (immediate) {
      this.sfxGain.gain.setValueAtTime(targetSfx, now);
      this.ambientGain.gain.setValueAtTime(targetAmbient, now);
    } else {
      this.sfxGain.gain.setTargetAtTime(targetSfx, now, 0.03);
      this.ambientGain.gain.setTargetAtTime(targetAmbient, now, 0.08);
    }
  }

  private stopAmbientNodes(): void {
    for (const stoppable of this.ambientStoppables) {
      try {
        stoppable.stop();
      } catch {
        // Ignore already stopped nodes
      }
    }
    for (const node of this.ambientNodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore already disconnected nodes
      }
    }
    this.ambientStoppables = [];
    this.ambientNodes = [];
    this.activeAmbientZone = null;
  }

  private syncAmbientBed(): void {
    const shouldPlay =
      !this.muted &&
      this.ambientVolume > 0.001 &&
      this.ambientZone !== null &&
      this.ctx !== null &&
      this.ctx.state === 'running' &&
      this.ambientGain !== null &&
      this.noiseBuffer !== null;

    if (!shouldPlay) {
      if (this.activeAmbientZone !== null) {
        this.stopAmbientNodes();
      }
      return;
    }

    if (this.activeAmbientZone === this.ambientZone) {
      return;
    }

    this.stopAmbientNodes();
    const ctx = this.ctx!;
    const out = this.ambientGain!;
    const zone = this.ambientZone!;

    try {
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.noiseBuffer;
      noiseSrc.loop = true;

      const filter = ctx.createBiquadFilter();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const bedGain = ctx.createGain();

      if (zone === 'bunker') {
        // Subterranean ventilation drone + subtle 58 Hz hum
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(240, ctx.currentTime);
        filter.Q.setValueAtTime(1.8, ctx.currentTime);
        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(0.11, ctx.currentTime);
        lfoGain.gain.setValueAtTime(60, ctx.currentTime);
        bedGain.gain.setValueAtTime(0.55, ctx.currentTime);

        const hum = ctx.createOscillator();
        const humGain = ctx.createGain();
        hum.type = 'triangle';
        hum.frequency.setValueAtTime(58, ctx.currentTime);
        humGain.gain.setValueAtTime(0.24, ctx.currentTime);
        hum.connect(humGain);
        humGain.connect(out);
        hum.start();
        this.ambientStoppables.push(hum);
        this.ambientNodes.push(hum, humGain);
      } else {
        // Outdoor wind / distant urban air bed for depot & clinic
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(zone === 'clinic' ? 420 : 310, ctx.currentTime);
        filter.Q.setValueAtTime(0.9, ctx.currentTime);
        lfo.type = 'sine';
        lfo.frequency.setValueAtTime(0.08, ctx.currentTime);
        lfoGain.gain.setValueAtTime(110, ctx.currentTime);
        bedGain.gain.setValueAtTime(0.45, ctx.currentTime);
      }

      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      noiseSrc.connect(filter);
      filter.connect(bedGain);
      bedGain.connect(out);

      noiseSrc.start();
      lfo.start();
      this.ambientStoppables.push(noiseSrc, lfo);
      this.ambientNodes.push(noiseSrc, filter, lfo, lfoGain, bedGain);
      this.activeAmbientZone = zone;
    } catch {
      this.stopAmbientNodes();
    }
  }

  private getReadyContext(): AudioContext | null {
    if (this.muted || this.sfxVolume <= 0.001 || !this.ctx || this.ctx.state !== 'running') {
      return null;
    }
    return this.ctx;
  }

  private getSfxDestination(ctx: AudioContext): AudioNode {
    return this.sfxGain ?? ctx.destination;
  }

  private createNoiseBuffer(): void {
    if (!this.ctx) {
      return;
    }
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * 1.5);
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
    pitchEndFreq?: number,
    delaySec = 0
  ): void {
    const ctx = this.getReadyContext();
    if (!ctx || !this.noiseBuffer) {
      return;
    }
    const now = ctx.currentTime + delaySec;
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
    gain.connect(this.getSfxDestination(ctx));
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
    gain.connect(this.getSfxDestination(ctx));
    osc.start(start);
    osc.stop(start + durationSec + 0.02);
  }

  public shellCasing(delaySec = 0.19): void {
    const jitter = 0.94 + Math.random() * 0.12;
    this.playTone(3400 * jitter, 2700 * jitter, 0.03, 'sine', 0.035, delaySec);
    this.playTone(3150 * jitter, 2600 * jitter, 0.025, 'triangle', 0.025, delaySec + 0.065);
  }

  public gunshot(weaponClass: WeaponClass = 'ar'): void {
    const jitter = 0.96 + Math.random() * 0.08;
    if (weaponClass === 'sniper') {
      this.playNoiseBurst(0.3, 2800 * jitter, 'lowpass', 0.4, 1.1, 140 * jitter);
      this.playTone(110 * jitter, 32 * jitter, 0.2, 'sawtooth', 0.34);
      this.shellCasing(0.26);
      return;
    }
    if (weaponClass === 'lmg') {
      this.playNoiseBurst(0.2, 1850 * jitter, 'lowpass', 0.34, 0.85, 160 * jitter);
      this.playTone(145 * jitter, 44 * jitter, 0.12, 'sawtooth', 0.25);
      this.shellCasing(0.18);
      return;
    }
    if (weaponClass === 'shotgun') {
      this.playNoiseBurst(0.26, 1200 * jitter, 'lowpass', 0.36, 0.8, 120 * jitter);
      this.playTone(130 * jitter, 38 * jitter, 0.16, 'triangle', 0.32);
      this.shellCasing(0.22);
      return;
    }
    if (weaponClass === 'dmr') {
      this.playNoiseBurst(0.24, 2400 * jitter, 'lowpass', 0.34, 0.9, 180 * jitter);
      this.playTone(190 * jitter, 48 * jitter, 0.14, 'sawtooth', 0.24);
      this.shellCasing(0.2);
      return;
    }
    if (weaponClass === 'smg') {
      this.playNoiseBurst(0.11, 2800 * jitter, 'bandpass', 0.24, 0.8, 420 * jitter);
      this.playTone(240 * jitter, 75 * jitter, 0.07, 'triangle', 0.18);
      this.shellCasing(0.16);
      return;
    }
    // AR default
    this.playNoiseBurst(0.17, 2000 * jitter, 'lowpass', 0.3, 0.8, 220 * jitter);
    this.playTone(170 * jitter, 52 * jitter, 0.1, 'sawtooth', 0.2);
    this.shellCasing(0.18);
  }

  public suppressedShot(): void {
    const jitter = 0.96 + Math.random() * 0.08;
    this.playNoiseBurst(0.085, 1900 * jitter, 'bandpass', 0.13, 1.5, 520 * jitter);
    this.playTone(320 * jitter, 120 * jitter, 0.045, 'triangle', 0.08);
    this.shellCasing(0.17);
  }

  public ricochet(): void {
    const jitter = 0.92 + Math.random() * 0.16;
    this.playTone(2100 * jitter, 720 * jitter, 0.11, 'sine', 0.06);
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

  public doorUnlock(): void {
    this.playTone(1250, 980, 0.04, 'square', 0.06, 0);
    this.playTone(1580, 1180, 0.045, 'triangle', 0.07, 0.07);
    this.playNoiseBurst(0.11, 780, 'bandpass', 0.09, 1.2, 300, 0.12);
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

  public suppressedWarning(): void {
    this.playNoiseBurst(0.12, 1600, 'bandpass', 0.1, 2.2, 520);
    this.playTone(390, 260, 0.12, 'triangle', 0.08, 0.02);
  }

  public staggered(): void {
    this.playTone(260, 140, 0.16, 'sawtooth', 0.09);
  }

  public bleedTick(): void {
    this.playTone(150, 82, 0.11, 'sine', 0.11);
  }

  public kiaImpact(): void {
    this.playTone(110, 38, 0.28, 'sawtooth', 0.18);
    this.playNoiseBurst(0.2, 520, 'lowpass', 0.16, 0.9, 110);
  }

  public turnChime(isPlayerTurn: boolean): void {
    if (isPlayerTurn) {
      this.playTone(620, 620, 0.06, 'sine', 0.06, 0);
      this.playTone(840, 840, 0.09, 'sine', 0.065, 0.075);
    } else {
      this.playNoiseBurst(0.055, 1100, 'bandpass', 0.06, 2.0, 680);
      this.playTone(320, 240, 0.07, 'triangle', 0.055, 0.01);
    }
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
      case 'DOOR_UNLOCKED':
        this.doorUnlock();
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
        } else {
          this.ricochet();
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
      case 'BLEED_TICK':
        this.bleedTick();
        break;
      case 'UNIT_SUPPRESSED':
        this.suppressedWarning();
        break;
      case 'UNIT_STAGGERED':
        this.staggered();
        break;
      case 'UNIT_KIA':
        this.kiaImpact();
        break;
      case 'TURN_PHASE_CHANGED':
        if (event.phase === 'PLAYER_TURN') {
          this.turnChime(true);
        } else if (event.phase === 'ENEMY_TURN') {
          this.turnChime(false);
        }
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
