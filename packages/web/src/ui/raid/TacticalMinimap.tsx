import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import type { CameraRot, EdgeDir, RaidState, Vec3 } from '@flatov/sim';
import type { FloorViewMode } from '../../engine/projection';
import { buildMinimapSnapshot, minimapXYToWorld } from './minimapHelpers';

export interface TacticalMinimapProps {
  raidState: RaidState;
  floorMode: FloorViewMode;
  cameraRot: CameraRot;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onCenterCamera: (pos: Vec3) => void;
}

const CANVAS_SIZE_PX = 168;

function northArrow(dir: EdgeDir): string {
  switch (dir) {
    case 'N':
      return 'N ↑';
    case 'E':
      return 'N →';
    case 'S':
      return 'N ↓';
    case 'W':
      return 'N ←';
  }
}

export const TacticalMinimap: React.FC<TacticalMinimapProps> = ({
  raidState,
  floorMode,
  cameraRot,
  collapsed,
  onToggleCollapse,
  onCenterCamera,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);

  const snapshot = useMemo(
    () => buildMinimapSnapshot(raidState, floorMode, cameraRot),
    [raidState, floorMode, cameraRot]
  );

  useEffect(() => {
    if (collapsed) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = typeof window !== 'undefined' ? Math.max(1, Math.min(2, window.devicePixelRatio || 1)) : 1;
    canvas.width = CANVAS_SIZE_PX * dpr;
    canvas.height = CANVAS_SIZE_PX * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, CANVAS_SIZE_PX, CANVAS_SIZE_PX);

    ctx.fillStyle = '#070a0f';
    ctx.fillRect(0, 0, CANVAS_SIZE_PX, CANVAS_SIZE_PX);

    const cellW = CANVAS_SIZE_PX / Math.max(1, snapshot.width);
    const cellH = CANVAS_SIZE_PX / Math.max(1, snapshot.height);

    // 1. Terrain cells + walls
    for (const cell of snapshot.cells) {
      const px = cell.mx * cellW;
      const py = cell.my * cellH;
      if (cell.kind === 'visible') {
        ctx.fillStyle = '#2b3646';
        ctx.fillRect(px, py, cellW + 0.35, cellH + 0.35);
      } else if (cell.kind === 'shrouded') {
        ctx.fillStyle = '#18202c';
        ctx.fillRect(px, py, cellW + 0.35, cellH + 0.35);
      } else if (cell.kind === 'unexplored') {
        ctx.fillStyle = '#0b1017';
        ctx.fillRect(px, py, cellW + 0.35, cellH + 0.35);
      }

      if (cell.kind === 'visible' || cell.kind === 'shrouded') {
        if (cell.hasLockedDoor) {
          ctx.fillStyle = 'rgba(245, 158, 11, 0.32)';
          ctx.fillRect(px + 0.5, py + 0.5, Math.max(1, cellW - 1), Math.max(1, cellH - 1));
        }

        ctx.strokeStyle = cell.kind === 'visible' ? '#8ea0b5' : '#4a5a6e';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        if (cell.wallN) {
          ctx.moveTo(px, py + 0.5);
          ctx.lineTo(px + cellW, py + 0.5);
        }
        if (cell.wallS) {
          ctx.moveTo(px, py + cellH - 0.5);
          ctx.lineTo(px + cellW, py + cellH - 0.5);
        }
        if (cell.wallW) {
          ctx.moveTo(px + 0.5, py);
          ctx.lineTo(px + 0.5, py + cellH);
        }
        if (cell.wallE) {
          ctx.moveTo(px + cellW - 0.5, py);
          ctx.lineTo(px + cellW - 0.5, py + cellH);
        }
        ctx.stroke();
      }
    }

    // 2. Tile-level markers (smoke, extracts, stairs, containers, objectives)
    for (const m of snapshot.markers) {
      const cx = (m.mx + 0.5) * cellW;
      const cy = (m.my + 0.5) * cellH;
      if (m.kind === 'smoke') {
        ctx.fillStyle = m.color;
        ctx.fillRect(m.mx * cellW, m.my * cellH, cellW, cellH);
      } else if (m.kind === 'extract_open' || m.kind === 'extract_locked') {
        ctx.fillStyle = m.kind === 'extract_open' ? 'rgba(63, 185, 80, 0.48)' : 'rgba(34, 211, 238, 0.34)';
        ctx.fillRect(m.mx * cellW + 0.5, m.my * cellH + 0.5, Math.max(1, cellW - 1), Math.max(1, cellH - 1));
        ctx.strokeStyle = m.color;
        ctx.lineWidth = 0.8;
        ctx.strokeRect(m.mx * cellW + 0.5, m.my * cellH + 0.5, Math.max(1, cellW - 1), Math.max(1, cellH - 1));
      } else if (m.kind === 'stair_up' || m.kind === 'stair_down') {
        ctx.fillStyle = m.color;
        ctx.fillRect(cx - 2, cy - 2, 4, 4);
      } else if (m.kind === 'container') {
        ctx.fillStyle = m.onCurrentFloor ? m.color : 'rgba(148, 163, 184, 0.45)';
        ctx.fillRect(cx - 1.5, cy - 1.5, 3, 3);
      } else if (m.kind === 'intel' || m.kind === 'power_off' || m.kind === 'power_on') {
        ctx.fillStyle = m.color;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 3.4);
        ctx.lineTo(cx + 3.4, cy);
        ctx.lineTo(cx, cy + 3.4);
        ctx.lineTo(cx - 3.4, cy);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 3. Unit markers drawn last for crisp legibility
    for (const m of snapshot.markers) {
      const cx = (m.mx + 0.5) * cellW;
      const cy = (m.my + 0.5) * cellH;
      if (m.kind === 'operator' || m.kind === 'operator_active') {
        const r = m.kind === 'operator_active' ? 3.5 : 2.8;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        if (m.onCurrentFloor) {
          ctx.fillStyle = m.color;
          ctx.fill();
          ctx.strokeStyle = '#070a0f';
          ctx.lineWidth = 1;
          ctx.stroke();
        } else {
          ctx.strokeStyle = m.color;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
        if (m.kind === 'operator_active') {
          ctx.beginPath();
          ctx.arc(cx, cy, r + 2, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(88, 166, 255, 0.65)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      } else if (
        m.kind === 'enemy_patrol' ||
        m.kind === 'enemy_investigate' ||
        m.kind === 'enemy_combat' ||
        m.kind === 'boss'
      ) {
        const r = m.kind === 'boss' ? 3.8 : 2.7;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        if (m.onCurrentFloor) {
          ctx.fillStyle = m.color;
          ctx.fill();
          ctx.strokeStyle = '#070a0f';
          ctx.lineWidth = 1;
          ctx.stroke();
        } else {
          ctx.strokeStyle = m.color;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }
    }
  }, [collapsed, snapshot]);

  const panToPointer = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = (clientX - rect.left) / rect.width;
      const ny = (clientY - rect.top) / rect.height;
      const mx = Math.floor(Math.max(0, Math.min(snapshot.width - 1, nx * snapshot.width)));
      const my = Math.floor(Math.max(0, Math.min(snapshot.height - 1, ny * snapshot.height)));
      const { x, y } = minimapXYToWorld(mx, my, raidState.map.width, raidState.map.height, cameraRot);
      onCenterCamera({ x, y, z: snapshot.floor });
    },
    [cameraRot, onCenterCamera, raidState.map.height, raidState.map.width, snapshot.floor, snapshot.height, snapshot.width]
  );

  return (
    <section
      className={`tactical-minimap${collapsed ? ' collapsed' : ''}`}
      aria-label="Tactical minimap"
    >
      <div className="minimap-header">
        <div className="minimap-title-wrap">
          <span className="minimap-title">MAP · {snapshot.floor === 1 ? '2F' : '1F'}</span>
          <span className="tac-pill tac-pill-muted mono" style={{ fontSize: 9, padding: '1px 4px' }}>
            {northArrow(snapshot.northDir)}
          </span>
          {snapshot.visibleEnemyCount > 0 && (
            <span className="tac-pill tac-pill-crimson mono" style={{ fontSize: 9, padding: '1px 4px' }}>
              {snapshot.visibleEnemyCount}
            </span>
          )}
        </div>
        <button
          type="button"
          className="tac-btn tac-btn-sm tac-btn-ghost"
          style={{ minHeight: 22, minWidth: 24, padding: '0 5px', fontSize: 12 }}
          onClick={onToggleCollapse}
          aria-expanded={!collapsed}
          title="Toggle minimap (M)"
        >
          {collapsed ? '+' : '−'}
        </button>
      </div>

      {!collapsed && (
        <>
          <canvas
            ref={canvasRef}
            className="minimap-canvas"
            width={CANVAS_SIZE_PX}
            height={CANVAS_SIZE_PX}
            onPointerDown={(e) => {
              draggingRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              panToPointer(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (!draggingRef.current) return;
              panToPointer(e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              draggingRef.current = false;
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            }}
            onPointerCancel={() => {
              draggingRef.current = false;
            }}
            title="Click or drag to pan camera"
          />
          <div className="minimap-legend">
            <span><i style={{ background: '#58a6ff' }} />Squad</span>
            <span><i style={{ background: '#ef4444' }} />Hostile</span>
            <span><i style={{ background: '#3fb950' }} />Extract</span>
            <span><i style={{ background: '#f5c451' }} />Vault/Obj</span>
          </div>
        </>
      )}
    </section>
  );
};
