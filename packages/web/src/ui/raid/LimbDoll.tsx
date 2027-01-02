import React from 'react';
import { LIMB_ZONES, getArmorDef } from '@flatov/sim';
import type { ItemInstance, LimbState, LimbZone } from '@flatov/sim';
import { StatusTooltip } from './StatusTooltip';
import {
  getArmorZoneTooltip,
  getLimbBlackedTooltip,
  getLimbBleedTooltip,
  getLimbFractureTooltip,
  getPainkillerTooltip,
} from './statusEffectInfo';

export interface LimbDollProps {
  limbs: Record<LimbZone, LimbState>;
  helmet?: ItemInstance | null;
  vest?: ItemInstance | null;
  analgesiaTurns?: number;
  selectedLimb?: LimbZone | null;
  onSelectLimb?: (limb: LimbZone) => void;
  title?: string;
}

export interface MiniLimbSvgProps {
  limbs: Record<LimbZone, LimbState>;
  size?: 'sm' | 'md';
}

export function getLimbFillColor(limb: LimbState): string {
  if (limb.blacked || limb.hp <= 0) {
    return '#14191f';
  }
  const ratio = limb.maxHp > 0 ? limb.hp / limb.maxHp : 0;
  if (limb.bleeding) {
    return '#f85149';
  }
  if (limb.fractured || ratio <= 0.4) {
    return '#e5a93c';
  }
  if (ratio <= 0.72) {
    return '#d6c15e';
  }
  return '#3fb950';
}

function getLimbStrokeColor(limb: LimbState, isSelected: boolean): string {
  if (isSelected) {
    return '#ffd37d';
  }
  if (limb.blacked || limb.hp <= 0) {
    return '#f85149';
  }
  if (limb.bleeding) {
    return '#ff948e';
  }
  if (limb.fractured) {
    return '#ffd37d';
  }
  return '#303a47';
}

function getBarColorClass(limb: LimbState): string {
  if (limb.blacked || limb.hp <= 0 || limb.bleeding) {
    return 'crimson';
  }
  const ratio = limb.maxHp > 0 ? limb.hp / limb.maxHp : 0;
  if (limb.fractured || ratio <= 0.45) {
    return 'amber';
  }
  return 'emerald';
}

export const MiniLimbSvg: React.FC<MiniLimbSvgProps> = ({ limbs, size = 'sm' }) => {
  const width = size === 'md' ? 36 : 28;
  const height = size === 'md' ? 48 : 38;

  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 40 54"
      role="img"
      aria-label={`Limbs H:${limbs.HEAD.hp} T:${limbs.THORAX.hp} A:${limbs.ARMS.hp} L:${limbs.LEGS.hp}`}
      style={{ flexShrink: 0 }}
    >
      <circle
        cx="20"
        cy="9"
        r="6.2"
        fill={getLimbFillColor(limbs.HEAD)}
        stroke={getLimbStrokeColor(limbs.HEAD, false)}
        strokeWidth="1.6"
      />
      <rect
        x="13"
        y="17"
        width="14"
        height="16"
        rx="2.5"
        fill={getLimbFillColor(limbs.THORAX)}
        stroke={getLimbStrokeColor(limbs.THORAX, false)}
        strokeWidth="1.6"
      />
      <rect
        x="5"
        y="18"
        width="6"
        height="16"
        rx="2.5"
        fill={getLimbFillColor(limbs.ARMS)}
        stroke={getLimbStrokeColor(limbs.ARMS, false)}
        strokeWidth="1.6"
      />
      <rect
        x="29"
        y="18"
        width="6"
        height="16"
        rx="2.5"
        fill={getLimbFillColor(limbs.ARMS)}
        stroke={getLimbStrokeColor(limbs.ARMS, false)}
        strokeWidth="1.6"
      />
      <rect
        x="12.5"
        y="35"
        width="6.5"
        height="16"
        rx="2.5"
        fill={getLimbFillColor(limbs.LEGS)}
        stroke={getLimbStrokeColor(limbs.LEGS, false)}
        strokeWidth="1.6"
      />
      <rect
        x="21"
        y="35"
        width="6.5"
        height="16"
        rx="2.5"
        fill={getLimbFillColor(limbs.LEGS)}
        stroke={getLimbStrokeColor(limbs.LEGS, false)}
        strokeWidth="1.6"
      />
    </svg>
  );
};

export const LimbDoll: React.FC<LimbDollProps> = ({
  limbs,
  helmet = null,
  vest = null,
  analgesiaTurns = 0,
  selectedLimb = null,
  onSelectLimb,
  title = 'Biometrics',
}) => {
  const helmetDef = helmet ? getArmorDef(helmet.defId) : undefined;
  const vestDef = vest ? getArmorDef(vest.defId) : undefined;

  const getArmorInfo = (zone: LimbZone): { armorClass: number; dur: number; maxDur: number } | null => {
    if (helmet && helmetDef && helmetDef.protectedZones.includes(zone)) {
      const maxDur = helmet.maxDurability ?? helmetDef.maxDurability;
      const dur = helmet.durability ?? maxDur;
      if (dur > 0) {
        return { armorClass: helmetDef.armorClass, dur, maxDur };
      }
    }
    if (vest && vestDef && vestDef.protectedZones.includes(zone)) {
      const maxDur = vest.maxDurability ?? vestDef.maxDurability;
      const dur = vest.durability ?? maxDur;
      if (dur > 0) {
        return { armorClass: vestDef.armorClass, dur, maxDur };
      }
    }
    return null;
  };

  const interactive = typeof onSelectLimb === 'function';

  return (
    <section className="limb-doll-panel" aria-label="Operator limb status">
      <div className="slot-header">
        <span className="tac-section-title">{title}</span>
        {analgesiaTurns > 0 && (
          <StatusTooltip content={getPainkillerTooltip(analgesiaTurns)} focusable>
            <span className="status-chip pk">
              PAINKILLER ({analgesiaTurns}t)
            </span>
          </StatusTooltip>
        )}
      </div>

      <div className="limb-doll-body">
        <svg viewBox="0 0 80 112" width="80" height="112" aria-label="4-zone paper doll">
          <g
            onClick={interactive ? () => onSelectLimb?.('HEAD') : undefined}
            style={{ cursor: interactive ? 'pointer' : 'default' }}
          >
            <circle
              cx="40"
              cy="16"
              r="11.5"
              fill={getLimbFillColor(limbs.HEAD)}
              stroke={getLimbStrokeColor(limbs.HEAD, selectedLimb === 'HEAD')}
              strokeWidth={selectedLimb === 'HEAD' ? 2.6 : 1.8}
            />
            <text
              x="40"
              y="19"
              textAnchor="middle"
              fontSize="8"
              fontWeight="800"
              fontFamily="ui-monospace, monospace"
              fill={limbs.HEAD.blacked ? '#f29691' : '#0b0d0f'}
            >
              {limbs.HEAD.hp}
            </text>
          </g>

          <g
            onClick={interactive ? () => onSelectLimb?.('THORAX') : undefined}
            style={{ cursor: interactive ? 'pointer' : 'default' }}
          >
            <rect
              x="25"
              y="32"
              width="30"
              height="36"
              rx="5"
              fill={getLimbFillColor(limbs.THORAX)}
              stroke={getLimbStrokeColor(limbs.THORAX, selectedLimb === 'THORAX')}
              strokeWidth={selectedLimb === 'THORAX' ? 2.6 : 1.8}
            />
            <text
              x="40"
              y="53"
              textAnchor="middle"
              fontSize="10"
              fontWeight="800"
              fontFamily="ui-monospace, monospace"
              fill={limbs.THORAX.blacked ? '#f29691' : '#0b0d0f'}
            >
              {limbs.THORAX.hp}
            </text>
          </g>

          <g
            onClick={interactive ? () => onSelectLimb?.('ARMS') : undefined}
            style={{ cursor: interactive ? 'pointer' : 'default' }}
          >
            <rect
              x="8"
              y="34"
              width="13"
              height="36"
              rx="5"
              fill={getLimbFillColor(limbs.ARMS)}
              stroke={getLimbStrokeColor(limbs.ARMS, selectedLimb === 'ARMS')}
              strokeWidth={selectedLimb === 'ARMS' ? 2.6 : 1.8}
            />
            <rect
              x="59"
              y="34"
              width="13"
              height="36"
              rx="5"
              fill={getLimbFillColor(limbs.ARMS)}
              stroke={getLimbStrokeColor(limbs.ARMS, selectedLimb === 'ARMS')}
              strokeWidth={selectedLimb === 'ARMS' ? 2.6 : 1.8}
            />
          </g>

          <g
            onClick={interactive ? () => onSelectLimb?.('LEGS') : undefined}
            style={{ cursor: interactive ? 'pointer' : 'default' }}
          >
            <rect
              x="24"
              y="72"
              width="13.5"
              height="35"
              rx="5"
              fill={getLimbFillColor(limbs.LEGS)}
              stroke={getLimbStrokeColor(limbs.LEGS, selectedLimb === 'LEGS')}
              strokeWidth={selectedLimb === 'LEGS' ? 2.6 : 1.8}
            />
            <rect
              x="42.5"
              y="72"
              width="13.5"
              height="35"
              rx="5"
              fill={getLimbFillColor(limbs.LEGS)}
              stroke={getLimbStrokeColor(limbs.LEGS, selectedLimb === 'LEGS')}
              strokeWidth={selectedLimb === 'LEGS' ? 2.6 : 1.8}
            />
          </g>
        </svg>

        <div className="limb-zone-list">
          {LIMB_ZONES.map((zone) => {
            const limb = limbs[zone];
            const pct = limb.maxHp > 0 ? Math.max(0, Math.min(100, (limb.hp / limb.maxHp) * 100)) : 0;
            const armor = getArmorInfo(zone);

            return (
              <button
                key={zone}
                type="button"
                className={`limb-zone-btn${selectedLimb === zone ? ' selected' : ''}`}
                disabled={!interactive}
                onClick={interactive ? () => onSelectLimb?.(zone) : undefined}
                aria-pressed={interactive ? selectedLimb === zone : undefined}
              >
                <div className="limb-zone-row">
                  <span>{zone}</span>
                  <span className="mono">
                    {limb.hp}/{limb.maxHp}
                  </span>
                </div>
                <div className="tac-bar">
                  <div
                    className={`tac-bar-fill ${getBarColorClass(limb)}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                {(armor !== null || limb.bleeding || limb.fractured || limb.blacked) && (
                  <div className="limb-chips">
                    {armor && (
                      <StatusTooltip
                        content={getArmorZoneTooltip(zone, armor.armorClass, armor.dur, armor.maxDur)}
                      >
                        <span className="status-chip armor">
                          C{armor.armorClass} {armor.dur}
                        </span>
                      </StatusTooltip>
                    )}
                    {limb.blacked && (
                      <StatusTooltip content={getLimbBlackedTooltip(zone, analgesiaTurns > 0)}>
                        <span className="status-chip blk">BLK</span>
                      </StatusTooltip>
                    )}
                    {limb.bleeding && (
                      <StatusTooltip content={getLimbBleedTooltip(zone)}>
                        <span className="status-chip bleed">BLEED</span>
                      </StatusTooltip>
                    )}
                    {limb.fractured && (
                      <StatusTooltip content={getLimbFractureTooltip(zone, analgesiaTurns > 0)}>
                        <span className="status-chip frac">FRAC</span>
                      </StatusTooltip>
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
