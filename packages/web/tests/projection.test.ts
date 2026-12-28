import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CameraRot, EdgeDir, FloorIndex, MapGrid, Tile } from '@flatov/sim';
import {
  FLOOR_HEIGHT_PX,
  getPainterSortKey,
  isFrontFacingWallEdge,
  resolveEffectiveFloor,
  rotateEdgeDirForCamera,
  rotateTileXY,
  screenToTile,
  screenToWorldOnFloor,
  unrotateEdgeDirFromCamera,
  unrotateTileXY,
  worldToScreen,
} from '../src/engine/projection';

const ALL_ROTS: readonly CameraRot[] = [0, 1, 2, 3];
const ALL_FLOORS: readonly FloorIndex[] = [0, 1];
const ALL_DIRS: readonly EdgeDir[] = ['N', 'E', 'S', 'W'];

function createTestMap(width: number, height: number, upperFloors: Array<{ x: number; y: number }>): MapGrid {
  const upperSet = new Set(upperFloors.map((p) => `${p.x},${p.y}`));
  const tiles: Tile[][][] = [];
  for (let z = 0; z < 2; z++) {
    const floorRows: Tile[][] = [];
    for (let y = 0; y < height; y++) {
      const row: Tile[] = [];
      for (let x = 0; x < width; x++) {
        const hasFloor = z === 0 ? true : upperSet.has(`${x},${y}`);
        row.push({
          pos: { x, y, z },
          walkable: hasFloor,
          hasFloor,
          surface: hasFloor ? (z === 0 ? 'concrete' : 'metal') : 'void',
          edges: { N: 'open', E: 'open', S: 'open', W: 'open' },
        });
      }
      floorRows.push(row);
    }
    tiles.push(floorRows);
  }
  return { width, height, floors: 2, tiles };
}

describe('projection math', () => {
  it('rotateTileXY and unrotateTileXY round-trip exactly across 24x24 for all 4 rotations', () => {
    const mapW = 24;
    const mapH = 24;
    for (const rot of ALL_ROTS) {
      for (let y = 0; y < mapH; y++) {
        for (let x = 0; x < mapW; x++) {
          const { rx, ry } = rotateTileXY(x, y, mapW, mapH, rot);
          assert.ok(rx >= 0 && rx < mapW, `rx out of bounds for rot=${rot}: ${rx}`);
          assert.ok(ry >= 0 && ry < mapH, `ry out of bounds for rot=${rot}: ${ry}`);
          const back = unrotateTileXY(rx, ry, mapW, mapH, rot);
          assert.deepEqual(back, { x, y });
        }
      }
    }
  });

  it('worldToScreen and screenToWorldOnFloor round-trip exactly for all 4 rotations and both floors', () => {
    const mapW = 24;
    const mapH = 24;
    for (const rot of ALL_ROTS) {
      for (const z of ALL_FLOORS) {
        for (let y = 0; y < mapH; y += 3) {
          for (let x = 0; x < mapW; x += 3) {
            const pt = worldToScreen({ x, y, z }, mapW, mapH, rot);
            const back = screenToWorldOnFloor(pt.sx, pt.sy, z, mapW, mapH, rot);
            assert.deepEqual(back, { x, y, z });
          }
        }
      }
    }
    // Floor elevation shifts screen Y strictly upward by FLOOR_HEIGHT_PX
    const f0 = worldToScreen({ x: 5, y: 7, z: 0 }, mapW, mapH, 0);
    const f1 = worldToScreen({ x: 5, y: 7, z: 1 }, mapW, mapH, 0);
    assert.equal(f0.sx, f1.sx);
    assert.equal(f0.sy - f1.sy, FLOOR_HEIGHT_PX);
  });

  it('screenToTile prioritizes solid z=1 tiles over z=0 in F2/AUTO and ignores void or F1 mode', () => {
    const map = createTestMap(24, 24, [
      { x: 10, y: 10 },
      { x: 10, y: 11 },
    ]);

    for (const rot of ALL_ROTS) {
      const solidUpperScreen = worldToScreen({ x: 10, y: 10, z: 1 }, 24, 24, rot);
      // F2 picks z=1 tile first
      assert.deepEqual(screenToTile(solidUpperScreen.sx, solidUpperScreen.sy, map, 'F2', 0, rot), {
        x: 10,
        y: 10,
        z: 1,
      });
      // AUTO with selectedZ=1 picks z=1 tile first
      assert.deepEqual(screenToTile(solidUpperScreen.sx, solidUpperScreen.sy, map, 'AUTO', 1, rot), {
        x: 10,
        y: 10,
        z: 1,
      });
      // F1 strictly picks z=0 tile under that screen point
      const f1Pick = screenToTile(solidUpperScreen.sx, solidUpperScreen.sy, map, 'F1', 1, rot);
      assert.ok(f1Pick !== null);
      assert.equal(f1Pick.z, 0);

      // Void z=1 tile is ignored even in F2 mode, falling through to z=0
      const voidUpperScreen = worldToScreen({ x: 5, y: 5, z: 1 }, 24, 24, rot);
      const voidPick = screenToTile(voidUpperScreen.sx, voidUpperScreen.sy, map, 'F2', 1, rot);
      assert.ok(voidPick !== null);
      assert.equal(voidPick.z, 0);
    }

    assert.equal(resolveEffectiveFloor('F1', 1), 0);
    assert.equal(resolveEffectiveFloor('F2', 0), 1);
    assert.equal(resolveEffectiveFloor('AUTO', 0), 0);
    assert.equal(resolveEffectiveFloor('AUTO', 1), 1);
  });

  it('getPainterSortKey increases monotonically back-to-front across rotated coords, floors, and sub-layers', () => {
    const mapW = 24;
    const mapH = 24;
    for (const rot of ALL_ROTS) {
      const kBack = getPainterSortKey({ x: 2, y: 2, z: 0 }, mapW, mapH, rot, 0);
      const kSameTileFloor1 = getPainterSortKey({ x: 2, y: 2, z: 1 }, mapW, mapH, rot, 0);
      const kSameTileProp = getPainterSortKey({ x: 2, y: 2, z: 0 }, mapW, mapH, rot, 3);
      const kSameTileUnit = getPainterSortKey({ x: 2, y: 2, z: 0 }, mapW, mapH, rot, 4);

      assert.equal(kSameTileFloor1 - kBack, 8);
      assert.ok(kBack < kSameTileProp);
      assert.ok(kSameTileProp < kSameTileUnit);

      // Exact locked formula check
      const { rx, ry } = rotateTileXY(7, 13, mapW, mapH, rot);
      assert.equal(getPainterSortKey({ x: 7, y: 13, z: 1 }, mapW, mapH, rot, 5), (rx + ry) * 16 + 1 * 8 + 5);
    }

    // Back-to-front strictly increases with rx + ry
    for (let d = 0; d < 22; d++) {
      assert.ok(getPainterSortKey({ x: d, y: 0, z: 0 }, mapW, mapH, 0, 0) < getPainterSortKey({ x: d + 1, y: 0, z: 0 }, mapW, mapH, 0, 0));
      assert.ok(getPainterSortKey({ x: 0, y: d, z: 0 }, mapW, mapH, 0, 0) < getPainterSortKey({ x: 0, y: d + 1, z: 0 }, mapW, mapH, 0, 0));
    }
  });

  it('isFrontFacingWallEdge identifies the exact 2 foreground edges for each camera rotation', () => {
    const expected: Record<CameraRot, EdgeDir[]> = {
      0: ['E', 'S'],
      1: ['N', 'E'],
      2: ['N', 'W'],
      3: ['S', 'W'],
    };

    for (const rot of ALL_ROTS) {
      const actual = ALL_DIRS.filter((dir) => isFrontFacingWallEdge(dir, rot));
      assert.deepEqual(actual, expected[rot], `mismatch for rot=${rot}`);
      for (const dir of ALL_DIRS) {
        const rotated = rotateEdgeDirForCamera(dir, rot);
        assert.equal(unrotateEdgeDirFromCamera(rotated, rot), dir);
      }
    }
  });
});
