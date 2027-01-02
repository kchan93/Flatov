import React from 'react';
import {
  MAX_OPERATOR_LEVEL,
  XP_LEVEL_THRESHOLDS,
  getItemDef,
  getLevelBonuses,
  getRaidZoneDef,
  getRoleDef,
  getValuableDef,
} from '@flatov/sim';
import type { EntityId, LimbState, LimbZone, RaidSummary } from '@flatov/sim';

export interface PostRaidDebriefProps {
  summary: RaidSummary;
  /** Optional final operator limb snapshots from RaidState for displaying surviving HP. */
  operatorLimbsById?: Readonly<Record<EntityId, Record<LimbZone, LimbState>>>;
  /** Optional pre-raid operator XP totals so XP progress bars render exact intra-level fill. */
  operatorXpAfterById?: Readonly<Record<EntityId, number>>;
  onReturnToHideout: () => void;
  onReplaySeed?: (seed: string) => void;
}

function getOutcomeBadgeClass(status: 'ACTIVE' | 'EXTRACTED' | 'KIA' | 'MIA'): string {
  if (status === 'EXTRACTED') return 'tac-pill-emerald';
  return 'tac-pill-crimson';
}

function getXpBarFillPct(xp: number, level: number): number {
  const safeLevel = Math.max(1, Math.min(MAX_OPERATOR_LEVEL, level));
  if (safeLevel >= MAX_OPERATOR_LEVEL) return 100;
  const floorXp = XP_LEVEL_THRESHOLDS[safeLevel - 1] ?? 0;
  const nextXp =
    XP_LEVEL_THRESHOLDS[safeLevel] ?? XP_LEVEL_THRESHOLDS[XP_LEVEL_THRESHOLDS.length - 1]!;
  const span = Math.max(1, nextXp - floorXp);
  return Math.max(0, Math.min(100, ((xp - floorXp) / span) * 100));
}

function sumLimbHp(limbs: Record<LimbZone, LimbState>): { hp: number; maxHp: number } {
  const hp = limbs.HEAD.hp + limbs.THORAX.hp + limbs.ARMS.hp + limbs.LEGS.hp;
  const maxHp = limbs.HEAD.maxHp + limbs.THORAX.maxHp + limbs.ARMS.maxHp + limbs.LEGS.maxHp;
  return { hp, maxHp };
}

export const PostRaidDebrief: React.FC<PostRaidDebriefProps> = ({
  summary,
  operatorLimbsById,
  operatorXpAfterById,
  onReturnToHideout,
  onReplaySeed,
}) => {
  const allLost = summary.extractedOperatorCount === 0;
  const zoneDef = getRaidZoneDef(summary.zoneId);
  const headline = allLost
    ? 'SQUAD LOST'
    : summary.extractedOperatorCount === summary.operatorOutcomes.length
      ? 'FULL EXTRACTION'
      : 'PARTIAL EXTRACTION';

  return (
    <main className="debrief-shell" aria-label="Post-raid debrief">
      <div className="debrief-container">
        <header className="debrief-header tac-panel">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
              <span
                className={`tac-pill ${allLost ? 'tac-pill-crimson' : 'tac-pill-emerald'}`}
              >
                {headline}
              </span>
              <span
                className={`tac-pill ${zoneDef.tier >= 2 ? 'tac-pill-crimson' : 'tac-pill-muted'}`}
              >
                {zoneDef.name.toUpperCase()} · T{zoneDef.tier}
              </span>
              <span className="seed-badge">SEED: {summary.seed}</span>
            </div>
            <h1 style={{ margin: 0, fontSize: 24, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
              Raid Debrief — {summary.turnsElapsed} Turns
            </h1>
            <div className="slot-item-sub mono" style={{ marginTop: 4 }}>
              Extracted {summary.extractedOperatorCount} · KIA {summary.kiaOperatorCount} · MIA {summary.miaOperatorCount}
              {summary.bossKilled ? ' · BOSS ELIMINATED' : ''}
              {summary.powerActivated ? ' · POWER RESTORED' : ''}
            </div>
          </div>

          <div style={{ textAlign: 'right' }}>
            <div className="stat-kv-label">Extracted Haul Value</div>
            <div className="mono text-emerald" style={{ fontSize: 26, fontWeight: 900 }}>
              {summary.extractedLootValueCredits.toLocaleString()} ₽
            </div>
            <div className="slot-item-sub mono">
              XP Kept: +{summary.totalXpKept} / {summary.totalXpEarned}
              {(summary.repEarned ?? 0) > 0 ? ` · +${summary.repEarned} Rep` : ''}
            </div>
          </div>
        </header>

        {/* Insured Gear Recovery Banner */}
        {summary.insuredRecoveredItems && summary.insuredRecoveredItems.length > 0 && (
          <div className="tac-alert tac-alert-emerald" role="status">
            <div>
              <strong>
                INSURANCE RECOVERY: {summary.insuredRecoveredItems.length} item
                {summary.insuredRecoveredItems.length === 1 ? '' : 's'} returned to Hideout Stash
              </strong>
              <div className="slot-item-sub" style={{ color: 'inherit', opacity: 0.9 }}>
                {summary.insuredRecoveredItems
                  .map((item) => getItemDef(item.defId)?.shortName ?? item.defId)
                  .join(', ')}
              </div>
            </div>
          </div>
        )}

        {/* Contract Status Banner */}
        <div
          className={`tac-alert ${
            summary.contractCompleted
              ? 'tac-alert-emerald'
              : summary.contractItemRecovered
                ? 'tac-alert-amber'
                : ''
          }`}
        >
          <div>
            <strong>
              {summary.contractCompleted
                ? 'CONTRACT COMPLETE: Objective Achieved'
                : summary.contractItemRecovered
                  ? 'CONTRACT ITEM RECOVERED (NOT EXTRACTED)'
                  : 'CONTRACT INCOMPLETE: Objective Not Completed'}
            </strong>
            <div className="slot-item-sub" style={{ color: 'inherit', opacity: 0.85 }}>
              {summary.contractCompleted
                ? 'Claim your reward credits and gear bonus in the Hideout Trader & Contracts tab.'
                : 'Check your active objectives in Trader & Contracts, then re-deploy on the same seed or reroll.'}
            </div>
          </div>
        </div>

        {/* Operator Outcomes */}
        <section aria-label="Operator outcomes">
          <h2 className="tac-section-title" style={{ marginBottom: 8 }}>
            Operator Outcomes
          </h2>
          <div className="debrief-outcomes-grid">
            {summary.operatorOutcomes.map((op) => {
              const roleDef = getRoleDef(op.role);
              const leveledUp = op.levelAfter > op.levelBefore;
              const limbs = operatorLimbsById?.[op.operatorId];
              const hpSum = limbs ? sumLimbHp(limbs) : null;
              const xpAfter = operatorXpAfterById?.[op.operatorId];
              const xpPct =
                xpAfter !== undefined
                  ? getXpBarFillPct(xpAfter, op.levelAfter)
                  : op.levelAfter >= MAX_OPERATOR_LEVEL
                    ? 100
                    : Math.min(100, (op.xpKept / 150) * 100);
              const isLost = op.status === 'KIA' || op.status === 'MIA';

              return (
                <article
                  key={op.operatorId}
                  className={`debrief-op-card tac-panel ${op.status.toLowerCase()}`}
                >
                  <div className="slot-header">
                    <div>
                      <div style={{ fontWeight: 800, fontSize: 15 }}>{op.name}</div>
                      <span className="slot-item-sub">{roleDef.name}</span>
                    </div>
                    <span className={`tac-pill ${getOutcomeBadgeClass(op.status)}`}>
                      {op.status}
                    </span>
                  </div>

                  <div className="stat-kv-grid">
                    <div className="stat-kv">
                      <span className="stat-kv-label">Kills</span>
                      <span className="stat-kv-val">{op.kills}</span>
                    </div>
                    <div className="stat-kv">
                      <span className="stat-kv-label">HP</span>
                      <span className="stat-kv-val">
                        {hpSum ? `${hpSum.hp}/${hpSum.maxHp}` : isLost ? '0' : 'OK'}
                      </span>
                    </div>
                  </div>

                  <div className="weight-meter">
                    <div className="weight-meter-row">
                      <span className="mono" style={{ fontWeight: 700 }}>
                        Lv {op.levelAfter}
                      </span>
                      <span className="mono text-amber">
                        +{op.xpKept} XP
                      </span>
                    </div>
                    <div className="tac-bar">
                      <div className="tac-bar-fill amber" style={{ width: `${xpPct}%` }} />
                    </div>
                  </div>

                  {leveledUp && (() => {
                    const before = getLevelBonuses(op.levelBefore);
                    const after = getLevelBonuses(op.levelAfter);
                    const accDelta = Math.round((after.accuracyBonusBp - before.accuracyBonusBp) / 100);
                    const hpDelta = after.thoraxHpBonus - before.thoraxHpBonus;
                    const kgDelta = Math.round((after.carryCapacityBonusG - before.carryCapacityBonusG) / 1000);
                    const apDelta = after.maxApBonus - before.maxApBonus;
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <span className="tac-pill tac-pill-amber" style={{ alignSelf: 'flex-start' }}>
                          LEVEL UP! Lv {op.levelBefore} → {op.levelAfter}
                        </span>
                        <div className="slot-item-sub mono text-emerald">
                          +{accDelta}% Acc · +{hpDelta} Thorax HP · +{kgDelta} kg
                          {apDelta > 0 ? ` · +${apDelta} Max AP` : ''}
                        </div>
                        <div className="slot-item-sub text-amber">
                          New Perk Ready in Hideout!
                        </div>
                      </div>
                    );
                  })()}

                  {isLost ? (
                    <div className="slot-item-sub text-crimson">
                      Kept 25% combat XP. Carried gear lost ({op.lostGearIds.length} item
                      {op.lostGearIds.length === 1 ? '' : 's'}).
                    </div>
                  ) : op.lostGearIds.length > 0 ? (
                    <div className="slot-item-sub text-amber">
                      {op.lostGearIds.length} item{op.lostGearIds.length === 1 ? '' : 's'} left behind.
                    </div>
                  ) : (
                    <div className="slot-item-sub text-emerald">
                      Full loadout recovered.
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>

        {/* Extracted Loot Haul */}
        <section className="slot-card tac-panel" aria-label="Extracted loot haul">
          <div className="slot-header">
            <h2 className="tac-section-title">
              Extracted Loot Haul ({summary.extractedLoot.length})
            </h2>
            <span className="mono text-emerald" style={{ fontWeight: 800 }}>
              {summary.extractedLootValueCredits.toLocaleString()} ₽
            </span>
          </div>

          {summary.extractedLoot.length === 0 ? (
            <div className="tac-empty">No loot extracted from this raid.</div>
          ) : (
            <div className="debrief-haul-grid">
              {summary.extractedLoot.map((item) => {
                const def = getItemDef(item.defId);
                const valDef = getValuableDef(item.defId);
                const qty = Math.max(1, item.quantity ?? 1);
                const lineValue = (def?.valueCredits ?? 0) * qty;
                return (
                  <div
                    key={item.id}
                    className={`loot-item-card${valDef?.isContractItem ? ' intel' : ''}`}
                  >
                    <div className="slot-header">
                      <span className="slot-item-name">
                        {def?.name ?? item.defId}
                        {qty > 1 ? ` ×${qty}` : ''}
                      </span>
                      <span className="mono text-emerald" style={{ fontSize: 11 }}>
                        {lineValue.toLocaleString()} ₽
                      </span>
                    </div>
                    {valDef?.isContractItem && (
                      <span className="tac-pill tac-pill-amber" style={{ alignSelf: 'flex-start' }}>
                        CONTRACT ITEM
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Actions */}
        <footer className="debrief-footer">
          {onReplaySeed && (
            <button
              type="button"
              className="tac-btn tac-btn-lg"
              onClick={() => onReplaySeed?.(summary.seed)}
            >
              Replay Seed ({summary.seed})
            </button>
          )}
          <button
            type="button"
            className="tac-btn tac-btn-lg tac-btn-primary"
            onClick={onReturnToHideout}
          >
            Return to Hideout
          </button>
        </footer>
      </div>
    </main>
  );
};
