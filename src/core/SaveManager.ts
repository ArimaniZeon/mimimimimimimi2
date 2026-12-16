import {
  createDefaultUpgradeLevels,
  sanitizeUpgradeLevels,
  type MiyoUpgradeLevels,
} from './CombatStats';

export interface GameSaveData {
  version: number;
  score: number;
  hits: number;
  ammo: number;
  characterId: string;
  skillPoints: number;
  upgrades: MiyoUpgradeLevels;
  stageWins: number;
  savedAt: string;
}

const SAVE_STORAGE_KEY = 'mimimimi2.saveData';
const CURRENT_SAVE_VERSION = 2;

export class SaveManager {
  hasSaveData(): boolean {
    return this.load() !== null;
  }

  load(): GameSaveData | null {
    try {
      const raw = window.localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<GameSaveData>;
      if (
        typeof parsed !== 'object' ||
        parsed === null ||
        typeof parsed.score !== 'number' ||
        typeof parsed.hits !== 'number' ||
        typeof parsed.ammo !== 'number' ||
        typeof parsed.characterId !== 'string'
      ) {
        return null;
      }

      return {
        version: CURRENT_SAVE_VERSION,
        score: Math.max(0, Math.floor(parsed.score)),
        hits: Math.max(0, Math.floor(parsed.hits)),
        ammo: Math.max(0, Math.floor(parsed.ammo)),
        characterId: parsed.characterId,
        skillPoints:
          typeof parsed.skillPoints === 'number' && Number.isFinite(parsed.skillPoints)
            ? Math.max(0, Math.floor(parsed.skillPoints))
            : 0,
        upgrades: sanitizeUpgradeLevels(parsed.upgrades),
        stageWins:
          typeof parsed.stageWins === 'number' && Number.isFinite(parsed.stageWins)
            ? Math.max(0, Math.floor(parsed.stageWins))
            : 0,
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
      score: 0,
      hits: 0,
      ammo: 5,
      characterId: 'miyo',
      skillPoints: 0,
      upgrades: createDefaultUpgradeLevels(),
      stageWins: 0,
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
