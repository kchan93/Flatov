import React, { useEffect, useState } from 'react';
import { getRaidZoneDef } from '@flatov/sim';
import type { CameraRot, RaidZoneId } from '@flatov/sim';

export type FloorViewMode = 'F1' | 'F2' | 'AUTO';

export interface TopBarProps {
  turn: number;
  maxTurns: number;
  seed: string;
  zoneId?: RaidZoneId;
  floorMode: FloorViewMode;
  cameraRot: CameraRot;
  muted: boolean;
  sfxVolume?: number;
  ambientVolume?: number;
  isAnimating: boolean;
  raidOver?: boolean;
  phaseLabel?: string;
  onSetFloorMode: (mode: FloorViewMode) => void;
  onRotateCamera: (delta: -1 | 1) => void;
  onToggleMute: () => void;
  onSetSfxVolume?: (volume: number) => void;
  onSetAmbientVolume?: (volume: number) => void;
  onOpenHelp?: () => void;
  onFastForward?: () => void;
  onEndRaidEarly?: (outcome: 'extract' | 'mia') => void;
}

const IconRotateCcw = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
  </svg>
);

const IconRotateCw = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
    <path d="M21 3v5h-5" />
  </svg>
);

const IconVolumeOn = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
  </svg>
);

const IconVolumeOff = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <line x1="23" y1="9" x2="17" y2="15" />
    <line x1="17" y1="9" x2="23" y2="15" />
  </svg>
);

const IconFastForward = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polygon points="13 19 22 12 13 5 13 19" />
    <polygon points="2 19 11 12 2 5 2 19" />
  </svg>
);

const IconHelp = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="10" />
    <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
    <line x1="12" y1="17" x2="12.01" y2="17" />
  </svg>
);

export const TopBar: React.FC<TopBarProps> = ({
  turn,
  maxTurns,
  seed,
  zoneId = 'depot',
  floorMode,
  cameraRot,
  muted,
  sfxVolume = 0.8,
  ambientVolume = 0.35,
  isAnimating,
  raidOver = false,
  phaseLabel,
  onSetFloorMode,
  onRotateCamera,
  onToggleMute,
  onSetSfxVolume,
  onSetAmbientVolume,
  onOpenHelp,
  onFastForward,
  onEndRaidEarly,
}) => {
  const [endMenuOpen, setEndMenuOpen] = useState(false);
  const [audioMenuOpen, setAudioMenuOpen] = useState(false);
  const turnsLeft = Math.max(0, maxTurns - turn);
  const isUrgent = turnsLeft <= 4;
  const zoneDef = getRaidZoneDef(zoneId);

  useEffect(() => {
    if (raidOver) {
      setEndMenuOpen(false);
    }
  }, [raidOver]);

  return (
    <header className="topbar" aria-label="Raid status and viewport controls">
      <div className="topbar-group">
        <div
          className={`turn-badge${isUrgent ? ' urgent' : ''}`}
          title={`${turnsLeft} turns remaining before MIA deadline`}
        >
          <span>T {turn}/{maxTurns}</span>
        </div>

        <span
          className={`tac-pill ${zoneDef.tier >= 2 ? 'tac-pill-crimson' : 'tac-pill-muted'}`}
          title={zoneDef.subtitle}
        >
          {zoneDef.shortName.toUpperCase()} T{zoneDef.tier}
        </span>

        <span className="seed-badge" title="Deterministic raid seed">
          {seed}
        </span>

        {phaseLabel && (
          <span className="tac-pill tac-pill-muted">{phaseLabel}</span>
        )}
      </div>

      <div className="topbar-group">
        <div className="tac-segmented" role="group" aria-label="Floor slicer">
          <button
            type="button"
            className={floorMode === 'F1' ? 'active' : undefined}
            aria-pressed={floorMode === 'F1'}
            onClick={() => onSetFloorMode('F1')}
          >
            F1
          </button>
          <button
            type="button"
            className={floorMode === 'F2' ? 'active' : undefined}
            aria-pressed={floorMode === 'F2'}
            onClick={() => onSetFloorMode('F2')}
          >
            F2
          </button>
          <button
            type="button"
            className={floorMode === 'AUTO' ? 'active' : undefined}
            aria-pressed={floorMode === 'AUTO'}
            onClick={() => onSetFloorMode('AUTO')}
          >
            AUTO
          </button>
        </div>

        <div className="topbar-group" role="group" aria-label="Camera rotation">
          <button
            type="button"
            className="tac-btn tac-btn-sm topbar-icon-btn"
            aria-label="Rotate camera counter-clockwise"
            title={`Rotate CCW (Q) — ${cameraRot * 90}°`}
            onClick={() => onRotateCamera(-1)}
          >
            <IconRotateCcw />
          </button>
          <button
            type="button"
            className="tac-btn tac-btn-sm topbar-icon-btn"
            aria-label="Rotate camera clockwise"
            title={`Rotate CW (E) — ${cameraRot * 90}°`}
            onClick={() => onRotateCamera(1)}
          >
            <IconRotateCw />
          </button>
        </div>

        <span className="topbar-divider" aria-hidden="true" />

        <div className="topbar-menu-wrap">
          <button
            type="button"
            className={`tac-btn tac-btn-sm${muted ? ' tac-btn-danger' : audioMenuOpen ? ' tac-btn-active' : ''}`}
            aria-expanded={audioMenuOpen}
            aria-haspopup="dialog"
            aria-label="Audio mixer settings"
            title="Audio settings (mute, SFX & ambient volume)"
            onClick={() => {
              setAudioMenuOpen((open) => !open);
              setEndMenuOpen(false);
            }}
          >
            {muted ? <IconVolumeOff /> : <IconVolumeOn />}
            <span>{muted ? 'Mute' : 'Audio'}</span>
          </button>
          {audioMenuOpen && (
            <div className="topbar-popover audio-popover" role="dialog" aria-label="Audio mixer">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span className="stat-kv-label">AUDIO MIXER</span>
                <button
                  type="button"
                  className="tac-btn tac-btn-sm tac-btn-ghost"
                  style={{ minHeight: 22, padding: '0 6px' }}
                  onClick={() => setAudioMenuOpen(false)}
                  aria-label="Close audio mixer"
                >
                  ✕
                </button>
              </div>
              <button
                type="button"
                className={`tac-btn tac-btn-sm${muted ? ' tac-btn-danger' : ' tac-btn-emerald'}`}
                aria-pressed={muted}
                onClick={onToggleMute}
              >
                {muted ? <IconVolumeOff /> : <IconVolumeOn />}
                <span>{muted ? 'Muted — Unmute' : 'Sound On'}</span>
              </button>
              <label className="audio-slider-row">
                <span>
                  SFX <strong className="mono">{Math.round(sfxVolume * 100)}%</strong>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(sfxVolume * 100)}
                  onChange={(e) => onSetSfxVolume?.(Number(e.target.value) / 100)}
                  aria-label="SFX volume"
                />
              </label>
              <label className="audio-slider-row">
                <span>
                  Ambient <strong className="mono">{Math.round(ambientVolume * 100)}%</strong>
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(ambientVolume * 100)}
                  onChange={(e) => onSetAmbientVolume?.(Number(e.target.value) / 100)}
                  aria-label="Ambient volume"
                />
              </label>
            </div>
          )}
        </div>

        {onOpenHelp && (
          <button
            type="button"
            className="tac-btn tac-btn-sm tac-btn-ghost topbar-icon-btn"
            onClick={() => {
              setAudioMenuOpen(false);
              setEndMenuOpen(false);
              onOpenHelp();
            }}
            aria-label="Open tactical field guide"
            title="Tactical Guide (? / H)"
          >
            <IconHelp />
          </button>
        )}

        {(isAnimating || onEndRaidEarly) && (
          <span className="topbar-divider" aria-hidden="true" />
        )}

        {isAnimating && (
          <button
            type="button"
            className="tac-btn tac-btn-sm tac-btn-active"
            onClick={onFastForward}
            disabled={!onFastForward}
            title="Skip current animation sequence"
          >
            <IconFastForward />
            <span>Skip</span>
          </button>
        )}

        {onEndRaidEarly && (
          <div className="topbar-menu-wrap">
            <button
              type="button"
              className={`tac-btn tac-btn-sm${endMenuOpen ? ' tac-btn-active' : ' tac-btn-ghost'}`}
              disabled={raidOver}
              aria-expanded={endMenuOpen}
              aria-haspopup="menu"
              title="Testing tool: end raid early"
              onClick={() => {
                setEndMenuOpen((open) => !open);
                setAudioMenuOpen(false);
              }}
            >
              End Raid
            </button>
            {endMenuOpen && !raidOver && (
              <div
                className="topbar-popover"
                role="menu"
                aria-label="End raid early testing options"
              >
                <span className="stat-kv-label">TEST · END RAID EARLY</span>
                <button
                  type="button"
                  role="menuitem"
                  className="tac-btn tac-btn-sm tac-btn-emerald"
                  onClick={() => {
                    setEndMenuOpen(false);
                    onEndRaidEarly('extract');
                  }}
                >
                  Extract Squad Now
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="tac-btn tac-btn-sm tac-btn-danger"
                  onClick={() => {
                    setEndMenuOpen(false);
                    onEndRaidEarly('mia');
                  }}
                >
                  Abort Raid (MIA)
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="tac-btn tac-btn-sm tac-btn-ghost"
                  onClick={() => setEndMenuOpen(false)}
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
};
