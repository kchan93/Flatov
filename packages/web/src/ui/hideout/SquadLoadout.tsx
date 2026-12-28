import React, { useState } from 'react';
import {
  XP_LEVEL_THRESHOLDS,
  getAmmoDef,
  getArmorDef,
  getItemDef,
  getMagDef,
  getMedDef,
  getModDef,
  getOperatorMaxCarryCapacityG,
  getRoleDef,
  getWeaponDef,
} from '@flatov/sim';
import type {
  CampaignState,
  EntityId,
  EquipmentSlot,
  ItemInstance,
  ItemInstanceId,
  LoadoutBucket,
  ModSlot,
  OperatorRosterEntry,
  ReloadMode,
} from '@flatov/sim';
import { MiniLimbSvg } from '../raid/LimbDoll';
import { ModDrawer } from './ModDrawer';

export interface SquadLoadoutProps {
  campaign: CampaignState;
  selectedOperatorId: EntityId;
  onSelectOperator: (operatorId: EntityId) => void;
  onSetReloadMode: (mode: ReloadMode) => void;
  onAutoPackMags: (operatorId?: EntityId) => void;
  onUnequipItem: (operatorId: EntityId, slot: EquipmentSlot) => void;
  onMoveItemToStash: (operatorId: EntityId, itemId: ItemInstanceId, bucket: LoadoutBucket) => void;
  onAttachMod: (operatorId: EntityId, modItemId: ItemInstanceId, weaponItemId: ItemInstanceId) => void;
  onDetachMod: (operatorId: EntityId, slot: ModSlot, weaponItemId: ItemInstanceId) => void;
}

function itemWeightG(item: ItemInstance): number {
  const def = getItemDef(item.defId);
  if (!def) return 0;
  let total =
    def.category === 'ammo' || def.category === 'valuable'
      ? def.weightG * Math.max(1, item.quantity ?? 1)
      : def.weightG;
  if (item.attachedMods?.muzzle) total += itemWeightG(item.attachedMods.muzzle);
  if (item.attachedMods?.optic) total += itemWeightG(item.attachedMods.optic);
  if (def.category === 'magazine' && (item.loadedCount ?? 0) > 0 && item.loadedAmmoDefId) {
    const ammoDef = getAmmoDef(item.loadedAmmoDefId);
    if (ammoDef) total += ammoDef.weightG * (item.loadedCount ?? 0);
  }
  return total;
}

function operatorLoadoutWeightG(entry: OperatorRosterEntry): number {
  let total = 0;
  if (entry.loadout.weapon) total += itemWeightG(entry.loadout.weapon);
  if (entry.loadout.helmet) total += itemWeightG(entry.loadout.helmet);
  if (entry.loadout.vest) total += itemWeightG(entry.loadout.vest);
  for (const m of entry.loadout.meds) total += itemWeightG(m);
  for (const a of entry.loadout.ammoPool) total += itemWeightG(a);
  for (const mag of entry.loadout.rigMags) total += itemWeightG(mag);
  return total;
}

function xpProgressPct(xp: number, level: number): number {
  const safeLevel = Math.max(1, Math.min(5, level));
  if (safeLevel >= 5) return 100;
  const floorXp = XP_LEVEL_THRESHOLDS[safeLevel - 1] ?? 0;
  const nextXp = XP_LEVEL_THRESHOLDS[safeLevel] ?? 1000;
  return Math.max(0, Math.min(100, ((xp - floorXp) / Math.max(1, nextXp - floorXp)) * 100));
}

export const SquadLoadout: React.FC<SquadLoadoutProps> = ({
  campaign,
  selectedOperatorId,
  onSelectOperator,
  onSetReloadMode,
  onAutoPackMags,
  onUnequipItem,
  onMoveItemToStash,
  onAttachMod,
  onDetachMod,
}) => {
  const [modDrawerOpen, setModDrawerOpen] = useState(false);

  const selectedOp =
    campaign.roster.find((op) => op.id === selectedOperatorId) ?? campaign.roster[0];

  if (!selectedOp) {
    return <div className="tac-empty">No operators in roster.</div>;
  }

  const roleDef = getRoleDef(selectedOp.role);
  const weightG = operatorLoadoutWeightG(selectedOp);
  const maxWeightG = getOperatorMaxCarryCapacityG(selectedOp.role, selectedOp.level);
  const weightPct = maxWeightG > 0 ? (weightG / maxWeightG) * 100 : 0;
  const weightTier = weightPct > 100 ? 'OVERWEIGHT' : weightPct > 70 ? 'HEAVY' : 'NORMAL';
  const weightColor = weightPct > 100 ? 'crimson' : weightPct > 70 ? 'amber' : 'emerald';

  const weapon = selectedOp.loadout.weapon;
  const weaponDef = weapon ? getWeaponDef(weapon.defId) : undefined;
  const muzzleDef = weapon?.attachedMods?.muzzle
    ? getModDef(weapon.attachedMods.muzzle.defId)
    : undefined;
  const opticDef = weapon?.attachedMods?.optic
    ? getModDef(weapon.attachedMods.optic.defId)
    : undefined;

  const helmet = selectedOp.loadout.helmet;
  const helmetDef = helmet ? getArmorDef(helmet.defId) : undefined;
  const vest = selectedOp.loadout.vest;
  const vestDef = vest ? getArmorDef(vest.defId) : undefined;

  return (
    <section aria-label="Squad loadout management">
      {/* Reload Mode Toggle Toolbar */}
      <div className="loadout-toolbar tac-panel">
        <div className="reload-mode-box">
          <span className="tac-section-title">Reload Mode</span>
          <div className="tac-segmented" role="group" aria-label="Reload mode">
            <button
              type="button"
              className={campaign.reloadMode === 'pool' ? 'active' : undefined}
              aria-pressed={campaign.reloadMode === 'pool'}
              onClick={() => onSetReloadMode('pool')}
            >
              Pool
            </button>
            <button
              type="button"
              className={campaign.reloadMode === 'magazines' ? 'active' : undefined}
              aria-pressed={campaign.reloadMode === 'magazines'}
              onClick={() => onSetReloadMode('magazines')}
            >
              Magazines
            </button>
          </div>
          <span className="reload-tooltip">
            {campaign.reloadMode === 'pool'
              ? 'Simplified Pool: reload directly from loose carried rounds by ammo grade. Faster to manage.'
              : 'Physical Magazines: track individual rig mags, tactical vs fast-drop reloads, and pack loose ammo.'}
          </span>
        </div>

        {campaign.reloadMode === 'magazines' && (
          <button
            type="button"
            className="tac-btn tac-btn-cyan"
            onClick={() => onAutoPackMags(undefined)}
          >
            Auto-Pack Mags
          </button>
        )}
      </div>

      {/* 4 Operator Cards */}
      <div className="operator-tabs" role="tablist" aria-label="Squad operators">
        {campaign.roster.map((op) => {
          const rDef = getRoleDef(op.role);
          const isSelected = op.id === selectedOp.id;
          const opPct = xpProgressPct(op.xp, op.level);
          return (
            <button
              key={op.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              className={`op-card-tab${isSelected ? ' active' : ''}`}
              onClick={() => onSelectOperator(op.id)}
            >
              <MiniLimbSvg limbs={op.limbs} size="md" />
              <div className="op-card-tab-body">
                <div className="op-card-head">
                  <span className="op-name">{op.name}</span>
                  <span className="tac-pill tac-pill-muted">{rDef.shortName}</span>
                </div>
                <div className="slot-item-sub">{rDef.name}</div>
                <div className="weight-meter-row">
                  <span className="mono text-amber" style={{ fontSize: 10 }}>
                    Lv {op.level}
                  </span>
                  <span className="mono dim" style={{ fontSize: 10 }}>
                    {op.xp} XP
                  </span>
                </div>
                <div className="tac-bar">
                  <div className="tac-bar-fill amber" style={{ width: `${opPct}%` }} />
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Operator Loadout Detail */}
      <div className="loadout-grid">
        <div className="loadout-column">
          {/* Weight & Role Header */}
          <div className="slot-card tac-panel">
            <div className="slot-header">
              <div>
                <h2 style={{ margin: 0, fontSize: 18 }}>
                  {selectedOp.name}{' '}
                  <span className="text-amber" style={{ fontSize: 13 }}>
                    · {roleDef.name} Lv {selectedOp.level}
                  </span>
                </h2>
                <div className="slot-item-sub">{roleDef.description}</div>
              </div>
              <span
                className={`tac-pill ${
                  weightTier === 'OVERWEIGHT'
                    ? 'tac-pill-crimson'
                    : weightTier === 'HEAVY'
                      ? 'tac-pill-amber'
                      : 'tac-pill-emerald'
                }`}
              >
                {weightTier}
              </span>
            </div>

            <div className="weight-meter">
              <div className="weight-meter-row">
                <span className="dim">Encumbrance</span>
                <span className="mono">
                  {(weightG / 1000).toFixed(1)} / {(maxWeightG / 1000).toFixed(1)} kg (
                  {Math.round(weightPct)}%)
                </span>
              </div>
              <div className="tac-bar tac-bar-lg">
                <div
                  className={`tac-bar-fill ${weightColor}`}
                  style={{ width: `${Math.min(100, weightPct)}%` }}
                />
              </div>
              <div className="slot-item-sub">
                {weightTier === 'OVERWEIGHT'
                  ? '-4 AP & sprint disabled (>100%). Drop weight or move items to stash.'
                  : weightTier === 'HEAVY'
                    ? '-2 AP penalty (71–100% capacity).'
                    : 'No encumbrance penalty (≤70% capacity).'}
              </div>
            </div>
          </div>

          {/* Primary Weapon */}
          <div className="slot-card tac-panel">
            <div className="slot-header">
              <span className="tac-section-title">Primary Weapon</span>
              <div className="slot-actions">
                <button
                  type="button"
                  className="tac-btn tac-btn-sm tac-btn-cyan"
                  disabled={!weapon}
                  onClick={() => setModDrawerOpen(true)}
                >
                  MODS
                </button>
                {weapon && (
                  <button
                    type="button"
                    className="tac-btn tac-btn-sm"
                    onClick={() => onUnequipItem(selectedOp.id, 'weapon')}
                  >
                    Unequip
                  </button>
                )}
              </div>
            </div>

            {weapon && weaponDef ? (
              <div className="bucket-list">
                <div className="slot-item-row">
                  <div className="slot-item-meta">
                    <span className="slot-item-name">{weaponDef.name}</span>
                    <span className="slot-item-sub mono">
                      {weaponDef.caliber} · {weaponDef.magCapacity}rd · Noise{' '}
                      {muzzleDef?.noiseOverride ?? weaponDef.noiseRadius}t
                      {weaponDef.burstCount === 0 ? ' · SEMI ONLY' : ` · ${weaponDef.burstCount}-rd Burst`}
                    </span>
                  </div>
                  <span className="mono dim" style={{ fontSize: 11 }}>
                    {(itemWeightG(weapon) / 1000).toFixed(2)} kg
                  </span>
                </div>
                <div className="mod-chips">
                  <span className={`tac-pill ${muzzleDef ? 'tac-pill-emerald' : 'tac-pill-muted'}`}>
                    Muzzle: {muzzleDef?.shortName ?? 'None'}
                  </span>
                  <span className={`tac-pill ${opticDef ? 'tac-pill-emerald' : 'tac-pill-muted'}`}>
                    Optic: {opticDef?.shortName ?? 'None'}
                  </span>
                </div>
              </div>
            ) : (
              <div className="tac-empty">No weapon equipped. Equip one from Stash.</div>
            )}
          </div>

          {/* Armor Slots */}
          <div className="dock-grid-2">
            <div className="slot-card tac-panel">
              <div className="slot-header">
                <span className="tac-section-title">Helmet</span>
                {helmet && (
                  <button
                    type="button"
                    className="tac-btn tac-btn-sm"
                    onClick={() => onUnequipItem(selectedOp.id, 'helmet')}
                  >
                    Remove
                  </button>
                )}
              </div>
              {helmet && helmetDef ? (
                <div>
                  <div className="slot-item-name">{helmetDef.shortName}</div>
                  <div className="slot-item-sub mono">
                    C{helmetDef.armorClass} · {helmet.durability ?? helmetDef.maxDurability}/
                    {helmet.maxDurability ?? helmetDef.maxDurability}
                  </div>
                </div>
              ) : (
                <div className="slot-item-sub dim">Unarmored HEAD</div>
              )}
            </div>

            <div className="slot-card tac-panel">
              <div className="slot-header">
                <span className="tac-section-title">Vest</span>
                {vest && (
                  <button
                    type="button"
                    className="tac-btn tac-btn-sm"
                    onClick={() => onUnequipItem(selectedOp.id, 'vest')}
                  >
                    Remove
                  </button>
                )}
              </div>
              {vest && vestDef ? (
                <div>
                  <div className="slot-item-name">{vestDef.shortName}</div>
                  <div className="slot-item-sub mono">
                    C{vestDef.armorClass} · {vest.durability ?? vestDef.maxDurability}/
                    {vest.maxDurability ?? vestDef.maxDurability}
                  </div>
                </div>
              ) : (
                <div className="slot-item-sub dim">Unarmored THORAX</div>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Meds & Ammo Pool / Rig Mags */}
        <div className="loadout-column">
          <div className="slot-card tac-panel">
            <div className="slot-header">
              <span className="tac-section-title">
                {campaign.reloadMode === 'magazines' ? 'Rig Magazines' : 'Ammo Pool'}
              </span>
              {campaign.reloadMode === 'magazines' && (
                <button
                  type="button"
                  className="tac-btn tac-btn-sm tac-btn-cyan"
                  onClick={() => onAutoPackMags(selectedOp.id)}
                >
                  Pack Operator
                </button>
              )}
            </div>

            {campaign.reloadMode === 'pool' ? (
              selectedOp.loadout.ammoPool.length === 0 ? (
                <div className="tac-empty">No ammo in pool. Move ammo from Stash.</div>
              ) : (
                <div className="bucket-list">
                  {selectedOp.loadout.ammoPool.map((stack) => {
                    const ammoDef = getAmmoDef(stack.defId);
                    return (
                      <div key={stack.id} className="slot-item-row">
                        <div className="slot-item-meta">
                          <span className="slot-item-name">{ammoDef?.name ?? stack.defId}</span>
                          <span className="slot-item-sub mono">
                            x{stack.quantity ?? 0} rd · Pen {ammoDef?.penPower ?? 0}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="tac-btn tac-btn-sm"
                          onClick={() => onMoveItemToStash(selectedOp.id, stack.id, 'ammoPool')}
                        >
                          Stash
                        </button>
                      </div>
                    );
                  })}
                </div>
              )
            ) : selectedOp.loadout.rigMags.length === 0 ? (
              <div className="tac-empty">No magazines in rig. Move mags from Stash.</div>
            ) : (
              <div className="bucket-list">
                {selectedOp.loadout.rigMags.map((mag) => {
                  const magDef = getMagDef(mag.defId);
                  const loadedAmmo = mag.loadedAmmoDefId
                    ? getAmmoDef(mag.loadedAmmoDefId)
                    : undefined;
                  return (
                    <div key={mag.id} className="slot-item-row">
                      <div className="slot-item-meta">
                        <span className="slot-item-name">{magDef?.shortName ?? mag.defId}</span>
                        <span className="slot-item-sub mono">
                          {mag.loadedCount ?? 0}/{magDef?.capacity ?? '?'} rd
                          {loadedAmmo ? ` · ${loadedAmmo.grade.toUpperCase()}` : ' · EMPTY'}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="tac-btn tac-btn-sm"
                        onClick={() => onMoveItemToStash(selectedOp.id, mag.id, 'rigMags')}
                      >
                        Stash
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="slot-card tac-panel">
            <span className="tac-section-title">Medical Pouch ({selectedOp.loadout.meds.length})</span>
            {selectedOp.loadout.meds.length === 0 ? (
              <div className="tac-empty">No meds equipped. Add Bandages, Splints, or IFAKs.</div>
            ) : (
              <div className="bucket-list">
                {selectedOp.loadout.meds.map((med) => {
                  const medDef = getMedDef(med.defId);
                  return (
                    <div key={med.id} className="slot-item-row">
                      <div className="slot-item-meta">
                        <span className="slot-item-name">{medDef?.name ?? med.defId}</span>
                        <span className="slot-item-sub mono">
                          {med.charges ?? medDef?.charges ?? 1}/{medDef?.charges ?? 1} chg ·{' '}
                          {medDef ? Math.max(1, medDef.apCost - roleDef.medApDiscount) : 2} AP
                        </span>
                      </div>
                      <button
                        type="button"
                        className="tac-btn tac-btn-sm"
                        onClick={() => onMoveItemToStash(selectedOp.id, med.id, 'meds')}
                      >
                        Stash
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <ModDrawer
        open={modDrawerOpen}
        operatorId={selectedOp.id}
        operatorName={selectedOp.name}
        weapon={weapon}
        stash={campaign.stash}
        onAttachMod={onAttachMod}
        onDetachMod={onDetachMod}
        onClose={() => setModDrawerOpen(false)}
      />
    </section>
  );
};
