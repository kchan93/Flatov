import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_INITIAL_RAID_SEED,
  applyRaidResult,
  createInitialCampaign,
  createInitialRaidState,
  getArmorRepairCost,
  getCampaignContracts,
  getClinicHealCost,
  getItemSellPrice,
  getOperatorArmorRepairCost,
  getOperatorEncumbrance,
  getOperatorInsuranceCost,
  getPerkModifiers,
  getReachableTiles,
  getSquadArmorRepairCost,
  getSquadClinicHealCost,
  getSquadInsuranceCost,
  isEmergencyGrantEligible,
  previewMove,
  previewOverwatch,
  previewShot,
  previewThrow,
  sanitizeCustomChunkEntries,
  sanitizeRaidSeed,
  stepCampaign,
  stepRaid,
} from '@flatov/sim';
import type {
  CampaignCommand,
  CampaignState,
  CameraRot,
  Credits,
  CustomChunkEntry,
  EdgeDir,
  EntityId,
  EquipmentSlot,
  FireMode,
  HideoutStationId,
  ItemDefId,
  ItemInstance,
  ItemInstanceId,
  LimbState,
  LimbZone,
  LoadoutBucket,
  ModSlot,
  MovePreview,
  OperatorRosterEntry,
  PerkId,
  RaidCommand,
  RaidState,
  RaidZoneId,
  ShotPreview,
  ThrowPreview,
  Vec2,
  Vec3,
} from '@flatov/sim';
import { AudioSynth } from '../audio/synth';
import { RaidAnimator } from '../engine/animator';
import { normalizeCameraRot, unrotateEdgeDirFromCamera } from '../engine/projection';
import type { FloorViewMode } from '../engine/projection';
import { FlatovRenderer } from '../engine/renderer';
import type {
  OverwatchPreview as RendererOverwatchPreview,
  ReachableTileOverlay,
  RendererViewState,
} from '../engine/renderer';
import { DEFAULT_GAME_SETTINGS } from '../persistence/adapter';
import type { GameSettings, PersistenceAdapter } from '../persistence/adapter';
import { createWebPersistenceAdapter } from '../persistence/webStorage';
import { buildCombatLogEntriesFromEvents } from '../ui/raid/combatLogHelpers';
import type { CombatLogEntry } from '../ui/raid/combatLogHelpers';

export type ScreenState = 'loading' | 'hideout' | 'raid' | 'debrief';

export interface ToastNotice {
  message: string;
  tone: 'amber' | 'crimson' | 'emerald';
}

export interface GameController {
  screen: ScreenState;
  campaign: CampaignState;
  raidState: RaidState | null;
  settings: GameSettings;
  isAnimating: boolean;
  notice: ToastNotice | null;
  emergencyGrantEligible: boolean;
  squadHealCost: Credits;
  squadArmorRepairCost: Credits;
  squadInsuranceCost: Credits;
  getSellPrice: (item: ItemInstance) => Credits;
  getOperatorHealCost: (entry: OperatorRosterEntry) => Credits;
  getArmorItemRepairCost: (item: ItemInstance | null | undefined) => Credits;
  getOperatorRepairCost: (entry: OperatorRosterEntry) => Credits;
  getOperatorInsuranceFee: (entry: OperatorRosterEntry) => Credits;

  // Map container callback ref for FlatovRenderer
  setMapContainerRef: (el: HTMLDivElement | null) => void;

  // Raid UI state
  sprintMode: boolean;
  selectedFireMode: FireMode;
  selectedTargetLimb: LimbZone | null;
  overwatchArmed: boolean;
  shotPreview: ShotPreview | null;
  combatLog: CombatLogEntry[];
  movePreview: MovePreview | null;
  armedThrowItemId: ItemInstanceId | null;
  throwPreview: ThrowPreview | null;
  lootDrawerOpen: boolean;
  activeContainerId: EntityId | null;
  debriefLimbsById: Record<EntityId, Record<LimbZone, LimbState>>;
  debriefXpAfterById: Record<EntityId, number>;

  // Hideout actions
  deployRaid: () => void;
  setRaidSeed: (seed: string) => void;
  setRaidZone: (zoneId: RaidZoneId) => void;
  rerollRaidSeed: () => void;
  autoPackMags: (operatorId?: EntityId) => void;
  unloadMagHideout: (magItemId: ItemInstanceId, operatorId?: EntityId) => void;
  loadMagHideout: (
    magItemId: ItemInstanceId,
    ammoDefId: ItemDefId,
    operatorId?: EntityId,
    count?: number
  ) => void;
  equipItem: (operatorId: EntityId, itemId: ItemInstanceId, slot: EquipmentSlot) => void;
  unequipItem: (operatorId: EntityId, slot: EquipmentSlot) => void;
  moveItemToOperator: (
    operatorId: EntityId,
    itemId: ItemInstanceId,
    bucket: LoadoutBucket,
    quantity?: number
  ) => void;
  moveItemToStash: (operatorId: EntityId, itemId: ItemInstanceId, bucket: LoadoutBucket) => void;
  attachMod: (operatorId: EntityId, modItemId: ItemInstanceId, weaponItemId: ItemInstanceId) => void;
  detachMod: (operatorId: EntityId, slot: ModSlot, weaponItemId: ItemInstanceId) => void;
  buyOffer: (offerId: string, quantity?: number) => void;
  sellItem: (itemId: ItemInstanceId) => void;
  clinicHealOperator: (operatorId: EntityId) => void;
  clinicHealAll: () => void;
  repairArmor: (itemId?: ItemInstanceId, operatorId?: EntityId) => void;
  repairAllArmor: () => void;
  claimContract: (contractId?: string) => void;
  upgradeHideout: (stationId: HideoutStationId, useSalvage?: boolean) => void;
  craftItem: (recipeId: string) => void;
  insureItem: (operatorId: EntityId, slot: EquipmentSlot) => void;
  insureSquad: (operatorId?: EntityId) => void;
  selectPerk: (operatorId: EntityId, perkId: PerkId) => void;
  claimEmergencyGrant: () => void;
  resetCampaign: () => void;
  customChunks: CustomChunkEntry[];
  saveCustomChunk: (entry: CustomChunkEntry) => void;
  deleteCustomChunk: (chunkId: string) => void;
  importCustomChunks: (entries: CustomChunkEntry[]) => void;
  testChunkInRaid: (entry: CustomChunkEntry, zoneId: RaidZoneId) => void;

  // Raid actions
  setFloorMode: (mode: FloorViewMode) => void;
  rotateCamera: (delta: -1 | 1) => void;
  centerCameraOnTile: (pos: Vec3) => void;
  toggleMute: () => void;
  setSfxVolume: (volume: number) => void;
  setAmbientVolume: (volume: number) => void;
  fastForward: () => void;
  selectOperator: (operatorId: EntityId) => void;
  toggleSprint: (sprint: boolean) => void;
  selectFireMode: (mode: FireMode) => void;
  selectTargetLimb: (limb: LimbZone | null) => void;
  toggleOverwatchArmed: () => void;
  setOverwatch: (facing: Vec2) => void;
  armThrowItem: (itemId: ItemInstanceId | null) => void;
  confirmThrow: () => void;
  cancelThrow: () => void;
  reloadTactical: (magItemId?: ItemInstanceId) => void;
  reloadFastDrop: (magItemId?: ItemInstanceId) => void;
  packMag: (magItemId: ItemInstanceId, ammoDefId?: ItemDefId) => void;
  unloadMagRaid: (magItemId: ItemInstanceId) => void;
  endRaidEarly: (outcome: 'extract' | 'mia') => void;
  toggleDoor: (pos: Vec3, dir: EdgeDir) => void;
  breachDoor: (pos: Vec3, dir: EdgeDir) => void;
  unlockDoor: (pos: Vec3, dir: EdgeDir) => void;
  searchContainer: (containerId: EntityId) => void;
  activatePowerSwitch: () => void;
  useMed: (medItemId: ItemInstanceId, targetLimb?: LimbZone) => void;
  confirmShot: () => void;
  cancelShot: () => void;
  setLootDrawerOpen: (open: boolean) => void;
  setActiveContainerId: (containerId: EntityId | null) => void;
  takeItem: (
    containerId: EntityId,
    itemId: ItemInstanceId,
    destination?: 'backpack' | 'rig'
  ) => void;
  equipRaidItem: (
    slot: EquipmentSlot,
    itemId: ItemInstanceId,
    source: 'container' | 'backpack',
    containerId?: EntityId
  ) => void;
  transferRaidItem: (itemId: ItemInstanceId, to: 'rig' | 'backpack') => void;
  reassignCarrier: (itemId: ItemInstanceId, newCarrierOperatorId: EntityId) => void;
  dropItem: (itemId: ItemInstanceId) => void;
  endTurn: () => void;
  dismissNotice: () => void;

  // Debrief actions
  returnToHideout: () => void;
  replaySeed: (seed: string) => void;
}

function sameVec3(a: Vec3 | null, b: Vec3 | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function edgeDirDelta(dir: EdgeDir): { dx: number; dy: number } {
  switch (dir) {
    case 'N':
      return { dx: 0, dy: -1 };
    case 'E':
      return { dx: 1, dy: 0 };
    case 'S':
      return { dx: 0, dy: 1 };
    case 'W':
      return { dx: -1, dy: 0 };
  }
}

function buildOccupiedKeysExcluding(state: RaidState, excludedId: EntityId): Set<string> {
  const keys = new Set<string>();
  for (const op of state.operators) {
    if (op.status === 'ACTIVE' && op.id !== excludedId) {
      keys.add(`${op.pos.x},${op.pos.y},${op.pos.z}`);
    }
  }
  for (const enemy of state.enemies) {
    if (enemy.status === 'ACTIVE' && enemy.id !== excludedId) {
      keys.add(`${enemy.pos.x},${enemy.pos.y},${enemy.pos.z}`);
    }
  }
  return keys;
}

export function useGameController(): GameController {
  const [screen, setScreen] = useState<ScreenState>('loading');
  const [campaign, setCampaign] = useState<CampaignState>(() => createInitialCampaign(DEFAULT_INITIAL_RAID_SEED));
  const [raidState, setRaidState] = useState<RaidState | null>(null);
  const [settings, setSettings] = useState<GameSettings>({ ...DEFAULT_GAME_SETTINGS });
  const [customChunks, setCustomChunks] = useState<CustomChunkEntry[]>([]);
  const [isAnimating, setIsAnimating] = useState(false);
  const [notice, setNotice] = useState<ToastNotice | null>(null);
  const [mapContainerEl, setMapContainerEl] = useState<HTMLDivElement | null>(null);

  // Raid tactical UI state
  const [sprintMode, setSprintMode] = useState(false);
  const [selectedFireMode, setSelectedFireMode] = useState<FireMode>('SNAP');
  const [selectedTargetLimb, setSelectedTargetLimb] = useState<LimbZone | null>(null);
  const [overwatchArmed, setOverwatchArmed] = useState(false);
  const [armedThrowItemId, setArmedThrowItemId] = useState<ItemInstanceId | null>(null);
  const [throwTargetTile, setThrowTargetTile] = useState<Vec3 | null>(null);
  const [hoveredTile, setHoveredTile] = useState<Vec3 | null>(null);
  const [previewTargetTile, setPreviewTargetTile] = useState<Vec3 | null>(null);
  const [targetEnemyId, setTargetEnemyId] = useState<EntityId | null>(null);
  const [lootDrawerOpen, setLootDrawerOpen] = useState(false);
  const [activeContainerId, setActiveContainerId] = useState<EntityId | null>(null);
  const [combatLog, setCombatLog] = useState<CombatLogEntry[]>([]);

  const persistenceRef = useRef<PersistenceAdapter | null>(null);
  const audioRef = useRef<AudioSynth | null>(null);
  const rendererRef = useRef<FlatovRenderer | null>(null);
  const animatorRef = useRef<RaidAnimator | null>(null);
  const cameraFocusRef = useRef<Vec3>({ x: 20, y: 20, z: 0 });
  const pendingDebriefRef = useRef(false);
  const spaceEndTurnArmedRef = useRef(false);
  const noticeTimerRef = useRef<number | null>(null);
  const combatLogSeqRef = useRef(1);

  const campaignRef = useRef<CampaignState>(campaign);
  const raidStateRef = useRef<RaidState | null>(raidState);
  const settingsRef = useRef<GameSettings>(settings);
  const customChunksRef = useRef<CustomChunkEntry[]>(customChunks);
  const screenRef = useRef<ScreenState>(screen);
  const isAnimatingRef = useRef<boolean>(isAnimating);
  const sprintModeRef = useRef<boolean>(sprintMode);
  const selectedFireModeRef = useRef<FireMode>(selectedFireMode);
  const selectedTargetLimbRef = useRef<LimbZone | null>(selectedTargetLimb);
  const overwatchArmedRef = useRef<boolean>(overwatchArmed);
  const armedThrowItemIdRef = useRef<ItemInstanceId | null>(armedThrowItemId);
  const throwTargetTileRef = useRef<Vec3 | null>(throwTargetTile);
  const previewTargetTileRef = useRef<Vec3 | null>(previewTargetTile);
  const targetEnemyIdRef = useRef<EntityId | null>(targetEnemyId);
  const lootDrawerOpenRef = useRef<boolean>(lootDrawerOpen);

  campaignRef.current = campaign;
  raidStateRef.current = raidState;
  settingsRef.current = settings;
  customChunksRef.current = customChunks;
  screenRef.current = screen;
  isAnimatingRef.current = isAnimating;
  sprintModeRef.current = sprintMode;
  selectedFireModeRef.current = selectedFireMode;
  selectedTargetLimbRef.current = selectedTargetLimb;
  overwatchArmedRef.current = overwatchArmed;
  armedThrowItemIdRef.current = armedThrowItemId;
  throwTargetTileRef.current = throwTargetTile;
  previewTargetTileRef.current = previewTargetTile;
  targetEnemyIdRef.current = targetEnemyId;
  lootDrawerOpenRef.current = lootDrawerOpen;

  const getPersistence = useCallback((): PersistenceAdapter => {
    if (!persistenceRef.current) {
      persistenceRef.current = createWebPersistenceAdapter();
    }
    return persistenceRef.current;
  }, []);

  const getAudio = useCallback((): AudioSynth => {
    if (!audioRef.current) {
      audioRef.current = new AudioSynth();
    }
    return audioRef.current;
  }, []);

  const showNotice = useCallback((message: string, tone: ToastNotice['tone'] = 'amber') => {
    setNotice({ message, tone });
    if (noticeTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(noticeTimerRef.current);
    }
    if (typeof window !== 'undefined') {
      noticeTimerRef.current = window.setTimeout(() => {
        setNotice(null);
        noticeTimerRef.current = null;
      }, 3600);
    }
  }, []);

  const dismissNotice = useCallback(() => {
    if (noticeTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setNotice(null);
  }, []);

  const unlockAudioGesture = useCallback(() => {
    getAudio().unlock();
  }, [getAudio]);

  const clearPreviews = useCallback(() => {
    setPreviewTargetTile(null);
    setTargetEnemyId(null);
    setSelectedTargetLimb(null);
    setOverwatchArmed(false);
    setArmedThrowItemId(null);
    setThrowTargetTile(null);
    spaceEndTurnArmedRef.current = false;
  }, []);

  useEffect(() => {
    setSelectedTargetLimb(null);
  }, [targetEnemyId]);

  const setMapContainerRef = useCallback((el: HTMLDivElement | null) => {
    setMapContainerEl(el);
  }, []);

  // Load persisted Ironman state on mount
  useEffect(() => {
    let cancelled = false;
    const persistence = getPersistence();
    const audio = getAudio();

    const boot = async (): Promise<void> => {
      const [loadedSettings, loadedCampaign, loadedRaid, loadedCustomChunks] = await Promise.all([
        persistence.loadSettings(),
        persistence.loadCampaign(),
        persistence.loadActiveRaid(),
        persistence.loadCustomChunks(),
      ]);
      if (cancelled) {
        return;
      }

      audio.setMuted(loadedSettings.muted);
      audio.setSfxVolume(loadedSettings.sfxVolume);
      audio.setAmbientVolume(loadedSettings.ambientVolume);
      setSettings(loadedSettings);
      customChunksRef.current = loadedCustomChunks;
      setCustomChunks(loadedCustomChunks);

      const effectiveCampaign = loadedCampaign ?? createInitialCampaign(DEFAULT_INITIAL_RAID_SEED);
      setCampaign(effectiveCampaign);
      if (!loadedCampaign) {
        void persistence.saveCampaign(effectiveCampaign);
      }

      if (loadedRaid) {
        setRaidState(loadedRaid);
        const focusOp =
          loadedRaid.operators.find((op) => op.id === loadedRaid.activeOperatorId) ??
          loadedRaid.operators[0];
        if (focusOp) {
          cameraFocusRef.current = { ...focusOp.pos };
        }
        if (loadedRaid.raidOver && loadedRaid.summary) {
          setScreen('debrief');
        } else {
          setScreen('raid');
        }
      } else {
        setScreen('hideout');
      }
    };

    void boot();

    return () => {
      cancelled = true;
      audio.setAmbientZone(null);
      if (noticeTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, [getAudio, getPersistence]);

  // Global first-gesture audio unlock
  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const handler = () => unlockAudioGesture();
    window.addEventListener('pointerdown', handler, { passive: true, once: true });
    window.addEventListener('keydown', handler, { passive: true, once: true });
    return () => {
      window.removeEventListener('pointerdown', handler);
      window.removeEventListener('keydown', handler);
    };
  }, [unlockAudioGesture]);

  // Sync procedural ambient bed with active raid zone
  useEffect(() => {
    const audio = getAudio();
    if (screen === 'raid' && raidState && !raidState.raidOver) {
      audio.setAmbientZone(raidState.zoneId ?? 'depot');
    } else {
      audio.setAmbientZone(null);
    }
  }, [getAudio, raidState, screen]);

  // Commit campaign command + atomic Ironman save
  const dispatchCampaign = useCallback(
    (cmd: CampaignCommand): boolean => {
      unlockAudioGesture();
      const result = stepCampaign(campaignRef.current, cmd);
      if (!result.ok) {
        showNotice(result.error ?? 'Campaign action rejected.', 'crimson');
        return false;
      }
      campaignRef.current = result.nextState;
      setCampaign(result.nextState);
      getAudio().uiClick();
      void getPersistence().saveCampaign(result.nextState);
      return true;
    },
    [getAudio, getPersistence, showNotice, unlockAudioGesture]
  );

  // Commit raid command + atomic Ironman save BEFORE animation finishes
  const dispatchRaid = useCallback(
    (cmd: RaidCommand, allowWhileAnimating = false): boolean => {
      unlockAudioGesture();
      const current = raidStateRef.current;
      if (!current) {
        return false;
      }
      if (!allowWhileAnimating && isAnimatingRef.current) {
        return false;
      }
      if (current.raidOver || current.phase === 'RAID_OVER') {
        return false;
      }

      const result = stepRaid(current, cmd);
      if (!result.ok) {
        showNotice(result.error ?? 'Action unavailable.', 'crimson');
        return false;
      }

      spaceEndTurnArmedRef.current = false;
      raidStateRef.current = result.nextState;
      setRaidState(result.nextState);

      if (result.events.length > 0) {
        const built = buildCombatLogEntriesFromEvents(
          result.events,
          current,
          result.nextState,
          combatLogSeqRef.current
        );
        if (built.entries.length > 0) {
          combatLogSeqRef.current = built.nextSeq;
          setCombatLog((prev) => [...built.entries.slice().reverse(), ...prev].slice(0, 60));
        }
      }

      // Ironman atomic auto-save immediately upon commit
      void getPersistence().saveActiveRaid(result.nextState);

      if (result.nextState.raidOver && result.nextState.summary) {
        pendingDebriefRef.current = true;
      }

      const animator = animatorRef.current;
      if (animator && result.events.length > 0) {
        animator.enqueue(result.events);
        // Handle headless fallback where enqueue drains synchronously
        if (pendingDebriefRef.current && !animator.isBusy()) {
          pendingDebriefRef.current = false;
          setScreen('debrief');
        }
      } else if (pendingDebriefRef.current) {
        pendingDebriefRef.current = false;
        setScreen('debrief');
      }

      return true;
    },
    [getPersistence, showNotice, unlockAudioGesture]
  );

  const fastForward = useCallback(() => {
    animatorRef.current?.fastForward();
    if (pendingDebriefRef.current && raidStateRef.current?.raidOver && raidStateRef.current.summary) {
      pendingDebriefRef.current = false;
      setScreen('debrief');
    }
  }, []);

  const updateSettings = useCallback(
    (updater: (prev: GameSettings) => GameSettings) => {
      const next = updater(settingsRef.current);
      settingsRef.current = next;
      setSettings(next);
      const audio = getAudio();
      audio.setMuted(next.muted);
      audio.setSfxVolume(next.sfxVolume);
      audio.setAmbientVolume(next.ambientVolume);
      void getPersistence().saveSettings(next);
    },
    [getAudio, getPersistence]
  );

  const setFloorMode = useCallback(
    (mode: FloorViewMode) => {
      unlockAudioGesture();
      getAudio().uiClick();
      updateSettings((prev) => ({ ...prev, floorMode: mode }));
    },
    [getAudio, unlockAudioGesture, updateSettings]
  );

  const rotateCamera = useCallback(
    (delta: -1 | 1) => {
      unlockAudioGesture();
      getAudio().uiClick();
      updateSettings((prev) => ({
        ...prev,
        cameraRot: normalizeCameraRot(prev.cameraRot + delta) as CameraRot,
      }));
    },
    [getAudio, unlockAudioGesture, updateSettings]
  );

  const centerCameraOnTile = useCallback((pos: Vec3) => {
    cameraFocusRef.current = { ...pos };
    rendererRef.current?.centerOn(pos);
  }, []);

  const toggleMute = useCallback(() => {
    unlockAudioGesture();
    updateSettings((prev) => ({ ...prev, muted: !prev.muted }));
  }, [unlockAudioGesture, updateSettings]);

  const setSfxVolume = useCallback(
    (volume: number) => {
      unlockAudioGesture();
      const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.8));
      updateSettings((prev) => ({ ...prev, sfxVolume: clamped, muted: clamped === 0 ? prev.muted : false }));
    },
    [unlockAudioGesture, updateSettings]
  );

  const setAmbientVolume = useCallback(
    (volume: number) => {
      unlockAudioGesture();
      const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.35));
      updateSettings((prev) => ({ ...prev, ambientVolume: clamped }));
    },
    [unlockAudioGesture, updateSettings]
  );

  const selectOperator = useCallback(
    (operatorId: EntityId) => {
      const current = raidStateRef.current;
      if (!current || isAnimatingRef.current) {
        return;
      }
      const target = current.operators.find((op) => op.id === operatorId);
      if (!target) {
        return;
      }
      clearPreviews();
      cameraFocusRef.current = { ...target.pos };
      if (target.status === 'ACTIVE') {
        dispatchRaid({ type: 'SELECT_OPERATOR', operatorId });
        rendererRef.current?.centerOn(target.pos);
      } else {
        rendererRef.current?.centerOn(target.pos);
      }
    },
    [clearPreviews, dispatchRaid]
  );

  const activeOperator = useMemo(() => {
    if (!raidState) return null;
    return (
      raidState.operators.find((op) => op.id === raidState.activeOperatorId) ??
      raidState.operators.find((op) => op.status === 'ACTIVE') ??
      raidState.operators[0] ??
      null
    );
  }, [raidState]);

  // Derived previews and reachable tile overlays
  const reachableTiles = useMemo<ReachableTileOverlay[]>(() => {
    if (
      !raidState ||
      !activeOperator ||
      activeOperator.status !== 'ACTIVE' ||
      raidState.phase !== 'PLAYER_TURN' ||
      isAnimating
    ) {
      return [];
    }
    const enc = getOperatorEncumbrance(activeOperator, raidState.squadLoot);
    const occupiedKeys = buildOccupiedKeysExcluding(raidState, activeOperator.id);
    const tiles = getReachableTiles(raidState.map, activeOperator.pos, activeOperator.ap, {
      sprint: sprintMode,
      overweight: enc.tier === 'OVERWEIGHT',
      fracturedLegs: activeOperator.limbs.LEGS.fractured,
      blackedLegs: activeOperator.limbs.LEGS.blacked,
      analgesiaActive: activeOperator.analgesiaTurns > 0,
      walkApDiscount: getPerkModifiers(activeOperator.perks).walkApDiscount,
      occupiedKeys,
    });
    return tiles.map((tile) => ({ pos: tile.pos, apCost: tile.apCost }));
  }, [activeOperator, isAnimating, raidState, sprintMode]);

  const movePreview = useMemo<MovePreview | null>(() => {
    if (
      !raidState ||
      !activeOperator ||
      activeOperator.status !== 'ACTIVE' ||
      targetEnemyId !== null ||
      overwatchArmed ||
      armedThrowItemId !== null
    ) {
      return null;
    }
    const dest = previewTargetTile ?? hoveredTile;
    if (!dest || sameVec3(dest, activeOperator.pos)) {
      return null;
    }
    return previewMove(raidState, activeOperator.id, dest, sprintMode);
  }, [
    activeOperator,
    armedThrowItemId,
    hoveredTile,
    overwatchArmed,
    previewTargetTile,
    raidState,
    sprintMode,
    targetEnemyId,
  ]);

  const throwPreview = useMemo<ThrowPreview | null>(() => {
    if (
      !raidState ||
      !activeOperator ||
      activeOperator.status !== 'ACTIVE' ||
      !armedThrowItemId
    ) {
      return null;
    }
    const target = throwTargetTile ?? hoveredTile;
    if (!target) {
      return null;
    }
    return previewThrow(raidState, activeOperator.id, armedThrowItemId, target);
  }, [activeOperator, armedThrowItemId, hoveredTile, raidState, throwTargetTile]);

  const shotPreview = useMemo<ShotPreview | null>(() => {
    if (
      !raidState ||
      !activeOperator ||
      activeOperator.status !== 'ACTIVE' ||
      !targetEnemyId
    ) {
      return null;
    }
    return previewShot(
      raidState,
      activeOperator.id,
      targetEnemyId,
      selectedFireMode,
      selectedTargetLimb ?? undefined
    );
  }, [activeOperator, raidState, selectedFireMode, selectedTargetLimb, targetEnemyId]);

  const overwatchPreview = useMemo<RendererOverwatchPreview | null>(() => {
    if (
      !raidState ||
      !activeOperator ||
      activeOperator.status !== 'ACTIVE' ||
      !overwatchArmed
    ) {
      return null;
    }
    const facing: Vec2 = hoveredTile && !sameVec3(hoveredTile, activeOperator.pos)
      ? {
          x: hoveredTile.x - activeOperator.pos.x,
          y: hoveredTile.y - activeOperator.pos.y,
        }
      : activeOperator.facing;
    if (facing.x === 0 && facing.y === 0) {
      return null;
    }
    const result = previewOverwatch(raidState, activeOperator.id, facing);
    if (!result.ok) {
      return null;
    }
    return {
      origin: activeOperator.pos,
      facing,
      tiles: result.coveredTiles,
    };
  }, [activeOperator, hoveredTile, overwatchArmed, raidState]);

  // Renderer tap / hover callbacks (kept fresh via refs)
  const handleUnitTap = useCallback(
    (unitId: string) => {
      unlockAudioGesture();
      const current = raidStateRef.current;
      if (!current || isAnimatingRef.current || current.raidOver) {
        return;
      }

      const clickedOp = current.operators.find((op) => op.id === unitId);
      if (clickedOp) {
        selectOperator(clickedOp.id);
        return;
      }

      const clickedEnemy = current.enemies.find(
        (enemy) => enemy.id === unitId && enemy.status === 'ACTIVE'
      );
      if (!clickedEnemy) {
        return;
      }

      const activeOp = current.operators.find(
        (op) => op.id === current.activeOperatorId && op.status === 'ACTIVE'
      );
      if (!activeOp) {
        return;
      }

      setOverwatchArmed(false);
      setPreviewTargetTile(null);
      setTargetEnemyId(clickedEnemy.id);
      getAudio().uiClick();
    },
    [getAudio, selectOperator, unlockAudioGesture]
  );

  const handleTileTap = useCallback(
    (pos: Vec3) => {
      unlockAudioGesture();
      const current = raidStateRef.current;
      if (!current || isAnimatingRef.current || current.raidOver) {
        return;
      }

      const activeOp = current.operators.find(
        (op) => op.id === current.activeOperatorId && op.status === 'ACTIVE'
      );
      if (!activeOp) {
        return;
      }

      // If throw mode is armed, tap once to lock target AoE, tap again to throw
      if (armedThrowItemIdRef.current) {
        const itemId = armedThrowItemIdRef.current;
        const preview = previewThrow(current, activeOp.id, itemId, pos);
        if (!preview.ok) {
          showNotice(preview.error ?? 'Cannot throw grenade there.', 'amber');
          return;
        }
        if (sameVec3(throwTargetTileRef.current, pos)) {
          const ok = dispatchRaid({
            type: 'THROW_GRENADE',
            unitId: activeOp.id,
            itemId,
            targetPos: pos,
          });
          if (ok) {
            setArmedThrowItemId(null);
            setThrowTargetTile(null);
          }
          return;
        }
        setThrowTargetTile(pos);
        getAudio().uiClick();
        return;
      }

      // If overwatch mode is armed, tapping a tile sets overwatch facing along that vector
      if (overwatchArmedRef.current) {
        const dx = pos.x - activeOp.pos.x;
        const dy = pos.y - activeOp.pos.y;
        if (dx !== 0 || dy !== 0) {
          const ok = dispatchRaid({
            type: 'SET_OVERWATCH',
            unitId: activeOp.id,
            facing: { x: dx, y: dy },
          });
          if (ok) {
            setOverwatchArmed(false);
          }
        }
        return;
      }

      // Clear shot target when tapping open terrain
      if (targetEnemyIdRef.current !== null) {
        setTargetEnemyId(null);
      }

      // If tapping a tile containing a container that is adjacent, focus/open LootDrawer
      const containerAtTile = current.containers.find((c) => sameVec3(c.pos, pos));
      if (
        containerAtTile &&
        containerAtTile.pos.z === activeOp.pos.z &&
        Math.abs(containerAtTile.pos.x - activeOp.pos.x) <= 1 &&
        Math.abs(containerAtTile.pos.y - activeOp.pos.y) <= 1
      ) {
        setActiveContainerId(containerAtTile.id);
        setLootDrawerOpen(true);
        getAudio().uiClick();
        return;
      }

      // If tapping own tile, clear preview
      if (sameVec3(pos, activeOp.pos)) {
        setPreviewTargetTile(null);
        return;
      }

      // Tap-to-preview, tap-again-to-confirm MOVE
      if (sameVec3(previewTargetTileRef.current, pos)) {
        const preview = previewMove(current, activeOp.id, pos, sprintModeRef.current);
        if (!preview.ok) {
          showNotice(preview.error ?? 'Cannot move there.', 'crimson');
          return;
        }
        const ok = dispatchRaid({
          type: 'MOVE',
          unitId: activeOp.id,
          path: preview.path,
          sprint: sprintModeRef.current,
        });
        if (ok) {
          setPreviewTargetTile(null);
          cameraFocusRef.current = { ...pos };
          const landedContainer = raidStateRef.current?.containers.find((c) =>
            sameVec3(c.pos, pos)
          );
          if (landedContainer) {
            setActiveContainerId(landedContainer.id);
          }
        }
        return;
      }

      const nextPreview = previewMove(current, activeOp.id, pos, sprintModeRef.current);
      if (!nextPreview.ok) {
        if (nextPreview.path.length > 0 && nextPreview.apCost > 0 && nextPreview.remainingAp < 0) {
          showNotice(
            `Need ${nextPreview.apCost} AP to move there (have ${activeOp.ap} AP).`,
            'amber'
          );
        } else {
          showNotice(nextPreview.error ?? 'Tile unreachable.', 'amber');
        }
        return;
      }
      setPreviewTargetTile(pos);
      getAudio().uiClick();
    },
    [dispatchRaid, getAudio, showNotice, unlockAudioGesture]
  );

  // Initialize & tear down PixiJS renderer + RaidAnimator (StrictMode safe)
  useEffect(() => {
    if (screen !== 'raid' || !mapContainerEl) {
      return undefined;
    }

    let cancelled = false;
    const renderer = new FlatovRenderer({
      onTileTap: (pos) => handleTileTap(pos),
      onTileHover: (pos) => setHoveredTile(pos),
      onUnitTap: (unitId) => handleUnitTap(unitId),
    });
    const animator = new RaidAnimator({
      audio: getAudio(),
      onBusyChange: (busy) => {
        setIsAnimating(busy);
        if (!busy && pendingDebriefRef.current && raidStateRef.current?.raidOver && raidStateRef.current.summary) {
          pendingDebriefRef.current = false;
          setScreen('debrief');
        }
      },
    });

    rendererRef.current = renderer;
    animatorRef.current = animator;

    const mount = async (): Promise<void> => {
      await renderer.init(mapContainerEl);
      if (cancelled) {
        renderer.dispose();
        animator.dispose();
        return;
      }
      animator.setAnchors(renderer.getAnimatorAnchors());

      const currentRaid = raidStateRef.current;
      if (currentRaid) {
        const view: RendererViewState = {
          floorMode: settingsRef.current.floorMode,
          cameraRot: settingsRef.current.cameraRot,
          selectedOperatorId: currentRaid.activeOperatorId,
          hoveredTile: null,
          movePreview: null,
          shotPreview: null,
          targetEnemyId: null,
          overwatchPreview: null,
          reachableTiles: [],
          throwPreview: null,
        };
        renderer.renderState(currentRaid, view);
        const focusOp =
          currentRaid.operators.find((op) => op.id === currentRaid.activeOperatorId) ??
          currentRaid.operators[0];
        if (focusOp) {
          cameraFocusRef.current = { ...focusOp.pos };
          renderer.centerOn(focusOp.pos);
        }
      }
    };

    void mount();

    return () => {
      cancelled = true;
      animator.dispose();
      renderer.dispose();
      if (animatorRef.current === animator) {
        animatorRef.current = null;
      }
      if (rendererRef.current === renderer) {
        rendererRef.current = null;
      }
    };
  }, [getAudio, handleTileTap, handleUnitTap, mapContainerEl, screen]);

  // Re-render PixiJS scene whenever canonical state or tactical preview state updates
  useEffect(() => {
    const renderer = rendererRef.current;
    if (screen !== 'raid' || !renderer || !raidState) {
      return;
    }
    const view: RendererViewState = {
      floorMode: settings.floorMode,
      cameraRot: settings.cameraRot,
      selectedOperatorId: activeOperator?.id ?? raidState.activeOperatorId,
      hoveredTile,
      movePreview,
      shotPreview,
      targetEnemyId,
      overwatchPreview,
      reachableTiles,
      throwPreview,
    };
    renderer.renderState(raidState, view);
    animatorRef.current?.setAnchors(renderer.getAnimatorAnchors());
  }, [
    activeOperator?.id,
    hoveredTile,
    movePreview,
    overwatchPreview,
    raidState,
    reachableTiles,
    screen,
    settings.cameraRot,
    settings.floorMode,
    shotPreview,
    targetEnemyId,
    throwPreview,
  ]);

  // Action wrappers
  const deployRaid = useCallback(() => {
    unlockAudioGesture();
    const currentCampaign = campaignRef.current;
    const targetZone = currentCampaign.selectedZoneId ?? 'depot';
    const board = getCampaignContracts(currentCampaign);
    const chosenContract =
      board.find(
        (c) =>
          c.active &&
          !c.claimed &&
          !c.completed &&
          (c.objectiveKind ?? 'recover_item') === 'recover_item' &&
          c.zoneId === targetZone
      ) ??
      board.find((c) => c.active && !c.claimed && !c.completed) ??
      (currentCampaign.contract.active && !currentCampaign.contract.claimed
        ? currentCampaign.contract
        : undefined);
    const activeContract = chosenContract
      ? {
          kind: chosenContract.objectiveKind ?? ('recover_item' as const),
          targetItemDefId: chosenContract.targetItemDefId,
          targetCount: chosenContract.targetCount,
          zoneId: chosenContract.zoneId,
        }
      : undefined;
    const nextRaid = createInitialRaidState(
      currentCampaign,
      currentCampaign.raidSeed,
      {
        reloadMode: 'magazines',
        zoneId: targetZone,
        ...(activeContract ? { contractObjective: activeContract } : {}),
      },
      { customChunks: customChunksRef.current }
    );
    pendingDebriefRef.current = false;
    clearPreviews();
    setCombatLog([]);
    combatLogSeqRef.current = 1;
    setLootDrawerOpen(false);
    setActiveContainerId(null);
    setSprintMode(false);
    setSelectedFireMode('SNAP');

    raidStateRef.current = nextRaid;
    setRaidState(nextRaid);
    const focusOp =
      nextRaid.operators.find((op) => op.id === nextRaid.activeOperatorId) ??
      nextRaid.operators[0];
    if (focusOp) {
      cameraFocusRef.current = { ...focusOp.pos };
    }
    void getPersistence().saveActiveRaid(nextRaid);
    getAudio().uiClick();
    setScreen('raid');
  }, [clearPreviews, getAudio, getPersistence, unlockAudioGesture]);

  const saveCustomChunk = useCallback(
    (entry: CustomChunkEntry) => {
      const next = sanitizeCustomChunkEntries([
        entry,
        ...customChunksRef.current.filter((c) => c.chunk.id !== entry.chunk.id),
      ]);
      customChunksRef.current = next;
      setCustomChunks(next);
      void getPersistence().saveCustomChunks(next);
      getAudio().uiClick();
      showNotice(`Saved chunk "${entry.chunk.name}".`, 'emerald');
    },
    [getAudio, getPersistence, showNotice]
  );

  const deleteCustomChunk = useCallback(
    (chunkId: string) => {
      const next = customChunksRef.current.filter((c) => c.chunk.id !== chunkId);
      customChunksRef.current = next;
      setCustomChunks(next);
      void getPersistence().saveCustomChunks(next);
      getAudio().uiClick();
      showNotice(`Removed custom chunk "${chunkId}".`, 'amber');
    },
    [getAudio, getPersistence, showNotice]
  );

  const importCustomChunks = useCallback(
    (entries: CustomChunkEntry[]) => {
      const sanitizedIncoming = sanitizeCustomChunkEntries(entries);
      if (sanitizedIncoming.length === 0) {
        showNotice('No valid chunks found to import.', 'crimson');
        return;
      }
      const incomingIds = new Set(sanitizedIncoming.map((e) => e.chunk.id));
      const next = [
        ...sanitizedIncoming,
        ...customChunksRef.current.filter((c) => !incomingIds.has(c.chunk.id)),
      ];
      customChunksRef.current = next;
      setCustomChunks(next);
      void getPersistence().saveCustomChunks(next);
      getAudio().uiClick();
      showNotice(`Imported ${sanitizedIncoming.length} chunk(s).`, 'emerald');
    },
    [getAudio, getPersistence, showNotice]
  );

  const testChunkInRaid = useCallback(
    (entry: CustomChunkEntry, zoneId: RaidZoneId) => {
      unlockAudioGesture();
      const nextChunks = sanitizeCustomChunkEntries([
        { ...entry, enabled: true, zones: entry.zones.includes(zoneId) ? entry.zones : [...entry.zones, zoneId] },
        ...customChunksRef.current.filter((c) => c.chunk.id !== entry.chunk.id),
      ]);
      customChunksRef.current = nextChunks;
      setCustomChunks(nextChunks);
      void getPersistence().saveCustomChunks(nextChunks);

      let currentCampaign = campaignRef.current;
      if (currentCampaign.selectedZoneId !== zoneId) {
        const res = stepCampaign(currentCampaign, { type: 'SET_RAID_ZONE', zoneId });
        if (res.ok) {
          currentCampaign = res.nextState;
          campaignRef.current = currentCampaign;
          setCampaign(currentCampaign);
          void getPersistence().saveCampaign(currentCampaign);
        }
      }

      try {
        const nextRaid = createInitialRaidState(
          currentCampaign,
          currentCampaign.raidSeed,
          { reloadMode: 'magazines', zoneId },
          { customChunks: nextChunks, forceIncludeChunkId: entry.chunk.id }
        );
        pendingDebriefRef.current = false;
        clearPreviews();
        setCombatLog([]);
        combatLogSeqRef.current = 1;
        setLootDrawerOpen(false);
        setActiveContainerId(null);
        setSprintMode(false);
        setSelectedFireMode('SNAP');

        raidStateRef.current = nextRaid;
        setRaidState(nextRaid);
        const focusOp =
          nextRaid.operators.find((op) => op.id === nextRaid.activeOperatorId) ??
          nextRaid.operators[0];
        if (focusOp) {
          cameraFocusRef.current = { ...focusOp.pos };
        }
        void getPersistence().saveActiveRaid(nextRaid);
        getAudio().uiClick();
        setScreen('raid');
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'Failed to generate test raid with this chunk.', 'crimson');
      }
    },
    [clearPreviews, getAudio, getPersistence, showNotice, unlockAudioGesture]
  );

  const setRaidSeed = useCallback(
    (seed: string) => {
      dispatchCampaign({ type: 'SET_RAID_SEED', seed: sanitizeRaidSeed(seed) || seed.toUpperCase() });
    },
    [dispatchCampaign]
  );

  const setRaidZone = useCallback(
    (zoneId: RaidZoneId) => {
      dispatchCampaign({ type: 'SET_RAID_ZONE', zoneId });
    },
    [dispatchCampaign]
  );

  const rerollRaidSeed = useCallback(() => {
    dispatchCampaign({ type: 'REFRESH_RAID_SEED' });
  }, [dispatchCampaign]);

  const autoPackMags = useCallback(
    (operatorId?: EntityId) => {
      dispatchCampaign({ type: 'AUTO_PACK_MAGS', operatorId });
    },
    [dispatchCampaign]
  );

  const unloadMagHideout = useCallback(
    (magItemId: ItemInstanceId, operatorId?: EntityId) => {
      dispatchCampaign({ type: 'UNLOAD_MAG', magItemId, operatorId });
    },
    [dispatchCampaign]
  );

  const loadMagHideout = useCallback(
    (magItemId: ItemInstanceId, ammoDefId: ItemDefId, operatorId?: EntityId, count?: number) => {
      dispatchCampaign({ type: 'LOAD_MAG', magItemId, ammoDefId, operatorId, count });
    },
    [dispatchCampaign]
  );

  const equipItem = useCallback(
    (operatorId: EntityId, itemId: ItemInstanceId, slot: EquipmentSlot) => {
      dispatchCampaign({ type: 'EQUIP_ITEM', operatorId, itemId, slot });
    },
    [dispatchCampaign]
  );

  const unequipItem = useCallback(
    (operatorId: EntityId, slot: EquipmentSlot) => {
      dispatchCampaign({ type: 'UNEQUIP_ITEM', operatorId, slot });
    },
    [dispatchCampaign]
  );

  const moveItemToOperator = useCallback(
    (operatorId: EntityId, itemId: ItemInstanceId, bucket: LoadoutBucket, quantity?: number) => {
      dispatchCampaign({ type: 'MOVE_ITEM_TO_OPERATOR', operatorId, itemId, bucket, quantity });
    },
    [dispatchCampaign]
  );

  const moveItemToStash = useCallback(
    (operatorId: EntityId, itemId: ItemInstanceId, bucket: LoadoutBucket) => {
      dispatchCampaign({ type: 'MOVE_ITEM_TO_STASH', operatorId, itemId, bucket });
    },
    [dispatchCampaign]
  );

  const attachMod = useCallback(
    (operatorId: EntityId, modItemId: ItemInstanceId, weaponItemId: ItemInstanceId) => {
      dispatchCampaign({ type: 'ATTACH_MOD', operatorId, modItemId, weaponItemId });
    },
    [dispatchCampaign]
  );

  const detachMod = useCallback(
    (operatorId: EntityId, slot: ModSlot, weaponItemId: ItemInstanceId) => {
      dispatchCampaign({ type: 'DETACH_MOD', operatorId, slot, weaponItemId });
    },
    [dispatchCampaign]
  );

  const buyOffer = useCallback(
    (offerId: string, quantity?: number) => {
      dispatchCampaign({ type: 'TRADER_BUY', offerId, quantity });
    },
    [dispatchCampaign]
  );

  const sellItem = useCallback(
    (itemId: ItemInstanceId) => {
      dispatchCampaign({ type: 'TRADER_SELL', itemId });
    },
    [dispatchCampaign]
  );

  const clinicHealOperator = useCallback(
    (operatorId: EntityId) => {
      dispatchCampaign({ type: 'CLINIC_HEAL', operatorId });
    },
    [dispatchCampaign]
  );

  const clinicHealAll = useCallback(() => {
    dispatchCampaign({ type: 'CLINIC_HEAL', fullSquad: true });
  }, [dispatchCampaign]);

  const repairArmor = useCallback(
    (itemId?: ItemInstanceId, operatorId?: EntityId) => {
      if (dispatchCampaign({ type: 'REPAIR_ARMOR', itemId, operatorId })) {
        showNotice('Armor repaired to full durability.', 'emerald');
      }
    },
    [dispatchCampaign, showNotice]
  );

  const repairAllArmor = useCallback(() => {
    if (dispatchCampaign({ type: 'REPAIR_ARMOR', fullSquad: true })) {
      showNotice('All equipped squad armor repaired.', 'emerald');
    }
  }, [dispatchCampaign, showNotice]);

  const claimContract = useCallback(
    (contractId?: string) => {
      if (dispatchCampaign({ type: 'CLAIM_CONTRACT', contractId })) {
        showNotice('Contract reward claimed!', 'emerald');
      }
    },
    [dispatchCampaign, showNotice]
  );

  const upgradeHideout = useCallback(
    (stationId: HideoutStationId, useSalvage?: boolean) => {
      if (dispatchCampaign({ type: 'UPGRADE_HIDEOUT', stationId, useSalvage })) {
        showNotice('Hideout facility upgraded!', 'emerald');
      }
    },
    [dispatchCampaign, showNotice]
  );

  const craftItem = useCallback(
    (recipeId: string) => {
      if (dispatchCampaign({ type: 'CRAFT_ITEM', recipeId })) {
        showNotice('Crafted item added to stash.', 'emerald');
      }
    },
    [dispatchCampaign, showNotice]
  );

  const insureItem = useCallback(
    (operatorId: EntityId, slot: EquipmentSlot) => {
      if (dispatchCampaign({ type: 'INSURE_ITEM', operatorId, slot })) {
        showNotice('Item insured for raid.', 'emerald');
      }
    },
    [dispatchCampaign, showNotice]
  );

  const insureSquad = useCallback(
    (operatorId?: EntityId) => {
      if (dispatchCampaign({ type: 'INSURE_SQUAD', operatorId })) {
        showNotice('Equipped gear insured for raid.', 'emerald');
      }
    },
    [dispatchCampaign, showNotice]
  );

  const selectPerk = useCallback(
    (operatorId: EntityId, perkId: PerkId) => {
      if (dispatchCampaign({ type: 'SELECT_PERK', operatorId, perkId })) {
        showNotice('Perk unlocked!', 'emerald');
      }
    },
    [dispatchCampaign, showNotice]
  );

  const claimEmergencyGrant = useCallback(() => {
    dispatchCampaign({ type: 'EMERGENCY_GRANT' });
  }, [dispatchCampaign]);

  const resetCampaign = useCallback(() => {
    unlockAudioGesture();
    const fresh = createInitialCampaign();
    pendingDebriefRef.current = false;
    clearPreviews();
    setCombatLog([]);
    combatLogSeqRef.current = 1;
    setLootDrawerOpen(false);
    setActiveContainerId(null);
    setSprintMode(false);
    setSelectedFireMode('SNAP');

    campaignRef.current = fresh;
    raidStateRef.current = null;
    setCampaign(fresh);
    setRaidState(null);
    setScreen('hideout');

    const persistence = getPersistence();
    void persistence.clearActiveRaid();
    void persistence.saveCampaign(fresh);
    getAudio().uiClick();
    showNotice('New campaign started with full starter stash.', 'emerald');
  }, [clearPreviews, getAudio, getPersistence, showNotice, unlockAudioGesture]);

  const confirmShot = useCallback(() => {
    const current = raidStateRef.current;
    const targetId = targetEnemyIdRef.current;
    if (!current || !targetId) {
      return;
    }
    const shooter = current.operators.find(
      (op) => op.id === current.activeOperatorId && op.status === 'ACTIVE'
    );
    if (!shooter) {
      return;
    }
    const ok = dispatchRaid({
      type: 'SHOOT',
      unitId: shooter.id,
      targetId,
      mode: selectedFireModeRef.current,
      ...(selectedTargetLimbRef.current ? { targetLimb: selectedTargetLimbRef.current } : {}),
    });
    if (ok) {
      const after = raidStateRef.current;
      const targetAfter = after?.enemies.find((e) => e.id === targetId);
      const shooterAfter = after?.operators.find((op) => op.id === shooter.id);
      if (
        !after ||
        after.raidOver ||
        !targetAfter ||
        targetAfter.status !== 'ACTIVE' ||
        !shooterAfter ||
        shooterAfter.status !== 'ACTIVE'
      ) {
        setTargetEnemyId(null);
        setSelectedTargetLimb(null);
      }
    }
  }, [dispatchRaid]);

  const cancelShot = useCallback(() => {
    setTargetEnemyId(null);
    setSelectedTargetLimb(null);
  }, []);

  const armThrowItem = useCallback(
    (itemId: ItemInstanceId | null) => {
      setArmedThrowItemId(itemId);
      setThrowTargetTile(null);
      if (itemId !== null) {
        setOverwatchArmed(false);
        setTargetEnemyId(null);
        setPreviewTargetTile(null);
      }
      getAudio().uiClick();
    },
    [getAudio]
  );

  const confirmThrow = useCallback(() => {
    const current = raidStateRef.current;
    const itemId = armedThrowItemIdRef.current;
    const targetPos = throwTargetTileRef.current;
    if (!current || !itemId || !targetPos) {
      return;
    }
    const op = current.operators.find(
      (o) => o.id === current.activeOperatorId && o.status === 'ACTIVE'
    );
    if (!op) {
      return;
    }
    const ok = dispatchRaid({
      type: 'THROW_GRENADE',
      unitId: op.id,
      itemId,
      targetPos,
    });
    if (ok) {
      setArmedThrowItemId(null);
      setThrowTargetTile(null);
    }
  }, [dispatchRaid]);

  const cancelThrow = useCallback(() => {
    setArmedThrowItemId(null);
    setThrowTargetTile(null);
  }, []);

  const setOverwatch = useCallback(
    (facing: Vec2) => {
      const current = raidStateRef.current;
      const op = current?.operators.find((o) => o.id === current.activeOperatorId);
      if (!op) return;
      const ok = dispatchRaid({ type: 'SET_OVERWATCH', unitId: op.id, facing });
      if (ok) {
        setOverwatchArmed(false);
      }
    },
    [dispatchRaid]
  );

  const endRaidEarly = useCallback(
    (outcome: 'extract' | 'mia') => {
      animatorRef.current?.fastForward();
      clearPreviews();
      dispatchRaid({ type: 'END_RAID_EARLY', outcome });
    },
    [clearPreviews, dispatchRaid]
  );

  const reloadTactical = useCallback(
    (magItemId?: ItemInstanceId) => {
      const op = raidStateRef.current?.operators.find(
        (o) => o.id === raidStateRef.current?.activeOperatorId
      );
      if (!op) return;
      dispatchRaid({ type: 'RELOAD_TACTICAL', unitId: op.id, magItemId });
    },
    [dispatchRaid]
  );

  const reloadFastDrop = useCallback(
    (magItemId?: ItemInstanceId) => {
      const op = raidStateRef.current?.operators.find(
        (o) => o.id === raidStateRef.current?.activeOperatorId
      );
      if (!op) return;
      dispatchRaid({ type: 'RELOAD_FAST_DROP', unitId: op.id, magItemId });
    },
    [dispatchRaid]
  );

  const packMag = useCallback(
    (magItemId: ItemInstanceId, ammoDefId?: ItemDefId) => {
      const op = raidStateRef.current?.operators.find(
        (o) => o.id === raidStateRef.current?.activeOperatorId
      );
      if (!op) return;
      dispatchRaid({ type: 'PACK_MAG', unitId: op.id, magItemId, ammoDefId });
    },
    [dispatchRaid]
  );

  const unloadMagRaid = useCallback(
    (magItemId: ItemInstanceId) => {
      const op = raidStateRef.current?.operators.find(
        (o) => o.id === raidStateRef.current?.activeOperatorId
      );
      if (!op) return;
      dispatchRaid({ type: 'UNLOAD_MAG', unitId: op.id, magItemId });
    },
    [dispatchRaid]
  );

  const toggleDoor = useCallback(
    (pos: Vec3, dir: EdgeDir) => {
      const op = raidStateRef.current?.operators.find(
        (o) => o.id === raidStateRef.current?.activeOperatorId
      );
      if (!op) return;
      dispatchRaid({ type: 'TOGGLE_DOOR', unitId: op.id, pos, dir });
    },
    [dispatchRaid]
  );

  const breachDoor = useCallback(
    (pos: Vec3, dir: EdgeDir) => {
      const op = raidStateRef.current?.operators.find(
        (o) => o.id === raidStateRef.current?.activeOperatorId
      );
      if (!op) return;
      dispatchRaid({ type: 'BREACH_DOOR', unitId: op.id, pos, dir });
    },
    [dispatchRaid]
  );

  const unlockDoor = useCallback(
    (pos: Vec3, dir: EdgeDir) => {
      const op = raidStateRef.current?.operators.find(
        (o) => o.id === raidStateRef.current?.activeOperatorId
      );
      if (!op) return;
      dispatchRaid({ type: 'UNLOCK_DOOR', unitId: op.id, pos, dir });
    },
    [dispatchRaid]
  );

  const searchContainer = useCallback(
    (containerId: EntityId) => {
      const op = raidStateRef.current?.operators.find(
        (o) => o.id === raidStateRef.current?.activeOperatorId
      );
      if (!op) return;
      const ok = dispatchRaid({ type: 'SEARCH_CONTAINER', unitId: op.id, containerId });
      if (ok) {
        setActiveContainerId(containerId);
        setLootDrawerOpen(true);
      }
    },
    [dispatchRaid]
  );

  const activatePowerSwitch = useCallback(() => {
    const op = raidStateRef.current?.operators.find(
      (o) => o.id === raidStateRef.current?.activeOperatorId
    );
    if (!op) return;
    const ok = dispatchRaid({ type: 'ACTIVATE_POWER_SWITCH', unitId: op.id });
    if (ok) {
      showNotice('Power restored! Conditional extract is now OPEN.', 'emerald');
    }
  }, [dispatchRaid, showNotice]);

  const useMed = useCallback(
    (medItemId: ItemInstanceId, targetLimb?: LimbZone) => {
      const op = raidStateRef.current?.operators.find(
        (o) => o.id === raidStateRef.current?.activeOperatorId
      );
      if (!op) return;
      dispatchRaid({
        type: 'USE_MED',
        unitId: op.id,
        medItemId,
        targetUnitId: op.id,
        targetLimb,
      });
    },
    [dispatchRaid]
  );

  const takeItem = useCallback(
    (containerId: EntityId, itemId: ItemInstanceId, destination?: 'backpack' | 'rig') => {
      const op = raidStateRef.current?.operators.find(
        (o) => o.id === raidStateRef.current?.activeOperatorId
      );
      if (!op) return;
      dispatchRaid({ type: 'TAKE_ITEM', unitId: op.id, containerId, itemId, destination });
    },
    [dispatchRaid]
  );

  const equipRaidItem = useCallback(
    (
      slot: EquipmentSlot,
      itemId: ItemInstanceId,
      source: 'container' | 'backpack',
      containerId?: EntityId
    ) => {
      const op = raidStateRef.current?.operators.find(
        (o) => o.id === raidStateRef.current?.activeOperatorId
      );
      if (!op) return;
      dispatchRaid({
        type: 'EQUIP_RAID_ITEM',
        unitId: op.id,
        slot,
        itemId,
        source,
        containerId,
      });
    },
    [dispatchRaid]
  );

  const transferRaidItem = useCallback(
    (itemId: ItemInstanceId, to: 'rig' | 'backpack') => {
      const op = raidStateRef.current?.operators.find(
        (o) => o.id === raidStateRef.current?.activeOperatorId
      );
      if (!op) return;
      dispatchRaid({
        type: 'TRANSFER_RAID_ITEM',
        unitId: op.id,
        itemId,
        to,
      });
    },
    [dispatchRaid]
  );

  const reassignCarrier = useCallback(
    (itemId: ItemInstanceId, newCarrierOperatorId: EntityId) => {
      dispatchRaid({ type: 'REASSIGN_LOOT_CARRIER', itemId, newCarrierOperatorId });
    },
    [dispatchRaid]
  );

  const dropItem = useCallback(
    (itemId: ItemInstanceId) => {
      const op = raidStateRef.current?.operators.find(
        (o) => o.id === raidStateRef.current?.activeOperatorId
      );
      if (!op) return;
      dispatchRaid({ type: 'DROP_ITEM', unitId: op.id, itemId });
    },
    [dispatchRaid]
  );

  const endTurn = useCallback(() => {
    clearPreviews();
    dispatchRaid({ type: 'END_TURN' });
  }, [clearPreviews, dispatchRaid]);

  const applyCompletedRaidToCampaign = useCallback((): CampaignState => {
    const currentCampaign = campaignRef.current;
    const currentRaid = raidStateRef.current;
    if (!currentRaid || !currentRaid.summary) {
      return currentCampaign;
    }
    const nextCampaign = applyRaidResult(currentCampaign, currentRaid.summary, {
      returnedOperators: currentRaid.operators,
      nextItemSeq: currentRaid.nextItemSeq,
    });
    campaignRef.current = nextCampaign;
    setCampaign(nextCampaign);
    void getPersistence().saveCampaign(nextCampaign);
    return nextCampaign;
  }, [getPersistence]);

  const returnToHideout = useCallback(() => {
    unlockAudioGesture();
    applyCompletedRaidToCampaign();
    pendingDebriefRef.current = false;
    clearPreviews();
    setCombatLog([]);
    combatLogSeqRef.current = 1;
    setLootDrawerOpen(false);
    setActiveContainerId(null);
    raidStateRef.current = null;
    setRaidState(null);
    void getPersistence().clearActiveRaid();
    getAudio().uiClick();
    setScreen('hideout');
  }, [applyCompletedRaidToCampaign, clearPreviews, getAudio, getPersistence, unlockAudioGesture]);

  const replaySeed = useCallback(
    (seed: string) => {
      unlockAudioGesture();
      const updatedCampaign = applyCompletedRaidToCampaign();
      const normalizedSeed = sanitizeRaidSeed(seed) || updatedCampaign.raidSeed;
      const seedRes = stepCampaign(updatedCampaign, {
        type: 'SET_RAID_SEED',
        seed: normalizedSeed,
      });
      const readyCampaign = seedRes.ok ? seedRes.nextState : updatedCampaign;
      campaignRef.current = readyCampaign;
      setCampaign(readyCampaign);
      void getPersistence().saveCampaign(readyCampaign);

      const targetZone = readyCampaign.selectedZoneId ?? 'depot';
      const board = getCampaignContracts(readyCampaign);
      const chosenContract =
        board.find(
          (c) =>
            c.active &&
            !c.claimed &&
            !c.completed &&
            (c.objectiveKind ?? 'recover_item') === 'recover_item' &&
            c.zoneId === targetZone
        ) ??
        board.find((c) => c.active && !c.claimed && !c.completed) ??
        (readyCampaign.contract.active && !readyCampaign.contract.claimed
          ? readyCampaign.contract
          : undefined);
      const activeContract = chosenContract
        ? {
            kind: chosenContract.objectiveKind ?? ('recover_item' as const),
            targetItemDefId: chosenContract.targetItemDefId,
            targetCount: chosenContract.targetCount,
            zoneId: chosenContract.zoneId,
          }
        : undefined;
      const nextRaid = createInitialRaidState(
        readyCampaign,
        normalizedSeed,
        {
          reloadMode: 'magazines',
          zoneId: targetZone,
          ...(activeContract ? { contractObjective: activeContract } : {}),
        },
        { customChunks: customChunksRef.current }
      );
      pendingDebriefRef.current = false;
      clearPreviews();
      setCombatLog([]);
      combatLogSeqRef.current = 1;
      setLootDrawerOpen(false);
      setActiveContainerId(null);
      setSprintMode(false);
      setSelectedFireMode('SNAP');

      raidStateRef.current = nextRaid;
      setRaidState(nextRaid);
      const focusOp =
        nextRaid.operators.find((op) => op.id === nextRaid.activeOperatorId) ??
        nextRaid.operators[0];
      if (focusOp) {
        cameraFocusRef.current = { ...focusOp.pos };
      }
      void getPersistence().saveActiveRaid(nextRaid);
      getAudio().uiClick();
      setScreen('raid');
    },
    [applyCompletedRaidToCampaign, clearPreviews, getAudio, getPersistence, unlockAudioGesture]
  );

  // Desktop hotkeys (raid screen only; ignored when typing in inputs/selects)
  useEffect(() => {
    if (typeof window === 'undefined' || screen !== 'raid') {
      return undefined;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableElement(e.target)) {
        return;
      }
      const current = raidStateRef.current;
      if (!current) {
        return;
      }

      const key = e.key;

      // Escape: cancel previews / close loot drawer
      if (key === 'Escape') {
        if (lootDrawerOpenRef.current) {
          setLootDrawerOpen(false);
        }
        clearPreviews();
        return;
      }

      // Space: fast-forward if animating, otherwise 2-tap confirm End Turn when AP remains
      if (key === ' ') {
        e.preventDefault();
        if (isAnimatingRef.current) {
          fastForward();
          return;
        }
        if (current.raidOver || current.phase !== 'PLAYER_TURN') {
          return;
        }
        const remainingAp = current.operators
          .filter((op) => op.status === 'ACTIVE')
          .reduce((sum, op) => sum + Math.max(0, op.ap), 0);
        if (remainingAp > 0 && !spaceEndTurnArmedRef.current) {
          spaceEndTurnArmedRef.current = true;
          showNotice(`Press Space again to end turn (${remainingAp} AP left).`, 'amber');
          return;
        }
        endTurn();
        return;
      }

      // Q / E: rotate camera CCW / CW
      if (key === 'q' || key === 'Q') {
        rotateCamera(-1);
        return;
      }
      if (key === 'e' || key === 'E') {
        rotateCamera(1);
        return;
      }

      // Tab: toggle floor slice F1 <-> F2
      if (key === 'Tab') {
        e.preventDefault();
        const currMode = settingsRef.current.floorMode;
        setFloorMode(currMode === 'F1' ? 'F2' : currMode === 'F2' ? 'AUTO' : 'F1');
        return;
      }

      // 1-4: select operator 0..3
      if (key === '1' || key === '2' || key === '3' || key === '4') {
        const idx = Number(key) - 1;
        const op = current.operators[idx];
        if (op) {
          selectOperator(op.id);
        }
        return;
      }

      // WASD / Arrow keys: camera pan step aligned to current rotation
      let camDir: EdgeDir | null = null;
      if (key === 'w' || key === 'W' || key === 'ArrowUp') camDir = 'N';
      else if (key === 's' || key === 'S' || key === 'ArrowDown') camDir = 'S';
      else if (key === 'a' || key === 'A' || key === 'ArrowLeft') camDir = 'W';
      else if (key === 'd' || key === 'D' || key === 'ArrowRight') camDir = 'E';

      if (camDir) {
        e.preventDefault();
        const worldDir = unrotateEdgeDirFromCamera(camDir, settingsRef.current.cameraRot);
        const delta = edgeDirDelta(worldDir);
        const stepSize = 2;
        const nextFocus: Vec3 = {
          x: Math.max(0, Math.min(current.map.width - 1, cameraFocusRef.current.x + delta.dx * stepSize)),
          y: Math.max(0, Math.min(current.map.height - 1, cameraFocusRef.current.y + delta.dy * stepSize)),
          z: settingsRef.current.floorMode === 'F2' ? 1 : settingsRef.current.floorMode === 'F1' ? 0 : cameraFocusRef.current.z,
        };
        cameraFocusRef.current = nextFocus;
        rendererRef.current?.centerOn(nextFocus);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clearPreviews, endTurn, fastForward, rotateCamera, screen, selectOperator, setFloorMode, showNotice]);

  // Precomputed debrief snapshots
  const debriefLimbsById = useMemo<Record<EntityId, Record<LimbZone, LimbState>>>(() => {
    const out: Record<EntityId, Record<LimbZone, LimbState>> = {};
    if (raidState) {
      for (const op of raidState.operators) {
        out[op.id] = op.limbs;
      }
    }
    return out;
  }, [raidState]);

  const debriefXpAfterById = useMemo<Record<EntityId, number>>(() => {
    const out: Record<EntityId, number> = {};
    if (raidState?.summary) {
      for (const outcome of raidState.summary.operatorOutcomes) {
        const rosterEntry = campaign.roster.find((r) => r.id === outcome.operatorId);
        if (rosterEntry) {
          out[outcome.operatorId] = rosterEntry.xp + outcome.xpKept;
        }
      }
    }
    return out;
  }, [campaign.roster, raidState]);

  const emergencyGrantEligible = useMemo(
    () => isEmergencyGrantEligible(campaign),
    [campaign]
  );
  const squadHealCost = useMemo(() => getSquadClinicHealCost(campaign), [campaign]);
  const squadArmorRepairCost = useMemo(() => getSquadArmorRepairCost(campaign), [campaign]);
  const squadInsuranceCost = useMemo(() => getSquadInsuranceCost(campaign), [campaign]);

  const getSellPrice = useCallback(
    (item: ItemInstance) => getItemSellPrice(item, campaignRef.current.hideout),
    []
  );
  const getOperatorHealCost = useCallback(
    (entry: OperatorRosterEntry) => getClinicHealCost(entry, campaignRef.current.hideout),
    []
  );
  const getArmorItemRepairCost = useCallback(
    (item: ItemInstance | null | undefined) => getArmorRepairCost(item, campaignRef.current.hideout),
    []
  );
  const getOperatorRepairCost = useCallback(
    (entry: OperatorRosterEntry) => getOperatorArmorRepairCost(entry, campaignRef.current.hideout),
    []
  );
  const getOperatorInsuranceFee = useCallback(
    (entry: OperatorRosterEntry) => getOperatorInsuranceCost(entry, campaignRef.current.hideout),
    []
  );

  return {
    screen,
    campaign,
    raidState,
    settings,
    isAnimating,
    notice,
    emergencyGrantEligible,
    squadHealCost,
    squadArmorRepairCost,
    squadInsuranceCost,
    getSellPrice,
    getOperatorHealCost,
    getArmorItemRepairCost,
    getOperatorRepairCost,
    getOperatorInsuranceFee,
    setMapContainerRef,
    sprintMode,
    selectedFireMode,
    selectedTargetLimb,
    overwatchArmed,
    shotPreview,
    combatLog,
    movePreview,
    armedThrowItemId,
    throwPreview,
    lootDrawerOpen,
    activeContainerId,
    debriefLimbsById,
    debriefXpAfterById,
    deployRaid,
    setRaidSeed,
    setRaidZone,
    rerollRaidSeed,
    autoPackMags,
    unloadMagHideout,
    loadMagHideout,
    equipItem,
    unequipItem,
    moveItemToOperator,
    moveItemToStash,
    attachMod,
    detachMod,
    buyOffer,
    sellItem,
    clinicHealOperator,
    clinicHealAll,
    repairArmor,
    repairAllArmor,
    claimContract,
    upgradeHideout,
    craftItem,
    insureItem,
    insureSquad,
    selectPerk,
    claimEmergencyGrant,
    resetCampaign,
    customChunks,
    saveCustomChunk,
    deleteCustomChunk,
    importCustomChunks,
    testChunkInRaid,
    setFloorMode,
    rotateCamera,
    centerCameraOnTile,
    toggleMute,
    setSfxVolume,
    setAmbientVolume,
    fastForward,
    selectOperator,
    toggleSprint: (sprint: boolean) => {
      setSprintMode(sprint);
      getAudio().uiClick();
    },
    selectFireMode: (mode: FireMode) => {
      setSelectedFireMode(mode);
      getAudio().uiClick();
    },
    selectTargetLimb: (limb: LimbZone | null) => {
      setSelectedTargetLimb(limb);
      getAudio().uiClick();
    },
    toggleOverwatchArmed: () => {
      setOverwatchArmed((prev) => !prev);
      setArmedThrowItemId(null);
      setThrowTargetTile(null);
      setTargetEnemyId(null);
      setPreviewTargetTile(null);
      getAudio().uiClick();
    },
    setOverwatch,
    armThrowItem,
    confirmThrow,
    cancelThrow,
    endRaidEarly,
    reloadTactical,
    reloadFastDrop,
    packMag,
    unloadMagRaid,
    toggleDoor,
    breachDoor,
    unlockDoor,
    searchContainer,
    activatePowerSwitch,
    useMed,
    confirmShot,
    cancelShot,
    setLootDrawerOpen,
    setActiveContainerId,
    takeItem,
    equipRaidItem,
    transferRaidItem,
    reassignCarrier,
    dropItem,
    endTurn,
    dismissNotice,
    returnToHideout,
    replaySeed,
  };
}
