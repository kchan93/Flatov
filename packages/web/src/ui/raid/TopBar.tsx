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
  isAnimating: boolean;
  raidOver?: boolean;
  phaseLabel?: string;
  onSetFloorMode: (mode: FloorViewMode) => void;
  onRotateCamera: (delta: -1 | 1) => void;
  onToggleMute: () => void;
  onFastForward?: () => void;
  onEndRaidEarly?: (outcome: 'extract' | 'mia') => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  turn,
  maxTurns,
  seed,
  zoneId = 'depot',
  floorMode,
  cameraRot,
  muted,
  isAnimating,
  raidOver = false,
  phaseLabel,
  onSetFloorMode,
  onRotateCamera,
  onToggleMute,
  onFastForward,
  onEndRaidEarly,
}) => {
  const [endMenuOpen, setEndMenuOpen] = useState(false);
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

        {onEndRaidEarly && (
          <div className="topbar-menu-wrap">
            <button
              type="button"
              className={`tac-btn tac-btn-sm${endMenuOpen ? ' tac-btn-active' : ' tac-btn-ghost'}`}
              disabled={raidOver}
              aria-expanded={endMenuOpen}
              aria-haspopup="menu"
              title="Testing tool: end raid early"
              onClick={() => setEndMenuOpen((open) => !open)}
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
