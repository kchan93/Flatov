import type { BasisPoints, ItemDefId } from '../types/common';
import type { EnemyArchetype, EnemyTacticalRole, LimbZone } from '../types/unit';

export interface EnemyTemplate {
  id: string;
  name: string;
  archetype: EnemyArchetype;
  tacticalRole?: EnemyTacticalRole;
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
  throwableDefIds?: ItemDefId[];
  guaranteedLootDefIds: ItemDefId[];
  xpReward: number;
  accuracyBonusBp: BasisPoints;
}

export const ENEMY_TEMPLATE_LIST: readonly EnemyTemplate[] = [
  {
    id: 'scav_light',
    name: 'Scav Scout',
    archetype: 'scav',
    tacticalRole: 'standard',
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
    tacticalRole: 'cqb',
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
    id: 'scav_shotgun',
    name: 'Scav Breacher',
    archetype: 'scav',
    tacticalRole: 'cqb',
    isBoss: false,
    maxAp: 7,
    visionRange: 7,
    limbsMaxHp: { HEAD: 30, THORAX: 60, ARMS: 45, LEGS: 45 },
    weaponDefId: 'wpn_m870',
    ammoDefId: 'ammo_12ga_buck',
    magDefId: 'mag_m870_6',
    magCount: 2,
    modDefIds: [],
    vestDefId: null,
    helmetDefId: null,
    rigDefId: 'rig_scav_vest',
    backpackDefId: 'pack_sling',
    medDefIds: [],
    guaranteedLootDefIds: [],
    xpReward: 55,
    accuracyBonusBp: -1000,
  },
  {
    id: 'raider_ar',
    name: 'Raider Rifleman',
    archetype: 'raider',
    tacticalRole: 'standard',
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
    tacticalRole: 'cqb',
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
    id: 'raider_sniper',
    name: 'Raider Marksman',
    archetype: 'raider',
    tacticalRole: 'sniper',
    isBoss: false,
    maxAp: 11,
    visionRange: 13,
    limbsMaxHp: { HEAD: 35, THORAX: 80, ARMS: 65, LEGS: 65 },
    weaponDefId: 'wpn_sr25',
    ammoDefId: 'ammo_762_ap',
    magDefId: 'mag_sr25_10',
    magCount: 3,
    modDefIds: ['mod_acog_4x'],
    vestDefId: 'arm_c3_tac',
    helmetDefId: 'hlm_c3_ach',
    rigDefId: 'rig_commando',
    backpackDefId: 'pack_daypack',
    medDefIds: ['med_ifak'],
    guaranteedLootDefIds: ['val_dogtags'],
    xpReward: 95,
    accuracyBonusBp: 400,
  },
  {
    id: 'raider_shotgun',
    name: 'Raider Heavy CQB',
    archetype: 'raider',
    tacticalRole: 'cqb',
    isBoss: false,
    maxAp: 11,
    visionRange: 9,
    limbsMaxHp: { HEAD: 35, THORAX: 90, ARMS: 75, LEGS: 75 },
    weaponDefId: 'wpn_aa12',
    ammoDefId: 'ammo_12ga_ap20',
    magDefId: 'mag_aa12_12',
    magCount: 3,
    modDefIds: ['mod_choke'],
    vestDefId: 'arm_c3_tac',
    helmetDefId: 'hlm_c3_ach',
    rigDefId: 'rig_commando',
    backpackDefId: 'pack_daypack',
    medDefIds: ['med_ifak'],
    throwableDefIds: ['gren_flash_zarya'],
    guaranteedLootDefIds: ['val_dogtags'],
    xpReward: 95,
    accuracyBonusBp: 150,
  },
  {
    id: 'boss_warden_ak74m',
    name: 'Warden Volkov',
    archetype: 'boss',
    tacticalRole: 'standard',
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
    tacticalRole: 'sniper',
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
  {
    id: 'boss_bunker_juggernaut',
    name: 'Commandant Gromov',
    archetype: 'boss',
    tacticalRole: 'heavy',
    isBoss: true,
    maxAp: 12,
    visionRange: 13,
    limbsMaxHp: { HEAD: 50, THORAX: 130, ARMS: 85, LEGS: 85 },
    weaponDefId: 'wpn_mk14_ebr',
    ammoDefId: 'ammo_762_ap',
    magDefId: 'mag_mk14_20',
    magCount: 3,
    modDefIds: ['mod_red_dot', 'mod_muzzle_brake'],
    vestDefId: 'arm_c4_heavy',
    helmetDefId: 'hlm_c4_altyn',
    rigDefId: 'rig_assault',
    backpackDefId: 'pack_raid',
    medDefIds: ['med_ifak', 'med_painkiller'],
    throwableDefIds: ['gren_frag_rgo'],
    guaranteedLootDefIds: ['val_boss_keycard', 'key_bunker_armory'],
    xpReward: 240,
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
