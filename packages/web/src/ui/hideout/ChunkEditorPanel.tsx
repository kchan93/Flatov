import React, { useMemo, useState } from 'react';
import {
  ALL_CHUNKS,
  CHUNK_SIZE,
  RAID_ZONE_LIST,
  sanitizeCustomChunkEntries,
  serializeChunkToTypeScript,
  validateChunkDef,
} from '@flatov/sim';
import type {
  ChunkDef,
  ChunkSlotRole,
  CustomChunkEntry,
  EdgeDir,
  EdgeFeature,
  FloorIndex,
  RaidZoneId,
  TileSurface,
} from '@flatov/sim';
import {
  applyChunkAnchorTool,
  cloneChunkDef,
  createStarterChunk,
  getChunkEdgeAt,
  getChunkTileAt,
  getDefaultKeyForZone,
  getDefaultZonesForBuiltInChunk,
  isOuterChunkSeam,
  setChunkMirroredEdge,
  setChunkTileSurface,
  toggleChunkStairsAt,
} from './chunkEditorHelpers';
import type { AnchorToolKind } from './chunkEditorHelpers';

export interface ChunkEditorPanelProps {
  customChunks: CustomChunkEntry[];
  activeZoneId: RaidZoneId;
  onSaveCustomChunk: (entry: CustomChunkEntry) => void;
  onDeleteCustomChunk: (chunkId: string) => void;
  onImportCustomChunks: (entries: CustomChunkEntry[]) => void;
  onTestChunkInRaid: (entry: CustomChunkEntry, zoneId: RaidZoneId) => void;
}

type LibraryFilter = 'all' | 'central' | 'perimeter' | 'custom';
type ToolMode = 'surface' | 'edge' | 'stairs' | 'anchor';

const SURFACE_OPTIONS: readonly { id: TileSurface; label: string; color: string }[] = [
  { id: 'concrete', label: 'Concrete', color: '#545854' },
  { id: 'asphalt', label: 'Asphalt', color: '#2d3033' },
  { id: 'wood', label: 'Wood', color: '#574230' },
  { id: 'tile', label: 'Tile', color: '#636c6a' },
  { id: 'metal', label: 'Metal', color: '#3e4750' },
  { id: 'dirt', label: 'Dirt', color: '#4b3f30' },
  { id: 'grass', label: 'Grass', color: '#3a4730' },
  { id: 'void', label: 'Void', color: '#0d1117' },
];

const EDGE_OPTIONS: readonly { id: EdgeFeature; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'wall', label: 'Wall' },
  { id: 'low_cover', label: 'Sandbag' },
  { id: 'high_cover', label: 'Barrier' },
  { id: 'window', label: 'Window' },
  { id: 'door_closed', label: 'Door' },
  { id: 'door_open', label: 'Open Door' },
  { id: 'door_locked', label: 'Locked Vault' },
];

const ANCHOR_OPTIONS: readonly { id: AnchorToolKind; label: string; short: string; color: string }[] = [
  { id: 'crate', label: 'Crate', short: 'CR', color: '#a3e635' },
  { id: 'medcase', label: 'Medcase', short: 'MD', color: '#f87171' },
  { id: 'safe', label: 'Safe', short: 'SF', color: '#fbbf24' },
  { id: 'safe_vault', label: 'Vault Safe', short: 'VS', color: '#f59e0b' },
  { id: 'intel_desk', label: 'Objective Desk', short: 'IN', color: '#fde047' },
  { id: 'power_switch', label: 'Power Switch', short: 'PW', color: '#fb923c' },
  { id: 'spawn', label: 'Spawn', short: 'SP', color: '#38bdf8' },
  { id: 'scav', label: 'Scav', short: 'SC', color: '#fdba74' },
  { id: 'raider', label: 'Raider', short: 'RD', color: '#f87171' },
  { id: 'boss', label: 'Boss', short: 'BS', color: '#e11d48' },
  { id: 'erase', label: 'Erase Anchor', short: '✕', color: '#94a3b8' },
];

const BUILT_IN_IDS = new Set(ALL_CHUNKS.map((c) => c.id));

function surfaceColor(surface: TileSurface): string {
  return SURFACE_OPTIONS.find((s) => s.id === surface)?.color ?? '#3b3f42';
}

function edgeCssClass(feature: EdgeFeature): string {
  if (feature === 'open') return '';
  return `edge-${feature}`;
}

function slugifyId(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export const ChunkEditorPanel: React.FC<ChunkEditorPanelProps> = ({
  customChunks,
  activeZoneId,
  onSaveCustomChunk,
  onDeleteCustomChunk,
  onImportCustomChunks,
  onTestChunkInRaid,
}) => {
  const initialBase = ALL_CHUNKS[0]!;
  const initialMeta = getDefaultZonesForBuiltInChunk(initialBase.id);

  const [libFilter, setLibFilter] = useState<LibraryFilter>('all');
  const [draft, setDraft] = useState<ChunkDef>(() => cloneChunkDef(initialBase));
  const [draftRole, setDraftRole] = useState<ChunkSlotRole>(initialMeta.role);
  const [draftZones, setDraftZones] = useState<RaidZoneId[]>(initialMeta.zones);
  const [draftEnabled, setDraftEnabled] = useState(true);
  const [floor, setFloor] = useState<FloorIndex>(0);
  const [toolMode, setToolMode] = useState<ToolMode>('surface');
  const [surfaceBrush, setSurfaceBrush] = useState<TileSurface>('concrete');
  const [edgeBrush, setEdgeBrush] = useState<EdgeFeature>('wall');
  const [anchorBrush, setAnchorBrush] = useState<AnchorToolKind>('crate');
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [testZoneId, setTestZoneId] = useState<RaidZoneId>(activeZoneId);

  const customById = useMemo(() => {
    const map = new Map<string, CustomChunkEntry>();
    for (const c of customChunks) {
      map.set(c.chunk.id, c);
    }
    return map;
  }, [customChunks]);

  const libraryItems = useMemo(() => {
    const out: Array<{
      id: string;
      name: string;
      role: ChunkSlotRole;
      zones: RaidZoneId[];
      isBuiltIn: boolean;
      isEdited: boolean;
      chunk: ChunkDef;
    }> = [];

    for (const builtIn of ALL_CHUNKS) {
      const override = customById.get(builtIn.id);
      const defMeta = getDefaultZonesForBuiltInChunk(builtIn.id);
      out.push({
        id: builtIn.id,
        name: override ? override.chunk.name : builtIn.name,
        role: override ? override.role : defMeta.role,
        zones: override ? override.zones : defMeta.zones,
        isBuiltIn: true,
        isEdited: Boolean(override),
        chunk: override ? override.chunk : builtIn,
      });
    }

    for (const entry of customChunks) {
      if (BUILT_IN_IDS.has(entry.chunk.id)) continue;
      out.push({
        id: entry.chunk.id,
        name: entry.chunk.name,
        role: entry.role,
        zones: entry.zones,
        isBuiltIn: false,
        isEdited: false,
        chunk: entry.chunk,
      });
    }

    return out.filter((item) => {
      if (libFilter === 'all') return true;
      if (libFilter === 'custom') return item.isEdited || !item.isBuiltIn;
      return item.role === libFilter;
    });
  }, [customById, customChunks, libFilter]);

  const validation = useMemo(() => validateChunkDef(draft, draftRole), [draft, draftRole]);
  const isBuiltInId = BUILT_IN_IDS.has(draft.id);

  const selectChunk = (chunk: ChunkDef, role: ChunkSlotRole, zones: RaidZoneId[], enabled = true) => {
    setDraft(cloneChunkDef(chunk));
    setDraftRole(role);
    setDraftZones(zones.slice());
    setDraftEnabled(enabled);
    setFloor(0);
  };

  const handleNewChunk = (role: ChunkSlotRole) => {
    const stamp = Date.now().toString(36).slice(-4);
    const id = `custom_${role}_${stamp}`;
    const name = role === 'central' ? `Custom Landmark ${stamp.toUpperCase()}` : `Custom POI ${stamp.toUpperCase()}`;
    const fresh = createStarterChunk(role, id, name, activeZoneId);
    selectChunk(fresh, role, [activeZoneId], true);
  };

  const handleDuplicate = () => {
    const stamp = Date.now().toString(36).slice(-4);
    const newId = `custom_${slugifyId(draft.id)}_${stamp}`.slice(0, 40);
    selectChunk(cloneChunkDef(draft, newId, `${draft.name} Copy`), draftRole, draftZones, true);
  };

  const handleCellPointer = (x: number, y: number, e: React.MouseEvent<HTMLButtonElement>) => {
    if (toolMode === 'surface') {
      setDraft((prev) => setChunkTileSurface(prev, x, y, floor, surfaceBrush));
      return;
    }
    if (toolMode === 'stairs') {
      setDraft((prev) => toggleChunkStairsAt(prev, x, y));
      return;
    }
    if (toolMode === 'anchor') {
      setDraft((prev) => applyChunkAnchorTool(prev, x, y, floor, anchorBrush));
      return;
    }
    // Walls & Doors mode: pick the nearest interior edge based on click offset inside the cell
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    const dists: Array<[EdgeDir, number]> = [
      ['N', ny],
      ['S', 1 - ny],
      ['W', nx],
      ['E', 1 - nx],
    ];
    dists.sort((a, b) => a[1] - b[1]);
    const dir = dists[0]![0];
    if (isOuterChunkSeam(x, y, dir)) {
      return;
    }
    const keyDefId = getDefaultKeyForZone(draftZones[0] ?? activeZoneId);
    setDraft((prev) => setChunkMirroredEdge(prev, x, y, floor, dir, edgeBrush, keyDefId));
  };

  const buildEntry = (): CustomChunkEntry => ({
    chunk: cloneChunkDef(draft),
    zones: draftZones.length > 0 ? draftZones : [activeZoneId],
    role: draftRole,
    enabled: draftEnabled,
  });

  const flashCopy = (msg: string) => {
    setCopyFeedback(msg);
    window.setTimeout(() => setCopyFeedback(null), 1800);
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard?.writeText(JSON.stringify([buildEntry()], null, 2));
      flashCopy('JSON copied');
    } catch {
      flashCopy('Clipboard unavailable');
    }
  };

  const handleCopyTs = async () => {
    try {
      await navigator.clipboard?.writeText(serializeChunkToTypeScript(draft));
      flashCopy('TS copied');
    } catch {
      flashCopy('Clipboard unavailable');
    }
  };

  const handleImportSubmit = () => {
    try {
      const parsed: unknown = JSON.parse(importText);
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && 'chunk' in (parsed as Record<string, unknown>)
          ? [parsed]
          : [{ chunk: parsed, zones: [activeZoneId], role: draftRole, enabled: true }];
      const sanitized = sanitizeCustomChunkEntries(list);
      if (sanitized.length === 0) {
        flashCopy('Invalid chunk JSON');
        return;
      }
      onImportCustomChunks(sanitized);
      const first = sanitized[0]!;
      selectChunk(first.chunk, first.role, first.zones, first.enabled);
      setImportOpen(false);
      setImportText('');
      flashCopy(`Imported ${sanitized.length}`);
    } catch {
      flashCopy('JSON parse error');
    }
  };

  const toggleZone = (z: RaidZoneId) => {
    setDraftZones((prev) => {
      if (prev.includes(z)) {
        return prev.length > 1 ? prev.filter((item) => item !== z) : prev;
      }
      return [...prev, z];
    });
  };

  const getCellBadges = (x: number, y: number, z: FloorIndex): Array<{ short: string; color: string; title: string }> => {
    const badges: Array<{ short: string; color: string; title: string }> = [];
    const tile = getChunkTileAt(draft, x, y, z);
    if (tile.stairToLocal) {
      badges.push({
        short: tile.stairToLocal.z > z ? '↑' : '↓',
        color: tile.stairToLocal.z > z ? '#7dd3fc' : '#f5b951',
        title: `Stair to ${tile.stairToLocal.z === 1 ? '2F' : '1F'}`,
      });
    }
    if (draft.switchAnchor && draft.switchAnchor.x === x && draft.switchAnchor.y === y && draft.switchAnchor.z === z) {
      badges.push({ short: 'PW', color: '#fb923c', title: 'Power Switch Anchor' });
    }
    if (draft.spawnAnchors?.some((s) => s.x === x && s.y === y && s.z === z)) {
      badges.push({ short: 'SP', color: '#38bdf8', title: 'Spawn Anchor' });
    }
    for (const c of draft.containerAnchors ?? []) {
      if (c.localPos.x === x && c.localPos.y === y && c.localPos.z === z) {
        if (c.kind === 'intel_desk') badges.push({ short: 'IN', color: '#fde047', title: c.label });
        else if (c.requiresKey) badges.push({ short: 'VS', color: '#f59e0b', title: `${c.label} (Key)` });
        else if (c.kind === 'safe') badges.push({ short: 'SF', color: '#fbbf24', title: c.label });
        else if (c.kind === 'medcase') badges.push({ short: 'MD', color: '#f87171', title: c.label });
        else badges.push({ short: 'CR', color: '#a3e635', title: c.label });
      }
    }
    for (const p of draft.patrolAnchors ?? []) {
      if (p.localPos.x === x && p.localPos.y === y && p.localPos.z === z) {
        if (p.isBoss || p.archetype === 'boss') badges.push({ short: 'BS', color: '#e11d48', title: 'Boss Spawn' });
        else if (p.archetype === 'raider') badges.push({ short: 'RD', color: '#f87171', title: 'Raider Spawn' });
        else badges.push({ short: 'SC', color: '#fdba74', title: 'Scav Patrol' });
      }
    }
    return badges;
  };

  return (
    <div className="chunk-studio">
      {/* Left: Chunk Library */}
      <aside className="chunk-studio-col tac-panel" aria-label="Chunk library">
        <div className="slot-header" style={{ flexWrap: 'wrap', gap: 6 }}>
          <span className="tac-section-title text-amber">Chunk Library</span>
          <div style={{ display: 'flex', gap: 4 }}>
            <button type="button" className="tac-btn tac-btn-sm tac-btn-emerald" onClick={() => handleNewChunk('perimeter')}>
              + POI
            </button>
            <button type="button" className="tac-btn tac-btn-sm tac-btn-primary" onClick={() => handleNewChunk('central')}>
              + 2F Landmark
            </button>
          </div>
        </div>

        <div className="filter-pills" role="group" aria-label="Filter chunks">
          {(['all', 'central', 'perimeter', 'custom'] as LibraryFilter[]).map((id) => (
            <button
              key={id}
              type="button"
              className={`tac-btn tac-btn-sm${libFilter === id ? ' tac-btn-active' : ''}`}
              aria-pressed={libFilter === id}
              onClick={() => setLibFilter(id)}
            >
              {id === 'all' ? 'All' : id === 'central' ? 'Central 2F' : id === 'perimeter' ? 'Perimeter' : 'Custom'}
            </button>
          ))}
        </div>

        <div className="chunk-list">
          {libraryItems.map((item) => {
            const active = item.id === draft.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`chunk-list-item${active ? ' active' : ''}`}
                onClick={() =>
                  selectChunk(
                    item.chunk,
                    item.role,
                    item.zones,
                    customById.get(item.id)?.enabled ?? true
                  )
                }
              >
                <div className="chunk-list-item-top">
                  <strong>{item.name}</strong>
                  <div style={{ display: 'flex', gap: 3 }}>
                    <span className="tac-pill tac-pill-muted">{item.role === 'central' ? '2F' : 'POI'}</span>
                    {!item.isBuiltIn && <span className="tac-pill tac-pill-cyan">CUSTOM</span>}
                    {item.isEdited && <span className="tac-pill tac-pill-amber">EDITED</span>}
                  </div>
                </div>
                <span className="slot-item-sub mono">{item.id}</span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Center: Interactive 8x8 Grid */}
      <section className="chunk-studio-center tac-panel" aria-label="8x8 chunk canvas">
        <div className="chunk-toolbar">
          <div className="tac-segmented" role="group" aria-label="Edit floor">
            <button
              type="button"
              className={floor === 0 ? 'active' : undefined}
              onClick={() => setFloor(0)}
            >
              1F Ground
            </button>
            <button
              type="button"
              className={floor === 1 ? 'active' : undefined}
              onClick={() => setFloor(1)}
            >
              2F Upper
            </button>
          </div>

          <div className="tac-segmented" role="group" aria-label="Editor tool">
            {(['surface', 'edge', 'stairs', 'anchor'] as ToolMode[]).map((m) => (
              <button
                key={m}
                type="button"
                className={toolMode === m ? 'active' : undefined}
                onClick={() => setToolMode(m)}
              >
                {m === 'surface' ? 'Surface' : m === 'edge' ? 'Walls & Doors' : m === 'stairs' ? 'Stairs' : 'Anchors'}
              </button>
            ))}
          </div>
        </div>

        {/* Sub-brush palette */}
        <div className="filter-pills">
          {toolMode === 'surface' &&
            SURFACE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`tac-btn tac-btn-sm${surfaceBrush === opt.id ? ' tac-btn-active' : ''}`}
                onClick={() => setSurfaceBrush(opt.id)}
              >
                <span className="brush-swatch" style={{ background: opt.color }} />
                {opt.label}
              </button>
            ))}
          {toolMode === 'edge' &&
            EDGE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`tac-btn tac-btn-sm${edgeBrush === opt.id ? ' tac-btn-active' : ''}`}
                onClick={() => setEdgeBrush(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          {toolMode === 'stairs' && (
            <span className="slot-item-sub">Click any tile to toggle a linked 1F ↔ 2F metal stairwell.</span>
          )}
          {toolMode === 'anchor' &&
            ANCHOR_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`tac-btn tac-btn-sm${anchorBrush === opt.id ? ' tac-btn-active' : ''}`}
                onClick={() => setAnchorBrush(opt.id)}
              >
                <span className="brush-swatch" style={{ background: opt.color }} />
                {opt.label}
              </button>
            ))}
        </div>

        <div className="chunk-seam-note mono">
          Outer borders stay <strong>OPEN</strong> so chunks rotate &amp; stitch cleanly into the 40×40 map.
          {toolMode === 'edge' ? ' Click near a tile’s N/E/S/W inner border to paint that edge.' : ''}
        </div>

        <div className="chunk-grid-8x8" role="grid" aria-label={`8x8 chunk floor ${floor + 1}`}>
          {Array.from({ length: CHUNK_SIZE }, (_, y) =>
            Array.from({ length: CHUNK_SIZE }, (_, x) => {
              const tile = getChunkTileAt(draft, x, y, floor);
              const f0 = floor === 1 ? getChunkTileAt(draft, x, y, 0) : null;
              const edgeN = getChunkEdgeAt(draft, x, y, floor, 'N');
              const edgeE = getChunkEdgeAt(draft, x, y, floor, 'E');
              const edgeS = getChunkEdgeAt(draft, x, y, floor, 'S');
              const edgeW = getChunkEdgeAt(draft, x, y, floor, 'W');
              const badges = getCellBadges(x, y, floor);
              const isGhost = floor === 1 && !tile.hasFloor && f0?.hasFloor;
              return (
                <button
                  key={`${x},${y}`}
                  type="button"
                  className={[
                    'chunk-cell',
                    !tile.hasFloor ? 'is-void' : '',
                    isGhost ? 'is-ghost' : '',
                    edgeCssClass(edgeN) ? `n-${edgeCssClass(edgeN)}` : '',
                    edgeCssClass(edgeE) ? `e-${edgeCssClass(edgeE)}` : '',
                    edgeCssClass(edgeS) ? `s-${edgeCssClass(edgeS)}` : '',
                    edgeCssClass(edgeW) ? `w-${edgeCssClass(edgeW)}` : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{
                    backgroundColor: tile.hasFloor ? surfaceColor(tile.surface) : undefined,
                  }}
                  title={`(${x},${y},${floor}) ${tile.surface}`}
                  onClick={(e) => handleCellPointer(x, y, e)}
                >
                  <span className="chunk-cell-coord mono">{x},{y}</span>
                  {badges.length > 0 && (
                    <span className="chunk-cell-badges">
                      {badges.map((b, i) => (
                        <span
                          key={i}
                          className="chunk-badge"
                          style={{ background: b.color }}
                          title={b.title}
                        >
                          {b.short}
                        </span>
                      ))}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Right: Inspector, Validation & Export */}
      <aside className="chunk-studio-col tac-panel" aria-label="Chunk inspector">
        <div className="slot-header">
          <span className="tac-section-title text-cyan">Inspector</span>
          <button type="button" className="tac-btn tac-btn-sm" onClick={handleDuplicate}>
            Duplicate
          </button>
        </div>

        <label className="studio-field">
          <span>Display Name</span>
          <input
            type="text"
            className="tac-input"
            value={draft.name}
            onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
          />
        </label>

        <label className="studio-field">
          <span>Chunk ID {isBuiltInId ? '(overrides built-in)' : '(custom)'}</span>
          <input
            type="text"
            className="tac-input mono"
            value={draft.id}
            disabled={isBuiltInId}
            onChange={(e) => setDraft((prev) => ({ ...prev, id: slugifyId(e.target.value) || prev.id }))}
          />
        </label>

        <div className="studio-field">
          <span>Slot Role</span>
          <div className="tac-segmented" role="group" aria-label="Chunk role">
            <button
              type="button"
              className={draftRole === 'perimeter' ? 'active' : undefined}
              onClick={() => setDraftRole('perimeter')}
            >
              Perimeter POI
            </button>
            <button
              type="button"
              className={draftRole === 'central' ? 'active' : undefined}
              onClick={() => setDraftRole('central')}
            >
              Central 2F
            </button>
          </div>
        </div>

        <div className="studio-field">
          <span>Zones</span>
          <div className="filter-pills">
            {RAID_ZONE_LIST.map((z) => {
              const on = draftZones.includes(z.id);
              return (
                <button
                  key={z.id}
                  type="button"
                  className={`tac-btn tac-btn-sm${on ? ' tac-btn-active' : ''}`}
                  aria-pressed={on}
                  onClick={() => toggleZone(z.id)}
                >
                  {z.shortName}
                </button>
              );
            })}
          </div>
        </div>

        <label className="studio-checkbox">
          <input
            type="checkbox"
            checked={draftEnabled}
            onChange={(e) => setDraftEnabled(e.target.checked)}
          />
          <span>Enabled in map generation pool</span>
        </label>

        {/* Live Validation */}
        <div className={`studio-validation${validation.ok ? ' ok' : ' err'}`} role="status">
          <strong>{validation.ok ? 'VALID CHUNK' : `${validation.errors.length} ERROR(S)`}</strong>
          {validation.errors.map((err, i) => (
            <div key={`e${i}`} className="text-crimson">{err}</div>
          ))}
          {validation.warnings.map((w, i) => (
            <div key={`w${i}`} className="text-amber">{w}</div>
          ))}
        </div>

        {/* Actions */}
        <div className="studio-actions">
          <button
            type="button"
            className="tac-btn tac-btn-emerald"
            disabled={!validation.ok}
            onClick={() => onSaveCustomChunk(buildEntry())}
          >
            Save Chunk
          </button>

          <div style={{ display: 'flex', gap: 6 }}>
            <select
              className="tac-input"
              value={testZoneId}
              onChange={(e) => setTestZoneId(e.target.value as RaidZoneId)}
              aria-label="Test raid zone"
              style={{ flex: 1 }}
            >
              {RAID_ZONE_LIST.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.shortName} T{z.tier}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="tac-btn tac-btn-primary"
              disabled={!validation.ok}
              onClick={() => onTestChunkInRaid(buildEntry(), testZoneId)}
            >
              Test in Raid
            </button>
          </div>

          {customById.has(draft.id) && (
            <button
              type="button"
              className="tac-btn tac-btn-sm tac-btn-danger"
              onClick={() => {
                onDeleteCustomChunk(draft.id);
                const orig = ALL_CHUNKS.find((c) => c.id === draft.id);
                if (orig) {
                  const meta = getDefaultZonesForBuiltInChunk(orig.id);
                  selectChunk(orig, meta.role, meta.zones, true);
                } else {
                  const fallback = ALL_CHUNKS[0]!;
                  const meta = getDefaultZonesForBuiltInChunk(fallback.id);
                  selectChunk(fallback, meta.role, meta.zones, true);
                }
              }}
            >
              {isBuiltInId ? 'Reset to Built-In Default' : 'Delete Custom Chunk'}
            </button>
          )}
        </div>

        {/* Export / Import */}
        <div className="studio-export">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <button type="button" className="tac-btn tac-btn-sm" onClick={() => void handleCopyJson()}>
              Copy JSON
            </button>
            <button type="button" className="tac-btn tac-btn-sm" onClick={() => void handleCopyTs()}>
              Copy TS
            </button>
            <button type="button" className="tac-btn tac-btn-sm" onClick={() => setImportOpen((o) => !o)}>
              Import JSON
            </button>
          </div>
          {copyFeedback && <span className="slot-item-sub mono text-emerald">{copyFeedback}</span>}
          {importOpen && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
              <textarea
                className="tac-input mono"
                rows={4}
                placeholder="Paste exported chunk JSON..."
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
              />
              <button type="button" className="tac-btn tac-btn-sm tac-btn-primary" onClick={handleImportSubmit}>
                Apply Import
              </button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
