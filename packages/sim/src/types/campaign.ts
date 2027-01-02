import type {
  ContractObjectiveKind,
  Credits,
  EntityId,
  ItemDefId,
  ItemInstanceId,
  RaidZoneId,
  ReloadMode,
} from './common';
import type { ItemCategory, ItemInstance, ModSlot } from './items';
import type { LimbState, LimbZone, Loadout, OperatorRole, PerkId, UnitStatus } from './unit';

export type HideoutStationId = 'medstation' | 'workbench' | 'intel_center' | 'locker';
export type HideoutState = Record<HideoutStationId, number>;
export type TraderLoyaltyLevel = 1 | 2 | 3;

export interface ContractState {
  id: string;
  title: string;
  description: string;
  targetItemDefId: ItemDefId;
  objectiveKind?: ContractObjectiveKind;
  zoneId?: RaidZoneId;
  targetCount?: number;
  completed: boolean;
  claimed: boolean;
  rewardCredits: Credits;
  rewardItemDefId: ItemDefId;
  rewardRep?: number;
  active: boolean;
}

export interface TraderOffer {
  id: string;
  defId: ItemDefId;
  priceCredits: Credits;
  quantity?: number;
  stock?: number;
  category: ItemCategory;
  requiredLoyaltyLevel?: TraderLoyaltyLevel;
}

export interface OperatorRosterEntry {
  id: EntityId;
  name: string;
  role: OperatorRole;
  level: number;
  xp: number;
  perks?: PerkId[];
  limbs: Record<LimbZone, LimbState>;
  analgesiaTurns: number;
  loadout: Loadout;
  activeAmmoDefId?: ItemDefId;
  activeMagItemId?: ItemInstanceId;
}

export interface OperatorRaidOutcome {
  operatorId: EntityId;
  name: string;
  role: OperatorRole;
  status: UnitStatus;
  kills: number;
  xpEarned: number;
  xpKept: number;
  levelBefore: number;
  levelAfter: number;
  lostGearIds: ItemInstanceId[];
}

export interface RaidSummary {
  raidId: string;
  seed: string;
  zoneId?: RaidZoneId;
  reloadMode: ReloadMode;
  turnsElapsed: number;
  extractedOperatorCount: number;
  kiaOperatorCount: number;
  miaOperatorCount: number;
  contractItemRecovered: boolean;
  contractCompleted: boolean;
  completedContractIds?: string[];
  extractedLoot: ItemInstance[];
  extractedLootValueCredits: Credits;
  insuredRecoveredItems?: ItemInstance[];
  repEarned?: number;
  creditDelta: Credits;
  totalXpEarned: number;
  totalXpKept: number;
  bossKilled: boolean;
  powerActivated: boolean;
  operatorOutcomes: OperatorRaidOutcome[];
}

export interface CampaignState {
  version: number;
  credits: Credits;
  reloadMode: ReloadMode;
  raidSeed: string;
  selectedZoneId?: RaidZoneId;
  stash: ItemInstance[];
  roster: OperatorRosterEntry[];
  contract: ContractState;
  contracts?: ContractState[];
  nextContractSeq?: number;
  traderRep?: number;
  hideout?: HideoutState;
  traderOffers: TraderOffer[];
  raidHistory: RaidSummary[];
  nextItemSeq: number;
  nextRaidSeq: number;
}

export type EquipmentSlot = 'weapon' | 'helmet' | 'vest' | 'rig' | 'backpack';
export type LoadoutBucket = 'meds' | 'ammoPool' | 'rigMags' | 'throwables' | 'keys';

export type CampaignCommand =
  | {
      type: 'EQUIP_ITEM';
      operatorId: EntityId;
      itemId: ItemInstanceId;
      slot: EquipmentSlot;
    }
  | {
      type: 'UNEQUIP_ITEM';
      operatorId: EntityId;
      slot: EquipmentSlot;
    }
  | {
      type: 'ATTACH_MOD';
      operatorId: EntityId;
      modItemId: ItemInstanceId;
      weaponItemId?: ItemInstanceId;
    }
  | {
      type: 'DETACH_MOD';
      operatorId: EntityId;
      slot: ModSlot;
      weaponItemId?: ItemInstanceId;
    }
  | {
      type: 'MOVE_ITEM_TO_OPERATOR';
      operatorId: EntityId;
      itemId: ItemInstanceId;
      bucket: LoadoutBucket;
      quantity?: number;
    }
  | {
      type: 'MOVE_ITEM_TO_STASH';
      operatorId: EntityId;
      itemId: ItemInstanceId;
      bucket: LoadoutBucket;
      quantity?: number;
    }
  | {
      type: 'AUTO_PACK_MAGS';
      operatorId?: EntityId;
    }
  | {
      type: 'UNLOAD_MAG';
      magItemId: ItemInstanceId;
      operatorId?: EntityId;
    }
  | {
      type: 'LOAD_MAG';
      magItemId: ItemInstanceId;
      ammoDefId: ItemDefId;
      operatorId?: EntityId;
      count?: number;
    }
  | {
      type: 'SET_RAID_SEED';
      seed: string;
    }
  | {
      type: 'REFRESH_RAID_SEED';
      seed?: string;
    }
  | {
      type: 'TRADER_BUY';
      offerId: string;
      quantity?: number;
    }
  | {
      type: 'TRADER_SELL';
      itemId: ItemInstanceId;
    }
  | {
      type: 'CLINIC_HEAL';
      operatorId?: EntityId;
      fullSquad?: boolean;
    }
  | {
      type: 'CLAIM_CONTRACT';
      contractId?: string;
    }
  | {
      type: 'UPGRADE_HIDEOUT';
      stationId: HideoutStationId;
      useSalvage?: boolean;
    }
  | {
      type: 'CRAFT_ITEM';
      recipeId: string;
    }
  | {
      type: 'INSURE_ITEM';
      operatorId: EntityId;
      slot: EquipmentSlot;
    }
  | {
      type: 'INSURE_SQUAD';
      operatorId?: EntityId;
    }
  | {
      type: 'SELECT_PERK';
      operatorId: EntityId;
      perkId: PerkId;
    }
  | {
      type: 'SET_RAID_ZONE';
      zoneId: RaidZoneId;
    }
  | {
      type: 'REPAIR_ARMOR';
      itemId?: ItemInstanceId;
      operatorId?: EntityId;
      fullSquad?: boolean;
    }
  | {
      type: 'EMERGENCY_GRANT';
    };

export interface CampaignStepResult {
  ok: boolean;
  error?: string;
  nextState: CampaignState;
}
