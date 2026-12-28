import React from 'react';
import { getModDef, getWeaponDef, isModCompatibleWithWeapon } from '@flatov/sim';
import type { EntityId, ItemInstance, ItemInstanceId, ModDef, ModSlot } from '@flatov/sim';

export interface ModDrawerProps {
  open: boolean;
  operatorId: EntityId;
  operatorName: string;
  weapon: ItemInstance | null;
  stash: ItemInstance[];
  onAttachMod: (operatorId: EntityId, modItemId: ItemInstanceId, weaponItemId: ItemInstanceId) => void;
  onDetachMod: (operatorId: EntityId, slot: ModSlot, weaponItemId: ItemInstanceId) => void;
  onClose: () => void;
}

const MOD_SLOTS: readonly ModSlot[] = ['muzzle', 'optic'];

function formatModDeltas(modDef: ModDef): string[] {
  const deltas: string[] = [];
  if (modDef.noiseOverride !== undefined) {
    deltas.push(`Noise ${modDef.noiseOverride}`);
  }
  if (modDef.burstRecoilMultBp !== undefined) {
    const pctReduction = Math.round((10000 - modDef.burstRecoilMultBp) / 100);
    deltas.push(`-${pctReduction}% Burst Recoil`);
  }
  if (modDef.snapAccBonusBp !== undefined && modDef.aimedAccBonusBp === modDef.snapAccBonusBp) {
    deltas.push(`+${Math.round(modDef.snapAccBonusBp / 100)}% Acc`);
  } else {
    if (modDef.snapAccBonusBp !== undefined) {
      deltas.push(`+${Math.round(modDef.snapAccBonusBp / 100)}% Snap`);
    }
    if (modDef.aimedAccBonusBp !== undefined) {
      deltas.push(`+${Math.round(modDef.aimedAccBonusBp / 100)}% Aimed`);
    }
  }
  if (modDef.visionBonus !== undefined) {
    deltas.push(`+${modDef.visionBonus} Vision`);
  }
  if (modDef.cqbPenaltyBp !== undefined && modDef.cqbMaxTiles !== undefined) {
    deltas.push(`-${Math.round(modDef.cqbPenaltyBp / 100)}% ≤${modDef.cqbMaxTiles}t`);
  }
  return deltas;
}

export const ModDrawer: React.FC<ModDrawerProps> = ({
  open,
  operatorId,
  operatorName,
  weapon,
  stash,
  onAttachMod,
  onDetachMod,
  onClose,
}) => {
  if (!open || !weapon) {
    return null;
  }

  const weaponDef = getWeaponDef(weapon.defId);
  if (!weaponDef) {
    return null;
  }

  const compatibleStashMods = stash.filter(
    (item) => getModDef(item.defId) !== undefined && isModCompatibleWithWeapon(item.defId, weaponDef.id)
  );

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Weapon modifications for ${weaponDef.name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mod-drawer">
        <div className="drawer-header">
          <div>
            <span className="tac-pill tac-pill-amber">HIDEOUT ONLY</span>
            <h2 style={{ margin: '6px 0 2px', fontSize: 18 }}>
              {weaponDef.name} — Mods
            </h2>
            <div className="slot-item-sub">
              {operatorName} · {weaponDef.caliber} · Base Noise {weaponDef.noiseRadius}t
            </div>
          </div>
          <button type="button" className="tac-btn tac-btn-sm" onClick={onClose}>
            Done
          </button>
        </div>

        <div className="slot-item-sub">
          Muzzle and optic attachments can only be fitted or swapped inside the Hideout before deployment.
        </div>

        {MOD_SLOTS.map((slot) => {
          const attached = weapon.attachedMods?.[slot];
          const attachedDef = attached ? getModDef(attached.defId) : undefined;
          const slotCandidates = compatibleStashMods.filter((item) => {
            const def = getModDef(item.defId);
            return def !== undefined && def.slot === slot;
          });

          return (
            <section key={slot} className="mod-slot-box" aria-label={`${slot} mod slot`}>
              <div className="slot-header">
                <span className="tac-section-title">{slot.toUpperCase()} SLOT</span>
                {attached && (
                  <button
                    type="button"
                    className="tac-btn tac-btn-sm tac-btn-danger"
                    onClick={() => onDetachMod(operatorId, slot, weapon.id)}
                  >
                    Detach
                  </button>
                )}
              </div>

              {attached && attachedDef ? (
                <div className="slot-item-row" style={{ borderColor: 'var(--emerald-border)' }}>
                  <div className="slot-item-meta">
                    <span className="slot-item-name text-emerald">{attachedDef.name}</span>
                    <div className="mod-chips" style={{ marginTop: 4 }}>
                      {formatModDeltas(attachedDef).map((delta) => (
                        <span key={delta} className="tac-pill tac-pill-emerald">
                          {delta}
                        </span>
                      ))}
                    </div>
                  </div>
                  <span className="mono dim" style={{ fontSize: 11 }}>
                    {(attachedDef.weightG / 1000).toFixed(2)} kg
                  </span>
                </div>
              ) : (
                <div className="slot-item-sub dim">Empty {slot} rail.</div>
              )}

              <span className="stat-kv-label" style={{ marginTop: 4 }}>
                Compatible in Stash ({slotCandidates.length})
              </span>

              {slotCandidates.length === 0 ? (
                <div className="tac-empty" style={{ padding: 12 }}>
                  No compatible {slot} mods in stash.
                </div>
              ) : (
                <div className="bucket-list">
                  {slotCandidates.map((item) => {
                    const modDef = getModDef(item.defId);
                    if (!modDef) return null;
                    return (
                      <div key={item.id} className="mod-option-card">
                        <div className="slot-item-meta">
                          <span className="slot-item-name">{modDef.name}</span>
                          <div className="mod-chips" style={{ marginTop: 4 }}>
                            {formatModDeltas(modDef).map((delta) => (
                              <span key={delta} className="tac-pill tac-pill-cyan">
                                {delta}
                              </span>
                            ))}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="tac-btn tac-btn-sm tac-btn-primary"
                          onClick={() => onAttachMod(operatorId, item.id, weapon.id)}
                        >
                          {attached ? 'Swap' : 'Attach'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
};
