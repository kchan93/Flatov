import { Texture } from 'pixi.js';
import type {
  EnemyArchetype,
  OperatorRole,
  RaidZoneId,
  TileSurface,
  WeaponClass,
} from '@flatov/sim';

export const TILE_TEX_W = 136;
export const TILE_TEX_H = 84;
export const TILE_TEX_ANCHOR_X = 68 / TILE_TEX_W;
export const TILE_TEX_ANCHOR_Y = 36 / TILE_TEX_H;

export const UNIT_TEX_W = 112;
export const UNIT_TEX_H = 128;
export const UNIT_TEX_ANCHOR_X = 0.5;
export const UNIT_TEX_ANCHOR_Y = 102 / UNIT_TEX_H;

export interface UnitSpriteSpec {
  isOperator: boolean;
  role?: OperatorRole;
  archetype?: EnemyArchetype;
  isBoss: boolean;
  facingIndex8: number; // 0..7 quantized camera-space angle (0 = +X right)
  hasArmor: boolean;
  hasHelmet: boolean;
  hasBackpack: boolean;
  weaponClass: WeaponClass;
}

export function hashCoords(a: number, b: number, c: number): number {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

const ROLE_ARMBAND: Record<OperatorRole, string> = {
  pointman: '#14b8a6',
  rifleman: '#22d3ee',
  marksman: '#34d399',
  medic: '#60a5fa',
};

const ROLE_UNIFORM: Record<OperatorRole, { shirt: string; pants: string; vest: string; helmet: string; pack: string }> = {
  pointman: { shirt: '#3f4739', pants: '#343a31', vest: '#504b3d', helmet: '#3c4237', pack: '#4b4536' },
  rifleman: { shirt: '#3e4447', pants: '#353a34', vest: '#534c3a', helmet: '#424743', pack: '#494e3f' },
  marksman: { shirt: '#364436', pants: '#2f382f', vest: '#494a38', helmet: '#364133', pack: '#3e4637' },
  medic: { shirt: '#3c454e', pants: '#34393e', vest: '#4c4f44', helmet: '#3b4248', pack: '#4c453a' },
};

function traceIsoDiamond(ctx: CanvasRenderingContext2D, cx: number, cy: number, hw: number, hh: number): void {
  ctx.beginPath();
  ctx.moveTo(cx, cy - hh);
  ctx.lineTo(cx + hw, cy);
  ctx.lineTo(cx, cy + hh);
  ctx.lineTo(cx - hw, cy);
  ctx.closePath();
}

function paintTileSlabAndTop(
  ctx: CanvasRenderingContext2D,
  surface: TileSurface,
  variant: number,
  zoneId: RaidZoneId
): void {
  const cx = 68;
  const cy = 36;
  const hw = 64;
  const hh = 32;
  const slab = 12;
  const rng = mulberry32(hashCoords(surface.length * 13 + variant, variant * 97, zoneId.length * 31));

  if (surface === 'void') {
    traceIsoDiamond(ctx, cx, cy, hw, hh);
    ctx.fillStyle = '#090b0e';
    ctx.fill();
    ctx.strokeStyle = 'rgba(32, 40, 48, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
    return;
  }

  // Base surface palette (authentic muted Eastern-European Tarkov tones)
  let topBase = '#34383b';
  let leftSlab = '#1c1f22';
  let rightSlab = '#14171a';
  let edgeStroke = 'rgba(85, 92, 98, 0.38)';

  switch (surface) {
    case 'asphalt':
      topBase = '#2d3033';
      leftSlab = '#181a1d';
      rightSlab = '#111315';
      edgeStroke = 'rgba(72, 78, 84, 0.42)';
      break;
    case 'concrete':
      topBase = '#545854';
      leftSlab = '#313532';
      rightSlab = '#232624';
      edgeStroke = 'rgba(110, 114, 108, 0.42)';
      break;
    case 'wood':
      topBase = '#574230';
      leftSlab = '#33261b';
      rightSlab = '#261c14';
      edgeStroke = 'rgba(122, 94, 68, 0.38)';
      break;
    case 'tile':
      topBase = '#636c6a';
      leftSlab = '#363d3c';
      rightSlab = '#272d2c';
      edgeStroke = 'rgba(128, 138, 135, 0.4)';
      break;
    case 'grass':
      topBase = '#3a4730';
      leftSlab = '#242b1d';
      rightSlab = '#1a2015';
      edgeStroke = 'rgba(82, 98, 66, 0.36)';
      break;
    case 'dirt':
      topBase = '#4b3f30';
      leftSlab = '#2d251c';
      rightSlab = '#211b14';
      edgeStroke = 'rgba(104, 88, 68, 0.36)';
      break;
    case 'metal':
      topBase = '#3e4750';
      leftSlab = '#22282e';
      rightSlab = '#181d22';
      edgeStroke = 'rgba(102, 118, 132, 0.45)';
      break;
  }

  // Left extruded slab skirt
  ctx.beginPath();
  ctx.moveTo(cx - hw, cy);
  ctx.lineTo(cx, cy + hh);
  ctx.lineTo(cx, cy + hh + slab);
  ctx.lineTo(cx - hw, cy + slab);
  ctx.closePath();
  ctx.fillStyle = leftSlab;
  ctx.fill();

  // Right extruded slab skirt
  ctx.beginPath();
  ctx.moveTo(cx, cy + hh);
  ctx.lineTo(cx + hw, cy);
  ctx.lineTo(cx + hw, cy + slab);
  ctx.lineTo(cx, cy + hh + slab);
  ctx.closePath();
  ctx.fillStyle = rightSlab;
  ctx.fill();

  // Subtle slab vertical grit
  for (let i = 0; i < 16; i++) {
    const t = rng();
    const isLeft = i % 2 === 0;
    const gx = isLeft ? cx - hw + t * hw : cx + t * hw;
    const gy = isLeft ? cy + t * hh : cy + hh - t * hh;
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.16)';
    ctx.fillRect(gx, gy + rng() * (slab - 3), 2 + rng() * 3, 2);
  }

  // Clip to top diamond for weathered material painting
  ctx.save();
  traceIsoDiamond(ctx, cx, cy, hw, hh);
  ctx.clip();

  // Subtle directional gradient across top face (brighter NW -> darker SE)
  const grad = ctx.createLinearGradient(cx - hw * 0.6, cy - hh, cx + hw * 0.6, cy + hh);
  grad.addColorStop(0, topBase);
  grad.addColorStop(1, '#202427');
  ctx.fillStyle = topBase;
  ctx.fillRect(0, 0, TILE_TEX_W, TILE_TEX_H);
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, TILE_TEX_W, TILE_TEX_H);
  ctx.globalAlpha = 1;

  if (surface === 'asphalt') {
    // Damp oil-sheen patches
    for (let i = 0; i < 3; i++) {
      const px = cx + (rng() - 0.5) * 86;
      const py = cy + (rng() - 0.5) * 40;
      const rad = 12 + rng() * 18;
      const rg = ctx.createRadialGradient(px, py, 1, px, py, rad);
      rg.addColorStop(0, rng() > 0.5 ? 'rgba(18, 22, 26, 0.32)' : 'rgba(72, 76, 80, 0.16)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.ellipse(px, py, rad, rad * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Fine tarmac aggregate noise
    for (let i = 0; i < 240; i++) {
      const px = cx + (rng() - 0.5) * 124;
      const py = cy + (rng() - 0.5) * 62;
      const light = rng();
      ctx.fillStyle =
        light > 0.68
          ? 'rgba(130, 136, 140, 0.16)'
          : light > 0.3
            ? 'rgba(18, 20, 22, 0.22)'
            : 'rgba(92, 86, 76, 0.12)';
      ctx.fillRect(px, py, rng() > 0.8 ? 2 : 1.2, 1.2);
    }
    // Jagged tar crack
    if (variant < 3) {
      ctx.beginPath();
      let kx = cx + (rng() - 0.5) * 44;
      let ky = cy + (rng() - 0.5) * 20;
      ctx.moveTo(kx, ky);
      for (let s = 0; s < 5; s++) {
        kx += (rng() - 0.4) * 14;
        ky += (rng() - 0.5) * 8;
        ctx.lineTo(kx, ky);
      }
      ctx.strokeStyle = 'rgba(12, 14, 16, 0.62)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(110, 114, 116, 0.16)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
  } else if (surface === 'concrete') {
    // Mottled water stains & grime
    for (let i = 0; i < 4; i++) {
      const px = cx + (rng() - 0.5) * 84;
      const py = cy + (rng() - 0.5) * 40;
      const rad = 14 + rng() * 20;
      const rg = ctx.createRadialGradient(px, py, 2, px, py, rad);
      rg.addColorStop(0, i % 2 === 0 ? 'rgba(34, 36, 33, 0.28)' : 'rgba(122, 126, 118, 0.14)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.ellipse(px, py, rad, rad * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Expansion joint seam
    ctx.strokeStyle = 'rgba(30, 32, 30, 0.48)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    if (variant % 2 === 0) {
      ctx.moveTo(cx - hw * 0.5, cy - hh * 0.5);
      ctx.lineTo(cx + hw * 0.5, cy + hh * 0.5);
    } else {
      ctx.moveTo(cx + hw * 0.5, cy - hh * 0.5);
      ctx.lineTo(cx - hw * 0.5, cy + hh * 0.5);
    }
    ctx.stroke();
    // Speckles + occasional rust drip
    for (let i = 0; i < 190; i++) {
      const px = cx + (rng() - 0.5) * 120;
      const py = cy + (rng() - 0.5) * 60;
      ctx.fillStyle = rng() > 0.5 ? 'rgba(20, 22, 20, 0.18)' : 'rgba(165, 168, 158, 0.12)';
      ctx.fillRect(px, py, 1.5, 1.5);
    }
    if (variant === 2) {
      ctx.fillStyle = 'rgba(116, 72, 42, 0.18)';
      ctx.beginPath();
      ctx.ellipse(cx + (rng() - 0.5) * 30, cy + (rng() - 0.5) * 14, 10, 5, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (surface === 'wood') {
    // Isometric wood plank bands & grain
    for (let i = -3; i <= 3; i++) {
      const offset = i * 9;
      ctx.beginPath();
      ctx.moveTo(cx - hw + offset, cy + hh * 0.4 + offset * 0.5);
      ctx.lineTo(cx + hw + offset, cy - hh * 0.6 + offset * 0.5);
      ctx.strokeStyle = 'rgba(28, 19, 12, 0.52)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      // Subtle board hue variation
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(148, 114, 80, 0.12)' : 'rgba(28, 18, 10, 0.14)';
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(cx - hw + offset + 2, cy + hh * 0.4 + offset * 0.5 - 2);
      ctx.lineTo(cx + hw + offset + 2, cy - hh * 0.6 + offset * 0.5 - 2);
      ctx.stroke();
    }
    // Fine grain flecks & knots
    for (let i = 0; i < 65; i++) {
      const px = cx + (rng() - 0.5) * 116;
      const py = cy + (rng() - 0.5) * 56;
      ctx.strokeStyle = rng() > 0.4 ? 'rgba(30, 20, 12, 0.22)' : 'rgba(170, 134, 96, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + 8 + rng() * 10, py - 4 - rng() * 5);
      ctx.stroke();
    }
  } else if (surface === 'tile') {
    // 2×2 weathered Soviet ceramic grid
    ctx.strokeStyle = 'rgba(32, 38, 37, 0.52)';
    ctx.lineWidth = 1.3;
    for (const frac of [-0.5, 0, 0.5]) {
      ctx.beginPath();
      ctx.moveTo(cx - hw * 0.5 + frac * hw, cy - hh * 0.5 - frac * hh);
      ctx.lineTo(cx + hw * 0.5 + frac * hw, cy + hh * 0.5 - frac * hh);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx + hw * 0.5 - frac * hw, cy - hh * 0.5 - frac * hh);
      ctx.lineTo(cx - hw * 0.5 - frac * hw, cy + hh * 0.5 - frac * hh);
      ctx.stroke();
    }
    // Dirt smudges in grout
    for (let i = 0; i < 5; i++) {
      const px = cx + (rng() - 0.5) * 86;
      const py = cy + (rng() - 0.5) * 40;
      ctx.fillStyle = rng() > 0.4 ? 'rgba(42, 46, 40, 0.22)' : 'rgba(205, 212, 208, 0.1)';
      ctx.beginPath();
      ctx.ellipse(px, py, 9 + rng() * 12, 4 + rng() * 6, rng() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (surface === 'grass') {
    // Muddy underlying soil patches
    for (let i = 0; i < 4; i++) {
      const px = cx + (rng() - 0.5) * 82;
      const py = cy + (rng() - 0.5) * 38;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(58, 48, 34, 0.38)' : 'rgba(34, 46, 26, 0.36)';
      ctx.beginPath();
      ctx.ellipse(px, py, 12 + rng() * 18, 6 + rng() * 9, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Dense muted Eastern-European grass blades & dry stalks
    for (let i = 0; i < 95; i++) {
      const px = cx + (rng() - 0.5) * 114;
      const py = cy + (rng() - 0.5) * 52;
      const hBlade = 4 + rng() * 6;
      const lean = (rng() - 0.5) * 4;
      const c = rng();
      ctx.strokeStyle =
        c > 0.72
          ? 'rgba(116, 114, 72, 0.46)'
          : c > 0.35
            ? 'rgba(72, 92, 54, 0.55)'
            : 'rgba(34, 46, 26, 0.55)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + lean, py - hBlade);
      ctx.stroke();
    }
  } else if (surface === 'dirt') {
    // Damp darker earth & worn rut patches
    for (let i = 0; i < 5; i++) {
      const px = cx + (rng() - 0.5) * 84;
      const py = cy + (rng() - 0.5) * 40;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(38, 30, 22, 0.36)' : 'rgba(104, 86, 62, 0.22)';
      ctx.beginPath();
      ctx.ellipse(px, py, 14 + rng() * 18, 6 + rng() * 9, (rng() - 0.5) * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
    // Pebbles & coarse grit
    for (let i = 0; i < 120; i++) {
      const px = cx + (rng() - 0.5) * 118;
      const py = cy + (rng() - 0.5) * 56;
      const r = 0.8 + rng() * 1.9;
      ctx.fillStyle = rng() > 0.5 ? 'rgba(128, 108, 84, 0.35)' : 'rgba(26, 20, 14, 0.38)';
      ctx.beginPath();
      ctx.ellipse(px, py, r, r * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (surface === 'metal') {
    // Diagonal grating ribs
    for (let i = -6; i <= 6; i++) {
      const off = i * 10;
      ctx.strokeStyle = 'rgba(18, 22, 26, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - hw + off, cy - hh * 0.5 + off * 0.5);
      ctx.lineTo(cx + hw + off, cy + hh * 0.5 + off * 0.5);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(130, 146, 160, 0.16)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(cx - hw + off, cy - hh * 0.5 + off * 0.5 - 1.5);
      ctx.lineTo(cx + hw + off, cy + hh * 0.5 + off * 0.5 - 1.5);
      ctx.stroke();
    }
    // Industrial rust patches
    for (let i = 0; i < 3; i++) {
      const px = cx + (rng() - 0.5) * 76;
      const py = cy + (rng() - 0.5) * 34;
      ctx.fillStyle = 'rgba(116, 66, 36, 0.28)';
      ctx.beginPath();
      ctx.ellipse(px, py, 10 + rng() * 14, 5 + rng() * 7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Corner rivets
    const rivets: Array<[number, number]> = [
      [cx, cy - hh + 7],
      [cx + hw - 14, cy],
      [cx, cy + hh - 7],
      [cx - hw + 14, cy],
    ];
    for (const [rx, ry] of rivets) {
      ctx.fillStyle = '#6c7986';
      ctx.beginPath();
      ctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(14, 18, 22, 0.7)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  }

  // Subtle ambient occlusion edge darkening
  ctx.strokeStyle = 'rgba(10, 12, 14, 0.26)';
  ctx.lineWidth = 4;
  traceIsoDiamond(ctx, cx, cy, hw, hh);
  ctx.stroke();

  // Zone-specific color grading
  if (zoneId === 'clinic') {
    ctx.fillStyle = 'rgba(160, 185, 190, 0.06)';
    ctx.fillRect(0, 0, TILE_TEX_W, TILE_TEX_H);
  } else if (zoneId === 'bunker') {
    ctx.fillStyle = 'rgba(8, 12, 16, 0.18)';
    ctx.fillRect(0, 0, TILE_TEX_W, TILE_TEX_H);
  }

  ctx.restore();

  // Crisp subtle tile outline + top-left bevel highlight
  traceIsoDiamond(ctx, cx, cy, hw, hh);
  ctx.strokeStyle = edgeStroke;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx - hw + 1.5, cy);
  ctx.lineTo(cx, cy - hh + 1.5);
  ctx.lineTo(cx + hw - 1.5, cy);
  ctx.strokeStyle = 'rgba(218, 226, 228, 0.14)';
  ctx.lineWidth = 1.3;
  ctx.stroke();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function paintWeapon(
  ctx: CanvasRenderingContext2D,
  gx: number,
  gy: number,
  ux: number,
  uy: number,
  weaponClass: WeaponClass
): void {
  const angle = Math.atan2(uy, ux);
  ctx.save();
  ctx.translate(gx, gy);
  ctx.rotate(angle);

  // Flip vertically when aiming left so magazines/optics stay upright
  const flipY = Math.cos(angle) < -0.05 ? -1 : 1;
  ctx.scale(1, flipY);

  const isWoodStock = weaponClass === 'shotgun';
  const stockColor = isWoodStock ? '#5e3c24' : '#1f2428';
  const bodyColor = '#1c2024';
  const barrelColor = '#2e343a';
  const highlight = 'rgba(210, 220, 228, 0.35)';

  // Stock
  ctx.fillStyle = stockColor;
  ctx.fillRect(-16, -2.5, 11, 5);
  ctx.strokeStyle = '#090b0d';
  ctx.lineWidth = 1;
  ctx.strokeRect(-16, -2.5, 11, 5);

  if (weaponClass === 'sniper') {
    // Precision bolt-action receiver + extra-long fluted barrel + heavy brake/suppressor
    ctx.fillStyle = bodyColor;
    ctx.fillRect(-6, -3.5, 19, 6);
    // Fluted long barrel
    ctx.fillStyle = barrelColor;
    ctx.fillRect(13, -1.7, 30, 3.4);
    ctx.fillStyle = '#3c444c';
    ctx.fillRect(16, -0.5, 22, 0.9);
    // Heavy suppressor shroud / muzzle brake
    ctx.fillStyle = '#181c20';
    ctx.fillRect(40, -2.5, 7, 5);
    // Folding bipod legs
    ctx.strokeStyle = '#1b1f23';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(24, 2);
    ctx.lineTo(29, 8.5);
    ctx.moveTo(24, 2);
    ctx.lineTo(20, 8.5);
    ctx.stroke();
    // Flush bolt-action box mag
    ctx.fillStyle = '#25292d';
    ctx.fillRect(2, 2.5, 5.5, 6);
    // High-power scope mount + tube + cyan lens glint
    ctx.fillStyle = '#14171a';
    ctx.fillRect(-3, -8.8, 19, 4.6);
    ctx.fillStyle = '#1e242a';
    ctx.fillRect(13, -9.4, 4, 5.8);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(16, -8.5, 1.8, 4);
    // Top rail highlight
    ctx.strokeStyle = highlight;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-5, -3.2);
    ctx.lineTo(13, -3.2);
    ctx.stroke();
  } else if (weaponClass === 'lmg') {
    // Heavy receiver + thick vented barrel shroud + box/drum ammo feed
    ctx.fillStyle = bodyColor;
    ctx.fillRect(-6, -3.8, 19, 7.2);
    // Thick vented shroud
    ctx.fillStyle = '#292e33';
    ctx.fillRect(13, -3.2, 16, 6);
    ctx.fillStyle = '#111417';
    for (let vx = 15; vx <= 25; vx += 3.5) {
      ctx.fillRect(vx, -1.8, 1.8, 2.6);
    }
    // Extended heavy barrel + flash hider
    ctx.fillStyle = barrelColor;
    ctx.fillRect(29, -2.0, 9, 4);
    ctx.fillRect(36, -2.6, 3.6, 5.2);
    // Hanging drum / box ammo feed
    ctx.fillStyle = '#31372c';
    ctx.fillRect(1, 3.2, 9.5, 10.5);
    ctx.strokeStyle = '#161a14';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(1, 3.2, 9.5, 10.5);
    // Carry handle / top rail
    ctx.fillStyle = '#16191d';
    ctx.fillRect(1, -6.5, 12, 2.6);
    ctx.fillRect(2, -4.4, 2, 1.2);
    ctx.fillRect(10, -4.4, 2, 1.2);
    // Folding bipod
    ctx.strokeStyle = '#1b1f23';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(27, 2.5);
    ctx.lineTo(31, 9);
    ctx.moveTo(27, 2.5);
    ctx.lineTo(23, 9);
    ctx.stroke();
    ctx.strokeStyle = highlight;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-5, -3.4);
    ctx.lineTo(28, -3.4);
    ctx.stroke();
  } else if (weaponClass === 'dmr') {
    // Receiver + heavy barrel
    ctx.fillStyle = bodyColor;
    ctx.fillRect(-6, -3.5, 19, 6);
    ctx.fillStyle = barrelColor;
    ctx.fillRect(13, -1.8, 25, 3.6);
    ctx.fillRect(36, -2.4, 4, 4.8); // flash hider
    // Straight DMR box mag
    ctx.fillStyle = '#25292d';
    ctx.fillRect(2, 2.5, 6.5, 9);
    // Scope mount + tube + subtle optic lens glint
    ctx.fillStyle = '#14171a';
    ctx.fillRect(-2, -8, 16, 4.2);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(13, -7.2, 1.8, 2.6);
    // Top rail highlight
    ctx.strokeStyle = highlight;
    ctx.beginPath();
    ctx.moveTo(-5, -3.2);
    ctx.lineTo(13, -3.2);
    ctx.stroke();
  } else if (weaponClass === 'shotgun') {
    // Receiver + thick barrel + underbarrel tube
    ctx.fillStyle = bodyColor;
    ctx.fillRect(-5, -3.2, 15, 6);
    ctx.fillStyle = barrelColor;
    ctx.fillRect(10, -2.6, 20, 3.6);
    ctx.fillStyle = '#24292e';
    ctx.fillRect(10, 1, 15, 2.6);
    // Wood/polymer pump forend
    ctx.fillStyle = '#6c4529';
    ctx.fillRect(12, 0.2, 9, 4.4);
    ctx.strokeStyle = highlight;
    ctx.beginPath();
    ctx.moveTo(10, -2.2);
    ctx.lineTo(29, -2.2);
    ctx.stroke();
  } else if (weaponClass === 'smg') {
    // Compact SMG receiver + short shroud
    ctx.fillStyle = bodyColor;
    ctx.fillRect(-6, -3.2, 15, 6);
    ctx.fillStyle = barrelColor;
    ctx.fillRect(9, -1.8, 13, 3.4);
    // Vertical stick magazine
    ctx.fillStyle = '#2a2f34';
    ctx.beginPath();
    ctx.moveTo(3, 2.5);
    ctx.lineTo(7.5, 2.5);
    ctx.lineTo(9, 12);
    ctx.lineTo(4.5, 12);
    ctx.closePath();
    ctx.fill();
    // Compact red dot optic
    ctx.fillStyle = '#15181c';
    ctx.fillRect(-1, -6, 6, 3);
    ctx.strokeStyle = highlight;
    ctx.beginPath();
    ctx.moveTo(-5, -2.8);
    ctx.lineTo(10, -2.8);
    ctx.stroke();
  } else {
    // Assault Rifle (AK/M4 silhouette)
    ctx.fillStyle = bodyColor;
    ctx.fillRect(-6, -3.3, 17, 6);
    // Handguard
    ctx.fillStyle = '#33302b';
    ctx.fillRect(11, -2.8, 11, 5.2);
    // Barrel + muzzle brake
    ctx.fillStyle = barrelColor;
    ctx.fillRect(22, -1.7, 11, 3.4);
    ctx.fillRect(32, -2.2, 3.2, 4.4);
    // Curved 30rd magazine
    ctx.fillStyle = '#3b3328';
    ctx.beginPath();
    ctx.moveTo(3, 2.5);
    ctx.lineTo(8, 2.5);
    ctx.quadraticCurveTo(10, 8, 12, 12);
    ctx.lineTo(7.5, 12.6);
    ctx.quadraticCurveTo(5.5, 8.5, 3, 2.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = highlight;
    ctx.beginPath();
    ctx.moveTo(-4, -3);
    ctx.lineTo(22, -3);
    ctx.stroke();
  }

  // Subtle weapon rim outline
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.72)';
  ctx.lineWidth = 0.8;
  ctx.strokeRect(
    -6,
    weaponClass === 'lmg' ? -3.8 : -3.2,
    weaponClass === 'smg' ? 15 : weaponClass === 'sniper' || weaponClass === 'lmg' ? 19 : 17,
    weaponClass === 'lmg' ? 7.2 : 6
  );

  ctx.restore();
}

function paintUnitHumanoid(ctx: CanvasRenderingContext2D, spec: UnitSpriteSpec): void {
  const cx = UNIT_TEX_W * 0.5;
  const fy = 102;
  const angle = (spec.facingIndex8 * Math.PI) / 4;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const facingBack = uy < -0.35;

  // Choose gritty military-realistic uniform palette
  let shirt = '#3e4447';
  let pants = '#353a34';
  let vest = '#534c3a';
  let helmetCol = '#424743';
  let packCol = '#494e3f';
  let armband: string | null = null;
  let skin = '#b99374';
  let hasBalaclava = true;

  if (spec.isOperator) {
    const pal = ROLE_UNIFORM[spec.role ?? 'rifleman'];
    shirt = pal.shirt;
    pants = pal.pants;
    vest = pal.vest;
    helmetCol = pal.helmet;
    packCol = pal.pack;
    armband = ROLE_ARMBAND[spec.role ?? 'rifleman'];
    hasBalaclava = true;
  } else if (spec.isBoss) {
    shirt = '#24272b';
    pants = '#1e2125';
    vest = '#2c2f34';
    helmetCol = '#2c3035';
    packCol = '#2d2f2b';
    armband = '#e11d48';
    hasBalaclava = true;
  } else if (spec.archetype === 'raider') {
    shirt = '#2e3338';
    pants = '#262b30';
    vest = '#3d4039';
    helmetCol = '#2f3437';
    packCol = '#353932';
    armband = '#dc4a38';
    hasBalaclava = true;
  } else {
    // Scav: worn civilian olive/tan/slate jacket & denim
    shirt = '#564d3e';
    pants = '#3b4652';
    vest = '#4b4636';
    helmetCol = '#4c533c';
    packCol = '#524938';
    hasBalaclava = false;
    skin = '#c49d7c';
  }

  ctx.save();
  if (spec.isBoss) {
    ctx.translate(cx, fy);
    ctx.scale(1.12, 1.12);
    ctx.translate(-cx, -fy);
  }

  // 1. Multi-layered soft ground contact shadow
  const shGrad = ctx.createRadialGradient(cx, fy, 4, cx, fy, 26);
  shGrad.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
  shGrad.addColorStop(0.65, 'rgba(0, 0, 0, 0.25)');
  shGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shGrad;
  ctx.beginPath();
  ctx.ellipse(cx, fy, 26, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  const drawBackpack = (): void => {
    if (!spec.hasBackpack) return;
    const bx = cx - ux * 11;
    const by = fy - 42 - uy * 5;
    drawRoundedRect(ctx, bx - 11, by - 14, 22, 26, 5);
    ctx.fillStyle = packCol;
    ctx.fill();
    ctx.strokeStyle = '#121417';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // Horizontal Cordura straps
    ctx.strokeStyle = '#252622';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx - 10, by - 4);
    ctx.lineTo(bx + 10, by - 4);
    ctx.moveTo(bx - 10, by + 5);
    ctx.lineTo(bx + 10, by + 5);
    ctx.stroke();
    // Top flap highlight
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    drawRoundedRect(ctx, bx - 9, by - 12, 18, 6, 3);
    ctx.fill();
  };

  if (!facingBack) {
    drawBackpack();
  }

  // 2. Tactical legs, kneepads, and heavy boots
  const leftLegX = cx - 9 - ux * 2;
  const rightLegX = cx + 3 + ux * 2;
  const drawLeg = (lx: number, isFront: boolean): void => {
    // Thigh / calf trousers
    drawRoundedRect(ctx, lx, fy - 33, 10, 25, 3);
    ctx.fillStyle = pants;
    ctx.fill();
    if (!isFront) {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fill();
    }
    ctx.strokeStyle = '#111316';
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // Molded tactical kneepad
    drawRoundedRect(ctx, lx + 1, fy - 20, 8, 6, 2);
    ctx.fillStyle = '#1e2124';
    ctx.fill();

    // Bloused heavy combat boot
    drawRoundedRect(ctx, lx - 1, fy - 9, 12, 9, 3);
    ctx.fillStyle = '#18191b';
    ctx.fill();
    ctx.strokeStyle = '#090a0c';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    // Boot sole edge
    ctx.fillStyle = '#2d2f33';
    ctx.fillRect(lx, fy - 2.5, 10, 2);
  };
  drawLeg(leftLegX, ux < 0);
  drawLeg(rightLegX, ux >= 0);

  // Thigh drop-pouch on operator/raider
  if (spec.isOperator || spec.archetype === 'raider') {
    ctx.fillStyle = vest;
    drawRoundedRect(ctx, cx + 10, fy - 30, 5, 9, 1.5);
    ctx.fill();
    ctx.strokeStyle = '#111316';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // 3. Tapered tactical torso & shoulders
  ctx.beginPath();
  ctx.moveTo(cx - 17, fy - 58);
  ctx.quadraticCurveTo(cx, fy - 64, cx + 17, fy - 58);
  ctx.lineTo(cx + 13, fy - 31);
  ctx.lineTo(cx - 13, fy - 31);
  ctx.closePath();
  ctx.fillStyle = shirt;
  ctx.fill();
  ctx.strokeStyle = '#101215';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Subtle shoulder/chest directional shading
  const torsoGrad = ctx.createLinearGradient(cx - 16, fy - 62, cx + 16, fy - 31);
  torsoGrad.addColorStop(0, 'rgba(255, 255, 255, 0.12)');
  torsoGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
  torsoGrad.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
  ctx.fillStyle = torsoGrad;
  ctx.fill();

  // Tarkov-style tactical belt
  ctx.fillStyle = '#1d1f21';
  ctx.fillRect(cx - 13, fy - 34, 26, 4.5);
  ctx.fillStyle = '#6c7278';
  ctx.fillRect(cx - 2.5, fy - 33.5, 5, 3.5);

  // Sculpted plate carrier / chest rig
  if (spec.hasArmor || spec.isBoss) {
    drawRoundedRect(ctx, cx - 12.5, fy - 57, 25, 22, 4);
    ctx.fillStyle = vest;
    ctx.fill();
    ctx.strokeStyle = '#111316';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Heavy ballistic shoulder pauldrons
    drawRoundedRect(ctx, cx - 18.5, fy - 59, 8, 10, 3);
    ctx.fillStyle = vest;
    ctx.fill();
    ctx.stroke();
    drawRoundedRect(ctx, cx + 10.5, fy - 59, 8, 10, 3);
    ctx.fillStyle = vest;
    ctx.fill();
    ctx.stroke();

    if (spec.isBoss) {
      // Iconic heavy industrial white/ochre chest stripes for boss readability
      ctx.fillStyle = 'rgba(226, 220, 200, 0.85)';
      ctx.fillRect(cx - 8, fy - 53, 3.5, 16);
      ctx.fillRect(cx - 2, fy - 53, 3.5, 16);
      ctx.fillRect(cx + 4, fy - 53, 3.5, 16);
    } else if (!facingBack) {
      // MOLLE webbing lines & 3 front mag pouches
      ctx.strokeStyle = 'rgba(0,0,0,0.34)';
      ctx.lineWidth = 1;
      for (const my of [fy - 52, fy - 48, fy - 44]) {
        ctx.beginPath();
        ctx.moveTo(cx - 10, my);
        ctx.lineTo(cx + 10, my);
        ctx.stroke();
      }
      for (const px of [-9, -2.5, 4]) {
        drawRoundedRect(ctx, cx + px, fy - 45, 5.2, 8.5, 1.2);
        ctx.fillStyle = '#2d2b24';
        ctx.fill();
        ctx.strokeStyle = '#0f1113';
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
    }
  } else if (!facingBack) {
    // Simple scav chest webbing straps
    ctx.strokeStyle = '#2d2922';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 8, fy - 57);
    ctx.lineTo(cx - 6, fy - 34);
    ctx.moveTo(cx + 8, fy - 57);
    ctx.lineTo(cx + 6, fy - 34);
    ctx.stroke();
  }

  // Colored Tarkov armband for crisp squad/faction identification
  if (armband) {
    const ax = ux >= 0 ? cx - 15.5 : cx + 11;
    ctx.fillStyle = armband;
    ctx.fillRect(ax, fy - 50, 4.8, 7);
    ctx.strokeStyle = '#090b0d';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(ax, fy - 50, 4.8, 7);
  }

  // 4. Head, balaclava, ComTac headset & tactical helmet
  const hx = cx + ux * 1.5;
  const hy = fy - 71;

  // Neck / balaclava gaiter
  ctx.fillStyle = '#202327';
  ctx.fillRect(cx - 6, fy - 64, 12, 8);

  // Head contour
  ctx.beginPath();
  ctx.ellipse(hx, hy, 9.2, 10.2, 0, 0, Math.PI * 2);
  ctx.fillStyle = hasBalaclava ? '#25282c' : skin;
  ctx.fill();
  ctx.strokeStyle = '#0e1013';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  if (!facingBack && !spec.isBoss) {
    // Eye slit / ballistic sunglasses oriented toward facing
    const ex = hx + ux * 3.5;
    const ey = hy + 0.5 + uy * 1.5;
    if (hasBalaclava) {
      ctx.fillStyle = skin;
      drawRoundedRect(ctx, ex - 5, ey - 2.6, 10, 4.8, 2);
      ctx.fill();
    }
    ctx.fillStyle = '#101418';
    ctx.fillRect(ex - 4.8, ey - 2.2, 9.6, 3.6);
  }

  if (spec.hasHelmet || spec.isBoss) {
    if (spec.isBoss) {
      // Heavy welded Altyn / Maska steel helmet with lowered visor
      ctx.beginPath();
      ctx.arc(hx, hy - 1.5, 11.4, Math.PI * 0.92, Math.PI * 2.08);
      ctx.lineTo(hx + 11.2, hy + 5.5);
      ctx.lineTo(hx - 11.2, hy + 5.5);
      ctx.closePath();
      ctx.fillStyle = helmetCol;
      ctx.fill();
      ctx.strokeStyle = '#0a0b0d';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      if (!facingBack) {
        const vx = hx + ux * 2.6;
        const vy = hy + 0.5 + uy * 1.2;
        ctx.fillStyle = '#050607';
        ctx.fillRect(vx - 6.5, vy - 1.4, 13, 3);
        ctx.strokeStyle = '#f5c451';
        ctx.lineWidth = 0.8;
        ctx.strokeRect(vx - 6.5, vy - 1.4, 13, 3);
      }
    } else if (spec.isOperator || spec.archetype === 'raider') {
      // Ops-Core FAST high-cut tactical helmet + ComTac ear-cups + NVG shroud
      ctx.fillStyle = '#1a1d20';
      ctx.fillRect(hx - 11.5, hy - 2.5, 3.5, 7);
      ctx.fillRect(hx + 8, hy - 2.5, 3.5, 7);

      ctx.beginPath();
      ctx.arc(hx, hy - 2, 10.6, Math.PI * 0.98, Math.PI * 2.02);
      ctx.closePath();
      ctx.fillStyle = helmetCol;
      ctx.fill();
      ctx.strokeStyle = '#0d0f12';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      if (!facingBack) {
        const nx = hx + ux * 4.5;
        const ny = hy - 7.5 + uy * 1;
        ctx.fillStyle = '#181b1e';
        ctx.fillRect(nx - 2.8, ny - 2.2, 5.6, 4.4);
        // Subtle ballistic goggle lens glint
        const gx = hx + ux * 3.8;
        const gy = hy - 2.5 + uy * 1;
        ctx.fillStyle = 'rgba(125, 211, 252, 0.35)';
        ctx.beginPath();
        ctx.ellipse(gx, gy, 5.5, 2.1, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Weathered SSH-68 steel pot helmet (Scav)
      ctx.beginPath();
      ctx.arc(hx, hy - 2, 10.8, Math.PI * 0.95, Math.PI * 2.05);
      ctx.closePath();
      ctx.fillStyle = helmetCol;
      ctx.fill();
      ctx.strokeStyle = '#141712';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  } else {
    // Wool beanie / tactical cap
    ctx.beginPath();
    ctx.arc(hx, hy - 2.5, 9.6, Math.PI * 1.0, Math.PI * 2.0);
    ctx.closePath();
    ctx.fillStyle = spec.isOperator ? '#2f3530' : '#3d3935';
    ctx.fill();
    ctx.strokeStyle = '#0d0f11';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  // Rim highlight on NW helmet/shoulder edge for crisp silhouette readability
  ctx.strokeStyle = 'rgba(220, 232, 236, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(hx, hy - 2, 10.2, Math.PI * 1.08, Math.PI * 1.62);
  ctx.stroke();

  // Draw backpack on top when facing away from camera
  if (facingBack) {
    drawBackpack();
  }

  // 5. Two-handed weapon & gloved hands oriented along camera-space facing
  const gx = cx + ux * 8;
  const gy = fy - 45 + uy * 4;
  paintWeapon(ctx, gx, gy, ux, uy, spec.weaponClass);

  // Trigger hand & support hand gloves
  ctx.fillStyle = '#1e2124';
  ctx.beginPath();
  ctx.arc(gx + ux * 2, gy + uy * 2, 3.2, 0, Math.PI * 2);
  ctx.arc(gx + ux * 12, gy + uy * 12, 3.0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Cached procedural Escape-from-Tarkov-style Canvas2D texture and sprite atlas.
 * Gracefully returns `null` in headless/Node environments without DOM canvas support.
 */
export class TarkovAtlas {
  private tileCache: Map<string, Texture> = new Map();
  private unitCache: Map<string, Texture> = new Map();

  public getTileTexture(surface: TileSurface, variant: number, zoneId: RaidZoneId): Texture | null {
    const v = ((variant % 4) + 4) % 4;
    const key = `${zoneId}:${surface}:${v}`;
    const cached = this.tileCache.get(key);
    if (cached) {
      return cached;
    }
    const canvas = makeCanvas(TILE_TEX_W, TILE_TEX_H);
    if (!canvas) {
      return null;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return null;
    }
    paintTileSlabAndTop(ctx, surface, v, zoneId);
    const tex = Texture.from(canvas);
    this.tileCache.set(key, tex);
    return tex;
  }

  public getUnitTexture(spec: UnitSpriteSpec): Texture | null {
    const key = [
      spec.isOperator ? `op:${spec.role ?? 'rifleman'}` : spec.isBoss ? 'boss' : `en:${spec.archetype ?? 'scav'}`,
      spec.facingIndex8,
      spec.hasArmor ? 1 : 0,
      spec.hasHelmet ? 1 : 0,
      spec.hasBackpack ? 1 : 0,
      spec.weaponClass,
    ].join('|');
    const cached = this.unitCache.get(key);
    if (cached) {
      return cached;
    }
    const canvas = makeCanvas(UNIT_TEX_W, UNIT_TEX_H);
    if (!canvas) {
      return null;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return null;
    }
    paintUnitHumanoid(ctx, spec);
    const tex = Texture.from(canvas);
    this.unitCache.set(key, tex);
    return tex;
  }

  public dispose(): void {
    for (const tex of this.tileCache.values()) {
      try {
        tex.destroy(true);
      } catch {
        // Ignore already destroyed textures
      }
    }
    for (const tex of this.unitCache.values()) {
      try {
        tex.destroy(true);
      } catch {
        // Ignore already destroyed textures
      }
    }
    this.tileCache.clear();
    this.unitCache.clear();
  }
}
