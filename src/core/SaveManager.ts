import {
  createDefaultUpgradeLevels,
  sanitizeUpgradeLevels,
  type MiyoUpgradeLevels,
} from './CombatStats';
import {
  MAP_ID_CROSSROAD_SHOPPING_DISTRICT,
  type MapId,
} from '../game/maps/MapRegistry';

export interface GameSaveData {
  version: number;
  inProgress: boolean;
  mapId: MapId;
  characterId: string;
  level: number;
  xp: number;
  score: number;
  kills: number;
  elapsedSec: number;
  hp: number;
  ammo: number;
  skillPoints: number;
  upgrades: MiyoUpgradeLevels;
  savedAt: string;
}

const SAVE_STORAGE_KEY = 'mimimimi2.saveData';
const CURRENT_SAVE_VERSION = 5;

export class SaveManager {
  hasSaveData(): boolean {
    const data = this.load();
    return data !== null && data.inProgress;
  }

  load(): GameSaveData | null {
    try {
      const raw = window.localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<GameSaveData>;
      if (
        typeof parsed !== 'object' ||
        parsed === null ||
        parsed.version !== CURRENT_SAVE_VERSION ||
        typeof parsed.level !== 'number' ||
        typeof parsed.xp !== 'number' ||
        typeof parsed.characterId !== 'string'
      ) {
        return null;
      }

      return {
        version: CURRENT_SAVE_VERSION,
        inProgress: Boolean(parsed.inProgress),
        mapId: MAP_ID_CROSSROAD_SHOPPING_DISTRICT,
        characterId: parsed.characterId,
        level: Math.max(0, Math.floor(parsed.level)),
        xp: Math.max(0, Math.floor(parsed.xp)),
        score:
          typeof parsed.score === 'number' && Number.isFinite(parsed.score)
            ? Math.max(0, Math.floor(parsed.score))
            : 0,
        kills:
          typeof parsed.kills === 'number' && Number.isFinite(parsed.kills)
            ? Math.max(0, Math.floor(parsed.kills))
            : 0,
        elapsedSec:
          typeof parsed.elapsedSec === 'number' && Number.isFinite(parsed.elapsedSec)
            ? Math.max(0, parsed.elapsedSec)
            : 0,
        hp:
          typeof parsed.hp === 'number' && Number.isFinite(parsed.hp)
            ? Math.max(1, Math.floor(parsed.hp))
            : 100,
        ammo:
          typeof parsed.ammo === 'number' && Number.isFinite(parsed.ammo)
            ? Math.max(0, Math.floor(parsed.ammo))
            : 5,
        skillPoints:
          typeof parsed.skillPoints === 'number' && Number.isFinite(parsed.skillPoints)
            ? Math.max(0, Math.floor(parsed.skillPoints))
            : 0,
        upgrades: sanitizeUpgradeLevels(parsed.upgrades),
        savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
      };
    } catch {
      return null;
    }
  }

  save(data: Omit<GameSaveData, 'version' | 'savedAt'>): GameSaveData {
    const record: GameSaveData = {
      version: CURRENT_SAVE_VERSION,
      ...data,
      level: Math.max(0, Math.floor(data.level)),
      upgrades: sanitizeUpgradeLevels(data.upgrades),
      savedAt: new Date().toISOString(),
    };
    try {
      window.localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(record));
    } catch {
      // Ignore storage write errors in restricted WebViews
    }
    return record;
  }

  createFreshState(): Omit<GameSaveData, 'version' | 'savedAt'> {
    return {
      inProgress: true,
      mapId: MAP_ID_CROSSROAD_SHOPPING_DISTRICT,
      characterId: 'miyo',
      level: 0,
      xp: 0,
      score: 0,
      kills: 0,
      elapsedSec: 0,
      hp: 100,
      ammo: 5,
      skillPoints: 0,
      upgrades: createDefaultUpgradeLevels(),
    };
  }

  clear(): void {
    try {
      window.localStorage.removeItem(SAVE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}
