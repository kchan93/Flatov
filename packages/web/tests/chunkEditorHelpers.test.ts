import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateChunkDef } from '@flatov/sim';
import {
  applyChunkAnchorTool,
  createStarterChunk,
  getChunkEdgeAt,
  getChunkTileAt,
  setChunkMirroredEdge,
  setChunkTileSurface,
  toggleChunkStairsAt,
} from '../src/ui/hideout/chunkEditorHelpers';

describe('chunkEditorHelpers', () => {
  it('createStarterChunk generates valid perimeter and central 2F chunks', () => {
    const perimeter = createStarterChunk('perimeter', 'custom_p1', 'Test Perimeter', 'depot');
    assert.equal(validateChunkDef(perimeter, 'perimeter').ok, true, JSON.stringify(validateChunkDef(perimeter, 'perimeter').errors));

    const central = createStarterChunk('central', 'custom_c1', 'Test Central', 'clinic');
    assert.equal(validateChunkDef(central, 'central').ok, true, JSON.stringify(validateChunkDef(central, 'central').errors));
  });

  it('setChunkTileSurface updates tiles and cleans up stair partner when setting to void', () => {
    let chunk = createStarterChunk('perimeter', 'custom_s1', 'Stair Cleanup', 'depot');
    chunk = toggleChunkStairsAt(chunk, 3, 3);
    assert.deepEqual(getChunkTileAt(chunk, 3, 3, 0).stairToLocal, { x: 3, y: 3, z: 1 });
    assert.deepEqual(getChunkTileAt(chunk, 3, 3, 1).stairToLocal, { x: 3, y: 3, z: 0 });

    chunk = setChunkTileSurface(chunk, 3, 3, 1, 'void');
    assert.equal(getChunkTileAt(chunk, 3, 3, 1).hasFloor, false);
    assert.equal(getChunkTileAt(chunk, 3, 3, 0).stairToLocal, undefined);
  });

  it('setChunkMirroredEdge mirrors interior edges, rejects outer seams, and syncs lockedDoorAnchors', () => {
    let chunk = createStarterChunk('perimeter', 'custom_e1', 'Edge Test', 'bunker');

    // Outer seam must stay open and untouched
    const before = chunk;
    const afterOuter = setChunkMirroredEdge(chunk, 0, 2, 0, 'W', 'wall');
    assert.equal(afterOuter, before);
    assert.equal(getChunkEdgeAt(afterOuter, 0, 2, 0, 'W'), 'open');

    // Interior edge mirrors symmetrically
    chunk = setChunkMirroredEdge(chunk, 3, 3, 0, 'E', 'door_locked', 'key_bunker_armory');
    assert.equal(getChunkEdgeAt(chunk, 3, 3, 0, 'E'), 'door_locked');
    assert.equal(getChunkEdgeAt(chunk, 4, 3, 0, 'W'), 'door_locked');
    assert.equal(chunk.lockedDoorAnchors?.length, 1);
    assert.equal(chunk.lockedDoorAnchors?.[0]?.keyDefId, 'key_bunker_armory');

    // Clearing or replacing removes lockedDoorAnchor
    chunk = setChunkMirroredEdge(chunk, 4, 3, 0, 'W', 'open');
    assert.equal(getChunkEdgeAt(chunk, 3, 3, 0, 'E'), 'open');
    assert.equal(getChunkEdgeAt(chunk, 4, 3, 0, 'W'), 'open');
    assert.equal(chunk.lockedDoorAnchors, undefined);
  });

  it('toggleChunkStairsAt toggles linked 1F <-> 2F stairwell on and off', () => {
    let chunk = createStarterChunk('perimeter', 'custom_st', 'Toggle Stairs', 'depot');
    chunk = toggleChunkStairsAt(chunk, 4, 4);
    assert.deepEqual(getChunkTileAt(chunk, 4, 4, 0).stairToLocal, { x: 4, y: 4, z: 1 });
    assert.deepEqual(getChunkTileAt(chunk, 4, 4, 1).stairToLocal, { x: 4, y: 4, z: 0 });

    chunk = toggleChunkStairsAt(chunk, 4, 4);
    assert.equal(getChunkTileAt(chunk, 4, 4, 0).stairToLocal, undefined);
    assert.equal(getChunkTileAt(chunk, 4, 4, 1).stairToLocal, undefined);
  });

  it('applyChunkAnchorTool places, auto-floors, and erases anchors cleanly', () => {
    let chunk = createStarterChunk('perimeter', 'custom_a1', 'Anchor Test', 'depot');
    // Place on 2F void tile -> auto-creates walkable floor
    chunk = applyChunkAnchorTool(chunk, 2, 2, 1, 'intel_desk');
    assert.equal(getChunkTileAt(chunk, 2, 2, 1).hasFloor, true);
    assert.deepEqual(chunk.intelAnchor, { x: 2, y: 2, z: 1 });
    assert.equal(chunk.containerAnchors?.some((c) => c.kind === 'intel_desk' && c.localPos.z === 1), true);

    chunk = applyChunkAnchorTool(chunk, 2, 2, 1, 'erase');
    assert.equal(chunk.intelAnchor, undefined);
    assert.equal(chunk.containerAnchors?.some((c) => c.kind === 'intel_desk'), false);

    chunk = applyChunkAnchorTool(chunk, 5, 5, 0, 'boss');
    assert.deepEqual(chunk.bossAnchor, { x: 5, y: 5, z: 0 });
    assert.equal(chunk.patrolAnchors?.some((p) => p.isBoss && p.localPos.x === 5 && p.localPos.y === 5), true);

    chunk = applyChunkAnchorTool(chunk, 5, 5, 0, 'erase');
    assert.equal(chunk.bossAnchor, undefined);
    assert.equal(chunk.patrolAnchors?.some((p) => p.isBoss), false);
  });
});
