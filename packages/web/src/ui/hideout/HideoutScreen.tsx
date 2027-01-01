import React, { useEffect, useRef, useState } from 'react';
import { RAID_ZONE_LIST, getUnspentPerkTiers } from '@flatov/sim';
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
  RaidZoneId,
  ReloadMode,
} from '@flatov/sim';
import { ArmoryWorkspace } from './ArmoryWorkspace';
import { TraderPanel } from './TraderPanel';

export type HideoutTab = 'armory' | 'trader';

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
  onDeployRaid: () => void;
  onSetRaidSeed: (seed: string) => void;
  onSetRaidZone?: (zoneId: RaidZoneId) => void;
  onRerollRaidSeed: () => void;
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
  onClaimContract: () => void;
  onSelectPerk: (operatorId: EntityId, perkId: PerkId) => void;
  onClaimEmergencyGrant: () => void;
  onResetCampaign?: () => void;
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
  onDeployRaid,
  onSetRaidSeed,
  onSetRaidZone,
  onRerollRaidSeed,
  onSetReloadMode,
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
  onSelectPerk,
  onClaimEmergencyGrant,
  onResetCampaign,
}) => {
  const [activeTab, setActiveTab] = useState<HideoutTab>('armory');
  const [selectedOperatorId, setSelectedOperatorId] = useState<EntityId>(
    campaign.roster[0]?.id ?? 'op_pointman'
  );
  const [seedCopied, setSeedCopied] = useState(false);
  const [resetArmed, setResetArmed] = useState(false);
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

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

  const contractReady = campaign.contract.completed && !campaign.contract.claimed;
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
            <div className="brand-sub">Tactical Extraction Ops · Hideout</div>
          </div>
        </div>

        <div className="hideout-stats">
          <div className="credit-badge" aria-label={`Credits: ${campaign.credits}`}>
            <span>{campaign.credits.toLocaleString()}</span>
            <span>₽</span>
          </div>

          <span
            className={`tac-pill ${
              campaign.reloadMode === 'magazines' ? 'tac-pill-amber' : 'tac-pill-cyan'
            }`}
          >
            {campaign.reloadMode === 'magazines' ? 'MAGAZINES' : 'POOL'}
          </span>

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

          <button
            type="button"
            className="tac-btn tac-btn-primary tac-btn-lg"
            onClick={onDeployRaid}
          >
            DEPLOY RAID
          </button>

          {onResetCampaign && (
            <button
              type="button"
              className={`tac-btn tac-btn-sm ${resetArmed ? 'tac-btn-danger' : 'tac-btn-ghost'}`}
              title="Reset campaign save and start fresh with starter stash"
              onClick={handleResetClick}
              onBlur={clearResetArmed}
            >
              {resetArmed ? 'Confirm Reset?' : 'Reset Save'}
            </button>
          )}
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
          Trader &amp; Contract{contractReady ? ' ●' : ''}
        </button>
      </nav>

      <main className="hideout-main">
        {activeTab === 'armory' && (
          <ArmoryWorkspace
            campaign={campaign}
            selectedOperatorId={selectedOperatorId}
            getArmorItemRepairCost={getArmorItemRepairCost}
            getOperatorRepairCost={getOperatorRepairCost}
            onSelectOperator={setSelectedOperatorId}
            onSetReloadMode={onSetReloadMode}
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
      </main>
    </div>
  );
};
