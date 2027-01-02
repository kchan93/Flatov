import React, { useEffect, useState } from 'react';
import {
  EDGE_DIRS,
  findLockedDoorRecord,
  getAmmoDef,
  getActiveMagDefForUnit,
  getKeyDef,
  getMagDef,
  getMedApCost,
  getMedDef,
  getOperatorBackpackSpace,
  getOperatorEncumbrance,
  getPackMagApCost,
  getPerkModifiers,
  getReloadApCost,
  getRoleDef,
  getSearchContainerApCost,
  getShotApCost,
  getThrowableDef,
  getUnloadMagApCost,
  getWeaponDef,
  getWeaponMagCapacity,
  isAmmoCompatibleWithWeapon,
  isMagCompatibleWithWeapon,
} from '@flatov/sim';
import type {
  EdgeDir,
  EntityId,
  FireMode,
  ItemDefId,
  ItemInstanceId,
  LimbZone,
  LootContainer,
  OperatorState,
  RaidState,
  ThrowPreview,
  Vec2,
  Vec3,
} from '@flatov/sim';

export interface AdjacentDoorOption {
  pos: Vec3;
  dir: EdgeDir;
  state: 'door_closed' | 'door_open' | 'door_locked';
  lockedInfo?: {
    keyDefId: ItemDefId;
    label: string;
    keyShortName: string;
    hasKey: boolean;
  };
}

export interface ActionDockProps {
  raidState: RaidState;
  operator: OperatorState | null;
  sprintMode: boolean;
  selectedFireMode: FireMode;
  overwatchArmed: boolean;
  armedThrowItemId?: ItemInstanceId | null;
  throwPreview?: ThrowPreview | null;
  selectedMedLimb?: LimbZone | null;
  lootDrawerOpen: boolean;
  disabled?: boolean;
  onToggleSprint: (sprint: boolean) => void;
  onSelectFireMode: (mode: FireMode) => void;
  onToggleOverwatchArmed: () => void;
  onSetOverwatch: (facing: Vec2) => void;
  onArmThrowItem?: (itemId: ItemInstanceId | null) => void;
  onConfirmThrow?: () => void;
  onCancelThrow?: () => void;
  onReloadTactical: (magItemId?: ItemInstanceId) => void;
  onReloadFastDrop: (magItemId?: ItemInstanceId) => void;
  onPackMag: (magItemId: ItemInstanceId, ammoDefId?: ItemDefId) => void;
  onUnloadMag: (magItemId: ItemInstanceId) => void;
  onToggleDoor: (pos: Vec3, dir: EdgeDir) => void;
  onBreachDoor: (pos: Vec3, dir: EdgeDir) => void;
  onUnlockDoor?: (pos: Vec3, dir: EdgeDir) => void;
  onSearchContainer: (containerId: EntityId) => void;
  onActivatePowerSwitch: () => void;
  onUseMed: (medItemId: ItemInstanceId, targetLimb?: LimbZone) => void;
  onToggleLootDrawer: () => void;
  onEndTurn: () => void;
}

const COMPASS_CELLS: readonly (null | { label: string; vec: Vec2 })[] = [
  { label: 'NW', vec: { x: -1, y: -1 } },
  { label: 'N', vec: { x: 0, y: -1 } },
  { label: 'NE', vec: { x: 1, y: -1 } },
  { label: 'W', vec: { x: -1, y: 0 } },
  null,
  { label: 'E', vec: { x: 1, y: 0 } },
  { label: 'SW', vec: { x: -1, y: 1 } },
  { label: 'S', vec: { x: 0, y: 1 } },
  { label: 'SE', vec: { x: 1, y: 1 } },
];

function getAdjacentDoors(raidState: RaidState, op: OperatorState): AdjacentDoorOption[] {
  const floor = raidState.map.tiles[op.pos.z];
  const tile = floor?.[op.pos.y]?.[op.pos.x];
  if (!tile) return [];
  const results: AdjacentDoorOption[] = [];
  for (const dir of EDGE_DIRS) {
    const feature = tile.edges[dir];
    if (feature === 'door_closed' || feature === 'door_open') {
      results.push({ pos: op.pos, dir, state: feature });
    } else if (feature === 'door_locked') {
      const rec = findLockedDoorRecord(raidState.lockedDoors, op.pos, dir);
      const keyDefId = rec?.keyDefId ?? 'key_depot_vault';
      const keyDef = getKeyDef(keyDefId);
      const hasKey =
        (op.loadout.keys ?? []).some(
          (k) => k.defId === keyDefId && Math.trunc(k.charges ?? keyDef?.maxUses ?? 1) > 0
        ) ||
        raidState.squadLoot.some(
          (k) =>
            k.carrierOperatorId === op.id &&
            k.defId === keyDefId &&
            Math.trunc(k.charges ?? keyDef?.maxUses ?? 1) > 0
        );
      results.push({
        pos: op.pos,
        dir,
        state: 'door_locked',
        lockedInfo: {
          keyDefId,
          label: rec?.label ?? 'Locked Door',
          keyShortName: keyDef?.shortName ?? 'Key',
          hasKey,
        },
      });
    }
  }
  return results;
}

function getAdjacentContainers(raidState: RaidState, op: OperatorState): LootContainer[] {
  return raidState.containers.filter(
    (c) =>
      c.pos.z === op.pos.z &&
      Math.abs(c.pos.x - op.pos.x) <= 1 &&
      Math.abs(c.pos.y - op.pos.y) <= 1
  );
}

function isPowerSwitchAdjacent(raidState: RaidState, op: OperatorState): boolean {
  const sw = raidState.powerSwitch;
  return (
    !sw.activated &&
    sw.pos.z === op.pos.z &&
    Math.abs(sw.pos.x - op.pos.x) <= 1 &&
    Math.abs(sw.pos.y - op.pos.y) <= 1
  );
}

function getLoadedCount(op: OperatorState): number {
  if (!op.activeMagItemId) return 0;
  const mag = op.loadout.rigMags.find((m) => m.id === op.activeMagItemId);
  return Math.max(0, mag?.loadedCount ?? 0);
}

export const ActionDock: React.FC<ActionDockProps> = ({
  raidState,
  operator,
  sprintMode,
  selectedFireMode,
  overwatchArmed,
  armedThrowItemId = null,
  throwPreview = null,
  selectedMedLimb = null,
  lootDrawerOpen,
  disabled = false,
  onToggleSprint,
  onSelectFireMode,
  onToggleOverwatchArmed,
  onSetOverwatch,
  onArmThrowItem,
  onConfirmThrow,
  onCancelThrow,
  onReloadTactical,
  onReloadFastDrop,
  onPackMag,
  onUnloadMag,
  onToggleDoor,
  onBreachDoor,
  onUnlockDoor,
  onSearchContainer,
  onActivatePowerSwitch,
  onUseMed,
  onToggleLootDrawer,
  onEndTurn,
}) => {
  const [confirmEndTurn, setConfirmEndTurn] = useState(false);
  const [showReloadPicker, setShowReloadPicker] = useState<'tac' | 'drop' | 'pack' | 'unload' | null>(null);
  const [showMedPicker, setShowMedPicker] = useState(false);
  const [showThrowPicker, setShowThrowPicker] = useState(false);
  const [selectedPackAmmoId, setSelectedPackAmmoId] = useState<ItemDefId>('');

  const remainingSquadAp = raidState.operators
    .filter((op) => op.status === 'ACTIVE')
    .reduce((sum, op) => sum + Math.max(0, op.ap), 0);

  useEffect(() => {
    setConfirmEndTurn(false);
  }, [raidState.turn, raidState.phase]);

  useEffect(() => {
    setShowReloadPicker(null);
    setShowMedPicker(false);
    setShowThrowPicker(false);
  }, [operator?.id]);

  const weapon = operator?.loadout.weapon ?? null;
  const weaponDef = weapon ? getWeaponDef(weapon.defId) : undefined;
  const roleDef = operator ? getRoleDef(operator.role) : undefined;

  const compatAmmoStacks =
    operator && weaponDef
      ? operator.loadout.ammoPool.filter(
          (a) => (a.quantity ?? 0) > 0 && isAmmoCompatibleWithWeapon(a.defId, weaponDef.id)
        )
      : [];

  const uniquePoolAmmoDefIds = Array.from(new Set(compatAmmoStacks.map((a) => a.defId)));

  useEffect(() => {
    if (uniquePoolAmmoDefIds.length === 0) {
      if (selectedPackAmmoId !== '') setSelectedPackAmmoId('');
      return;
    }
    if (!uniquePoolAmmoDefIds.includes(selectedPackAmmoId)) {
      setSelectedPackAmmoId(uniquePoolAmmoDefIds[0] ?? '');
    }
  }, [selectedPackAmmoId, uniquePoolAmmoDefIds]);

  const compatRigMags =
    operator && weaponDef
      ? operator.loadout.rigMags.filter((m) => isMagCompatibleWithWeapon(m.defId, weaponDef.id))
      : [];

  const reloadableMags = compatRigMags.filter(
    (m) => m.id !== operator?.activeMagItemId && (m.loadedCount ?? 0) > 0
  );

  const packableMags = compatRigMags.filter((m) => {
    const def = getMagDef(m.defId);
    return def !== undefined && (m.loadedCount ?? 0) < def.capacity;
  });

  const unloadableMags = operator
    ? operator.loadout.rigMags.filter((m) => (m.loadedCount ?? 0) > 0)
    : [];

  const carriedMeds = operator
    ? [
        ...operator.loadout.meds,
        ...raidState.squadLoot.filter(
          (item) => item.carrierOperatorId === operator.id && getMedDef(item.defId) !== undefined
        ),
      ].filter((m) => (m.charges ?? getMedDef(m.defId)?.charges ?? 0) > 0)
    : [];

  const carriedThrowables = operator
    ? [
        ...(operator.loadout.throwables ?? []),
        ...raidState.squadLoot.filter(
          (item) =>
            item.carrierOperatorId === operator.id && getThrowableDef(item.defId) !== undefined
        ),
      ]
    : [];

  const opActive = operator !== null && operator.status === 'ACTIVE' && !disabled;
  const activeEnc = operator ? getOperatorEncumbrance(operator, raidState.squadLoot) : null;
  const isOverweight = activeEnc !== null && activeEnc.tier === 'OVERWEIGHT';
  const legImpaired =
    operator !== null &&
    operator.analgesiaTurns <= 0 &&
    (operator.limbs.LEGS.fractured || operator.limbs.LEGS.blacked);
  const canSprint = opActive && !isOverweight && !legImpaired;
  const loadedRounds = operator ? getLoadedCount(operator) : 0;
  const activeMagDef = operator
    ? getActiveMagDefForUnit(operator.loadout, operator.activeMagItemId)
    : undefined;
  const activeMagCapacity =
    activeMagDef?.capacity ??
    (weapon && weaponDef ? getWeaponMagCapacity(weapon, weaponDef) : 0);
  const canOverwatch =
    opActive && operator !== null && operator.ap >= 4 && weaponDef !== undefined && loadedRounds > 0;

  const activeOpLootCount = operator
    ? raidState.squadLoot.filter((item) => item.carrierOperatorId === operator.id).length
    : 0;
  const activeWeightRawPct =
    activeEnc && activeEnc.maxWeightG > 0
      ? (activeEnc.carriedWeightG / activeEnc.maxWeightG) * 100
      : 0;
  const activePackSpace = operator
    ? getOperatorBackpackSpace(operator.id, operator.loadout, raidState.squadLoot, operator.perks)
    : null;

  const adjacentDoors = operator ? getAdjacentDoors(raidState, operator) : [];
  const adjacentContainers = operator ? getAdjacentContainers(raidState, operator) : [];
  const unsearchedContainers = adjacentContainers.filter((c) => !c.searched);
  const canSwitch = operator ? isPowerSwitchAdjacent(raidState, operator) : false;

  const tacReloadAp =
    operator && weaponDef ? getReloadApCost('RELOAD_TACTICAL', operator, weaponDef) : 3;
  const dropReloadAp =
    operator && weaponDef ? getReloadApCost('RELOAD_FAST_DROP', operator, weaponDef) : 2;
  const packMagAp = getPackMagApCost(operator ?? undefined);
  const unloadMagAp = getUnloadMagApCost(operator ?? undefined);
  const breachAp = roleDef ? Math.max(1, 2 - roleDef.breachApDiscount) : 2;

  const handleEndTurnClick = () => {
    if (remainingSquadAp > 0 && !confirmEndTurn) {
      setConfirmEndTurn(true);
      return;
    }
    setConfirmEndTurn(false);
    onEndTurn();
  };

  return (
    <aside className="action-dock" aria-label="Tactical actions">
      {/* Header summary */}
      <div className="slot-header">
        <div>
          <span className="tac-section-title">
            {operator ? `${operator.name} · ${roleDef?.shortName ?? ''}` : 'No Operator'}
          </span>
          {weaponDef && (
            <div className="slot-item-sub mono">
              {weaponDef.shortName} · {loadedRounds}/{activeMagCapacity} rd
            </div>
          )}
        </div>
        {operator && (
          <span className="tac-pill tac-pill-cyan mono">{operator.ap}/{operator.maxAp} AP</span>
        )}
      </div>

      {/* Movement */}
      <div className="dock-section">
        <span className="tac-section-title">Movement</span>
        <div className="dock-grid-2">
          <button
            type="button"
            className={`dock-btn${!sprintMode ? ' active' : ''}`}
            disabled={!opActive}
            aria-pressed={!sprintMode}
            onClick={() => onToggleSprint(false)}
          >
            <span>Walk</span>
            <span className="dock-btn-sub">2/3 AP</span>
          </button>
          <button
            type="button"
            className={`dock-btn${sprintMode ? ' active' : ''}`}
            disabled={!canSprint}
            aria-pressed={sprintMode}
            title={
              isOverweight
                ? 'Cannot sprint while overweight (>100%)'
                : legImpaired
                  ? 'Legs fractured/blacked — use Splint or Painkiller'
                  : 'Sprint (1/2 AP, louder noise)'
            }
            onClick={() => onToggleSprint(true)}
          >
            <span>Sprint</span>
            <span className="dock-btn-sub">1/2 AP</span>
          </button>
        </div>
      </div>

      {/* Combat */}
      <div className="dock-section">
        <span className="tac-section-title">Combat</span>
        <div className="dock-grid-3">
          {(['SNAP', 'AIMED', 'BURST'] as const).map((mode) => {
            const apCost = weaponDef
              ? getShotApCost(weaponDef, mode, operator?.perks)
              : mode === 'SNAP'
                ? 3
                : mode === 'AIMED'
                  ? 5
                  : 6;
            const isSemiOnly = mode === 'BURST' && (weaponDef?.burstCount ?? 0) === 0;
            const noAmmo = loadedRounds === 0;
            const lowAp = (operator?.ap ?? 0) < apCost;
            const modeLabel =
              mode === 'SNAP'
                ? 'Snap'
                : mode === 'AIMED'
                  ? 'Aimed'
                  : weaponDef && weaponDef.burstCount > 0
                    ? `Burst ×${weaponDef.burstCount}`
                    : 'Burst';
            return (
              <button
                key={mode}
                type="button"
                className={`dock-btn${selectedFireMode === mode ? ' active' : ''}`}
                disabled={!opActive || !weaponDef || isSemiOnly || noAmmo || lowAp}
                aria-pressed={selectedFireMode === mode}
                title={
                  isSemiOnly
                    ? `${weaponDef?.name ?? 'Weapon'} is semi-auto only`
                    : noAmmo
                      ? 'Weapon empty — reload first'
                      : lowAp
                        ? `Requires ${apCost} AP`
                        : `${modeLabel} fire (${apCost} AP)`
                }
                onClick={() => onSelectFireMode(mode)}
              >
                <span>{modeLabel}</span>
                <span className="dock-btn-sub">{isSemiOnly ? 'N/A' : `${apCost} AP`}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className={`dock-btn${overwatchArmed ? ' active' : ''}`}
          disabled={!canOverwatch}
          aria-pressed={overwatchArmed}
          title={
            !canOverwatch
              ? 'Requires >= 4 AP and loaded round'
              : 'Set 90° Overwatch reaction cone'
          }
          onClick={onToggleOverwatchArmed}
        >
          <span>{operator?.overwatch.active ? 'Overwatch Active' : 'Overwatch'}</span>
          <span className="dock-btn-sub">MIN 4 AP · 90° CONE</span>
        </button>

        {overwatchArmed && canOverwatch && (
          <div className="overwatch-compass" role="group" aria-label="Overwatch facing direction">
            {COMPASS_CELLS.map((cell, idx) =>
              cell === null ? (
                <div key={`center-${idx}`} className="compass-center">
                  OW
                </div>
              ) : (
                <button
                  key={cell.label}
                  type="button"
                  className="tac-btn tac-btn-sm"
                  style={{ minHeight: 32, padding: 0, fontSize: 10 }}
                  onClick={() => onSetOverwatch(cell.vec)}
                >
                  {cell.label}
                </button>
              )
            )}
          </div>
        )}

        <button
          type="button"
          className={`dock-btn${armedThrowItemId || showThrowPicker ? ' active' : ''}`}
          disabled={!opActive || carriedThrowables.length === 0 || !onArmThrowItem}
          aria-pressed={Boolean(armedThrowItemId)}
          title={
            carriedThrowables.length === 0
              ? 'No grenades in rig or pack'
              : 'Throw frag, smoke, or flashbang grenade'
          }
          onClick={() => {
            if (armedThrowItemId) {
              onCancelThrow?.();
              return;
            }
            setShowThrowPicker((open) => !open);
          }}
        >
          <span>{armedThrowItemId ? 'Cancel Throw' : `Throw (${carriedThrowables.length})`}</span>
          <span className="dock-btn-sub">
            {armedThrowItemId ? 'TAP TILE TO AIM' : 'FRAG · SMOKE · FLASH'}
          </span>
        </button>

        {showThrowPicker && !armedThrowItemId && carriedThrowables.length > 0 && (
          <div className="dock-popover" aria-label="Select throwable grenade">
            {carriedThrowables.map((item) => {
              const tDef = getThrowableDef(item.defId);
              if (!tDef) return null;
              const pMods = getPerkModifiers(operator?.perks);
              const effApCost = Math.max(1, tDef.apCost - pMods.grenadeApDiscount);
              const effMaxRange = tDef.maxRangeTiles + pMods.grenadeRangeBonus;
              const lowAp = (operator?.ap ?? 0) < effApCost;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`tac-btn tac-btn-sm ${
                    tDef.throwableKind === 'frag'
                      ? 'tac-btn-danger'
                      : tDef.throwableKind === 'smoke'
                        ? 'tac-btn-cyan'
                        : 'tac-btn-primary'
                  }`}
                  disabled={!opActive || lowAp}
                  onClick={() => {
                    onArmThrowItem?.(item.id);
                    setShowThrowPicker(false);
                  }}
                >
                  {tDef.shortName} · {effApCost} AP · R{effMaxRange}t
                </button>
              );
            })}
          </div>
        )}

        {armedThrowItemId && (
          <div className="dock-popover" aria-label="Throw targeting controls">
            <span className="slot-item-sub mono">
              {throwPreview
                ? throwPreview.ok
                  ? `Target (${throwPreview.targetPos.x},${throwPreview.targetPos.y}) · ${throwPreview.distanceTiles}t · ${throwPreview.apCost} AP`
                  : throwPreview.error ?? 'Invalid target'
                : 'Tap a tile on the map to aim grenade.'}
            </span>
            {throwPreview &&
              throwPreview.friendlyFireUnitIds.length > 0 &&
              (throwPreview.throwableKind === 'frag' || throwPreview.throwableKind === 'flash') && (
                <span className="tac-pill tac-pill-crimson">
                  FRIENDLY FIRE: {throwPreview.friendlyFireUnitIds.length}
                </span>
              )}
            <div className="dock-grid-2">
              <button
                type="button"
                className="tac-btn tac-btn-sm tac-btn-primary"
                disabled={!opActive || !throwPreview?.ok || !onConfirmThrow}
                onClick={() => onConfirmThrow?.()}
              >
                Confirm Throw
              </button>
              <button
                type="button"
                className="tac-btn tac-btn-sm"
                onClick={() => onCancelThrow?.()}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Reload (physical magazines) */}
      <div className="dock-section">
        <div className="slot-header">
          <span className="tac-section-title">Reload</span>
        </div>

        <div className="dock-grid-2">
              <button
                type="button"
                className={`dock-btn${showReloadPicker === 'tac' ? ' active' : ''}`}
                disabled={
                  !opActive ||
                  !weaponDef ||
                  reloadableMags.length === 0 ||
                  (operator?.ap ?? 0) < tacReloadAp
                }
                onClick={() => setShowReloadPicker((p) => (p === 'tac' ? null : 'tac'))}
              >
                <span>Tac Reload</span>
                <span className="dock-btn-sub">{tacReloadAp} AP</span>
              </button>
              <button
                type="button"
                className={`dock-btn${showReloadPicker === 'drop' ? ' active' : ''}`}
                disabled={
                  !opActive ||
                  !weaponDef ||
                  reloadableMags.length === 0 ||
                  (operator?.ap ?? 0) < dropReloadAp
                }
                onClick={() => setShowReloadPicker((p) => (p === 'drop' ? null : 'drop'))}
              >
                <span>Drop Reload</span>
                <span className="dock-btn-sub">{dropReloadAp} AP</span>
              </button>
            </div>
            <div className="dock-grid-2">
              <button
                type="button"
                className={`dock-btn${showReloadPicker === 'pack' ? ' active' : ''}`}
                disabled={
                  !opActive ||
                  !weaponDef ||
                  packableMags.length === 0 ||
                  uniquePoolAmmoDefIds.length === 0 ||
                  (operator?.ap ?? 0) < packMagAp
                }
                onClick={() => setShowReloadPicker((p) => (p === 'pack' ? null : 'pack'))}
              >
                <span>Pack Mag</span>
                <span className="dock-btn-sub">{packMagAp} AP · +10 RD</span>
              </button>
              <button
                type="button"
                className={`dock-btn${showReloadPicker === 'unload' ? ' active' : ''}`}
                disabled={
                  !opActive ||
                  unloadableMags.length === 0 ||
                  (operator?.ap ?? 0) < unloadMagAp
                }
                onClick={() => setShowReloadPicker((p) => (p === 'unload' ? null : 'unload'))}
              >
                <span>Unload Mag</span>
                <span className="dock-btn-sub">{unloadMagAp} AP · EMPTY</span>
              </button>
            </div>

            {showReloadPicker === 'tac' && (
              <div className="dock-popover" aria-label="Select magazine for tactical reload">
                <span className="slot-item-sub">Pick rig mag (keeps old mag):</span>
                {reloadableMags.map((mag) => {
                  const magDef = getMagDef(mag.defId);
                  const ammoDef = mag.loadedAmmoDefId ? getAmmoDef(mag.loadedAmmoDefId) : undefined;
                  return (
                    <button
                      key={mag.id}
                      type="button"
                      className="tac-btn tac-btn-sm"
                      onClick={() => {
                        onReloadTactical(mag.id);
                        setShowReloadPicker(null);
                      }}
                    >
                      {magDef?.shortName ?? 'Mag'} {mag.loadedCount ?? 0}/{magDef?.capacity ?? '?'}
                      {ammoDef ? ` ${ammoDef.grade.toUpperCase()}` : ''}
                    </button>
                  );
                })}
              </div>
            )}

            {showReloadPicker === 'drop' && (
              <div className="dock-popover" aria-label="Select magazine for fast drop reload">
                <span className="slot-item-sub">Drops current mag to ground:</span>
                {reloadableMags.map((mag) => {
                  const magDef = getMagDef(mag.defId);
                  const ammoDef = mag.loadedAmmoDefId ? getAmmoDef(mag.loadedAmmoDefId) : undefined;
                  return (
                    <button
                      key={mag.id}
                      type="button"
                      className="tac-btn tac-btn-sm tac-btn-danger"
                      onClick={() => {
                        onReloadFastDrop(mag.id);
                        setShowReloadPicker(null);
                      }}
                    >
                      Drop → {mag.loadedCount ?? 0}/{magDef?.capacity ?? '?'}
                      {ammoDef ? ` ${ammoDef.grade.toUpperCase()}` : ''}
                    </button>
                  );
                })}
              </div>
            )}

            {showReloadPicker === 'pack' && (
              <div className="dock-popover" aria-label="Pack loose ammo into magazine">
                <select
                  className="tac-select"
                  aria-label="Ammo grade to pack"
                  value={selectedPackAmmoId}
                  onChange={(e) => setSelectedPackAmmoId(e.target.value)}
                >
                  {uniquePoolAmmoDefIds.map((defId) => {
                    const ammoDef = getAmmoDef(defId);
                    const totalCount = compatAmmoStacks
                      .filter((s) => s.defId === defId)
                      .reduce((sum, s) => sum + (s.quantity ?? 0), 0);
                    return (
                      <option key={defId} value={defId}>
                        {ammoDef?.shortName ?? defId} ({totalCount})
                      </option>
                    );
                  })}
                </select>
                {packableMags.map((mag) => {
                  const magDef = getMagDef(mag.defId);
                  const existingGrade = mag.loadedAmmoDefId
                    ? getAmmoDef(mag.loadedAmmoDefId)?.grade.toUpperCase()
                    : 'EMPTY';
                  const mismatch =
                    (mag.loadedCount ?? 0) > 0 &&
                    mag.loadedAmmoDefId !== undefined &&
                    mag.loadedAmmoDefId !== selectedPackAmmoId;
                  return (
                    <button
                      key={mag.id}
                      type="button"
                      className="tac-btn tac-btn-sm"
                      disabled={mismatch}
                      title={mismatch ? `Unload ${existingGrade} first` : 'Pack up to 10 rounds'}
                      onClick={() => {
                        onPackMag(mag.id, selectedPackAmmoId || undefined);
                        setShowReloadPicker(null);
                      }}
                    >
                      {mag.loadedCount ?? 0}/{magDef?.capacity ?? '?'} ({existingGrade})
                      {mismatch ? ` · Unload ${existingGrade} first` : ''}
                    </button>
                  );
                })}
              </div>
            )}

            {showReloadPicker === 'unload' && (
              <div className="dock-popover" aria-label="Unload magazine to loose ammo">
                <span className="slot-item-sub">Empties rounds back to rig or backpack:</span>
                {unloadableMags.map((mag) => {
                  const magDef = getMagDef(mag.defId);
                  const ammoDef = mag.loadedAmmoDefId ? getAmmoDef(mag.loadedAmmoDefId) : undefined;
                  const inGun = operator?.activeMagItemId === mag.id;
                  return (
                    <button
                      key={mag.id}
                      type="button"
                      className="tac-btn tac-btn-sm tac-btn-danger"
                      onClick={() => {
                        onUnloadMag(mag.id);
                        setShowReloadPicker(null);
                      }}
                    >
                      {magDef?.shortName ?? 'Mag'} {mag.loadedCount ?? 0}/{magDef?.capacity ?? '?'}
                      {ammoDef ? ` ${ammoDef.grade.toUpperCase()}` : ''}
                      {inGun ? ' [IN GUN]' : ''}
                    </button>
                  );
                })}
              </div>
            )}
      </div>

      {/* Context Interactions */}
      <div className="dock-section">
        <span className="tac-section-title">Context</span>

        {adjacentDoors.map((door) =>
          door.state === 'door_locked' ? (
            <div key={`${door.pos.x},${door.pos.y},${door.dir}`} className="dock-grid-2">
              <button
                type="button"
                className="dock-btn unlock"
                style={{ gridColumn: '1 / -1' }}
                disabled={
                  !opActive ||
                  (operator?.ap ?? 0) < 1 ||
                  !door.lockedInfo?.hasKey ||
                  !onUnlockDoor
                }
                title={
                  door.lockedInfo
                    ? `${door.lockedInfo.label} — requires ${door.lockedInfo.keyShortName}`
                    : 'Locked door'
                }
                onClick={() => onUnlockDoor?.(door.pos, door.dir)}
              >
                <span>
                  {door.lockedInfo?.hasKey
                    ? `Unlock ${door.dir}`
                    : `Locked ${door.dir}`}
                </span>
                <span className="dock-btn-sub">
                  {door.lockedInfo?.hasKey
                    ? `1 AP · ${door.lockedInfo.keyShortName}`
                    : `Needs ${door.lockedInfo?.keyShortName ?? 'Key'}`}
                </span>
              </button>
            </div>
          ) : (
            <div key={`${door.pos.x},${door.pos.y},${door.dir}`} className="dock-grid-2">
              <button
                type="button"
                className="dock-btn"
                disabled={!opActive || (operator?.ap ?? 0) < 1}
                onClick={() => onToggleDoor(door.pos, door.dir)}
              >
                <span>{door.state === 'door_closed' ? `Open ${door.dir}` : `Close ${door.dir}`}</span>
                <span className="dock-btn-sub">1 AP</span>
              </button>
              {door.state === 'door_closed' && (
                <button
                  type="button"
                  className="dock-btn breach"
                  disabled={!opActive || (operator?.ap ?? 0) < breachAp}
                  title={`Breach door ${door.dir} (noise 9, staggers enemies behind)`}
                  onClick={() => onBreachDoor(door.pos, door.dir)}
                >
                  <span>Breach {door.dir}</span>
                  <span className="dock-btn-sub">
                    {breachAp} AP{roleDef?.breachApDiscount ? ' PTM' : ''}
                  </span>
                </button>
              )}
            </div>
          )
        )}

        {unsearchedContainers.map((container) => {
          const searchApCost = getSearchContainerApCost(operator?.perks);
          return (
            <button
              key={container.id}
              type="button"
              className="dock-btn"
              disabled={!opActive || (operator?.ap ?? 0) < searchApCost}
              onClick={() => onSearchContainer(container.id)}
            >
              <span>Search {container.label}</span>
              <span className="dock-btn-sub">{searchApCost} AP</span>
            </button>
          );
        })}

        {canSwitch && (
          <button
            type="button"
            className="dock-btn active"
            disabled={!opActive || (operator?.ap ?? 0) < 2}
            onClick={onActivatePowerSwitch}
          >
            <span>Power Switch</span>
            <span className="dock-btn-sub">2 AP · UNLOCK EXTRACT</span>
          </button>
        )}

        <button
          type="button"
          className={`dock-btn${showMedPicker ? ' active' : ''}`}
          disabled={!opActive || carriedMeds.length === 0}
          onClick={() => setShowMedPicker((open) => !open)}
        >
          <span>Use Med ({carriedMeds.length})</span>
          <span className="dock-btn-sub">
            {selectedMedLimb ? `TARGET: ${selectedMedLimb}` : 'AUTO LIMB'}
          </span>
        </button>

        {showMedPicker && carriedMeds.length > 0 && (
          <div className="dock-popover" aria-label="Quick med picker">
            {carriedMeds.map((med) => {
              const medDef = getMedDef(med.defId);
              if (!medDef) return null;
              const apCost = operator
                ? getMedApCost(medDef, operator.role, operator.perks)
                : medDef.apCost;
              const chargesLeft = med.charges ?? medDef.charges;
              return (
                <button
                  key={med.id}
                  type="button"
                  className="tac-btn tac-btn-sm tac-btn-emerald"
                  disabled={!opActive || (operator?.ap ?? 0) < apCost}
                  onClick={() => {
                    onUseMed(med.id, selectedMedLimb ?? undefined);
                    setShowMedPicker(false);
                  }}
                >
                  {medDef.shortName} ({chargesLeft}) · {apCost} AP
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Loot & End Turn */}
      <div className="dock-section">
        <button
          type="button"
          className={`dock-btn${lootDrawerOpen ? ' active' : ''}`}
          onClick={onToggleLootDrawer}
        >
          <span>Loot ({activeOpLootCount})</span>
          <span className="dock-btn-sub">
            {activePackSpace
              ? `Pack ${activePackSpace.usedSlots}/${activePackSpace.maxSlots}s · `
              : ''}
            {activeEnc
              ? `${(activeEnc.carriedWeightG / 1000).toFixed(1)}/${(activeEnc.maxWeightG / 1000).toFixed(1)} kg`
              : '—'}
          </span>
        </button>
        <div className="tac-bar">
          <div
            className={`tac-bar-fill ${
              activeWeightRawPct > 100 ? 'crimson' : activeWeightRawPct > 70 ? 'amber' : 'cyan'
            }`}
            style={{ width: `${Math.min(100, activeWeightRawPct)}%` }}
          />
        </div>

        <button
          type="button"
          className={`tac-btn tac-btn-lg ${
            confirmEndTurn ? 'tac-btn-danger' : 'tac-btn-primary'
          }`}
          style={{ width: '100%', marginTop: 4 }}
          disabled={disabled || raidState.raidOver}
          onClick={handleEndTurnClick}
        >
          {confirmEndTurn
            ? `Confirm End? (${remainingSquadAp} AP)`
            : 'End Turn'}
        </button>
        {confirmEndTurn && (
          <button
            type="button"
            className="tac-btn tac-btn-sm tac-btn-ghost"
            onClick={() => setConfirmEndTurn(false)}
          >
            Cancel
          </button>
        )}
      </div>
    </aside>
  );
};
