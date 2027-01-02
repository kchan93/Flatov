import { Application, Container, Graphics, Sprite, Text } from 'pixi.js';
import { EDGE_DELTAS, EDGE_DIRS, LIMB_ZONES, MAP_HEIGHT, MAP_WIDTH, OPPOSITE_EDGE, canEnemySeePos, getRoleDef, getWeaponDef } from '@flatov/sim';
import type {
  CameraRot,
  CoverLevel,
  EdgeDir,
  EdgeFeature,
  EnemyState,
  FloorIndex,
  FogState,
  MapGrid,
  MovePreview,
  OperatorState,
  RaidState,
  ShotPreview,
  ThrowPreview,
  Tile,
  Vec2,
  Vec3,
} from '@flatov/sim';
import {
  ISO_TILE_H,
  ISO_TILE_W,
  getPainterSortKey,
  getTileDiamondVertices,
  isFrontFacingWallEdge,
  normalizeCameraRot,
  resolveEffectiveFloor,
  rotateEdgeDirForCamera,
  rotateFacingForCamera,
  rotateTileXY,
  screenToTile,
  screenToWorldOnFloor,
  worldToScreen,
} from './projection';
import type { FloorViewMode } from './projection';
import {
  TILE_TEX_ANCHOR_X,
  TILE_TEX_ANCHOR_Y,
  TarkovAtlas,
  UNIT_TEX_ANCHOR_X,
  UNIT_TEX_ANCHOR_Y,
  hashCoords,
} from './tarkovAtlas';
import {
  PALETTE,
  buildTileDiamond,
  buildUnitTacticalOverlay,
  buildUnitToken,
  drawContainerProp,
  drawCoverShield,
  drawDashedDiamond,
  drawDashedLine,
  drawEdgeFeature,
  drawPowerSwitchProp,
  drawStairMarker,
} from './textures';

export interface OverwatchPreview {
  origin: Vec3;
  facing: Vec2;
  tiles: Vec3[];
}

export interface ReachableTileOverlay {
  pos: Vec3;
  apCost: number;
}

export interface RendererViewState {
  floorMode: FloorViewMode;
  cameraRot: CameraRot;
  selectedOperatorId: string | null;
  hoveredTile: Vec3 | null;
  movePreview: MovePreview | null;
  shotPreview: ShotPreview | null;
  targetEnemyId: string | null;
  overwatchPreview: OverwatchPreview | null;
  reachableTiles?: ReachableTileOverlay[];
  throwPreview?: ThrowPreview | null;
}

export interface RendererCallbacks {
  onTileTap?: (pos: Vec3) => void;
  onTileHover?: (pos: Vec3 | null) => void;
  onUnitTap?: (unitId: string) => void;
}

export interface UnitVisualOverride {
  worldPos?: Vec3;
  offsetX?: number;
  offsetY?: number;
  hitFlash?: number;
  hitColor?: number;
  alpha?: number;
  hidden?: boolean;
}

export interface AnimatorAnchors {
  fxLayer: Container;
  mapW: number;
  mapH: number;
  cameraRot: CameraRot;
  floorMode: FloorViewMode;
  getUnitScreenPos: (unitId: string) => { sx: number; sy: number; z: FloorIndex } | null;
  getTileScreenPos: (pos: Vec3) => { sx: number; sy: number };
  applyCameraShake: (dx: number, dy: number) => void;
  setUnitVisualOverride: (unitId: string, override: UnitVisualOverride | null) => void;
  isUnitVisible?: (unitId: string) => boolean;
}

interface DepthRenderItem {
  sortKey: number;
  object: Container;
}

interface UnitNode {
  container: Container;
  flashOverlay: Graphics;
  basePos: Vec3;
  baseAlpha: number;
  sortKey: number;
}

interface ActivePointer {
  clientX: number;
  clientY: number;
}

const MIN_ZOOM = 0.38;
const MAX_ZOOM = 2.25;
const TAP_MAX_MOVE_PX = 8;

const DEFAULT_VIEW_STATE: RendererViewState = {
  floorMode: 'AUTO',
  cameraRot: 0,
  selectedOperatorId: null,
  hoveredTile: null,
  movePreview: null,
  shotPreview: null,
  targetEnemyId: null,
  overwatchPreview: null,
};

function getTile(map: MapGrid, x: number, y: number, z: FloorIndex): Tile | undefined {
  if (z < 0 || z >= map.floors || y < 0 || y >= map.height || x < 0 || x >= map.width) {
    return undefined;
  }
  return map.tiles[z]?.[y]?.[x];
}

function getFog(state: RaidState, x: number, y: number, z: FloorIndex): FogState {
  return state.fog[z]?.[y]?.[x] ?? 'UNEXPLORED';
}

function toFloorIndex(z: number): FloorIndex {
  return z >= 1 ? 1 : 0;
}

function sameVec3(a: Vec3 | null, b: Vec3 | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

function edgeFeaturePriority(feature: EdgeFeature): number {
  switch (feature) {
    case 'wall':
      return 8;
    case 'door_locked':
      return 7;
    case 'door_closed':
      return 6;
    case 'door_breached':
      return 5;
    case 'door_open':
      return 4;
    case 'window':
      return 3;
    case 'high_cover':
      return 2;
    case 'low_cover':
      return 1;
    default:
      return 0;
  }
}

function edgeToCoverLevel(feature: EdgeFeature): CoverLevel {
  if (feature === 'wall' || feature === 'high_cover' || feature === 'door_locked' || feature === 'door_closed') {
    return 'FULL';
  }
  if (feature === 'low_cover' || feature === 'window') {
    return 'HALF';
  }
  return 'NONE';
}

function isInOverwatchConeLocal(origin: Vec3, facing: Vec2, target: Vec3): boolean {
  if (Math.abs(target.z - origin.z) > 1) {
    return false;
  }
  const fx = Math.trunc(facing.x);
  const fy = Math.trunc(facing.y);
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const fSq = fx * fx + fy * fy;
  const dSq = dx * dx + dy * dy;
  if (fSq === 0 || dSq === 0) {
    return false;
  }
  const dot = fx * dx + fy * dy;
  return dot > 0 && dot * dot * 2 >= fSq * dSq;
}

function getUnitHpRatio(unit: OperatorState | EnemyState): number {
  let hp = 0;
  let maxHp = 0;
  for (const zone of LIMB_ZONES) {
    hp += Math.max(0, unit.limbs[zone].hp);
    maxHp += Math.max(1, unit.limbs[zone].maxHp);
  }
  return maxHp > 0 ? hp / maxHp : 0;
}

function getUnitStatusFlags(unit: OperatorState | EnemyState): {
  bleeding: boolean;
  fracture: boolean;
  blacked: boolean;
  analgesia: boolean;
} {
  let bleeding = false;
  let fracture = false;
  let blacked = false;
  for (const zone of LIMB_ZONES) {
    const limb = unit.limbs[zone];
    if (limb.bleeding) bleeding = true;
    if (limb.fractured) fracture = true;
    if (limb.blacked) blacked = true;
  }
  return {
    bleeding,
    fracture,
    blacked,
    analgesia: unit.analgesiaTurns > 0,
  };
}

function getUnitBadgeText(unit: OperatorState | EnemyState): string {
  if ('archetype' in unit && unit.archetype !== undefined) {
    return unit.isBoss ? 'BOSS' : unit.archetype === 'raider' ? 'RDR' : 'SCV';
  }
  return getRoleDef(unit.role).shortName;
}

export class FlatovRenderer {
  private callbacks: RendererCallbacks;
  private app: Application | null = null;
  private hostContainer: HTMLElement | null = null;
  private worldRoot: Container = new Container();
  private floor0Container: Container = new Container();
  private floor1Container: Container = new Container();
  private crossFloorUnitsContainer: Container = new Container();
  private fxLayer: Container = new Container();

  private lastState: RaidState | null = null;
  private lastView: RendererViewState = { ...DEFAULT_VIEW_STATE };

  private cameraRot: CameraRot = 0;
  private panX = 0;
  private panY = 0;
  private zoom = 1;
  private shakeX = 0;
  private shakeY = 0;
  private hasCenteredInitial = false;

  private activePointers: Map<number, ActivePointer> = new Map();
  private dragStartX = 0;
  private dragStartY = 0;
  private dragLastX = 0;
  private dragLastY = 0;
  private dragDistance = 0;
  private dragPointerId: number | null = null;
  private lastPinchDist: number | null = null;
  private lastHoverTile: Vec3 | null = null;

  private unitNodes: Map<string, UnitNode> = new Map();
  private unitPositions: Map<string, Vec3> = new Map();
  private unitOverrides: Map<string, UnitVisualOverride> = new Map();
  private atlas: TarkovAtlas = new TarkovAtlas();

  private disposed = false;
  private listenersAttached = false;

  private readonly boundPointerDown = (ev: PointerEvent): void => this.handlePointerDown(ev);
  private readonly boundPointerMove = (ev: PointerEvent): void => this.handlePointerMove(ev);
  private readonly boundPointerUp = (ev: PointerEvent): void => this.handlePointerUp(ev);
  private readonly boundPointerCancel = (ev: PointerEvent): void => this.handlePointerCancel(ev);
  private readonly boundWheel = (ev: WheelEvent): void => this.handleWheel(ev);

  constructor(callbacks: RendererCallbacks = {}) {
    this.callbacks = callbacks;
  }

  public setCallbacks(callbacks: RendererCallbacks): void {
    this.callbacks = callbacks;
  }

  public async init(container: HTMLElement): Promise<void> {
    if (this.disposed) {
      return;
    }

    this.hostContainer = container;
    const app = new Application();
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

    await app.init({
      resizeTo: container,
      antialias: true,
      background: PALETTE.bg,
      autoDensity: true,
      resolution: Math.min(dpr, 2),
    });

    // React StrictMode double-mount safety: abort cleanly if disposed during async init
    if (this.disposed) {
      app.destroy({ removeView: true }, { children: true });
      return;
    }

    this.app = app;
    const canvas = app.canvas;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    canvas.style.cursor = 'grab';
    container.appendChild(canvas);

    this.worldRoot = new Container();
    this.floor0Container = new Container();
    this.floor1Container = new Container();
    this.crossFloorUnitsContainer = new Container();
    this.fxLayer = new Container();
    this.worldRoot.addChild(
      this.floor0Container,
      this.floor1Container,
      this.crossFloorUnitsContainer,
      this.fxLayer
    );
    app.stage.addChild(this.worldRoot);

    this.attachListeners(canvas);

    if (this.lastState) {
      this.renderState(this.lastState, this.lastView);
    } else {
      this.applyWorldTransform();
    }
  }

  public getFxLayer(): Container {
    return this.fxLayer;
  }

  public getCameraRot(): CameraRot {
    return this.cameraRot;
  }

  public getZoom(): number {
    return this.zoom;
  }

  public setZoom(zoom: number): void {
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
    if (!this.app) {
      this.zoom = clamped;
      return;
    }
    const cx = this.app.screen.width * 0.5;
    const cy = this.app.screen.height * 0.5;
    this.zoomAtPoint(clamped, cx, cy);
  }

  public setRotation(rot: CameraRot): void {
    const nextRot = normalizeCameraRot(rot);
    if (nextRot === this.cameraRot) {
      return;
    }

    const oldRot = this.cameraRot;
    const state = this.lastState;
    let anchorWorld: Vec3 | null = null;
    if (this.app && state) {
      const selectedZ = this.getSelectedFloor(state, this.lastView);
      const effectiveZ = resolveEffectiveFloor(this.lastView.floorMode, selectedZ);
      const sx = (this.app.screen.width * 0.5 - this.panX) / this.zoom;
      const sy = (this.app.screen.height * 0.5 - this.panY) / this.zoom;
      anchorWorld = screenToWorldOnFloor(sx, sy, effectiveZ, state.map.width, state.map.height, oldRot);
    }

    this.cameraRot = nextRot;
    this.lastView = { ...this.lastView, cameraRot: nextRot };

    if (anchorWorld && this.app && state) {
      const nextCenter = worldToScreen(anchorWorld, state.map.width, state.map.height, nextRot);
      this.panX = this.app.screen.width * 0.5 - nextCenter.sx * this.zoom;
      this.panY = this.app.screen.height * 0.5 - nextCenter.sy * this.zoom;
    }

    if (state) {
      this.renderState(state, this.lastView);
    }
  }

  public rotateBy(delta: number): void {
    this.setRotation(normalizeCameraRot(this.cameraRot + delta));
  }

  public centerOn(pos: Vec3): void {
    if (!this.app || !this.lastState) {
      return;
    }
    const pt = worldToScreen(pos, this.lastState.map.width, this.lastState.map.height, this.cameraRot);
    this.panX = this.app.screen.width * 0.5 - pt.sx * this.zoom;
    this.panY = this.app.screen.height * 0.5 - pt.sy * this.zoom;
    this.applyWorldTransform();
  }

  public getAnimatorAnchors(): AnimatorAnchors {
    return {
      fxLayer: this.fxLayer,
      mapW: this.lastState?.map.width ?? MAP_WIDTH,
      mapH: this.lastState?.map.height ?? MAP_HEIGHT,
      cameraRot: this.cameraRot,
      floorMode: this.lastView.floorMode,
      getUnitScreenPos: (unitId: string) => {
        const pos = this.unitPositions.get(unitId);
        if (!pos || !this.lastState) {
          return null;
        }
        const pt = worldToScreen(pos, this.lastState.map.width, this.lastState.map.height, this.cameraRot);
        return { sx: pt.sx, sy: pt.sy, z: toFloorIndex(pos.z) };
      },
      getTileScreenPos: (pos: Vec3) => {
        const mapW = this.lastState?.map.width ?? MAP_WIDTH;
        const mapH = this.lastState?.map.height ?? MAP_HEIGHT;
        return worldToScreen(pos, mapW, mapH, this.cameraRot);
      },
      applyCameraShake: (dx: number, dy: number) => {
        this.shakeX = dx;
        this.shakeY = dy;
        this.applyWorldTransform();
      },
      setUnitVisualOverride: (unitId: string, override: UnitVisualOverride | null) => {
        if (override) {
          this.unitOverrides.set(unitId, override);
        } else {
          this.unitOverrides.delete(unitId);
        }
        this.applyUnitVisualOverride(unitId);
      },
      isUnitVisible: (unitId: string) => {
        if (!this.lastState) return false;
        if (this.lastState.operators.some((op) => op.id === unitId && op.status === 'ACTIVE')) {
          return true;
        }
        const enemy = this.lastState.enemies.find((e) => e.id === unitId && e.status === 'ACTIVE');
        if (!enemy) return false;
        return getFog(this.lastState, enemy.pos.x, enemy.pos.y, toFloorIndex(enemy.pos.z)) === 'VISIBLE';
      },
    };
  }

  public renderState(state: RaidState, view: RendererViewState): void {
    this.lastState = state;
    this.cameraRot = normalizeCameraRot(view.cameraRot);
    this.lastView = { ...view, cameraRot: this.cameraRot };

    // Keep unit position lookup fresh even if called before init() finishes
    this.unitPositions.clear();
    for (const op of state.operators) {
      if (op.status === 'ACTIVE') {
        this.unitPositions.set(op.id, op.pos);
      }
    }
    for (const enemy of state.enemies) {
      if (enemy.status === 'ACTIVE') {
        this.unitPositions.set(enemy.id, enemy.pos);
      }
    }

    if (!this.app || this.disposed) {
      return;
    }

    if (!this.hasCenteredInitial) {
      this.hasCenteredInitial = true;
      const focusOp =
        state.operators.find((op) => op.id === view.selectedOperatorId && op.status === 'ACTIVE') ??
        state.operators.find((op) => op.status === 'ACTIVE');
      const focusPos: Vec3 = focusOp
        ? focusOp.pos
        : { x: Math.floor(state.map.width / 2), y: Math.floor(state.map.height / 2), z: 0 };
      this.centerOn(focusPos);
    }

    const selectedZ = this.getSelectedFloor(state, this.lastView);
    const effectiveFloor = resolveEffectiveFloor(this.lastView.floorMode, selectedZ);
    const showF2Full = effectiveFloor === 1 && state.map.floors > 1;

    this.unitNodes.clear();
    this.clearFloorContainer(this.floor0Container);
    this.clearFloorContainer(this.floor1Container);
    this.clearFloorContainer(this.crossFloorUnitsContainer);

    const cutawayAnchors = this.collectCutawayAnchors(state, this.lastView);

    this.buildFloorLayer(
      this.floor0Container,
      state,
      this.lastView,
      0,
      false,
      cutawayAnchors,
      showF2Full
    );
    this.floor0Container.alpha = showF2Full ? 0.55 : 1;
    this.floor0Container.visible = true;

    const crossFloorItems: DepthRenderItem[] = [];
    const { width: mapW, height: mapH } = state.map;

    if (state.map.floors > 1) {
      const ghostUpper = !showF2Full;
      this.buildFloorLayer(
        this.floor1Container,
        state,
        this.lastView,
        1,
        ghostUpper,
        cutawayAnchors,
        false
      );
      this.floor1Container.alpha = ghostUpper ? 0.08 : 1;
      this.floor1Container.visible = true;

      // Always keep visible units on the off-focus floor crisp, un-dimmed, and tappable.
      const offFloorZ: FloorIndex = ghostUpper ? 1 : 0;
      const floorTag = offFloorZ === 1 ? '2F' : '1F';
      for (const op of state.operators) {
        if (op.status !== 'ACTIVE' || toFloorIndex(op.pos.z) !== offFloorZ) continue;
        this.pushUnitNode(crossFloorItems, op, true, this.lastView, mapW, mapH, floorTag);
      }
      for (const enemy of state.enemies) {
        if (enemy.status !== 'ACTIVE' || toFloorIndex(enemy.pos.z) !== offFloorZ) continue;
        if (getFog(state, enemy.pos.x, enemy.pos.y, offFloorZ) !== 'VISIBLE') continue;
        this.pushUnitNode(crossFloorItems, enemy, false, this.lastView, mapW, mapH, floorTag);
      }
    } else {
      this.floor1Container.visible = false;
    }

    crossFloorItems.sort((a, b) => a.sortKey - b.sortKey);
    for (const item of crossFloorItems) {
      this.crossFloorUnitsContainer.addChild(item.object);
    }

    // Re-apply active animator overrides immediately after rebuild
    for (const unitId of this.unitOverrides.keys()) {
      this.applyUnitVisualOverride(unitId);
    }

    this.applyWorldTransform();
  }

  public dispose(): void {
    this.disposed = true;
    if (this.app) {
      this.detachListeners(this.app.canvas);
      const canvas = this.app.canvas;
      try {
        this.app.destroy({ removeView: true }, { children: true });
      } catch {
        // Guard against double-destroy inside strict test harnesses
      }
      if (canvas.parentElement === this.hostContainer && this.hostContainer) {
        this.hostContainer.removeChild(canvas);
      }
      this.app = null;
    }
    this.activePointers.clear();
    this.unitNodes.clear();
    this.unitPositions.clear();
    this.unitOverrides.clear();
    this.atlas.dispose();
  }

  private getSelectedFloor(state: RaidState, view: RendererViewState): FloorIndex {
    const op =
      state.operators.find((o) => o.id === view.selectedOperatorId && o.status === 'ACTIVE') ??
      state.operators.find((o) => o.id === state.activeOperatorId && o.status === 'ACTIVE') ??
      state.operators.find((o) => o.status === 'ACTIVE');
    return op ? toFloorIndex(op.pos.z) : 0;
  }

  private clearFloorContainer(container: Container): void {
    const removed = container.removeChildren();
    for (const child of removed) {
      child.destroy({ children: true, texture: false, textureSource: false });
    }
  }

  private applyWorldTransform(): void {
    this.worldRoot.position.set(this.panX + this.shakeX, this.panY + this.shakeY);
    this.worldRoot.scale.set(this.zoom);
  }

  private collectCutawayAnchors(
    state: RaidState,
    view: RendererViewState
  ): Array<{ rx: number; ry: number; z: FloorIndex }> {
    const anchors: Array<{ rx: number; ry: number; z: FloorIndex }> = [];
    const { width: w, height: h } = state.map;

    const push = (pos: Vec3): void => {
      const { rx, ry } = rotateTileXY(pos.x, pos.y, w, h, this.cameraRot);
      anchors.push({ rx, ry, z: toFloorIndex(pos.z) });
    };

    for (const op of state.operators) {
      if (op.status === 'ACTIVE') {
        push(op.pos);
      }
    }
    for (const enemy of state.enemies) {
      if (enemy.status === 'ACTIVE' && getFog(state, enemy.pos.x, enemy.pos.y, toFloorIndex(enemy.pos.z)) === 'VISIBLE') {
        push(enemy.pos);
      }
    }
    if (view.hoveredTile) {
      push(view.hoveredTile);
    }
    return anchors;
  }

  private shouldCutawayEdge(
    tile: Tile,
    camDir: EdgeDir,
    anchors: ReadonlyArray<{ rx: number; ry: number; z: FloorIndex }>,
    mapW: number,
    mapH: number
  ): boolean {
    if (camDir !== 'S' && camDir !== 'E') {
      return false;
    }
    const { rx, ry } = rotateTileXY(tile.pos.x, tile.pos.y, mapW, mapH, this.cameraRot);
    const z = toFloorIndex(tile.pos.z);

    for (const a of anchors) {
      if (a.z !== z) continue;
      // Cut away foreground wall whenever a visible unit or hovered tile sits directly behind it
      if (a.rx === rx && a.ry === ry) return true;
      if (a.rx === rx - 1 && a.ry === ry - 1) return true;
      if (a.rx === rx - 1 && a.ry === ry) return true;
      if (a.rx === rx && a.ry === ry - 1) return true;
    }
    return false;
  }

  private resolveEdgeFeature(map: MapGrid, tile: Tile, worldDir: EdgeDir): EdgeFeature {
    const own = tile.edges[worldDir];
    const delta = EDGE_DELTAS[worldDir];
    const neighbor = getTile(map, tile.pos.x + delta.x, tile.pos.y + delta.y, toFloorIndex(tile.pos.z));
    if (!neighbor) {
      return own;
    }
    const opposite = neighbor.edges[OPPOSITE_EDGE[worldDir]];
    return edgeFeaturePriority(opposite) > edgeFeaturePriority(own) ? opposite : own;
  }

  private buildFloorLayer(
    parent: Container,
    state: RaidState,
    view: RendererViewState,
    z: FloorIndex,
    ghostOnly: boolean,
    cutawayAnchors: ReadonlyArray<{ rx: number; ry: number; z: FloorIndex }>,
    skipUnits = false
  ): void {
    const { map } = state;
    const { width: w, height: h } = map;

    const tilesLayer = new Container();
    const shadowLayer = new Container();
    const shadowG = new Graphics();
    const decalLayer = new Container();
    const depthLayer = new Container();
    const fogLayer = new Container();
    const unexploredG = new Graphics();
    const shroudedG = new Graphics();
    const topOverlayLayer = new Container();

    const tileItems: DepthRenderItem[] = [];
    const depthItems: DepthRenderItem[] = [];
    const zoneId = state.zoneId ?? 'depot';

    // 1. Floor slabs + edges
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const tile = getTile(map, x, y, z);
        if (!tile || !tile.hasFloor) {
          continue;
        }
        const fog = getFog(state, x, y, z);
        const pt = worldToScreen(tile.pos, w, h, this.cameraRot);

        const tileTex = !ghostOnly ? this.atlas.getTileTexture(tile.surface, hashCoords(x, y, z), zoneId) : null;
        if (tileTex) {
          const tileSprite = new Sprite(tileTex);
          tileSprite.anchor.set(TILE_TEX_ANCHOR_X, TILE_TEX_ANCHOR_Y);
          tileSprite.scale.set(0.5);
          tileSprite.position.set(pt.sx, pt.sy);
          tileItems.push({
            sortKey: getPainterSortKey(tile.pos, w, h, this.cameraRot, 0),
            object: tileSprite,
          });
        } else {
          const tileG = new Graphics();
          buildTileDiamond(tileG, tile.surface, ghostOnly ? 2 : 6, ghostOnly, x, y);
          tileG.position.set(pt.sx, pt.sy);
          tileItems.push({
            sortKey: getPainterSortKey(tile.pos, w, h, this.cameraRot, 0),
            object: tileG,
          });
        }

        if (ghostOnly) {
          continue;
        }

        // Batched Fog-of-War shroud diamonds (rendered beneath depthLayer so visible units are never occluded)
        if (fog === 'UNEXPLORED') {
          unexploredG.poly(getTileDiamondVertices(pt.sx, pt.sy)).fill({ color: PALETTE.fogUnexplored, alpha: 0.94 });
          continue;
        }
        if (fog === 'SHROUDED') {
          shroudedG.poly(getTileDiamondVertices(pt.sx, pt.sy)).fill({ color: PALETTE.fogShrouded, alpha: 0.54 });
        }

        // Stair markers (dimmed when shrouded)
        if (tile.stairTo) {
          const stairG = new Graphics();
          drawStairMarker(stairG, tile.stairTo.z > tile.pos.z);
          stairG.position.set(pt.sx, pt.sy);
          if (fog === 'SHROUDED') {
            stairG.alpha = 0.55;
          }
          depthItems.push({
            sortKey: getPainterSortKey(tile.pos, w, h, this.cameraRot, 2.2),
            object: stairG,
          });
        }

        // Deduplicated camera-space edges + directional cast shadows
        for (const worldDir of EDGE_DIRS) {
          const camDir = rotateEdgeDirForCamera(worldDir, this.cameraRot);
          const feature = this.resolveEdgeFeature(map, tile, worldDir);
          if (feature === 'open') {
            continue;
          }

          // Directional cast shadow from back walls / high cover / closed doors onto the floor
          if (
            (camDir === 'N' || camDir === 'W') &&
            (feature === 'wall' ||
              feature === 'high_cover' ||
              feature === 'door_closed' ||
              feature === 'door_locked')
          ) {
            if (camDir === 'N') {
              shadowG
                .poly([pt.sx, pt.sy - 16, pt.sx + 32, pt.sy, pt.sx + 18, pt.sy + 7, pt.sx - 14, pt.sy - 9])
                .fill({ color: 0x05070a, alpha: fog === 'VISIBLE' ? 0.24 : 0.16 });
            } else {
              shadowG
                .poly([pt.sx - 32, pt.sy, pt.sx, pt.sy - 16, pt.sx + 14, pt.sy - 9, pt.sx - 18, pt.sy + 7])
                .fill({ color: 0x05070a, alpha: fog === 'VISIBLE' ? 0.2 : 0.14 });
            }
          }

          const delta = EDGE_DELTAS[worldDir];
          const neighbor = getTile(map, x + delta.x, y + delta.y, z);
          const neighborFog =
            neighbor && neighbor.hasFloor ? getFog(state, neighbor.pos.x, neighbor.pos.y, z) : 'UNEXPLORED';

          const isFront = isFrontFacingWallEdge(worldDir, this.cameraRot);
          if (!isFront) {
            // Neighbor's camera-facing S/E edge draws this shared wall in correct painter order
            if (neighbor && neighbor.hasFloor && neighborFog !== 'UNEXPLORED') {
              continue;
            }
          }

          const cutaway = isFront && this.shouldCutawayEdge(tile, camDir, cutawayAnchors, w, h);
          const edgeG = new Graphics();
          drawEdgeFeature(edgeG, camDir, feature, cutaway);
          edgeG.position.set(pt.sx, pt.sy);
          if (fog === 'SHROUDED' && neighborFog !== 'VISIBLE') {
            edgeG.alpha = 0.55;
          }
          depthItems.push({
            sortKey: getPainterSortKey(tile.pos, w, h, this.cameraRot, isFront ? 5 : 1),
            object: edgeG,
          });
        }
      }
    }

    shadowLayer.addChild(shadowG);
    fogLayer.addChild(unexploredG, shroudedG);

    tileItems.sort((a, b) => a.sortKey - b.sortKey);
    for (const item of tileItems) {
      tilesLayer.addChild(item.object);
    }

    if (ghostOnly) {
      parent.addChild(tilesLayer);
      return;
    }

    // 2. Ground decals (extracts, green flare, reachable, overwatch cones)
    this.buildDecalLayer(decalLayer, state, view, z);

    // 3. Containers & power switch (+ subtle atmospheric light pools)
    for (const container of state.containers) {
      if (toFloorIndex(container.pos.z) !== z) continue;
      const cFog = getFog(state, container.pos.x, container.pos.y, z);
      if (cFog === 'UNEXPLORED') continue;
      const pt = worldToScreen(container.pos, w, h, this.cameraRot);
      const hasIntel = container.items.some((item) => item.defId === 'val_intel_folder');
      if (container.kind === 'intel_desk' && (!container.searched || hasIntel)) {
        const glowG = new Graphics();
        glowG.ellipse(pt.sx, pt.sy, 32, 16).fill({ color: 0xeab308, alpha: cFog === 'VISIBLE' ? 0.14 : 0.08 });
        decalLayer.addChild(glowG);
      }
      const propG = new Graphics();
      drawContainerProp(propG, container.kind, container.searched, hasIntel);
      propG.position.set(pt.sx, pt.sy);
      if (cFog === 'SHROUDED') {
        propG.alpha = 0.55;
      }
      depthItems.push({
        sortKey: getPainterSortKey(container.pos, w, h, this.cameraRot, 3),
        object: propG,
      });
    }

    if (toFloorIndex(state.powerSwitch.pos.z) === z) {
      const pFog = getFog(state, state.powerSwitch.pos.x, state.powerSwitch.pos.y, z);
      if (pFog !== 'UNEXPLORED') {
        const pt = worldToScreen(state.powerSwitch.pos, w, h, this.cameraRot);
        const lightG = new Graphics();
        const lightCol = state.powerSwitch.activated ? 0x3fb950 : 0xea7a23;
        lightG.ellipse(pt.sx, pt.sy, 34, 17).fill({ color: lightCol, alpha: pFog === 'VISIBLE' ? 0.16 : 0.08 });
        decalLayer.addChild(lightG);
        const swG = new Graphics();
        drawPowerSwitchProp(swG, state.powerSwitch.activated);
        swG.position.set(pt.sx, pt.sy);
        if (pFog === 'SHROUDED') {
          swG.alpha = 0.55;
        }
        depthItems.push({
          sortKey: getPainterSortKey(state.powerSwitch.pos, w, h, this.cameraRot, 3.2),
          object: swG,
        });
      }
    }

    // 4. Units (operators always shown; enemies shown only on VISIBLE tiles)
    if (!skipUnits) {
      for (const op of state.operators) {
        if (op.status !== 'ACTIVE' || toFloorIndex(op.pos.z) !== z) continue;
        this.pushUnitNode(depthItems, op, true, view, w, h);
      }
      for (const enemy of state.enemies) {
        if (enemy.status !== 'ACTIVE' || toFloorIndex(enemy.pos.z) !== z) continue;
        if (getFog(state, enemy.pos.x, enemy.pos.y, z) !== 'VISIBLE') continue;
        this.pushUnitNode(depthItems, enemy, false, view, w, h);
      }
    }

    depthItems.sort((a, b) => a.sortKey - b.sortKey);
    for (const item of depthItems) {
      depthLayer.addChild(item.object);
    }

    // 5. Crisp top tactical overlays (hover cursor, move path + cover shields, shot line + reticle)
    this.buildTopOverlayLayer(topOverlayLayer, state, view, z);

    parent.addChild(tilesLayer, shadowLayer, decalLayer, fogLayer, depthLayer, topOverlayLayer);
  }

  private pushUnitNode(
    depthItems: DepthRenderItem[],
    unit: OperatorState | EnemyState,
    isOperator: boolean,
    view: RendererViewState,
    mapW: number,
    mapH: number,
    floorTag?: '1F' | '2F'
  ): void {
    const pt = worldToScreen(unit.pos, mapW, mapH, this.cameraRot);
    const flags = getUnitStatusFlags(unit);
    const holder = new Container();
    holder.position.set(pt.sx, pt.sy);

    if (floorTag) {
      const haloG = new Graphics();
      const haloColor = floorTag === '2F' ? 0xe5a93c : 0x38bdf8;
      haloG
        .ellipse(0, 1, 21, 11)
        .fill({ color: haloColor, alpha: 0.16 })
        .stroke({ width: 1.5, color: haloColor, alpha: 0.85 });
      holder.addChild(haloG);
    }

    const baseBadge = getUnitBadgeText(unit);
    const weaponDef = unit.loadout.weapon ? getWeaponDef(unit.loadout.weapon.defId) : undefined;
    const tokenOpts = {
      isOperator,
      role: isOperator ? (unit as OperatorState).role : undefined,
      archetype: !isOperator ? (unit as EnemyState).archetype : undefined,
      isBoss: !isOperator ? (unit as EnemyState).isBoss : false,
      aiState: !isOperator ? (unit as EnemyState).aiState : undefined,
      isSelected: view.selectedOperatorId === unit.id,
      isTargeted: view.targetEnemyId === unit.id,
      hpRatio: getUnitHpRatio(unit),
      facing: unit.facing,
      cameraRot: this.cameraRot,
      hasBleeding: flags.bleeding,
      hasFracture: flags.fracture,
      hasBlacked: flags.blacked,
      hasAnalgesia: flags.analgesia,
      isSuppressed: Math.max(0, Math.trunc(unit.suppressedTurns ?? 0)) > 0,
      overwatchActive: unit.overwatch.active,
      badgeText: floorTag ? `${floorTag}·${baseBadge}` : baseBadge,
      hasArmor: Boolean(unit.loadout.vest),
      hasHelmet: Boolean(unit.loadout.helmet),
      hasBackpack: Boolean(unit.loadout.backpack),
      weaponClass: weaponDef?.weaponClass,
    };

    const { rdx, rdy } = rotateFacingForCamera(unit.facing.x, unit.facing.y, this.cameraRot);
    const fScreenX = rdx - rdy;
    const fScreenY = (rdx + rdy) * 0.5;
    const facingIndex8 =
      Math.hypot(fScreenX, fScreenY) > 0.01
        ? ((Math.round(Math.atan2(fScreenY, fScreenX) / (Math.PI / 4)) % 8) + 8) % 8
        : 0;

    const unitTex = this.atlas.getUnitTexture({
      isOperator,
      role: tokenOpts.role,
      archetype: tokenOpts.archetype,
      isBoss: Boolean(tokenOpts.isBoss),
      facingIndex8,
      hasArmor: Boolean(tokenOpts.hasArmor),
      hasHelmet: Boolean(tokenOpts.hasHelmet),
      hasBackpack: Boolean(tokenOpts.hasBackpack),
      weaponClass: tokenOpts.weaponClass ?? 'ar',
    });

    const flashOverlay = new Graphics();
    if (unitTex) {
      const underG = new Graphics();
      const overG = new Graphics();
      const label = buildUnitTacticalOverlay(underG, overG, tokenOpts);
      const sprite = new Sprite(unitTex);
      sprite.anchor.set(UNIT_TEX_ANCHOR_X, UNIT_TEX_ANCHOR_Y);
      sprite.scale.set(0.5);
      holder.addChild(underG, sprite, flashOverlay, overG, label);
    } else {
      const tokenG = new Graphics();
      const label = buildUnitToken(tokenG, tokenOpts);
      holder.addChild(tokenG, flashOverlay, label);
    }

    const sortKey = getPainterSortKey(unit.pos, mapW, mapH, this.cameraRot, 4);
    this.unitNodes.set(unit.id, {
      container: holder,
      flashOverlay,
      basePos: unit.pos,
      baseAlpha: 1,
      sortKey,
    });

    depthItems.push({
      sortKey,
      object: holder,
    });
  }

  private applyUnitVisualOverride(unitId: string): void {
    const node = this.unitNodes.get(unitId);
    if (!node || !this.lastState) {
      return;
    }
    const override = this.unitOverrides.get(unitId);
    if (!override) {
      const basePt = worldToScreen(node.basePos, this.lastState.map.width, this.lastState.map.height, this.cameraRot);
      node.container.position.set(basePt.sx, basePt.sy);
      node.container.alpha = node.baseAlpha;
      node.container.visible = true;
      node.flashOverlay.clear();
      return;
    }

    const pos = override.worldPos ?? node.basePos;
    const pt = worldToScreen(pos, this.lastState.map.width, this.lastState.map.height, this.cameraRot);
    node.container.position.set(pt.sx + (override.offsetX ?? 0), pt.sy + (override.offsetY ?? 0));
    node.container.alpha = override.alpha ?? node.baseAlpha;
    node.container.visible = override.hidden !== true;

    node.flashOverlay.clear();
    const flash = override.hitFlash ?? 0;
    if (flash > 0.02) {
      node.flashOverlay
        .roundRect(-10, -34, 20, 34, 8)
        .fill({ color: override.hitColor ?? 0xffffff, alpha: Math.min(0.65, flash) });
    }
  }

  private buildDecalLayer(
    layer: Container,
    state: RaidState,
    view: RendererViewState,
    z: FloorIndex
  ): void {
    const { map } = state;
    const { width: w, height: h } = map;
    const g = new Graphics();

    // Reachable tiles overlay
    if (view.reachableTiles) {
      for (const r of view.reachableTiles) {
        if (toFloorIndex(r.pos.z) !== z) continue;
        const pt = worldToScreen(r.pos, w, h, this.cameraRot);
        g.poly(getTileDiamondVertices(pt.sx, pt.sy))
          .fill({ color: PALETTE.overlay.reachable, alpha: 0.14 })
          .stroke({ width: 1, color: PALETTE.overlay.reachable, alpha: 0.36 });
      }
    }

    // Active Overwatch cones (operators + visible enemies)
    const drawUnitCone = (origin: Vec3, facing: Vec2, range: number, alpha: number): void => {
      for (let ty = Math.max(0, origin.y - range); ty <= Math.min(h - 1, origin.y + range); ty++) {
        for (let tx = Math.max(0, origin.x - range); tx <= Math.min(w - 1, origin.x + range); tx++) {
          const tile = getTile(map, tx, ty, z);
          if (!tile || !tile.hasFloor) continue;
          const dist = Math.hypot(tx - origin.x, ty - origin.y);
          if (dist > range) continue;
          if (!isInOverwatchConeLocal(origin, facing, tile.pos)) continue;
          const pt = worldToScreen(tile.pos, w, h, this.cameraRot);
          g.poly(getTileDiamondVertices(pt.sx, pt.sy)).fill({
            color: PALETTE.overlay.overwatch,
            alpha,
          });
        }
      }
    };

    for (const op of state.operators) {
      if (op.status === 'ACTIVE' && op.overwatch.active) {
        drawUnitCone(op.pos, op.overwatch.facing, Math.min(op.visionRange, 10), 0.18);
      }
    }
    for (const enemy of state.enemies) {
      if (
        enemy.status === 'ACTIVE' &&
        enemy.overwatch.active &&
        getFog(state, enemy.pos.x, enemy.pos.y, toFloorIndex(enemy.pos.z)) === 'VISIBLE'
      ) {
        drawUnitCone(enemy.pos, enemy.overwatch.facing, Math.min(enemy.visionRange, 9), 0.16);
      }
    }

    // Forward vision cones for visible unalerted PATROL enemies (so players can sneak behind them)
    for (const enemy of state.enemies) {
      if (
        enemy.status !== 'ACTIVE' ||
        enemy.aiState !== 'PATROL' ||
        enemy.overwatch.active ||
        Math.abs(toFloorIndex(enemy.pos.z) - z) > 1 ||
        getFog(state, enemy.pos.x, enemy.pos.y, toFloorIndex(enemy.pos.z)) !== 'VISIBLE'
      ) {
        continue;
      }
      const range = Math.max(1, Math.trunc(enemy.visionRange));
      for (let ty = Math.max(0, enemy.pos.y - range); ty <= Math.min(h - 1, enemy.pos.y + range); ty++) {
        for (let tx = Math.max(0, enemy.pos.x - range); tx <= Math.min(w - 1, enemy.pos.x + range); tx++) {
          const tile = getTile(map, tx, ty, z);
          if (!tile || !tile.hasFloor) continue;
          if (getFog(state, tx, ty, z) === 'UNEXPLORED') continue;
          if (!canEnemySeePos(map, enemy, tile.pos)) continue;
          const pt = worldToScreen(tile.pos, w, h, this.cameraRot);
          g.poly(getTileDiamondVertices(pt.sx, pt.sy))
            .fill({ color: 0x38bdf8, alpha: 0.1 })
            .stroke({ width: 1, color: 0x38bdf8, alpha: 0.22 });
        }
      }
    }

    // Overwatch aiming preview cone
    if (view.overwatchPreview) {
      for (const tilePos of view.overwatchPreview.tiles) {
        if (toFloorIndex(tilePos.z) !== z) continue;
        const pt = worldToScreen(tilePos, w, h, this.cameraRot);
        g.poly(getTileDiamondVertices(pt.sx, pt.sy))
          .fill({ color: PALETTE.overlay.overwatch, alpha: 0.28 })
          .stroke({ width: 1.2, color: PALETTE.overlay.overwatch, alpha: 0.65 });
      }
    }

    // Extract Zone beacons (always subtly visible so squad can orient toward extract)
    for (const ex of state.extracts) {
      const isOpen = ex.status === 'OPEN';
      const color = isOpen ? PALETTE.overlay.extractOpen : PALETTE.overlay.extractLocked;
      let labelPos: Vec3 | null = null;
      for (const t of ex.tiles) {
        if (toFloorIndex(t.z) !== z) continue;
        if (!labelPos) labelPos = t;
        const pt = worldToScreen(t, w, h, this.cameraRot);
        if (isOpen) {
          g.poly(getTileDiamondVertices(pt.sx, pt.sy))
            .fill({ color, alpha: 0.22 })
            .stroke({ width: 2, color, alpha: 0.92 });
        } else {
          g.poly(getTileDiamondVertices(pt.sx, pt.sy)).fill({ color, alpha: 0.1 });
          drawDashedDiamond(g, pt.sx, pt.sy, 2, color, 1.8, 0.85);
        }
      }
      if (labelPos) {
        const pt = worldToScreen(labelPos, w, h, this.cameraRot);
        if (isOpen) {
          // Tarkov-style green extraction flare glow & canister
          g.ellipse(pt.sx, pt.sy, 38, 19).fill({ color: 0x3fb950, alpha: 0.14 });
          g.ellipse(pt.sx, pt.sy, 18, 9).fill({ color: 0x4ade80, alpha: 0.22 });
          g.rect(pt.sx - 12, pt.sy - 5, 4, 7).fill({ color: 0x1f2937 }).stroke({ width: 0.8, color: 0x0b0f14 });
          g.circle(pt.sx - 10, pt.sy - 6, 3.2).fill({ color: 0x4ade80, alpha: 0.92 });
        }
        const tag = new Text({
          text: isOpen ? 'EXTRACT' : 'LOCKED',
          style: {
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: 9,
            fontWeight: '700',
            fill: color,
          },
        });
        tag.anchor.set(0.5, 0.5);
        tag.position.set(pt.sx, pt.sy + 1);
        layer.addChild(tag);
      }
    }

    layer.addChild(g);
  }

  private buildTopOverlayLayer(
    layer: Container,
    state: RaidState,
    view: RendererViewState,
    z: FloorIndex
  ): void {
    const { map } = state;
    const { width: w, height: h } = map;
    const g = new Graphics();

    // Persistent Smoke Clouds (LoS blocking visual + remaining turn pip)
    if (state.smokeClouds && state.smokeClouds.length > 0) {
      for (const cloud of state.smokeClouds) {
        for (const tile of cloud.tiles) {
          if (toFloorIndex(tile.z) !== z) continue;
          const pt = worldToScreen(tile, w, h, this.cameraRot);
          const sh = Math.abs((tile.x * 374761393) ^ (tile.y * 668265263)) % 100;
          const ox = ((sh % 9) - 4) * 1.3;
          const oy = (((Math.floor(sh / 9)) % 7) - 3) * 0.9;
          g.poly(getTileDiamondVertices(pt.sx, pt.sy))
            .fill({ color: 0xcbd5e1, alpha: 0.34 })
            .stroke({ width: 1, color: 0xe2e8f0, alpha: 0.32 });
          // Soft ground shadow
          g.ellipse(pt.sx + ox * 0.4, pt.sy + 2, 18, 9).fill({ color: 0x475569, alpha: 0.28 });
          // Mid billowing lobes
          g.circle(pt.sx - 10 + ox * 0.6, pt.sy - 7 + oy, 14).fill({ color: 0x94a3b8, alpha: 0.34 });
          g.circle(pt.sx + 9 - ox * 0.4, pt.sy - 6 - oy * 0.5, 13).fill({ color: 0xcbd5e1, alpha: 0.36 });
          g.circle(pt.sx + ox * 0.5, pt.sy - 12 + oy * 0.4, 13).fill({ color: 0xcbd5e1, alpha: 0.34 });
          // Bright drifting top highlights
          g.circle(pt.sx - 4 + ox * 0.7, pt.sy - 16 - oy * 0.3, 10.5).fill({ color: 0xf1f5f9, alpha: 0.36 });
          g.circle(pt.sx + 6 - ox * 0.3, pt.sy - 14 + oy * 0.5, 8.5).fill({ color: 0xf8fafc, alpha: 0.28 });
        }
        if (toFloorIndex(cloud.center.z) === z) {
          const cpt = worldToScreen(cloud.center, w, h, this.cameraRot);
          const tag = new Text({
            text: `SMK ${cloud.turnsRemaining}T`,
            style: {
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: 9,
              fontWeight: '700',
              fill: 0x0f172a,
            },
          });
          tag.anchor.set(0.5, 0.5);
          tag.position.set(cpt.sx, cpt.sy - 12);
          layer.addChild(tag);
        }
      }
    }

    // Hover tile reticle
    if (view.hoveredTile && toFloorIndex(view.hoveredTile.z) === z) {
      const pt = worldToScreen(view.hoveredTile, w, h, this.cameraRot);
      g.poly(getTileDiamondVertices(pt.sx, pt.sy))
        .fill({ color: PALETTE.overlay.hover, alpha: 0.08 })
        .stroke({ width: 2, color: PALETTE.overlay.hover, alpha: 0.72 });
    }

    // Throwable AoE + trajectory preview
    if (view.throwPreview) {
      const tp = view.throwPreview;
      const aoeColor =
        tp.throwableKind === 'frag'
          ? 0xef4444
          : tp.throwableKind === 'smoke'
            ? 0x94a3b8
            : 0xfacc15;
      const ffWarn = tp.friendlyFireUnitIds.length > 0 && tp.throwableKind !== 'smoke';
      const strokeColor = ffWarn ? 0xf97316 : tp.ok ? aoeColor : 0x64748b;

      for (const tile of tp.affectedTiles) {
        if (toFloorIndex(tile.z) !== z) continue;
        const pt = worldToScreen(tile, w, h, this.cameraRot);
        g.poly(getTileDiamondVertices(pt.sx, pt.sy))
          .fill({ color: tp.ok ? aoeColor : 0x475569, alpha: tp.ok ? 0.28 : 0.14 })
          .stroke({ width: ffWarn ? 2 : 1.2, color: strokeColor, alpha: tp.ok ? 0.9 : 0.45 });
      }

      const throwerPos = this.unitPositions.get(tp.throwerId);
      if (throwerPos && (toFloorIndex(throwerPos.z) === z || toFloorIndex(tp.targetPos.z) === z)) {
        const p1 = worldToScreen(throwerPos, w, h, this.cameraRot);
        const p2 = worldToScreen(tp.targetPos, w, h, this.cameraRot);
        const midX = (p1.sx + p2.sx) * 0.5;
        const midY = Math.min(p1.sy, p2.sy) - 42;
        const segs = 12;
        for (let i = 0; i < segs; i += 2) {
          const t0 = i / segs;
          const t1 = Math.min(1, (i + 1) / segs);
          const ax = (1 - t0) * (1 - t0) * p1.sx + 2 * (1 - t0) * t0 * midX + t0 * t0 * p2.sx;
          const ay = (1 - t0) * (1 - t0) * (p1.sy - 14) + 2 * (1 - t0) * t0 * midY + t0 * t0 * p2.sy;
          const bx = (1 - t1) * (1 - t1) * p1.sx + 2 * (1 - t1) * t1 * midX + t1 * t1 * p2.sx;
          const by = (1 - t1) * (1 - t1) * (p1.sy - 14) + 2 * (1 - t1) * t1 * midY + t1 * t1 * p2.sy;
          g.moveTo(ax, ay)
            .lineTo(bx, by)
            .stroke({ width: 2.2, color: strokeColor, alpha: tp.ok ? 0.9 : 0.5 });
        }
      }
    }

    // Move preview path, destination cover shields, noise ring, and AP cost badge
    let moveCostBadge: Container | null = null;
    if (view.movePreview && view.movePreview.ok && view.movePreview.path.length > 0) {
      const pathColor =
        view.movePreview.triggersOverwatchUnitIds.length > 0
          ? PALETTE.overlay.movePathWarn
          : PALETTE.overlay.movePath;
      const path = view.movePreview.path;

      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i];
        const b = path[i + 1];
        if (!a || !b) continue;
        if (toFloorIndex(a.z) !== z && toFloorIndex(b.z) !== z) continue;
        const pa = worldToScreen(a, w, h, this.cameraRot);
        const pb = worldToScreen(b, w, h, this.cameraRot);
        g.moveTo(pa.sx, pa.sy)
          .lineTo(pb.sx, pb.sy)
          .stroke({ width: 3, color: pathColor, alpha: 0.9, cap: 'round' });
      }

      const dest = path[path.length - 1];
      if (dest && toFloorIndex(dest.z) === z) {
        const pd = worldToScreen(dest, w, h, this.cameraRot);
        g.poly(getTileDiamondVertices(pd.sx, pd.sy))
          .fill({ color: pathColor, alpha: 0.16 })
          .stroke({ width: 2, color: pathColor, alpha: 0.95 });

        if (view.movePreview.noiseRadius > 0) {
          g.ellipse(
            pd.sx,
            pd.sy,
            view.movePreview.noiseRadius * ISO_TILE_W * 0.5,
            view.movePreview.noiseRadius * ISO_TILE_H * 0.5
          ).stroke({ width: 1.1, color: PALETTE.overlay.noiseQuiet, alpha: 0.32 });
        }

        const destTile = getTile(map, dest.x, dest.y, z);
        if (destTile) {
          for (const worldDir of EDGE_DIRS) {
            const feature = this.resolveEdgeFeature(map, destTile, worldDir);
            const cover = edgeToCoverLevel(feature);
            if (cover === 'NONE') continue;
            const camDir = rotateEdgeDirForCamera(worldDir, this.cameraRot);
            const offset = this.getShieldOffset(camDir);
            drawCoverShield(g, pd.sx + offset.x, pd.sy + offset.y, cover);
          }
        }

        const badge = new Container();
        badge.position.set(pd.sx, pd.sy - 20);
        const labelText = `${view.movePreview.apCost} AP`;
        const pillW = Math.max(36, labelText.length * 7 + 12);
        const bg = new Graphics();
        bg.roundRect(-pillW / 2, -9, pillW, 18, 5)
          .fill({ color: 0x0b1220, alpha: 0.92 })
          .stroke({ width: 1.4, color: pathColor, alpha: 0.95 });
        const label = new Text({
          text: labelText,
          style: {
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: 10,
            fontWeight: '700',
            fill: pathColor,
          },
        });
        label.anchor.set(0.5, 0.5);
        label.position.set(0, 0);
        badge.addChild(bg, label);
        moveCostBadge = badge;
      }

      // XCOM-style LoS / Flanking preview from the hovered destination tile to spotted enemies
      const destTargets = view.movePreview.destinationTargets;
      if (dest && destTargets && destTargets.length > 0 && !view.shotPreview) {
        const pd = worldToScreen(dest, w, h, this.cameraRot);
        for (const target of destTargets) {
          const enemyPos = this.unitPositions.get(target.unitId);
          if (!enemyPos) continue;
          const enemyZ = toFloorIndex(enemyPos.z);
          if (toFloorIndex(dest.z) !== z && enemyZ !== z) continue;
          const pe = worldToScreen(enemyPos, w, h, this.cameraRot);
          const color = !target.inWeaponRange
            ? PALETTE.overlay.losOutOfRange
            : target.flanked
              ? PALETTE.overlay.flankPreview
              : PALETTE.overlay.losPreview;
          drawDashedLine(
            g,
            pd.sx,
            pd.sy - 12,
            pe.sx,
            pe.sy - 14,
            5,
            4,
            color,
            target.flanked && target.inWeaponRange ? 2 : 1.5,
            target.inWeaponRange ? 0.85 : 0.45
          );
          if (enemyZ === z) {
            if (target.flanked && target.inWeaponRange) {
              // Amber flank diamond around exposed enemy
              const cy = pe.sy - 14;
              g.poly([pe.sx, cy - 19, pe.sx + 16, cy, pe.sx, cy + 19, pe.sx - 16, cy]).stroke({
                width: 2.2,
                color: PALETTE.overlay.flankPreview,
                alpha: 0.95,
              });
            } else {
              g.circle(pe.sx, pe.sy - 14, 13).stroke({
                width: 1.6,
                color,
                alpha: target.inWeaponRange ? 0.85 : 0.45,
              });
              if (target.coverLevel !== 'NONE') {
                drawCoverShield(g, pe.sx + 14, pe.sy - 26, target.coverLevel);
              }
            }
          }
        }
      }
    }

    // Shot preview line + target reticle
    if (view.shotPreview) {
      const shooterPos = this.unitPositions.get(view.shotPreview.shooterId);
      const targetPos = this.unitPositions.get(view.shotPreview.targetId);
      if (shooterPos && targetPos && (toFloorIndex(shooterPos.z) === z || toFloorIndex(targetPos.z) === z)) {
        const p1 = worldToScreen(shooterPos, w, h, this.cameraRot);
        const p2 = worldToScreen(targetPos, w, h, this.cameraRot);
        drawDashedLine(
          g,
          p1.sx,
          p1.sy - 14,
          p2.sx,
          p2.sy - 14,
          6,
          4,
          view.shotPreview.hasLos ? PALETTE.overlay.shotLine : 0x94a3b8,
          2,
          0.92
        );
        if (toFloorIndex(targetPos.z) === z) {
          g.circle(p2.sx, p2.sy - 14, 15).stroke({
            width: 2,
            color: PALETTE.overlay.targetReticle,
            alpha: 0.9,
          });
          g.moveTo(p2.sx - 20, p2.sy - 14).lineTo(p2.sx - 11, p2.sy - 14).stroke({ width: 2, color: PALETTE.overlay.targetReticle });
          g.moveTo(p2.sx + 11, p2.sy - 14).lineTo(p2.sx + 20, p2.sy - 14).stroke({ width: 2, color: PALETTE.overlay.targetReticle });
        }
      }
    }

    layer.addChild(g);
    if (moveCostBadge) {
      layer.addChild(moveCostBadge);
    }
  }

  private getShieldOffset(camDir: EdgeDir): { x: number; y: number } {
    switch (camDir) {
      case 'N':
        return { x: 11, y: -7 };
      case 'E':
        return { x: 11, y: 7 };
      case 'S':
        return { x: -11, y: 7 };
      case 'W':
        return { x: -11, y: -7 };
    }
  }

  private pickTileAtClient(clientX: number, clientY: number): Vec3 | null {
    if (!this.app || !this.lastState) {
      return null;
    }
    const rect = this.app.canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const sx = (px - this.panX) / this.zoom;
    const sy = (py - this.panY) / this.zoom;
    const selectedZ = this.getSelectedFloor(this.lastState, this.lastView);
    return screenToTile(sx, sy, this.lastState.map, this.lastView.floorMode, selectedZ, this.cameraRot);
  }

  private findVisibleUnitOnTile(tile: Vec3): string | null {
    if (!this.lastState) {
      return null;
    }
    for (const op of this.lastState.operators) {
      if (op.status === 'ACTIVE' && sameVec3(op.pos, tile)) {
        return op.id;
      }
    }
    for (const enemy of this.lastState.enemies) {
      if (
        enemy.status === 'ACTIVE' &&
        sameVec3(enemy.pos, tile) &&
        getFog(this.lastState, enemy.pos.x, enemy.pos.y, toFloorIndex(enemy.pos.z)) === 'VISIBLE'
      ) {
        return enemy.id;
      }
    }
    return null;
  }

  private findVisibleUnitAtClient(clientX: number, clientY: number): string | null {
    if (!this.app) {
      return null;
    }
    const rect = this.app.canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const sx = (px - this.panX) / this.zoom;
    const sy = (py - this.panY) / this.zoom;

    const hitRadiusSq = 24 * 24;
    let bestId: string | null = null;
    let bestSortKey = -Infinity;

    for (const [unitId, node] of this.unitNodes) {
      if (!node.container.visible) {
        continue;
      }
      const dx = sx - node.container.x;
      const dy = sy - (node.container.y - 14);
      if (dx * dx + dy * dy <= hitRadiusSq && node.sortKey >= bestSortKey) {
        bestSortKey = node.sortKey;
        bestId = unitId;
      }
    }
    return bestId;
  }

  private zoomAtPoint(nextZoom: number, screenX: number, screenY: number): void {
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));
    const worldX = (screenX - this.panX) / this.zoom;
    const worldY = (screenY - this.panY) / this.zoom;
    this.zoom = clamped;
    this.panX = screenX - worldX * this.zoom;
    this.panY = screenY - worldY * this.zoom;
    this.applyWorldTransform();
  }

  private attachListeners(canvas: HTMLCanvasElement): void {
    if (this.listenersAttached) {
      return;
    }
    this.listenersAttached = true;
    canvas.addEventListener('pointerdown', this.boundPointerDown);
    canvas.addEventListener('pointermove', this.boundPointerMove);
    canvas.addEventListener('pointerup', this.boundPointerUp);
    canvas.addEventListener('pointercancel', this.boundPointerCancel);
    canvas.addEventListener('pointerleave', this.boundPointerCancel);
    canvas.addEventListener('wheel', this.boundWheel, { passive: false });
  }

  private detachListeners(canvas: HTMLCanvasElement): void {
    if (!this.listenersAttached) {
      return;
    }
    this.listenersAttached = false;
    canvas.removeEventListener('pointerdown', this.boundPointerDown);
    canvas.removeEventListener('pointermove', this.boundPointerMove);
    canvas.removeEventListener('pointerup', this.boundPointerUp);
    canvas.removeEventListener('pointercancel', this.boundPointerCancel);
    canvas.removeEventListener('pointerleave', this.boundPointerCancel);
    canvas.removeEventListener('wheel', this.boundWheel);
  }

  private handlePointerDown(ev: PointerEvent): void {
    this.activePointers.set(ev.pointerId, { clientX: ev.clientX, clientY: ev.clientY });
    if (this.app) {
      this.app.canvas.style.cursor = 'grabbing';
    }
    if (this.activePointers.size === 1) {
      this.dragPointerId = ev.pointerId;
      this.dragStartX = ev.clientX;
      this.dragStartY = ev.clientY;
      this.dragLastX = ev.clientX;
      this.dragLastY = ev.clientY;
      this.dragDistance = 0;
      this.lastPinchDist = null;
    } else if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      const p1 = pts[0];
      const p2 = pts[1];
      if (p1 && p2) {
        this.lastPinchDist = Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
      }
      this.dragDistance = TAP_MAX_MOVE_PX + 1;
    }
  }

  private handlePointerMove(ev: PointerEvent): void {
    if (this.activePointers.has(ev.pointerId)) {
      this.activePointers.set(ev.pointerId, { clientX: ev.clientX, clientY: ev.clientY });

      if (this.activePointers.size === 2 && this.app) {
        const pts = Array.from(this.activePointers.values());
        const p1 = pts[0];
        const p2 = pts[1];
        if (p1 && p2) {
          const dist = Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY);
          if (this.lastPinchDist !== null && this.lastPinchDist > 4) {
            const rect = this.app.canvas.getBoundingClientRect();
            const midX = (p1.clientX + p2.clientX) * 0.5 - rect.left;
            const midY = (p1.clientY + p2.clientY) * 0.5 - rect.top;
            this.zoomAtPoint(this.zoom * (dist / this.lastPinchDist), midX, midY);
          }
          this.lastPinchDist = dist;
        }
        return;
      }

      if (this.dragPointerId === ev.pointerId) {
        const dx = ev.clientX - this.dragLastX;
        const dy = ev.clientY - this.dragLastY;
        this.dragLastX = ev.clientX;
        this.dragLastY = ev.clientY;
        this.dragDistance = Math.hypot(ev.clientX - this.dragStartX, ev.clientY - this.dragStartY);
        if (this.dragDistance > 3) {
          this.panX += dx;
          this.panY += dy;
          this.applyWorldTransform();
        }
      }
      return;
    }

    // Hover tracking when pointer is not down
    const hovered = this.pickTileAtClient(ev.clientX, ev.clientY);
    if (!sameVec3(hovered, this.lastHoverTile)) {
      this.lastHoverTile = hovered;
      this.callbacks.onTileHover?.(hovered);
    }
  }

  private handlePointerUp(ev: PointerEvent): void {
    const wasSingleTap =
      this.activePointers.size === 1 &&
      this.dragPointerId === ev.pointerId &&
      this.dragDistance < TAP_MAX_MOVE_PX;

    this.activePointers.delete(ev.pointerId);
    if (this.activePointers.size < 2) {
      this.lastPinchDist = null;
    }
    if (this.dragPointerId === ev.pointerId) {
      this.dragPointerId = null;
    }
    if (this.activePointers.size === 0 && this.app) {
      this.app.canvas.style.cursor = 'grab';
    }

    if (wasSingleTap) {
      const hitUnitId = this.findVisibleUnitAtClient(ev.clientX, ev.clientY);
      if (hitUnitId && this.callbacks.onUnitTap) {
        this.callbacks.onUnitTap(hitUnitId);
        return;
      }
      const tile = this.pickTileAtClient(ev.clientX, ev.clientY);
      if (tile) {
        const unitId = this.findVisibleUnitOnTile(tile);
        if (unitId && this.callbacks.onUnitTap) {
          this.callbacks.onUnitTap(unitId);
        } else {
          this.callbacks.onTileTap?.(tile);
        }
      }
    }
  }

  private handlePointerCancel(ev: PointerEvent): void {
    this.activePointers.delete(ev.pointerId);
    if (this.activePointers.size < 2) {
      this.lastPinchDist = null;
    }
    if (this.dragPointerId === ev.pointerId) {
      this.dragPointerId = null;
    }
    if (this.activePointers.size === 0 && this.app) {
      this.app.canvas.style.cursor = 'grab';
    }
  }

  private handleWheel(ev: WheelEvent): void {
    ev.preventDefault();
    if (!this.app) {
      return;
    }
    const rect = this.app.canvas.getBoundingClientRect();
    const sx = ev.clientX - rect.left;
    const sy = ev.clientY - rect.top;
    const factor = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
    this.zoomAtPoint(this.zoom * factor, sx, sy);
  }
}
