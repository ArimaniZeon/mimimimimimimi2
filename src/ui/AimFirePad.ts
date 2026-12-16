export interface AimFirePadCallbacks {
  onAimDelta: (dx: number, dy: number) => void;
  onQuickTapFire: () => void;
}

/**
 * Bottom-right circular Aim / Fire Orb:
 * - Hold / Drag without releasing quickly: controls camera view & central red crosshair.
 * - Quick tap & release (< 240ms & minimal movement): fires weapon (or triggers reload if ammo === 0).
 */
export class AimFirePad {
  private padEl: HTMLElement;
  private knobEl: HTMLElement | null;
  private callbacks: AimFirePadCallbacks;

  private activePointerId = -1;
  private downTime = 0;
  private startX = 0;
  private startY = 0;
  private lastX = 0;
  private lastY = 0;
  private totalMoved = 0;
  private isAiming = false;
  private holdTimer = 0;

  private readonly TAP_MAX_MS = 235;
  private readonly TAP_MAX_MOVE_PX = 11;

  constructor(padEl: HTMLElement, callbacks: AimFirePadCallbacks) {
    this.padEl = padEl;
    this.knobEl = padEl.querySelector<HTMLElement>('.aim-pad-knob');
    this.callbacks = callbacks;
    this.bindEvents();
  }

  reset(): void {
    this.activePointerId = -1;
    this.isAiming = false;
    this.totalMoved = 0;
    window.clearTimeout(this.holdTimer);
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
      this.downTime = performance.now();
      this.startX = e.clientX;
      this.startY = e.clientY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.totalMoved = 0;
      this.isAiming = false;

      this.padEl.classList.add('is-pressed');

      try {
        this.padEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if unsupported
      }

      // Holding finger down enters continuous Aim mode so releasing after a long hold will NOT fire
      window.clearTimeout(this.holdTimer);
      this.holdTimer = window.setTimeout(() => {
        if (this.activePointerId === e.pointerId) {
          this.isAiming = true;
          this.padEl.classList.add('is-aiming');
        }
      }, this.TAP_MAX_MS);
    });

    this.padEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.activePointerId) return;
      e.preventDefault();
      e.stopPropagation();

      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.totalMoved += Math.hypot(dx, dy);

      if (!this.isAiming && this.totalMoved >= this.TAP_MAX_MOVE_PX) {
        this.isAiming = true;
        this.padEl.classList.add('is-aiming');
      }

      if (this.isAiming) {
        this.callbacks.onAimDelta(dx, dy);
        this.updateVisualOffset(e.clientX - this.startX, e.clientY - this.startY);
      }
    });

    const handleRelease = (e: PointerEvent, cancelled: boolean) => {
      if (e.pointerId !== this.activePointerId) return;
      e.preventDefault();
      e.stopPropagation();

      const elapsed = performance.now() - this.downTime;
      const wasQuickTap =
        !cancelled &&
        !this.isAiming &&
        elapsed < this.TAP_MAX_MS &&
        this.totalMoved < this.TAP_MAX_MOVE_PX;

      this.reset();

      if (wasQuickTap) {
        this.padEl.classList.add('is-fired');
        window.setTimeout(() => this.padEl.classList.remove('is-fired'), 130);
        this.callbacks.onQuickTapFire();
      }
    };

    this.padEl.addEventListener('pointerup', (e) => handleRelease(e, false));
    this.padEl.addEventListener('pointercancel', (e) => handleRelease(e, true));
  }

  private updateVisualOffset(offX: number, offY: number): void {
    if (!this.knobEl) return;
    const maxOffset = 22;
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
