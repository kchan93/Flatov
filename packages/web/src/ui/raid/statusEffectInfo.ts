import {
  ARMS_BLACKED_ACC_PENALTY_BP,
  ARMS_FRACTURED_ACC_PENALTY_BP,
  BLEED_DAMAGE_PER_TURN,
  BLUNT_DAMAGE_BP,
  BREACH_STAGGER_AP_PENALTY,
  MIN_BLUNT_DAMAGE,
  SUPPRESSED_ACC_PENALTY_BP,
  SUPPRESSED_DURATION_TURNS,
  SUPPRESSION_THRESHOLD,
} from '@flatov/sim';
import type { AiState, LimbZone } from '@flatov/sim';

export type StatusTooltipTone = 'amber' | 'crimson' | 'cyan' | 'emerald' | 'teal' | 'muted';

export interface StatusTooltipContent {
  title: string;
  summary: string;
  cure?: string;
  tone: StatusTooltipTone;
}

export function getLimbFractureTooltip(
  zone: LimbZone,
  analgesiaActive = false
): StatusTooltipContent {
  if (zone === 'ARMS') {
    return {
      title: 'Fractured Arms',
      summary: `${Math.round(ARMS_FRACTURED_ACC_PENALTY_BP / 100)}% shooting accuracy.${
        analgesiaActive ? ' Currently suppressed by Painkiller.' : ''
      }`,
      cure: 'Clear with Splint (or suppress temporarily with Painkiller).',
      tone: 'amber',
    };
  }
  if (zone === 'LEGS') {
    return {
      title: 'Fractured Legs',
      summary: `Disables sprinting.${
        analgesiaActive ? ' Currently suppressed by Painkiller.' : ''
      }`,
      cure: 'Clear with Splint (or suppress temporarily with Painkiller).',
      tone: 'amber',
    };
  }
  const zoneTitle = zone === 'HEAD' ? 'Head' : 'Thorax';
  return {
    title: `Fractured ${zoneTitle}`,
    summary: `Bone trauma on ${zone.toLowerCase()}. Severe fractures on arms (-${Math.abs(
      Math.round(ARMS_FRACTURED_ACC_PENALTY_BP / 100)
    )}% acc) or legs (no sprint) impair combat.`,
    cure: 'Stabilize with a Splint.',
    tone: 'amber',
  };
}

export function getLimbBleedTooltip(zone: LimbZone): StatusTooltipContent {
  return {
    title: 'Bleeding',
    summary: `Deals -${BLEED_DAMAGE_PER_TURN} HP to ${zone} at the start of every turn. Reaching 0 HP on HEAD or THORAX is fatal (KIA).`,
    cure: 'Stop with Bandage, IFAK, or Salewa.',
    tone: 'crimson',
  };
}

export function getLimbBlackedTooltip(
  zone: LimbZone,
  analgesiaActive = false
): StatusTooltipContent {
  if (zone === 'ARMS') {
    return {
      title: 'Blacked Arms (0 HP)',
      summary: `${Math.round(
        ARMS_BLACKED_ACC_PENALTY_BP / 100
      )}% shooting accuracy and +1 AP reload cost. Further hits overflow 100% damage evenly to remaining healthy limbs.${
        analgesiaActive
          ? ' Accuracy & reload penalties are currently suppressed by Painkiller (overflow still applies).'
          : ''
      }`,
      cure: 'Use Painkiller to ignore penalties in raid; heal in Hideout Clinic.',
      tone: 'crimson',
    };
  }
  if (zone === 'LEGS') {
    return {
      title: 'Blacked Legs (0 HP)',
      summary: `Disables sprinting and adds +1 AP per walk step. Further hits overflow 100% damage evenly to remaining healthy limbs.${
        analgesiaActive
          ? ' Movement penalties are currently suppressed by Painkiller (overflow still applies).'
          : ''
      }`,
      cure: 'Use Painkiller to ignore penalties in raid; heal in Hideout Clinic.',
      tone: 'crimson',
    };
  }
  const zoneTitle = zone === 'HEAD' ? 'Head' : 'Thorax';
  return {
    title: `Blacked ${zoneTitle} (0 HP)`,
    summary: 'Vital body part destroyed — unit is incapacitated / KIA.',
    cure: 'Recover in Hideout Clinic after raid.',
    tone: 'crimson',
  };
}

export function getPainkillerTooltip(turns: number): StatusTooltipContent {
  return {
    title: `Painkiller (${turns}t)`,
    summary: `Suppresses fracture and blacked-limb accuracy, reload, and movement penalties for ${turns} more turn${
      turns === 1 ? '' : 's'
    }.`,
    cure: 'Does not stop bleeding or blacked-limb damage overflow.',
    tone: 'teal',
  };
}

export function getArmorZoneTooltip(
  zone: LimbZone,
  armorClass: number,
  dur: number,
  maxDur: number
): StatusTooltipContent {
  return {
    title: `Class ${armorClass} Armor (${zone})`,
    summary: `Durability ${dur}/${maxDur}. Blocks lower-penetration rounds; stopped hits deal ${Math.round(
      BLUNT_DAMAGE_BP / 100
    )}% blunt damage (min ${MIN_BLUNT_DAMAGE}) and wear armor.`,
    tone: 'cyan',
  };
}

export function getSuppressedUnitTooltip(turns: number): StatusTooltipContent {
  return {
    title: `Suppressed (${Math.round(SUPPRESSED_ACC_PENALTY_BP / 100)}% Acc)`,
    summary: `Under heavy fire — ${Math.round(
      SUPPRESSED_ACC_PENALTY_BP / 100
    )}% shooting accuracy for ${turns} turn${
      turns === 1 ? '' : 's'
    }. Triggered by ${SUPPRESSION_THRESHOLD}+ incoming rounds (even misses).`,
    tone: 'amber',
  };
}

export function getSuppressionPressureTooltip(points: number): StatusTooltipContent {
  return {
    title: `Suppression Pressure (${points}/${SUPPRESSION_THRESHOLD})`,
    summary: `Target has taken ${points} incoming round${
      points === 1 ? '' : 's'
    } this turn. Reaching ${SUPPRESSION_THRESHOLD} rounds suppresses them (${Math.round(
      SUPPRESSED_ACC_PENALTY_BP / 100
    )}% accuracy for ${SUPPRESSED_DURATION_TURNS} turn), even on misses.`,
    tone: 'muted',
  };
}

export function getSuppressedWeaponTooltip(noiseRadius: number): StatusTooltipContent {
  return {
    title: 'Suppressed Weapon',
    summary: `Suppressor reduces gunshot noise to ${noiseRadius} tiles, keeping distant enemies unalerted.`,
    tone: 'emerald',
  };
}

export function getEnemyAlertTooltip(aiState: AiState): StatusTooltipContent {
  if (aiState === 'COMBAT') {
    return {
      title: 'Alerted · Combat',
      summary: 'Spotted your squad and is actively engaging in combat.',
      tone: 'crimson',
    };
  }
  if (aiState === 'INVESTIGATING') {
    return {
      title: 'Alerted · Investigating',
      summary:
        'Heard gunfire/movement or caught a glimpse — moving to inspect last known position.',
      tone: 'amber',
    };
  }
  return {
    title: 'Unalerted',
    summary:
      'Unaware of your squad and scanning a 120° cone along facing direction. Can be sneaked past or ambushed.',
    tone: 'emerald',
  };
}

export function getSquadStatusTooltip(
  statusLabel: string,
  extractHoldTurns?: number,
  holdExtractTurns?: number
): StatusTooltipContent | null {
  if (statusLabel === 'OVERWATCH') {
    return {
      title: 'Overwatch Active',
      summary:
        'Holding reaction fire along chosen cone — automatically shoots enemies moving into line of sight.',
      tone: 'amber',
    };
  }
  if (statusLabel.startsWith('EXTRACTING')) {
    return {
      title: 'Extracting',
      summary: `Inside extraction zone (${extractHoldTurns ?? 0}/${
        holdExtractTurns ?? 2
      }). Hold position until timer completes to extract safely with carried loot.`,
      tone: 'emerald',
    };
  }
  if (statusLabel === 'ACTIVE') {
    return {
      title: 'Operator Ready',
      summary: 'Active in the raid and ready to receive orders.',
      tone: 'cyan',
    };
  }
  if (statusLabel === 'EXTRACTED') {
    return {
      title: 'Extracted',
      summary: 'Safely extracted from the raid with all equipped gear and carried loot.',
      tone: 'emerald',
    };
  }
  if (statusLabel === 'KIA' || statusLabel === 'MIA') {
    return {
      title: statusLabel === 'KIA' ? 'Killed In Action' : 'Missing In Action',
      summary:
        'Incapacitated or left behind. Uninsured gear is lost; insured items may return if not looted.',
      tone: 'crimson',
    };
  }
  return null;
}

export function getCombatLogBadgeTooltip(badge: string): StatusTooltipContent {
  if (badge === 'FRC') {
    return {
      title: 'Fracture Inflicted',
      summary: `Arms fracture: ${Math.round(
        ARMS_FRACTURED_ACC_PENALTY_BP / 100
      )}% accuracy. Legs fracture: disables sprinting.`,
      cure: 'Cleared with Splint; mitigated by Painkillers.',
      tone: 'amber',
    };
  }
  if (badge === 'BLD') {
    return {
      title: 'Bleeding Inflicted',
      summary: `Deals -${BLEED_DAMAGE_PER_TURN} HP per turn to the bleeding limb until treated.`,
      cure: 'Stopped with Bandage, IFAK, or Salewa.',
      tone: 'crimson',
    };
  }
  if (badge === 'BLK') {
    return {
      title: 'Limb Blacked (0 HP)',
      summary: `Further hits overflow 100% damage evenly across remaining non-blacked limbs. Blacked arms: ${Math.round(
        ARMS_BLACKED_ACC_PENALTY_BP / 100
      )}% acc & +1 AP reload. Blacked legs: no sprint & +1 AP/step.`,
      tone: 'crimson',
    };
  }
  if (badge === 'SUPPRESSED') {
    return {
      title: 'Suppressed',
      summary: `Target took ${SUPPRESSION_THRESHOLD}+ incoming rounds and suffers ${Math.round(
        SUPPRESSED_ACC_PENALTY_BP / 100
      )}% accuracy for ${SUPPRESSED_DURATION_TURNS} turn.`,
      tone: 'cyan',
    };
  }
  if (badge === 'STAGGER') {
    return {
      title: 'Staggered',
      summary: `Disoriented by breach or flashbang — loses AP on next turn (-${BREACH_STAGGER_AP_PENALTY} AP breach stagger).`,
      tone: 'cyan',
    };
  }
  if (badge.startsWith('SPREAD')) {
    return {
      title: 'Blacked-Limb Overflow',
      summary:
        'Hit struck a blacked (0 HP) limb — 100% of damage redistributed evenly across remaining non-blacked body parts.',
      tone: 'amber',
    };
  }
  if (badge === 'KIA') {
    return {
      title: 'Target Eliminated',
      summary: 'Vital limb (HEAD or THORAX) reached 0 HP.',
      tone: 'crimson',
    };
  }
  return {
    title: badge,
    summary: 'Combat event status effect.',
    tone: 'muted',
  };
}
