export interface CameraLookPadCallbacks {
  onLookDelta: (dx: number, dy: number) => void;
}

/**
 * Bottom-right circular Camera Look Orb (Survivor-like mode):
 * Strictly controls camera rotation / viewing angle with zero tap-to-fire delay.
 */
export class AimFirePad {
  private padEl: HTMLElement;
  private knobEl: HTMLElement | null;
  private callbacks: CameraLookPadCallbacks;

  private activePointerId = -1;
  private startX = 0;
  private startY = 0;
  private lastX = 0;
  private lastY = 0;

  constructor(padEl: HTMLElement, callbacks: CameraLookPadCallbacks) {
    this.padEl = padEl;
    this.knobEl = padEl.querySelector<HTMLElement>('.aim-pad-knob');
    this.callbacks = callbacks;
    this.bindEvents();
  }

  reset(): void {
    this.activePointerId = -1;
    this.padEl.classList.remove('is-pressed', 'is-aiming');
    if (this.knobEl) {
      this.knobEl.style.transform = 'translate(-50%, -50%)';
    }
  }

  private bindEvents(): void {
    this.padEl.addEventListener('pointerdown', (e) => {
      if (this.activePointerId !== -1) return;
      e.preventDefault();
      e.stopPropagation();

      this.activePointerId = e.pointerId;
      this.startX = e.clientX;
      this.startY = e.clientY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;

      this.padEl.classList.add('is-pressed', 'is-aiming');

      try {
        this.padEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if unsupported
      }
    });

    this.padEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.activePointerId) return;
      e.preventDefault();
      e.stopPropagation();

      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;

      this.callbacks.onLookDelta(dx, dy);
      this.updateVisualOffset(e.clientX - this.startX, e.clientY - this.startY);
    });

    const handleRelease = (e: PointerEvent) => {
      if (e.pointerId !== this.activePointerId) return;
      e.preventDefault();
      e.stopPropagation();
      this.reset();
    };

    this.padEl.addEventListener('pointerup', handleRelease);
    this.padEl.addEventListener('pointercancel', handleRelease);
  }

  private updateVisualOffset(offX: number, offY: number): void {
    if (!this.knobEl) return;
    const maxOffset = 24;
    const dist = Math.hypot(offX, offY);
    let vx = offX;
    let vy = offY;
    if (dist > maxOffset) {
      vx = (offX / dist) * maxOffset;
      vy = (offY / dist) * maxOffset;
    }
    this.knobEl.style.transform = `translate(calc(-50% + ${vx.toFixed(1)}px), calc(-50% + ${vy.toFixed(1)}px))`;
  }
}
