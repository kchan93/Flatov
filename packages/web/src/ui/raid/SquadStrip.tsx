import React from 'react';
import { getRoleDef } from '@flatov/sim';
import type { EntityId, OperatorState } from '@flatov/sim';
import { MiniLimbSvg } from './LimbDoll';
import { StatusTooltip } from './StatusTooltip';
import { getSquadStatusTooltip } from './statusEffectInfo';

export interface SquadStripProps {
  operators: OperatorState[];
  activeOperatorId: EntityId | null;
  holdExtractTurns: number;
  onSelectOperator: (operatorId: EntityId) => void;
}

function getOperatorStatusBadge(
  op: OperatorState,
  holdExtractTurns: number
): { label: string; className: string } {
  if (op.status === 'EXTRACTED') {
    return { label: 'EXTRACTED', className: 'tac-pill-emerald' };
  }
  if (op.status === 'KIA') {
    return { label: 'KIA', className: 'tac-pill-crimson' };
  }
  if (op.status === 'MIA') {
    return { label: 'MIA', className: 'tac-pill-crimson' };
  }
  if (op.extractZoneId) {
    return {
      label: `EXTRACTING ${op.extractHoldTurns}/${holdExtractTurns}`,
      className: 'tac-pill-emerald',
    };
  }
  if (op.overwatch.active) {
    return { label: 'OVERWATCH', className: 'tac-pill-amber' };
  }
  return { label: 'ACTIVE', className: 'tac-pill-cyan' };
}

export const SquadStrip: React.FC<SquadStripProps> = ({
  operators,
  activeOperatorId,
  holdExtractTurns,
  onSelectOperator,
}) => {
  return (
    <nav className="squad-strip" aria-label="Squad operators">
      {operators.map((op, index) => {
        const roleDef = getRoleDef(op.role);
        const isSelected = op.id === activeOperatorId;
        const badge = getOperatorStatusBadge(op, holdExtractTurns);
        const statusTip = getSquadStatusTooltip(
          badge.label,
          op.extractHoldTurns,
          holdExtractTurns
        );
        const maxPips = Math.max(op.maxAp, op.ap, 1);
        const reserved = op.overwatch.active ? op.overwatch.reservedAp : 0;

        return (
          <button
            key={op.id}
            type="button"
            className={`squad-card${isSelected ? ' selected' : ''} status-${op.status.toLowerCase()}`}
            onClick={() => onSelectOperator(op.id)}
            aria-pressed={isSelected}
            aria-label={`${op.name} (${roleDef.name}), ${badge.label}, ${op.ap} of ${op.maxAp} AP`}
          >
            <MiniLimbSvg limbs={op.limbs} size="sm" />
            <div className="squad-card-body">
              <div className="squad-card-top">
                <span className="squad-meta-line">
                  {roleDef.shortName} · LV {op.level}
                  {(op.perks?.length ?? 0) > 0 ? ` · ${op.perks!.length}P` : ''}
                </span>
                <span className="hotkey-hint" aria-hidden="true">
                  {index + 1}
                </span>
              </div>
              <div className="op-name">{op.name}</div>
              <div className="squad-card-status">
                {statusTip ? (
                  <StatusTooltip content={statusTip}>
                    <span className={`tac-pill ${badge.className}`}>{badge.label}</span>
                  </StatusTooltip>
                ) : (
                  <span className={`tac-pill ${badge.className}`}>{badge.label}</span>
                )}
              </div>
              <div className="squad-ap-row">
                <div className="ap-pips" aria-hidden="true">
                  {Array.from({ length: maxPips }).map((_, pipIdx) => {
                    const isFilled = pipIdx < op.ap;
                    const isReserved = !isFilled && pipIdx < op.ap + reserved;
                    return (
                      <span
                        key={pipIdx}
                        className={`ap-pip${isFilled ? ' filled' : isReserved ? ' reserved' : ''}`}
                      />
                    );
                  })}
                </div>
                <span className="squad-ap-readout mono">
                  {op.ap}/{op.maxAp}
                </span>
              </div>
            </div>
          </button>
        );
      })}
    </nav>
  );
};
