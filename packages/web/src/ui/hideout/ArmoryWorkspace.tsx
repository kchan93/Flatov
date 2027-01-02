import React, { useMemo, useState } from 'react';
import {
  AMMO_DEFS,
  BASE_POCKET_SLOTS,
  MAX_OPERATOR_LEVEL,
  PERK_TIERS,
  WEAPON_DEFS,
  XP_LEVEL_THRESHOLDS,
  canFitItemInRig,
  getActiveMagDefForUnit,
  getAmmoDef,
  getArmorDef,
  getAttachedModDefs,
  getBackpackCapacitySlots,
  getBackpackDef,
  getGunshotNoiseRadius,
  getItemDef,
  getItemInstanceWeightG,
  getItemInsuranceCost,
  getItemSlotSize,
  getKeyDef,
  getLevelBonuses,
  getLoadoutWeightG,
  getMagDef,
  getMedDef,
  getModDef,
  getOperatorInsuranceCost,
  getOperatorMaxAp,
  getOperatorMaxCarryCapacityG,
  getOperatorRigSpace,
  getOperatorVisionRange,
  getPerkDef,
  getPerkModifiers,
  getRigDef,
  getRoleDef,
  getThrowableDef,
  getUnspentPerkTiers,
  getValuableDef,
  getWeaponDef,
  getWeaponMagCapacity,
  isMagCompatibleWithWeapon,
  isModCompatibleWithWeapon,
} from '@flatov/sim';
import type {
  CampaignState,
  Credits,
  EntityId,
  EquipmentSlot,
  ItemDefId,
  ItemInstance,
  ItemInstanceId,
  LoadoutBucket,
  ModSlot,
  OperatorRosterEntry,
  PerkId,
} from '@flatov/sim';
import { MiniLimbSvg } from '../raid/LimbDoll';
import {
  ARMORY_FILTER_OPTIONS,
  formatItemWeightKg,
  getAvailableAmmoCount,
  getCategoryTag,
  getCompactItemSummary,
  getOperatorHealthPct,
  getStashAmmoCount,
  groupStashItems,
  isOperatorInjured,
  matchesArmoryStashFilter,
} from './armoryHelpers';
import type { ArmorySlotFilter, ArmoryStashFilter, StashItemGroup } from './armoryHelpers';
import { ModDrawer } from './ModDrawer';

export interface ArmoryWorkspaceProps {
  campaign: CampaignState;
  selectedOperatorId: EntityId;
  getArmorItemRepairCost?: (item: ItemInstance | null | undefined) => Credits;
  getOperatorRepairCost?: (entry: OperatorRosterEntry) => Credits;
  getOperatorInsuranceFee?: (entry: OperatorRosterEntry) => Credits;
  onSelectOperator: (operatorId: EntityId) => void;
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
  onMoveItemToOperator: (
    operatorId: EntityId,
    itemId: ItemInstanceId,
    bucket: LoadoutBucket,
    quantity?: number
  ) => void;
  onMoveItemToStash: (operatorId: EntityId, itemId: ItemInstanceId, bucket: LoadoutBucket) => void;
  onAttachMod: (operatorId: EntityId, modItemId: ItemInstanceId, weaponItemId: ItemInstanceId) => void;
  onDetachMod: (operatorId: EntityId, slot: ModSlot, weaponItemId: ItemInstanceId) => void;
  onSelectPerk: (operatorId: EntityId, perkId: PerkId) => void;
  onQuickUseMed?: (itemId: ItemInstanceId, operatorId: EntityId) => void;
  onRepairArmor?: (itemId?: ItemInstanceId, operatorId?: EntityId) => void;
  onInsureItem?: (operatorId: EntityId, slot: EquipmentSlot) => void;
  onInsureSquad?: (operatorId?: EntityId) => void;
}

type DragPayload =
  | { source: 'stash'; itemId: ItemInstanceId; defId: ItemDefId }
  | { source: 'equipped'; slot: EquipmentSlot; itemId: ItemInstanceId }
  | { source: 'rig'; bucket: LoadoutBucket; itemId: ItemInstanceId }
  | { source: 'mod'; modSlot: ModSlot; weaponItemId: ItemInstanceId };

const DRAG_MIME = 'application/x-flatov-armory';

function xpProgressPct(xp: number, level: number): number {
  const safeLevel = Math.max(1, Math.min(MAX_OPERATOR_LEVEL, level));
  if (safeLevel >= MAX_OPERATOR_LEVEL) return 100;
  const floorXp = XP_LEVEL_THRESHOLDS[safeLevel - 1] ?? 0;
  const nextXp =
    XP_LEVEL_THRESHOLDS[safeLevel] ?? XP_LEVEL_THRESHOLDS[XP_LEVEL_THRESHOLDS.length - 1]!;
  return Math.max(0, Math.min(100, ((xp - floorXp) / Math.max(1, nextXp - floorXp)) * 100));
}

function readDragPayload(e: React.DragEvent<HTMLElement>): DragPayload | null {
  try {
    const raw =
      e.dataTransfer.getData(DRAG_MIME) || e.dataTransfer.getData('text/plain');
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null || !('source' in parsed)) {
      return null;
    }
    return parsed as DragPayload;
  } catch {
    return null;
  }
}

function writeDragPayload(e: React.DragEvent<HTMLElement>, payload: DragPayload): void {
  const serialized = JSON.stringify(payload);
  e.dataTransfer.setData(DRAG_MIME, serialized);
  e.dataTransfer.setData('text/plain', serialized);
  e.dataTransfer.effectAllowed = 'move';
}

function slotMatchesFilter(
  current: ArmorySlotFilter | null,
  target: ArmorySlotFilter
): boolean {
  if (!current || current.kind !== target.kind) {
    return false;
  }
  if (current.kind === 'modSlot' && target.kind === 'modSlot') {
    return current.modSlot === target.modSlot;
  }
  return true;
}

export const ArmoryWorkspace: React.FC<ArmoryWorkspaceProps> = ({
  campaign,
  selectedOperatorId,
  getArmorItemRepairCost,
  getOperatorRepairCost: _getOperatorRepairCost,
  getOperatorInsuranceFee,
  onSelectOperator,
  onAutoPackMags,
  onUnloadMag,
  onLoadMag,
  onEquipItem,
  onUnequipItem,
  onMoveItemToOperator,
  onMoveItemToStash,
  onAttachMod,
  onDetachMod,
  onSelectPerk,
  onQuickUseMed,
  onRepairArmor,
  onInsureItem,
  onInsureSquad,
}) => {
  const [opSubTab, setOpSubTab] = useState<'gear' | 'perks'>('gear');
  const [slotFilter, setSlotFilter] = useState<ArmorySlotFilter | null>(null);
  const [stashFilter, setStashFilter] = useState<ArmoryStashFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedGroupKey, setExpandedGroupKey] = useState<string | null>(null);
  const [modDrawerOpen, setModDrawerOpen] = useState(false);
  const [selectedAmmoByMagId, setSelectedAmmoByMagId] = useState<Record<string, ItemDefId>>({});
  const [activeDropTarget, setActiveDropTarget] = useState<string | null>(null);

  const selectedOp: OperatorRosterEntry | undefined =
    campaign.roster.find((op) => op.id === selectedOperatorId) ?? campaign.roster[0];

  const stashGroups = useMemo<StashItemGroup[]>(() => {
    if (!selectedOp) {
      return [];
    }
    const matching = campaign.stash.filter((item) =>
      matchesArmoryStashFilter(item, selectedOp, slotFilter, stashFilter, searchQuery)
    );
    return groupStashItems(matching);
  }, [campaign.stash, selectedOp, slotFilter, stashFilter, searchQuery]);

  if (!selectedOp) {
    return <div className="tac-empty">No operators in roster.</div>;
  }

  const toggleSlotFilter = (next: ArmorySlotFilter) => {
    setSlotFilter((prev) => (slotMatchesFilter(prev, next) ? null : next));
  };

  const handleSelectOperator = (opId: EntityId) => {
    onSelectOperator(opId);
    setSlotFilter(null);
  };

  const roleDef = getRoleDef(selectedOp.role);
  const levelBonuses = getLevelBonuses(selectedOp.level);
  const perkMods = getPerkModifiers(selectedOp.perks);
  const maxAp = getOperatorMaxAp(selectedOp.level, selectedOp.perks);
  const totalAccBp =
    roleDef.accuracyBonusBp + levelBonuses.accuracyBonusBp + perkMods.accuracyBonusBp;
  const walkOrthoAp = Math.max(1, 2 - perkMods.walkApDiscount);
  const walkDiagAp = Math.max(1, 3 - perkMods.walkApDiscount);
  const nextLv = selectedOp.level < MAX_OPERATOR_LEVEL ? selectedOp.level + 1 : null;
  const nextXp = nextLv ? (XP_LEVEL_THRESHOLDS[nextLv - 1] ?? null) : null;
  const nextLevelBonuses = nextLv ? getLevelBonuses(nextLv) : null;
  const nextAccGainPct = nextLevelBonuses
    ? Math.round((nextLevelBonuses.accuracyBonusBp - levelBonuses.accuracyBonusBp) / 100)
    : 0;
  const nextHpGain = nextLevelBonuses
    ? nextLevelBonuses.thoraxHpBonus - levelBonuses.thoraxHpBonus
    : 0;
  const nextKgGain = nextLevelBonuses
    ? Math.round((nextLevelBonuses.carryCapacityBonusG - levelBonuses.carryCapacityBonusG) / 1000)
    : 0;
  const nextApGain = nextLevelBonuses ? nextLevelBonuses.maxApBonus - levelBonuses.maxApBonus : 0;
  const unspentPerksCount = getUnspentPerkTiers(selectedOp.level, selectedOp.perks).length;

  const weightG = getLoadoutWeightG(selectedOp.loadout);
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
  const activeMagDef = getActiveMagDefForUnit(selectedOp.loadout, selectedOp.activeMagItemId);
  const effMagCapacity =
    activeMagDef?.capacity ??
    (weapon && weaponDef ? getWeaponMagCapacity(weapon, weaponDef) : 0);
  const activeMagItem = selectedOp.activeMagItemId
    ? selectedOp.loadout.rigMags.find((m) => m.id === selectedOp.activeMagItemId)
    : undefined;
  const activeLoadedAmmoId = activeMagItem?.loadedAmmoDefId ?? selectedOp.activeAmmoDefId;
  const activeLoadedAmmoDef = activeLoadedAmmoId ? getAmmoDef(activeLoadedAmmoId) : undefined;
  const totalModVision = attachedModDefs.reduce((sum, m) => sum + (m.visionBonus ?? 0), 0);
  const effWeaponNoise = weaponDef
    ? getGunshotNoiseRadius(weaponDef, weapon, activeLoadedAmmoDef)
    : 0;
  const effWeaponOptRange = weaponDef
    ? Math.max(
        1,
        weaponDef.optimalRangeTiles +
          attachedModDefs.reduce((sum, m) => sum + (m.optimalRangeBonus ?? 0), 0) +
          Math.trunc(activeLoadedAmmoDef?.optimalRangeDelta ?? 0)
      )
    : 0;
  const effWeaponMaxRange = weaponDef
    ? Math.max(
        effWeaponOptRange,
        weaponDef.rangeTiles +
          attachedModDefs.reduce((sum, m) => sum + (m.rangeBonus ?? 0), 0) +
          Math.trunc(activeLoadedAmmoDef?.maxRangeDelta ?? 0)
      )
    : 0;
  const visionRange = getOperatorVisionRange(selectedOp.role, totalModVision, selectedOp.perks);

  const helmet = selectedOp.loadout.helmet;
  const helmetDef = helmet ? getArmorDef(helmet.defId) : undefined;
  const vest = selectedOp.loadout.vest;
  const vestDef = vest ? getArmorDef(vest.defId) : undefined;
  const rig = selectedOp.loadout.rig;
  const rigDef = rig ? getRigDef(rig.defId) : undefined;
  const backpack = selectedOp.loadout.backpack;
  const backpackDef = backpack ? getBackpackDef(backpack.defId) : undefined;

  const isSlotActive = (target: ArmorySlotFilter): boolean => slotMatchesFilter(slotFilter, target);

  const makeDropHandlers = (
    targetId: string,
    onDropPayload: (payload: DragPayload) => void
  ) => ({
    onDragOver: (e: React.DragEvent<HTMLElement>) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (activeDropTarget !== targetId) {
        setActiveDropTarget(targetId);
      }
    },
    onDragLeave: (e: React.DragEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        if (activeDropTarget === targetId) {
          setActiveDropTarget(null);
        }
      }
    },
    onDrop: (e: React.DragEvent<HTMLElement>) => {
      e.preventDefault();
      setActiveDropTarget(null);
      const payload = readDragPayload(e);
      if (payload) {
        onDropPayload(payload);
      }
    },
  });

  const handleDropOnGearSlot = (slot: EquipmentSlot, payload: DragPayload) => {
    if (payload.source !== 'stash') {
      return;
    }
    const def = getItemDef(payload.defId);
    if (!def) {
      return;
    }
    if (slot === 'weapon' && weapon) {
      if (def.category === 'mod' && isModCompatibleWithWeapon(payload.defId, weapon.defId)) {
        onAttachMod(selectedOp.id, payload.itemId, weapon.id);
        return;
      }
      if (def.category === 'magazine' && isMagCompatibleWithWeapon(payload.defId, weapon.defId)) {
        onAttachMod(selectedOp.id, payload.itemId, weapon.id);
        return;
      }
    }
    const expectedCategory = slot === 'vest' ? 'armor' : slot;
    if (def.category === expectedCategory) {
      onEquipItem(selectedOp.id, payload.itemId, slot);
    }
  };

  const handleDropOnRig = (payload: DragPayload) => {
    if (payload.source !== 'stash') {
      return;
    }
    const def = getItemDef(payload.defId);
    if (!def) {
      return;
    }
    if (def.category === 'magazine') {
      onMoveItemToOperator(selectedOp.id, payload.itemId, 'rigMags');
    } else if (def.category === 'ammo') {
      onMoveItemToOperator(selectedOp.id, payload.itemId, 'ammoPool');
    } else if (def.category === 'med') {
      onMoveItemToOperator(selectedOp.id, payload.itemId, 'meds');
    } else if (def.category === 'throwable') {
      onMoveItemToOperator(selectedOp.id, payload.itemId, 'throwables');
    } else if (def.category === 'key') {
      onMoveItemToOperator(selectedOp.id, payload.itemId, 'keys');
    }
  };

  const handleDropOnStash = (payload: DragPayload) => {
    if (payload.source === 'equipped') {
      onUnequipItem(selectedOp.id, payload.slot);
    } else if (payload.source === 'rig') {
      onMoveItemToStash(selectedOp.id, payload.itemId, payload.bucket);
    } else if (payload.source === 'mod') {
      onDetachMod(selectedOp.id, payload.modSlot, payload.weaponItemId);
    }
  };

  const handleQuickStashPrimaryAction = (item: ItemInstance) => {
    const def = getItemDef(item.defId);
    if (!def) {
      return;
    }
    if (def.category === 'weapon') {
      onEquipItem(selectedOp.id, item.id, 'weapon');
    } else if (def.category === 'helmet') {
      onEquipItem(selectedOp.id, item.id, 'helmet');
    } else if (def.category === 'armor') {
      onEquipItem(selectedOp.id, item.id, 'vest');
    } else if (def.category === 'rig') {
      onEquipItem(selectedOp.id, item.id, 'rig');
    } else if (def.category === 'backpack') {
      onEquipItem(selectedOp.id, item.id, 'backpack');
    } else if (
      def.category === 'mod' &&
      weapon &&
      isModCompatibleWithWeapon(item.defId, weapon.defId)
    ) {
      onAttachMod(selectedOp.id, item.id, weapon.id);
    } else if (
      def.category === 'magazine' &&
      weapon &&
      isMagCompatibleWithWeapon(item.defId, weapon.defId)
    ) {
      onAttachMod(selectedOp.id, item.id, weapon.id);
    }
  };

  const handleQuickAddToRig = (item: ItemInstance) => {
    const def = getItemDef(item.defId);
    if (!def) {
      return;
    }
    if (def.category === 'magazine') {
      onMoveItemToOperator(selectedOp.id, item.id, 'rigMags');
    } else if (def.category === 'ammo') {
      onMoveItemToOperator(selectedOp.id, item.id, 'ammoPool');
    } else if (def.category === 'med') {
      onMoveItemToOperator(selectedOp.id, item.id, 'meds');
    } else if (def.category === 'throwable') {
      onMoveItemToOperator(selectedOp.id, item.id, 'throwables');
    } else if (def.category === 'key') {
      onMoveItemToOperator(selectedOp.id, item.id, 'keys');
    }
  };

  const renderExpandedGroupDetails = (item: ItemInstance) => {
    const def = getItemDef(item.defId);
    if (!def) {
      return null;
    }
    const wpn = getWeaponDef(item.defId);
    const rigDefItem = getRigDef(item.defId);
    const packDefItem = getBackpackDef(item.defId);
    const ammoDefItem = getAmmoDef(item.defId);
    const armorDefItem = getArmorDef(item.defId);
    const magDefItem = getMagDef(item.defId);
    const modDefItem = getModDef(item.defId);
    const medDefItem = getMedDef(item.defId);
    const throwDefItem = getThrowableDef(item.defId);
    const valDefItem = getValuableDef(item.defId);
    const stashArmorRepairCost =
      armorDefItem && getArmorItemRepairCost ? getArmorItemRepairCost(item) : 0;

    const compatAmmoDefs = magDefItem
      ? AMMO_DEFS.filter(
          (a) => a.caliber === magDefItem.caliber && getStashAmmoCount(campaign.stash, a.id) > 0
        )
      : [];
    const chosenStashMagAmmoId = magDefItem
      ? selectedAmmoByMagId[item.id] &&
        compatAmmoDefs.some((a) => a.id === selectedAmmoByMagId[item.id])
        ? selectedAmmoByMagId[item.id]!
        : (compatAmmoDefs[0]?.id ?? '')
      : '';
    const magLoadedCount = Math.max(0, Math.trunc(item.loadedCount ?? 0));
    const magLoadedAmmoDef = item.loadedAmmoDefId ? getAmmoDef(item.loadedAmmoDefId) : undefined;

    return (
      <div className="armory-stash-detail">
        <div className="slot-item-sub">{def.description}</div>

        <div className="stat-kv-grid">
          <div className="stat-kv">
            <span className="stat-kv-label">Weight / Size</span>
            <span className="stat-kv-val">
              {formatItemWeightKg(item)} · {getItemSlotSize(item)}s
            </span>
          </div>

          {wpn && (
            <>
              <div className="stat-kv">
                <span className="stat-kv-label">Acc / Range</span>
                <span className="stat-kv-val">
                  {Math.round(wpn.baseAccBp / 100)}% · {wpn.optimalRangeTiles}/{wpn.rangeTiles}t
                </span>
              </div>
              <div className="stat-kv">
                <span className="stat-kv-label">Mag / Noise</span>
                <span className="stat-kv-val">
                  {getWeaponMagCapacity(item, wpn)} rd · {wpn.noiseRadius}t
                </span>
              </div>
              <div className="stat-kv">
                <span className="stat-kv-label">AP (Snap/Aim/Bst)</span>
                <span className="stat-kv-val text-cyan">
                  {wpn.snapAp}/{wpn.aimedAp}/
                  {wpn.burstCount > 0 ? `${wpn.burstAp}×${wpn.burstCount}` : '—'}
                </span>
              </div>
            </>
          )}

          {magDefItem && (
            <>
              <div className="stat-kv">
                <span className="stat-kv-label">Loaded</span>
                <span className="stat-kv-val">
                  {magLoadedCount}/{magDefItem.capacity}
                  {magLoadedAmmoDef ? ` ${magLoadedAmmoDef.grade.toUpperCase()}` : ''}
                </span>
              </div>
              <div className="stat-kv" style={{ gridColumn: '1 / -1' }}>
                <span className="stat-kv-label">Fits Weapon</span>
                <span className="stat-kv-val">
                  {magDefItem.compatibleWeaponDefIds
                    .map((id) => getWeaponDef(id)?.shortName ?? id)
                    .join(', ')}
                </span>
              </div>
              {magDefItem.snapAccBonusBp ? (
                <div className="stat-kv" style={{ gridColumn: '1 / -1' }}>
                  <span className="stat-kv-label">Handling</span>
                  <span
                    className={`stat-kv-val ${magDefItem.snapAccBonusBp > 0 ? 'text-cyan' : 'text-amber'}`}
                  >
                    {magDefItem.snapAccBonusBp > 0 ? '+' : ''}
                    {Math.round(magDefItem.snapAccBonusBp / 100)}% Snap Accuracy
                  </span>
                </div>
              ) : null}
            </>
          )}

          {modDefItem && (
            <div className="stat-kv" style={{ gridColumn: '1 / -1' }}>
              <span className="stat-kv-label">Fits Weapons</span>
              <span className="stat-kv-val">
                {WEAPON_DEFS.filter((w) => w.compatibleMods.includes(modDefItem.id))
                  .map((w) => w.shortName)
                  .join(', ')}
              </span>
            </div>
          )}

          {armorDefItem && (
            <div className="stat-kv">
              <span className="stat-kv-label">Protects</span>
              <span className="stat-kv-val">{armorDefItem.protectedZones.join(', ')}</span>
            </div>
          )}

          {rigDefItem && (
            <div className="stat-kv">
              <span className="stat-kv-label">Capacity</span>
              <span className="stat-kv-val text-cyan">
                +{rigDefItem.rigSlots}s · +{(rigDefItem.carryBonusG / 1000).toFixed(0)} kg
              </span>
            </div>
          )}

          {packDefItem && (
            <div className="stat-kv">
              <span className="stat-kv-label">Capacity</span>
              <span className="stat-kv-val text-emerald">
                +{packDefItem.backpackSlots}s · +{(packDefItem.carryBonusG / 1000).toFixed(0)} kg
              </span>
            </div>
          )}

          {ammoDefItem && (() => {
            const pellets = Math.max(1, Math.trunc(ammoDefItem.pelletCount ?? 1));
            const dmgText =
              pellets > 1 ? `${pellets}×${ammoDefItem.fleshDamage}` : `${ammoDefItem.fleshDamage}`;
            const modNotes: string[] = [];
            if (ammoDefItem.optimalRangeDelta || ammoDefItem.maxRangeDelta) {
              const o = ammoDefItem.optimalRangeDelta ?? 0;
              const m = ammoDefItem.maxRangeDelta ?? 0;
              modNotes.push(`Rng ${o >= 0 ? '+' : ''}${o}/${m >= 0 ? '+' : ''}${m}t`);
            }
            if (ammoDefItem.accuracyModBp) {
              modNotes.push(
                `Acc ${ammoDefItem.accuracyModBp > 0 ? '+' : ''}${Math.round(ammoDefItem.accuracyModBp / 100)}%`
              );
            }
            if (ammoDefItem.noiseDelta) {
              modNotes.push(
                `Noise ${ammoDefItem.noiseDelta > 0 ? '+' : ''}${ammoDefItem.noiseDelta}t`
              );
            }
            return (
              <>
                <div className="stat-kv">
                  <span className="stat-kv-label">{pellets > 1 ? 'Pellets×DMG / Pen' : 'DMG / Pen'}</span>
                  <span className="stat-kv-val text-amber">
                    {dmgText} / {ammoDefItem.penPower}
                  </span>
                </div>
                {modNotes.length > 0 && (
                  <div className="stat-kv">
                    <span className="stat-kv-label">Ballistics</span>
                    <span className="stat-kv-val text-cyan">{modNotes.join(' · ')}</span>
                  </div>
                )}
              </>
            );
          })()}

          {medDefItem && (
            <div className="stat-kv">
              <span className="stat-kv-label">Charges / AP</span>
              <span className="stat-kv-val">
                {item.charges ?? medDefItem.charges}/{medDefItem.charges} · {medDefItem.apCost} AP
              </span>
            </div>
          )}

          {throwDefItem && (
            <>
              <div className="stat-kv">
                <span className="stat-kv-label">Kind / AP</span>
                <span className="stat-kv-val text-amber">
                  {throwDefItem.throwableKind.toUpperCase()} · {throwDefItem.apCost} AP
                </span>
              </div>
              <div className="stat-kv">
                <span className="stat-kv-label">Range / AoE</span>
                <span className="stat-kv-val">
                  {throwDefItem.maxRangeTiles}t · r{throwDefItem.aoeRadiusTiles}t
                </span>
              </div>
            </>
          )}

          {valDefItem && (
            <div className="stat-kv">
              <span className="stat-kv-label">Sell Value</span>
              <span className="stat-kv-val text-emerald">
                {(valDefItem.valueCredits * Math.max(1, item.quantity ?? 1)).toLocaleString()} ₽
              </span>
            </div>
          )}
        </div>

        {stashArmorRepairCost > 0 && onRepairArmor && (
          <button
            type="button"
            className="tac-btn tac-btn-sm tac-btn-cyan"
            disabled={campaign.credits < stashArmorRepairCost}
            onClick={() => onRepairArmor(item.id, undefined)}
          >
            Repair Armor ({stashArmorRepairCost.toLocaleString()} ₽)
          </button>
        )}

        {magDefItem && (
          <div className="mag-controls-row">
            {magLoadedCount > 0 && (
              <button
                type="button"
                className="tac-btn tac-btn-sm tac-btn-danger"
                onClick={() => onUnloadMag(item.id)}
              >
                Unload ({magLoadedCount})
              </button>
            )}
            {magLoadedCount > 0 && magLoadedCount < magDefItem.capacity && item.loadedAmmoDefId && (
              <button
                type="button"
                className="tac-btn tac-btn-sm tac-btn-emerald"
                disabled={getStashAmmoCount(campaign.stash, item.loadedAmmoDefId) <= 0}
                onClick={() => onLoadMag(item.id, item.loadedAmmoDefId!)}
              >
                Top Up {magLoadedAmmoDef?.shortName ?? ''}
              </button>
            )}
            {magLoadedCount === 0 && (
              <>
                <select
                  className="tac-select"
                  aria-label="Ammo type to load into stash magazine"
                  value={chosenStashMagAmmoId}
                  disabled={compatAmmoDefs.length === 0}
                  onChange={(e) =>
                    setSelectedAmmoByMagId((prev) => ({
                      ...prev,
                      [item.id]: e.target.value,
                    }))
                  }
                >
                  {compatAmmoDefs.length === 0 ? (
                    <option value="">No {magDefItem.caliber} in stash</option>
                  ) : (
                    compatAmmoDefs.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.shortName} ({getStashAmmoCount(campaign.stash, a.id)}) · P{a.penPower}
                      </option>
                    ))
                  )}
                </select>
                <button
                  type="button"
                  className="tac-btn tac-btn-sm tac-btn-emerald"
                  disabled={!chosenStashMagAmmoId}
                  onClick={() => onLoadMag(item.id, chosenStashMagAmmoId)}
                >
                  Load Mag
                </button>
              </>
            )}
          </div>
        )}

        {medDefItem && onQuickUseMed && isOperatorInjured(selectedOp) && (
          <button
            type="button"
            className="tac-btn tac-btn-sm tac-btn-emerald"
            onClick={() => onQuickUseMed(item.id, selectedOp.id)}
          >
            Quick-Use Med on {selectedOp.name}
          </button>
        )}
      </div>
    );
  };

  const renderGearSlotCard = (
    slot: 'helmet' | 'vest' | 'rig' | 'backpack',
    title: string,
    emptyText: string,
    item: ItemInstance | null,
    primaryLabel: string,
    metaLabel: string
  ) => {
    const active = isSlotActive({ kind: slot, label: '' });
    const dropActive = activeDropTarget === `slot:${slot}`;
    const dropProps = makeDropHandlers(`slot:${slot}`, (payload) =>
      handleDropOnGearSlot(slot, payload)
    );
    const repairCost =
      (slot === 'helmet' || slot === 'vest') && item && getArmorItemRepairCost
        ? getArmorItemRepairCost(item)
        : 0;
    const insureCost = item ? getItemInsuranceCost(item, campaign.hideout) : 0;

    return (
      <div
        className={`armory-gear-card${active ? ' armory-slot-active' : ''}${dropActive ? ' armory-drop-active' : ''}`}
        role="button"
        tabIndex={0}
        draggable={item !== null}
        onDragStart={(e) => {
          if (item) {
            writeDragPayload(e, { source: 'equipped', slot, itemId: item.id });
          }
        }}
        onDragEnd={() => setActiveDropTarget(null)}
        onClick={() => toggleSlotFilter({ kind: slot, label: `${selectedOp.name} · ${title}` })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleSlotFilter({ kind: slot, label: `${selectedOp.name} · ${title}` });
          }
        }}
        {...dropProps}
      >
        <div className="slot-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span className="tac-section-title">{title}</span>
            {item?.insured && <span className="tac-pill tac-pill-emerald insured-pill">INS</span>}
          </span>
          {item ? (
            <div className="slot-actions" onClick={(e) => e.stopPropagation()}>
              {repairCost > 0 && onRepairArmor && (
                <button
                  type="button"
                  className="tac-btn tac-btn-sm tac-btn-cyan"
                  disabled={campaign.credits < repairCost}
                  onClick={() => onRepairArmor(item.id, selectedOp.id)}
                >
                  Repair ({repairCost.toLocaleString()} ₽)
                </button>
              )}
              {!item.insured && insureCost > 0 && onInsureItem && (
                <button
                  type="button"
                  className="tac-btn tac-btn-sm tac-btn-emerald"
                  disabled={campaign.credits < insureCost}
                  onClick={() => onInsureItem(selectedOp.id, slot)}
                >
                  Insure {insureCost.toLocaleString()}
                </button>
              )}
              <button
                type="button"
                className="tac-btn tac-btn-sm"
                onClick={() => onUnequipItem(selectedOp.id, slot)}
              >
                Remove
              </button>
            </div>
          ) : (
            <span className="text-amber" style={{ fontSize: 10, fontWeight: 700 }}>
              Filter →
            </span>
          )}
        </div>
        <div className="slot-item-name" style={{ fontSize: 13 }}>
          {item ? primaryLabel : 'Empty'}
        </div>
        <div className="slot-item-sub mono">{item ? metaLabel : emptyText}</div>
      </div>
    );
  };

  const attachmentChips: { slot: ModSlot; label: string; shortValue: string; occupied: boolean }[] =
    weapon && weaponDef
      ? (['muzzle', 'optic', 'underbarrel', 'stock', 'magazine'] as const).map((slot) => {
          if (slot === 'magazine') {
            return {
              slot,
              label: 'Mag',
              shortValue: activeMagDef?.shortName ?? `Std ${weaponDef.magCapacity}rd`,
              occupied: Boolean(selectedOp.activeMagItemId),
            };
          }
          const modItem = weapon.attachedMods?.[slot];
          const modDef = modItem ? getModDef(modItem.defId) : undefined;
          const label =
            slot === 'muzzle'
              ? 'Muzzle'
              : slot === 'optic'
                ? 'Optic'
                : slot === 'underbarrel'
                  ? 'Under'
                  : 'Stock';
          return {
            slot,
            label,
            shortValue: modDef?.shortName ?? 'Empty',
            occupied: modDef !== undefined,
          };
        })
      : [];

  return (
    <section className="armory-root" aria-label="Squad armory and stash">
      {/* Compact Loadout Toolbar */}
      <div className="loadout-toolbar tac-panel">
        <div className="reload-mode-box">
          <span className="reload-tooltip">
            Physical Magazines · Click any slot to filter Stash · Drag gear to equip or stash.
          </span>
        </div>

        <button
          type="button"
          className="tac-btn tac-btn-cyan"
          onClick={() => onAutoPackMags(undefined)}
        >
          Auto-Pack All
        </button>
      </div>

      {/* 3-Column Tarkov Armory Layout */}
      <div className="armory-grid">
        {/* Column 1: Vertical Squad Rail */}
        <aside className="armory-squad-rail tac-panel" aria-label="Squad operators">
          <span className="tac-section-title armory-rail-heading">Squad</span>
          <div className="armory-rail-list" role="tablist" aria-label="Select operator">
            {campaign.roster.map((op) => {
              const rDef = getRoleDef(op.role);
              const isSelected = op.id === selectedOp.id;
              const opRig = getOperatorRigSpace(op.loadout, op.perks);
              const opHpPct = getOperatorHealthPct(op);
              const opUnspent = getUnspentPerkTiers(op.level, op.perks).length;
              const opWeaponName = op.loadout.weapon
                ? (getWeaponDef(op.loadout.weapon.defId)?.shortName ?? op.loadout.weapon.defId)
                : 'Unarmed';
              const opXpPct = xpProgressPct(op.xp, op.level);
              return (
                <button
                  key={op.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`armory-rail-card${isSelected ? ' active' : ''}`}
                  onClick={() => handleSelectOperator(op.id)}
                >
                  <div className="armory-rail-card-head">
                    <MiniLimbSvg limbs={op.limbs} size="sm" />
                    <div className="armory-rail-meta">
                      <div className="op-card-head">
                        <span className="op-name">{op.name}</span>
                        <span className="tac-pill tac-pill-muted">{rDef.shortName}</span>
                      </div>
                      <span className="slot-item-sub mono" style={{ fontSize: 10 }}>
                        {opWeaponName}
                      </span>
                    </div>
                  </div>
                  <div className="weight-meter-row mono" style={{ fontSize: 10 }}>
                    <span className="text-amber">
                      Lv {op.level}
                      {opUnspent > 0 ? ` · +${opUnspent}P` : ''}
                    </span>
                    <span className={opHpPct < 80 ? 'text-amber' : 'text-emerald'}>
                      {opHpPct}% HP · {opRig.usedSlots}/{opRig.maxSlots}s
                    </span>
                  </div>
                  <div className="tac-bar">
                    <div className="tac-bar-fill amber" style={{ width: `${opXpPct}%` }} />
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Column 2: Selected Operator Paper Doll & Rig */}
        <section className="armory-operator-pane tac-panel" aria-label={`${selectedOp.name} loadout`}>
          <div className="armory-pane-head">
            <div className="slot-header" style={{ flexWrap: 'wrap' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <h2 style={{ margin: 0, fontSize: 17 }}>{selectedOp.name}</h2>
                  <span className="tac-pill tac-pill-amber">
                    {roleDef.shortName} · Lv {selectedOp.level}
                  </span>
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
                <div className="slot-item-sub">{roleDef.description}</div>
              </div>

              <div className="tac-segmented" role="tablist" aria-label="Operator view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={opSubTab === 'gear'}
                  className={opSubTab === 'gear' ? 'active' : undefined}
                  onClick={() => setOpSubTab('gear')}
                >
                  Gear
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={opSubTab === 'perks'}
                  className={opSubTab === 'perks' ? 'active' : undefined}
                  onClick={() => setOpSubTab('perks')}
                >
                  Perks{unspentPerksCount > 0 ? ` (+${unspentPerksCount})` : ''}
                </button>
              </div>
            </div>

            <div className="armory-meters-row">
              <div className="weight-meter" style={{ flex: 1, minWidth: 120 }}>
                <div className="weight-meter-row mono">
                  <span className="dim">Weight</span>
                  <span>
                    {(weightG / 1000).toFixed(1)}/{(maxWeightG / 1000).toFixed(1)} kg (
                    {Math.round(weightPct)}%)
                  </span>
                </div>
                <div className="tac-bar">
                  <div
                    className={`tac-bar-fill ${weightColor}`}
                    style={{ width: `${Math.min(100, weightPct)}%` }}
                  />
                </div>
              </div>
              <div className="weight-meter" style={{ flex: 1, minWidth: 120 }}>
                <div className="weight-meter-row mono">
                  <span className="dim">Rig</span>
                  <span>
                    {rigSpace.usedSlots}/{rigSpace.maxSlots}s · Pack {packSlots}s
                  </span>
                </div>
                <div className="tac-bar">
                  <div
                    className={`tac-bar-fill ${rigPct > 95 ? 'amber' : 'cyan'}`}
                    style={{ width: `${Math.min(100, rigPct)}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {opSubTab === 'perks' ? (
            <div className="armory-pane-body">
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

              {nextLv && nextXp !== null ? (
                <div className="slot-item-sub mono">
                  Next (Lv {nextLv} @ {nextXp} XP): +{nextAccGainPct}% Acc, +{nextHpGain} Thorax HP,
                  +{nextKgGain} kg Carry{nextApGain > 0 ? `, +${nextApGain} Max AP` : ''}, +1 Perk
                  choice
                </div>
              ) : (
                <div className="slot-item-sub mono text-emerald">
                  MAX LEVEL (Lv {MAX_OPERATOR_LEVEL})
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
                                  Choose {perk.name}
                                </button>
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
          ) : (
            <div className="armory-pane-body">
              {/* Primary Weapon Card */}
              <div
                className={`armory-weapon-card${
                  isSlotActive({ kind: 'weapon', label: '' }) ? ' armory-slot-active' : ''
                }${activeDropTarget === 'slot:weapon' ? ' armory-drop-active' : ''}`}
                role="button"
                tabIndex={0}
                draggable={weapon !== null}
                onDragStart={(e) => {
                  if (weapon) {
                    writeDragPayload(e, {
                      source: 'equipped',
                      slot: 'weapon',
                      itemId: weapon.id,
                    });
                  }
                }}
                onDragEnd={() => setActiveDropTarget(null)}
                onClick={() =>
                  toggleSlotFilter({
                    kind: 'weapon',
                    label: `${selectedOp.name} · Primary Weapon`,
                  })
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleSlotFilter({
                      kind: 'weapon',
                      label: `${selectedOp.name} · Primary Weapon`,
                    });
                  }
                }}
                {...makeDropHandlers('slot:weapon', (payload) =>
                  handleDropOnGearSlot('weapon', payload)
                )}
              >
                <div className="slot-header">
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span className="tac-section-title">Primary Weapon</span>
                    {weapon?.insured && <span className="tac-pill tac-pill-emerald insured-pill">INS</span>}
                  </span>
                  <div className="slot-actions" onClick={(e) => e.stopPropagation()}>
                    {weapon && !weapon.insured && onInsureItem && (() => {
                      const wpnInsure = getItemInsuranceCost(weapon, campaign.hideout);
                      return wpnInsure > 0 ? (
                        <button
                          type="button"
                          className="tac-btn tac-btn-sm tac-btn-emerald"
                          disabled={campaign.credits < wpnInsure}
                          onClick={() => onInsureItem(selectedOp.id, 'weapon')}
                        >
                          Insure {wpnInsure.toLocaleString()}
                        </button>
                      ) : null;
                    })()}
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
                  <>
                    <div className="slot-header" style={{ flexWrap: 'wrap' }}>
                      <span className="slot-item-name" style={{ fontSize: 15 }}>
                        {weaponDef.name}
                      </span>
                      <span className="slot-item-sub mono">
                        {weaponDef.caliber} · {effMagCapacity}rd · Noise {effWeaponNoise}t · Rng{' '}
                        {effWeaponOptRange}/{effWeaponMaxRange}t ·{' '}
                        {(getItemInstanceWeightG(weapon) / 1000).toFixed(2)} kg
                      </span>
                    </div>
                    <div className="slot-item-sub mono">
                      Snap {weaponDef.snapAp} / Aim {weaponDef.aimedAp} /{' '}
                      {weaponDef.burstCount === 0
                        ? 'SEMI ONLY'
                        : `Burst ${weaponDef.burstAp} (×${weaponDef.burstCount})`}
                    </div>
                    <div className="mod-chips" onClick={(e) => e.stopPropagation()}>
                      {attachmentChips.map((chip) => {
                        const chipActive = isSlotActive({
                          kind: 'modSlot',
                          modSlot: chip.slot,
                          label: '',
                        });
                        return (
                          <span
                            key={chip.slot}
                            className={`armory-mod-chip${chip.occupied ? ' occupied' : ''}${
                              chipActive ? ' active' : ''
                            }`}
                          >
                            <button
                              type="button"
                              className="armory-mod-chip-btn"
                              draggable={chip.occupied}
                              onDragStart={(e) => {
                                if (chip.occupied) {
                                  e.stopPropagation();
                                  writeDragPayload(e, {
                                    source: 'mod',
                                    modSlot: chip.slot,
                                    weaponItemId: weapon.id,
                                  });
                                }
                              }}
                              onDragEnd={() => setActiveDropTarget(null)}
                              onClick={() =>
                                toggleSlotFilter({
                                  kind: 'modSlot',
                                  modSlot: chip.slot,
                                  label: `${selectedOp.name} · ${weaponDef.shortName} ${chip.label}`,
                                })
                              }
                            >
                              <strong>{chip.label}:</strong> {chip.shortValue}
                            </button>
                            {chip.occupied && (
                              <button
                                type="button"
                                className="armory-mod-chip-detach"
                                title={`Detach ${chip.label}`}
                                aria-label={`Detach ${chip.label}`}
                                onClick={() => onDetachMod(selectedOp.id, chip.slot, weapon.id)}
                              >
                                ×
                              </button>
                            )}
                          </span>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <div className="slot-item-sub dim">
                    No weapon equipped — click Equip on a weapon in Stash.
                  </div>
                )}
              </div>

              {/* 2x2 Gear Grid */}
              <div className="armory-gear-grid">
                {renderGearSlotCard(
                  'helmet',
                  'Helmet',
                  'Unarmored HEAD',
                  helmet,
                  helmetDef?.shortName ?? helmet?.defId ?? '',
                  helmet && helmetDef
                    ? `C${helmetDef.armorClass} · ${helmet.durability ?? helmetDef.maxDurability}/${helmet.maxDurability ?? helmetDef.maxDurability}`
                    : ''
                )}
                {renderGearSlotCard(
                  'vest',
                  'Vest',
                  'Unarmored THORAX',
                  vest,
                  vestDef?.shortName ?? vest?.defId ?? '',
                  vest && vestDef
                    ? `C${vestDef.armorClass} · ${vest.durability ?? vestDef.maxDurability}/${vest.maxDurability ?? vestDef.maxDurability}`
                    : ''
                )}
                {renderGearSlotCard(
                  'rig',
                  'Tactical Rig',
                  `Pockets only (${BASE_POCKET_SLOTS}s)`,
                  rig,
                  rigDef?.shortName ?? rig?.defId ?? '',
                  rigDef
                    ? `+${rigDef.rigSlots}s (${rigSpace.maxSlots} total) · +${Math.round(rigDef.carryBonusG / 1000)} kg`
                    : ''
                )}
                {renderGearSlotCard(
                  'backpack',
                  'Backpack',
                  'Pouch only (2s)',
                  backpack,
                  backpackDef?.shortName ?? backpack?.defId ?? '',
                  backpackDef
                    ? `+${backpackDef.backpackSlots}s (${packSlots} total) · +${Math.round(backpackDef.carryBonusG / 1000)} kg`
                    : ''
                )}
              </div>

              {/* Rig & Pockets Section */}
              <div
                className={`armory-rig-box${
                  isSlotActive({ kind: 'rigBucket', label: '' }) ? ' armory-slot-active' : ''
                }${activeDropTarget === 'bucket:rig' ? ' armory-drop-active' : ''}`}
                {...makeDropHandlers('bucket:rig', handleDropOnRig)}
              >
                <div
                  className="slot-header"
                  style={{ cursor: 'pointer', flexWrap: 'wrap' }}
                  onClick={() =>
                    toggleSlotFilter({
                      kind: 'rigBucket',
                      label: `${selectedOp.name} · Rig Items (Mags / Ammo / Meds)`,
                    })
                  }
                >
                  <span className="tac-section-title">
                    Rig &amp; Pockets ({rigSpace.usedSlots}/{rigSpace.maxSlots}s)
                  </span>
                  <div className="slot-actions" onClick={(e) => e.stopPropagation()}>
                    {onInsureSquad && (() => {
                      const kitFee = getOperatorInsuranceFee
                        ? getOperatorInsuranceFee(selectedOp)
                        : getOperatorInsuranceCost(selectedOp, campaign.hideout);
                      const hasAnyGear = Boolean(
                        selectedOp.loadout.weapon ||
                          selectedOp.loadout.helmet ||
                          selectedOp.loadout.vest ||
                          selectedOp.loadout.rig ||
                          selectedOp.loadout.backpack
                      );
                      if (!hasAnyGear) return null;
                      return kitFee > 0 ? (
                        <button
                          type="button"
                          className="tac-btn tac-btn-sm tac-btn-emerald"
                          disabled={campaign.credits < kitFee}
                          onClick={() => onInsureSquad(selectedOp.id)}
                        >
                          Insure Kit ({kitFee.toLocaleString()} ₽)
                        </button>
                      ) : (
                        <span className="tac-pill tac-pill-emerald">INSURED</span>
                      );
                    })()}
                    <button
                      type="button"
                      className="tac-btn tac-btn-sm tac-btn-cyan"
                      onClick={() => onAutoPackMags(selectedOp.id)}
                    >
                      Auto-Pack
                    </button>
                    <button
                      type="button"
                      className="tac-btn tac-btn-sm"
                      onClick={() =>
                        toggleSlotFilter({
                          kind: 'rigBucket',
                          label: `${selectedOp.name} · Rig Items (Mags / Ammo / Meds)`,
                        })
                      }
                    >
                      + Filter
                    </button>
                  </div>
                </div>

                {/* Rig Magazines */}
                {selectedOp.loadout.rigMags.length === 0 ? (
                  <div className="slot-item-sub dim">No magazines in rig.</div>
                ) : (
                  <div className="bucket-list">
                    {selectedOp.loadout.rigMags.map((mag) => {
                      const magDef = getMagDef(mag.defId);
                      if (!magDef) return null;
                      const loadedCount = Math.max(0, Math.trunc(mag.loadedCount ?? 0));
                      const loadedAmmo = mag.loadedAmmoDefId
                        ? getAmmoDef(mag.loadedAmmoDefId)
                        : undefined;
                      const isActive = selectedOp.activeMagItemId === mag.id;
                      const isCompatWithWeapon =
                        weaponDef !== undefined &&
                        isMagCompatibleWithWeapon(mag.defId, weaponDef.id);
                      const compatAmmoDefs = AMMO_DEFS.filter(
                        (a) =>
                          a.caliber === magDef.caliber &&
                          getAvailableAmmoCount(selectedOp, campaign.stash, a.id) > 0
                      );
                      const chosenAmmoId =
                        selectedAmmoByMagId[mag.id] &&
                        compatAmmoDefs.some((a) => a.id === selectedAmmoByMagId[mag.id])
                          ? selectedAmmoByMagId[mag.id]!
                          : (compatAmmoDefs[0]?.id ?? '');
                      const isPartial = loadedCount > 0 && loadedCount < magDef.capacity;
                      const isFull = loadedCount >= magDef.capacity;

                      return (
                        <div
                          key={mag.id}
                          className="mag-card-row"
                          draggable
                          onDragStart={(e) =>
                            writeDragPayload(e, {
                              source: 'rig',
                              bucket: 'rigMags',
                              itemId: mag.id,
                            })
                          }
                          onDragEnd={() => setActiveDropTarget(null)}
                        >
                          <div className="slot-header">
                            <div className="slot-item-meta">
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 5,
                                  flexWrap: 'wrap',
                                }}
                              >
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
                              {weapon && isCompatWithWeapon && !isActive && (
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
                                        {a.shortName} (
                                        {getAvailableAmmoCount(selectedOp, campaign.stash, a.id)}) ·
                                        P{a.penPower}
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

                {/* Loose Ammo */}
                {selectedOp.loadout.ammoPool.length > 0 && (
                  <div className="bucket-list">
                    <span className="stat-kv-label">Loose Ammo</span>
                    {selectedOp.loadout.ammoPool.map((stack) => {
                      const ammoDef = getAmmoDef(stack.defId);
                      return (
                        <div
                          key={stack.id}
                          className="slot-item-row"
                          draggable
                          onDragStart={(e) =>
                            writeDragPayload(e, {
                              source: 'rig',
                              bucket: 'ammoPool',
                              itemId: stack.id,
                            })
                          }
                          onDragEnd={() => setActiveDropTarget(null)}
                        >
                          <div className="slot-item-meta">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span className="slot-item-name" style={{ fontSize: 12 }}>
                                {ammoDef?.shortName ?? stack.defId}
                              </span>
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

                {/* Medical Pouch */}
                {selectedOp.loadout.meds.length > 0 && (
                  <div className="bucket-list">
                    <span className="stat-kv-label">Medical Pouch</span>
                    {selectedOp.loadout.meds.map((med) => {
                      const medDef = getMedDef(med.defId);
                      return (
                        <div
                          key={med.id}
                          className="slot-item-row"
                          draggable
                          onDragStart={(e) =>
                            writeDragPayload(e, {
                              source: 'rig',
                              bucket: 'meds',
                              itemId: med.id,
                            })
                          }
                          onDragEnd={() => setActiveDropTarget(null)}
                        >
                          <div className="slot-item-meta">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span className="slot-item-name" style={{ fontSize: 12 }}>
                                {medDef?.shortName ?? med.defId}
                              </span>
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

                {/* Throwables */}
                {(selectedOp.loadout.throwables?.length ?? 0) > 0 && (
                  <div className="bucket-list">
                    <span className="stat-kv-label">Throwables</span>
                    {(selectedOp.loadout.throwables ?? []).map((gren) => {
                      const tDef = getThrowableDef(gren.defId);
                      return (
                        <div
                          key={gren.id}
                          className="slot-item-row"
                          draggable
                          onDragStart={(e) =>
                            writeDragPayload(e, {
                              source: 'rig',
                              bucket: 'throwables',
                              itemId: gren.id,
                            })
                          }
                          onDragEnd={() => setActiveDropTarget(null)}
                        >
                          <div className="slot-item-meta">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span className="slot-item-name" style={{ fontSize: 12 }}>
                                {tDef?.shortName ?? gren.defId}
                              </span>
                              <span className="slot-badge mono">{getItemSlotSize(gren)}s</span>
                            </div>
                            <span className="slot-item-sub mono">
                              {tDef
                                ? `${tDef.throwableKind.toUpperCase()} · ${tDef.apCost} AP · R${tDef.maxRangeTiles}t`
                                : 'GREN'}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="tac-btn tac-btn-sm"
                            onClick={() =>
                              onMoveItemToStash(selectedOp.id, gren.id, 'throwables')
                            }
                          >
                            Stash
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Keys */}
                {(selectedOp.loadout.keys?.length ?? 0) > 0 && (
                  <div className="bucket-list">
                    <span className="stat-kv-label">Keys</span>
                    {(selectedOp.loadout.keys ?? []).map((keyItem) => {
                      const kDef = getKeyDef(keyItem.defId);
                      const uses = keyItem.charges ?? kDef?.maxUses ?? 1;
                      return (
                        <div
                          key={keyItem.id}
                          className="slot-item-row"
                          draggable
                          onDragStart={(e) =>
                            writeDragPayload(e, {
                              source: 'rig',
                              bucket: 'keys',
                              itemId: keyItem.id,
                            })
                          }
                          onDragEnd={() => setActiveDropTarget(null)}
                        >
                          <div className="slot-item-meta">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span className="slot-item-name" style={{ fontSize: 12 }}>
                                {kDef?.shortName ?? keyItem.defId}
                              </span>
                              <span className="slot-badge mono">{getItemSlotSize(keyItem)}s</span>
                            </div>
                            <span className="slot-item-sub mono">
                              {kDef
                                ? `${uses}/${kDef.maxUses} uses · ${kDef.zoneId.toUpperCase()}`
                                : 'KEY'}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="tac-btn tac-btn-sm"
                            onClick={() =>
                              onMoveItemToStash(selectedOp.id, keyItem.id, 'keys')
                            }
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
          )}
        </section>

        {/* Column 3: Grouped Smart Stash */}
        <aside
          className={`armory-stash-pane tac-panel${
            activeDropTarget === 'stash' ? ' armory-drop-active' : ''
          }`}
          aria-label="Hideout stash"
          {...makeDropHandlers('stash', handleDropOnStash)}
        >
          <div className="armory-pane-head">
            <div className="slot-header" style={{ flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 16 }}>Stash</h2>
                <span className="tac-pill tac-pill-muted mono">
                  {campaign.stash.length} items · {stashGroups.length} grp
                </span>
              </div>
              <input
                type="search"
                className="tac-input armory-search-input"
                aria-label="Search stash"
                placeholder="Search stash..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            {slotFilter ? (
              <div className="armory-slot-filter-banner">
                <span>
                  Filtered for: <strong>{slotFilter.label}</strong>
                </span>
                <button
                  type="button"
                  className="tac-btn tac-btn-sm"
                  onClick={() => setSlotFilter(null)}
                >
                  Clear
                </button>
              </div>
            ) : (
              <div className="armory-filter-strip" role="group" aria-label="Stash category filters">
                {ARMORY_FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`tac-btn tac-btn-sm${stashFilter === opt.id ? ' tac-btn-active' : ''}`}
                    aria-pressed={stashFilter === opt.id}
                    onClick={() => setStashFilter(opt.id)}
                  >
                    {opt.id === 'fits' ? `Fits ${selectedOp.name}` : opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="armory-stash-list">
            {stashGroups.length === 0 ? (
              <div className="tac-empty">
                No matching items in stash. Clear the slot or search filter to see all gear.
              </div>
            ) : (
              stashGroups.map((group) => {
                const rep = group.representative;
                const def = getItemDef(rep.defId);
                if (!def) {
                  return null;
                }
                const valDef = getValuableDef(rep.defId);
                const isExpanded = expandedGroupKey === group.key;
                const isEquippable =
                  def.category === 'weapon' ||
                  def.category === 'helmet' ||
                  def.category === 'armor' ||
                  def.category === 'rig' ||
                  def.category === 'backpack';
                const canAttachMod =
                  def.category === 'mod' &&
                  weapon !== null &&
                  isModCompatibleWithWeapon(rep.defId, weapon.defId);
                const canAttachMag =
                  def.category === 'magazine' &&
                  weapon !== null &&
                  isMagCompatibleWithWeapon(rep.defId, weapon.defId);
                const modDefItem = def.category === 'mod' ? getModDef(rep.defId) : undefined;
                const replacesExisting =
                  (modDefItem && Boolean(weapon?.attachedMods?.[modDefItem.slot])) ||
                  (def.category === 'magazine' && Boolean(selectedOp.activeMagItemId));
                const isRigEligible =
                  def.category === 'magazine' ||
                  def.category === 'ammo' ||
                  def.category === 'med' ||
                  def.category === 'throwable' ||
                  def.category === 'key';
                const canFitRig =
                  isRigEligible && canFitItemInRig(selectedOp.loadout, rep, undefined, selectedOp.perks);

                return (
                  <div
                    key={group.key}
                    className={`armory-stash-row${isExpanded ? ' expanded' : ''}${
                      valDef?.isContractItem ? ' contract-item' : ''
                    }`}
                  >
                    <div
                      className="armory-stash-row-main"
                      draggable
                      onDragStart={(e) =>
                        writeDragPayload(e, {
                          source: 'stash',
                          itemId: rep.id,
                          defId: rep.defId,
                        })
                      }
                      onDragEnd={() => setActiveDropTarget(null)}
                    >
                      <button
                        type="button"
                        className="armory-stash-row-info"
                        aria-expanded={isExpanded}
                        onClick={() =>
                          setExpandedGroupKey((prev) => (prev === group.key ? null : group.key))
                        }
                      >
                        <div className="armory-stash-row-title">
                          <span className="tac-pill tac-pill-muted">
                            {getCategoryTag(def.category)}
                          </span>
                          <span className="slot-item-name">{def.name}</span>
                          {group.count > 1 && (
                            <span className="armory-qty-badge mono">×{group.count}</span>
                          )}
                          {valDef?.isContractItem && (
                            <span className="tac-pill tac-pill-amber">CONTRACT</span>
                          )}
                        </div>
                        <span className="slot-item-sub mono">{getCompactItemSummary(rep)}</span>
                      </button>

                      <div className="armory-stash-row-actions">
                        {isEquippable && (
                          <button
                            type="button"
                            className="tac-btn tac-btn-sm tac-btn-primary"
                            onClick={() => handleQuickStashPrimaryAction(rep)}
                          >
                            Equip
                          </button>
                        )}
                        {(canAttachMod || canAttachMag) && (
                          <button
                            type="button"
                            className="tac-btn tac-btn-sm tac-btn-cyan"
                            onClick={() => handleQuickStashPrimaryAction(rep)}
                          >
                            {canAttachMag
                              ? 'Insert'
                              : replacesExisting
                                ? 'Swap'
                                : 'Attach'}
                          </button>
                        )}
                        {isRigEligible && (
                          <button
                            type="button"
                            className="tac-btn tac-btn-sm"
                            disabled={!canFitRig}
                            title={
                              canFitRig
                                ? `Move to ${selectedOp.name}'s rig`
                                : `Not enough rig slots (${rigSpace.usedSlots}/${rigSpace.maxSlots}s)`
                            }
                            onClick={() => handleQuickAddToRig(rep)}
                          >
                            + Rig
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && renderExpandedGroupDetails(rep)}
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>

      <ModDrawer
        open={modDrawerOpen}
        operatorId={selectedOp.id}
        operatorName={selectedOp.name}
        weapon={weapon}
        stash={campaign.stash}
        rigMags={selectedOp.loadout.rigMags}
        activeMagItemId={selectedOp.activeMagItemId}
        onAttachMod={onAttachMod}
        onDetachMod={onDetachMod}
        onClose={() => setModDrawerOpen(false)}
      />
    </section>
  );
};
