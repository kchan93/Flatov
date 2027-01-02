import React from 'react';
import { getAmmoDef, getArmorDef, getShotApCost, getWeaponDef, isWeaponSuppressed } from '@flatov/sim';
import type {
  AiState,
  EnemyState,
  FireMode,
  LimbZone,
  OperatorState,
  ShotPreview,
  Vec2,
} from '@flatov/sim';
import { StatusTooltip } from './StatusTooltip';
import {
  getEnemyAlertTooltip,
  getLimbBlackedTooltip,
  getSuppressedUnitTooltip,
  getSuppressedWeaponTooltip,
  getSuppressionPressureTooltip,
} from './statusEffectInfo';

export interface ShotPreviewCardProps {
  preview: ShotPreview;
  shooter: OperatorState;
  target: EnemyState;
  availableAp: number;
  selectedTargetLimb: LimbZone | null;
  isAnimating?: boolean;
  onSelectMode: (mode: FireMode) => void;
  onSelectTargetLimb: (limb: LimbZone | null) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

const FIRE_MODES: readonly FireMode[] = ['SNAP', 'AIMED', 'BURST'];

function formatPct(bp: number): string {
  return `${Math.round(bp / 100)}%`;
}

function getCoverLabel(cover: ShotPreview['coverLevel']): string {
  if (cover === 'FULL') return 'FULL COVER';
  if (cover === 'HALF') return 'HALF COVER';
  return 'EXPOSED';
}

function getFacingLabel(facing: Vec2): string {
  const dx = Math.sign(facing.x);
  const dy = Math.sign(facing.y);
  if (dx === 0 && dy < 0) return 'N';
  if (dx > 0 && dy < 0) return 'NE';
  if (dx > 0 && dy === 0) return 'E';
  if (dx > 0 && dy > 0) return 'SE';
  if (dx === 0 && dy > 0) return 'S';
  if (dx < 0 && dy > 0) return 'SW';
  if (dx < 0 && dy === 0) return 'W';
  if (dx < 0 && dy < 0) return 'NW';
  return '—';
}

function getAlertBadge(aiState: AiState): { label: string; className: string } {
  if (aiState === 'COMBAT') {
    return { label: '! COMBAT', className: 'tac-pill-crimson' };
  }
  if (aiState === 'INVESTIGATING') {
    return { label: '? INVESTIGATING', className: 'tac-pill-amber' };
  }
  return { label: 'UNALERTED', className: 'tac-pill-emerald' };
}

export const ShotPreviewCard: React.FC<ShotPreviewCardProps> = ({
  preview,
  shooter,
  target,
  availableAp,
  selectedTargetLimb,
  isAnimating = false,
  onSelectMode,
  onSelectTargetLimb,
  onConfirm,
  onCancel,
}) => {
  const weaponDef = shooter.loadout.weapon
    ? getWeaponDef(shooter.loadout.weapon.defId)
    : undefined;
  const ammoDef = preview.ammoDefId ? getAmmoDef(preview.ammoDefId) : undefined;
  const helmetDef = target.loadout.helmet ? getArmorDef(target.loadout.helmet.defId) : undefined;
  const vestDef = target.loadout.vest ? getArmorDef(target.loadout.vest.defId) : undefined;
  const alertBadge = getAlertBadge(target.aiState);

  const isSuppressed = isWeaponSuppressed(shooter.loadout.weapon);
  const weightedPenBp = preview.limbOdds.reduce(
    (sum, odd) => sum + odd.chanceBp * odd.penChanceBp,
    0
  );
  const avgPenBp = preview.limbOdds.length > 0 ? Math.round(weightedPenBp / 10000) : 0;

  const targetArmorLabel = [
    helmetDef ? `H:C${helmetDef.armorClass}` : 'H:0',
    vestDef ? `V:C${vestDef.armorClass}` : 'V:0',
  ].join(' · ');

  const hitPctColor =
    preview.finalHitChanceBp >= 7000
      ? 'text-emerald'
      : preview.finalHitChanceBp >= 4000
        ? 'text-amber'
        : 'text-crimson';

  const getModeApCost = (mode: FireMode): number => {
    if (!weaponDef) return 0;
    return getShotApCost(weaponDef, mode, shooter.perks);
  };

  const canConfirm = preview.ok && preview.hasLos && availableAp >= preview.apCost && !isAnimating;
  const targetSuppressedTurns = Math.max(0, Math.trunc(target.suppressedTurns ?? 0));
  const targetSupPoints = Math.max(0, Math.trunc(target.suppressionPoints ?? 0));

  return (
    <div className="shot-preview-anchor">
      <section className="shot-preview-card" aria-label="Shot preview">
        <div className="slot-header">
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 14 }}>{target.name}</strong>
              {target.isBoss && <span className="tac-pill tac-pill-crimson">BOSS</span>}
              <StatusTooltip content={getEnemyAlertTooltip(target.aiState)} focusable>
                <span className={`tac-pill ${alertBadge.className}`}>{alertBadge.label}</span>
              </StatusTooltip>
              <span className="tac-pill tac-pill-cyan">{targetArmorLabel}</span>
              {targetSuppressedTurns > 0 ? (
                <StatusTooltip content={getSuppressedUnitTooltip(targetSuppressedTurns)} focusable>
                  <span className="tac-pill tac-pill-amber">
                    SUPPRESSED -20%
                  </span>
                </StatusTooltip>
              ) : targetSupPoints > 0 ? (
                <StatusTooltip content={getSuppressionPressureTooltip(targetSupPoints)} focusable>
                  <span className="tac-pill tac-pill-muted">
                    FIRE {targetSupPoints}/3
                  </span>
                </StatusTooltip>
              ) : null}
            </div>
            <div className="slot-item-sub mono">
              {preview.distanceTiles} tiles
              {preview.effectiveOptimalRange !== undefined && preview.effectiveMaxRange !== undefined
                ? ` (opt ${preview.effectiveOptimalRange}/${preview.effectiveMaxRange}t)`
                : ''}{' '}
              · {getCoverLabel(preview.coverLevel)} · Facing {getFacingLabel(target.facing)}
              {ammoDef ? ` · ${ammoDef.shortName}` : ''}
            </div>
          </div>
          <button
            type="button"
            className="tac-btn tac-btn-sm tac-btn-ghost"
            onClick={onCancel}
            aria-label="Cancel shot preview"
          >
            ✕
          </button>
        </div>

        <div className="tac-segmented" style={{ width: '100%' }} role="tablist" aria-label="Fire mode">
          {FIRE_MODES.map((mode) => {
            const isBurstDisabled = mode === 'BURST' && (weaponDef?.burstCount ?? 0) === 0;
            const apCost = getModeApCost(mode);
            const noAp = apCost > availableAp;
            const label =
              mode === 'BURST' && !isBurstDisabled && weaponDef
                ? `BURST ×${weaponDef.burstCount} · ${apCost}`
                : `${mode} ${isBurstDisabled ? '—' : `${apCost}`}`;
            return (
              <button
                key={mode}
                type="button"
                role="tab"
                style={{ flex: 1 }}
                aria-selected={preview.mode === mode}
                aria-pressed={preview.mode === mode}
                className={preview.mode === mode ? 'active' : undefined}
                disabled={isBurstDisabled || (noAp && preview.mode !== mode)}
                title={
                  isBurstDisabled
                    ? 'Weapon is semi-auto only'
                    : noAp
                      ? `Requires ${apCost} AP`
                      : `${mode} (${apCost} AP)`
                }
                onClick={() => onSelectMode(mode)}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="shot-preview-hero">
          <div>
            <div className="stat-kv-label">Hit Chance</div>
            <div className={`shot-hit-pct ${hitPctColor}`}>
              {formatPct(preview.finalHitChanceBp)}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="stat-kv-label">
              {(preview.pelletsPerShot ?? 1) > 1 ? 'Shells / Pellets' : 'Rounds / AP'}
            </div>
            <div className="mono" style={{ fontSize: 16, fontWeight: 800 }}>
              {preview.rounds}rd
              {(preview.pelletsPerShot ?? 1) > 1 ? ` ×${preview.pelletsPerShot}p` : ''} ·{' '}
              {preview.apCost} AP
            </div>
            {isSuppressed && (
              <StatusTooltip content={getSuppressedWeaponTooltip(preview.noiseRadius)} focusable>
                <span className="tac-pill tac-pill-emerald" style={{ marginTop: 4 }}>
                  SUPPRESSED
                </span>
              </StatusTooltip>
            )}
          </div>
        </div>

        <div className="shot-limb-header">
          <span className="stat-kv-label">
            {selectedTargetLimb
              ? `Aiming: ${selectedTargetLimb}`
              : 'Target Zone · Click limb to aim'}
          </span>
          {selectedTargetLimb !== null && (
            <button
              type="button"
              className="tac-btn tac-btn-sm tac-btn-ghost"
              style={{ minHeight: 22, padding: '0 7px', fontSize: 10 }}
              onClick={() => onSelectTargetLimb(null)}
            >
              Auto
            </button>
          )}
        </div>

        <div className="shot-limb-bars" aria-label="Target limb selection and hit odds">
          {preview.limbOdds.map((odd) => {
            const limbState = target.limbs[odd.limb];
            const isBlacked = limbState.blacked || limbState.hp <= 0;
            const isBlockedByCover = odd.chanceBp === 0 && preview.coverLevel === 'FULL';
            const isFocused = selectedTargetLimb === odd.limb && !isBlockedByCover;
            return (
              <button
                key={odd.limb}
                type="button"
                className={`shot-limb-row shot-limb-btn${isFocused ? ' active' : ''}`}
                aria-pressed={isFocused}
                disabled={isBlockedByCover}
                title={
                  isBlockedByCover
                    ? 'Blocked by full cover'
                    : isFocused
                      ? `Clear focus on ${odd.limb}`
                      : `Focus fire on ${odd.limb}`
                }
                onClick={() => onSelectTargetLimb(isFocused ? null : odd.limb)}
              >
                <span style={{ fontWeight: 700, fontSize: 10, textAlign: 'left' }}>
                  {isFocused ? '◎ ' : ''}
                  {odd.limb}
                </span>
                <span style={{ textAlign: 'center' }}>
                  {isBlacked ? (
                    <StatusTooltip content={getLimbBlackedTooltip(odd.limb, false)}>
                      <span className="tac-pill tac-pill-crimson" style={{ fontSize: 9, padding: '1px 4px' }}>
                        BLK
                      </span>
                    </StatusTooltip>
                  ) : (
                    <span className="mono dim" style={{ fontSize: 10 }}>
                      {limbState.hp}/{limbState.maxHp}
                    </span>
                  )}
                </span>
                <div className="tac-bar tac-bar-lg">
                  <div
                    className={`tac-bar-fill ${
                      odd.limb === 'HEAD'
                        ? 'crimson'
                        : odd.limb === 'THORAX'
                          ? 'amber'
                          : 'emerald'
                    }`}
                    style={{ width: `${Math.max(0, Math.min(100, odd.chanceBp / 100))}%` }}
                  />
                </div>
                <span className="mono" style={{ textAlign: 'right' }}>
                  {formatPct(odd.chanceBp)}
                </span>
                <span className="mono dim" style={{ textAlign: 'right', fontSize: 10 }}>
                  {odd.armorClass > 0 ? `C${odd.armorClass} ${formatPct(odd.penChanceBp)}` : 'UNARM'}
                </span>
              </button>
            );
          })}
        </div>

        <div className="shot-stats-row">
          <div className="shot-stat-box">
            <span className="stat-kv-label">Pen %</span>
            <span className="stat-kv-val text-cyan">{formatPct(avgPenBp)}</span>
          </div>
          <div className="shot-stat-box">
            <span className="stat-kv-label">Exp DMG</span>
            <span className="stat-kv-val text-amber">{Math.round(preview.expectedDamage)}</span>
          </div>
          <div className="shot-stat-box">
            <span className="stat-kv-label">Noise</span>
            <span className={`stat-kv-val ${isSuppressed ? 'text-emerald' : 'text-crimson'}`}>
              {preview.noiseRadius}t
            </span>
          </div>
          <div className="shot-stat-box">
            <span className="stat-kv-label">Cost</span>
            <span className="stat-kv-val">{preview.apCost} AP</span>
          </div>
        </div>

        {preview.modifiers.length > 0 && (
          <div className="mod-chips">
            {preview.modifiers.map((mod, idx) => (
              <span
                key={`${mod.label}-${idx}`}
                className={`tac-pill ${mod.bp >= 0 ? 'tac-pill-emerald' : 'tac-pill-crimson'}`}
              >
                {mod.label} {mod.bp >= 0 ? '+' : ''}
                {Math.round(mod.bp / 100)}%
              </span>
            ))}
          </div>
        )}

        {!preview.ok && preview.error && (
          <div className="tac-alert" role="alert">
            <span>{preview.error}</span>
          </div>
        )}

        <div className="dock-grid-2">
          <button type="button" className="tac-btn" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="tac-btn tac-btn-primary"
            disabled={!canConfirm}
            onClick={onConfirm}
          >
            Confirm Shot
          </button>
        </div>
      </section>
    </div>
  );
};
