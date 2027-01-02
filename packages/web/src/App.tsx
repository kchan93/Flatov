import { useGameController } from './hooks/useGameController';
import { PostRaidDebrief } from './ui/debrief/PostRaidDebrief';
import { HideoutScreen } from './ui/hideout/HideoutScreen';
import { RaidHUD } from './ui/raid/RaidHUD';

export function App() {
  const ctrl = useGameController();

  if (ctrl.screen === 'loading') {
    return (
      <main className="boot-shell" aria-label="Loading Flatov">
        <header className="boot-header">
          <span className="boot-badge">INITIALIZING</span>
          <h1>FLATOV</h1>
          <p>Restoring Ironman operations state…</p>
        </header>
      </main>
    );
  }

  if (ctrl.screen === 'hideout') {
    return (
      <HideoutScreen
        campaign={ctrl.campaign}
        emergencyGrantEligible={ctrl.emergencyGrantEligible}
        notice={ctrl.notice?.message ?? null}
        getSellPrice={ctrl.getSellPrice}
        getOperatorHealCost={ctrl.getOperatorHealCost}
        squadHealCost={ctrl.squadHealCost}
        getArmorItemRepairCost={ctrl.getArmorItemRepairCost}
        getOperatorRepairCost={ctrl.getOperatorRepairCost}
        squadArmorRepairCost={ctrl.squadArmorRepairCost}
        getOperatorInsuranceFee={ctrl.getOperatorInsuranceFee}
        squadInsuranceCost={ctrl.squadInsuranceCost}
        onDeployRaid={ctrl.deployRaid}
        onSetRaidSeed={ctrl.setRaidSeed}
        onSetRaidZone={ctrl.setRaidZone}
        onRerollRaidSeed={ctrl.rerollRaidSeed}
        onAutoPackMags={ctrl.autoPackMags}
        onUnloadMag={ctrl.unloadMagHideout}
        onLoadMag={ctrl.loadMagHideout}
        onEquipItem={ctrl.equipItem}
        onUnequipItem={ctrl.unequipItem}
        onMoveItemToOperator={ctrl.moveItemToOperator}
        onMoveItemToStash={ctrl.moveItemToStash}
        onAttachMod={ctrl.attachMod}
        onDetachMod={ctrl.detachMod}
        onBuyOffer={ctrl.buyOffer}
        onSellItem={ctrl.sellItem}
        onClinicHealOperator={ctrl.clinicHealOperator}
        onClinicHealAll={ctrl.clinicHealAll}
        onRepairArmor={ctrl.repairArmor}
        onRepairAllArmor={ctrl.repairAllArmor}
        onClaimContract={ctrl.claimContract}
        onUpgradeHideout={ctrl.upgradeHideout}
        onCraftItem={ctrl.craftItem}
        onInsureItem={ctrl.insureItem}
        onInsureSquad={ctrl.insureSquad}
        onSelectPerk={ctrl.selectPerk}
        onClaimEmergencyGrant={ctrl.claimEmergencyGrant}
        onResetCampaign={ctrl.resetCampaign}
        customChunks={ctrl.customChunks}
        onSaveCustomChunk={ctrl.saveCustomChunk}
        onDeleteCustomChunk={ctrl.deleteCustomChunk}
        onImportCustomChunks={ctrl.importCustomChunks}
        onTestChunkInRaid={ctrl.testChunkInRaid}
      />
    );
  }

  if (ctrl.screen === 'debrief' && ctrl.raidState?.summary) {
    return (
      <PostRaidDebrief
        summary={ctrl.raidState.summary}
        operatorLimbsById={ctrl.debriefLimbsById}
        operatorXpAfterById={ctrl.debriefXpAfterById}
        onReturnToHideout={ctrl.returnToHideout}
        onReplaySeed={ctrl.replaySeed}
      />
    );
  }

  if (ctrl.screen === 'raid' && ctrl.raidState) {
    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: '#080b0f',
          overflow: 'hidden',
        }}
      >
        <div
          ref={ctrl.setMapContainerRef}
          aria-label="Tactical isometric map viewport"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1,
            touchAction: 'none',
          }}
        />

        <div
          className={`raid-atmosphere zone-${ctrl.raidState.zoneId ?? 'depot'}`}
          aria-hidden="true"
        />

        {ctrl.notice && (
          <div
            style={{
              position: 'fixed',
              top: 'calc(62px + env(safe-area-inset-top, 0px))',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 70,
              maxWidth: 'min(480px, calc(100vw - 24px))',
              pointerEvents: 'auto',
            }}
          >
            <div
              className={`tac-alert${
                ctrl.notice.tone === 'amber'
                  ? ' tac-alert-amber'
                  : ctrl.notice.tone === 'emerald'
                    ? ' tac-alert-emerald'
                    : ''
              }`}
              role="status"
            >
              <span>{ctrl.notice.message}</span>
              <button
                type="button"
                className="tac-btn tac-btn-sm tac-btn-ghost"
                onClick={ctrl.dismissNotice}
                aria-label="Dismiss notification"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        <RaidHUD
          raidState={ctrl.raidState}
          floorMode={ctrl.settings.floorMode}
          cameraRot={ctrl.settings.cameraRot}
          muted={ctrl.settings.muted}
          sfxVolume={ctrl.settings.sfxVolume}
          ambientVolume={ctrl.settings.ambientVolume}
          isAnimating={ctrl.isAnimating}
          sprintMode={ctrl.sprintMode}
          selectedFireMode={ctrl.selectedFireMode}
          selectedTargetLimb={ctrl.selectedTargetLimb}
          overwatchArmed={ctrl.overwatchArmed}
          armedThrowItemId={ctrl.armedThrowItemId}
          throwPreview={ctrl.throwPreview}
          movePreview={ctrl.movePreview}
          shotPreview={ctrl.shotPreview}
          combatLog={ctrl.combatLog}
          lootDrawerOpen={ctrl.lootDrawerOpen}
          activeContainerId={ctrl.activeContainerId}
          onSetFloorMode={ctrl.setFloorMode}
          onRotateCamera={ctrl.rotateCamera}
          onCenterCamera={ctrl.centerCameraOnTile}
          onToggleMute={ctrl.toggleMute}
          onSetSfxVolume={ctrl.setSfxVolume}
          onSetAmbientVolume={ctrl.setAmbientVolume}
          onFastForward={ctrl.fastForward}
          onSelectOperator={ctrl.selectOperator}
          onToggleSprint={ctrl.toggleSprint}
          onSelectFireMode={ctrl.selectFireMode}
          onSelectTargetLimb={ctrl.selectTargetLimb}
          onToggleOverwatchArmed={ctrl.toggleOverwatchArmed}
          onSetOverwatch={ctrl.setOverwatch}
          onArmThrowItem={ctrl.armThrowItem}
          onConfirmThrow={ctrl.confirmThrow}
          onCancelThrow={ctrl.cancelThrow}
          onReloadTactical={ctrl.reloadTactical}
          onReloadFastDrop={ctrl.reloadFastDrop}
          onPackMag={ctrl.packMag}
          onUnloadMag={ctrl.unloadMagRaid}
          onToggleDoor={ctrl.toggleDoor}
          onBreachDoor={ctrl.breachDoor}
          onUnlockDoor={ctrl.unlockDoor}
          onSearchContainer={ctrl.searchContainer}
          onActivatePowerSwitch={ctrl.activatePowerSwitch}
          onUseMed={ctrl.useMed}
          onConfirmShot={ctrl.confirmShot}
          onCancelShot={ctrl.cancelShot}
          onToggleLootDrawer={ctrl.setLootDrawerOpen}
          onSelectContainer={ctrl.setActiveContainerId}
          onTakeItem={ctrl.takeItem}
          onEquipRaidItem={ctrl.equipRaidItem}
          onTransferRaidItem={ctrl.transferRaidItem}
          onReassignCarrier={ctrl.reassignCarrier}
          onDropItem={ctrl.dropItem}
          onEndRaidEarly={ctrl.endRaidEarly}
          onEndTurn={ctrl.endTurn}
        />
      </div>
    );
  }

  return (
    <main className="boot-shell">
      <header className="boot-header">
        <span className="boot-badge">RECOVERY</span>
        <h1>FLATOV</h1>
        <p>No active raid found. Returning to hideout.</p>
      </header>
      <button type="button" className="tac-btn tac-btn-primary tac-btn-lg" onClick={ctrl.returnToHideout}>
        Open Hideout
      </button>
    </main>
  );
}
