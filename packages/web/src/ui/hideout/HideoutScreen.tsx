import React, { useEffect, useRef, useState } from 'react';
import {
  RAID_ZONE_LIST,
  getCampaignContracts,
  getTraderLoyaltyLevel,
  getUnspentPerkTiers,
} from '@flatov/sim';
import type {
  CampaignState,
  Credits,
  CustomChunkEntry,
  EntityId,
  EquipmentSlot,
  HideoutStationId,
  ItemDefId,
  ItemInstance,
  ItemInstanceId,
  LoadoutBucket,
  ModSlot,
  OperatorRosterEntry,
  PerkId,
  RaidZoneId,
} from '@flatov/sim';
import { ArmoryWorkspace } from './ArmoryWorkspace';
import { ChunkEditorPanel } from './ChunkEditorPanel';
import { HideoutOpsPanel } from './HideoutOpsPanel';
import { TraderPanel } from './TraderPanel';

export type HideoutTab = 'armory' | 'trader' | 'hideout' | 'editor';

export interface HideoutScreenProps {
  campaign: CampaignState;
  emergencyGrantEligible: boolean;
  notice?: string | null;
  getSellPrice?: (item: ItemInstance) => Credits;
  getOperatorHealCost?: (entry: OperatorRosterEntry) => Credits;
  squadHealCost?: Credits;
  getArmorItemRepairCost?: (item: ItemInstance | null | undefined) => Credits;
  getOperatorRepairCost?: (entry: OperatorRosterEntry) => Credits;
  squadArmorRepairCost?: Credits;
  getOperatorInsuranceFee?: (entry: OperatorRosterEntry) => Credits;
  squadInsuranceCost?: Credits;
  onDeployRaid: () => void;
  onSetRaidSeed: (seed: string) => void;
  onSetRaidZone?: (zoneId: RaidZoneId) => void;
  onRerollRaidSeed: () => void;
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
  onQuickUseMed?: (itemId: ItemInstanceId, operatorId: EntityId) => void;
  onBuyOffer: (offerId: string, quantity?: number) => void;
  onSellItem: (itemId: ItemInstanceId) => void;
  onClinicHealOperator: (operatorId: EntityId) => void;
  onClinicHealAll: () => void;
  onRepairArmor?: (itemId?: ItemInstanceId, operatorId?: EntityId) => void;
  onRepairAllArmor?: () => void;
  onClaimContract: (contractId?: string) => void;
  onUpgradeHideout?: (stationId: HideoutStationId, useSalvage?: boolean) => void;
  onCraftItem?: (recipeId: string) => void;
  onInsureItem?: (operatorId: EntityId, slot: EquipmentSlot) => void;
  onInsureSquad?: (operatorId?: EntityId) => void;
  onSelectPerk: (operatorId: EntityId, perkId: PerkId) => void;
  onClaimEmergencyGrant: () => void;
  onResetCampaign?: () => void;
  customChunks?: CustomChunkEntry[];
  onSaveCustomChunk?: (entry: CustomChunkEntry) => void;
  onDeleteCustomChunk?: (chunkId: string) => void;
  onImportCustomChunks?: (entries: CustomChunkEntry[]) => void;
  onTestChunkInRaid?: (entry: CustomChunkEntry, zoneId: RaidZoneId) => void;
}

export const HideoutScreen: React.FC<HideoutScreenProps> = ({
  campaign,
  emergencyGrantEligible,
  notice = null,
  getSellPrice,
  getOperatorHealCost,
  squadHealCost,
  getArmorItemRepairCost,
  getOperatorRepairCost,
  squadArmorRepairCost,
  getOperatorInsuranceFee,
  squadInsuranceCost: _squadInsuranceCost,
  onDeployRaid,
  onSetRaidSeed,
  onSetRaidZone,
  onRerollRaidSeed,
  onAutoPackMags,
  onUnloadMag,
  onLoadMag,
  onEquipItem,
  onUnequipItem,
  onMoveItemToOperator,
  onMoveItemToStash,
  onAttachMod,
  onDetachMod,
  onQuickUseMed,
  onBuyOffer,
  onSellItem,
  onClinicHealOperator,
  onClinicHealAll,
  onRepairArmor,
  onRepairAllArmor,
  onClaimContract,
  onUpgradeHideout,
  onCraftItem,
  onInsureItem,
  onInsureSquad,
  onSelectPerk,
  onClaimEmergencyGrant,
  onResetCampaign,
  customChunks = [],
  onSaveCustomChunk,
  onDeleteCustomChunk,
  onImportCustomChunks,
  onTestChunkInRaid,
}) => {
  const [activeTab, setActiveTab] = useState<HideoutTab>('armory');
  const [selectedOperatorId, setSelectedOperatorId] = useState<EntityId>(
    campaign.roster[0]?.id ?? 'op_pointman'
  );
  const [seedCopied, setSeedCopied] = useState(false);
  const [opsMenuOpen, setOpsMenuOpen] = useState(false);
  const [resetArmed, setResetArmed] = useState(false);
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!opsMenuOpen) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpsMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [opsMenuOpen]);

  const clearResetArmed = () => {
    setResetArmed(false);
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  };

  const handleResetClick = () => {
    if (!onResetCampaign) {
      return;
    }
    if (!resetArmed) {
      setResetArmed(true);
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
      resetTimerRef.current = window.setTimeout(() => {
        setResetArmed(false);
        resetTimerRef.current = null;
      }, 4000);
      return;
    }
    clearResetArmed();
    onResetCampaign();
  };

  const handleCopySeed = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(campaign.raidSeed);
      }
      setSeedCopied(true);
      window.setTimeout(() => setSeedCopied(false), 1600);
    } catch {
      setSeedCopied(false);
    }
  };

  const contracts = getCampaignContracts(campaign);
  const readyContractCount = contracts.filter((c) => c.completed && !c.claimed).length;
  const loyaltyLevel = getTraderLoyaltyLevel(campaign.traderRep);
  const hideoutState = campaign.hideout ?? {
    medstation: 0,
    workbench: 0,
    intel_center: 0,
    locker: 0,
  };
  const totalHideoutLevel =
    hideoutState.medstation +
    hideoutState.workbench +
    hideoutState.intel_center +
    hideoutState.locker;
  const totalUnspentPerks = campaign.roster.reduce(
    (sum, op) => sum + getUnspentPerkTiers(op.level, op.perks).length,
    0
  );

  return (
    <div className="hideout-shell">
      <header className="hideout-header">
        <div className="hideout-brand">
          <div className="brand-mark" aria-hidden="true">
            FL
          </div>
          <div>
            <h1 className="brand-title">FLATOV</h1>
            <div className="brand-sub">Tactical Extraction Ops</div>
          </div>
        </div>

        <div className="hideout-stats">
          <div className="hideout-telemetry" aria-label="Hideout economy and trader standing">
            <div className="credit-badge" aria-label={`Credits: ${campaign.credits}`}>
              <span>{campaign.credits.toLocaleString()}</span>
              <span className="currency-glyph">₽</span>
            </div>
            <div
              className="rep-badge mono"
              title={`Trader Rep: ${campaign.traderRep ?? 0}`}
            >
              <span className="rep-ll">LL{loyaltyLevel}</span>
              <span className="rep-val">{campaign.traderRep ?? 0} REP</span>
            </div>
          </div>

          <div className="hideout-ops-menu-wrap">
            <button
              type="button"
              className={`tac-btn tac-btn-sm seed-trigger-btn${opsMenuOpen ? ' tac-btn-active' : ''}`}
              aria-expanded={opsMenuOpen}
              aria-haspopup="dialog"
              title="Raid seed & save controls"
              onClick={() => {
                setOpsMenuOpen((open) => !open);
                if (resetArmed) clearResetArmed();
              }}
            >
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="4 17 10 11 4 5" />
                <line x1="12" y1="19" x2="20" y2="19" />
              </svg>
              <span className="mono seed-trigger-label">{campaign.raidSeed}</span>
              <span className="seed-trigger-caret" aria-hidden="true">
                {opsMenuOpen ? '▴' : '▾'}
              </span>
            </button>

            {opsMenuOpen && (
              <div
                className="hideout-ops-popover"
                role="dialog"
                aria-label="Raid seed and save options"
              >
                <div className="hideout-ops-popover-head">
                  <span className="stat-kv-label">RAID SEED &amp; SAVE</span>
                  <button
                    type="button"
                    className="tac-btn tac-btn-sm tac-btn-ghost"
                    style={{ minHeight: 22, padding: '0 6px' }}
                    aria-label="Close raid seed and save options"
                    onClick={() => setOpsMenuOpen(false)}
                  >
                    ✕
                  </button>
                </div>

                <div className="seed-control" role="group" aria-label="Raid seed controls">
                  <label htmlFor="raid-seed-input" className="sr-only">
                    Raid Seed
                  </label>
                  <input
                    id="raid-seed-input"
                    type="text"
                    className="tac-input seed-input"
                    value={campaign.raidSeed}
                    placeholder="FLATOV-0000"
                    onChange={(e) => onSetRaidSeed(e.target.value)}
                  />
                  <div className="seed-control-actions">
                    <button
                      type="button"
                      className="tac-btn tac-btn-sm"
                      title="Reroll deterministic raid seed"
                      onClick={onRerollRaidSeed}
                    >
                      Reroll
                    </button>
                    <button
                      type="button"
                      className="tac-btn tac-btn-sm"
                      title="Copy raid seed to clipboard"
                      onClick={() => {
                        void handleCopySeed();
                      }}
                    >
                      {seedCopied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                {onResetCampaign && (
                  <div className="hideout-ops-popover-footer">
                    <span className="slot-item-sub">Reset progress to starter stash</span>
                    <button
                      type="button"
                      className={`tac-btn tac-btn-sm ${resetArmed ? 'tac-btn-danger' : 'tac-btn-ghost'}`}
                      title="Reset campaign save and start fresh with starter stash"
                      onClick={handleResetClick}
                      onBlur={clearResetArmed}
                    >
                      {resetArmed ? 'Confirm Reset?' : 'Reset Save'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="hideout-deploy-dock">
            <div className="tac-segmented" role="group" aria-label="Raid zone">
              {RAID_ZONE_LIST.map((zone) => {
                const activeZoneId = campaign.selectedZoneId ?? 'depot';
                const isSelected = activeZoneId === zone.id;
                return (
                  <button
                    key={zone.id}
                    type="button"
                    className={isSelected ? 'active' : undefined}
                    aria-pressed={isSelected}
                    disabled={!onSetRaidZone}
                    title={zone.description}
                    onClick={() => onSetRaidZone?.(zone.id)}
                  >
                    {zone.shortName} T{zone.tier}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="tac-btn tac-btn-primary tac-btn-lg hideout-deploy-btn"
              onClick={onDeployRaid}
            >
              DEPLOY RAID
            </button>
          </div>
        </div>
      </header>

      {emergencyGrantEligible && (
        <div className="hideout-grant-banner" role="alert">
          <div>
            <strong className="text-amber">Emergency Contractor Grant Available</strong>
            <div className="slot-item-sub">
              Low funds or depleted weapons detected. Claim a starter rescue stipend to restore raid readiness.
            </div>
          </div>
          <button
            type="button"
            className="tac-btn tac-btn-primary"
            onClick={onClaimEmergencyGrant}
          >
            Claim Emergency Grant
          </button>
        </div>
      )}

      {notice && (
        <div style={{ padding: '10px 18px 0' }}>
          <div className="tac-alert tac-alert-amber" role="status">
            <span>{notice}</span>
          </div>
        </div>
      )}

      <nav className="hideout-tabs" role="tablist" aria-label="Hideout sections">
        <button
          type="button"
          role="tab"
          className={`hideout-tab${activeTab === 'armory' ? ' active' : ''}`}
          aria-selected={activeTab === 'armory'}
          onClick={() => setActiveTab('armory')}
        >
          Armory ({campaign.stash.length})
          {totalUnspentPerks > 0 && (
            <span className="tac-pill tac-pill-amber" style={{ marginLeft: 6 }}>
              +{totalUnspentPerks} PERK
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          className={`hideout-tab${activeTab === 'trader' ? ' active' : ''}`}
          aria-selected={activeTab === 'trader'}
          onClick={() => setActiveTab('trader')}
        >
          Trader &amp; Contracts
          {readyContractCount > 0 && (
            <span className="tac-pill tac-pill-emerald" style={{ marginLeft: 6 }}>
              {readyContractCount} READY
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          className={`hideout-tab${activeTab === 'hideout' ? ' active' : ''}`}
          aria-selected={activeTab === 'hideout'}
          onClick={() => setActiveTab('hideout')}
        >
          Hideout &amp; Ops ({totalHideoutLevel}/12)
        </button>
        <button
          type="button"
          role="tab"
          className={`hideout-tab${activeTab === 'editor' ? ' active' : ''}`}
          aria-selected={activeTab === 'editor'}
          onClick={() => setActiveTab('editor')}
        >
          Map Studio
          {customChunks.length > 0 && (
            <span className="tac-pill tac-pill-cyan" style={{ marginLeft: 6 }}>
              {customChunks.length}
            </span>
          )}
        </button>
      </nav>

      <main className="hideout-main">
        {activeTab === 'armory' && (
          <ArmoryWorkspace
            campaign={campaign}
            selectedOperatorId={selectedOperatorId}
            getArmorItemRepairCost={getArmorItemRepairCost}
            getOperatorRepairCost={getOperatorRepairCost}
            getOperatorInsuranceFee={getOperatorInsuranceFee}
            onSelectOperator={setSelectedOperatorId}
            onAutoPackMags={onAutoPackMags}
            onUnloadMag={onUnloadMag}
            onLoadMag={onLoadMag}
            onEquipItem={onEquipItem}
            onUnequipItem={onUnequipItem}
            onMoveItemToOperator={onMoveItemToOperator}
            onMoveItemToStash={onMoveItemToStash}
            onAttachMod={onAttachMod}
            onDetachMod={onDetachMod}
            onSelectPerk={onSelectPerk}
            onQuickUseMed={onQuickUseMed}
            onRepairArmor={onRepairArmor}
            onInsureItem={onInsureItem}
            onInsureSquad={onInsureSquad}
          />
        )}

        {activeTab === 'trader' && (
          <TraderPanel
            campaign={campaign}
            getSellPrice={getSellPrice}
            getOperatorHealCost={getOperatorHealCost}
            squadHealCost={squadHealCost}
            getArmorItemRepairCost={getArmorItemRepairCost}
            getOperatorRepairCost={getOperatorRepairCost}
            squadArmorRepairCost={squadArmorRepairCost}
            onBuyOffer={onBuyOffer}
            onSellItem={onSellItem}
            onClinicHealOperator={onClinicHealOperator}
            onClinicHealAll={onClinicHealAll}
            onRepairArmor={onRepairArmor}
            onRepairAllArmor={onRepairAllArmor}
            onClaimContract={onClaimContract}
          />
        )}

        {activeTab === 'hideout' && (
          <HideoutOpsPanel
            campaign={campaign}
            onUpgradeHideout={(stationId, useSalvage) => onUpgradeHideout?.(stationId, useSalvage)}
            onCraftItem={(recipeId) => onCraftItem?.(recipeId)}
          />
        )}

        {activeTab === 'editor' && (
          <ChunkEditorPanel
            customChunks={customChunks}
            activeZoneId={campaign.selectedZoneId ?? 'depot'}
            onSaveCustomChunk={onSaveCustomChunk ?? (() => {})}
            onDeleteCustomChunk={onDeleteCustomChunk ?? (() => {})}
            onImportCustomChunks={onImportCustomChunks ?? (() => {})}
            onTestChunkInRaid={onTestChunkInRaid ?? (() => {})}
          />
        )}
      </main>
    </div>
  );
};
