import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { APP_SEMVER, GAME_VERSION } from './VersionInfo';

const PAGES_MANIFEST_URL =
  'https://arimanizeon.github.io/mimimimimimimi2/update-manifest.json';
const CHECK_TIMEOUT_MS = 8000;

export interface AvailableUpdate {
  version: string;
  displayVersion: string;
  currentDisplayVersion: string;
  bundleUrl: string;
  checksum: string;
  sizeBytes: number | null;
  notes: string;
}

interface RemoteManifestPayload {
  version?: string;
  displayVersion?: string;
  bundleUrl?: string;
  checksum?: string;
  sizeBytes?: number;
  notes?: string;
}

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

export function parseSemver(raw: string): [number, number, number] | null {
  const m = raw.trim().match(/(\d+)[.-](\d+)[.-](\d+)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function normalizeSemver(raw: string): string | null {
  const parsed = parseSemver(raw);
  if (!parsed) return null;
  return `${parsed[0]}.${parsed[1]}.${parsed[2]}`;
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) {
      return pa[i] > pb[i] ? 1 : -1;
    }
  }
  return 0;
}

export function formatDisplayVersion(semver: string): string {
  const parsed = parseSemver(semver);
  if (!parsed) return semver;
  return `Ver.${parsed[0]}-${parsed[1]}-${parsed[2]}`;
}

export function formatByteSizeMB(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

async function fetchJsonWithTimeout<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export class AppUpdater {
  private readyNotified = false;

  /**
   * Must be called immediately on native app startup so CapacitorUpdater marks
   * the currently running bundle as healthy and never rolls it back.
   */
  async notifyReady(): Promise<void> {
    if (this.readyNotified || !Capacitor.isNativePlatform()) {
      return;
    }
    this.readyNotified = true;
    try {
      await CapacitorUpdater.notifyAppReady();
    } catch (err) {
      console.warn('[AppUpdater] notifyAppReady failed:', err);
    }
  }

  /**
   * Checks GitHub Pages update-manifest.json for a newer Web OTA bundle.
   * Only runs inside the native Capacitor Android app; silently returns null when offline.
   */
  async checkForUpdate(): Promise<AvailableUpdate | null> {
    if (!Capacitor.isNativePlatform()) {
      return null;
    }

    const data = await fetchJsonWithTimeout<RemoteManifestPayload>(
      `${PAGES_MANIFEST_URL}?t=${Date.now()}`,
    );
    if (!data?.version || !data.bundleUrl || !data.checksum) {
      return null;
    }

    const version = normalizeSemver(data.version);
    if (!version) return null;

    if (compareSemver(version, APP_SEMVER) <= 0) {
      return null;
    }
    if (!data.bundleUrl.startsWith('https://')) {
      return null;
    }

    const checksum = data.checksum.trim().toLowerCase();
    if (!SHA256_HEX_RE.test(checksum)) {
      return null;
    }

    return {
      version,
      displayVersion: data.displayVersion || formatDisplayVersion(version),
      currentDisplayVersion: GAME_VERSION,
      bundleUrl: data.bundleUrl,
      checksum,
      sizeBytes: typeof data.sizeBytes === 'number' ? data.sizeBytes : null,
      notes: (data.notes ?? '').trim(),
    };
  }

  /**
   * Downloads the remote web-bundle.zip with live percentage progress, then activates it
   * immediately (which reloads the WebView into the new version).
   */
  async downloadAndApply(
    update: AvailableUpdate,
    onProgress?: (percent: number) => void,
  ): Promise<void> {
    if (!Capacitor.isNativePlatform()) {
      return;
    }

    let listener: PluginListenerHandle | null = null;
    try {
      listener = await CapacitorUpdater.addListener('download', (state) => {
        const pct = Math.max(0, Math.min(100, Math.round(state.percent ?? 0)));
        onProgress?.(pct);
      });

      const bundle = await CapacitorUpdater.download({
        url: update.bundleUrl,
        version: update.version,
        checksum: update.checksum,
      });

      onProgress?.(100);
      await CapacitorUpdater.set({ id: bundle.id });
    } finally {
      if (listener) {
        await listener.remove().catch(() => {});
      }
    }
  }
}
