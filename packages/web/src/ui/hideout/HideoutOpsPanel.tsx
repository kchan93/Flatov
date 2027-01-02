import React from 'react';
import {
  HIDEOUT_STATION_LIST,
  WORKBENCH_RECIPES,
  getHideoutModifiers,
  getHideoutUpgradeQuote,
  getItemDef,
  getRaidZoneDef,
  getRoleDef,
  getWorkbenchRecipeCreditCost,
} from '@flatov/sim';
import type { CampaignState, HideoutStationId } from '@flatov/sim';

export interface HideoutOpsPanelProps {
  campaign: CampaignState;
  onUpgradeHideout: (stationId: HideoutStationId, useSalvage?: boolean) => void;
  onCraftItem: (recipeId: string) => void;
}

export const HideoutOpsPanel: React.FC<HideoutOpsPanelProps> = ({
  campaign,
  onUpgradeHideout,
  onCraftItem,
}) => {
  const hideout = campaign.hideout ?? {
    medstation: 0,
    workbench: 0,
    intel_center: 0,
    locker: 0,
  };
  const mods = getHideoutModifiers(hideout);
  const workbenchLv = hideout.workbench;

  const totalRaids = campaign.raidHistory.length;
  const fullExtracts = campaign.raidHistory.filter(
    (r) => r.extractedOperatorCount > 0 && r.kiaOperatorCount === 0 && r.miaOperatorCount === 0
  ).length;
  const partialExtracts = campaign.raidHistory.filter(
    (r) => r.extractedOperatorCount > 0 && (r.kiaOperatorCount > 0 || r.miaOperatorCount > 0)
  ).length;
  const totalHaul = campaign.raidHistory.reduce(
    (sum, r) => sum + Math.max(0, Math.trunc(r.extractedLootValueCredits)),
    0
  );
  const totalKills = campaign.raidHistory.reduce(
    (sum, r) =>
      sum + r.operatorOutcomes.reduce((os, o) => os + Math.max(0, Math.trunc(o.kills)), 0),
    0
  );

  const killsByOp = new Map<string, number>();
  const extractsByOp = new Map<string, number>();
  for (const r of campaign.raidHistory) {
    for (const o of r.operatorOutcomes) {
      killsByOp.set(o.operatorId, (killsByOp.get(o.operatorId) ?? 0) + Math.max(0, o.kills));
      if (o.status === 'EXTRACTED') {
        extractsByOp.set(o.operatorId, (extractsByOp.get(o.operatorId) ?? 0) + 1);
      }
    }
  }

  const stashQty = (defId: string): number => {
    const def = getItemDef(defId);
    if (!def) return 0;
    if (def.category === 'ammo') {
      return campaign.stash
        .filter((i) => i.defId === defId)
        .reduce((sum, i) => sum + Math.max(0, Math.trunc(i.quantity ?? 0)), 0);
    }
    return campaign.stash.filter((i) => i.defId === defId).length;
  };

  return (
    <div className="hideout-ops-layout">
      {/* Hideout Facilities */}
      <section aria-label="Hideout station upgrades">
        <div className="slot-header" style={{ marginBottom: 8 }}>
          <h2 className="tac-section-title text-amber">Hideout Facilities</h2>
          <span className="slot-item-sub mono">
            Clinic -{Math.round(mods.clinicDiscountBp / 100)}% · Repair -
            {Math.round(mods.repairDiscountBp / 100)}% · Sell {Math.round(mods.sellRatioBp / 100)}% · XP +
            {Math.round(mods.extractedXpBonusBp / 100)}%
          </span>
        </div>
        <div className="station-grid">
          {HIDEOUT_STATION_LIST.map((station) => {
            const quote = getHideoutUpgradeQuote(campaign, station.id);
            const isMax = quote.nextLevel === null;
            const currentDef = quote.currentLevel > 0 ? station.levels[quote.currentLevel - 1] : null;
            const nextDef = !isMax ? station.levels[quote.currentLevel] : null;
            const salvageDef = quote.salvageDefId ? getItemDef(quote.salvageDefId) : undefined;
            const canAffordBase = !isMax && campaign.credits >= quote.baseCredits;
            const canAffordSalvage =
              !isMax && quote.hasSalvageInStash && campaign.credits >= quote.discountedCredits;

            return (
              <article key={station.id} className="station-card tac-panel">
                <div className="slot-header">
                  <div>
                    <h3 style={{ margin: 0, fontSize: 15 }}>{station.name}</h3>
                    <div className="slot-item-sub">{station.description}</div>
                  </div>
                  <span
                    className={`tac-pill ${
                      isMax
                        ? 'tac-pill-emerald'
                        : quote.currentLevel > 0
                          ? 'tac-pill-cyan'
                          : 'tac-pill-muted'
                    }`}
                  >
                    LV {quote.currentLevel}/{quote.maxLevel}
                  </span>
                </div>

                {currentDef && (
                  <div className="slot-item-sub mono text-emerald">
                    Active: {currentDef.summary}
                  </div>
                )}

                {nextDef ? (
                  <>
                    <div className="slot-item-sub mono text-amber">
                      Lv {nextDef.level}: {nextDef.summary}
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                      <button
                        type="button"
                        className="tac-btn tac-btn-sm tac-btn-primary"
                        disabled={!canAffordBase}
                        onClick={() => onUpgradeHideout(station.id, false)}
                      >
                        Upgrade Lv {nextDef.level} ({quote.baseCredits.toLocaleString()} ₽)
                      </button>
                      {salvageDef && quote.hasSalvageInStash && (
                        <button
                          type="button"
                          className="tac-btn tac-btn-sm tac-btn-emerald"
                          disabled={!canAffordSalvage}
                          onClick={() => onUpgradeHideout(station.id, true)}
                        >
                          Use {salvageDef.shortName} ({quote.discountedCredits.toLocaleString()} ₽)
                        </button>
                      )}
                    </div>
                    {salvageDef && !quote.hasSalvageInStash && (
                      <div className="slot-item-sub mono dim" style={{ fontSize: 10 }}>
                        Salvage tip: stash 1× {salvageDef.shortName} to save{' '}
                        {quote.salvageDiscountCredits.toLocaleString()} ₽
                      </div>
                    )}
                  </>
                ) : (
                  <div className="slot-item-sub mono text-emerald">MAX LEVEL REACHED</div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {/* Workbench Crafting */}
      <section aria-label="Workbench crafting">
        <div className="slot-header" style={{ marginBottom: 8 }}>
          <h2 className="tac-section-title text-cyan">Workbench Crafting</h2>
          <span className="slot-item-sub mono">
            Workbench Lv {workbenchLv}/3
            {mods.craftDiscountBp > 0 ? ` · -${Math.round(mods.craftDiscountBp / 100)}% fee` : ''}
          </span>
        </div>
        <div className="craft-grid">
          {WORKBENCH_RECIPES.map((recipe) => {
            const locked = workbenchLv < recipe.requiredWorkbenchLevel;
            const creditCost = getWorkbenchRecipeCreditCost(recipe, hideout);
            const hasAllInputs = recipe.inputs.every((inp) => stashQty(inp.defId) >= inp.quantity);
            const canCraft = !locked && hasAllInputs && campaign.credits >= creditCost;
            return (
              <article key={recipe.id} className={`station-card tac-panel${locked ? ' locked' : ''}`}>
                <div className="slot-header">
                  <span style={{ fontWeight: 700, fontSize: 13 }}>{recipe.name}</span>
                  <span
                    className={`tac-pill ${locked ? 'tac-pill-muted' : 'tac-pill-cyan'}`}
                  >
                    WB LV{recipe.requiredWorkbenchLevel}
                  </span>
                </div>
                <div className="slot-item-sub">{recipe.description}</div>
                <div className="slot-item-sub mono" style={{ fontSize: 11 }}>
                  {recipe.inputs.length > 0
                    ? recipe.inputs
                        .map((inp) => {
                          const def = getItemDef(inp.defId);
                          const have = stashQty(inp.defId);
                          return `${def?.shortName ?? inp.defId}: ${have}/${inp.quantity}`;
                        })
                        .join(' · ')
                    : 'Parts included'}
                </div>
                <div className="slot-header">
                  <span className="mono text-emerald" style={{ fontWeight: 800, fontSize: 12 }}>
                    {creditCost.toLocaleString()} ₽
                  </span>
                  <button
                    type="button"
                    className="tac-btn tac-btn-sm tac-btn-cyan"
                    disabled={!canCraft}
                    onClick={() => onCraftItem(recipe.id)}
                  >
                    {locked ? `Need WB Lv${recipe.requiredWorkbenchLevel}` : 'Craft'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Career Stats & Raid History */}
      <section aria-label="Career stats and raid history" className="tac-panel" style={{ padding: 14 }}>
        <div className="slot-header" style={{ marginBottom: 10 }}>
          <h2 className="tac-section-title">Career Stats &amp; Raid History</h2>
          <span className="slot-item-sub mono">
            {totalRaids} Raid{totalRaids === 1 ? '' : 's'}
          </span>
        </div>

        <div className="stat-kv-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', marginBottom: 12 }}>
          <div className="stat-kv">
            <span className="stat-kv-label">Raids Run</span>
            <span className="stat-kv-val">{totalRaids}</span>
          </div>
          <div className="stat-kv">
            <span className="stat-kv-label">Extracts (Full / Part)</span>
            <span className="stat-kv-val text-emerald">
              {fullExtracts} / {partialExtracts}
            </span>
          </div>
          <div className="stat-kv">
            <span className="stat-kv-label">Total Kills</span>
            <span className="stat-kv-val text-amber">{totalKills}</span>
          </div>
          <div className="stat-kv">
            <span className="stat-kv-label">Total Haul</span>
            <span className="stat-kv-val text-emerald">{totalHaul.toLocaleString()} ₽</span>
          </div>
        </div>

        <div className="op-career-row">
          {campaign.roster.map((op) => (
            <div key={op.id} className="stat-kv">
              <span className="stat-kv-label">
                {op.name} ({getRoleDef(op.role).shortName}) · Lv {op.level}
              </span>
              <span className="slot-item-sub mono">
                {killsByOp.get(op.id) ?? 0} kills · {extractsByOp.get(op.id) ?? 0} extracts
              </span>
            </div>
          ))}
        </div>

        {campaign.raidHistory.length === 0 ? (
          <div className="tac-empty" style={{ marginTop: 10 }}>
            No completed raids yet. Deploy to start building your operations log.
          </div>
        ) : (
          <div className="history-list" style={{ marginTop: 10 }}>
            {[...campaign.raidHistory].reverse().map((r, idx) => {
              const zone = getRaidZoneDef(r.zoneId);
              const statusLabel =
                r.extractedOperatorCount === 0
                  ? 'WIPED'
                  : r.extractedOperatorCount === r.operatorOutcomes.length
                    ? 'FULL EXFIL'
                    : 'PARTIAL';
              const pillCls =
                r.extractedOperatorCount === 0
                  ? 'tac-pill-crimson'
                  : r.extractedOperatorCount === r.operatorOutcomes.length
                    ? 'tac-pill-emerald'
                    : 'tac-pill-amber';
              return (
                <div key={`${r.raidId}_${idx}`} className="history-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className={`tac-pill ${pillCls}`}>{statusLabel}</span>
                    <span className="mono" style={{ fontWeight: 700, fontSize: 12 }}>
                      {zone.shortName} T{zone.tier}
                    </span>
                    <span className="seed-badge">{r.seed}</span>
                    <span className="slot-item-sub mono">{r.turnsElapsed}T</span>
                    {r.bossKilled && <span className="tac-pill tac-pill-amber">BOSS</span>}
                    {r.powerActivated && <span className="tac-pill tac-pill-cyan">PWR</span>}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {(r.repEarned ?? 0) > 0 && (
                      <span className="mono text-cyan" style={{ fontSize: 11 }}>
                        +{r.repEarned} rep
                      </span>
                    )}
                    <span className="mono text-emerald" style={{ fontWeight: 800, fontSize: 12 }}>
                      {r.extractedLootValueCredits.toLocaleString()} ₽
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
