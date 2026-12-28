import React from 'react';
import { getAmmoDef, getArmorDef, getItemDef, getMedDef, getModDef, getRoleDef, getValuableDef } from '@flatov/sim';
import type { EntityId, ItemInstance, ItemInstanceId, LootContainer, OperatorState } from '@flatov/sim';

export interface LootDrawerProps {
  open: boolean;
  isInline?: boolean;
  operators: OperatorState[];
  activeOperatorId: EntityId | null;
  squadLoot: ItemInstance[];
  activeContainer: LootContainer | null;
  nearbyContainers?: LootContainer[];
  onClose?: () => void;
  onSelectContainer?: (containerId: EntityId) => void;
  onSearchContainer?: (containerId: EntityId) => void;
  onTakeItem: (containerId: EntityId, itemId: ItemInstanceId) => void;
  onReassignCarrier: (itemId: ItemInstanceId, newCarrierOperatorId: EntityId) => void;
  onDropItem: (itemId: ItemInstanceId) => void;
}

function itemWeightG(item: ItemInstance): number {
  const def = getItemDef(item.defId);
  if (!def) return 0;
  let total = def.category === 'ammo' || def.category === 'valuable'
    ? def.weightG * Math.max(1, item.quantity ?? 1)
    : def.weightG;
  if (item.attachedMods?.muzzle) {
    total += itemWeightG(item.attachedMods.muzzle);
  }
  if (item.attachedMods?.optic) {
    total += itemWeightG(item.attachedMods.optic);
  }
  if (def.category === 'magazine' && (item.loadedCount ?? 0) > 0 && item.loadedAmmoDefId) {
    const ammoDef = getAmmoDef(item.loadedAmmoDefId);
    if (ammoDef) {
      total += ammoDef.weightG * (item.loadedCount ?? 0);
    }
  }
  return total;
}

function operatorCarriedWeightG(op: OperatorState, squadLoot: ItemInstance[]): number {
  let total = 0;
  if (op.loadout.weapon) total += itemWeightG(op.loadout.weapon);
  if (op.loadout.helmet) total += itemWeightG(op.loadout.helmet);
  if (op.loadout.vest) total += itemWeightG(op.loadout.vest);
  for (const m of op.loadout.meds) total += itemWeightG(m);
  for (const a of op.loadout.ammoPool) total += itemWeightG(a);
  for (const mag of op.loadout.rigMags) total += itemWeightG(mag);
  for (const loot of squadLoot) {
    if (loot.carrierOperatorId === op.id) total += itemWeightG(loot);
  }
  return total;
}

function formatKg(grams: number): string {
  return `${(grams / 1000).toFixed(1)} kg`;
}

function describeItemMeta(item: ItemInstance): string {
  const def = getItemDef(item.defId);
  if (!def) return item.defId;
  const parts: string[] = [formatKg(itemWeightG(item))];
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
      parts.push(`C${armorDef.armorClass} · ${item.durability ?? armorDef.maxDurability}/${item.maxDurability ?? armorDef.maxDurability}`);
    }
  } else if (def.category === 'med') {
    const medDef = getMedDef(def.id);
    if (medDef) {
      parts.push(`${item.charges ?? medDef.charges}/${medDef.charges} chg`);
    }
  } else if (def.category === 'mod') {
    const modDef = getModDef(def.id);
    if (modDef) parts.push(modDef.slot.toUpperCase());
  }
  return parts.join(' · ');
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
  onSelectContainer,
  onSearchContainer,
  onTakeItem,
  onReassignCarrier,
  onDropItem,
}) => {
  if (!open && !isInline) {
    return null;
  }

  const liveOperators = operators.filter((op) => op.status === 'ACTIVE');
  const activeOp = operators.find((op) => op.id === activeOperatorId) ?? null;
  const totalCarriedG = liveOperators.reduce(
    (sum, op) => sum + operatorCarriedWeightG(op, squadLoot),
    0
  );
  const totalCapacityG = liveOperators.reduce((sum, op) => sum + op.carryCapacityG, 0);
  const pooledRawPct = totalCapacityG > 0 ? (totalCarriedG / totalCapacityG) * 100 : 0;
  const pooledBarClass = pooledRawPct > 100 ? 'crimson' : pooledRawPct > 70 ? 'amber' : 'cyan';

  const content = (
    <>
      <div className="drawer-header">
        <div>
          <h2 style={{ margin: 0, fontSize: 15, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            Squad Loot Manifest
          </h2>
          <div className="slot-item-sub mono">
            {squadLoot.length} item{squadLoot.length === 1 ? '' : 's'} · {formatKg(totalCarriedG)} / {formatKg(totalCapacityG)}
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

      {/* Pooled & Per-Operator Carry Bars */}
      <section className="slot-card tac-panel" aria-label="Carry weights">
        <div className="weight-meter">
          <div className="weight-meter-row">
            <span className="tac-section-title">Pooled Squad Weight</span>
            <span className="mono">{formatKg(totalCarriedG)} / {formatKg(totalCapacityG)}</span>
          </div>
          <div className="tac-bar tac-bar-lg">
            <div className={`tac-bar-fill ${pooledBarClass}`} style={{ width: `${Math.min(100, pooledRawPct)}%` }} />
          </div>
        </div>

        <div className="dock-grid-2">
          {operators.map((op) => {
            const roleDef = getRoleDef(op.role);
            const wt = operatorCarriedWeightG(op, squadLoot);
            const ratio = op.carryCapacityG > 0 ? (wt / op.carryCapacityG) * 100 : 0;
            const barClass = ratio > 100 ? 'crimson' : ratio > 70 ? 'amber' : 'emerald';
            return (
              <div key={op.id} className="weight-meter" style={{ opacity: op.status === 'ACTIVE' ? 1 : 0.45 }}>
                <div className="weight-meter-row">
                  <span>{roleDef.shortName}</span>
                  <span className="mono">{formatKg(wt)}/{formatKg(op.carryCapacityG)}</span>
                </div>
                <div className="tac-bar">
                  <div className={`tac-bar-fill ${barClass}`} style={{ width: `${Math.min(100, ratio)}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </section>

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
          style={activeContainer.kind === 'corpse' ? { borderColor: 'var(--crimson-border)' } : undefined}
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
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span className="slot-item-sub">Search container to reveal contents.</span>
              {onSearchContainer && (
                <button
                  type="button"
                  className="tac-btn tac-btn-sm tac-btn-primary"
                  disabled={!activeOp || activeOp.status !== 'ACTIVE' || activeOp.ap < 3}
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
                return (
                  <div
                    key={item.id}
                    className={`loot-item-card${isContract ? ' intel' : ''}`}
                  >
                    <div className="slot-header">
                      <div style={{ minWidth: 0 }}>
                        <div className="slot-item-name">
                          {def?.name ?? item.defId}
                        </div>
                        <div className="slot-item-sub mono">{describeItemMeta(item)}</div>
                      </div>
                      <button
                        type="button"
                        className="tac-btn tac-btn-sm tac-btn-emerald"
                        disabled={!activeOp || activeOp.status !== 'ACTIVE' || activeOp.ap < 1}
                        onClick={() => onTakeItem(activeContainer.id, item.id)}
                      >
                        Take (1 AP)
                      </button>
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

      {/* Unified Squad Loot List */}
      <section className="dock-section" style={{ borderTop: 0, paddingTop: 0 }} aria-label="Carried loot items">
        <span className="tac-section-title">Carried Loot ({squadLoot.length})</span>
        {squadLoot.length === 0 ? (
          <div className="tac-empty">No raid loot collected yet.</div>
        ) : (
          <div className="bucket-list">
            {squadLoot.map((item) => {
              const def = getItemDef(item.defId);
              const valDef = getValuableDef(item.defId);
              const isContract = valDef?.isContractItem === true;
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
                    <button
                      type="button"
                      className="tac-btn tac-btn-sm tac-btn-danger"
                      disabled={!activeOp || activeOp.status !== 'ACTIVE'}
                      onClick={() => onDropItem(item.id)}
                    >
                      Drop
                    </button>
                  </div>

                  <div className="carrier-pills" role="group" aria-label={`Reassign carrier for ${def?.name ?? item.defId}`}>
                    <span className="dim" style={{ fontSize: 10, alignSelf: 'center', marginRight: 2 }}>
                      Carrier:
                    </span>
                    {operators.map((op) => {
                      const roleDef = getRoleDef(op.role);
                      const isCarrier = item.carrierOperatorId === op.id;
                      const isDisabled = op.status !== 'ACTIVE' || isCarrier;
                      return (
                        <button
                          key={op.id}
                          type="button"
                          className={`tac-btn tac-btn-sm${isCarrier ? ' tac-btn-active' : ''}`}
                          style={{ minHeight: 28, padding: '0 8px', fontSize: 10 }}
                          disabled={isDisabled}
                          onClick={() => onReassignCarrier(item.id, op.id)}
                          aria-pressed={isCarrier}
                        >
                          {roleDef.shortName}
                        </button>
                      );
                    })}
                  </div>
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
