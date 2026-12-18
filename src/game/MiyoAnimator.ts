import * as THREE from 'three';

export interface PlayClipOptions {
  loop?: boolean;
  fadeSec?: number;
  timeScale?: number;
  forceRestart?: boolean;
  clampWhenFinished?: boolean;
}

export const STANDBY_CLIPS = ['Exs_Cutin_01', 'Exs_Cutin_02', 'Exs_Cutin_03', 'Exs_Cutin', 'Exs'] as const;

export class MiyoAnimator {
  private mixer: THREE.AnimationMixer;
  private clipByName = new Map<string, THREE.AnimationClip>();
  private clipByLower = new Map<string, THREE.AnimationClip>();
  private actionByName = new Map<string, THREE.AnimationAction>();
  private skillProps: THREE.Object3D[];

  private currentAction: THREE.AnimationAction | null = null;
  private currentClipName = '';
  private lastStandbyClip = '';

  constructor(
    mixer: THREE.AnimationMixer,
    clips: THREE.AnimationClip[],
    skillProps: THREE.Object3D[],
  ) {
    this.mixer = mixer;
    this.skillProps = skillProps;

    for (const clip of clips) {
      this.clipByName.set(clip.name, clip);
      this.clipByLower.set(clip.name.toLowerCase(), clip);
    }

    this.setSkillPropsVisible(false);
  }

  getCurrentClipName(): string {
    return this.currentClipName;
  }

  hasClip(clipName: string): boolean {
    const lower = clipName.toLowerCase();
    if (this.clipByName.has(clipName) || this.clipByLower.has(lower)) {
      return true;
    }
    const suffix = `_${lower}`;
    for (const k of this.clipByName.keys()) {
      if (k.toLowerCase().endsWith(suffix)) return true;
    }
    return false;
  }

  getClipDuration(clipName: string, fallback = 1.0): number {
    const clip =
      this.clipByName.get(clipName) ??
      this.clipByLower.get(clipName.toLowerCase()) ??
      this.findFallbackClip(clipName);
    return clip?.duration ?? fallback;
  }

  /**
   * Plays an animation clip from the character's .glb (case-insensitive) and returns effective duration in seconds.
   */
  playClip(clipName: string, options: PlayClipOptions = {}): number {
    const clip =
      this.clipByName.get(clipName) ??
      this.clipByLower.get(clipName.toLowerCase()) ??
      this.findFallbackClip(clipName);
    if (!clip) return 0.5;

    const {
      loop = true,
      fadeSec = 0.14,
      timeScale = 1,
      forceRestart = false,
      clampWhenFinished = !loop,
    } = options;

    const safeScale = Math.max(0.05, timeScale);

    if (this.currentClipName === clip.name && !forceRestart) {
      this.currentAction?.setEffectiveTimeScale(safeScale);
      return clip.duration / safeScale;
    }

    let nextAction = this.actionByName.get(clip.name);
    if (!nextAction) {
      nextAction = this.mixer.clipAction(clip);
      this.actionByName.set(clip.name, nextAction);
    }

    nextAction.enabled = true;
    nextAction.setEffectiveTimeScale(safeScale);
    nextAction.setEffectiveWeight(1);
    nextAction.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    nextAction.clampWhenFinished = clampWhenFinished;
    nextAction.reset();

    if (this.currentAction && this.currentAction !== nextAction && fadeSec > 0) {
      this.currentAction.crossFadeTo(nextAction, fadeSec, false);
    } else if (this.currentAction && this.currentAction !== nextAction) {
      this.currentAction.stop();
    }

    nextAction.play();
    this.currentAction = nextAction;
    this.currentClipName = clip.name;

    // Show EX skill props (Miyo's SkillProp / Shiroko's Drone) only during Exs / Exs_Cutin animations
    this.setSkillPropsVisible(/^Exs/i.test(clip.name));

    return clip.duration / safeScale;
  }

  /**
   * Randomly selects one of Exs_Cutin_01, Exs_Cutin_02, Exs_Cutin_03, Exs_Cutin, Exs for standby mode.
   */
  playRandomStandby(): number {
    const available = STANDBY_CLIPS.filter((name) => this.clipByName.has(name));
    if (available.length === 0) {
      return this.playClip('Normal_Idle', { loop: true, fadeSec: 0.25 });
    }

    const pool = available.length > 1 ? available.filter((n) => n !== this.lastStandbyClip) : available;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    this.lastStandbyClip = chosen;

    return this.playClip(chosen, {
      loop: false,
      fadeSec: 0.24,
      forceRestart: true,
      clampWhenFinished: true,
    });
  }

  update(dt: number): void {
    this.mixer.update(dt);
  }

  private findFallbackClip(requested: string): THREE.AnimationClip | undefined {
    const lower = requested.toLowerCase();
    const suffix = `_${lower}`;
    // 1. Prefer exact prefixed suffix match (e.g. "01_Normal_Attack_Ing" over "01_Normal_Attack_Ing_02")
    for (const [k, clip] of this.clipByName.entries()) {
      if (k.toLowerCase().endsWith(suffix)) return clip;
    }
    // 2. General substring match
    for (const [k, clip] of this.clipByName.entries()) {
      if (k.toLowerCase().includes(lower)) return clip;
    }
    // 3. Fallback to Idle (exact or prefixed like "01_Normal_Idle")
    const exactIdle = this.clipByName.get('Normal_Idle');
    if (exactIdle) return exactIdle;
    for (const [k, clip] of this.clipByName.entries()) {
      if (k.toLowerCase().endsWith('_normal_idle')) return clip;
    }
    return this.clipByName.values().next().value;
  }

  private setSkillPropsVisible(visible: boolean): void {
    for (const prop of this.skillProps) {
      prop.visible = visible;
    }
  }
}
