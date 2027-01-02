import React, { useState } from 'react';
import type { CombatLogEntry } from './combatLogHelpers';
import { StatusTooltip } from './StatusTooltip';
import { getCombatLogBadgeTooltip } from './statusEffectInfo';

export interface CombatLogProps {
  entries: readonly CombatLogEntry[];
}

function getBadgeToneClass(badge: string): string {
  if (badge === 'KIA') return 'tac-pill-crimson';
  if (badge === 'SUPPRESSED' || badge === 'STAGGER') return 'tac-pill-cyan';
  if (badge.startsWith('SPREAD') || badge === 'FRC') return 'tac-pill-amber';
  if (badge === 'BLD' || badge === 'BLK') return 'tac-pill-crimson';
  return 'tac-pill-muted';
}

export const CombatLog: React.FC<CombatLogProps> = ({ entries }) => {
  const [collapsed, setCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 760 : false
  );

  return (
    <section className={`combat-log${collapsed ? ' collapsed' : ''}`} aria-label="Combat log">
      <div className="combat-log-header">
        <div className="combat-log-title-wrap">
          <span className="combat-log-title">Combat Log</span>
          <span className="tac-pill tac-pill-muted mono" style={{ fontSize: 10, padding: '1px 5px' }}>
            {entries.length}
          </span>
        </div>
        <button
          type="button"
          className="tac-btn tac-btn-sm tac-btn-ghost"
          style={{ minHeight: 22, padding: '0 6px', fontSize: 11 }}
          onClick={() => setCollapsed((prev) => !prev)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand combat log' : 'Collapse combat log'}
        >
          {collapsed ? '▸' : '▾'}
        </button>
      </div>

      {!collapsed && (
        <div className="combat-log-list" role="log" aria-live="polite">
          {entries.length === 0 ? (
            <div className="combat-log-empty">No attacks logged yet.</div>
          ) : (
            entries.map((entry) => (
              <div
                key={entry.id}
                className={`combat-log-entry tone-${entry.tone} side-${entry.side}`}
              >
                <div className="combat-log-row">
                  <span className="combat-log-matchup">
                    <span className="combat-log-turn mono">T{entry.turn}</span>
                    <strong>{entry.attackerName}</strong>
                    <span className="dim"> → </span>
                    <span>{entry.targetSummary}</span>
                  </span>
                  <span className="combat-log-mode mono">{entry.modeLabel}</span>
                </div>
                <div className="combat-log-row combat-log-outcome-row">
                  <span className="combat-log-outcome mono">{entry.outcomeText}</span>
                  {entry.badges.length > 0 && (
                    <span className="combat-log-badges">
                      {entry.badges.map((badge) => (
                        <StatusTooltip
                          key={badge}
                          content={getCombatLogBadgeTooltip(badge)}
                          focusable
                        >
                          <span
                            className={`tac-pill ${getBadgeToneClass(badge)}`}
                            style={{ fontSize: 9, padding: '1px 4px' }}
                          >
                            {badge}
                          </span>
                        </StatusTooltip>
                      ))}
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
};
