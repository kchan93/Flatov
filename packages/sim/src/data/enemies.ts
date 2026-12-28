import type { BasisPoints, ItemDefId } from '../types/common';
import type { EnemyArchetype, LimbZone } from '../types/unit';

export interface EnemyTemplate {
  id: string;
  name: string;
  archetype: EnemyArchetype;
  isBoss: boolean;
  maxAp: number;
  visionRange: number;
  limbsMaxHp: Record<LimbZone, number>;
  weaponDefId: ItemDefId;
  ammoDefId: ItemDefId;
  magDefId: ItemDefId;
  magCount: number;
  modDefIds: ItemDefId[];
  vestDefId: ItemDefId | null;
  helmetDefId: ItemDefId | null;
  rigDefId: ItemDefId | null;
  backpackDefId: ItemDefId | null;
  medDefIds: ItemDefId[];
  guaranteedLootDefIds: ItemDefId[];
  xpReward: number;
  accuracyBonusBp: BasisPoints;
}

export const ENEMY_TEMPLATE_LIST: readonly EnemyTemplate[] = [
  {
    id: 'scav_light',
    name: 'Scav Scout',
    archetype: 'scav',
    isBoss: false,
    maxAp: 6,
    visionRange: 7,
    limbsMaxHp: { HEAD: 25, THORAX: 50, ARMS: 40, LEGS: 40 },
    weaponDefId: 'wpn_mp5k',
    ammoDefId: 'ammo_9x19_fmj',
    magDefId: 'mag_mp5_24',
    magCount: 2,
    modDefIds: [],
    vestDefId: null,
    helmetDefId: null,
    rigDefId: 'rig_scav_vest',
    backpackDefId: 'pack_sling',
    medDefIds: [],
    guaranteedLootDefIds: [],
    xpReward: 40,
    accuracyBonusBp: -1400,
  },
  {
    id: 'scav_medium',
    name: 'Scav Guard',
    archetype: 'scav',
    isBoss: false,
    maxAp: 7,
    visionRange: 8,
    limbsMaxHp: { HEAD: 30, THORAX: 60, ARMS: 45, LEGS: 45 },
    weaponDefId: 'wpn_saiga12',
    ammoDefId: 'ammo_12ga_buck',
    magDefId: 'mag_saiga_8',
    magCount: 2,
    modDefIds: [],
    vestDefId: null,
    helmetDefId: null,
    rigDefId: 'rig_scav_vest',
    backpackDefId: 'pack_sling',
    medDefIds: ['med_bandage'],
    guaranteedLootDefIds: [],
    xpReward: 55,
    accuracyBonusBp: -1100,
  },
  {
    id: 'raider_ar',
    name: 'Raider Rifleman',
    archetype: 'raider',
    isBoss: false,
    maxAp: 11,
    visionRange: 11,
    limbsMaxHp: { HEAD: 35, THORAX: 85, ARMS: 70, LEGS: 70 },
    weaponDefId: 'wpn_ak74m',
    ammoDefId: 'ammo_545_ap',
    magDefId: 'mag_ak74_30',
    magCount: 3,
    modDefIds: ['mod_red_dot'],
    vestDefId: 'arm_c3_tac',
    helmetDefId: 'hlm_c3_ach',
    rigDefId: 'rig_commando',
    backpackDefId: 'pack_daypack',
    medDefIds: ['med_ifak'],
    guaranteedLootDefIds: ['val_dogtags'],
    xpReward: 85,
    accuracyBonusBp: 200,
  },
  {
    id: 'raider_smg',
    name: 'Raider Breacher',
    archetype: 'raider',
    isBoss: false,
    maxAp: 11,
    visionRange: 10,
    limbsMaxHp: { HEAD: 35, THORAX: 85, ARMS: 70, LEGS: 70 },
    weaponDefId: 'wpn_mp5k',
    ammoDefId: 'ammo_9x19_ap',
    magDefId: 'mag_mp5_24',
    magCount: 3,
    modDefIds: ['mod_compensator'],
    vestDefId: 'arm_c3_tac',
    helmetDefId: 'hlm_c3_ach',
    rigDefId: 'rig_commando',
    backpackDefId: 'pack_daypack',
    medDefIds: ['med_ifak'],
    guaranteedLootDefIds: ['val_dogtags'],
    xpReward: 80,
    accuracyBonusBp: 150,
  },
  {
    id: 'boss_warden_ak74m',
    name: 'Warden Volkov',
    archetype: 'boss',
    isBoss: true,
    maxAp: 12,
    visionRange: 13,
    limbsMaxHp: { HEAD: 45, THORAX: 115, ARMS: 80, LEGS: 80 },
    weaponDefId: 'wpn_ak74m',
    ammoDefId: 'ammo_545_ap',
    magDefId: 'mag_ak74_30',
    magCount: 3,
    modDefIds: ['mod_acog_4x', 'mod_compensator'],
    vestDefId: 'arm_c4_heavy',
    helmetDefId: 'hlm_c4_altyn',
    rigDefId: 'rig_assault',
    backpackDefId: 'pack_raid',
    medDefIds: ['med_ifak', 'med_painkiller'],
    guaranteedLootDefIds: ['val_boss_keycard'],
    xpReward: 180,
    accuracyBonusBp: 500,
  },
  {
    id: 'boss_warden_sr25',
    name: 'Warden Kestrel',
    archetype: 'boss',
    isBoss: true,
    maxAp: 12,
    visionRange: 14,
    limbsMaxHp: { HEAD: 45, THORAX: 110, ARMS: 80, LEGS: 80 },
    weaponDefId: 'wpn_sr25',
    ammoDefId: 'ammo_762_ap',
    magDefId: 'mag_sr25_10',
    magCount: 3,
    modDefIds: ['mod_acog_4x', 'mod_compensator'],
    vestDefId: 'arm_c4_heavy',
    helmetDefId: 'hlm_c4_altyn',
    rigDefId: 'rig_assault',
    backpackDefId: 'pack_raid',
    medDefIds: ['med_ifak', 'med_painkiller'],
    guaranteedLootDefIds: ['val_boss_keycard'],
    xpReward: 190,
    accuracyBonusBp: 600,
  },
];

export const ENEMY_TEMPLATES: Readonly<Record<string, EnemyTemplate>> = Object.freeze(
  ENEMY_TEMPLATE_LIST.reduce<Record<string, EnemyTemplate>>((acc, tpl) => {
    acc[tpl.id] = tpl;
    return acc;
  }, {})
);

export function getEnemyTemplate(id: string): EnemyTemplate | undefined {
  return ENEMY_TEMPLATES[id];
}

export function listEnemyTemplatesByArchetype(archetype: EnemyArchetype): EnemyTemplate[] {
  return ENEMY_TEMPLATE_LIST.filter((tpl) => tpl.archetype === archetype);
}
