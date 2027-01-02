import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createInitialCampaign, createInitialRaidState } from '@flatov/sim';
import type { CameraRot } from '@flatov/sim';
import {
  buildMinimapSnapshot,
  getMinimapNorthDir,
  minimapXYToWorld,
  worldToMinimapXY,
} from '../src/ui/raid/minimapHelpers';

describe('minimapHelpers', () => {
  it('maps camera rotation to the correct north direction indicator', () => {
    assert.equal(getMinimapNorthDir(0), 'N');
    assert.equal(getMinimapNorthDir(1), 'E');
    assert.equal(getMinimapNorthDir(2), 'S');
    assert.equal(getMinimapNorthDir(3), 'W');
  });

  it('round-trips worldToMinimapXY and minimapXYToWorld across all 4 rotations', () => {
    const mapW = 24;
    const mapH = 24;
    const rots: CameraRot[] = [0, 1, 2, 3];
    const samples: Array<[number, number]> = [
      [0, 0],
      [23, 0],
      [0, 23],
      [23, 23],
      [5, 17],
      [12, 9],
    ];
    for (const rot of rots) {
      for (const [x, y] of samples) {
        const mapped = worldToMinimapXY(x, y, mapW, mapH, rot);
        const restored = minimapXYToWorld(mapped.mx, mapped.my, mapW, mapH, rot);
        assert.equal(restored.x, x, `rot=${rot} x mismatch for (${x},${y})`);
        assert.equal(restored.y, y, `rot=${rot} y mismatch for (${x},${y})`);
      }
    }
  });

  it('respects Fog of War, always shows extracts, marks locked doors, and distinguishes floor occupancy', () => {
    const campaign = createInitialCampaign('MINIMAP-TEST-1');
    const raid = createInitialRaidState(campaign, 'MINIMAP-TEST-1', { zoneId: 'depot' });

    // Clear all fog to UNEXPLORED first
    for (let z = 0; z < raid.fog.length; z++) {
      const floor = raid.fog[z]!;
      for (let y = 0; y < floor.length; y++) {
        floor[y]!.fill('UNEXPLORED');
      }
    }

    // Place 2 enemies: one hidden on SHROUDED tile, one visible on VISIBLE tile
    const enemy0 = raid.enemies[0]!;
    const enemy1 = raid.enemies[1]!;
    enemy0.status = 'ACTIVE';
    enemy0.pos = { x: 4, y: 4, z: 0 };
    raid.fog[0]![4]![4] = 'SHROUDED';

    enemy1.status = 'ACTIVE';
    enemy1.pos = { x: 7, y: 5, z: 0 };
    raid.fog[0]![5]![7] = 'VISIBLE';

    // Hide any other enemies so assertions are exact
    for (let i = 2; i < raid.enemies.length; i++) {
      raid.enemies[i]!.status = 'KIA';
    }

    // Place operators on F1 and F2
    const op0 = raid.operators[0]!;
    const op1 = raid.operators[1]!;
    raid.activeOperatorId = op0.id;
    op0.status = 'ACTIVE';
    op0.pos = { x: 2, y: 2, z: 0 };
    op1.status = 'ACTIVE';
    op1.pos = { x: 10, y: 10, z: 1 };

    // Add a locked door edge on a visible tile
    const lockTile = raid.map.tiles[0]![5]![6]!;
    lockTile.hasFloor = true;
    lockTile.edges.E = 'door_locked';
    raid.fog[0]![5]![6] = 'VISIBLE';

    const snap = buildMinimapSnapshot(raid, 'F1', 0);

    // Enemy on SHROUDED tile must be hidden; only enemy on VISIBLE tile is shown
    assert.equal(snap.visibleEnemyCount, 1);
    const enemyMarkers = snap.markers.filter(
      (m) =>
        m.kind === 'enemy_patrol' ||
        m.kind === 'enemy_investigate' ||
        m.kind === 'enemy_combat' ||
        m.kind === 'boss'
    );
    assert.equal(enemyMarkers.length, 1);
    assert.equal(enemyMarkers[0]!.mx, 7);
    assert.equal(enemyMarkers[0]!.my, 5);

    // Extracts are always surfaced even when unexplored
    const extractMarkers = snap.markers.filter(
      (m) => m.kind === 'extract_open' || m.kind === 'extract_locked'
    );
    assert.ok(extractMarkers.length > 0, 'expected extract markers even under unexplored fog');

    // Locked door cell flagged properly
    const lockedCell = snap.cells.find((c) => c.worldX === 6 && c.worldY === 5);
    assert.ok(lockedCell, 'expected cell (6,5)');
    assert.equal(lockedCell.hasLockedDoor, true);

    // Operator floor flags distinguish active F1 op vs off-floor F2 op
    const activeOpMarker = snap.markers.find((m) => m.kind === 'operator_active');
    assert.ok(activeOpMarker);
    assert.equal(activeOpMarker.onCurrentFloor, true);
    const otherOpMarker = snap.markers.find((m) => m.kind === 'operator' && m.mx === 10 && m.my === 10);
    assert.ok(otherOpMarker);
    assert.equal(otherOpMarker.onCurrentFloor, false);
  });
});
