export type JoystickCallback = (x: number, y: number) => void;

export class VirtualJoystick {
  private baseEl: HTMLElement;
  private knobEl: HTMLElement;
  private arrowUp: HTMLElement | null;
  private arrowDown: HTMLElement | null;
  private arrowLeft: HTMLElement | null;
  private arrowRight: HTMLElement | null;
  private onChange: JoystickCallback;

  private activePointerId = -1;
  private centerX = 0;
  private centerY = 0;
  private maxRadius = 42;

  constructor(baseEl: HTMLElement, onChange: JoystickCallback) {
    this.baseEl = baseEl;
    this.knobEl = baseEl.querySelector<HTMLElement>('.joystick-knob')!;
    this.arrowUp = baseEl.querySelector<HTMLElement>('.joy-arrow-up');
    this.arrowDown = baseEl.querySelector<HTMLElement>('.joy-arrow-down');
    this.arrowLeft = baseEl.querySelector<HTMLElement>('.joy-arrow-left');
    this.arrowRight = baseEl.querySelector<HTMLElement>('.joy-arrow-right');
    this.onChange = onChange;

    this.bindEvents();
  }

  reset(): void {
    this.activePointerId = -1;
    this.baseEl.classList.remove('is-active');
    this.knobEl.style.transform = 'translate(-50%, -50%)';
    this.updateArrowHighlights(0, 0);
    this.onChange(0, 0);
  }

  private bindEvents(): void {
    this.baseEl.addEventListener('pointerdown', (e) => {
      if (this.activePointerId !== -1) return;
      e.preventDefault();
      e.stopPropagation();

      const rect = this.baseEl.getBoundingClientRect();
      this.centerX = rect.left + rect.width / 2;
      this.centerY = rect.top + rect.height / 2;
      this.maxRadius = rect.width * 0.34;
      this.activePointerId = e.pointerId;
      this.baseEl.classList.add('is-active');

      try {
        this.baseEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if unsupported
      }

      this.updateFromPoint(e.clientX, e.clientY);
    });

    this.baseEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.activePointerId) return;
      e.preventDefault();
      e.stopPropagation();
      this.updateFromPoint(e.clientX, e.clientY);
    });

    const handleEnd = (e: PointerEvent) => {
      if (e.pointerId !== this.activePointerId) return;
      e.preventDefault();
      this.reset();
    };

    this.baseEl.addEventListener('pointerup', handleEnd);
    this.baseEl.addEventListener('pointercancel', handleEnd);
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

    this.knobEl.style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px))`;

    // Normalize to [-1, 1] with small inner deadzone; invert Y so pushing up = +1 (forward)
    const nx = dx / this.maxRadius;
    const ny = -dy / this.maxRadius;
    const mag = Math.hypot(nx, ny);
    const deadzone = 0.12;

    if (mag < deadzone) {
      this.updateArrowHighlights(0, 0);
      this.onChange(0, 0);
      return;
    }

    this.updateArrowHighlights(nx, ny);
    this.onChange(nx, ny);
  }

  private updateArrowHighlights(nx: number, ny: number): void {
    this.arrowUp?.classList.toggle('is-lit', ny > 0.35);
    this.arrowDown?.classList.toggle('is-lit', ny < -0.35);
    this.arrowRight?.classList.toggle('is-lit', nx > 0.35);
    this.arrowLeft?.classList.toggle('is-lit', nx < -0.35);
  }
}
