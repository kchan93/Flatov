import React, { useMemo, useState } from 'react';
import {
  LIMB_ZONES,
  WEAPON_DEFS,
  getAmmoDef,
  getArmorDef,
  getBackpackDef,
  getCampaignContracts,
  getHideoutModifiers,
  getItemDef,
  getKeyDef,
  getMagDef,
  getMedDef,
  getModDef,
  getNextTraderLoyaltyThreshold,
  getOfferRequiredLoyaltyLevel,
  getRaidZoneDef,
  getRigDef,
  getRoleDef,
  getThrowableDef,
  getTraderLoyaltyLevel,
  getWeaponDef,
} from '@flatov/sim';
import type {
  CampaignState,
  ContractObjectiveKind,
  Credits,
  EntityId,
  ItemCategory,
  ItemInstance,
  ItemInstanceId,
  OperatorRosterEntry,
} from '@flatov/sim';

type TraderBuyFilter =
  | 'all'
  | 'weapon'
  | 'armor'
  | 'gear'
  | 'ammo'
  | 'magazine'
  | 'mod'
  | 'med'
  | 'throwable'
  | 'key';

type TraderSellFilter = TraderBuyFilter | 'valuable';

export interface TraderPanelProps {
  campaign: CampaignState;
  getSellPrice?: (item: ItemInstance) => Credits;
  getOperatorHealCost?: (entry: OperatorRosterEntry) => Credits;
  squadHealCost?: Credits;
  getArmorItemRepairCost?: (item: ItemInstance | null | undefined) => Credits;
  getOperatorRepairCost?: (entry: OperatorRosterEntry) => Credits;
  squadArmorRepairCost?: Credits;
  onBuyOffer: (offerId: string, quantity?: number) => void;
  onSellItem: (itemId: ItemInstanceId) => void;
  onClinicHealOperator: (operatorId: EntityId) => void;
  onClinicHealAll: () => void;
  onRepairArmor?: (itemId?: ItemInstanceId, operatorId?: EntityId) => void;
  onRepairAllArmor?: () => void;
  onClaimContract: (contractId?: string) => void;
}

const BUY_TABS: readonly { id: TraderBuyFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'weapon', label: 'Weapons' },
  { id: 'armor', label: 'Armor' },
  { id: 'gear', label: 'Rigs & Packs' },
  { id: 'ammo', label: 'Ammo' },
  { id: 'magazine', label: 'Mags' },
  { id: 'mod', label: 'Mods' },
  { id: 'med', label: 'Meds' },
  { id: 'throwable', label: 'Grenades' },
  { id: 'key', label: 'Keys' },
];

const SELL_TABS: readonly { id: TraderSellFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'valuable', label: 'Valuables' },
  { id: 'weapon', label: 'Weapons' },
  { id: 'armor', label: 'Armor' },
  { id: 'gear', label: 'Rigs & Packs' },
  { id: 'ammo', label: 'Ammo' },
  { id: 'magazine', label: 'Mags' },
  { id: 'mod', label: 'Mods' },
  { id: 'med', label: 'Meds' },
  { id: 'throwable', label: 'Grenades' },
  { id: 'key', label: 'Keys' },
];

const DEFAULT_SELL_RATIO_BP = 6000;

function fallbackSellPrice(item: ItemInstance): Credits {
  const def = getItemDef(item.defId);
  if (!def) return 0;
  if (def.category === 'valuable') {
    return Math.trunc(def.valueCredits) * Math.max(1, Math.trunc(item.quantity ?? 1));
  }
  if (def.category === 'ammo') {
    return Math.floor((def.valueCredits * Math.max(0, Math.trunc(item.quantity ?? 0)) * DEFAULT_SELL_RATIO_BP) / 10000);
  }
  if (def.category === 'armor' || def.category === 'helmet') {
    const armorDef = getArmorDef(def.id);
    const maxDur = Math.max(1, Math.trunc(item.maxDurability ?? armorDef?.maxDurability ?? 1));
    const dur = Math.max(0, Math.min(maxDur, Math.trunc(item.durability ?? maxDur)));
    return Math.floor((def.valueCredits * DEFAULT_SELL_RATIO_BP * dur) / (10000 * maxDur));
  }
  if (def.category === 'med') {
    const medDef = getMedDef(def.id);
    const maxChg = Math.max(1, Math.trunc(medDef?.charges ?? 1));
    const chg = Math.max(0, Math.min(maxChg, Math.trunc(item.charges ?? maxChg)));
    return Math.floor((def.valueCredits * DEFAULT_SELL_RATIO_BP * chg) / (10000 * maxChg));
  }
  if (def.category === 'key') {
    const keyDef = getKeyDef(def.id);
    const maxUses = Math.max(1, Math.trunc(keyDef?.maxUses ?? 1));
    const chg = Math.max(0, Math.min(maxUses, Math.trunc(item.charges ?? maxUses)));
    return Math.floor((def.valueCredits * DEFAULT_SELL_RATIO_BP * chg) / (10000 * maxUses));
  }
  let total = Math.floor((def.valueCredits * DEFAULT_SELL_RATIO_BP) / 10000);
  if (def.category === 'magazine' && (item.loadedCount ?? 0) > 0 && item.loadedAmmoDefId) {
    const ammoDef = getAmmoDef(item.loadedAmmoDefId);
    if (ammoDef) {
      total += Math.floor((ammoDef.valueCredits * (item.loadedCount ?? 0) * DEFAULT_SELL_RATIO_BP) / 10000);
    }
  }
  if (def.category === 'weapon' && item.attachedMods) {
    if (item.attachedMods.muzzle) total += fallbackSellPrice(item.attachedMods.muzzle);
    if (item.attachedMods.optic) total += fallbackSellPrice(item.attachedMods.optic);
    if (item.attachedMods.underbarrel) total += fallbackSellPrice(item.attachedMods.underbarrel);
    if (item.attachedMods.stock) total += fallbackSellPrice(item.attachedMods.stock);
    if (item.attachedMods.magazine) total += fallbackSellPrice(item.attachedMods.magazine);
  }
  return total;
}

function fallbackHealCost(entry: OperatorRosterEntry): Credits {
  let missingHp = 0;
  let needsStatusCare = false;
  for (const zone of LIMB_ZONES) {
    const limb = entry.limbs[zone];
    missingHp += Math.max(0, Math.trunc(limb.maxHp) - Math.max(0, Math.trunc(limb.hp)));
    if (limb.bleeding || limb.fractured || limb.blacked) {
      needsStatusCare = true;
    }
  }
  if (missingHp === 0 && !needsStatusCare) return 0;
  return 150 + missingHp * 4;
}

function fallbackArmorRepairCost(item: ItemInstance | null | undefined): Credits {
  if (!item) return 0;
  const armorDef = getArmorDef(item.defId);
  if (!armorDef) return 0;
  const maxDur = Math.max(1, Math.trunc(item.maxDurability ?? armorDef.maxDurability));
  const dur = Math.max(0, Math.min(maxDur, Math.trunc(item.durability ?? maxDur)));
  const missing = maxDur - dur;
  if (missing <= 0) return 0;
  const rate =
    armorDef.armorClass >= 5 ? 52 : armorDef.armorClass === 4 ? 35 : armorDef.armorClass === 3 ? 22 : 12;
  return missing * rate;
}

function formatObjectiveLabel(kind: ContractObjectiveKind | undefined): string {
  switch (kind) {
    case 'eliminate_boss':
      return 'ELIMINATE BOSS';
    case 'eliminate_enemies':
      return 'ELIMINATE HOSTILES';
    case 'power_extract':
      return 'POWER & EXTRACT';
    case 'recover_item':
    default:
      return 'RECOVER ITEM';
  }
}

function formatObjectiveCta(kind: ContractObjectiveKind | undefined): string {
  switch (kind) {
    case 'eliminate_boss':
      return 'Eliminate Target Boss to Complete';
    case 'eliminate_enemies':
      return 'Eliminate Hostiles & Extract to Complete';
    case 'power_extract':
      return 'Flip Power Switch & Extract to Complete';
    case 'recover_item':
    default:
      return 'Extract Objective Item to Complete';
  }
}

function matchesOfferTab(cat: ItemCategory, tab: TraderSellFilter): boolean {
  if (tab === 'all') return true;
  if (tab === 'armor') return cat === 'armor' || cat === 'helmet';
  if (tab === 'gear') return cat === 'rig' || cat === 'backpack';
  return cat === tab;
}

export const TraderPanel: React.FC<TraderPanelProps> = ({
  campaign,
  getSellPrice = fallbackSellPrice,
  getOperatorHealCost = fallbackHealCost,
  squadHealCost,
  getArmorItemRepairCost = fallbackArmorRepairCost,
  getOperatorRepairCost,
  squadArmorRepairCost,
  onBuyOffer,
  onSellItem,
  onClinicHealOperator,
  onClinicHealAll,
  onRepairArmor,
  onRepairAllArmor,
  onClaimContract,
}) => {
  const [buyFilter, setBuyFilter] = useState<TraderBuyFilter>('all');
  const [sellFilter, setSellFilter] = useState<TraderSellFilter>('all');
  const [marketMode, setMarketMode] = useState<'buy' | 'sell'>('buy');

  const traderRep = Math.max(0, Math.trunc(campaign.traderRep ?? 0));
  const loyaltyLevel = getTraderLoyaltyLevel(traderRep);
  const nextRepThreshold = getNextTraderLoyaltyThreshold(traderRep);
  const hideoutMods = getHideoutModifiers(campaign.hideout);
  const contracts = getCampaignContracts(campaign);

  const unlockedOfferCount = useMemo(() => {
    return campaign.traderOffers.filter(
      (o) => (o.requiredLoyaltyLevel ?? getOfferRequiredLoyaltyLevel(o.defId)) <= loyaltyLevel
    ).length;
  }, [campaign.traderOffers, loyaltyLevel]);

  const filteredOffers = useMemo(() => {
    return campaign.traderOffers
      .filter((offer) => matchesOfferTab(offer.category, buyFilter))
      .sort((a, b) => {
        const aReq = a.requiredLoyaltyLevel ?? getOfferRequiredLoyaltyLevel(a.defId);
        const bReq = b.requiredLoyaltyLevel ?? getOfferRequiredLoyaltyLevel(b.defId);
        const aLocked = aReq > loyaltyLevel ? 1 : 0;
        const bLocked = bReq > loyaltyLevel ? 1 : 0;
        if (aLocked !== bLocked) return aLocked - bLocked;
        return aReq - bReq;
      });
  }, [campaign.traderOffers, buyFilter, loyaltyLevel]);

  const sellTabCounts = useMemo(() => {
    const counts: Record<TraderSellFilter, number> = {
      all: 0,
      valuable: 0,
      weapon: 0,
      armor: 0,
      gear: 0,
      ammo: 0,
      magazine: 0,
      mod: 0,
      med: 0,
      throwable: 0,
      key: 0,
    };
    for (const item of campaign.stash) {
      const def = getItemDef(item.defId);
      if (!def) continue;
      for (const tab of SELL_TABS) {
        if (matchesOfferTab(def.category, tab.id)) {
          counts[tab.id] += 1;
        }
      }
    }
    return counts;
  }, [campaign.stash]);

  const filteredStash = useMemo(() => {
    if (sellFilter === 'all') return campaign.stash;
    return campaign.stash.filter((item) => {
      const def = getItemDef(item.defId);
      return def !== undefined && matchesOfferTab(def.category, sellFilter);
    });
  }, [campaign.stash, sellFilter]);

  const damagedStashArmor = useMemo(() => {
    return campaign.stash.filter((item) => getArmorItemRepairCost(item) > 0);
  }, [campaign.stash, getArmorItemRepairCost]);

  const resolveOperatorRepairCost = (entry: OperatorRosterEntry): Credits => {
    if (getOperatorRepairCost) {
      return getOperatorRepairCost(entry);
    }
    return (
      getArmorItemRepairCost(entry.loadout.vest) + getArmorItemRepairCost(entry.loadout.helmet)
    );
  };

  const totalClinicCost =
    squadHealCost ??
    campaign.roster.reduce((sum, entry) => sum + getOperatorHealCost(entry), 0);

  const totalRepairCost =
    squadArmorRepairCost ??
    campaign.roster.reduce((sum, entry) => sum + resolveOperatorRepairCost(entry), 0);

  const sellRatioPct = Math.round(hideoutMods.sellRatioBp / 100);

  return (
    <div className="trader-layout">
      {/* Left: Buy / Sell Market */}
      <section aria-label="Trader marketplace">
        <div className="loyalty-banner tac-panel" style={{ marginBottom: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="tac-pill tac-pill-cyan">TRADER LL{loyaltyLevel}</span>
            <span className="mono" style={{ fontSize: 12, fontWeight: 700 }}>
              {traderRep} {nextRepThreshold !== null ? `/ ${nextRepThreshold} REP` : 'REP (MAX)'}
            </span>
          </div>
          <span className="slot-item-sub mono">
            {unlockedOfferCount}/{campaign.traderOffers.length} offers unlocked · Resale {sellRatioPct}%
          </span>
        </div>

        <div className="stash-toolbar">
          <div className="tac-segmented" role="group" aria-label="Market mode">
            <button
              type="button"
              className={marketMode === 'buy' ? 'active' : undefined}
              aria-pressed={marketMode === 'buy'}
              onClick={() => setMarketMode('buy')}
            >
              Buy Catalog ({campaign.traderOffers.length})
            </button>
            <button
              type="button"
              className={marketMode === 'sell' ? 'active' : undefined}
              aria-pressed={marketMode === 'sell'}
              onClick={() => setMarketMode('sell')}
            >
              Sell Stash ({campaign.stash.length})
            </button>
          </div>

          {marketMode === 'buy' ? (
            <div className="filter-pills" role="group" aria-label="Trader category tabs">
              {BUY_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`tac-btn tac-btn-sm${buyFilter === tab.id ? ' tac-btn-active' : ''}`}
                  aria-pressed={buyFilter === tab.id}
                  onClick={() => setBuyFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="filter-pills" role="group" aria-label="Sell stash category tabs">
              {SELL_TABS.map((tab) => {
                const count = sellTabCounts[tab.id];
                return (
                  <button
                    key={tab.id}
                    type="button"
                    className={`tac-btn tac-btn-sm${sellFilter === tab.id ? ' tac-btn-active' : ''}`}
                    aria-pressed={sellFilter === tab.id}
                    onClick={() => setSellFilter(tab.id)}
                  >
                    {tab.label}{count > 0 ? ` (${count})` : ''}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {marketMode === 'buy' ? (
          <div className="trader-offer-list">
            {filteredOffers.map((offer) => {
              const def = getItemDef(offer.defId);
              if (!def) return null;
              const wpnDef = getWeaponDef(offer.defId);
              const ammoDef = getAmmoDef(offer.defId);
              const modDef = getModDef(offer.defId);
              const magDef = getMagDef(offer.defId);
              const rigDef = getRigDef(offer.defId);
              const packDef = getBackpackDef(offer.defId);
              const throwDef = getThrowableDef(offer.defId);
              const reqLl = offer.requiredLoyaltyLevel ?? getOfferRequiredLoyaltyLevel(offer.defId);
              const isLocked = loyaltyLevel < reqLl;
              const canAfford = campaign.credits >= offer.priceCredits;
              const modFitsCount = modDef
                ? WEAPON_DEFS.filter((w) => w.compatibleMods.includes(modDef.id)).length
                : 0;
              return (
                <article
                  key={offer.id}
                  className={`trader-offer-card tac-panel${isLocked ? ' locked' : ''}`}
                >
                  <div>
                    <div className="slot-header">
                      <span className="tac-pill tac-pill-muted">
                        {wpnDef
                          ? wpnDef.weaponClass.toUpperCase()
                          : modDef
                            ? modDef.slot.toUpperCase()
                            : throwDef
                              ? throwDef.throwableKind.toUpperCase()
                              : def.category.toUpperCase()}
                      </span>
                      <span className={`tac-pill ${isLocked ? 'tac-pill-crimson' : reqLl >= 3 ? 'tac-pill-amber' : reqLl === 2 ? 'tac-pill-cyan' : 'tac-pill-muted'}`}>
                        LL{reqLl}
                      </span>
                      {offer.quantity && offer.quantity > 1 && (
                        <span className="mono text-amber" style={{ fontSize: 11 }}>
                          ×{offer.quantity}
                        </span>
                      )}
                      {wpnDef && (
                        <span className="mono text-cyan" style={{ fontSize: 10 }}>
                          {wpnDef.caliber} · {wpnDef.snapAp}/{wpnDef.aimedAp}/
                          {wpnDef.burstCount > 0
                            ? `${wpnDef.burstAp}×${wpnDef.burstCount}`
                            : '—'}{' '}
                          AP
                        </span>
                      )}
                      {modDef && (
                        <span className="mono text-cyan" style={{ fontSize: 10 }}>
                          Fits {modFitsCount} guns
                        </span>
                      )}
                      {magDef && (
                        <span className="mono text-cyan" style={{ fontSize: 10 }}>
                          {magDef.capacity}rd · {magDef.slotSize}s
                          {magDef.snapAccBonusBp
                            ? ` · ${magDef.snapAccBonusBp > 0 ? '+' : ''}${Math.round(magDef.snapAccBonusBp / 100)}% Snap`
                            : ''}
                        </span>
                      )}
                      {rigDef && (
                        <span className="mono text-cyan" style={{ fontSize: 11 }}>
                          +{rigDef.rigSlots}s · +{(rigDef.carryBonusG / 1000).toFixed(0)} kg
                        </span>
                      )}
                      {packDef && (
                        <span className="mono text-emerald" style={{ fontSize: 11 }}>
                          +{packDef.backpackSlots}s · +{(packDef.carryBonusG / 1000).toFixed(0)} kg
                        </span>
                      )}
                      {throwDef && (
                        <span className="mono text-amber" style={{ fontSize: 10 }}>
                          {throwDef.apCost} AP · R{throwDef.maxRangeTiles}t · AoE {throwDef.aoeRadiusTiles}t
                        </span>
                      )}
                      {(() => {
                        const keyDef = getKeyDef(offer.defId);
                        return keyDef ? (
                          <span className="mono text-amber" style={{ fontSize: 10 }}>
                            {keyDef.maxUses} uses · {keyDef.zoneId.toUpperCase()}
                          </span>
                        ) : null;
                      })()}
                    </div>
                    <h3 style={{ margin: '6px 0 3px', fontSize: 14 }}>{def.name}</h3>
                    <div className="slot-item-sub">{def.description}</div>
                    {wpnDef && (
                      <div className="slot-item-sub mono" style={{ marginTop: 3, fontSize: 10 }}>
                        Rng {wpnDef.optimalRangeTiles}/{wpnDef.rangeTiles}t · {wpnDef.magCapacity}rd ·{' '}
                        {Math.round(wpnDef.baseAccBp / 100)}% acc · {wpnDef.compatibleMods.length} mods
                      </div>
                    )}
                    {ammoDef && (() => {
                      const pellets = Math.max(1, Math.trunc(ammoDef.pelletCount ?? 1));
                      const dmgStr =
                        pellets > 1 ? `${pellets}×${ammoDef.fleshDamage}` : `${ammoDef.fleshDamage}`;
                      const mods: string[] = [];
                      if (ammoDef.optimalRangeDelta || ammoDef.maxRangeDelta) {
                        const o = ammoDef.optimalRangeDelta ?? 0;
                        const m = ammoDef.maxRangeDelta ?? 0;
                        mods.push(`Rng ${o >= 0 ? '+' : ''}${o}/${m >= 0 ? '+' : ''}${m}t`);
                      }
                      if (ammoDef.accuracyModBp) {
                        mods.push(
                          `Acc ${ammoDef.accuracyModBp > 0 ? '+' : ''}${Math.round(ammoDef.accuracyModBp / 100)}%`
                        );
                      }
                      if (ammoDef.noiseDelta) {
                        mods.push(`Noise ${ammoDef.noiseDelta > 0 ? '+' : ''}${ammoDef.noiseDelta}t`);
                      }
                      return (
                        <div className="slot-item-sub mono" style={{ marginTop: 3, fontSize: 10 }}>
                          {ammoDef.caliber} · {dmgStr} DMG · Pen {ammoDef.penPower} · Bld{' '}
                          {Math.round(ammoDef.bleedChanceBp / 100)}%
                          {mods.length > 0 ? ` · ${mods.join(' · ')}` : ''}
                        </div>
                      );
                    })()}
                    {magDef && (
                      <div className="slot-item-sub mono" style={{ marginTop: 3, fontSize: 10 }}>
                        For:{' '}
                        {magDef.compatibleWeaponDefIds
                          .map((id) => getWeaponDef(id)?.shortName ?? id)
                          .join(', ')}
                      </div>
                    )}
                    {throwDef && (
                      <div className="slot-item-sub mono" style={{ marginTop: 3, fontSize: 10 }}>
                        {throwDef.throwableKind === 'frag'
                          ? `Dmg ${throwDef.damage ?? 0} · Armor -${throwDef.armorDamage ?? 0}`
                          : throwDef.throwableKind === 'smoke'
                            ? `Smoke ${throwDef.smokeDurationTurns ?? 3}T LoS block`
                            : `Stagger -${throwDef.staggerApPenalty ?? 3} AP · Clears OW`}
                      </div>
                    )}
                  </div>
                  <div className="slot-header">
                    <span className="mono text-emerald" style={{ fontWeight: 800 }}>
                      {offer.priceCredits.toLocaleString()} ₽
                    </span>
                    <button
                      type="button"
                      className="tac-btn tac-btn-sm tac-btn-primary"
                      disabled={isLocked || !canAfford}
                      onClick={() => onBuyOffer(offer.id)}
                    >
                      {isLocked ? `Requires LL${reqLl}` : 'Buy'}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : campaign.stash.length === 0 ? (
          <div className="tac-empty">Stash is empty. Nothing to sell.</div>
        ) : filteredStash.length === 0 ? (
          <div className="tac-empty">
            No {SELL_TABS.find((t) => t.id === sellFilter)?.label.toLowerCase() ?? 'matching'} items in stash.
          </div>
        ) : (
          <div className="trader-offer-list">
            {filteredStash.map((item) => {
              const def = getItemDef(item.defId);
              if (!def) return null;
              const sellValue = getSellPrice(item);
              const qty = item.quantity ?? 1;
              return (
                <article key={item.id} className="trader-offer-card tac-panel">
                  <div>
                    <div className="slot-header">
                      <span className="tac-pill tac-pill-muted">{def.category.toUpperCase()}</span>
                      {qty > 1 && <span className="mono dim" style={{ fontSize: 11 }}>×{qty}</span>}
                    </div>
                    <h3 style={{ margin: '6px 0 3px', fontSize: 14 }}>{def.name}</h3>
                    <div className="slot-item-sub mono">
                      {def.category === 'valuable' ? '100% trader value' : `${sellRatioPct}% resale ratio`}
                    </div>
                  </div>
                  <div className="slot-header">
                    <span className="mono text-emerald" style={{ fontWeight: 800 }}>
                      +{sellValue.toLocaleString()} ₽
                    </span>
                    <button
                      type="button"
                      className="tac-btn tac-btn-sm tac-btn-emerald"
                      onClick={() => onSellItem(item.id)}
                    >
                      Sell
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Right: 3-Contract Board, Clinic & Armor Workshop */}
      <div className="loadout-column">
        <section className="contract-card tac-panel" aria-label="Contract board">
          <div className="slot-header">
            <span className="tac-section-title text-amber">
              Contract Board ({contracts.length})
            </span>
            {hideoutMods.contractCreditBonusBp > 0 && (
              <span className="tac-pill tac-pill-cyan">
                Intel +{Math.round(hideoutMods.contractCreditBonusBp / 100)}% ₽
              </span>
            )}
          </div>
          <div className="contract-board">
            {contracts.map((c) => {
              const rewardItemDef = getItemDef(c.rewardItemDefId);
              const canClaim = c.completed && !c.claimed;
              const zoneDef = c.zoneId ? getRaidZoneDef(c.zoneId) : undefined;
              const boostedCredits = Math.floor(
                (Math.trunc(c.rewardCredits) * (10000 + hideoutMods.contractCreditBonusBp)) / 10000
              );
              const boostedRep = Math.floor(
                (Math.trunc(c.rewardRep ?? 120) * (10000 + hideoutMods.repBonusBp)) / 10000
              );
              return (
                <div key={c.id} className="contract-board-item">
                  <div className="slot-header" style={{ flexWrap: 'wrap', gap: 4 }}>
                    <span className="tac-pill tac-pill-cyan">
                      {formatObjectiveLabel(c.objectiveKind)}
                    </span>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {zoneDef && (
                        <span className="tac-pill tac-pill-muted">
                          {zoneDef.shortName.toUpperCase()} T{zoneDef.tier}
                        </span>
                      )}
                      <span
                        className={`tac-pill ${
                          c.claimed
                            ? 'tac-pill-muted'
                            : c.completed
                              ? 'tac-pill-emerald'
                              : 'tac-pill-amber'
                        }`}
                      >
                        {c.claimed ? 'CLAIMED' : c.completed ? 'READY' : 'ACTIVE'}
                      </span>
                    </div>
                  </div>
                  <h3 style={{ margin: '4px 0 2px', fontSize: 14 }}>{c.title}</h3>
                  <p className="slot-item-sub" style={{ margin: 0, fontSize: 11 }}>
                    {c.description}
                  </p>
                  <div className="slot-header" style={{ marginTop: 4, flexWrap: 'wrap', gap: 6 }}>
                    <span className="mono" style={{ fontSize: 11 }}>
                      <span className="text-emerald">+{boostedCredits.toLocaleString()} ₽</span>
                      {' · '}
                      <span className="text-cyan">+{boostedRep} rep</span>
                      {' · '}
                      <span className="text-amber">
                        {rewardItemDef?.shortName ?? c.rewardItemDefId}
                      </span>
                    </span>
                    <button
                      type="button"
                      className={`tac-btn tac-btn-sm${canClaim ? ' tac-btn-primary' : ''}`}
                      disabled={!canClaim}
                      onClick={() => onClaimContract(c.id)}
                    >
                      {canClaim ? 'Claim Reward' : formatObjectiveCta(c.objectiveKind)}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="clinic-card tac-panel" aria-label="Hideout medical clinic">
          <div className="slot-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <h3 className="tac-section-title">Field Clinic</h3>
              {hideoutMods.clinicDiscountBp > 0 && (
                <span className="tac-pill tac-pill-emerald">
                  -{Math.round(hideoutMods.clinicDiscountBp / 100)}%
                </span>
              )}
            </div>
            <button
              type="button"
              className="tac-btn tac-btn-sm tac-btn-emerald"
              disabled={totalClinicCost === 0 || campaign.credits < totalClinicCost}
              onClick={onClinicHealAll}
            >
              Heal All ({totalClinicCost.toLocaleString()} ₽)
            </button>
          </div>

          <div className="bucket-list">
            {campaign.roster.map((entry) => {
              const cost = getOperatorHealCost(entry);
              const hpSum = LIMB_ZONES.reduce((sum, z) => sum + entry.limbs[z].hp, 0);
              const maxHpSum = LIMB_ZONES.reduce((sum, z) => sum + entry.limbs[z].maxHp, 0);
              const hasDebuff = LIMB_ZONES.some(
                (z) => entry.limbs[z].bleeding || entry.limbs[z].fractured || entry.limbs[z].blacked
              );

              return (
                <div key={entry.id} className="clinic-row">
                  <div className="slot-item-meta">
                    <span className="slot-item-name">
                      {entry.name}{' '}
                      <span className="dim" style={{ fontSize: 11 }}>
                        ({getRoleDef(entry.role).shortName})
                      </span>
                    </span>
                    <span className={`slot-item-sub mono${cost > 0 ? ' text-amber' : ' text-emerald'}`}>
                      {hpSum}/{maxHpSum} HP{hasDebuff ? ' · TRAUMA' : cost === 0 ? ' · HEALTHY' : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="tac-btn tac-btn-sm"
                    disabled={cost === 0 || campaign.credits < cost}
                    onClick={() => onClinicHealOperator(entry.id)}
                  >
                    {cost === 0 ? 'Full' : `${cost.toLocaleString()} ₽`}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        <section className="clinic-card tac-panel" aria-label="Armor repair workshop">
          <div className="slot-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <h3 className="tac-section-title">Armor Workshop</h3>
              {hideoutMods.repairDiscountBp > 0 && (
                <span className="tac-pill tac-pill-cyan">
                  -{Math.round(hideoutMods.repairDiscountBp / 100)}%
                </span>
              )}
            </div>
            <button
              type="button"
              className="tac-btn tac-btn-sm tac-btn-cyan"
              disabled={
                !onRepairAllArmor || totalRepairCost === 0 || campaign.credits < totalRepairCost
              }
              onClick={() => onRepairAllArmor?.()}
            >
              Repair All ({totalRepairCost.toLocaleString()} ₽)
            </button>
          </div>

          <div className="bucket-list">
            {campaign.roster.map((entry) => {
              const vest = entry.loadout.vest;
              const helmet = entry.loadout.helmet;
              const vestDef = vest ? getArmorDef(vest.defId) : undefined;
              const helmetDef = helmet ? getArmorDef(helmet.defId) : undefined;
              const opCost = resolveOperatorRepairCost(entry);
              const vestDur =
                vest && vestDef ? (vest.durability ?? vestDef.maxDurability) : 0;
              const vestMax =
                vest && vestDef ? (vest.maxDurability ?? vestDef.maxDurability) : 0;
              const helmDur =
                helmet && helmetDef ? (helmet.durability ?? helmetDef.maxDurability) : 0;
              const helmMax =
                helmet && helmetDef ? (helmet.maxDurability ?? helmetDef.maxDurability) : 0;

              return (
                <div key={entry.id} className="clinic-row">
                  <div className="slot-item-meta">
                    <span className="slot-item-name">
                      {entry.name}{' '}
                      <span className="dim" style={{ fontSize: 11 }}>
                        ({getRoleDef(entry.role).shortName})
                      </span>
                    </span>
                    <span className={`slot-item-sub mono${opCost > 0 ? ' text-amber' : ' text-emerald'}`}>
                      {vestDef ? `V ${vestDur}/${vestMax}` : 'V —'} ·{' '}
                      {helmetDef ? `H ${helmDur}/${helmMax}` : 'H —'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="tac-btn tac-btn-sm"
                    disabled={!onRepairArmor || opCost === 0 || campaign.credits < opCost}
                    onClick={() => onRepairArmor?.(undefined, entry.id)}
                  >
                    {opCost === 0 ? 'Intact' : `${opCost.toLocaleString()} ₽`}
                  </button>
                </div>
              );
            })}

            {damagedStashArmor.length > 0 && (
              <>
                <span className="stat-kv-label" style={{ marginTop: 4 }}>
                  Damaged Stash Armor
                </span>
                {damagedStashArmor.map((item) => {
                  const armorDef = getArmorDef(item.defId);
                  if (!armorDef) return null;
                  const cost = getArmorItemRepairCost(item);
                  const dur = item.durability ?? armorDef.maxDurability;
                  const maxDur = item.maxDurability ?? armorDef.maxDurability;
                  return (
                    <div key={item.id} className="clinic-row">
                      <div className="slot-item-meta">
                        <span className="slot-item-name" style={{ fontSize: 12 }}>
                          {armorDef.shortName}
                        </span>
                        <span className="slot-item-sub mono text-amber">
                          C{armorDef.armorClass} · {dur}/{maxDur}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="tac-btn tac-btn-sm"
                        disabled={!onRepairArmor || campaign.credits < cost}
                        onClick={() => onRepairArmor?.(item.id, undefined)}
                      >
                        Repair {cost.toLocaleString()} ₽
                      </button>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
