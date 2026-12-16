export type LocaleNamespace = 'ui' | 'system' | 'story';

export interface LanguageEntry {
  code: string;
  name: string;
  englishName: string;
  direction: 'ltr' | 'rtl';
}

export interface LanguageRegistry {
  defaultLanguage: string;
  namespaces: LocaleNamespace[];
  languages: LanguageEntry[];
}

export interface DialogueLine {
  id: string;
  speaker: string;
  expression?: string;
  text: string;
}

export interface StoryChapter {
  title: string;
  lines: DialogueLine[];
}

interface StoryFile {
  chapters: Record<string, StoryChapter>;
}

type JsonObject = Record<string, unknown>;
type LanguageListener = (langCode: string) => void;

const STORAGE_KEY = 'project005.language';

export class I18nManager {
  private registry: LanguageRegistry | null = null;
  private currentLang = 'en';
  private cache = new Map<string, Partial<Record<LocaleNamespace, JsonObject>>>();
  private listeners = new Set<LanguageListener>();

  async init(): Promise<void> {
    const response = await fetch('./locales/languages.json');
    if (!response.ok) {
      throw new Error(`Failed to load locales/languages.json (${response.status})`);
    }
    this.registry = (await response.json()) as LanguageRegistry;

    const defaultLang = this.registry.defaultLanguage || 'en';
    await this.loadLanguageBundles(defaultLang);

    const saved = this.getSavedLanguage();
    const initialLang = saved && this.hasLanguage(saved) ? saved : defaultLang;

    if (initialLang !== defaultLang) {
      await this.loadLanguageBundles(initialLang);
    }

    this.currentLang = initialLang;
    this.applyDocumentMetadata();
  }

  getLanguages(): LanguageEntry[] {
    return this.registry?.languages ?? [];
  }

  getCurrentLanguage(): string {
    return this.currentLang;
  }

  getCurrentLanguageEntry(): LanguageEntry | undefined {
    return this.getLanguages().find((l) => l.code === this.currentLang);
  }

  hasLanguage(code: string): boolean {
    return this.getLanguages().some((l) => l.code === code);
  }

  async setLanguage(code: string): Promise<void> {
    if (!this.hasLanguage(code)) {
      console.warn(`[i18n] Unknown language code "${code}", falling back to default.`);
      return;
    }

    await this.loadLanguageBundles(code);
    this.currentLang = code;
    this.saveLanguage(code);
    this.applyDocumentMetadata();
    this.applyToDOM();

    for (const listener of this.listeners) {
      listener(code);
    }
  }

  onChange(listener: LanguageListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Look up a localized string using "namespace:key.subkey" syntax.
   * Automatically falls back to the default language (en) if a key is missing.
   */
  t(fullKey: string, params?: Record<string, string | number>): string {
    const colonIndex = fullKey.indexOf(':');
    const namespace = (colonIndex >= 0 ? fullKey.slice(0, colonIndex) : 'ui') as LocaleNamespace;
    const keyPath = colonIndex >= 0 ? fullKey.slice(colonIndex + 1) : fullKey;

    const defaultLang = this.registry?.defaultLanguage ?? 'en';
    const raw =
      this.lookupValue(this.currentLang, namespace, keyPath) ??
      this.lookupValue(defaultLang, namespace, keyPath);

    if (typeof raw !== 'string') {
      return fullKey;
    }

    if (!params) {
      return raw;
    }

    return raw.replace(/\{\{(\w+)\}\}/g, (_match, token: string) => {
      const value = params[token];
      return value !== undefined ? String(value) : `{{${token}}}`;
    });
  }

  getStoryChapter(chapterId: string): StoryChapter | null {
    const defaultLang = this.registry?.defaultLanguage ?? 'en';
    const currentStory = this.cache.get(this.currentLang)?.story as StoryFile | undefined;
    const defaultStory = this.cache.get(defaultLang)?.story as StoryFile | undefined;
    return currentStory?.chapters?.[chapterId] ?? defaultStory?.chapters?.[chapterId] ?? null;
  }

  applyToDOM(root: ParentNode = document): void {
    const nodes = root.querySelectorAll<HTMLElement>('[data-i18n]');
    nodes.forEach((el) => {
      const key = el.dataset.i18n;
      if (key) {
        el.textContent = this.t(key);
      }
    });
  }

  private async loadLanguageBundles(code: string): Promise<void> {
    if (this.cache.has(code)) {
      return;
    }

    const namespaces = this.registry?.namespaces ?? ['ui', 'system', 'story'];
    const bundle: Partial<Record<LocaleNamespace, JsonObject>> = {};

    await Promise.all(
      namespaces.map(async (ns) => {
        const url = `./locales/${encodeURIComponent(code)}/${ns}.json`;
        const res = await fetch(url);
        if (!res.ok) {
          console.warn(`[i18n] Could not load ${url} (${res.status}); will fallback to default.`);
          return;
        }
        bundle[ns] = (await res.json()) as JsonObject;
      }),
    );

    this.cache.set(code, bundle);
  }

  private lookupValue(lang: string, namespace: LocaleNamespace, keyPath: string): unknown {
    const nsData = this.cache.get(lang)?.[namespace];
    if (!nsData) {
      return undefined;
    }

    let cursor: unknown = nsData;
    for (const segment of keyPath.split('.')) {
      if (cursor && typeof cursor === 'object' && segment in (cursor as JsonObject)) {
        cursor = (cursor as JsonObject)[segment];
      } else {
        return undefined;
      }
    }
    return cursor;
  }

  private applyDocumentMetadata(): void {
    const entry = this.getCurrentLanguageEntry();
    document.documentElement.lang = this.currentLang;
    document.documentElement.dir = entry?.direction ?? 'ltr';
  }

  private getSavedLanguage(): string | null {
    try {
      return window.localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  }

  private saveLanguage(code: string): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, code);
    } catch {
      // Ignore storage errors in private/restricted WebViews
    }
  }
}
