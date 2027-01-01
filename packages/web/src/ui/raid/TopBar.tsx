import React from 'react';
import { getRaidZoneDef } from '@flatov/sim';
import type { CameraRot, RaidZoneId, ReloadMode } from '@flatov/sim';

export type FloorViewMode = 'F1' | 'F2' | 'AUTO';

export interface TopBarProps {
  turn: number;
  maxTurns: number;
  seed: string;
  zoneId?: RaidZoneId;
  reloadMode: ReloadMode;
  floorMode: FloorViewMode;
  cameraRot: CameraRot;
  muted: boolean;
  isAnimating: boolean;
  phaseLabel?: string;
  onSetFloorMode: (mode: FloorViewMode) => void;
  onRotateCamera: (delta: -1 | 1) => void;
  onToggleMute: () => void;
  onFastForward?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  turn,
  maxTurns,
  seed,
  zoneId = 'depot',
  reloadMode,
  floorMode,
  cameraRot,
  muted,
  isAnimating,
  phaseLabel,
  onSetFloorMode,
  onRotateCamera,
  onToggleMute,
  onFastForward,
}) => {
  const turnsLeft = Math.max(0, maxTurns - turn);
  const isUrgent = turnsLeft <= 4;
  const zoneDef = getRaidZoneDef(zoneId);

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

        <span
          className={`tac-pill ${reloadMode === 'magazines' ? 'tac-pill-amber' : 'tac-pill-cyan'}`}
          title={
            reloadMode === 'magazines'
              ? 'Physical Magazines mode: tac/drop reload & pack mags'
              : 'Simplified Pool mode: draw loose rounds by grade'
          }
        >
          {reloadMode === 'magazines' ? 'MAGS' : 'POOL'}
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
            className="tac-btn tac-btn-sm"
            aria-label="Rotate camera counter-clockwise"
            title={`Rotate CCW (Q) — ${cameraRot * 90}°`}
            onClick={() => onRotateCamera(-1)}
          >
            ↺
          </button>
          <button
            type="button"
            className="tac-btn tac-btn-sm"
            aria-label="Rotate camera clockwise"
            title={`Rotate CW (E) — ${cameraRot * 90}°`}
            onClick={() => onRotateCamera(1)}
          >
            ↻
          </button>
        </div>

        <button
          type="button"
          className={`tac-btn tac-btn-sm${muted ? ' tac-btn-danger' : ''}`}
          aria-pressed={muted}
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          onClick={onToggleMute}
        >
          {muted ? '🔇 Mute' : '🔊 Audio'}
        </button>

        {isAnimating && (
          <button
            type="button"
            className="tac-btn tac-btn-sm tac-btn-active"
            onClick={onFastForward}
            disabled={!onFastForward}
            title="Skip current animation sequence"
          >
            ▶▶ Skip
          </button>
        )}
      </div>
    </header>
  );
};
