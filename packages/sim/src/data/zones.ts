import type { ItemDefId, RaidZoneId } from '../types/common';

export interface RaidZoneDef {
  id: RaidZoneId;
  name: string;
  shortName: string;
  tier: 1 | 2 | 3;
  subtitle: string;
  description: string;
  objectiveItemDefId: ItemDefId;
  alwaysExtractName: string;
  conditionalExtractName: string;
  powerSwitchLabel: string;
  raiderCount: number;
  scavMin: number;
  scavMax: number;
}

export const RAID_ZONE_DEFS: Readonly<Record<RaidZoneId, RaidZoneDef>> = Object.freeze({
  depot: {
    id: 'depot',
    name: 'Industrial Depot',
    shortName: 'Depot',
    tier: 1,
    subtitle: 'Tier 1 · Standard Sector',
    description:
      'Abandoned freight yard and central 2-story admin building guarded by Scavs, 2 Raiders, and the sector boss.',
    objectiveItemDefId: 'val_intel_folder',
    alwaysExtractName: 'Perimeter Gate',
    conditionalExtractName: 'Powered Freight Lift',
    powerSwitchLabel: 'Substation Power Switch',
    raiderCount: 2,
    scavMin: 8,
    scavMax: 10,
  },
  clinic: {
    id: 'clinic',
    name: 'Field Clinic',
    shortName: 'Clinic',
    tier: 2,
    subtitle: 'Tier 2 · High-Risk Bio-Lab',
    description:
      'Quarantined medical complex with tight CQB corridors, elevated loot tiers, high medcase density, 3 Raiders, and the sector boss.',
    objectiveItemDefId: 'val_bio_sample',
    alwaysExtractName: 'Ambulance Gate',
    conditionalExtractName: 'Powered Bio-Airlock',
    powerSwitchLabel: 'Generator Breaker Switch',
    raiderCount: 3,
    scavMin: 7,
    scavMax: 9,
  },
  bunker: {
    id: 'bunker',
    name: 'Underground Bunker',
    shortName: 'Bunker',
    tier: 3,
    subtitle: 'Tier 3 · Hardened Command Complex',
    description:
      'Subterranean concrete fortress with narrow blast corridors, armored raiders, sniper overwatch, heavy CQB patrols, and an armored Juggernaut boss.',
    objectiveItemDefId: 'val_encrypted_drive',
    alwaysExtractName: 'Service Tunnel',
    conditionalExtractName: 'Powered Blast Elevator',
    powerSwitchLabel: 'Auxiliary Reactor Switch',
    raiderCount: 4,
    scavMin: 7,
    scavMax: 9,
  },
});

export const RAID_ZONE_LIST: readonly RaidZoneDef[] = Object.freeze([
  RAID_ZONE_DEFS.depot,
  RAID_ZONE_DEFS.clinic,
  RAID_ZONE_DEFS.bunker,
]);

export function getRaidZoneDef(zoneId?: RaidZoneId): RaidZoneDef {
  if (zoneId === 'bunker') {
    return RAID_ZONE_DEFS.bunker;
  }
  if (zoneId === 'clinic') {
    return RAID_ZONE_DEFS.clinic;
  }
  return RAID_ZONE_DEFS.depot;
}
