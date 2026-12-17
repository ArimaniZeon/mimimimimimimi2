export interface CameraLookPadCallbacks {
  onStickChange: (x: number, y: number) => void;
}

/**
 * Bottom-right Continuous 360° Analog Camera Joystick:
 * Pushing left/right/up/down and holding keeps rotating the camera continuously
 * at proportional angular speed until the player releases their finger!
 */
export class AimFirePad {
  private padEl: HTMLElement;
  private knobEl: HTMLElement | null;
  private callbacks: CameraLookPadCallbacks;

  private activePointerId = -1;
  private centerX = 0;
  private centerY = 0;
  private maxRadius = 38;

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
    this.callbacks.onStickChange(0, 0);
  }

  private bindEvents(): void {
    this.padEl.addEventListener('pointerdown', (e) => {
      if (this.activePointerId !== -1) return;
      e.preventDefault();
      e.stopPropagation();

      const rect = this.padEl.getBoundingClientRect();
      this.centerX = rect.left + rect.width / 2;
      this.centerY = rect.top + rect.height / 2;
      this.maxRadius = rect.width * 0.34;
      this.activePointerId = e.pointerId;

      this.padEl.classList.add('is-pressed', 'is-aiming');

      try {
        this.padEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if unsupported
      }

      this.updateFromPoint(e.clientX, e.clientY);
    });

    this.padEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.activePointerId) return;
      e.preventDefault();
      e.stopPropagation();
      this.updateFromPoint(e.clientX, e.clientY);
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

  private updateFromPoint(clientX: number, clientY: number): void {
    let dx = clientX - this.centerX;
    let dy = clientY - this.centerY;
    const dist = Math.hypot(dx, dy);

    if (dist > this.maxRadius) {
      const ratio = this.maxRadius / dist;
      dx *= ratio;
      dy *= ratio;
    }

    if (this.knobEl) {
      this.knobEl.style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px))`;
    }

    const nx = dx / this.maxRadius;
    const ny = dy / this.maxRadius;
    const mag = Math.hypot(nx, ny);
    const deadzone = 0.1;

    if (mag < deadzone) {
      this.callbacks.onStickChange(0, 0);
      return;
    }

    // Rescale smoothly outside deadzone so slight tilts turn slowly and full edge turns fast continuously
    const scaledMag = Math.min(1, (mag - deadzone) / (1 - deadzone));
    const factor = scaledMag / mag;
    this.callbacks.onStickChange(nx * factor, ny * factor);
  }
}
