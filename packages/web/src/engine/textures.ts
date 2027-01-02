import { Container, Graphics, Text } from 'pixi.js';
import type {
  AiState,
  CameraRot,
  ContainerKind,
  CoverLevel,
  EdgeDir,
  EdgeFeature,
  EnemyArchetype,
  OperatorRole,
  TileSurface,
  Vec2,
  WeaponClass,
} from '@flatov/sim';
import {
  HIGH_COVER_HEIGHT_PX,
  ISO_TILE_H,
  ISO_TILE_W,
  LOW_COVER_HEIGHT_PX,
  WALL_HEIGHT_PX,
  getCameraEdgeEndpoints,
  getTileDiamondVertices,
  rotateFacingForCamera,
} from './projection';

export const WALL_CUTAWAY_HEIGHT_PX = 10;
export const TILE_SLAB_THICKNESS_PX = 6;
const HALF_W = ISO_TILE_W / 2;
const HALF_H = ISO_TILE_H / 2;

export interface SurfacePalette {
  top: number;
  left: number;
  right: number;
  edge: number;
  accent?: number;
}

export const PALETTE = {
  bg: 0x0b0f14,
  fogUnexplored: 0x070a0e,
  fogShrouded: 0x0b1017,
  gridLine: 0x26313f,
  surfaces: {
    asphalt: { top: 0x28303b, left: 0x1a2029, right: 0x131820, edge: 0x35404f },
    concrete: { top: 0x454f5d, left: 0x2b333d, right: 0x1f262f, edge: 0x5c6878 },
    wood: { top: 0x5e4532, left: 0x3c2b1f, right: 0x2d2017, edge: 0x765840 },
    tile: { top: 0x515d66, left: 0x313a42, right: 0x242b31, edge: 0x677580 },
    grass: { top: 0x2f4332, left: 0x1f2e22, right: 0x18231a, edge: 0x3d5841 },
    dirt: { top: 0x4a3f31, left: 0x322a20, right: 0x251f18, edge: 0x605240 },
    metal: { top: 0x3a4856, left: 0x222c36, right: 0x192028, edge: 0x56697c, accent: 0x1f2933 },
    void: { top: 0x0b0f14, left: 0x0b0f14, right: 0x0b0f14, edge: 0x1c2530 },
  },
  wall: {
    faceLight: 0x536070,
    faceDark: 0x38424f,
    top: 0x728094,
    cutawayTop: 0x8999ae,
    outline: 0x181f28,
  },
  lowCover: {
    top: 0xa68f68,
    face: 0x7d6847,
    faceDark: 0x5d4c33,
    outline: 0x231d14,
  },
  highCover: {
    top: 0x697685,
    face: 0x4a5562,
    faceDark: 0x353e49,
    stripe: 0xd89b3c,
    outline: 0x181e26,
  },
  door: {
    closedFace: 0x5b4a3b,
    closedFrame: 0x9aa6b5,
    lockedFace: 0x78350f,
    lockedFrame: 0xf59e0b,
    lockedBadge: 0xfbbf24,
    handle: 0xe5a93c,
    openFrame: 0x748294,
    breachedWood: 0x8a5838,
    breachedDebris: 0x4c3728,
  },
  window: {
    frame: 0x6b7a8c,
    glass: 0x66c2e6,
  },
  props: {
    crate: 0x7c6244,
    crateTrim: 0x4f3d28,
    medcase: 0xdbe6ef,
    medCross: 0xf85149,
    safe: 0x52606f,
    safeDial: 0xe5a93c,
    intelDesk: 0x5f4a37,
    intelFolder: 0xf5c451,
    corpse: 0x7f4245,
    groundDrop: 0x68b5e8,
    powerOff: 0xff7b24,
    powerOn: 0x3fb950,
    stairUp: 0x7dd3fc,
    stairDown: 0xf5b951,
  },
  roles: {
    pointman: 0x14b8a6,
    rifleman: 0x22d3ee,
    marksman: 0x34d399,
    medic: 0x60a5fa,
  },
  enemies: {
    scav: 0xd97746,
    raider: 0xdc4a38,
    boss: 0xe11d48,
  },
  overlay: {
    selected: 0x58a6ff,
    hover: 0xf8fafc,
    reachable: 0x38bdf8,
    movePath: 0x3fb950,
    movePathWarn: 0xe5a93c,
    losPreview: 0x38bdf8,
    flankPreview: 0xf59e0b,
    losOutOfRange: 0x64748b,
    shotLine: 0xf85149,
    targetReticle: 0xff6b6b,
    overwatch: 0xe5a93c,
    extractOpen: 0x3fb950,
    extractLocked: 0x22d3ee,
    noiseLoud: 0xf85149,
    noiseQuiet: 0x38bdf8,
    noiseAmber: 0xe5a93c,
    coverFull: 0x3fb950,
    coverHalf: 0xe5a93c,
    bleed: 0xf85149,
    fracture: 0xe5a93c,
    blacked: 0x1f2937,
    analgesia: 0xa78bfa,
    hpHigh: 0x3fb950,
    hpMid: 0xe5a93c,
    hpLow: 0xf85149,
    bossCrown: 0xf5c451,
  },
} as const;

export function getSurfacePalette(surface: TileSurface): SurfacePalette {
  return PALETTE.surfaces[surface];
}

export function getRoleColor(role: OperatorRole): number {
  return PALETTE.roles[role];
}

export function getEnemyColor(archetype: EnemyArchetype): number {
  return PALETTE.enemies[archetype];
}

export function drawDashedLine(
  g: Graphics,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  dashLen: number,
  gapLen: number,
  color: number,
  width: number,
  alpha = 1
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.001) {
    return;
  }
  const ux = dx / dist;
  const uy = dy / dist;
  let pos = 0;
  while (pos < dist) {
    const end = Math.min(dist, pos + dashLen);
    g.moveTo(x1 + ux * pos, y1 + uy * pos)
      .lineTo(x1 + ux * end, y1 + uy * end)
      .stroke({ width, color, alpha, cap: 'round' });
    pos += dashLen + gapLen;
  }
}

export function drawDashedDiamond(
  g: Graphics,
  cx: number,
  cy: number,
  inset: number,
  color: number,
  width: number,
  alpha = 1
): void {
  const hw = HALF_W - inset;
  const hh = HALF_H - inset * 0.5;
  const pts: Array<[number, number]> = [
    [cx, cy - hh],
    [cx + hw, cy],
    [cx, cy + hh],
    [cx - hw, cy],
  ];
  for (let i = 0; i < 4; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % 4];
    if (!p1 || !p2) continue;
    drawDashedLine(g, p1[0], p1[1], p2[0], p2[1], 5, 4, color, width, alpha);
  }
}

export function buildTileDiamond(
  g: Graphics,
  surface: TileSurface,
  thickness = TILE_SLAB_THICKNESS_PX,
  ghostOnly = false,
  tileX = 0,
  tileY = 0
): Graphics {
  const pal = getSurfacePalette(surface);
  const diamond = getTileDiamondVertices(0, 0);

  if (ghostOnly) {
    g.poly(diamond).stroke({ width: 1, color: 0x64748b, alpha: 0.45 });
    return g;
  }

  // Left extruded skirt
  g.poly([-HALF_W, 0, 0, HALF_H, 0, HALF_H + thickness, -HALF_W, thickness]).fill({
    color: pal.left,
  });
  // Right extruded skirt
  g.poly([0, HALF_H, HALF_W, 0, HALF_W, thickness, 0, HALF_H + thickness]).fill({
    color: pal.right,
  });

  // Top surface diamond
  g.poly(diamond)
    .fill({ color: pal.top })
    .stroke({ width: 1, color: pal.edge, alpha: 0.65 });

  // Crisp top-left bevel highlight for isometric readability
  g.moveTo(-HALF_W + 1, 0)
    .lineTo(0, -HALF_H + 1)
    .lineTo(HALF_W - 1, 0)
    .stroke({ width: 1, color: 0xe2e8f0, alpha: 0.22 });

  const h = Math.abs((tileX * 73856093) ^ (tileY * 19349663)) % 100;
  const ox = ((h % 11) - 5) * 1.4;
  const oy = (((Math.floor(h / 11)) % 7) - 3) * 1.1;

  // Subtle surface grain / grate / micro-detail
  if (surface === 'metal') {
    for (let i = -2; i <= 2; i += 2) {
      const off = i * 5;
      g.moveTo(-HALF_W * 0.45 + off, off * 0.5)
        .lineTo(HALF_W * 0.45 + off * 0.2, -HALF_H * 0.4 + off * 0.5)
        .stroke({ width: 1, color: pal.accent ?? 0x1e293b, alpha: 0.55 });
    }
    const rivets: Array<[number, number]> = [
      [0, -HALF_H + 4],
      [HALF_W - 9, 0],
      [0, HALF_H - 4],
      [-HALF_W + 9, 0],
    ];
    for (const [rx, ry] of rivets) {
      g.circle(rx, ry, 1.1).fill({ color: 0x94a3b8, alpha: 0.36 });
    }
  } else if (surface === 'wood') {
    g.moveTo(-HALF_W * 0.5, -HALF_H * 0.15)
      .lineTo(HALF_W * 0.35, HALF_H * 0.25)
      .stroke({ width: 1, color: pal.left, alpha: 0.45 });
    g.moveTo(-HALF_W * 0.25, -HALF_H * 0.45)
      .lineTo(HALF_W * 0.55, -HALF_H * 0.05)
      .stroke({ width: 1, color: pal.left, alpha: 0.45 });
  } else if (surface === 'tile') {
    g.moveTo(-HALF_W * 0.5, -HALF_H * 0.5)
      .lineTo(HALF_W * 0.5, HALF_H * 0.5)
      .stroke({ width: 1, color: pal.left, alpha: 0.35 });
    g.moveTo(HALF_W * 0.5, -HALF_H * 0.5)
      .lineTo(-HALF_W * 0.5, HALF_H * 0.5)
      .stroke({ width: 1, color: pal.left, alpha: 0.35 });
  } else if (surface === 'asphalt' && h < 55) {
    g.moveTo(ox - 5, oy - 2)
      .lineTo(ox + 1, oy + 1)
      .lineTo(ox + 6, oy - 1)
      .stroke({ width: 1, color: 0x0f172a, alpha: 0.35 });
    g.circle(ox - 8, oy + 3, 1).fill({ color: 0x64748b, alpha: 0.28 });
    g.circle(ox + 7, oy + 2, 0.9).fill({ color: 0x111827, alpha: 0.35 });
  } else if (surface === 'concrete') {
    if (h % 2 === 0) {
      g.moveTo(-HALF_W * 0.45, HALF_H * 0.25)
        .lineTo(HALF_W * 0.45, -HALF_H * 0.25)
        .stroke({ width: 1, color: pal.left, alpha: 0.28 });
    }
    if (h < 60) {
      g.circle(ox, oy, 1.1).fill({ color: 0x94a3b8, alpha: 0.24 });
      g.circle(ox + 6, oy - 3, 0.9).fill({ color: pal.left, alpha: 0.3 });
    }
  } else if (surface === 'grass') {
    const tufts: Array<[number, number, number]> = [
      [ox - 4, oy + 1, 0x4b6e4e],
      [ox + 5, oy - 2, 0x223325],
      [-ox * 0.6, -oy * 0.6, 0x4b6e4e],
    ];
    for (const [tx, ty, col] of tufts) {
      g.moveTo(tx, ty + 2)
        .lineTo(tx - 1.5, ty - 2)
        .moveTo(tx, ty + 2)
        .lineTo(tx + 1.8, ty - 1.5)
        .stroke({ width: 1, color: col, alpha: 0.38 });
    }
  } else if (surface === 'dirt') {
    g.circle(ox - 5, oy + 1, 1.2).fill({ color: 0x6b5a45, alpha: 0.36 });
    g.circle(ox + 4, oy - 2, 1.0).fill({ color: 0x2f261d, alpha: 0.36 });
    if (h < 50) {
      g.circle(-ox * 0.5, oy + 3, 0.9).fill({ color: 0x6b5a45, alpha: 0.28 });
    }
  }

  return g;
}

/**
 * Draws a beveled isometric edge feature (`wall`, `low_cover`, `high_cover`, `window`, doors).
 */
export function drawEdgeFeature(
  g: Graphics,
  camDir: EdgeDir,
  feature: EdgeFeature,
  cutaway: boolean
): void {
  if (feature === 'open') {
    return;
  }

  const { x1, y1, x2, y2 } = getCameraEdgeEndpoints(camDir);
  const isRightFacing = camDir === 'E' || camDir === 'N';
  const faceColor = isRightFacing ? PALETTE.wall.faceDark : PALETTE.wall.faceLight;
  const bevelX = camDir === 'N' || camDir === 'S' ? -2.2 : 2.2;
  const bevelY = camDir === 'N' || camDir === 'S' ? -1.1 : -1.1;

  if (feature === 'wall') {
    const h = cutaway ? WALL_CUTAWAY_HEIGHT_PX : WALL_HEIGHT_PX;
    g.poly([x1, y1, x2, y2, x2, y2 - h, x1, y1 - h])
      .fill({ color: faceColor, alpha: cutaway ? 0.92 : 1 })
      .stroke({ width: 1, color: PALETTE.wall.outline, alpha: 0.85 });

    // Beveled top cap
    g.poly([
      x1,
      y1 - h,
      x2,
      y2 - h,
      x2 + bevelX,
      y2 - h + bevelY,
      x1 + bevelX,
      y1 - h + bevelY,
    ])
      .fill({ color: cutaway ? PALETTE.wall.cutawayTop : PALETTE.wall.top })
      .stroke({ width: 1, color: PALETTE.wall.outline, alpha: 0.6 });
    return;
  }

  if (feature === 'low_cover') {
    const h = LOW_COVER_HEIGHT_PX;
    const tx1 = x1 + (x2 - x1) * 0.1;
    const ty1 = y1 + (y2 - y1) * 0.1;
    const tx2 = x1 + (x2 - x1) * 0.9;
    const ty2 = y1 + (y2 - y1) * 0.9;
    g.poly([tx1, ty1, tx2, ty2, tx2, ty2 - h, tx1, ty1 - h])
      .fill({ color: isRightFacing ? PALETTE.lowCover.faceDark : PALETTE.lowCover.face })
      .stroke({ width: 1, color: PALETTE.lowCover.outline });
    // Sandbag top ridge
    g.poly([
      tx1,
      ty1 - h,
      tx2,
      ty2 - h,
      tx2 + bevelX * 1.4,
      ty2 - h + bevelY * 1.4,
      tx1 + bevelX * 1.4,
      ty1 - h + bevelY * 1.4,
    ])
      .fill({ color: PALETTE.lowCover.top })
      .stroke({ width: 1, color: PALETTE.lowCover.outline, alpha: 0.8 });
    // Seam line between sandbags
    const mx = (tx1 + tx2) * 0.5;
    const my = (ty1 + ty2) * 0.5;
    g.moveTo(mx, my)
      .lineTo(mx, my - h)
      .stroke({ width: 1, color: PALETTE.lowCover.outline, alpha: 0.65 });
    return;
  }

  if (feature === 'high_cover') {
    const h = cutaway ? Math.min(LOW_COVER_HEIGHT_PX, HIGH_COVER_HEIGHT_PX) : HIGH_COVER_HEIGHT_PX;
    const tx1 = x1 + (x2 - x1) * 0.08;
    const ty1 = y1 + (y2 - y1) * 0.08;
    const tx2 = x1 + (x2 - x1) * 0.92;
    const ty2 = y1 + (y2 - y1) * 0.92;
    g.poly([tx1, ty1, tx2, ty2, tx2, ty2 - h, tx1, ty1 - h])
      .fill({ color: isRightFacing ? PALETTE.highCover.faceDark : PALETTE.highCover.face })
      .stroke({ width: 1, color: PALETTE.highCover.outline });
    // Top cap
    g.poly([
      tx1,
      ty1 - h,
      tx2,
      ty2 - h,
      tx2 + bevelX * 1.5,
      ty2 - h + bevelY * 1.5,
      tx1 + bevelX * 1.5,
      ty1 - h + bevelY * 1.5,
    ])
      .fill({ color: PALETTE.highCover.top })
      .stroke({ width: 1, color: PALETTE.highCover.outline, alpha: 0.85 });
    // Amber hazard stripe along midpoint
    const sLow = h * 0.42;
    const sHigh = h * 0.56;
    g.poly([tx1, ty1 - sLow, tx2, ty2 - sLow, tx2, ty2 - sHigh, tx1, ty1 - sHigh]).fill({
      color: PALETTE.highCover.stripe,
      alpha: 0.72,
    });
    return;
  }

  if (feature === 'window') {
    const sillH = cutaway ? WALL_CUTAWAY_HEIGHT_PX : 14;
    const totalH = cutaway ? WALL_CUTAWAY_HEIGHT_PX + 2 : WALL_HEIGHT_PX;
    // Lower wall sill
    g.poly([x1, y1, x2, y2, x2, y2 - sillH, x1, y1 - sillH])
      .fill({ color: faceColor })
      .stroke({ width: 1, color: PALETTE.wall.outline });

    if (!cutaway) {
      // Top lintel
      const lintelLow = totalH - 6;
      g.poly([x1, y1 - lintelLow, x2, y2 - lintelLow, x2, y2 - totalH, x1, y1 - totalH])
        .fill({ color: faceColor })
        .stroke({ width: 1, color: PALETTE.wall.outline });
      // Glass pane
      g.poly([x1, y1 - sillH, x2, y2 - sillH, x2, y2 - lintelLow, x1, y1 - lintelLow])
        .fill({ color: PALETTE.window.glass, alpha: 0.24 })
        .stroke({ width: 1.5, color: PALETTE.window.frame, alpha: 0.9 });
      // Center mullion
      const mx = (x1 + x2) * 0.5;
      const my = (y1 + y2) * 0.5;
      g.moveTo(mx, my - sillH)
        .lineTo(mx, my - lintelLow)
        .stroke({ width: 1.2, color: PALETTE.window.frame });
    } else {
      g.moveTo(x1, y1 - sillH - 1)
        .lineTo(x2, y2 - sillH - 1)
        .stroke({ width: 2, color: PALETTE.window.glass, alpha: 0.55 });
    }
    return;
  }

  if (feature === 'door_closed' || feature === 'door_locked') {
    const isLocked = feature === 'door_locked';
    const h = cutaway ? WALL_CUTAWAY_HEIGHT_PX : WALL_HEIGHT_PX;
    // Side frame pillars
    const p1x = x1 + (x2 - x1) * 0.2;
    const p1y = y1 + (y2 - y1) * 0.2;
    const p2x = x1 + (x2 - x1) * 0.8;
    const p2y = y1 + (y2 - y1) * 0.8;

    g.poly([x1, y1, p1x, p1y, p1x, p1y - h, x1, y1 - h]).fill({ color: faceColor });
    g.poly([p2x, p2y, x2, y2, x2, y2 - h, p2x, p2y - h]).fill({ color: faceColor });

    // Closed / locked door panel
    const doorH = cutaway ? WALL_CUTAWAY_HEIGHT_PX : WALL_HEIGHT_PX - 6;
    g.poly([p1x, p1y, p2x, p2y, p2x, p2y - doorH, p1x, p1y - doorH])
      .fill({ color: isLocked ? PALETTE.door.lockedFace : PALETTE.door.closedFace })
      .stroke({ width: isLocked ? 2 : 1.5, color: isLocked ? PALETTE.door.lockedFrame : PALETTE.door.closedFrame });

    if (isLocked) {
      // Gold padlock emblem centered on the bulkhead door
      const lx = (p1x + p2x) * 0.5;
      const ly = (p1y + p2y) * 0.5 - Math.min(doorH * 0.5, 16);
      g.circle(lx, ly, 4.2).fill({ color: PALETTE.door.lockedBadge }).stroke({ width: 1.2, color: 0x1c1917 });
      g.circle(lx, ly, 1.4).fill({ color: 0x1c1917 });
    } else {
      // Door handle highlight
      const hx = p1x + (p2x - p1x) * 0.78;
      const hy = p1y + (p2y - p1y) * 0.78 - Math.min(doorH * 0.5, 16);
      g.circle(hx, hy, 2).fill({ color: PALETTE.door.handle });
    }

    if (!cutaway) {
      g.poly([p1x, p1y - doorH, p2x, p2y - doorH, p2x, p2y - h, p1x, p1y - h])
        .fill({ color: faceColor })
        .stroke({ width: 1, color: PALETTE.wall.outline });
    }
    return;
  }

  if (feature === 'door_open') {
    const h = cutaway ? WALL_CUTAWAY_HEIGHT_PX : WALL_HEIGHT_PX;
    const p1x = x1 + (x2 - x1) * 0.2;
    const p1y = y1 + (y2 - y1) * 0.2;
    const p2x = x1 + (x2 - x1) * 0.8;
    const p2y = y1 + (y2 - y1) * 0.8;

    g.poly([x1, y1, p1x, p1y, p1x, p1y - h, x1, y1 - h])
      .fill({ color: faceColor })
      .stroke({ width: 1, color: PALETTE.wall.outline });
    g.poly([p2x, p2y, x2, y2, x2, y2 - h, p2x, p2y - h])
      .fill({ color: faceColor })
      .stroke({ width: 1, color: PALETTE.wall.outline });

    if (!cutaway) {
      g.poly([p1x, p1y - (h - 7), p2x, p2y - (h - 7), p2x, p2y - h, p1x, p1y - h])
        .fill({ color: faceColor })
        .stroke({ width: 1, color: PALETTE.wall.outline });
    }
    // Threshold strip
    g.moveTo(p1x, p1y)
      .lineTo(p2x, p2y)
      .stroke({ width: 2, color: PALETTE.door.openFrame, alpha: 0.7 });
    return;
  }

  if (feature === 'door_breached') {
    const h = cutaway ? WALL_CUTAWAY_HEIGHT_PX : WALL_HEIGHT_PX;
    const p1x = x1 + (x2 - x1) * 0.2;
    const p1y = y1 + (y2 - y1) * 0.2;
    const p2x = x1 + (x2 - x1) * 0.8;
    const p2y = y1 + (y2 - y1) * 0.8;

    g.poly([x1, y1, p1x, p1y, p1x, p1y - h, x1, y1 - h]).fill({ color: faceColor });
    g.poly([p2x, p2y, x2, y2, x2, y2 - h, p2x, p2y - h]).fill({ color: faceColor });
    // Jagged splintered threshold
    g.poly([p1x, p1y, p1x + 5, p1y - 4, p1x + 9, p1y + 1, p2x - 4, p2y + 2, p2x, p2y]).fill({
      color: PALETTE.door.breachedWood,
      alpha: 0.9,
    });
    g.circle((p1x + p2x) * 0.5, (p1y + p2y) * 0.5 + 1, 2.5).fill({
      color: PALETTE.door.breachedDebris,
    });
  }
}

export function drawStairMarker(g: Graphics, goingUp: boolean): void {
  const color = goingUp ? PALETTE.props.stairUp : PALETTE.props.stairDown;
  const dir = goingUp ? -1 : 1;
  // Two crisp stacked chevrons
  for (let i = 0; i < 2; i++) {
    const cy = (i - 0.5) * 6 * dir;
    g.moveTo(-8, cy + 3 * dir)
      .lineTo(0, cy - 3 * dir)
      .lineTo(8, cy + 3 * dir)
      .stroke({ width: 2.2, color, alpha: 0.9, cap: 'round', join: 'round' });
  }
}

export function drawContainerProp(
  g: Graphics,
  kind: ContainerKind,
  searched: boolean,
  hasContractIntel = false
): void {
  const alpha = searched ? 0.65 : 1;
  if (kind === 'crate') {
    g.poly([-10, 2, 0, 7, 10, 2, 10, -8, 0, -3, -10, -8])
      .fill({ color: PALETTE.props.crate, alpha })
      .stroke({ width: 1, color: PALETTE.props.crateTrim });
    g.poly([0, -13, 10, -8, 0, -3, -10, -8])
      .fill({ color: 0x9b7c56, alpha })
      .stroke({ width: 1, color: PALETTE.props.crateTrim });
    return;
  }

  if (kind === 'medcase') {
    g.poly([-9, 2, 0, 6, 9, 2, 9, -5, 0, -1, -9, -5])
      .fill({ color: PALETTE.props.medcase, alpha })
      .stroke({ width: 1, color: 0x334155 });
    g.poly([0, -9, 9, -5, 0, -1, -9, -5])
      .fill({ color: 0xf1f5f9, alpha })
      .stroke({ width: 1, color: 0x334155 });
    // Red cross
    g.moveTo(-3, -5).lineTo(3, -5).stroke({ width: 2, color: PALETTE.props.medCross });
    g.moveTo(0, -7).lineTo(0, -3).stroke({ width: 2, color: PALETTE.props.medCross });
    return;
  }

  if (kind === 'safe') {
    g.poly([-9, 2, 0, 6, 9, 2, 9, -11, 0, -7, -9, -11])
      .fill({ color: PALETTE.props.safe, alpha })
      .stroke({ width: 1.2, color: 0x1e293b });
    g.poly([0, -15, 9, -11, 0, -7, -9, -11])
      .fill({ color: 0x718296, alpha })
      .stroke({ width: 1, color: 0x1e293b });
    g.circle(4, -2, 2.2).fill({ color: PALETTE.props.safeDial });
    return;
  }

  if (kind === 'intel_desk') {
    // Desk block
    g.poly([-12, 2, 0, 8, 12, 2, 12, -5, 0, 1, -12, -5])
      .fill({ color: PALETTE.props.intelDesk, alpha })
      .stroke({ width: 1, color: 0x261c14 });
    g.poly([0, -11, 12, -5, 0, 1, -12, -5])
      .fill({ color: 0x7d624a, alpha })
      .stroke({ width: 1, color: 0x261c14 });
    // Glowing yellow intel folder on desk if not searched / contract item present
    if (!searched || hasContractIntel) {
      g.poly([-4, -6, 3, -9, 7, -6, 0, -3])
        .fill({ color: PALETTE.props.intelFolder })
        .stroke({ width: 1, color: 0x92400e });
    }
    return;
  }

  if (kind === 'corpse') {
    g.ellipse(0, 1, 11, 5).fill({ color: PALETTE.props.corpse, alpha: 0.72 });
    g.circle(-5, -1, 3.2).fill({ color: 0x3b2d2d, alpha: 0.85 });
    g.moveTo(-2, -1).lineTo(7, 2).stroke({ width: 2.5, color: 0x523738, alpha: 0.85 });
    return;
  }

  // ground_drop
  g.roundRect(-6, -3, 12, 7, 2)
    .fill({ color: PALETTE.props.groundDrop, alpha: 0.9 })
    .stroke({ width: 1, color: 0x0f172a });
}

export function drawPowerSwitchProp(g: Graphics, activated: boolean): void {
  const glow = activated ? PALETTE.props.powerOn : PALETTE.props.powerOff;
  // Base pedestal
  g.poly([-8, 2, 0, 6, 8, 2, 8, -14, 0, -10, -8, -14])
    .fill({ color: 0x334155 })
    .stroke({ width: 1.2, color: 0x0f172a });
  g.poly([0, -18, 8, -14, 0, -10, -8, -14])
    .fill({ color: 0x475569 })
    .stroke({ width: 1, color: 0x0f172a });
  // Indicator beacon
  g.circle(0, -14, 4).fill({ color: glow, alpha: 0.95 });
  g.circle(0, -14, 7).fill({ color: glow, alpha: 0.25 });
  // Bolt / bar
  g.moveTo(-2, -6).lineTo(3, -1).stroke({ width: 2, color: glow });
}

export function drawCoverShield(
  g: Graphics,
  cx: number,
  cy: number,
  level: CoverLevel
): void {
  if (level === 'NONE') {
    return;
  }
  const color = level === 'FULL' ? PALETTE.overlay.coverFull : PALETTE.overlay.coverHalf;
  const pts = [cx, cy - 6, cx + 5, cy - 3.5, cx + 4, cy + 2.5, cx, cy + 6, cx - 4, cy + 2.5, cx - 5, cy - 3.5];
  g.poly(pts)
    .fill({ color: 0x0b1017, alpha: 0.85 })
    .stroke({ width: 1.5, color });
  if (level === 'FULL') {
    g.poly([cx, cy - 4, cx + 3.2, cy - 2.2, cx + 2.5, cy + 1.8, cx, cy + 4, cx - 2.5, cy + 1.8, cx - 3.2, cy - 2.2]).fill({
      color,
    });
  } else {
    g.poly([cx, cy - 4, cx, cy + 4, cx - 2.5, cy + 1.8, cx - 3.2, cy - 2.2]).fill({ color });
  }
}

export interface UnitTokenOptions {
  isOperator: boolean;
  role?: OperatorRole;
  archetype?: EnemyArchetype;
  isBoss?: boolean;
  aiState?: AiState;
  isSelected: boolean;
  isTargeted: boolean;
  hpRatio: number;
  facing: Vec2;
  cameraRot: CameraRot;
  hasBleeding: boolean;
  hasFracture: boolean;
  hasBlacked: boolean;
  hasAnalgesia: boolean;
  isSuppressed?: boolean;
  overwatchActive: boolean;
  badgeText: string;
  hasArmor?: boolean;
  hasHelmet?: boolean;
  hasBackpack?: boolean;
  weaponClass?: WeaponClass;
}

export function buildUnitToken(g: Graphics, opts: UnitTokenOptions): Container {
  const color = opts.isOperator
    ? getRoleColor(opts.role ?? 'rifleman')
    : getEnemyColor(opts.archetype ?? 'scav');
  const aiState = !opts.isOperator ? (opts.aiState ?? 'PATROL') : undefined;

  // Ground shadow
  g.ellipse(0, 1, 13, 6.5).fill({ color: 0x000000, alpha: 0.45 });

  // Selection / target halo
  if (opts.isSelected) {
    g.ellipse(0, 1, 16, 8.5).stroke({ width: 2.2, color: PALETTE.overlay.selected, alpha: 0.95 });
  } else if (opts.isTargeted) {
    g.ellipse(0, 1, 16, 8.5).stroke({ width: 2.2, color: PALETTE.overlay.targetReticle, alpha: 0.95 });
  }

  // Overwatch ring pulse base
  if (opts.overwatchActive) {
    g.ellipse(0, 1, 18, 9.5).stroke({ width: 1.5, color: PALETTE.overlay.overwatch, alpha: 0.75 });
  }

  // Upgraded facing direction chevron in camera space
  const { rdx, rdy } = rotateFacingForCamera(opts.facing.x, opts.facing.y, opts.cameraRot);
  const fScreenX = rdx - rdy;
  const fScreenY = (rdx + rdy) * 0.5;
  const fLen = Math.hypot(fScreenX, fScreenY);
  const ux = fLen > 0.01 ? fScreenX / fLen : 1;
  const uy = fLen > 0.01 ? fScreenY / fLen : 0;

  if (fLen > 0.01) {
    const facingColor = opts.overwatchActive
      ? PALETTE.overlay.overwatch
      : !opts.isOperator
        ? aiState === 'COMBAT'
          ? 0xef4444
          : aiState === 'INVESTIGATING'
            ? 0xf59e0b
            : 0x2dd4bf
        : color;
    const tipX = ux * 24;
    const tipY = 1 + uy * 14;
    const baseDist = 12;
    const perpX = -uy * 5.5;
    const perpY = ux * 3.1;
    g.poly([
      tipX,
      tipY,
      ux * baseDist + perpX,
      1 + uy * (baseDist * 0.6) + perpY,
      ux * (baseDist + 2.5),
      1 + uy * ((baseDist + 2.5) * 0.6),
      ux * baseDist - perpX,
      1 + uy * (baseDist * 0.6) - perpY,
    ])
      .fill({ color: facingColor, alpha: 0.95 })
      .stroke({ width: 1.2, color: 0x0b0f14, alpha: 0.95 });
  }

  const bodyH = opts.isBoss ? 25 : 21;

  // Rear backpack peeking opposite the facing vector
  if (opts.hasBackpack) {
    const bx = -ux * 7;
    const by = -bodyH + 10 - uy * 3;
    g.roundRect(bx - 5, by - 5.5, 10, 11, 2.5)
      .fill({ color: 0x334155 })
      .stroke({ width: 1.1, color: 0x0b0f14 });
    g.moveTo(bx - 3, by - 1)
      .lineTo(bx + 3, by - 1)
      .stroke({ width: 1, color: 0x64748b, alpha: 0.85 });
  }

  // Tactical boots stance at base of body capsule
  g.roundRect(-6.5, -3.5, 5, 4.5, 1.5)
    .fill({ color: 0x0f172a })
    .stroke({ width: 0.9, color: 0x334155 });
  g.roundRect(1.5, -3.5, 5, 4.5, 1.5)
    .fill({ color: 0x0f172a })
    .stroke({ width: 0.9, color: 0x334155 });

  // Body capsule silhouette
  g.roundRect(-8, -bodyH, 16, bodyH - 1.5, 5)
    .fill({ color: 0x161d26 })
    .stroke({ width: 1.5, color });

  // Armored shoulder pads & plate carrier accent
  if (opts.hasArmor || opts.isBoss) {
    g.roundRect(-9.5, -bodyH + 4, 19, 6, 2.5)
      .fill({ color: opts.isBoss ? 0x3b1a23 : 0x263342 })
      .stroke({ width: 1.2, color: opts.isBoss ? PALETTE.overlay.bossCrown : color });
  }

  // Vest / chest plate accent
  g.roundRect(-6.5, -bodyH + 7, 13, 10, 2).fill({ color, alpha: 0.82 });
  if (opts.hasArmor || opts.isBoss) {
    g.moveTo(-4.5, -bodyH + 11.5)
      .lineTo(4.5, -bodyH + 11.5)
      .stroke({ width: 1.4, color: 0xe2e8f0, alpha: 0.55 });
  }

  // Head / helmet circle
  const headY = -bodyH - 4;
  const headR = opts.isBoss ? 6.2 : 5.4;
  g.circle(0, headY, headR)
    .fill({ color: opts.isBoss ? 0x261219 : 0x24303e })
    .stroke({ width: 1.6, color: opts.isBoss ? PALETTE.overlay.bossCrown : color });

  // Tactical helmet dome & visor glint facing direction
  if (opts.hasHelmet || opts.isBoss) {
    g.poly([
      -headR - 0.8,
      headY - 1,
      -headR + 0.5,
      headY - headR - 0.8,
      headR - 0.5,
      headY - headR - 0.8,
      headR + 0.8,
      headY - 1,
    ])
      .fill({ color: opts.isBoss ? 0x451822 : 0x334155 })
      .stroke({ width: 1.1, color: opts.isBoss ? PALETTE.overlay.bossCrown : color });
    const vx = ux * 3.2;
    const vy = headY + 0.5 + uy * 1.4;
    g.ellipse(vx, vy, 2.5, 1.3).fill({ color: opts.isBoss ? 0xfbbf24 : 0x7dd3fc, alpha: 0.82 });
  }

  // True 2D directional weapon barrel aligned with facing vector & weapon class
  const wClass = opts.weaponClass ?? 'ar';
  const barrelLen = wClass === 'dmr' ? 19 : wClass === 'smg' ? 12 : wClass === 'shotgun' ? 15.5 : 15.5;
  const barrelOuterW = wClass === 'shotgun' ? 3.4 : 2.8;
  const barrelInnerW = wClass === 'shotgun' ? 1.9 : 1.5;
  const wStartX = ux * 3;
  const wStartY = -bodyH + 10 + uy * 1.5;
  const wEndX = ux * barrelLen;
  const wEndY = -bodyH + 10 + uy * (barrelLen * 0.5);
  g.moveTo(wStartX, wStartY)
    .lineTo(wEndX, wEndY)
    .stroke({ width: barrelOuterW, color: 0x0f172a, cap: 'round' });
  g.moveTo(wStartX, wStartY)
    .lineTo(wEndX * 0.95, wEndY + (wStartY - wEndY) * 0.05)
    .stroke({ width: barrelInnerW, color: 0xe2e8f0, cap: 'round' });
  if (wClass === 'dmr') {
    const ox = (wStartX + wEndX) * 0.48;
    const oy = (wStartY + wEndY) * 0.48 - 1.8;
    g.circle(ox, oy, 1.7)
      .fill({ color: 0x0f172a })
      .stroke({ width: 0.9, color: 0x38bdf8 });
  }

  // Boss chevron crown
  if (opts.isBoss) {
    g.poly([-4, -bodyH - 12, 0, -bodyH - 16, 4, -bodyH - 12, 2, -bodyH - 11, 0, -bodyH - 13, -2, -bodyH - 11]).fill({
      color: PALETTE.overlay.bossCrown,
    });
  }

  // HP bar above head
  const barW = 24;
  const barY = opts.isBoss ? -bodyH - 22 : -bodyH - 15;
  const clampedHp = Math.max(0, Math.min(1, opts.hpRatio));
  const hpColor =
    clampedHp > 0.6 ? PALETTE.overlay.hpHigh : clampedHp > 0.3 ? PALETTE.overlay.hpMid : PALETTE.overlay.hpLow;
  g.roundRect(-barW / 2, barY, barW, 4, 1.5).fill({ color: 0x0b0f14, alpha: 0.9 });
  if (clampedHp > 0) {
    g.roundRect(-barW / 2 + 0.5, barY + 0.5, (barW - 1) * clampedHp, 3, 1).fill({ color: hpColor });
  }

  // Compact status dots beside HP bar
  const statusDots: number[] = [];
  if (opts.hasBleeding) statusDots.push(PALETTE.overlay.bleed);
  if (opts.hasFracture) statusDots.push(PALETTE.overlay.fracture);
  if (opts.hasBlacked) statusDots.push(0x94a3b8);
  if (opts.hasAnalgesia) statusDots.push(PALETTE.overlay.analgesia);
  if (opts.isSuppressed) statusDots.push(0x38bdf8);

  for (let i = 0; i < statusDots.length; i++) {
    const dotColor = statusDots[i];
    if (dotColor === undefined) continue;
    g.circle(barW / 2 + 4 + i * 5.5, barY + 2, 2.2)
      .fill({ color: dotColor })
      .stroke({ width: 0.8, color: 0x0b0f14 });
  }

  const labelGroup = new Container();

  const label = new Text({
    text: opts.badgeText,
    style: {
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: 9,
      fontWeight: '700',
      fill: color,
    },
  });
  label.anchor.set(0.5, 1);
  label.position.set(0, barY - 1);
  labelGroup.addChild(label);

  // Enemy alert status marker above badge (! combat, ? investigating, teal dot patrol)
  if (!opts.isOperator && aiState) {
    const markerY = barY - 21;
    if (aiState === 'COMBAT') {
      g.circle(0, markerY, 10.5).fill({ color: 0xef4444, alpha: 0.25 });
      g.circle(0, markerY, 7.5)
        .fill({ color: 0xef4444 })
        .stroke({ width: 1.4, color: 0x0b0f14 });
      const bang = new Text({
        text: '!',
        style: {
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: 11,
          fontWeight: '900',
          fill: 0xffffff,
        },
      });
      bang.anchor.set(0.5, 0.5);
      bang.position.set(0, markerY + 0.5);
      labelGroup.addChild(bang);
    } else if (aiState === 'INVESTIGATING') {
      g.circle(0, markerY, 10.5).fill({ color: 0xf59e0b, alpha: 0.22 });
      g.circle(0, markerY, 7.5)
        .fill({ color: 0xf59e0b })
        .stroke({ width: 1.4, color: 0x0b0f14 });
      const qmark = new Text({
        text: '?',
        style: {
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          fontSize: 11,
          fontWeight: '900',
          fill: 0x0b0f14,
        },
      });
      qmark.anchor.set(0.5, 0.5);
      qmark.position.set(0, markerY + 0.5);
      labelGroup.addChild(qmark);
    } else {
      g.circle(0, markerY, 6)
        .fill({ color: 0x0f172a, alpha: 0.92 })
        .stroke({ width: 1.6, color: 0x2dd4bf });
      g.circle(0, markerY, 2.2).fill({ color: 0x2dd4bf });
    }
  }

  return labelGroup;
}
