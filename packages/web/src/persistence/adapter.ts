import type { CampaignState, CameraRot, CustomChunkEntry, RaidState } from '@flatov/sim';
import type { FloorViewMode } from '../engine/projection';

export interface GameSettings {
  muted: boolean;
  sfxVolume: number;
  ambientVolume: number;
  cameraRot: CameraRot;
  floorMode: FloorViewMode;
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  muted: false,
  sfxVolume: 0.8,
  ambientVolume: 0.35,
  cameraRot: 0,
  floorMode: 'AUTO',
};

export interface PersistenceAdapter {
  loadCampaign(): Promise<CampaignState | null>;
  saveCampaign(state: CampaignState): Promise<void>;
  loadActiveRaid(): Promise<RaidState | null>;
  saveActiveRaid(state: RaidState): Promise<void>;
  clearActiveRaid(): Promise<void>;
  loadSettings(): Promise<GameSettings>;
  saveSettings(settings: GameSettings): Promise<void>;
  loadCustomChunks(): Promise<CustomChunkEntry[]>;
  saveCustomChunks(entries: CustomChunkEntry[]): Promise<void>;
}
