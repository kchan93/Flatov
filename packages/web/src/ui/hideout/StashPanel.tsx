import React, { useMemo, useState } from 'react';
import {
  getAmmoDef,
  getArmorDef,
  getItemDef,
  getMagDef,
  getMedDef,
  getModDef,
  getRoleDef,
  getValuableDef,
  getWeaponDef,
} from '@flatov/sim';
import type {
  EntityId,
  EquipmentSlot,
  ItemCategory,
  ItemInstance,
  ItemInstanceId,
  LoadoutBucket,
  OperatorRosterEntry,
} from '@flatov/sim';

export type StashFilter =
  | 'all'
  | 'weapons'
  | 'armor'
  | 'ammo'
  | 'mags'
  | 'mods'
  | 'meds'
  | 'valuables';

export interface StashPanelProps {
  stash: ItemInstance[];
  roster: OperatorRosterEntry[];
  selectedOperatorId: EntityId;
  onSelectOperator: (operatorId: EntityId) => void;
  onEquipItem: (operatorId: EntityId, itemId: ItemInstanceId, slot: EquipmentSlot) => void;
  onMoveToOperator: (operatorId: EntityId, itemId: ItemInstanceId, bucket: LoadoutBucket, quantity?: number) => void;
  onQuickUseMed?: (itemId: ItemInstanceId, operatorId: EntityId) => void;
}

const FILTER_OPTIONS: readonly { id: StashFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'weapons', label: 'Weapons' },
  { id: 'armor', label: 'Armor' },
  { id: 'ammo', label: 'Ammo' },
  { id: 'mags', label: 'Mags' },
  { id: 'mods', label: 'Mods' },
  { id: 'meds', label: 'Meds' },
  { id: 'valuables', label: 'Valuables' },
];

function matchesFilter(category: ItemCategory, filter: StashFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'weapons') return category === 'weapon';
  if (filter === 'armor') return category === 'armor' || category === 'helmet';
  if (filter === 'ammo') return category === 'ammo';
  if (filter === 'mags') return category === 'magazine';
  if (filter === 'mods') return category === 'mod';
  if (filter === 'meds') return category === 'med';
  return category === 'valuable';
}

function getCategoryTag(category: ItemCategory): string {
  switch (category) {
    case 'weapon': return 'WPN';
    case 'ammo': return 'AMMO';
    case 'magazine': return 'MAG';
    case 'mod': return 'MOD';
    case 'armor': return 'VEST';
    case 'helmet': return 'HELM';
    case 'med': return 'MED';
    case 'valuable': return 'VAL';
  }
}

function formatWeightKg(item: ItemInstance): string {
  const def = getItemDef(item.defId);
  if (!def) return '0.0 kg';
  const mult = def.category === 'ammo' || def.category === 'valuable' ? Math.max(1, item.quantity ?? 1) : 1;
  return `${((def.weightG * mult) / 1000).toFixed(2)} kg`;
}

function isOperatorInjured(op: OperatorRosterEntry): boolean {
  return (['HEAD', 'THORAX', 'ARMS', 'LEGS'] as const).some((zone) => {
    const limb = op.limbs[zone];
    return limb.hp < limb.maxHp || limb.bleeding || limb.fractured || limb.blacked;
  });
}

export const StashPanel: React.FC<StashPanelProps> = ({
  stash,
  roster,
  selectedOperatorId,
  onSelectOperator,
  onEquipItem,
  onMoveToOperator,
  onQuickUseMed,
}) => {
  const [filter, setFilter] = useState<StashFilter>('all');
  const [selectedItemId, setSelectedItemId] = useState<ItemInstanceId | null>(null);

  const filteredItems = useMemo(() => {
    return stash.filter((item) => {
      const def = getItemDef(item.defId);
      return def ? matchesFilter(def.category, filter) : false;
    });
  }, [stash, filter]);

  const selectedItem =
    stash.find((item) => item.id === selectedItemId) ?? filteredItems[0] ?? null;
  const selectedDef = selectedItem ? getItemDef(selectedItem.defId) : undefined;
  const selectedOp =
    roster.find((op) => op.id === selectedOperatorId) ?? roster[0] ?? null;

  const renderDetailStats = (item: ItemInstance) => {
    const wpn = getWeaponDef(item.defId);
    if (wpn) {
      return (
        <div className="stat-kv-grid">
          <div className="stat-kv">
            <span className="stat-kv-label">Caliber</span>
            <span className="stat-kv-val">{wpn.caliber}</span>
          </div>
          <div className="stat-kv">
            <span className="stat-kv-label">Mag Cap</span>
            <span className="stat-kv-val">{wpn.magCapacity} rd</span>
          </div>
          <div className="stat-kv">
            <span className="stat-kv-label">Snap/Aim/Burst</span>
            <span className="stat-kv-val">
              {wpn.snapAp}/{wpn.aimedAp}/{wpn.burstCount > 0 ? wpn.burstAp : '—'}
            </span>
          </div>
          <div className="stat-kv">
            <span className="stat-kv-label">Range / Noise</span>
            <span className="stat-kv-val">
              {wpn.rangeTiles}t / {wpn.noiseRadius}t
            </span>
          </div>
        </div>
      );
    }

    const ammo = getAmmoDef(item.defId);
    if (ammo) {
      return (
        <div className="stat-kv-grid">
          <div className="stat-kv">
            <span className="stat-kv-label">Caliber</span>
            <span className="stat-kv-val">{ammo.caliber}</span>
          </div>
          <div className="stat-kv">
            <span className="stat-kv-label">Rounds</span>
            <span className="stat-kv-val">x{item.quantity ?? 0}</span>
          </div>
          <div className="stat-kv">
            <span className="stat-kv-label">Flesh DMG</span>
            <span className="stat-kv-val text-amber">{ammo.fleshDamage}</span>
          </div>
          <div className="stat-kv">
            <span className="stat-kv-label">Pen Power</span>
            <span className="stat-kv-val text-cyan">{ammo.penPower}</span>
          </div>
        </div>
      );
    }

    const armor = getArmorDef(item.defId);
    if (armor) {
      return (
        <div className="stat-kv-grid">
          <div className="stat-kv">
            <span className="stat-kv-label">Class</span>
            <span className="stat-kv-val text-cyan">Class {armor.armorClass}</span>
          </div>
          <div className="stat-kv">
            <span className="stat-kv-label">Durability</span>
            <span className="stat-kv-val">
              {item.durability ?? armor.maxDurability}/{item.maxDurability ?? armor.maxDurability}
            </span>
          </div>
          <div className="stat-kv" style={{ gridColumn: '1 / -1' }}>
            <span className="stat-kv-label">Protected Zones</span>
            <span className="stat-kv-val">{armor.protectedZones.join(', ')}</span>
          </div>
        </div>
      );
    }

    const mag = getMagDef(item.defId);
    if (mag) {
      const loadedDef = item.loadedAmmoDefId ? getAmmoDef(item.loadedAmmoDefId) : undefined;
      return (
        <div className="stat-kv-grid">
          <div className="stat-kv">
            <span className="stat-kv-label">Caliber</span>
            <span className="stat-kv-val">{mag.caliber}</span>
          </div>
          <div className="stat-kv">
            <span className="stat-kv-label">Loaded</span>
            <span className="stat-kv-val">
              {item.loadedCount ?? 0}/{mag.capacity}
            </span>
          </div>
          <div className="stat-kv" style={{ gridColumn: '1 / -1' }}>
            <span className="stat-kv-label">Ammo Type</span>
            <span className="stat-kv-val">{loadedDef?.name ?? 'Empty'}</span>
          </div>
        </div>
      );
    }

    const mod = getModDef(item.defId);
    if (mod) {
      return (
        <div className="stat-kv-grid">
          <div className="stat-kv">
            <span className="stat-kv-label">Slot</span>
            <span className="stat-kv-val">{mod.slot.toUpperCase()}</span>
          </div>
          <div className="stat-kv">
            <span className="stat-kv-label">Weight</span>
            <span className="stat-kv-val">{formatWeightKg(item)}</span>
          </div>
        </div>
      );
    }

    const med = getMedDef(item.defId);
    if (med) {
      return (
        <div className="stat-kv-grid">
          <div className="stat-kv">
            <span className="stat-kv-label">Charges</span>
            <span className="stat-kv-val">
              {item.charges ?? med.charges}/{med.charges}
            </span>
          </div>
          <div className="stat-kv">
            <span className="stat-kv-label">AP Cost</span>
            <span className="stat-kv-val">{med.apCost} AP</span>
          </div>
          {med.healAmount > 0 && (
            <div className="stat-kv">
              <span className="stat-kv-label">Heal</span>
              <span className="stat-kv-val text-emerald">+{med.healAmount} HP</span>
            </div>
          )}
          {med.analgesiaTurns > 0 && (
            <div className="stat-kv">
              <span className="stat-kv-label">Analgesia</span>
              <span className="stat-kv-val">{med.analgesiaTurns} turns</span>
            </div>
          )}
        </div>
      );
    }

    const val = getValuableDef(item.defId);
    if (val) {
      return (
        <div className="stat-kv-grid">
          <div className="stat-kv">
            <span className="stat-kv-label">Tier</span>
            <span className="stat-kv-val text-amber">T{val.tier}</span>
          </div>
          <div className="stat-kv">
            <span className="stat-kv-label">Value</span>
            <span className="stat-kv-val text-emerald">
              {(val.valueCredits * Math.max(1, item.quantity ?? 1)).toLocaleString()} ₽
            </span>
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <section aria-label="Hideout stash">
      <div className="stash-toolbar">
        <div className="filter-pills" role="group" aria-label="Stash category filters">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`tac-btn tac-btn-sm${filter === opt.id ? ' tac-btn-active' : ''}`}
              aria-pressed={filter === opt.id}
              onClick={() => setFilter(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="topbar-group">
          <span className="dim" style={{ fontSize: 11 }}>Target:</span>
          <select
            className="tac-select"
            aria-label="Target operator for equipping stash items"
            value={selectedOp?.id ?? ''}
            onChange={(e) => onSelectOperator(e.target.value)}
          >
            {roster.map((op) => (
              <option key={op.id} value={op.id}>
                {op.name} ({getRoleDef(op.role).shortName})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="stash-layout">
        <div>
          {filteredItems.length === 0 ? (
            <div className="tac-empty">No items in this stash category.</div>
          ) : (
            <div className="item-grid">
              {filteredItems.map((item) => {
                const def = getItemDef(item.defId);
                if (!def) return null;
                const valDef = getValuableDef(item.defId);
                const isSelected = selectedItem?.id === item.id;
                const qty = item.quantity;
                const magCount = item.loadedCount;

                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`item-tile${isSelected ? ' selected' : ''}${valDef?.isContractItem ? ' contract-item' : ''}`}
                    onClick={() => setSelectedItemId(item.id)}
                  >
                    <div className="item-tile-top">
                      <span className="tac-pill tac-pill-muted">{getCategoryTag(def.category)}</span>
                      {valDef?.isContractItem && (
                        <span className="tac-pill tac-pill-amber">CONTRACT</span>
                      )}
                      {def.category === 'ammo' && (
                        <span className="mono text-amber" style={{ fontSize: 11 }}>
                          x{qty ?? 0}
                        </span>
                      )}
                      {def.category === 'magazine' && (
                        <span className="mono text-cyan" style={{ fontSize: 11 }}>
                          {magCount ?? 0}/{def.capacity}
                        </span>
                      )}
                      {def.category === 'med' && (
                        <span className="mono text-emerald" style={{ fontSize: 11 }}>
                          {item.charges ?? def.charges}/{def.charges}
                        </span>
                      )}
                    </div>

                    <div className="item-tile-name">{def.name}</div>

                    <div className="item-tile-bottom mono">
                      <span>{formatWeightKg(item)}</span>
                      <span className="text-emerald">
                        {(def.valueCredits * (def.category === 'ammo' || def.category === 'valuable' ? Math.max(1, qty ?? 1) : 1)).toLocaleString()} ₽
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <aside className="inspector-card tac-panel" aria-label="Item inspector">
          {selectedItem && selectedDef ? (
            <>
              <div>
                <div className="slot-header">
                  <span className="tac-pill tac-pill-muted">{getCategoryTag(selectedDef.category)}</span>
                  <span className="mono dim" style={{ fontSize: 11 }}>
                    {formatWeightKg(selectedItem)}
                  </span>
                </div>
                <h3 style={{ margin: '8px 0 4px', fontSize: 16 }}>{selectedDef.name}</h3>
                <p className="slot-item-sub" style={{ margin: 0 }}>
                  {selectedDef.description}
                </p>
              </div>

              {renderDetailStats(selectedItem)}

              {selectedOp && (
                <div className="bucket-list">
                  {selectedDef.category === 'weapon' && (
                    <button
                      type="button"
                      className="tac-btn tac-btn-primary"
                      onClick={() => onEquipItem(selectedOp.id, selectedItem.id, 'weapon')}
                    >
                      Equip Weapon → {selectedOp.name}
                    </button>
                  )}
                  {selectedDef.category === 'helmet' && (
                    <button
                      type="button"
                      className="tac-btn tac-btn-primary"
                      onClick={() => onEquipItem(selectedOp.id, selectedItem.id, 'helmet')}
                    >
                      Equip Helmet → {selectedOp.name}
                    </button>
                  )}
                  {selectedDef.category === 'armor' && (
                    <button
                      type="button"
                      className="tac-btn tac-btn-primary"
                      onClick={() => onEquipItem(selectedOp.id, selectedItem.id, 'vest')}
                    >
                      Equip Vest → {selectedOp.name}
                    </button>
                  )}
                  {selectedDef.category === 'ammo' && (
                    <button
                      type="button"
                      className="tac-btn tac-btn-primary"
                      onClick={() => onMoveToOperator(selectedOp.id, selectedItem.id, 'ammoPool')}
                    >
                      Move to {selectedOp.name} Ammo Pool
                    </button>
                  )}
                  {selectedDef.category === 'magazine' && (
                    <button
                      type="button"
                      className="tac-btn tac-btn-primary"
                      onClick={() => onMoveToOperator(selectedOp.id, selectedItem.id, 'rigMags')}
                    >
                      Move to {selectedOp.name} Rig Mags
                    </button>
                  )}
                  {selectedDef.category === 'med' && (
                    <>
                      <button
                        type="button"
                        className="tac-btn tac-btn-primary"
                        onClick={() => onMoveToOperator(selectedOp.id, selectedItem.id, 'meds')}
                      >
                        Equip Med → {selectedOp.name}
                      </button>
                      {onQuickUseMed && isOperatorInjured(selectedOp) && (
                        <button
                          type="button"
                          className="tac-btn tac-btn-emerald"
                          onClick={() => onQuickUseMed?.(selectedItem.id, selectedOp.id)}
                        >
                          Quick-Use Med on {selectedOp.name}
                        </button>
                      )}
                    </>
                  )}
                  {selectedDef.category === 'mod' && (
                    <div className="slot-item-sub">
                      Open <strong>MODS</strong> on an operator&apos;s weapon in Loadout to attach this mod.
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="tac-empty">Select a stash item to inspect stats and equip.</div>
          )}
        </aside>
      </div>
    </section>
  );
};
