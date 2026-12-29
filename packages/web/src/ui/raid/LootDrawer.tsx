import React from 'react';
import {
  canFitItemInBackpack,
  canFitItemInRig,
  getAmmoDef,
  getArmorDef,
  getBackpackDef,
  getItemDef,
  getItemInstanceWeightG,
  getItemSlotSize,
  getMagDef,
  getMedDef,
  getModDef,
  getOperatorBackpackSpace,
  getOperatorEncumbrance,
  getOperatorRigSpace,
  getRigDef,
  getRoleDef,
  getUnloadMagApCost,
  getValuableDef,
  getWeaponDef,
} from '@flatov/sim';
import type {
  EntityId,
  EquipmentSlot,
  ItemInstance,
  ItemInstanceId,
  LootContainer,
  OperatorState,
  ReloadMode,
} from '@flatov/sim';

export interface LootDrawerProps {
  open: boolean;
  isInline?: boolean;
  reloadMode: ReloadMode;
  operators: OperatorState[];
  activeOperatorId: EntityId | null;
  squadLoot: ItemInstance[];
  activeContainer: LootContainer | null;
  nearbyContainers?: LootContainer[];
  onClose?: () => void;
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

function formatKg(grams: number): string {
  return `${(grams / 1000).toFixed(1)} kg`;
}

function describeItemMeta(item: ItemInstance): string {
  const def = getItemDef(item.defId);
  if (!def) return item.defId;
  const parts: string[] = [`${getItemSlotSize(item)}s`, formatKg(getItemInstanceWeightG(item))];
  if (def.category === 'ammo') {
    parts.push(`x${item.quantity ?? 0}`);
  } else if (def.category === 'valuable') {
    parts.push(`${def.valueCredits * Math.max(1, item.quantity ?? 1)} ₽`);
  } else if (def.category === 'magazine') {
    const loaded = item.loadedCount ?? 0;
    const ammoDef = item.loadedAmmoDefId ? getAmmoDef(item.loadedAmmoDefId) : undefined;
    parts.push(`${loaded}/${def.capacity}${ammoDef ? ` ${ammoDef.grade.toUpperCase()}` : ''}`);
  } else if (def.category === 'armor' || def.category === 'helmet') {
    const armorDef = getArmorDef(def.id);
    if (armorDef) {
      parts.push(
        `C${armorDef.armorClass} · ${item.durability ?? armorDef.maxDurability}/${item.maxDurability ?? armorDef.maxDurability}`
      );
    }
  } else if (def.category === 'rig') {
    const rigDef = getRigDef(def.id);
    if (rigDef) {
      parts.push(`+${rigDef.rigSlots}s · +${(rigDef.carryBonusG / 1000).toFixed(0)}kg`);
    }
  } else if (def.category === 'backpack') {
    const packDef = getBackpackDef(def.id);
    if (packDef) {
      parts.push(`+${packDef.backpackSlots}s · +${(packDef.carryBonusG / 1000).toFixed(0)}kg`);
    }
  } else if (def.category === 'med') {
    const medDef = getMedDef(def.id);
    if (medDef) {
      parts.push(`${item.charges ?? medDef.charges}/${medDef.charges} chg`);
    }
  } else if (def.category === 'mod') {
    const modDef = getModDef(def.id);
    if (modDef) parts.push(modDef.slot.toUpperCase());
  } else if (def.category === 'weapon') {
    const wpnDef = getWeaponDef(def.id);
    if (wpnDef) {
      parts.push(
        `${wpnDef.weaponClass.toUpperCase()} · ${wpnDef.snapAp}/${wpnDef.aimedAp}/${wpnDef.burstCount > 0 ? `${wpnDef.burstAp}×${wpnDef.burstCount}` : '—'} AP`
      );
    }
  }
  return parts.join(' · ');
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
  return def.category === 'med' || def.category === 'ammo' || def.category === 'magazine';
}

export const LootDrawer: React.FC<LootDrawerProps> = ({
  open,
  isInline = false,
  reloadMode,
  operators,
  activeOperatorId,
  squadLoot,
  activeContainer,
  nearbyContainers = [],
  onClose,
  onSelectContainer,
  onSearchContainer,
  onTakeItem,
  onEquipRaidItem,
  onTransferRaidItem,
  onUnloadMag,
  onReassignCarrier,
  onDropItem,
}) => {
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

  const totalCarriedG = liveOperators.reduce(
    (sum, op) => sum + getOperatorEncumbrance(op, squadLoot).carriedWeightG,
    0
  );
  const totalCapacityG = liveOperators.reduce(
    (sum, op) => sum + getOperatorEncumbrance(op, squadLoot).maxWeightG,
    0
  );
  const pooledRawPct = totalCapacityG > 0 ? (totalCarriedG / totalCapacityG) * 100 : 0;
  const pooledBarClass = pooledRawPct > 100 ? 'crimson' : pooledRawPct > 70 ? 'amber' : 'cyan';

  const content = (
    <>
      <div className="drawer-header">
        <div>
          <h2
            style={{
              margin: 0,
              fontSize: 15,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
            }}
          >
            {activeOp ? `${activeOp.name}'s Gear & Loot` : 'Gear & Loot Manifest'}
          </h2>
          <div className="slot-item-sub mono">
            {activeOp && activeOpEnc
              ? `${activeOpLoot.length} pack item${activeOpLoot.length === 1 ? '' : 's'} · ${formatKg(activeOpEnc.carriedWeightG)} / ${formatKg(activeOpEnc.maxWeightG)}`
              : `${squadLoot.length} squad loot item${squadLoot.length === 1 ? '' : 's'} · ${formatKg(totalCarriedG)} / ${formatKg(totalCapacityG)}`}
          </div>
        </div>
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

      {/* Pooled & Per-Operator Carry Weight + Rig/Backpack Slot Bars */}
      <section className="slot-card tac-panel" aria-label="Carry weights and slot capacities">
        <div className="weight-meter">
          <div className="weight-meter-row">
            <span className="tac-section-title">Pooled Squad Weight</span>
            <span className="mono">
              {formatKg(totalCarriedG)} / {formatKg(totalCapacityG)}
            </span>
          </div>
          <div className="tac-bar tac-bar-lg">
            <div
              className={`tac-bar-fill ${pooledBarClass}`}
              style={{ width: `${Math.min(100, pooledRawPct)}%` }}
            />
          </div>
        </div>

        <div className="dock-grid-2">
          {operators.map((op) => {
            const roleDef = getRoleDef(op.role);
            const isSelected = op.id === activeOperatorId;
            const enc = getOperatorEncumbrance(op, squadLoot);
            const wtRatio = enc.maxWeightG > 0 ? (enc.carriedWeightG / enc.maxWeightG) * 100 : 0;
            const slotRatio =
              enc.backpackMaxSlots > 0 ? (enc.lootUsedSlots / enc.backpackMaxSlots) * 100 : 0;
            const barClass = wtRatio > 100 ? 'crimson' : wtRatio > 70 ? 'amber' : 'emerald';
            return (
              <div
                key={op.id}
                className="weight-meter"
                style={{
                  opacity: op.status === 'ACTIVE' ? 1 : 0.45,
                  padding: '4px 6px',
                  borderRadius: 6,
                  border: isSelected ? '1px solid var(--cyan)' : '1px solid transparent',
                  background: isSelected ? 'rgba(56, 189, 248, 0.08)' : undefined,
                }}
              >
                <div className="weight-meter-row">
                  <span style={{ color: isSelected ? 'var(--cyan)' : undefined }}>
                    {roleDef.shortName}
                    {isSelected ? ' · ACTIVE' : ''}
                  </span>
                  <span className="mono">
                    {formatKg(enc.carriedWeightG)}/{formatKg(enc.maxWeightG)}
                  </span>
                </div>
                <div className="tac-bar">
                  <div
                    className={`tac-bar-fill ${barClass}`}
                    style={{ width: `${Math.min(100, wtRatio)}%` }}
                  />
                </div>
                <div className="weight-meter-row mono" style={{ fontSize: 10 }}>
                  <span className="dim">Rig {enc.rigUsedSlots}/{enc.rigMaxSlots}s</span>
                  <span className={slotRatio >= 100 ? 'text-amber' : 'dim'}>
                    Pack {enc.lootUsedSlots}/{enc.backpackMaxSlots}s
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Active Operator Rig & Equipped Load-Bearing Gear */}
      {activeOp && activeRigSpace && activePackSpace && (
        <section className="slot-card tac-panel" aria-label="Active operator rig and gear">
          <div className="slot-header">
            <span className="tac-section-title">{activeOp.name}&apos;s Rig &amp; Gear</span>
            <span className="mono dim" style={{ fontSize: 10 }}>
              Rig {activeRigSpace.usedSlots}/{activeRigSpace.maxSlots}s · Pack{' '}
              {activePackSpace.usedSlots}/{activePackSpace.maxSlots}s
            </span>
          </div>

          <div className="mod-chips mono" style={{ fontSize: 10 }}>
            <span className="tac-pill tac-pill-muted">
              Wpn: {activeOp.loadout.weapon ? (getWeaponDef(activeOp.loadout.weapon.defId)?.shortName ?? '—') : 'None'}
            </span>
            <span className="tac-pill tac-pill-cyan">
              Rig: {activeOp.loadout.rig ? (getRigDef(activeOp.loadout.rig.defId)?.shortName ?? '—') : 'Pockets'}
            </span>
            <span className="tac-pill tac-pill-emerald">
              Pack: {activeOp.loadout.backpack ? (getBackpackDef(activeOp.loadout.backpack.defId)?.shortName ?? '—') : 'Pouch'}
            </span>
          </div>

          {activeOp.loadout.rigMags.length +
            activeOp.loadout.meds.length +
            activeOp.loadout.ammoPool.length ===
          0 ? (
            <div className="slot-item-sub dim">Rig and pockets are empty.</div>
          ) : (
            <div className="bucket-list">
              {activeOp.loadout.rigMags.map((mag) => {
                const magDef = getMagDef(mag.defId);
                const loadedCount = Math.max(0, Math.trunc(mag.loadedCount ?? 0));
                const ammoDef = mag.loadedAmmoDefId ? getAmmoDef(mag.loadedAmmoDefId) : undefined;
                const canMoveToPack = canFitItemInBackpack(
                  activeOp.id,
                  activeOp.loadout,
                  squadLoot,
                  mag,
                  activeOp.perks
                );
                return (
                  <div key={mag.id} className="slot-item-row">
                    <div className="slot-item-meta">
                      <span className="slot-item-name" style={{ fontSize: 12 }}>
                        {magDef?.shortName ?? mag.defId}
                        {activeOp.activeMagItemId === mag.id ? ' [IN GUN]' : ''}
                      </span>
                      <span className="slot-item-sub mono">
                        {getItemSlotSize(mag)}s · {loadedCount}/{magDef?.capacity ?? '?'}
                        {ammoDef ? ` ${ammoDef.grade.toUpperCase()}` : ' EMPTY'}
                      </span>
                    </div>
                    <div className="slot-actions">
                      {reloadMode === 'magazines' && loadedCount > 0 && (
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
                  <div key={stack.id} className="slot-item-row">
                    <div className="slot-item-meta">
                      <span className="slot-item-name" style={{ fontSize: 12 }}>
                        {ammoDef?.shortName ?? stack.defId}
                      </span>
                      <span className="slot-item-sub mono">
                        {getItemSlotSize(stack)}s · x{stack.quantity ?? 0} rd
                      </span>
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
                  <div key={med.id} className="slot-item-row">
                    <div className="slot-item-meta">
                      <span className="slot-item-name" style={{ fontSize: 12 }}>
                        {medDef?.shortName ?? med.defId}
                      </span>
                      <span className="slot-item-sub mono">
                        {getItemSlotSize(med)}s · {med.charges ?? medDef?.charges ?? 1}/
                        {medDef?.charges ?? 1} chg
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
            </div>
          )}
        </section>
      )}

      {/* Nearby Container Switcher */}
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

      {/* Active Searched Container / CorpseContainer */}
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
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <span className="slot-item-sub">Search container to reveal contents.</span>
              {onSearchContainer && (
                <button
                  type="button"
                  className="tac-btn tac-btn-sm tac-btn-primary"
                  disabled={!activeOpActive || (activeOp?.ap ?? 0) < 3}
                  onClick={() => onSearchContainer?.(activeContainer.id)}
                >
                  Search (3 AP)
                </button>
              )}
            </div>
          ) : activeContainer.items.length === 0 ? (
            <div className="tac-empty">Container is empty.</div>
          ) : (
            <div className="bucket-list">
              {activeContainer.items.map((item) => {
                const def = getItemDef(item.defId);
                const valDef = getValuableDef(item.defId);
                const isContract = valDef?.isContractItem === true;
                const equipSlot = getEquipSlotForItem(item);
                const canRig =
                  activeOp !== null &&
                  isRigEligible(item) &&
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
                    key={item.id}
                    className={`loot-item-card${isContract ? ' intel' : ''}`}
                  >
                    <div className="slot-header">
                      <div style={{ minWidth: 0 }}>
                        <div className="slot-item-name">{def?.name ?? item.defId}</div>
                        <div className="slot-item-sub mono">{describeItemMeta(item)}</div>
                      </div>
                      <div className="slot-actions">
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
                        {isRigEligible(item) && (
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
                          {equipSlot || isRigEligible(item) ? '→ Pack' : 'Take'}
                        </button>
                      </div>
                    </div>
                    {isContract && (
                      <span className="tac-pill tac-pill-amber" style={{ alignSelf: 'flex-start' }}>
                        OBJECTIVE: INTEL FOLDER
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Active Operator Backpack Loot List */}
      <section
        className="dock-section"
        style={{ borderTop: 0, paddingTop: 0 }}
        aria-label="Carried backpack loot"
      >
        <span className="tac-section-title">
          {activeOp ? `${activeOp.name}'s Backpack Loot (${activeOpLoot.length})` : 'Backpack Loot (0)'}
        </span>
        {!activeOp ? (
          <div className="tac-empty">No operator selected.</div>
        ) : activeOpLoot.length === 0 ? (
          <div className="tac-empty">{activeOp.name}&apos;s backpack is empty.</div>
        ) : (
          <div className="bucket-list">
            {activeOpLoot.map((item) => {
              const def = getItemDef(item.defId);
              const valDef = getValuableDef(item.defId);
              const isContract = valDef?.isContractItem === true;
              const equipSlot = getEquipSlotForItem(item);
              const canMoveToRig =
                isRigEligible(item) &&
                canFitItemInRig(activeOp.loadout, item, undefined, activeOp.perks);
              const isLoadedMag =
                reloadMode === 'magazines' &&
                getMagDef(item.defId) !== undefined &&
                (item.loadedCount ?? 0) > 0;
              const slotSize = getItemSlotSize(item);

              return (
                <div
                  key={item.id}
                  className={`loot-item-card${isContract ? ' intel' : ''}`}
                >
                  <div className="slot-header">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span className="slot-item-name">{def?.name ?? item.defId}</span>
                        {isContract && <span className="tac-pill tac-pill-amber">CONTRACT</span>}
                      </div>
                      <div className="slot-item-sub mono">{describeItemMeta(item)}</div>
                    </div>
                    <div className="slot-actions">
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
                      {isRigEligible(item) && (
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
                      role="group"
                      aria-label={`Pass ${def?.name ?? item.defId} to teammate`}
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
                            style={{ minHeight: 28, padding: '0 8px', fontSize: 10 }}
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
