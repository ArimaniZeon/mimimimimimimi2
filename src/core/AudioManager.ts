import type { AudioSettings } from './SettingsManager';

export class AudioManager {
  private ctx: AudioContext | null = null;
  private volume = 0.8;
  private muted = false;

  applySettings(settings: AudioSettings): void {
    this.volume = Math.max(0, Math.min(1, settings.volume / 100));
    this.muted = settings.muted;
  }

  playUiClick(): void {
    this.playTone(640, 880, 0.06, 'sine', 0.18);
  }

  playShot(): void {
    this.playTone(220, 75, 0.09, 'sawtooth', 0.22);
  }

  playHit(): void {
    this.playTone(880, 1320, 0.09, 'triangle', 0.25);
  }

  playCritHit(): void {
    this.playTone(1040, 1760, 0.13, 'triangle', 0.3);
  }

  playDodge(): void {
    this.playTone(520, 740, 0.08, 'sine', 0.14);
  }

  playEnemyShot(): void {
    this.playTone(320, 110, 0.07, 'sawtooth', 0.14);
  }

  playReload(): void {
    this.playTone(340, 480, 0.08, 'square', 0.12);
  }

  playDamage(): void {
    this.playTone(150, 62, 0.16, 'sawtooth', 0.28);
  }

  playLevelUp(): void {
    this.playTone(587.33, 880, 0.14, 'triangle', 0.28);
    window.setTimeout(() => {
      this.playTone(880, 1174.66, 0.22, 'triangle', 0.3);
    }, 110);
  }

  private playTone(
    startFreq: number,
    endFreq: number,
    durationSec: number,
    type: OscillatorType,
    gainScale: number,
  ): void {
    if (this.muted || this.volume <= 0.001) return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + durationSec);

    const peak = Math.max(0.0001, this.volume * gainScale);
    gain.gain.setValueAtTime(peak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.01);
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }
}
