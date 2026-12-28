import type { CampaignState, CameraRot, RaidState } from '@flatov/sim';
import type { FloorViewMode } from '../engine/projection';

export interface GameSettings {
  muted: boolean;
  cameraRot: CameraRot;
  floorMode: FloorViewMode;
}

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  muted: false,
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
}
