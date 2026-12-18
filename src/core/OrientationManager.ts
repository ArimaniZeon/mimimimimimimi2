import { Capacitor } from '@capacitor/core';
import { ScreenOrientation } from '@capacitor/screen-orientation';
import { StatusBar } from '@capacitor/status-bar';

export type ScreenMode = 'portrait' | 'landscape';

export interface ViewportMetrics {
  width: number;
  height: number;
  aspect: number;
  mode: ScreenMode;
  needsLandscapeRotate: boolean;
}

type OrientationListener = (metrics: ViewportMetrics) => void;

export class OrientationManager {
  private listeners = new Set<OrientationListener>();
  private current: ViewportMetrics;
  private boundHandleResize: () => void;

  constructor() {
    this.current = this.measure();
    this.boundHandleResize = () => this.handleResize();
  }

  async init(): Promise<void> {
    this.applyDomOrientation(this.current);
    window.addEventListener('resize', this.boundHandleResize, { passive: true });
    window.addEventListener('orientationchange', this.boundHandleResize, { passive: true });
    document.addEventListener('fullscreenchange', this.boundHandleResize, { passive: true });
    document.addEventListener('webkitfullscreenchange', this.boundHandleResize, { passive: true });
    window.visualViewport?.addEventListener('resize', this.boundHandleResize, { passive: true });

    if (Capacitor.isNativePlatform()) {
      try {
        // Force landscape orientation on mobile devices
        await ScreenOrientation.lock({ orientation: 'landscape' });
        await ScreenOrientation.addListener('screenOrientationChange', () => {
          this.handleResize();
          void this.hideNativeSystemBars();
        });
      } catch (err) {
        console.warn('[OrientationManager] ScreenOrientation lock unavailable:', err);
      }

      await this.hideNativeSystemBars();
    }
  }

  /**
   * Hides native Android/iOS status bar and ensures WebView expands edge-to-edge under system bars.
   */
  async hideNativeSystemBars(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      await StatusBar.setOverlaysWebView({ overlay: true });
    } catch {
      // Ignore if unsupported
    }
    try {
      await StatusBar.hide();
    } catch {
      // Ignore if status bar cannot be hidden on this device
    }
  }

  /**
   * Requests true immersive fullscreen on mobile web/PWA (must be called inside a user gesture)
   * so top status bar & bottom navigation bar do not shrink the landscape viewport.
   */
  tryEnterWebFullscreen(): void {
    if (Capacitor.isNativePlatform()) return;
    const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const isMobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    if (!isCoarsePointer && !isMobileUA) return;

    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    if (doc.fullscreenElement || doc.webkitFullscreenElement) return;

    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    if (typeof root.requestFullscreen === 'function') {
      root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {
        // Ignore if browser blocks fullscreen (e.g. iOS Safari)
      });
    } else if (typeof root.webkitRequestFullscreen === 'function') {
      try {
        const res = root.webkitRequestFullscreen();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch {
        // Ignore
      }
    }
  }

  /**
   * Attempts Web Screen Orientation lock to landscape + immersive fullscreen on mobile browsers/PWA.
   * Must be called inside a user gesture.
   */
  tryLockWebLandscape(): void {
    this.tryEnterWebFullscreen();
    const orientationApi = window.screen?.orientation as
      | (ScreenOrientation & { lock?: (orientation: string) => Promise<void> })
      | undefined;
    if (orientationApi && typeof orientationApi.lock === 'function') {
      orientationApi.lock('landscape').catch(() => {
        // Browsers like iOS Safari ignore orientation.lock; portrait overlay handles fallback cleanly
      });
    }
  }

  getMetrics(): ViewportMetrics {
    return this.current;
  }

  onChange(listener: OrientationListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  destroy(): void {
    window.removeEventListener('resize', this.boundHandleResize);
    window.removeEventListener('orientationchange', this.boundHandleResize);
    document.removeEventListener('fullscreenchange', this.boundHandleResize);
    document.removeEventListener('webkitfullscreenchange', this.boundHandleResize);
    window.visualViewport?.removeEventListener('resize', this.boundHandleResize);
    this.listeners.clear();
  }

  private handleResize(): void {
    const next = this.measure();
    this.current = next;
    this.applyDomOrientation(next);
    for (const listener of this.listeners) {
      listener(next);
    }
    // Re-check once on next animation frame in case fullscreen/orientation insets settle asynchronously
    window.requestAnimationFrame(() => {
      const settled = this.measure();
      if (settled.width !== this.current.width || settled.height !== this.current.height) {
        this.current = settled;
        this.applyDomOrientation(settled);
        for (const listener of this.listeners) {
          listener(settled);
        }
      }
    });
  }

  private measure(): ViewportMetrics {
    const width = Math.max(window.innerWidth, 1);
    const height = Math.max(window.innerHeight, 1);
    const isPortrait = height > width;
    const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const isMobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    // Require landscape on mobile/touch devices (or narrow portrait viewports)
    const needsLandscapeRotate = isPortrait && (isCoarsePointer || isMobileUA || width < 720);

    return {
      width,
      height,
      aspect: width / height,
      mode: isPortrait ? 'portrait' : 'landscape',
      needsLandscapeRotate,
    };
  }

  private applyDomOrientation(metrics: ViewportMetrics): void {
    document.documentElement.dataset.orientation = metrics.mode;
    document.documentElement.classList.toggle('needs-landscape', metrics.needsLandscapeRotate);
  }
}
