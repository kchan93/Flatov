import React from 'react';

export interface RaidHelpModalProps {
  open: boolean;
  onClose: () => void;
}

export const RaidHelpModal: React.FC<RaidHelpModalProps> = ({ open, onClose }) => {
  if (!open) {
    return null;
  }

  return (
    <div
      className="help-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Tactical field guide"
      onClick={onClose}
    >
      <div className="help-modal tac-panel" onClick={(e) => e.stopPropagation()}>
        <header className="help-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="tac-pill tac-pill-cyan">FIELD GUIDE</span>
            <h2 style={{ margin: 0, fontSize: 16 }}>Flatov Tactical Reference</h2>
          </div>
          <button
            type="button"
            className="tac-btn tac-btn-sm tac-btn-ghost"
            onClick={onClose}
            aria-label="Close tactical field guide"
          >
            ✕
          </button>
        </header>

        <div className="help-grid">
          <section className="help-card">
            <h3>Controls & Camera</h3>
            <ul>
              <li><strong>Tap tile / enemy</strong>: Preview first, tap again to confirm</li>
              <li><strong>Drag / Scroll / Pinch</strong>: Pan & zoom viewport (or drag minimap)</li>
              <li><strong>WASD / Arrows</strong>: Pan camera aligned to current rotation</li>
              <li><strong>Q / E</strong>: Rotate camera 90° CCW / CW</li>
              <li><strong>1–4</strong>: Select operator · <strong>Tab</strong>: Cycle F1 / F2 / AUTO</li>
              <li><strong>M</strong>: Toggle minimap · <strong>? / H</strong>: Toggle guide</li>
              <li><strong>Space</strong>: Skip animations or 2-tap end turn · <strong>Esc</strong>: Cancel</li>
            </ul>
          </section>

          <section className="help-card">
            <h3>Combat & Ballistics</h3>
            <ul>
              <li><strong>Cover Shields</strong>: Green = Full cover, Amber = Half cover</li>
              <li><strong>Flank Diamond</strong>: Amber diamond marks exposed targets with bonus hit chance</li>
              <li><strong>Fire Modes</strong>: Snap (fast), Aimed (accurate), Burst (multi-round + suppression)</li>
              <li><strong>Limb Aiming</strong>: Target Head / Thorax / Arms / Legs; blacked limbs overflow damage evenly</li>
              <li><strong>Suppression</strong>: Heavy fire suppresses enemies even on misses, cutting accuracy</li>
              <li><strong>Overwatch</strong>: 90° reaction cone fires automatically on enemy movement</li>
            </ul>
          </section>

          <section className="help-card">
            <h3>Stealth & AI Status</h3>
            <ul>
              <li><strong>Teal dot</strong>: Unalerted patrol (blue tiles show forward sight cone)</li>
              <li><strong>Amber ?</strong>: Investigating heard sound (gunfire, breach, sprint)</li>
              <li><strong>Red !</strong>: Active combat alert</li>
              <li><strong>Suppressors</strong>: Tighter noise ripples & softer flash keep nearby patrols unaware</li>
              <li><strong>Smoke</strong>: Multi-turn smokescreen blocks line of sight through the cloud</li>
            </ul>
          </section>

          <section className="help-card">
            <h3>Extraction & Trauma</h3>
            <ul>
              <li><strong>Extract</strong>: Hold 2 consecutive world ticks inside green <code>EXTRACT</code></li>
              <li><strong>Power Switch</strong>: Flip breaker to unlock conditional extract zones</li>
              <li><strong>Keys & Vaults</strong>: Amber-framed bulkhead doors open with matching zone keys</li>
              <li><strong>Bandage</strong>: Clears bleeding (-4 HP/turn) · <strong>Splint</strong>: Clears fracture</li>
              <li><strong>IFAK</strong>: Restores limb HP · <strong>Painkiller</strong>: Ignores blacked/fracture penalties</li>
            </ul>
          </section>
        </div>

        <footer className="help-modal-footer">
          <span className="slot-item-sub mono">Press Esc, H, or ? to dismiss</span>
          <button type="button" className="tac-btn tac-btn-sm tac-btn-primary" onClick={onClose}>
            Resume Raid
          </button>
        </footer>
      </div>
    </div>
  );
};
