import { sanitizeCampaignState, sanitizeCustomChunkEntries, sanitizeRaidState } from '@flatov/sim';
import type { CampaignState, CameraRot, CustomChunkEntry, RaidState } from '@flatov/sim';
import type { FloorViewMode } from '../engine/projection';
import { DEFAULT_GAME_SETTINGS } from './adapter';
import type { GameSettings, PersistenceAdapter } from './adapter';

const DB_NAME = 'flatov_ironman_v1';
const DB_VERSION = 1;
const STORE_NAME = 'kv';
const LS_PREFIX = 'flatov_ironman_v1:';
const ENVELOPE_SCHEMA_VERSION = 1;

const KEY_CAMPAIGN = 'campaign';
const KEY_ACTIVE_RAID = 'active_raid';
const KEY_SETTINGS = 'settings';
const KEY_CUSTOM_CHUNKS = 'custom_chunks';

interface StoredEnvelope<T> {
  schemaVersion: number;
  savedAt: number;
  data: T;
}

function wrapEnvelope<T>(data: T): StoredEnvelope<T> {
  return {
    schemaVersion: ENVELOPE_SCHEMA_VERSION,
    savedAt: Date.now(),
    data,
  };
}

function unwrapEnvelope<T>(raw: unknown): T | null {
  if (raw === null || raw === undefined || typeof raw !== 'object') {
    return null;
  }
  const candidate = raw as Partial<StoredEnvelope<T>>;
  if (candidate.schemaVersion !== ENVELOPE_SCHEMA_VERSION || !('data' in candidate)) {
    return null;
  }
  return candidate.data ?? null;
}

function isCameraRot(value: unknown): value is CameraRot {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

function isFloorViewMode(value: unknown): value is FloorViewMode {
  return value === 'F1' || value === 'F2' || value === 'AUTO';
}

function sanitizeUnitVolume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, Math.min(1, value));
}

function sanitizeSettings(raw: unknown): GameSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_GAME_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    muted: typeof obj.muted === 'boolean' ? obj.muted : DEFAULT_GAME_SETTINGS.muted,
    sfxVolume: sanitizeUnitVolume(obj.sfxVolume, DEFAULT_GAME_SETTINGS.sfxVolume),
    ambientVolume: sanitizeUnitVolume(obj.ambientVolume, DEFAULT_GAME_SETTINGS.ambientVolume),
    cameraRot: isCameraRot(obj.cameraRot) ? obj.cameraRot : DEFAULT_GAME_SETTINGS.cameraRot,
    floorMode: isFloorViewMode(obj.floorMode) ? obj.floorMode : DEFAULT_GAME_SETTINGS.floorMode,
  };
}

function lsGet<T>(key: string): T | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const rawStr = window.localStorage.getItem(LS_PREFIX + key);
    if (!rawStr) {
      return null;
    }
    const parsed: unknown = JSON.parse(rawStr);
    return unwrapEnvelope<T>(parsed);
  } catch {
    return null;
  }
}

function lsSet<T>(key: string, data: T): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    const payload = JSON.stringify(wrapEnvelope(data));
    window.localStorage.setItem(LS_PREFIX + key, payload);
  } catch {
    // Ignore storage quota or private-mode security errors
  }
}

function lsRemove(key: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.removeItem(LS_PREFIX + key);
  } catch {
    // Ignore private-mode security errors
  }
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (db: IDBDatabase | null): void => {
      if (!settled) {
        settled = true;
        resolve(db);
      }
    };

    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => {
        finish(request.result);
      };
      request.onerror = () => {
        finish(null);
      };
      request.onblocked = () => {
        finish(null);
      };
    } catch {
      finish(null);
    }
  });
}

async function idbGet<T>(dbPromise: Promise<IDBDatabase | null>, key: string): Promise<T | null | undefined> {
  const db = await dbPromise;
  if (!db) {
    return undefined;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        if (req.result === undefined) {
          resolve(null);
          return;
        }
        try {
          resolve(unwrapEnvelope<T>(req.result));
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

async function idbPut<T>(dbPromise: Promise<IDBDatabase | null>, key: string, data: T): Promise<boolean> {
  const db = await dbPromise;
  if (!db) {
    return false;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(wrapEnvelope(data), key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbDelete(dbPromise: Promise<IDBDatabase | null>, key: string): Promise<boolean> {
  const db = await dbPromise;
  if (!db) {
    return false;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export function createWebPersistenceAdapter(): PersistenceAdapter {
  let dbPromise: Promise<IDBDatabase | null> | null = null;

  const getDb = (): Promise<IDBDatabase | null> => {
    if (!dbPromise) {
      dbPromise = openDatabase();
    }
    return dbPromise;
  };

  async function readKey<T>(key: string): Promise<T | null> {
    const idbVal = await idbGet<T>(getDb(), key);
    if (idbVal !== undefined) {
      return idbVal;
    }
    return lsGet<T>(key);
  }

  async function writeKey<T>(key: string, value: T): Promise<void> {
    const wroteIdb = await idbPut(getDb(), key, value);
    if (!wroteIdb) {
      lsSet(key, value);
    }
  }

  async function deleteKey(key: string): Promise<void> {
    const deletedIdb = await idbDelete(getDb(), key);
    if (!deletedIdb) {
      lsRemove(key);
    }
  }

  return {
    async loadCampaign(): Promise<CampaignState | null> {
      const loaded = await readKey<CampaignState>(KEY_CAMPAIGN);
      if (!loaded || typeof loaded !== 'object' || !Array.isArray(loaded.roster)) {
        return null;
      }
      return sanitizeCampaignState(loaded);
    },

    async saveCampaign(state: CampaignState): Promise<void> {
      await writeKey(KEY_CAMPAIGN, state);
    },

    async loadActiveRaid(): Promise<RaidState | null> {
      const loaded = await readKey<RaidState>(KEY_ACTIVE_RAID);
      if (!loaded || typeof loaded !== 'object' || !loaded.map || !Array.isArray(loaded.operators)) {
        return null;
      }
      return sanitizeRaidState(loaded);
    },

    async saveActiveRaid(state: RaidState): Promise<void> {
      await writeKey(KEY_ACTIVE_RAID, state);
    },

    async clearActiveRaid(): Promise<void> {
      await deleteKey(KEY_ACTIVE_RAID);
      // Clear any stale fallback copy so ironman cleared raids never resurrect
      lsRemove(KEY_ACTIVE_RAID);
    },

    async loadSettings(): Promise<GameSettings> {
      const loaded = await readKey<unknown>(KEY_SETTINGS);
      return sanitizeSettings(loaded);
    },

    async saveSettings(settings: GameSettings): Promise<void> {
      await writeKey(KEY_SETTINGS, sanitizeSettings(settings));
    },

    async loadCustomChunks(): Promise<CustomChunkEntry[]> {
      const loaded = await readKey<unknown>(KEY_CUSTOM_CHUNKS);
      return sanitizeCustomChunkEntries(loaded);
    },

    async saveCustomChunks(entries: CustomChunkEntry[]): Promise<void> {
      await writeKey(KEY_CUSTOM_CHUNKS, sanitizeCustomChunkEntries(entries));
    },
  };
}
