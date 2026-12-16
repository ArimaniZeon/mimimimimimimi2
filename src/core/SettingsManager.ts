export interface AudioSettings {
  volume: number; // 0 - 100
  muted: boolean;
}

type SettingsListener = (settings: AudioSettings) => void;

const SETTINGS_STORAGE_KEY = 'mimimimi2.settings';

const DEFAULT_SETTINGS: AudioSettings = {
  volume: 80,
  muted: false,
};

export class SettingsManager {
  private settings: AudioSettings;
  private listeners = new Set<SettingsListener>();

  constructor() {
    this.settings = this.load();
  }

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  setVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(100, Math.round(volume)));
    if (clamped === this.settings.volume) return;
    this.settings.volume = clamped;
    this.persist();
    this.notify();
  }

  setMuted(muted: boolean): void {
    if (muted === this.settings.muted) return;
    this.settings.muted = muted;
    this.persist();
    this.notify();
  }

  onChange(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private load(): AudioSettings {
    try {
      const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      const parsed = JSON.parse(raw) as Partial<AudioSettings>;
      return {
        volume:
          typeof parsed.volume === 'number'
            ? Math.max(0, Math.min(100, Math.round(parsed.volume)))
            : DEFAULT_SETTINGS.volume,
        muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_SETTINGS.muted,
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  private persist(): void {
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // Ignore storage write errors
    }
  }

  private notify(): void {
    const snapshot = this.getSettings();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
