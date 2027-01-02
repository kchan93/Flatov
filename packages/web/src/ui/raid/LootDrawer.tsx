import React, { useState } from 'react';
import {
  canFitItemInBackpack,
  canFitItemInRig,
  getActiveMagDefForUnit,
  getAmmoDef,
  getArmorDef,
  getBackpackDef,
  getItemDef,
  getItemSlotSize,
  getKeyDef,
  getMagDef,
  getMedDef,
  getOperatorBackpackSpace,
  getOperatorEncumbrance,
  getOperatorRigSpace,
  getRigDef,
  getRoleDef,
  getSearchContainerApCost,
  getThrowableDef,
  getUnloadMagApCost,
  getValuableDef,
  getWeaponDef,
  getWeaponMagCapacity,
  isAmmoCompatibleWithWeapon,
  isMagCompatibleWithWeapon,
  isModCompatibleWithWeapon,
} from '@flatov/sim';
import type {
  EntityId,
  EquipmentSlot,
  ItemInstance,
  ItemInstanceId,
  LootContainer,
  OperatorState,
} from '@flatov/sim';
import {
  getCategoryTag,
  getCompactItemSummary,
  groupStashItems,
} from '../hideout/armoryHelpers';

export interface LootDrawerProps {
  open: boolean;
  isInline?: boolean;
  operators: OperatorState[];
  activeOperatorId: EntityId | null;
  squadLoot: ItemInstance[];
  activeContainer: LootContainer | null;
  nearbyContainers?: LootContainer[];
  onClose?: () => void;
  onSelectOperator?: (operatorId: EntityId) => void;
  onSelectContainer?: (containerId: EntityId) => void;
  onSearchContainer?: (containerId: EntityId) => void;
  onTakeItem: (
    containerId: EntityId,
    itemId: ItemInstanceId,
    destination?: 'backpack' | 'rig'
  ) => void;
  onEquipRaidItem: (
    slot: EquipmentSlot,
    itemId: ItemInstanceId,
    source: 'container' | 'backpack',
    containerId?: EntityId
  ) => void;
  onTransferRaidItem: (itemId: ItemInstanceId, to: 'rig' | 'backpack') => void;
  onUnloadMag: (magItemId: ItemInstanceId) => void;
  onReassignCarrier: (itemId: ItemInstanceId, newCarrierOperatorId: EntityId) => void;
  onDropItem: (itemId: ItemInstanceId) => void;
}

type RaidLootDragPayload =
  | { source: 'container'; containerId: EntityId; itemId: ItemInstanceId; rigEligible: boolean }
  | { source: 'backpack'; itemId: ItemInstanceId; rigEligible: boolean }
  | { source: 'rig'; itemId: ItemInstanceId };

const DRAG_MIME = 'application/x-flatov-raid-loot';

function formatKg(grams: number): string {
  return `${(grams / 1000).toFixed(1)} kg`;
}

function getEquipSlotForItem(item: ItemInstance): EquipmentSlot | null {
  const def = getItemDef(item.defId);
  if (!def) return null;
  if (def.category === 'weapon') return 'weapon';
  if (def.category === 'helmet') return 'helmet';
  if (def.category === 'armor') return 'vest';
  if (def.category === 'rig') return 'rig';
  if (def.category === 'backpack') return 'backpack';
  return null;
}

function isRigEligible(item: ItemInstance): boolean {
  const def = getItemDef(item.defId);
  if (!def) return false;
  return (
    def.category === 'med' ||
    def.category === 'ammo' ||
    def.category === 'magazine' ||
    def.category === 'throwable' ||
    def.category === 'key'
  );
}

function itemFitsActiveOpWeapon(item: ItemInstance, op: OperatorState | null): boolean {
  const weapon = op?.loadout.weapon;
  if (!weapon) return false;
  const def = getItemDef(item.defId);
  if (!def) return false;
  if (def.category === 'magazine') {
    return isMagCompatibleWithWeapon(item.defId, weapon.defId);
  }
  if (def.category === 'ammo') {
    return isAmmoCompatibleWithWeapon(item.defId, weapon.defId);
  }
  if (def.category === 'mod') {
    return isModCompatibleWithWeapon(item.defId, weapon.defId);
  }
  return false;
}

function writeDragPayload(
  e: React.DragEvent<HTMLElement>,
  payload: RaidLootDragPayload
): void {
  const serialized = JSON.stringify(payload);
  e.dataTransfer.setData(DRAG_MIME, serialized);
  e.dataTransfer.setData('text/plain', serialized);
  e.dataTransfer.effectAllowed = 'move';
}

function readDragPayload(e: React.DragEvent<HTMLElement>): RaidLootDragPayload | null {
  try {
    const raw = e.dataTransfer.getData(DRAG_MIME) || e.dataTransfer.getData('text/plain');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null || !('source' in parsed)) {
      return null;
    }
    return parsed as RaidLootDragPayload;
  } catch {
    return null;
  }
}

export const LootDrawer: React.FC<LootDrawerProps> = ({
  open,
  isInline = false,
  operators,
  activeOperatorId,
  squadLoot,
  activeContainer,
  nearbyContainers = [],
  onClose,
  onSelectOperator,
  onSelectContainer,
  onSearchContainer,
  onTakeItem,
  onEquipRaidItem,
  onTransferRaidItem,
  onUnloadMag,
  onReassignCarrier,
  onDropItem,
}) => {
  const [inventoryTab, setInventoryTab] = useState<'backpack' | 'rig'>('backpack');
  const [activeDropZone, setActiveDropZone] = useState<'backpack' | 'rig' | null>(null);

  if (!open && !isInline) {
    return null;
  }

  const liveOperators = operators.filter((op) => op.status === 'ACTIVE');
  const activeOp = operators.find((op) => op.id === activeOperatorId) ?? null;
  const activeOpActive = activeOp !== null && activeOp.status === 'ACTIVE';
  const activeOpLoot = activeOp
    ? squadLoot.filter((item) => item.carrierOperatorId === activeOp.id)
    : [];
  const activeOpEnc = activeOp ? getOperatorEncumbrance(activeOp, squadLoot) : null;
  const otherActiveOps = liveOperators.filter((op) => op.id !== activeOp?.id);
  const activeRigSpace = activeOp ? getOperatorRigSpace(activeOp.loadout, activeOp.perks) : null;
  const activePackSpace = activeOp
    ? getOperatorBackpackSpace(activeOp.id, activeOp.loadout, squadLoot, activeOp.perks)
    : null;
  const unloadAp = getUnloadMagApCost(activeOp ?? undefined);

  const activeWeightPct =
    activeOpEnc && activeOpEnc.maxWeightG > 0
      ? (activeOpEnc.carriedWeightG / activeOpEnc.maxWeightG) * 100
      : 0;
  const activeWeightBar =
    activeWeightPct > 100 ? 'crimson' : activeWeightPct > 70 ? 'amber' : 'emerald';
  const activePackPct =
    activePackSpace && activePackSpace.maxSlots > 0
      ? (activePackSpace.usedSlots / activePackSpace.maxSlots) * 100
      : 0;

  const containerGroups = activeContainer?.searched
    ? groupStashItems(activeContainer.items)
    : [];
  const backpackGroups = groupStashItems(activeOpLoot);

  const handleDropOnZone = (zone: 'backpack' | 'rig', payload: RaidLootDragPayload) => {
    if (!activeOpActive) return;
    if (zone === 'backpack') {
      if (payload.source === 'container') {
        onTakeItem(payload.containerId, payload.itemId, 'backpack');
      } else if (payload.source === 'rig') {
        onTransferRaidItem(payload.itemId, 'backpack');
      }
      return;
    }
    if (payload.source === 'container' && payload.rigEligible) {
      onTakeItem(payload.containerId, payload.itemId, 'rig');
    } else if (payload.source === 'backpack' && payload.rigEligible) {
      onTransferRaidItem(payload.itemId, 'rig');
    }
  };

  const makeDropHandlers = (zone: 'backpack' | 'rig') => ({
    onDragOver: (e: React.DragEvent<HTMLElement>) => {
      if (!activeOpActive) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (activeDropZone !== zone) {
        setActiveDropZone(zone);
      }
    },
    onDragLeave: (e: React.DragEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        if (activeDropZone === zone) {
          setActiveDropZone(null);
        }
      }
    },
    onDrop: (e: React.DragEvent<HTMLElement>) => {
      e.preventDefault();
      setActiveDropZone(null);
      const payload = readDragPayload(e);
      if (payload) {
        handleDropOnZone(zone, payload);
      }
    },
  });

  const activeWeapon = activeOp?.loadout.weapon ?? null;
  const activeWeaponDef = activeWeapon ? getWeaponDef(activeWeapon.defId) : undefined;
  const activeMagDef = activeOp
    ? getActiveMagDefForUnit(activeOp.loadout, activeOp.activeMagItemId)
    : undefined;
  const effMagCapacity =
    activeMagDef?.capacity ??
    (activeWeapon && activeWeaponDef ? getWeaponMagCapacity(activeWeapon, activeWeaponDef) : 0);
  const helmet = activeOp?.loadout.helmet ?? null;
  const helmetDef = helmet ? getArmorDef(helmet.defId) : undefined;
  const vest = activeOp?.loadout.vest ?? null;
  const vestDef = vest ? getArmorDef(vest.defId) : undefined;
  const rigDef = activeOp?.loadout.rig ? getRigDef(activeOp.loadout.rig.defId) : undefined;
  const packDef = activeOp?.loadout.backpack
    ? getBackpackDef(activeOp.loadout.backpack.defId)
    : undefined;

  const content = (
    <>
      {/* Compact Header + Active Operator Meters */}
      <div className="drawer-header" style={{ flexDirection: 'column', gap: 8 }}>
        <div className="slot-header" style={{ width: '100%' }}>
          <div style={{ minWidth: 0 }}>
            <h2
              style={{
                margin: 0,
                fontSize: 15,
                letterSpacing: '0.07em',
                textTransform: 'uppercase',
              }}
            >
              {activeOp ? `${activeOp.name}'s Gear & Loot` : 'Gear & Loot'}
            </h2>
            <div className="slot-item-sub mono">
              {activeOp
                ? `${activeOpLoot.length} pack item${activeOpLoot.length === 1 ? '' : 's'} · ${getRoleDef(activeOp.role).shortName}`
                : `${squadLoot.length} squad loot item${squadLoot.length === 1 ? '' : 's'}`}
            </div>
          </div>
          <div className="slot-actions">
            {activeOp && (
              <span className="tac-pill tac-pill-cyan mono">
                {activeOp.ap}/{activeOp.maxAp} AP
              </span>
            )}
            {!isInline && onClose && (
              <button
                type="button"
                className="tac-btn tac-btn-sm"
                onClick={onClose}
                aria-label="Close loot drawer"
              >
                Close
              </button>
            )}
          </div>
        </div>

        {activeOp && activeOpEnc && activeRigSpace && activePackSpace && (
          <div className="armory-meters-row" style={{ width: '100%' }}>
            <div className="weight-meter" style={{ flex: 1, minWidth: 115 }}>
              <div className="weight-meter-row mono">
                <span className="dim">Weight</span>
                <span>
                  {formatKg(activeOpEnc.carriedWeightG)}/{formatKg(activeOpEnc.maxWeightG)}
                </span>
              </div>
              <div className="tac-bar">
                <div
                  className={`tac-bar-fill ${activeWeightBar}`}
                  style={{ width: `${Math.min(100, activeWeightPct)}%` }}
                />
              </div>
            </div>
            <div className="weight-meter" style={{ flex: 1, minWidth: 115 }}>
              <div className="weight-meter-row mono">
                <span className="dim">Rig / Pack</span>
                <span>
                  {activeRigSpace.usedSlots}/{activeRigSpace.maxSlots}s · {activePackSpace.usedSlots}/{activePackSpace.maxSlots}s
                </span>
              </div>
              <div className="tac-bar">
                <div
                  className={`tac-bar-fill ${activePackPct >= 100 ? 'amber' : 'cyan'}`}
                  style={{ width: `${Math.min(100, activePackPct)}%` }}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Compact 4-Operator Strip */}
      <div className="loot-squad-strip" role="group" aria-label="Squad carry status">
        {operators.map((op) => {
          const roleDef = getRoleDef(op.role);
          const isSelected = op.id === activeOperatorId;
          const isActive = op.status === 'ACTIVE';
          const enc = getOperatorEncumbrance(op, squadLoot);
          const wtRatio = enc.maxWeightG > 0 ? (enc.carriedWeightG / enc.maxWeightG) * 100 : 0;
          const barClass = wtRatio > 100 ? 'crimson' : wtRatio > 70 ? 'amber' : 'emerald';
          return (
            <button
              key={op.id}
              type="button"
              disabled={!isActive || !onSelectOperator}
              className={`loot-squad-chip${isSelected ? ' active' : ''}${!isActive ? ' inactive' : ''}`}
              aria-pressed={isSelected}
              onClick={() => onSelectOperator?.(op.id)}
            >
              <div className="weight-meter-row" style={{ gap: 2 }}>
                <span style={{ fontWeight: 700, fontSize: 10 }}>{roleDef.shortName}</span>
                <span className="mono dim" style={{ fontSize: 9 }}>
                  {(enc.carriedWeightG / 1000).toFixed(1)}kg
                </span>
              </div>
              <div className="tac-bar">
                <div
                  className={`tac-bar-fill ${barClass}`}
                  style={{ width: `${Math.min(100, wtRatio)}%` }}
                />
              </div>
              <span className="mono dim" style={{ fontSize: 9 }}>
                P {enc.lootUsedSlots}/{enc.backpackMaxSlots}s
              </span>
            </button>
          );
        })}
      </div>

      {/* Nearby Container Switcher + Active Container FIRST */}
      {nearbyContainers.length > 1 && onSelectContainer && (
        <div className="filter-pills" role="group" aria-label="Nearby containers">
          {nearbyContainers.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`tac-btn tac-btn-sm${activeContainer?.id === c.id ? ' tac-btn-active' : ''}`}
              onClick={() => onSelectContainer?.(c.id)}
            >
              {c.kind === 'corpse' ? '☠ ' : ''}
              {c.label}
            </button>
          ))}
        </div>
      )}

      {activeContainer && (
        <section
          className="slot-card tac-panel"
          aria-label={`Container ${activeContainer.label}`}
          style={
            activeContainer.kind === 'corpse'
              ? { borderColor: 'var(--crimson-border)' }
              : undefined
          }
        >
          <div className="slot-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span className="tac-section-title">
                {activeContainer.kind === 'corpse'
                  ? `Corpse: ${activeContainer.label}`
                  : activeContainer.label}
              </span>
              {activeContainer.kind === 'intel_desk' && (
                <span className="tac-pill tac-pill-amber">CONTRACT</span>
              )}
              {activeContainer.kind === 'corpse' && (
                <span className="tac-pill tac-pill-crimson">BODY</span>
              )}
            </div>
            <span className="tac-pill tac-pill-muted">
              {activeContainer.searched ? `${activeContainer.items.length} ITEMS` : 'UNSEARCHED'}
            </span>
          </div>

          {!activeContainer.searched ? (
            <div className="slot-header">
              <span className="slot-item-sub">Search container to reveal contents.</span>
              {onSearchContainer && (() => {
                const searchApCost = getSearchContainerApCost(activeOp?.perks);
                return (
                  <button
                    type="button"
                    className="tac-btn tac-btn-sm tac-btn-primary"
                    disabled={!activeOpActive || (activeOp?.ap ?? 0) < searchApCost}
                    onClick={() => onSearchContainer?.(activeContainer.id)}
                  >
                    Search ({searchApCost} AP)
                  </button>
                );
              })()}
            </div>
          ) : containerGroups.length === 0 ? (
            <div className="tac-empty" style={{ padding: 12 }}>
              Container is empty.
            </div>
          ) : (
            <div className="bucket-list">
              {containerGroups.map((group) => {
                const item = group.representative;
                const def = getItemDef(item.defId);
                if (!def) return null;
                const valDef = getValuableDef(item.defId);
                const isContract = valDef?.isContractItem === true;
                const equipSlot = getEquipSlotForItem(item);
                const rigEligible = isRigEligible(item);
                const fitsOp = itemFitsActiveOpWeapon(item, activeOp);
                const canRig =
                  activeOp !== null &&
                  rigEligible &&
                  canFitItemInRig(activeOp.loadout, item, undefined, activeOp.perks);
                const canPack =
                  activeOp !== null &&
                  canFitItemInBackpack(
                    activeOp.id,
                    activeOp.loadout,
                    squadLoot,
                    item,
                    activeOp.perks
                  );

                return (
                  <div
                    key={group.key}
                    className={`armory-stash-row${isContract ? ' contract-item' : ''}`}
                    draggable={activeOpActive}
                    onDragStart={(e) =>
                      writeDragPayload(e, {
                        source: 'container',
                        containerId: activeContainer.id,
                        itemId: item.id,
                        rigEligible,
                      })
                    }
                    onDragEnd={() => setActiveDropZone(null)}
                  >
                    <div className="armory-stash-row-main">
                      <div className="armory-stash-row-info" style={{ cursor: 'default' }}>
                        <div className="armory-stash-row-title">
                          <span className="tac-pill tac-pill-muted">
                            {getCategoryTag(def.category)}
                          </span>
                          <span className="slot-item-name" style={{ fontSize: 12 }}>
                            {def.name}
                          </span>
                          {group.count > 1 && (
                            <span className="armory-qty-badge mono">×{group.count}</span>
                          )}
                          {isContract && <span className="tac-pill tac-pill-amber">CONTRACT</span>}
                          {fitsOp && <span className="tac-pill tac-pill-cyan">FITS</span>}
                        </div>
                        <span className="slot-item-sub mono">{getCompactItemSummary(item)}</span>
                      </div>

                      <div className="armory-stash-row-actions">
                        {equipSlot && (
                          <button
                            type="button"
                            className="tac-btn tac-btn-sm tac-btn-cyan"
                            disabled={!activeOpActive || (activeOp?.ap ?? 0) < 1}
                            onClick={() =>
                              onEquipRaidItem(equipSlot, item.id, 'container', activeContainer.id)
                            }
                          >
                            Equip (1 AP)
                          </button>
                        )}
                        {rigEligible && (
                          <button
                            type="button"
                            className="tac-btn tac-btn-sm tac-btn-cyan"
                            disabled={!activeOpActive || !canRig}
                            onClick={() => onTakeItem(activeContainer.id, item.id, 'rig')}
                          >
                            → Rig
                          </button>
                        )}
                        <button
                          type="button"
                          className="tac-btn tac-btn-sm tac-btn-emerald"
                          disabled={!activeOpActive || !canPack}
                          onClick={() => onTakeItem(activeContainer.id, item.id, 'backpack')}
                        >
                          {equipSlot || rigEligible ? '→ Pack' : 'Take'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Segmented Backpack | Rig & Gear Tabs (also drop zones) */}
      <div className="loot-tab-bar" role="tablist" aria-label="Operator raid inventory">
        <button
          type="button"
          role="tab"
          aria-selected={inventoryTab === 'backpack'}
          className={`loot-tab-btn${inventoryTab === 'backpack' ? ' active' : ''}${
            activeDropZone === 'backpack' ? ' armory-drop-active' : ''
          }`}
          onClick={() => setInventoryTab('backpack')}
          {...makeDropHandlers('backpack')}
        >
          Backpack ({activePackSpace ? `${activePackSpace.usedSlots}/${activePackSpace.maxSlots}s` : '0'})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={inventoryTab === 'rig'}
          className={`loot-tab-btn${inventoryTab === 'rig' ? ' active' : ''}${
            activeDropZone === 'rig' ? ' armory-drop-active' : ''
          }`}
          onClick={() => setInventoryTab('rig')}
          {...makeDropHandlers('rig')}
        >
          Rig &amp; Gear ({activeRigSpace ? `${activeRigSpace.usedSlots}/${activeRigSpace.maxSlots}s` : '0'})
        </button>
      </div>

      {/* Backpack Tab Body */}
      {inventoryTab === 'backpack' && (
        <section
          className={`slot-card tac-panel${activeDropZone === 'backpack' ? ' armory-drop-active' : ''}`}
          aria-label="Carried backpack loot"
          {...makeDropHandlers('backpack')}
        >
          {!activeOp ? (
            <div className="tac-empty" style={{ padding: 12 }}>
              No operator selected.
            </div>
          ) : backpackGroups.length === 0 ? (
            <div className="tac-empty" style={{ padding: 12 }}>
              {activeOp.name}&apos;s backpack is empty.
            </div>
          ) : (
            <div className="bucket-list">
              {backpackGroups.map((group) => {
                const item = group.representative;
                const def = getItemDef(item.defId);
                if (!def) return null;
                const valDef = getValuableDef(item.defId);
                const isContract = valDef?.isContractItem === true;
                const equipSlot = getEquipSlotForItem(item);
                const rigEligible = isRigEligible(item);
                const fitsOp = itemFitsActiveOpWeapon(item, activeOp);
                const canMoveToRig =
                  rigEligible &&
                  canFitItemInRig(activeOp.loadout, item, undefined, activeOp.perks);
                const isLoadedMag =
                  getMagDef(item.defId) !== undefined &&
                  (item.loadedCount ?? 0) > 0;
                const slotSize = getItemSlotSize(item);

                return (
                  <div
                    key={group.key}
                    className={`armory-stash-row${isContract ? ' contract-item' : ''}`}
                    draggable={activeOpActive && rigEligible}
                    onDragStart={(e) => {
                      if (rigEligible) {
                        writeDragPayload(e, {
                          source: 'backpack',
                          itemId: item.id,
                          rigEligible,
                        });
                      }
                    }}
                    onDragEnd={() => setActiveDropZone(null)}
                  >
                    <div className="armory-stash-row-main" style={{ flexWrap: 'wrap' }}>
                      <div className="armory-stash-row-info" style={{ cursor: 'default' }}>
                        <div className="armory-stash-row-title">
                          <span className="tac-pill tac-pill-muted">
                            {getCategoryTag(def.category)}
                          </span>
                          <span className="slot-item-name" style={{ fontSize: 12 }}>
                            {def.name}
                          </span>
                          {group.count > 1 && (
                            <span className="armory-qty-badge mono">×{group.count}</span>
                          )}
                          {isContract && <span className="tac-pill tac-pill-amber">CONTRACT</span>}
                          {fitsOp && <span className="tac-pill tac-pill-cyan">FITS</span>}
                        </div>
                        <span className="slot-item-sub mono">{getCompactItemSummary(item)}</span>
                      </div>

                      <div className="armory-stash-row-actions">
                        {equipSlot && (
                          <button
                            type="button"
                            className="tac-btn tac-btn-sm tac-btn-cyan"
                            disabled={!activeOpActive || activeOp.ap < 1}
                            onClick={() => onEquipRaidItem(equipSlot, item.id, 'backpack')}
                          >
                            Equip (1 AP)
                          </button>
                        )}
                        {rigEligible && (
                          <button
                            type="button"
                            className="tac-btn tac-btn-sm tac-btn-cyan"
                            disabled={!activeOpActive || !canMoveToRig}
                            onClick={() => onTransferRaidItem(item.id, 'rig')}
                          >
                            → Rig
                          </button>
                        )}
                        {isLoadedMag && (
                          <button
                            type="button"
                            className="tac-btn tac-btn-sm tac-btn-danger"
                            disabled={!activeOpActive || activeOp.ap < unloadAp}
                            onClick={() => onUnloadMag(item.id)}
                          >
                            Unload
                          </button>
                        )}
                        <button
                          type="button"
                          className="tac-btn tac-btn-sm tac-btn-danger"
                          disabled={!activeOpActive}
                          onClick={() => onDropItem(item.id)}
                        >
                          Drop
                        </button>
                      </div>
                    </div>

                    {otherActiveOps.length > 0 && (
                      <div
                        className="carrier-pills"
                        style={{ padding: '0 9px 7px' }}
                        role="group"
                        aria-label={`Pass ${def.name} to teammate`}
                      >
                        <span
                          className="dim"
                          style={{ fontSize: 10, alignSelf: 'center', marginRight: 2 }}
                        >
                          Pass to:
                        </span>
                        {otherActiveOps.map((op) => {
                          const roleDef = getRoleDef(op.role);
                          const packSpace = getOperatorBackpackSpace(
                            op.id,
                            op.loadout,
                            squadLoot,
                            op.perks
                          );
                          const noRoom = packSpace.freeSlots < slotSize;
                          return (
                            <button
                              key={op.id}
                              type="button"
                              className="tac-btn tac-btn-sm"
                              style={{ minHeight: 26, padding: '0 7px', fontSize: 10 }}
                              disabled={noRoom}
                              title={noRoom ? 'Not enough backpack slots' : undefined}
                              onClick={() => onReassignCarrier(item.id, op.id)}
                            >
                              {roleDef.shortName} ({packSpace.usedSlots}/{packSpace.maxSlots})
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Rig & Gear Tab Body */}
      {inventoryTab === 'rig' && (
        <section
          className={`slot-card tac-panel${activeDropZone === 'rig' ? ' armory-drop-active' : ''}`}
          aria-label="Active operator rig and gear"
          {...makeDropHandlers('rig')}
        >
          {!activeOp ? (
            <div className="tac-empty" style={{ padding: 12 }}>
              No operator selected.
            </div>
          ) : (
            <>
              <div className="loot-equipped-grid">
                <div className="loot-equipped-chip">
                  <span className="stat-kv-label">Weapon</span>
                  <span className="slot-item-name" style={{ fontSize: 11 }}>
                    {activeWeaponDef?.shortName ?? 'None'}
                  </span>
                  <span className="slot-item-sub mono" style={{ fontSize: 10 }}>
                    {activeWeaponDef ? `${effMagCapacity}rd` : '—'}
                  </span>
                </div>
                <div className="loot-equipped-chip">
                  <span className="stat-kv-label">Helmet</span>
                  <span className="slot-item-name" style={{ fontSize: 11 }}>
                    {helmetDef?.shortName ?? 'None'}
                  </span>
                  <span className="slot-item-sub mono" style={{ fontSize: 10 }}>
                    {helmet && helmetDef
                      ? `C${helmetDef.armorClass} ${helmet.durability ?? helmetDef.maxDurability}`
                      : '—'}
                  </span>
                </div>
                <div className="loot-equipped-chip">
                  <span className="stat-kv-label">Vest</span>
                  <span className="slot-item-name" style={{ fontSize: 11 }}>
                    {vestDef?.shortName ?? 'None'}
                  </span>
                  <span className="slot-item-sub mono" style={{ fontSize: 10 }}>
                    {vest && vestDef
                      ? `C${vestDef.armorClass} ${vest.durability ?? vestDef.maxDurability}`
                      : '—'}
                  </span>
                </div>
                <div className="loot-equipped-chip">
                  <span className="stat-kv-label">Rig</span>
                  <span className="slot-item-name" style={{ fontSize: 11 }}>
                    {rigDef?.shortName ?? 'Pockets'}
                  </span>
                  <span className="slot-item-sub mono" style={{ fontSize: 10 }}>
                    {activeRigSpace ? `${activeRigSpace.usedSlots}/${activeRigSpace.maxSlots}s` : '—'}
                  </span>
                </div>
                <div className="loot-equipped-chip">
                  <span className="stat-kv-label">Pack</span>
                  <span className="slot-item-name" style={{ fontSize: 11 }}>
                    {packDef?.shortName ?? 'Pouch'}
                  </span>
                  <span className="slot-item-sub mono" style={{ fontSize: 10 }}>
                    {activePackSpace
                      ? `${activePackSpace.usedSlots}/${activePackSpace.maxSlots}s`
                      : '—'}
                  </span>
                </div>
              </div>

              {activeOp.loadout.rigMags.length +
                activeOp.loadout.ammoPool.length +
                activeOp.loadout.meds.length +
                (activeOp.loadout.throwables?.length ?? 0) +
                (activeOp.loadout.keys?.length ?? 0) ===
              0 ? (
                <div className="tac-empty" style={{ padding: 12 }}>
                  Rig and pockets are empty.
                </div>
              ) : (
                <div className="bucket-list">
                  {activeOp.loadout.rigMags.map((mag) => {
                    const magDef = getMagDef(mag.defId);
                    const loadedCount = Math.max(0, Math.trunc(mag.loadedCount ?? 0));
                    const ammoDef = mag.loadedAmmoDefId
                      ? getAmmoDef(mag.loadedAmmoDefId)
                      : undefined;
                    const isCompat =
                      activeWeaponDef !== undefined &&
                      isMagCompatibleWithWeapon(mag.defId, activeWeaponDef.id);
                    const isActiveMag = activeOp.activeMagItemId === mag.id;
                    const canMoveToPack = canFitItemInBackpack(
                      activeOp.id,
                      activeOp.loadout,
                      squadLoot,
                      mag,
                      activeOp.perks
                    );
                    return (
                      <div
                        key={mag.id}
                        className="slot-item-row"
                        draggable={activeOpActive}
                        onDragStart={(e) =>
                          writeDragPayload(e, { source: 'rig', itemId: mag.id })
                        }
                        onDragEnd={() => setActiveDropZone(null)}
                      >
                        <div className="slot-item-meta">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                            <span className="slot-item-name" style={{ fontSize: 12 }}>
                              {magDef?.shortName ?? mag.defId}
                            </span>
                            <span className="slot-badge mono">{getItemSlotSize(mag)}s</span>
                            {isActiveMag && <span className="tac-pill tac-pill-amber">IN GUN</span>}
                            {activeWeaponDef && !isCompat && (
                              <span className="tac-pill tac-pill-crimson">NO FIT</span>
                            )}
                          </div>
                          <span className="slot-item-sub mono">
                            {loadedCount}/{magDef?.capacity ?? '?'}
                            {ammoDef ? ` ${ammoDef.grade.toUpperCase()}` : ' EMPTY'}
                          </span>
                        </div>
                        <div className="slot-actions">
                          {loadedCount > 0 && (
                            <button
                              type="button"
                              className="tac-btn tac-btn-sm tac-btn-danger"
                              disabled={!activeOpActive || activeOp.ap < unloadAp}
                              onClick={() => onUnloadMag(mag.id)}
                            >
                              Unload ({unloadAp} AP)
                            </button>
                          )}
                          <button
                            type="button"
                            className="tac-btn tac-btn-sm"
                            disabled={!activeOpActive || !canMoveToPack}
                            onClick={() => onTransferRaidItem(mag.id, 'backpack')}
                          >
                            → Pack
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  {activeOp.loadout.ammoPool.map((stack) => {
                    const ammoDef = getAmmoDef(stack.defId);
                    const canMoveToPack = canFitItemInBackpack(
                      activeOp.id,
                      activeOp.loadout,
                      squadLoot,
                      stack,
                      activeOp.perks
                    );
                    return (
                      <div
                        key={stack.id}
                        className="slot-item-row"
                        draggable={activeOpActive}
                        onDragStart={(e) =>
                          writeDragPayload(e, { source: 'rig', itemId: stack.id })
                        }
                        onDragEnd={() => setActiveDropZone(null)}
                      >
                        <div className="slot-item-meta">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                            <span className="slot-item-name" style={{ fontSize: 12 }}>
                              {ammoDef?.shortName ?? stack.defId}
                            </span>
                            <span className="slot-badge mono">{getItemSlotSize(stack)}s</span>
                          </div>
                          <span className="slot-item-sub mono">x{stack.quantity ?? 0} rd</span>
                        </div>
                        <button
                          type="button"
                          className="tac-btn tac-btn-sm"
                          disabled={!activeOpActive || !canMoveToPack}
                          onClick={() => onTransferRaidItem(stack.id, 'backpack')}
                        >
                          → Pack
                        </button>
                      </div>
                    );
                  })}

                  {activeOp.loadout.meds.map((med) => {
                    const medDef = getMedDef(med.defId);
                    const canMoveToPack = canFitItemInBackpack(
                      activeOp.id,
                      activeOp.loadout,
                      squadLoot,
                      med,
                      activeOp.perks
                    );
                    return (
                      <div
                        key={med.id}
                        className="slot-item-row"
                        draggable={activeOpActive}
                        onDragStart={(e) =>
                          writeDragPayload(e, { source: 'rig', itemId: med.id })
                        }
                        onDragEnd={() => setActiveDropZone(null)}
                      >
                        <div className="slot-item-meta">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                            <span className="slot-item-name" style={{ fontSize: 12 }}>
                              {medDef?.shortName ?? med.defId}
                            </span>
                            <span className="slot-badge mono">{getItemSlotSize(med)}s</span>
                          </div>
                          <span className="slot-item-sub mono">
                            {med.charges ?? medDef?.charges ?? 1}/{medDef?.charges ?? 1} chg
                          </span>
                        </div>
                        <button
                          type="button"
                          className="tac-btn tac-btn-sm"
                          disabled={!activeOpActive || !canMoveToPack}
                          onClick={() => onTransferRaidItem(med.id, 'backpack')}
                        >
                          → Pack
                        </button>
                      </div>
                    );
                  })}

                  {(activeOp.loadout.throwables ?? []).map((gren) => {
                    const tDef = getThrowableDef(gren.defId);
                    const canMoveToPack = canFitItemInBackpack(
                      activeOp.id,
                      activeOp.loadout,
                      squadLoot,
                      gren,
                      activeOp.perks
                    );
                    return (
                      <div
                        key={gren.id}
                        className="slot-item-row"
                        draggable={activeOpActive}
                        onDragStart={(e) =>
                          writeDragPayload(e, { source: 'rig', itemId: gren.id })
                        }
                        onDragEnd={() => setActiveDropZone(null)}
                      >
                        <div className="slot-item-meta">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                            <span className="slot-item-name" style={{ fontSize: 12 }}>
                              {tDef?.shortName ?? gren.defId}
                            </span>
                            <span className="slot-badge mono">{getItemSlotSize(gren)}s</span>
                          </div>
                          <span className="slot-item-sub mono">
                            {tDef ? `${tDef.throwableKind.toUpperCase()} · ${tDef.apCost} AP` : 'GREN'}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="tac-btn tac-btn-sm"
                          disabled={!activeOpActive || !canMoveToPack}
                          onClick={() => onTransferRaidItem(gren.id, 'backpack')}
                        >
                          → Pack
                        </button>
                      </div>
                    );
                  })}

                  {(activeOp.loadout.keys ?? []).map((keyItem) => {
                    const kDef = getKeyDef(keyItem.defId);
                    const uses = keyItem.charges ?? kDef?.maxUses ?? 1;
                    const canMoveToPack = canFitItemInBackpack(
                      activeOp.id,
                      activeOp.loadout,
                      squadLoot,
                      keyItem,
                      activeOp.perks
                    );
                    return (
                      <div
                        key={keyItem.id}
                        className="slot-item-row"
                        draggable={activeOpActive}
                        onDragStart={(e) =>
                          writeDragPayload(e, { source: 'rig', itemId: keyItem.id })
                        }
                        onDragEnd={() => setActiveDropZone(null)}
                      >
                        <div className="slot-item-meta">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                            <span className="slot-item-name" style={{ fontSize: 12 }}>
                              {kDef?.shortName ?? keyItem.defId}
                            </span>
                            <span className="slot-badge mono">{getItemSlotSize(keyItem)}s</span>
                          </div>
                          <span className="slot-item-sub mono">
                            {kDef ? `${uses}/${kDef.maxUses} uses · ${kDef.zoneId.toUpperCase()}` : 'KEY'}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="tac-btn tac-btn-sm"
                          disabled={!activeOpActive || !canMoveToPack}
                          onClick={() => onTransferRaidItem(keyItem.id, 'backpack')}
                        >
                          → Pack
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>
      )}
    </>
  );

  if (isInline) {
    return <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>{content}</div>;
  }

  return (
    <aside className="loot-drawer-overlay" aria-label="Squad loot drawer">
      {content}
    </aside>
  );
};
