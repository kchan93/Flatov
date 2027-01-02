import React, { useEffect, useState } from 'react';
import type {
  CameraRot,
  EdgeDir,
  EntityId,
  EquipmentSlot,
  FireMode,
  ItemDefId,
  ItemInstanceId,
  LimbZone,
  LootContainer,
  MovePreview,
  RaidState,
  ShotPreview,
  ThrowPreview,
  Vec2,
  Vec3,
} from '@flatov/sim';
import { ActionDock } from './ActionDock';
import { CombatLog } from './CombatLog';
import type { CombatLogEntry } from './combatLogHelpers';
import { LimbDoll } from './LimbDoll';
import { LootDrawer } from './LootDrawer';
import { RaidHelpModal } from './RaidHelpModal';
import { ShotPreviewCard } from './ShotPreviewCard';
import { SquadStrip } from './SquadStrip';
import { TacticalMinimap } from './TacticalMinimap';
import { TopBar } from './TopBar';
import type { FloorViewMode } from './TopBar';

type MobileDrawerTab = 'actions' | 'squad' | 'loot';

export interface RaidHUDProps {
  raidState: RaidState;
  floorMode: FloorViewMode;
  cameraRot: CameraRot;
  muted: boolean;
  sfxVolume?: number;
  ambientVolume?: number;
  isAnimating: boolean;
  sprintMode: boolean;
  selectedFireMode: FireMode;
  selectedTargetLimb: LimbZone | null;
  overwatchArmed: boolean;
  armedThrowItemId?: ItemInstanceId | null;
  throwPreview?: ThrowPreview | null;
  movePreview?: MovePreview | null;
  shotPreview: ShotPreview | null;
  combatLog?: readonly CombatLogEntry[];
  lootDrawerOpen: boolean;
  activeContainerId: EntityId | null;
  onSetFloorMode: (mode: FloorViewMode) => void;
  onRotateCamera: (delta: -1 | 1) => void;
  onCenterCamera?: (pos: Vec3) => void;
  onToggleMute: () => void;
  onSetSfxVolume?: (volume: number) => void;
  onSetAmbientVolume?: (volume: number) => void;
  onFastForward?: () => void;
  onSelectOperator: (operatorId: EntityId) => void;
  onToggleSprint: (sprint: boolean) => void;
  onSelectFireMode: (mode: FireMode) => void;
  onSelectTargetLimb: (limb: LimbZone | null) => void;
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
  onConfirmShot: () => void;
  onCancelShot: () => void;
  onToggleLootDrawer: (open: boolean) => void;
  onSelectContainer?: (containerId: EntityId) => void;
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
  onReassignCarrier: (itemId: ItemInstanceId, newCarrierOperatorId: EntityId) => void;
  onDropItem: (itemId: ItemInstanceId) => void;
  onEndRaidEarly?: (outcome: 'extract' | 'mia') => void;
  onEndTurn: () => void;
}

export const RaidHUD: React.FC<RaidHUDProps> = ({
  raidState,
  floorMode,
  cameraRot,
  muted,
  sfxVolume,
  ambientVolume,
  isAnimating,
  sprintMode,
  selectedFireMode,
  selectedTargetLimb,
  overwatchArmed,
  armedThrowItemId = null,
  throwPreview = null,
  movePreview = null,
  shotPreview,
  combatLog = [],
  lootDrawerOpen,
  activeContainerId,
  onSetFloorMode,
  onRotateCamera,
  onCenterCamera,
  onToggleMute,
  onSetSfxVolume,
  onSetAmbientVolume,
  onFastForward,
  onSelectOperator,
  onToggleSprint,
  onSelectFireMode,
  onSelectTargetLimb,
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
  onConfirmShot,
  onCancelShot,
  onToggleLootDrawer,
  onSelectContainer,
  onTakeItem,
  onEquipRaidItem,
  onTransferRaidItem,
  onReassignCarrier,
  onDropItem,
  onEndRaidEarly,
  onEndTurn,
}) => {
  const [selectedMedLimb, setSelectedMedLimb] = useState<LimbZone | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(true);
  const [mobileTab, setMobileTab] = useState<MobileDrawerTab>('actions');
  const [minimapCollapsed, setMinimapCollapsed] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= 760
  );
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'm' || e.key === 'M') {
        setMinimapCollapsed((prev) => !prev);
      } else if (e.key === '?' || e.key === 'h' || e.key === 'H') {
        setHelpOpen((prev) => !prev);
      } else if (e.key === 'Escape' && helpOpen) {
        e.stopPropagation();
        setHelpOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [helpOpen]);

  const activeOp =
    raidState.operators.find((op) => op.id === raidState.activeOperatorId) ??
    raidState.operators[0] ??
    null;

  const activeOpLootCount = activeOp
    ? raidState.squadLoot.filter((item) => item.carrierOperatorId === activeOp.id).length
    : 0;

  const nearbyContainers: LootContainer[] = activeOp
    ? raidState.containers.filter(
        (c) =>
          c.pos.z === activeOp.pos.z &&
          Math.abs(c.pos.x - activeOp.pos.x) <= 1 &&
          Math.abs(c.pos.y - activeOp.pos.y) <= 1
      )
    : [];

  const activeContainer =
    (activeContainerId
      ? raidState.containers.find((c) => c.id === activeContainerId) ?? null
      : null) ??
    nearbyContainers[0] ??
    null;

  const previewTarget = shotPreview
    ? raidState.enemies.find((e) => e.id === shotPreview.targetId) ?? null
    : null;
  const previewShooter = shotPreview
    ? raidState.operators.find((op) => op.id === shotPreview.shooterId) ?? null
    : null;

  const phaseLabel =
    raidState.phase === 'ENEMY_TURN'
      ? 'ENEMY TURN'
      : raidState.phase === 'WORLD_TICK'
        ? 'WORLD TICK'
        : raidState.phase === 'RAID_OVER'
          ? 'RAID OVER'
          : undefined;

  const dockBusy = isAnimating || raidState.phase !== 'PLAYER_TURN' || raidState.raidOver;

  const actionDockNode = (
    <ActionDock
      raidState={raidState}
      operator={activeOp}
      sprintMode={sprintMode}
      selectedFireMode={selectedFireMode}
      overwatchArmed={overwatchArmed}
      armedThrowItemId={armedThrowItemId}
      throwPreview={throwPreview}
      selectedMedLimb={selectedMedLimb}
      lootDrawerOpen={lootDrawerOpen}
      disabled={dockBusy}
      onToggleSprint={onToggleSprint}
      onSelectFireMode={onSelectFireMode}
      onToggleOverwatchArmed={onToggleOverwatchArmed}
      onSetOverwatch={onSetOverwatch}
      onArmThrowItem={onArmThrowItem}
      onConfirmThrow={onConfirmThrow}
      onCancelThrow={onCancelThrow}
      onReloadTactical={onReloadTactical}
      onReloadFastDrop={onReloadFastDrop}
      onPackMag={onPackMag}
      onUnloadMag={onUnloadMag}
      onToggleDoor={onToggleDoor}
      onBreachDoor={onBreachDoor}
      onUnlockDoor={onUnlockDoor}
      onSearchContainer={onSearchContainer}
      onActivatePowerSwitch={onActivatePowerSwitch}
      onUseMed={onUseMed}
      onToggleLootDrawer={() => onToggleLootDrawer(!lootDrawerOpen)}
      onEndTurn={onEndTurn}
    />
  );

  return (
    <div className="raid-hud">
      <div className="raid-hud-topbar">
        <TopBar
          turn={raidState.turn}
          maxTurns={raidState.rulesConfig.maxTurns}
          seed={raidState.seed}
          zoneId={raidState.zoneId}
          floorMode={floorMode}
          cameraRot={cameraRot}
          muted={muted}
          sfxVolume={sfxVolume}
          ambientVolume={ambientVolume}
          isAnimating={isAnimating}
          raidOver={raidState.raidOver}
          phaseLabel={phaseLabel}
          onSetFloorMode={onSetFloorMode}
          onRotateCamera={onRotateCamera}
          onToggleMute={onToggleMute}
          onSetSfxVolume={onSetSfxVolume}
          onSetAmbientVolume={onSetAmbientVolume}
          onOpenHelp={() => setHelpOpen(true)}
          onFastForward={onFastForward}
          onEndRaidEarly={onEndRaidEarly}
        />
      </div>

      {/* Top-Left Tactical Minimap + Combat Log */}
      <div className="raid-hud-top-left">
        <TacticalMinimap
          raidState={raidState}
          floorMode={floorMode}
          cameraRot={cameraRot}
          collapsed={minimapCollapsed}
          onToggleCollapse={() => setMinimapCollapsed((prev) => !prev)}
          onCenterCamera={(pos) => onCenterCamera?.(pos)}
        />
        <CombatLog entries={combatLog} />
      </div>

      {/* Move Preview AP / LoS / Flank / Overwatch Pill */}
      {movePreview &&
        movePreview.ok &&
        !shotPreview && (() => {
          const targets = movePreview.destinationTargets ?? [];
          const inRangeCount = targets.filter((t) => t.inWeaponRange).length;
          const flankedCount = targets.filter((t) => t.flanked && t.inWeaponRange).length;
          const hasOw = movePreview.triggersOverwatchUnitIds.length > 0;
          return (
            <div className="move-preview-pill" role="status" aria-live="polite">
              <span>MOVE {movePreview.apCost} AP</span>
              <span className="pill-rem">{movePreview.remainingAp} AP left</span>
              {targets.length > 0 && <span className="pill-los">LoS: {inRangeCount}</span>}
              {flankedCount > 0 && <span className="pill-flank">{flankedCount} FLANK</span>}
              {hasOw && <span className="pill-ow">OW ALERT</span>}
            </div>
          );
        })()}

      {/* Desktop / Landscape Bottom-Left */}
      <div className="raid-hud-bottom-left">
        <SquadStrip
          operators={raidState.operators}
          activeOperatorId={activeOp?.id ?? null}
          holdExtractTurns={raidState.rulesConfig.holdExtractTurns}
          onSelectOperator={onSelectOperator}
        />
        {activeOp && (
          <LimbDoll
            limbs={activeOp.limbs}
            helmet={activeOp.loadout.helmet}
            vest={activeOp.loadout.vest}
            analgesiaTurns={activeOp.analgesiaTurns}
            selectedLimb={selectedMedLimb}
            onSelectLimb={(limb) =>
              setSelectedMedLimb((prev) => (prev === limb ? null : limb))
            }
            title={activeOp.name}
          />
        )}
      </div>

      {/* Desktop / Landscape Right Action Dock */}
      <div className="raid-hud-dock">{actionDockNode}</div>

      {/* Shot Preview Overlay */}
      {shotPreview && previewShooter && previewTarget && (
        <ShotPreviewCard
          preview={shotPreview}
          shooter={previewShooter}
          target={previewTarget}
          availableAp={previewShooter.ap}
          selectedTargetLimb={selectedTargetLimb}
          isAnimating={isAnimating}
          onSelectMode={onSelectFireMode}
          onSelectTargetLimb={onSelectTargetLimb}
          onConfirm={onConfirmShot}
          onCancel={onCancelShot}
        />
      )}

      {/* Slide-over Loot Drawer (Desktop / explicitly opened) */}
      <LootDrawer
        open={lootDrawerOpen}
        operators={raidState.operators}
        activeOperatorId={activeOp?.id ?? null}
        squadLoot={raidState.squadLoot}
        activeContainer={activeContainer}
        nearbyContainers={nearbyContainers}
        onClose={() => onToggleLootDrawer(false)}
        onSelectOperator={onSelectOperator}
        onSelectContainer={onSelectContainer}
        onSearchContainer={onSearchContainer}
        onTakeItem={onTakeItem}
        onEquipRaidItem={onEquipRaidItem}
        onTransferRaidItem={onTransferRaidItem}
        onUnloadMag={onUnloadMag}
        onReassignCarrier={onReassignCarrier}
        onDropItem={onDropItem}
      />

      {/* Mobile Portrait Collapsible Bottom Drawer */}
      <section
        className={`raid-mobile-drawer${mobileDrawerOpen ? '' : ' collapsed'}`}
        aria-label="Mobile tactical drawer"
      >
        <div className="mobile-drawer-bar">
          <div className="mobile-drawer-tabs" role="tablist" aria-label="Raid drawer tabs">
            <button
              type="button"
              role="tab"
              className={`mobile-drawer-tab${mobileTab === 'actions' ? ' active' : ''}`}
              aria-selected={mobileTab === 'actions'}
              onClick={() => {
                setMobileTab('actions');
                setMobileDrawerOpen(true);
              }}
            >
              Actions & Limbs
            </button>
            <button
              type="button"
              role="tab"
              className={`mobile-drawer-tab${mobileTab === 'squad' ? ' active' : ''}`}
              aria-selected={mobileTab === 'squad'}
              onClick={() => {
                setMobileTab('squad');
                setMobileDrawerOpen(true);
              }}
            >
              Squad
            </button>
            <button
              type="button"
              role="tab"
              className={`mobile-drawer-tab${mobileTab === 'loot' ? ' active' : ''}`}
              aria-selected={mobileTab === 'loot'}
              onClick={() => {
                setMobileTab('loot');
                setMobileDrawerOpen(true);
              }}
            >
              Loot ({activeOpLootCount})
            </button>
          </div>
          <button
            type="button"
            className="tac-btn tac-btn-sm"
            aria-expanded={mobileDrawerOpen}
            aria-label={mobileDrawerOpen ? 'Collapse bottom drawer' : 'Expand bottom drawer'}
            onClick={() => setMobileDrawerOpen((v) => !v)}
          >
            {mobileDrawerOpen ? '▾' : '▴'}
          </button>
        </div>

        {mobileDrawerOpen && (
          <div className="mobile-drawer-content">
            {mobileTab === 'actions' && (
              <>
                {activeOp && (
                  <LimbDoll
                    limbs={activeOp.limbs}
                    helmet={activeOp.loadout.helmet}
                    vest={activeOp.loadout.vest}
                    analgesiaTurns={activeOp.analgesiaTurns}
                    selectedLimb={selectedMedLimb}
                    onSelectLimb={(limb) =>
                      setSelectedMedLimb((prev) => (prev === limb ? null : limb))
                    }
                    title={activeOp.name}
                  />
                )}
                {actionDockNode}
              </>
            )}

            {mobileTab === 'squad' && (
              <SquadStrip
                operators={raidState.operators}
                activeOperatorId={activeOp?.id ?? null}
                holdExtractTurns={raidState.rulesConfig.holdExtractTurns}
                onSelectOperator={onSelectOperator}
              />
            )}

            {mobileTab === 'loot' && (
              <LootDrawer
                open
                isInline
                operators={raidState.operators}
                activeOperatorId={activeOp?.id ?? null}
                squadLoot={raidState.squadLoot}
                activeContainer={activeContainer}
                nearbyContainers={nearbyContainers}
                onSelectOperator={onSelectOperator}
                onSelectContainer={onSelectContainer}
                onSearchContainer={onSearchContainer}
                onTakeItem={onTakeItem}
                onEquipRaidItem={onEquipRaidItem}
                onTransferRaidItem={onTransferRaidItem}
                onUnloadMag={onUnloadMag}
                onReassignCarrier={onReassignCarrier}
                onDropItem={onDropItem}
              />
            )}
          </div>
        )}
      </section>

      <RaidHelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
};
