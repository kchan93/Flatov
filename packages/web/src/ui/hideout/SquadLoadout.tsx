import React, { useState } from 'react';
import {
  AMMO_DEFS,
  BASE_LOOT_POUCH_SLOTS,
  BASE_POCKET_SLOTS,
  PERK_TIERS,
  XP_LEVEL_THRESHOLDS,
  getAmmoDef,
  getActiveMagDefForUnit,
  getArmorDef,
  getAttachedModDefs,
  getBackpackCapacitySlots,
  getBackpackDef,
  getGunshotNoiseRadius,
  getItemInstanceWeightG,
  getItemSlotSize,
  getLevelBonuses,
  getLoadoutWeightG,
  getMagDef,
  getMedDef,
  getModDef,
  getOperatorMaxAp,
  getOperatorMaxCarryCapacityG,
  getOperatorRigSpace,
  getOperatorVisionRange,
  getPerkDef,
  getPerkModifiers,
  getRigDef,
  getRoleDef,
  getUnspentPerkTiers,
  getWeaponDef,
  getWeaponMagCapacity,
  isMagCompatibleWithWeapon,
} from '@flatov/sim';
import type {
  CampaignState,
  EntityId,
  EquipmentSlot,
  ItemDefId,
  ItemInstance,
  ItemInstanceId,
  LoadoutBucket,
  ModSlot,
  OperatorRosterEntry,
  PerkId,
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
  onUnloadMag: (magItemId: ItemInstanceId, operatorId?: EntityId) => void;
  onLoadMag: (
    magItemId: ItemInstanceId,
    ammoDefId: ItemDefId,
    operatorId?: EntityId,
    count?: number
  ) => void;
  onEquipItem: (operatorId: EntityId, itemId: ItemInstanceId, slot: EquipmentSlot) => void;
  onUnequipItem: (operatorId: EntityId, slot: EquipmentSlot) => void;
  onMoveItemToStash: (operatorId: EntityId, itemId: ItemInstanceId, bucket: LoadoutBucket) => void;
  onAttachMod: (operatorId: EntityId, modItemId: ItemInstanceId, weaponItemId: ItemInstanceId) => void;
  onDetachMod: (operatorId: EntityId, slot: ModSlot, weaponItemId: ItemInstanceId) => void;
  onSelectPerk: (operatorId: EntityId, perkId: PerkId) => void;
}

function xpProgressPct(xp: number, level: number): number {
  const safeLevel = Math.max(1, Math.min(5, level));
  if (safeLevel >= 5) return 100;
  const floorXp = XP_LEVEL_THRESHOLDS[safeLevel - 1] ?? 0;
  const nextXp = XP_LEVEL_THRESHOLDS[safeLevel] ?? 1000;
  return Math.max(0, Math.min(100, ((xp - floorXp) / Math.max(1, nextXp - floorXp)) * 100));
}

function getAvailableAmmoCount(
  op: OperatorRosterEntry,
  stash: readonly ItemInstance[],
  ammoDefId: ItemDefId
): number {
  let total = 0;
  for (const s of op.loadout.ammoPool) {
    if (s.defId === ammoDefId) total += Math.max(0, Math.trunc(s.quantity ?? 0));
  }
  for (const s of stash) {
    if (s.defId === ammoDefId) total += Math.max(0, Math.trunc(s.quantity ?? 0));
  }
  return total;
}

export const SquadLoadout: React.FC<SquadLoadoutProps> = ({
  campaign,
  selectedOperatorId,
  onSelectOperator,
  onSetReloadMode,
  onAutoPackMags,
  onUnloadMag,
  onLoadMag,
  onEquipItem,
  onUnequipItem,
  onMoveItemToStash,
  onAttachMod,
  onDetachMod,
  onSelectPerk,
}) => {
  const [modDrawerOpen, setModDrawerOpen] = useState(false);
  const [selectedAmmoByMagId, setSelectedAmmoByMagId] = useState<Record<string, ItemDefId>>({});

  const selectedOp =
    campaign.roster.find((op) => op.id === selectedOperatorId) ?? campaign.roster[0];

  if (!selectedOp) {
    return <div className="tac-empty">No operators in roster.</div>;
  }

  const roleDef = getRoleDef(selectedOp.role);
  const levelBonuses = getLevelBonuses(selectedOp.level);
  const perkMods = getPerkModifiers(selectedOp.perks);
  const maxAp = getOperatorMaxAp(selectedOp.level, selectedOp.perks);
  const totalAccBp = roleDef.accuracyBonusBp + levelBonuses.accuracyBonusBp + perkMods.accuracyBonusBp;
  const walkOrthoAp = Math.max(1, 2 - perkMods.walkApDiscount);
  const walkDiagAp = Math.max(1, 3 - perkMods.walkApDiscount);
  const nextLv = selectedOp.level < 5 ? selectedOp.level + 1 : null;
  const nextXp = nextLv ? (XP_LEVEL_THRESHOLDS[nextLv - 1] ?? 1000) : null;
  const nextApGain = nextLv ? getLevelBonuses(nextLv).maxApBonus - levelBonuses.maxApBonus : 0;

  const weightG = getLoadoutWeightG(
    selectedOp.loadout,
    campaign.reloadMode === 'pool' ? selectedOp.poolLoadedAmmoDefId : undefined,
    campaign.reloadMode === 'pool' ? selectedOp.poolLoadedCount : 0
  );
  const maxWeightG = getOperatorMaxCarryCapacityG(
    selectedOp.role,
    selectedOp.level,
    selectedOp.loadout,
    selectedOp.perks
  );
  const weightPct = maxWeightG > 0 ? (weightG / maxWeightG) * 100 : 0;
  const weightTier = weightPct > 100 ? 'OVERWEIGHT' : weightPct > 70 ? 'HEAVY' : 'NORMAL';
  const weightColor = weightPct > 100 ? 'crimson' : weightPct > 70 ? 'amber' : 'emerald';

  const rigSpace = getOperatorRigSpace(selectedOp.loadout, selectedOp.perks);
  const rigPct = rigSpace.maxSlots > 0 ? (rigSpace.usedSlots / rigSpace.maxSlots) * 100 : 0;
  const packSlots = getBackpackCapacitySlots(selectedOp.loadout, selectedOp.perks);

  const weapon = selectedOp.loadout.weapon;
  const weaponDef = weapon ? getWeaponDef(weapon.defId) : undefined;
  const attachedModDefs = getAttachedModDefs(weapon);
  const muzzleDef = weapon?.attachedMods?.muzzle
    ? getModDef(weapon.attachedMods.muzzle.defId)
    : undefined;
  const opticDef = weapon?.attachedMods?.optic
    ? getModDef(weapon.attachedMods.optic.defId)
    : undefined;
  const underbarrelDef = weapon?.attachedMods?.underbarrel
    ? getModDef(weapon.attachedMods.underbarrel.defId)
    : undefined;
  const activeMagDef = getActiveMagDefForUnit(selectedOp.loadout, selectedOp.activeMagItemId);
  const effMagCapacity =
    activeMagDef?.capacity ??
    (weapon && weaponDef ? getWeaponMagCapacity(weapon, weaponDef) : 0);
  const totalModVision = attachedModDefs.reduce((sum, m) => sum + (m.visionBonus ?? 0), 0);
  const effWeaponNoise = weaponDef ? getGunshotNoiseRadius(weaponDef, weapon) : 0;
  const effWeaponOptRange = weaponDef
    ? weaponDef.optimalRangeTiles + attachedModDefs.reduce((sum, m) => sum + (m.optimalRangeBonus ?? 0), 0)
    : 0;
  const effWeaponMaxRange = weaponDef
    ? weaponDef.rangeTiles + attachedModDefs.reduce((sum, m) => sum + (m.rangeBonus ?? 0), 0)
    : 0;
  const visionRange = getOperatorVisionRange(
    selectedOp.role,
    totalModVision,
    selectedOp.perks
  );

  const helmet = selectedOp.loadout.helmet;
  const helmetDef = helmet ? getArmorDef(helmet.defId) : undefined;
  const vest = selectedOp.loadout.vest;
  const vestDef = vest ? getArmorDef(vest.defId) : undefined;
  const rig = selectedOp.loadout.rig;
  const rigDef = rig ? getRigDef(rig.defId) : undefined;
  const backpack = selectedOp.loadout.backpack;
  const backpackDef = backpack ? getBackpackDef(backpack.defId) : undefined;

  const stashRigs = campaign.stash.filter((item) => getRigDef(item.defId) !== undefined);
  const stashPacks = campaign.stash.filter((item) => getBackpackDef(item.defId) !== undefined);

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
              : 'Physical Magazines: track individual rig mags, unload/load chosen ammo, and use tac vs fast-drop reloads.'}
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
          const opRig = getOperatorRigSpace(op.loadout, op.perks);
          const opPackMax = getBackpackCapacitySlots(op.loadout, op.perks);
          const opUnspent = getUnspentPerkTiers(op.level, op.perks).length;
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
                <div className="slot-item-sub mono">
                  Rig {opRig.usedSlots}/{opRig.maxSlots} · Pack {opPackMax}s
                </div>
                <div className="weight-meter-row">
                  <span className="mono text-amber" style={{ fontSize: 10 }}>
                    Lv {op.level}
                    {opUnspent > 0 ? ` · +${opUnspent} PERK` : ''}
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
          {/* Weight & Capacity Header */}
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
            </div>

            <div className="capacity-pills">
              <div className="weight-meter" style={{ flex: 1, minWidth: 140 }}>
                <div className="weight-meter-row">
                  <span className="dim">Rig + Pockets</span>
                  <span className="mono">
                    {rigSpace.usedSlots}/{rigSpace.maxSlots} slots
                  </span>
                </div>
                <div className="tac-bar">
                  <div
                    className={`tac-bar-fill ${rigPct > 95 ? 'amber' : 'cyan'}`}
                    style={{ width: `${Math.min(100, rigPct)}%` }}
                  />
                </div>
              </div>
              <span className="tac-pill tac-pill-emerald mono">
                Backpack: {packSlots} loot slots
              </span>
            </div>
          </div>

          {/* Level Bonuses & Selectable Perks */}
          <div className="slot-card tac-panel">
            <div className="slot-header">
              <span className="tac-section-title">Level &amp; Perks</span>
              <span className="mono text-amber" style={{ fontSize: 11, fontWeight: 700 }}>
                Lv {selectedOp.level} · {selectedOp.xp} XP
              </span>
            </div>

            <div className="op-stat-chips mono">
              <span className="tac-pill tac-pill-cyan">Max AP: {maxAp}</span>
              <span className="tac-pill tac-pill-emerald">
                Base Acc: +{Math.round(totalAccBp / 100)}%
              </span>
              <span
                className={`tac-pill ${perkMods.walkApDiscount > 0 ? 'tac-pill-emerald' : 'tac-pill-muted'}`}
              >
                Walk AP: {walkOrthoAp}/{walkDiagAp}
              </span>
              <span className="tac-pill tac-pill-muted">Vision: {visionRange}t</span>
              <span className="tac-pill tac-pill-muted">
                Thorax HP: {selectedOp.limbs.THORAX.maxHp}
              </span>
            </div>

            {nextLv && nextXp !== null && (
              <div className="slot-item-sub mono">
                Next (Lv {nextLv} @ {nextXp} XP): +4% Acc, +5 Thorax HP, +1 kg Carry
                {nextApGain > 0 ? `, +${nextApGain} Max AP` : ''}, +1 Perk choice
              </div>
            )}

            <div className="perk-tier-list">
              {PERK_TIERS.map((tierDef) => {
                const unlocked = selectedOp.level >= tierDef.unlockLevel;
                const pickedId = selectedOp.perks?.find(
                  (id) => getPerkDef(id)?.tier === tierDef.tier
                );
                return (
                  <div key={tierDef.tier} className="perk-tier-row">
                    <div className="perk-tier-head">
                      <span className="mono" style={{ fontSize: 11, fontWeight: 700 }}>
                        TIER {tierDef.tier} · LV {tierDef.unlockLevel}
                      </span>
                      {pickedId ? (
                        <span className="tac-pill tac-pill-emerald">ACTIVE</span>
                      ) : unlocked ? (
                        <span className="tac-pill tac-pill-amber">CHOOSE 1</span>
                      ) : (
                        <span className="tac-pill tac-pill-muted">LOCKED</span>
                      )}
                    </div>
                    <div className="perk-choice-grid">
                      {tierDef.choices.map((perk) => {
                        const isPicked = pickedId === perk.id;
                        const isDimmed = Boolean(pickedId && !isPicked);
                        return (
                          <div
                            key={perk.id}
                            className={`perk-card${isPicked ? ' active' : ''}${
                              !unlocked ? ' locked' : isDimmed ? ' dimmed' : ''
                            }`}
                          >
                            <div className="perk-card-top">
                              <strong style={{ fontSize: 12 }}>{perk.name}</strong>
                              <span
                                className={`tac-pill ${
                                  isPicked
                                    ? 'tac-pill-emerald'
                                    : unlocked && !isDimmed
                                      ? 'tac-pill-cyan'
                                      : 'tac-pill-muted'
                                }`}
                              >
                                {perk.shortEffect}
                              </span>
                            </div>
                            <div className="slot-item-sub" style={{ fontSize: 11 }}>
                              {perk.description}
                            </div>
                            {unlocked && !pickedId && (
                              <button
                                type="button"
                                className="tac-btn tac-btn-sm tac-btn-primary"
                                style={{ alignSelf: 'flex-start', marginTop: 4 }}
                                onClick={() => onSelectPerk(selectedOp.id, perk.id)}
                              >
                                Pick Perk
                              </button>
                            )}
                            {!unlocked && (
                              <span className="mono dim" style={{ fontSize: 10 }}>
                                Unlocks Lv {tierDef.unlockLevel}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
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
                      {weaponDef.caliber} · {effMagCapacity}rd · Noise {effWeaponNoise}t · Rng{' '}
                      {effWeaponOptRange}/{effWeaponMaxRange}t
                    </span>
                    <span className="slot-item-sub mono">
                      Snap {weaponDef.snapAp} / Aim {weaponDef.aimedAp} /{' '}
                      {weaponDef.burstCount === 0
                        ? 'SEMI ONLY'
                        : `Burst ${weaponDef.burstAp} (×${weaponDef.burstCount})`}
                    </span>
                  </div>
                  <span className="mono dim" style={{ fontSize: 11 }}>
                    {(getItemInstanceWeightG(weapon) / 1000).toFixed(2)} kg
                  </span>
                </div>
                <div className="mod-chips">
                  <span className={`tac-pill ${muzzleDef ? 'tac-pill-emerald' : 'tac-pill-muted'}`}>
                    Muzzle: {muzzleDef?.shortName ?? 'None'}
                  </span>
                  <span className={`tac-pill ${opticDef ? 'tac-pill-emerald' : 'tac-pill-muted'}`}>
                    Optic: {opticDef?.shortName ?? 'None'}
                  </span>
                  <span
                    className={`tac-pill ${underbarrelDef ? 'tac-pill-emerald' : 'tac-pill-muted'}`}
                  >
                    Underbarrel: {underbarrelDef?.shortName ?? 'None'}
                  </span>
                  <span
                    className={`tac-pill ${activeMagDef ? 'tac-pill-emerald' : 'tac-pill-muted'}`}
                  >
                    Mag: {activeMagDef?.shortName ?? `Std ${weaponDef.magCapacity}rd`}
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

          {/* Load-Bearing Gear: Tactical Rig & Backpack */}
          <div className="dock-grid-2">
            <div className="slot-card tac-panel">
              <div className="slot-header">
                <span className="tac-section-title">Tactical Rig</span>
                {rig && (
                  <button
                    type="button"
                    className="tac-btn tac-btn-sm"
                    title="Excess items automatically move to stash"
                    onClick={() => onUnequipItem(selectedOp.id, 'rig')}
                  >
                    Remove
                  </button>
                )}
              </div>
              {rig && rigDef ? (
                <div>
                  <div className="slot-item-name">{rigDef.shortName}</div>
                  <div className="slot-item-sub mono">
                    +{rigDef.rigSlots} slots ({rigSpace.maxSlots} total) · +
                    {(rigDef.carryBonusG / 1000).toFixed(0)} kg
                  </div>
                </div>
              ) : (
                <div className="slot-item-sub dim">
                  Pockets only ({BASE_POCKET_SLOTS} slots)
                </div>
              )}
              {stashRigs.length > 0 && (
                <select
                  className="tac-select gear-swap-select"
                  aria-label="Equip rig from stash"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) onEquipItem(selectedOp.id, e.target.value, 'rig');
                  }}
                >
                  <option value="">Swap rig from stash…</option>
                  {stashRigs.map((item) => {
                    const def = getRigDef(item.defId);
                    return (
                      <option key={item.id} value={item.id}>
                        {def?.shortName ?? item.defId} (+{def?.rigSlots ?? 0}s, +
                        {((def?.carryBonusG ?? 0) / 1000).toFixed(0)} kg)
                      </option>
                    );
                  })}
                </select>
              )}
            </div>

            <div className="slot-card tac-panel">
              <div className="slot-header">
                <span className="tac-section-title">Backpack</span>
                {backpack && (
                  <button
                    type="button"
                    className="tac-btn tac-btn-sm"
                    onClick={() => onUnequipItem(selectedOp.id, 'backpack')}
                  >
                    Remove
                  </button>
                )}
              </div>
              {backpack && backpackDef ? (
                <div>
                  <div className="slot-item-name">{backpackDef.shortName}</div>
                  <div className="slot-item-sub mono">
                    +{backpackDef.backpackSlots} slots ({packSlots} total) · +
                    {(backpackDef.carryBonusG / 1000).toFixed(0)} kg
                  </div>
                </div>
              ) : (
                <div className="slot-item-sub dim">
                  Utility pouch only ({BASE_LOOT_POUCH_SLOTS} slots)
                </div>
              )}
              {stashPacks.length > 0 && (
                <select
                  className="tac-select gear-swap-select"
                  aria-label="Equip backpack from stash"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) onEquipItem(selectedOp.id, e.target.value, 'backpack');
                  }}
                >
                  <option value="">Swap pack from stash…</option>
                  {stashPacks.map((item) => {
                    const def = getBackpackDef(item.defId);
                    return (
                      <option key={item.id} value={item.id}>
                        {def?.shortName ?? item.defId} (+{def?.backpackSlots ?? 0}s, +
                        {((def?.carryBonusG ?? 0) / 1000).toFixed(0)} kg)
                      </option>
                    );
                  })}
                </select>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Rig Magazines, Loose Ammo & Meds */}
        <div className="loadout-column">
          {/* Rig Magazines (always visible so player can unload & load ammo in either mode) */}
          <div className="slot-card tac-panel">
            <div className="slot-header">
              <span className="tac-section-title">
                Rig Magazines ({selectedOp.loadout.rigMags.length})
              </span>
              {campaign.reloadMode === 'magazines' && (
                <button
                  type="button"
                  className="tac-btn tac-btn-sm tac-btn-cyan"
                  onClick={() => onAutoPackMags(selectedOp.id)}
                >
                  Auto-Pack
                </button>
              )}
            </div>

            {selectedOp.loadout.rigMags.length === 0 ? (
              <div className="tac-empty">No magazines in rig. Move mags from Stash.</div>
            ) : (
              <div className="bucket-list">
                {selectedOp.loadout.rigMags.map((mag) => {
                  const magDef = getMagDef(mag.defId);
                  if (!magDef) return null;
                  const loadedCount = Math.max(0, Math.trunc(mag.loadedCount ?? 0));
                  const loadedAmmo = mag.loadedAmmoDefId
                    ? getAmmoDef(mag.loadedAmmoDefId)
                    : undefined;
                  const isActive =
                    campaign.reloadMode === 'magazines' && selectedOp.activeMagItemId === mag.id;
                  const isCompatWithWeapon =
                    weaponDef !== undefined && isMagCompatibleWithWeapon(mag.defId, weaponDef.id);
                  const compatAmmoDefs = AMMO_DEFS.filter(
                    (a) =>
                      a.caliber === magDef.caliber &&
                      getAvailableAmmoCount(selectedOp, campaign.stash, a.id) > 0
                  );
                  const chosenAmmoId =
                    selectedAmmoByMagId[mag.id] &&
                    compatAmmoDefs.some((a) => a.id === selectedAmmoByMagId[mag.id])
                      ? selectedAmmoByMagId[mag.id]!
                      : compatAmmoDefs[0]?.id ?? '';
                  const isPartial = loadedCount > 0 && loadedCount < magDef.capacity;
                  const isFull = loadedCount >= magDef.capacity;

                  return (
                    <div key={mag.id} className="mag-card-row">
                      <div className="slot-header">
                        <div className="slot-item-meta">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span className="slot-item-name">{magDef.shortName}</span>
                            <span className="slot-badge mono">{getItemSlotSize(mag)}s</span>
                            {magDef.snapAccBonusBp ? (
                              <span
                                className={`tac-pill ${magDef.snapAccBonusBp > 0 ? 'tac-pill-cyan' : 'tac-pill-muted'}`}
                              >
                                {magDef.snapAccBonusBp > 0 ? '+' : ''}
                                {Math.round(magDef.snapAccBonusBp / 100)}% Snap
                              </span>
                            ) : null}
                            {isActive && <span className="tac-pill tac-pill-amber">IN GUN</span>}
                            {weaponDef && !isCompatWithWeapon && (
                              <span className="tac-pill tac-pill-crimson">NO FIT</span>
                            )}
                          </div>
                          <span className="slot-item-sub mono">
                            {loadedCount}/{magDef.capacity} rd
                            {loadedAmmo
                              ? ` · ${loadedAmmo.shortName} (Pen ${loadedAmmo.penPower})`
                              : ' · EMPTY'}
                          </span>
                        </div>
                        <div className="slot-actions">
                          {campaign.reloadMode === 'magazines' &&
                            weapon &&
                            isCompatWithWeapon &&
                            !isActive && (
                              <button
                                type="button"
                                className="tac-btn tac-btn-sm tac-btn-primary"
                                onClick={() => onAttachMod(selectedOp.id, mag.id, weapon.id)}
                              >
                                Insert
                              </button>
                            )}
                          <button
                            type="button"
                            className="tac-btn tac-btn-sm"
                            onClick={() => onMoveItemToStash(selectedOp.id, mag.id, 'rigMags')}
                          >
                            Stash
                          </button>
                        </div>
                      </div>

                      <div className="mag-controls-row">
                        {loadedCount > 0 && (
                          <button
                            type="button"
                            className="tac-btn tac-btn-sm tac-btn-danger"
                            onClick={() => onUnloadMag(mag.id, selectedOp.id)}
                          >
                            Unload
                          </button>
                        )}
                        {isPartial && mag.loadedAmmoDefId && (
                          <button
                            type="button"
                            className="tac-btn tac-btn-sm tac-btn-emerald"
                            disabled={
                              getAvailableAmmoCount(
                                selectedOp,
                                campaign.stash,
                                mag.loadedAmmoDefId
                              ) <= 0
                            }
                            onClick={() =>
                              onLoadMag(mag.id, mag.loadedAmmoDefId!, selectedOp.id)
                            }
                          >
                            Top Up {loadedAmmo?.grade.toUpperCase()}
                          </button>
                        )}
                        {!isFull && loadedCount === 0 && (
                          <>
                            <select
                              className="tac-select"
                              aria-label={`Select ammo for ${magDef.shortName}`}
                              value={chosenAmmoId}
                              disabled={compatAmmoDefs.length === 0}
                              onChange={(e) =>
                                setSelectedAmmoByMagId((prev) => ({
                                  ...prev,
                                  [mag.id]: e.target.value,
                                }))
                              }
                            >
                              {compatAmmoDefs.length === 0 ? (
                                <option value="">No {magDef.caliber} ammo</option>
                              ) : (
                                compatAmmoDefs.map((a) => (
                                  <option key={a.id} value={a.id}>
                                    {a.shortName} ({getAvailableAmmoCount(selectedOp, campaign.stash, a.id)}) · P{a.penPower}
                                  </option>
                                ))
                              )}
                            </select>
                            <button
                              type="button"
                              className="tac-btn tac-btn-sm tac-btn-emerald"
                              disabled={!chosenAmmoId}
                              onClick={() => onLoadMag(mag.id, chosenAmmoId, selectedOp.id)}
                            >
                              Load
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Loose Ammo Pool */}
          <div className="slot-card tac-panel">
            <span className="tac-section-title">
              Loose Ammo ({selectedOp.loadout.ammoPool.length} stacks)
            </span>
            {selectedOp.loadout.ammoPool.length === 0 ? (
              <div className="tac-empty">No loose ammo carried. Move ammo from Stash.</div>
            ) : (
              <div className="bucket-list">
                {selectedOp.loadout.ammoPool.map((stack) => {
                  const ammoDef = getAmmoDef(stack.defId);
                  return (
                    <div key={stack.id} className="slot-item-row">
                      <div className="slot-item-meta">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="slot-item-name">{ammoDef?.name ?? stack.defId}</span>
                          <span className="slot-badge mono">{getItemSlotSize(stack)}s</span>
                        </div>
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
            )}
          </div>

          {/* Medical Pouch */}
          <div className="slot-card tac-panel">
            <span className="tac-section-title">
              Medical Pouch ({selectedOp.loadout.meds.length})
            </span>
            {selectedOp.loadout.meds.length === 0 ? (
              <div className="tac-empty">No meds equipped. Add Bandages, Splints, or IFAKs.</div>
            ) : (
              <div className="bucket-list">
                {selectedOp.loadout.meds.map((med) => {
                  const medDef = getMedDef(med.defId);
                  return (
                    <div key={med.id} className="slot-item-row">
                      <div className="slot-item-meta">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="slot-item-name">{medDef?.name ?? med.defId}</span>
                          <span className="slot-badge mono">{getItemSlotSize(med)}s</span>
                        </div>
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
        reloadMode={campaign.reloadMode}
        rigMags={selectedOp.loadout.rigMags}
        activeMagItemId={selectedOp.activeMagItemId}
        onAttachMod={onAttachMod}
        onDetachMod={onDetachMod}
        onClose={() => setModDrawerOpen(false)}
      />
    </section>
  );
};
