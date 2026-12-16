import * as THREE from 'three';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import type { ViewportMetrics } from '../core/OrientationManager';
import {
  computeMiyoStats,
  createDefaultUpgradeLevels,
  ENEMY_STATS_BY_ID,
  getSkillPointsForRank,
  resolveHitDamage,
  type CombatantStats,
  type EnemyArchetypeId,
} from '../core/CombatStats';
import {
  getStageById,
  type StageDefinition,
  type WaveEnemySpawn,
} from '../core/StageRegistry';
import type { LoadedCharacter } from './ModelLoader';
import {
  buildJapaneseStreetMap,
  type CoverSpot,
  type StreetMapData,
} from './JapaneseStreetMap';

export type SceneMode = 'title' | 'playing' | 'result';
export type ResultRank = 'victory' | 'mediocre' | 'defeat';

export type CombatFeedbackKind =
  | 'hit'
  | 'crit'
  | 'guard'
  | 'dodge'
  | 'cover_block'
  | 'out_of_range';

export interface CombatFeedbackEvent {
  target: 'enemy' | 'player';
  kind: CombatFeedbackKind;
  damage: number;
  distance?: number;
  maxRange?: number;
}

export interface StageResultSummary {
  stageId: string;
  rank: ResultRank;
  score: number;
  hits: number;
  hp: number;
  maxHp: number;
  earnedSkillPoints: number;
}

export interface ShooterStateSnapshot {
  score: number;
  hits: number;
  ammo: number;
}

export interface ShooterCallbacks {
  onAmmoChange: (ammo: number, maxAmmo: number, reloading: boolean, coolingDown: boolean) => void;
  onHpChange: (hp: number, maxHp: number) => void;
  onScoreChange: (score: number, hits: number) => void;
  onCoverChange: (inCover: boolean) => void;
  onCoverProximityChange: (canUseCover: boolean) => void;
  onShotFired: () => void;
  onEnemyShotFired: () => void;
  onWaveStart: (waveNumber: number, totalWaves: number, bannerKey?: string) => void;
  onCombatFeedback: (event: CombatFeedbackEvent) => void;
  onPlayerDamaged: (hp: number, maxHp: number) => void;
  onReloadStart: () => void;
  onReloadComplete: (ammo: number, maxAmmo: number) => void;
  onStageFinished: (summary: StageResultSummary) => void;
}

type ActionPhase =
  | 'idle'
  | 'move'
  | 'move_end'
  | 'cover_enter'
  | 'kneel_idle'
  | 'attack_start'
  | 'attack_ing'
  | 'attack_delay'
  | 'attack_end'
  | 'reload'
  | 'standby'
  | 'death';

interface EnemyBolt {
  mesh: THREE.Mesh;
  attackerStats: CombatantStats;
  attackerCover: CoverSpot | null;
  velocity: THREE.Vector3;
  traveled: number;
  maxRange: number;
  ttl: number;
}

interface TracerBeam {
  line: THREE.Line;
  ttl: number;
}

interface EnemyRuntime {
  uid: number;
  archetypeId: EnemyArchetypeId;
  anchor: THREE.Group;
  hitbox: THREE.Mesh;
  character: LoadedCharacter | null;
  stats: CombatantStats;
  hp: number;
  ammo: number;
  facingYaw: number;
  phase: ActionPhase;
  phaseTimer: number;
  shotFiredThisPhase: boolean;
  bufferedNextShot: boolean;
  inCover: boolean;
  activeCover: CoverSpot | null;
  burstRemaining: number;
  decisionTimer: number;
  moveGoal: THREE.Vector3 | null;
  pendingCover: CoverSpot | null;
  strafeSign: number;
  removed: boolean;
}

interface PendingEnemySpawn {
  spec: WaveEnemySpawn;
  remainingSec: number;
}

const PLAYER_RADIUS = 0.36;
const ENEMY_RADIUS = 0.36;
const COVER_DETECT_DISTANCE = 2.6;
const BASE_MOVE_SPEED = 4.6;
const ENEMY_BASE_MOVE_SPEED = 4.1;
const STANDBY_IDLE_SECONDS = 8.0;
const ATTACK_ING_SHOT_TIME = 0.08;
const ATTACK_ING_DURATION = 0.42;
const ENEMY_ATTACK_ING_SHOT_TIME = 0.1;
const ENEMY_ATTACK_ING_DURATION = 0.34;

export class ShooterScene {
  private container: HTMLElement;
  private callbacks: ShooterCallbacks;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private clock = new THREE.Clock();

  private streetMap: StreetMapData;
  private playerAnchor = new THREE.Group();
  private activeCharacter: LoadedCharacter | null = null;

  // Multi-enemy & Wave Management
  private currentStage: StageDefinition = getStageById('stage-1');
  private currentWaveIndex = 0;
  private nextEnemyUid = 1;
  private enemies: EnemyRuntime[] = [];
  private pendingSpawns: PendingEnemySpawn[] = [];
  private enemySpawner: ((enemyId: EnemyArchetypeId) => LoadedCharacter | null) | null = null;

  private enemyBolts: EnemyBolt[] = [];
  private tracers: TracerBeam[] = [];

  private raycaster = new THREE.Raycaster();
  private screenCenter = new THREE.Vector2(0, 0);

  private sceneMode: SceneMode = 'title';
  private resultRank: ResultRank = 'victory';
  private paused = false;

  // Camera & Character Orientation
  private cameraYaw = 0;
  private cameraPitch = -0.04;
  private characterFacingYaw = 0;
  private smoothOffset = new THREE.Vector3(0.58, 1.56, 2.85);
  private smoothCamPos = new THREE.Vector3(0, 1.6, 8.2);
  private smoothLookAt = new THREE.Vector3(0, 1.1, 0);
  private currentFov = 54;
  private inputBlocked = false;

  // Dual Input Sources (Keyboard WASD + Mobile Circular Orb Joystick)
  private keyMove = { up: false, down: false, left: false, right: false };
  private stickMove = { x: 0, y: 0 };

  // Player Combat & Animation Phase State Machine
  private phase: ActionPhase = 'idle';
  private phaseTimer = 0;
  private shotFiredThisPhase = false;
  private bufferedNextShot = false;
  private inCover = false;
  private activeCover: CoverSpot | null = null;
  private nearCoverState = false;
  private idleTimer = 0;

  // Player Dynamic Stats (driven by Upgrade System)
  private playerStats: CombatantStats = computeMiyoStats(createDefaultUpgradeLevels());
  private ammo = this.playerStats.maxAmmo;
  private hp = this.playerStats.maxHp;
  private score = 0;
  private hits = 0;

  // Pointer Look (PC Pointer Lock + Hover Fallback + Touch Swipe)
  private isDragging = false;
  private activeDragPointerId = -1;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private hasHoverPos = false;
  private lastHoverX = 0;
  private lastHoverY = 0;
  private rafId = 0;

  constructor(container: HTMLElement, callbacks: ShooterCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x223047);
    this.scene.fog = new THREE.Fog(0x223047, 26, 82);

    this.camera = new THREE.PerspectiveCamera(54, 16 / 9, 0.1, 140);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);

    this.setupLighting();
    this.streetMap = buildJapaneseStreetMap();
    this.scene.add(this.streetMap.root);

    this.playerAnchor.position.set(0, 0, 5.5);
    this.scene.add(this.playerAnchor);

    this.bindPointerControls();
    this.emitHudState();
  }

  start(): void {
    this.clock.start();
    const loop = () => {
      this.rafId = window.requestAnimationFrame(loop);
      const dt = Math.min(this.clock.getDelta(), 0.05);
      this.update(dt);
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  destroy(): void {
    window.cancelAnimationFrame(this.rafId);
    this.exitPointerLock();
    this.clearAllEnemies();
    this.renderer.dispose();
  }

  setEnemySpawner(spawner: (enemyId: EnemyArchetypeId) => LoadedCharacter | null): void {
    this.enemySpawner = spawner;
  }

  setPlayerStats(nextStats: CombatantStats): void {
    const prevMaxHp = this.playerStats.maxHp;
    const prevMaxAmmo = this.playerStats.maxAmmo;
    this.playerStats = { ...nextStats };

    if (this.sceneMode !== 'playing') {
      this.hp = this.playerStats.maxHp;
      this.ammo = this.playerStats.maxAmmo;
    } else {
      if (this.playerStats.maxHp > prevMaxHp) {
        this.hp = Math.min(this.playerStats.maxHp, this.hp + (this.playerStats.maxHp - prevMaxHp));
      } else {
        this.hp = Math.min(this.playerStats.maxHp, this.hp);
      }
      if (this.playerStats.maxAmmo > prevMaxAmmo) {
        this.ammo = Math.min(this.playerStats.maxAmmo, this.ammo + (this.playerStats.maxAmmo - prevMaxAmmo));
      } else {
        this.ammo = Math.min(this.playerStats.maxAmmo, this.ammo);
      }
    }

    this.emitHudState();
  }

  setCharacter(character: LoadedCharacter): void {
    if (this.activeCharacter) {
      this.playerAnchor.remove(this.activeCharacter.root);
    }
    this.activeCharacter = character;
    this.playerAnchor.add(character.root);
    if (this.sceneMode === 'title') {
      character.animator?.playClip('Victory_Start', { loop: true, fadeSec: 0 });
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.clearAllInputs();
      this.isDragging = false;
      this.activeDragPointerId = -1;
      this.hasHoverPos = false;
      this.exitPointerLock();
    } else {
      this.clock.getDelta();
    }
  }

  isPaused(): boolean {
    return this.paused;
  }

  setSceneMode(mode: SceneMode, rank?: ResultRank): void {
    this.sceneMode = mode;
    this.paused = false;
    if (mode === 'title') {
      this.isDragging = false;
      this.activeDragPointerId = -1;
      this.exitPointerLock();
      this.clearAllInputs();
      this.clearProjectiles();
      this.clearAllEnemies();
      this.inCover = false;
      this.activeCover = null;
      this.phase = 'idle';
      this.playerAnchor.position.set(0, 0, 5.5);
      this.playerAnchor.rotation.set(0, 0, 0);
      this.characterFacingYaw = 0;
      this.activeCharacter?.animator?.playClip('Victory_Start', { loop: true, fadeSec: 0.2 });
      this.callbacks.onCoverChange(false);
      this.callbacks.onCoverProximityChange(false);
    } else if (mode === 'result') {
      this.isDragging = false;
      this.activeDragPointerId = -1;
      this.exitPointerLock();
      this.clearAllInputs();
      this.clearProjectiles();
      this.clearAllEnemies();
      this.inCover = false;
      this.activeCover = null;
      this.playerAnchor.position.set(0, 0, 5.5);
      this.playerAnchor.rotation.set(0, 0, 0);
      this.characterFacingYaw = 0;
      this.resultRank = rank ?? 'victory';
      const clipName =
        this.resultRank === 'victory'
          ? 'Victory_End'
          : this.resultRank === 'defeat'
            ? 'Vital_Dying_ing'
            : 'Vital_Panic';
      this.activeCharacter?.animator?.playClip(clipName, {
        loop: true,
        fadeSec: 0.25,
        forceRestart: true,
      });
    } else {
      this.idleTimer = 0;
      this.enterPhase('idle');
    }
  }

  startStage(stage: StageDefinition, initial?: Partial<ShooterStateSnapshot>): void {
    this.currentStage = stage;
    this.currentWaveIndex = 0;

    this.score = initial?.score ?? 0;
    this.hits = initial?.hits ?? 0;
    this.hp = this.playerStats.maxHp;
    this.ammo = Math.max(0, Math.min(this.playerStats.maxAmmo, initial?.ammo ?? this.playerStats.maxAmmo));
    this.inCover = false;
    this.activeCover = null;
    this.nearCoverState = false;
    this.bufferedNextShot = false;
    this.shotFiredThisPhase = false;
    this.idleTimer = 0;
    this.cameraYaw = 0;
    this.cameraPitch = -0.04;
    this.characterFacingYaw = 0;
    this.playerAnchor.position.set(stage.playerSpawn.x, 0, stage.playerSpawn.z);
    this.playerAnchor.rotation.set(0, 0, 0);

    this.clearProjectiles();
    this.clearAllEnemies();

    this.enterPhase('idle');
    this.callbacks.onCoverChange(false);
    this.callbacks.onCoverProximityChange(false);
    this.emitHudState();

    // Begin Wave 1 simultaneously with Miyo!
    this.startWave(0);
  }

  getCurrentStageId(): string {
    return this.currentStage.id;
  }

  getStateSnapshot(): ShooterStateSnapshot {
    return {
      score: this.score,
      hits: this.hits,
      ammo: this.ammo,
    };
  }

  updateViewport(metrics: ViewportMetrics): void {
    this.renderer.setSize(metrics.width, metrics.height, false);
    this.camera.aspect = metrics.aspect;
    this.camera.updateProjectionMatrix();
  }

  setMoveDirection(dir: 'up' | 'down' | 'left' | 'right', active: boolean): void {
    if (this.sceneMode !== 'playing' || this.paused) return;
    if (active) this.registerActivity();
    this.keyMove[dir] = active;
  }

  setJoystickVector(x: number, y: number): void {
    if (this.sceneMode !== 'playing' || this.paused) {
      this.stickMove.x = 0;
      this.stickMove.y = 0;
      return;
    }
    if (Math.hypot(x, y) > 0.08) {
      this.registerActivity();
    }
    this.stickMove.x = THREE.MathUtils.clamp(x, -1, 1);
    this.stickMove.y = THREE.MathUtils.clamp(y, -1, 1);
  }

  triggerFire(): void {
    if (this.sceneMode !== 'playing' || this.paused) return;
    if (this.phase === 'death' || this.phase === 'reload') return;

    this.registerActivity();

    if (this.phase === 'attack_delay') {
      this.bufferedNextShot = true;
      return;
    }

    if (this.phase === 'attack_start' || this.phase === 'attack_ing') {
      return;
    }

    if (this.ammo <= 0) {
      this.startReload();
      return;
    }

    this.bufferedNextShot = false;
    this.characterFacingYaw = this.cameraYaw;
    this.enterPhase('attack_start');
  }

  triggerReload(): void {
    if (this.sceneMode !== 'playing' || this.paused) return;
    if (this.phase === 'death' || this.phase === 'reload') return;
    if (this.ammo >= this.playerStats.maxAmmo) return;

    this.registerActivity();
    this.startReload();
  }

  toggleCover(): void {
    if (this.sceneMode !== 'playing' || this.paused) return;
    if (this.phase === 'death' || this.phase === 'reload') return;

    if (this.inCover) {
      this.registerActivity();
      this.inCover = false;
      this.activeCover = null;
      this.bufferedNextShot = false;
      this.callbacks.onCoverChange(false);
      this.enterPhase('idle');
      return;
    }

    const nearest = this.findNearestCover(this.playerAnchor.position, COVER_DETECT_DISTANCE);
    if (!nearest) return;

    this.registerActivity();
    this.inCover = true;
    this.activeCover = nearest;
    this.bufferedNextShot = false;

    const threat = this.findClosestAliveEnemy(this.playerAnchor.position);
    const threatZ = threat ? threat.anchor.position.z : nearest.center.z - 10;
    const hideSign = threatZ <= nearest.center.z ? 1 : -1;
    const clampedX = THREE.MathUtils.clamp(
      this.playerAnchor.position.x,
      nearest.center.x - nearest.halfWidth + 0.25,
      nearest.center.x + nearest.halfWidth - 0.25,
    );
    const safeZ = nearest.center.z + hideSign * (nearest.halfDepth + PLAYER_RADIUS + 0.22);
    this.playerAnchor.position.set(clampedX, 0, safeZ);
    this.characterFacingYaw = hideSign === 1 ? 0 : Math.PI;

    this.callbacks.onCoverChange(true);
    this.enterPhase('cover_enter');
  }

  exitPointerLock(): void {
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
  }

  requestDesktopPointerLock(): void {
    const isFinePointer = window.matchMedia?.('(pointer: fine)').matches ?? false;
    if (!isFinePointer || this.sceneMode !== 'playing' || this.inputBlocked || this.paused) return;
    const canvas = this.renderer.domElement;
    if (document.pointerLockElement !== canvas && canvas.requestPointerLock) {
      try {
        canvas.requestPointerLock();
      } catch {
        // Ignore if browser blocks pointer lock outside direct gesture
      }
    }
  }

  setInputBlocked(blocked: boolean): void {
    this.inputBlocked = blocked;
    if (blocked) {
      this.hasHoverPos = false;
      this.isDragging = false;
      this.activeDragPointerId = -1;
      this.exitPointerLock();
    }
  }

  applyLookDelta(dx: number, dy: number, isTouch = false): void {
    if (this.sceneMode !== 'playing' || this.inputBlocked || this.paused) return;
    if (dx === 0 && dy === 0) return;
    this.registerActivity();
    const sens = isTouch ? 0.0046 : 0.0026;
    this.cameraYaw -= dx * sens;
    this.cameraPitch = THREE.MathUtils.clamp(this.cameraPitch - dy * sens, -0.5, 0.45);
  }

  // =========================================================================
  // Wave Spawning & Multi-Enemy Lifecycle
  // =========================================================================
  private startWave(waveIndex: number): void {
    const wave = this.currentStage.waves[waveIndex];
    if (!wave) return;

    this.currentWaveIndex = waveIndex;
    this.pendingSpawns = [];

    for (const spawn of wave.spawns) {
      const delay = Math.max(0, spawn.delaySec ?? 0);
      if (delay <= 0.001) {
        this.spawnEnemyFromSpec(spawn);
      } else {
        this.pendingSpawns.push({ spec: spawn, remainingSec: delay });
      }
    }

    this.callbacks.onWaveStart(wave.waveNumber, this.currentStage.waves.length, wave.bannerKey);
  }

  private spawnEnemyFromSpec(spec: WaveEnemySpawn): void {
    const uid = this.nextEnemyUid++;
    const stats = { ...ENEMY_STATS_BY_ID[spec.enemyId] };

    // Resolve dynamic far-end street spawn so reinforcements appear at the farther end and sprint in!
    let spawnX = spec.x;
    let spawnZ = spec.z;
    if (spec.spawnAt === 'far_end') {
      const northEndZ = -46;
      const southEndZ = 17.5;
      const playerZ = this.playerAnchor.position.z;
      spawnZ =
        Math.abs(playerZ - northEndZ) >= Math.abs(playerZ - southEndZ)
          ? northEndZ
          : southEndZ;
    }

    const anchor = new THREE.Group();
    anchor.name = `enemy:${spec.enemyId}:${uid}`;
    anchor.position.set(spawnX, 0, spawnZ);

    // Ensure sequential spawns don't overlap each other
    for (const existing of this.enemies) {
      if (existing.phase === 'death') continue;
      if (existing.anchor.position.distanceTo(anchor.position) < 1.1) {
        anchor.position.x = THREE.MathUtils.clamp(
          anchor.position.x + (uid % 2 === 0 ? 1.3 : -1.3),
          this.streetMap.bounds.minX + 1.2,
          this.streetMap.bounds.maxX - 1.2,
        );
      }
    }

    const hitboxMat = new THREE.MeshBasicMaterial({
      visible: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });
    const hitbox = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.6, 12), hitboxMat);
    hitbox.position.set(0, 0.8, 0);
    hitbox.userData.enemyUid = uid;
    anchor.add(hitbox);

    const character = this.enemySpawner ? this.enemySpawner(spec.enemyId) : null;
    if (character) {
      anchor.add(character.root);
    }

    const toPlayerX = this.playerAnchor.position.x - anchor.position.x;
    const toPlayerZ = this.playerAnchor.position.z - anchor.position.z;
    const facingYaw = Math.atan2(-toPlayerX, -toPlayerZ);
    anchor.rotation.set(0, facingYaw, 0);

    this.scene.add(anchor);
    anchor.updateMatrixWorld(true);

    const runtime: EnemyRuntime = {
      uid,
      archetypeId: spec.enemyId,
      anchor,
      hitbox,
      character,
      stats,
      hp: stats.maxHp,
      ammo: stats.maxAmmo,
      facingYaw,
      phase: 'idle',
      phaseTimer: 0,
      shotFiredThisPhase: false,
      bufferedNextShot: false,
      inCover: false,
      activeCover: null,
      burstRemaining: 0,
      // Far-end reinforcements start running inward almost immediately so player spots them approaching!
      decisionTimer: spec.spawnAt === 'far_end' ? 0.08 : 0.45 + Math.random() * 0.45,
      moveGoal: null,
      pendingCover: null,
      strafeSign: uid % 2 === 0 ? 1 : -1,
      removed: false,
    };

    this.enemies.push(runtime);
    this.syncEnemyHitbox(runtime);
    this.enterEnemyPhase(runtime, 'idle');
  }

  private removeEnemyAt(index: number): void {
    const e = this.enemies[index];
    this.scene.remove(e.anchor);
    e.hitbox.geometry.dispose();
    (e.hitbox.material as THREE.Material).dispose();
    this.enemies.splice(index, 1);
  }

  private clearAllEnemies(): void {
    this.pendingSpawns = [];
    for (let i = this.enemies.length - 1; i >= 0; i -= 1) {
      this.removeEnemyAt(i);
    }
  }

  private findClosestAliveEnemy(pos: THREE.Vector3): EnemyRuntime | null {
    let best: EnemyRuntime | null = null;
    let bestDist = Infinity;
    for (const e of this.enemies) {
      if (e.hp <= 0 || e.phase === 'death') continue;
      const d = e.anchor.position.distanceTo(pos);
      if (d < bestDist) {
        bestDist = d;
        best = e;
      }
    }
    return best;
  }

  private startReload(): void {
    this.bufferedNextShot = false;
    this.enterPhase('reload');
    this.callbacks.onReloadStart();
    this.emitAmmoState();
  }

  private enterPhase(next: ActionPhase): void {
    this.phase = next;
    this.shotFiredThisPhase = false;
    const anim = this.activeCharacter?.animator;
    const spd = this.playerStats.speed;

    switch (next) {
      case 'idle':
        this.phaseTimer = 0;
        anim?.playClip('Normal_Idle', { loop: true, fadeSec: 0.16, timeScale: 1.0 });
        break;

      case 'move':
        this.phaseTimer = 0;
        anim?.playClip('Move_Ing', { loop: true, fadeSec: 0.12, timeScale: spd });
        break;

      case 'move_end':
        this.phaseTimer = anim
          ? anim.playClip('Move_End_Normal', { loop: false, fadeSec: 0.1, timeScale: 1.35 * spd })
          : 0.5 / spd;
        break;

      case 'cover_enter':
        this.phaseTimer = anim
          ? anim.playClip('Move_End_Kneel', { loop: false, fadeSec: 0.12, timeScale: 1.35 * spd })
          : 0.6 / spd;
        break;

      case 'kneel_idle':
        this.phaseTimer = 0;
        anim?.playClip('Kneel_Idle', { loop: true, fadeSec: 0.16, timeScale: 1.0 });
        break;

      case 'attack_start': {
        const clip = this.inCover ? 'Kneel_Attack_Start' : 'Normal_Attack_Start';
        this.phaseTimer = anim
          ? anim.playClip(clip, { loop: false, fadeSec: 0.08, timeScale: 1.25 * spd, forceRestart: true })
          : 0.32 / spd;
        break;
      }

      case 'attack_ing': {
        const clip = this.inCover ? 'Kneel_Attack_Ing' : 'Normal_Attack_Ing';
        anim?.playClip(clip, { loop: false, fadeSec: 0.06, timeScale: 1.1 * spd, forceRestart: true });
        this.phaseTimer = ATTACK_ING_DURATION / spd;
        break;
      }

      case 'attack_delay': {
        const clip = this.inCover ? 'Kneel_Attack_Delay' : 'Normal_Attack_Delay';
        this.phaseTimer = anim
          ? anim.playClip(clip, { loop: false, fadeSec: 0.08, timeScale: 1.15 * spd, forceRestart: true })
          : 0.95 / spd;
        break;
      }

      case 'attack_end': {
        const clip = this.inCover ? 'Kneel_Attack_End' : 'Normal_Attack_End';
        this.phaseTimer = anim
          ? anim.playClip(clip, { loop: false, fadeSec: 0.1, timeScale: 1.15 * spd, forceRestart: true })
          : 0.55 / spd;
        break;
      }

      case 'reload': {
        const clip = this.inCover ? 'Kneel_Reload' : 'Normal_Reload';
        this.phaseTimer = anim
          ? anim.playClip(clip, { loop: false, fadeSec: 0.14, timeScale: 1.0 * spd, forceRestart: true })
          : 2.2 / spd;
        break;
      }

      case 'standby':
        this.phaseTimer = anim ? anim.playRandomStandby() : 3.0;
        break;

      case 'death':
        this.phaseTimer = anim
          ? anim.playClip('Vital_Death', {
              loop: false,
              fadeSec: 0.12,
              forceRestart: true,
              clampWhenFinished: true,
            })
          : 1.67;
        break;
    }

    this.emitAmmoState();
  }

  private enterEnemyPhase(e: EnemyRuntime, next: ActionPhase): void {
    e.phase = next;
    e.shotFiredThisPhase = false;
    const anim = e.character?.animator;
    const spd = e.stats.speed;

    switch (next) {
      case 'idle':
        e.phaseTimer = 0;
        anim?.playClip('Normal_Idle', { loop: true, fadeSec: 0.16, timeScale: 1.0 });
        break;

      case 'move':
        e.phaseTimer = 0;
        anim?.playClip('Move_Ing', { loop: true, fadeSec: 0.12, timeScale: spd });
        break;

      case 'move_end':
        e.phaseTimer = anim
          ? anim.playClip('Move_End_Normal', { loop: false, fadeSec: 0.1, timeScale: 1.6 * spd })
          : 0.5;
        break;

      case 'cover_enter':
        e.phaseTimer = anim
          ? anim.playClip('Move_End_Kneel', { loop: false, fadeSec: 0.12, timeScale: 1.45 * spd })
          : 0.6;
        break;

      case 'kneel_idle':
        e.phaseTimer = 0;
        anim?.playClip('Kneel_Idle', { loop: true, fadeSec: 0.16, timeScale: 1.0 });
        break;

      case 'attack_start': {
        const clip = e.inCover ? 'Kneel_Attack_Start' : 'Normal_Attack_Start';
        e.phaseTimer = anim
          ? anim.playClip(clip, { loop: false, fadeSec: 0.08, timeScale: 1.35 * spd, forceRestart: true })
          : 0.55;
        break;
      }

      case 'attack_ing': {
        const clip = e.inCover ? 'Kneel_Attack_Ing' : 'Normal_Attack_Ing';
        anim?.playClip(clip, { loop: false, fadeSec: 0.06, timeScale: 1.2 * spd, forceRestart: true });
        e.phaseTimer = ENEMY_ATTACK_ING_DURATION / spd;
        break;
      }

      case 'attack_delay': {
        const clip = e.inCover ? 'Kneel_Attack_Delay' : 'Normal_Attack_Delay';
        e.phaseTimer = anim
          ? anim.playClip(clip, { loop: false, fadeSec: 0.08, timeScale: 1.55 * spd, forceRestart: true })
          : 0.85;
        break;
      }

      case 'attack_end': {
        const clip = e.inCover ? 'Kneel_Attack_End' : 'Normal_Attack_End';
        e.phaseTimer = anim
          ? anim.playClip(clip, { loop: false, fadeSec: 0.1, timeScale: 1.25 * spd, forceRestart: true })
          : 0.45;
        break;
      }

      case 'reload': {
        const clip = e.inCover ? 'Kneel_Reload' : 'Normal_Reload';
        e.phaseTimer = anim
          ? anim.playClip(clip, { loop: false, fadeSec: 0.14, timeScale: 1.0 * spd, forceRestart: true })
          : 2.0;
        break;
      }

      case 'death':
        e.phaseTimer = anim
          ? anim.playClip('Vital_Death', {
              loop: false,
              fadeSec: 0.12,
              forceRestart: true,
              clampWhenFinished: true,
            })
          : 1.96;
        break;

      case 'standby':
        e.phaseTimer = anim ? anim.playRandomStandby() : 2.5;
        break;
    }

    this.syncEnemyHitbox(e);
  }

  private syncEnemyHitbox(e: EnemyRuntime): void {
    const isLowCrouch =
      e.inCover &&
      (e.phase === 'kneel_idle' || e.phase === 'cover_enter' || e.phase === 'reload');
    const height = isLowCrouch ? 0.96 : 1.6;
    e.hitbox.scale.set(1, height / 1.6, 1);
    e.hitbox.position.y = height / 2;
  }

  private registerActivity(): void {
    this.idleTimer = 0;
    if (this.phase === 'standby') {
      this.enterPhase(this.inCover ? 'kneel_idle' : 'idle');
    }
  }

  private getCombinedMoveVector(): { x: number; y: number; mag: number } {
    const keyX = (this.keyMove.right ? 1 : 0) - (this.keyMove.left ? 1 : 0);
    const keyY = (this.keyMove.up ? 1 : 0) - (this.keyMove.down ? 1 : 0);

    let x = keyX + this.stickMove.x;
    let y = keyY + this.stickMove.y;
    const mag = Math.hypot(x, y);
    if (mag > 1) {
      x /= mag;
      y /= mag;
    }
    return { x, y, mag: Math.min(1, mag) };
  }

  private update(dt: number): void {
    if (this.sceneMode === 'playing' && this.paused) {
      return;
    }

    const elapsed = this.clock.elapsedTime;

    if (this.sceneMode === 'playing') {
      this.updateGameplay(dt);
    }

    if (this.activeCharacter?.animator) {
      this.activeCharacter.animator.update(dt);
    } else if (this.activeCharacter) {
      const halo = this.activeCharacter.root.getObjectByName('halo');
      if (halo) {
        halo.position.y = 1.62 + Math.sin(elapsed * 3.0) * 0.03;
      }
    }

    for (const enemy of this.enemies) {
      enemy.character?.animator?.update(dt);
    }

    this.updateTracers(dt);

    if (this.sceneMode === 'title' || this.sceneMode === 'result') {
      this.updateShowcaseCamera(elapsed);
    } else {
      this.updateGameplayCamera(dt, elapsed);
    }
  }

  private updateGameplay(dt: number): void {
    const move = this.getCombinedMoveVector();
    const isMovingInput = move.mag > 0.1;

    // 1. Update Wave Director, All Active Enemies & Enemy Projectiles
    this.updateWaveAndEnemies(dt);
    this.updateEnemyBolts(dt);

    if (this.sceneMode !== 'playing') return;

    // 2. Player Phase State Machine
    if (this.phase === 'death') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.finishStage('defeat');
      }
      return;
    }

    if (this.phase === 'reload') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.ammo = this.playerStats.maxAmmo;
        this.callbacks.onReloadComplete(this.ammo, this.playerStats.maxAmmo);
        this.enterPhase(this.inCover ? 'kneel_idle' : 'idle');
      }
      return;
    }

    if (this.phase === 'attack_start') {
      this.characterFacingYaw = this.lerpAngle(this.characterFacingYaw, this.cameraYaw, Math.min(1, dt * 18));
      this.playerAnchor.rotation.y = this.characterFacingYaw;
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.enterPhase('attack_ing');
      }
      return;
    }

    if (this.phase === 'attack_ing') {
      this.characterFacingYaw = this.lerpAngle(this.characterFacingYaw, this.cameraYaw, Math.min(1, dt * 18));
      this.playerAnchor.rotation.y = this.characterFacingYaw;
      this.phaseTimer -= dt;

      const totalDur = ATTACK_ING_DURATION / this.playerStats.speed;
      const fireAt = ATTACK_ING_SHOT_TIME / this.playerStats.speed;
      if (!this.shotFiredThisPhase && totalDur - this.phaseTimer >= fireAt) {
        this.shotFiredThisPhase = true;
        this.fireActualBullet();
      }

      if (this.phaseTimer <= 0) {
        if (!this.shotFiredThisPhase) {
          this.shotFiredThisPhase = true;
          this.fireActualBullet();
        }
        if (this.sceneMode === 'playing') {
          this.enterPhase('attack_delay');
        }
      }
      return;
    }

    if (this.phase === 'attack_delay') {
      this.characterFacingYaw = this.lerpAngle(this.characterFacingYaw, this.cameraYaw, Math.min(1, dt * 14));
      this.playerAnchor.rotation.y = this.characterFacingYaw;
      this.phaseTimer -= dt;

      if (this.phaseTimer <= 0) {
        if (this.bufferedNextShot) {
          this.bufferedNextShot = false;
          if (this.ammo > 0) {
            this.enterPhase('attack_ing');
          } else {
            this.startReload();
          }
        } else {
          this.enterPhase('attack_end');
        }
      }
      return;
    }

    if (this.phase === 'attack_end') {
      if (!this.inCover && isMovingInput) {
        this.applyMovement(move.x, move.y, move.mag, dt);
        this.enterPhase('move');
        return;
      }
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.enterPhase(this.inCover ? 'kneel_idle' : 'idle');
      }
      return;
    }

    if (this.phase === 'cover_enter') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.enterPhase('kneel_idle');
      }
      return;
    }

    if (isMovingInput) {
      this.registerActivity();

      if (this.inCover) {
        this.inCover = false;
        this.activeCover = null;
        this.callbacks.onCoverChange(false);
      }

      this.applyMovement(move.x, move.y, move.mag, dt);
      if (this.phase !== 'move') {
        this.enterPhase('move');
      }
    } else if (this.phase === 'move') {
      this.enterPhase('move_end');
    } else if (this.phase === 'move_end') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.enterPhase('idle');
      }
    } else if (this.phase === 'standby') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phaseTimer = this.activeCharacter?.animator?.playRandomStandby() ?? 3.0;
      }
    } else if (this.phase === 'idle') {
      this.idleTimer += dt;
      if (this.idleTimer >= STANDBY_IDLE_SECONDS) {
        this.enterPhase('standby');
      }
    }

    this.playerAnchor.rotation.y = this.characterFacingYaw;

    const canUseCover =
      this.inCover || this.findNearestCover(this.playerAnchor.position, COVER_DETECT_DISTANCE) !== null;
    if (canUseCover !== this.nearCoverState) {
      this.nearCoverState = canUseCover;
      this.callbacks.onCoverProximityChange(canUseCover);
    }
  }

  private applyMovement(inputX: number, inputY: number, mag: number, dt: number): void {
    const moveSpeed = BASE_MOVE_SPEED * this.playerStats.speed * mag;
    const moveDir = new THREE.Vector3(inputX, 0, -inputY).normalize();
    moveDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.cameraYaw);

    const nextX = this.playerAnchor.position.x + moveDir.x * moveSpeed * dt;
    const nextZ = this.playerAnchor.position.z + moveDir.z * moveSpeed * dt;
    this.moveActorWithCollision(this.playerAnchor.position, nextX, nextZ, PLAYER_RADIUS);

    const targetYaw = Math.atan2(-moveDir.x, -moveDir.z);
    this.characterFacingYaw = this.lerpAngle(this.characterFacingYaw, targetYaw, Math.min(1, dt * 13));
  }

  private fireActualBullet(): void {
    if (this.ammo <= 0) return;

    this.ammo = Math.max(0, this.ammo - 1);
    this.emitAmmoState();
    this.callbacks.onShotFired();
    this.triggerHaptic(ImpactStyle.Light);

    this.cameraPitch = Math.min(0.42, this.cameraPitch + 0.012);

    const muzzleHeight = this.inCover ? 0.96 : 1.16;
    const muzzleOffset = new THREE.Vector3(0.24, muzzleHeight, -0.45).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      this.characterFacingYaw,
    );
    const startPoint = this.playerAnchor.position.clone().add(muzzleOffset);

    this.raycaster.setFromCamera(this.screenCenter, this.camera);
    this.raycaster.near = 0.2;
    // Camera sits ~2.05-2.85m behind Miyo; allow camera ray extra reach then check exact muzzle-to-target maxRange below
    this.raycaster.far = this.playerStats.maxRange + 5.0;

    const rayOrigin = this.raycaster.ray.origin;
    const rayDir = this.raycaster.ray.direction;
    let endPoint = rayOrigin.clone().addScaledVector(rayDir, this.playerStats.maxRange);

    const aliveHitboxes = this.enemies
      .filter((e) => e.hp > 0 && e.phase !== 'death')
      .map((e) => e.hitbox);

    if (aliveHitboxes.length > 0) {
      const hitsInRange = this.raycaster.intersectObjects(aliveHitboxes, false);

      if (hitsInRange.length > 0) {
        const hit = hitsInRange[0];
        const distFromPlayer = startPoint.distanceTo(hit.point);

        if (distFromPlayer > this.playerStats.maxRange) {
          this.callbacks.onCombatFeedback({
            target: 'enemy',
            kind: 'out_of_range',
            damage: 0,
            distance: Math.round(distFromPlayer),
            maxRange: this.playerStats.maxRange,
          });
        } else {
          const coverHitDist = this.intersectCoverAlongRay(rayOrigin, rayDir, hit.distance);
          if (coverHitDist !== null) {
            endPoint = rayOrigin.clone().addScaledVector(rayDir, coverHitDist);
            this.callbacks.onCombatFeedback({
              target: 'enemy',
              kind: 'cover_block',
              damage: 0,
            });
          } else {
            endPoint = hit.point.clone();
            const uid = hit.object.userData.enemyUid as number | undefined;
            const enemy = this.enemies.find((e) => e.uid === uid);
            if (enemy) {
              this.handleEnemyHit(enemy);
            }
          }
        }
      } else {
        this.raycaster.far = 160;
        const farHits = this.raycaster.intersectObjects(aliveHitboxes, false);
        if (farHits.length > 0) {
          const actualDist = Math.round(startPoint.distanceTo(farHits[0].point));
          this.callbacks.onCombatFeedback({
            target: 'enemy',
            kind: 'out_of_range',
            damage: 0,
            distance: actualDist,
            maxRange: this.playerStats.maxRange,
          });
        }
      }
    }

    this.spawnTracer(startPoint, endPoint, 0xffd27d);
  }

  private handleEnemyHit(e: EnemyRuntime): void {
    if (e.hp <= 0 || e.phase === 'death') return;

    const res = resolveHitDamage(this.playerStats, e.stats);

    if (res.evaded) {
      this.callbacks.onCombatFeedback({ target: 'enemy', kind: 'dodge', damage: 0 });
      return;
    }

    e.hp = Math.max(0, e.hp - res.damage);
    this.hits += 1;
    this.score += res.damage * 10 + (res.crit ? 50 : 0);
    this.callbacks.onScoreChange(this.score, this.hits);
    this.triggerHaptic(res.crit ? ImpactStyle.Heavy : ImpactStyle.Medium);

    const kind: CombatFeedbackKind = res.crit ? 'crit' : res.guarded ? 'guard' : 'hit';
    this.callbacks.onCombatFeedback({ target: 'enemy', kind, damage: res.damage });

    if (e.hp <= 0) {
      this.score += 100; // Defeat bonus
      this.callbacks.onScoreChange(this.score, this.hits);
      e.inCover = false;
      e.activeCover = null;
      e.bufferedNextShot = false;
      e.burstRemaining = 0;
      this.enterEnemyPhase(e, 'death');
    }
  }

  // =========================================================================
  // Multi-Enemy AI & Wave Progression Director
  // =========================================================================
  private updateWaveAndEnemies(dt: number): void {
    // 1. Spawn any delayed sequential reinforcements for the current wave
    for (let i = this.pendingSpawns.length - 1; i >= 0; i -= 1) {
      const pending = this.pendingSpawns[i];
      pending.remainingSec -= dt;
      if (pending.remainingSec <= 0) {
        this.pendingSpawns.splice(i, 1);
        this.spawnEnemyFromSpec(pending.spec);
      }
    }

    // 2. Update every active enemy on the street
    for (let i = this.enemies.length - 1; i >= 0; i -= 1) {
      const e = this.enemies[i];
      this.updateSingleEnemyAI(e, dt);
      if (e.removed) {
        this.removeEnemyAt(i);
      }
    }

    // 3. Wave completion check (only after all enemies in wave died & finished death animation)
    if (
      this.sceneMode === 'playing' &&
      this.phase !== 'death' &&
      this.enemies.length === 0 &&
      this.pendingSpawns.length === 0
    ) {
      if (this.currentWaveIndex + 1 < this.currentStage.waves.length) {
        this.startWave(this.currentWaveIndex + 1);
      } else {
        const hpRatio = this.hp / Math.max(1, this.playerStats.maxHp);
        const rank: ResultRank = hpRatio > 0.5 ? 'victory' : 'mediocre';
        this.finishStage(rank);
      }
    }
  }

  private updateSingleEnemyAI(e: EnemyRuntime, dt: number): void {
    const toPlayer = new THREE.Vector3().subVectors(this.playerAnchor.position, e.anchor.position);
    toPlayer.y = 0;
    const distToPlayer = toPlayer.length();
    const yawToPlayer = Math.atan2(-toPlayer.x, -toPlayer.z);

    if (e.phase === 'death') {
      e.phaseTimer -= dt;
      if (e.phaseTimer <= 0) {
        e.removed = true;
      }
      return;
    }

    if (this.phase === 'death') {
      if (e.phase !== 'idle') {
        this.enterEnemyPhase(e, 'idle');
      }
      return;
    }

    if (e.phase === 'reload') {
      e.phaseTimer -= dt;
      if (e.phaseTimer <= 0) {
        e.ammo = e.stats.maxAmmo;
        this.enterEnemyPhase(e, e.inCover ? 'kneel_idle' : 'idle');
      }
      return;
    }

    if (e.phase === 'attack_start') {
      e.facingYaw = this.lerpAngle(e.facingYaw, yawToPlayer, Math.min(1, dt * 12));
      e.anchor.rotation.y = e.facingYaw;
      e.phaseTimer -= dt;
      if (e.phaseTimer <= 0) {
        this.enterEnemyPhase(e, 'attack_ing');
      }
      return;
    }

    if (e.phase === 'attack_ing') {
      e.facingYaw = this.lerpAngle(e.facingYaw, yawToPlayer, Math.min(1, dt * 12));
      e.anchor.rotation.y = e.facingYaw;
      e.phaseTimer -= dt;

      const totalDur = ENEMY_ATTACK_ING_DURATION / e.stats.speed;
      const fireAt = ENEMY_ATTACK_ING_SHOT_TIME / e.stats.speed;
      if (!e.shotFiredThisPhase && totalDur - e.phaseTimer >= fireAt) {
        e.shotFiredThisPhase = true;
        this.fireEnemyBullet(e);
      }

      if (e.phaseTimer <= 0) {
        if (!e.shotFiredThisPhase) {
          e.shotFiredThisPhase = true;
          this.fireEnemyBullet(e);
        }
        e.burstRemaining = Math.max(0, e.burstRemaining - 1);
        this.enterEnemyPhase(e, 'attack_delay');
      }
      return;
    }

    if (e.phase === 'attack_delay') {
      e.facingYaw = this.lerpAngle(e.facingYaw, yawToPlayer, Math.min(1, dt * 10));
      e.anchor.rotation.y = e.facingYaw;
      e.phaseTimer -= dt;

      if (
        !e.bufferedNextShot &&
        e.burstRemaining > 0 &&
        e.ammo > 0 &&
        distToPlayer <= e.stats.maxRange
      ) {
        e.bufferedNextShot = true;
      }

      if (e.phaseTimer <= 0) {
        if (e.bufferedNextShot) {
          e.bufferedNextShot = false;
          if (e.ammo > 0) {
            this.enterEnemyPhase(e, 'attack_ing');
          } else {
            this.enterEnemyPhase(e, 'reload');
          }
        } else if (e.ammo <= 0) {
          this.enterEnemyPhase(e, 'reload');
        } else {
          this.enterEnemyPhase(e, 'attack_end');
        }
      }
      return;
    }

    if (e.phase === 'attack_end') {
      e.phaseTimer -= dt;
      if (e.phaseTimer <= 0) {
        e.decisionTimer = 0.7 + Math.random() * 0.75;
        this.enterEnemyPhase(e, e.inCover ? 'kneel_idle' : 'idle');
      }
      return;
    }

    if (e.phase === 'cover_enter') {
      e.facingYaw = this.lerpAngle(e.facingYaw, yawToPlayer, Math.min(1, dt * 10));
      e.anchor.rotation.y = e.facingYaw;
      e.phaseTimer -= dt;
      if (e.phaseTimer <= 0) {
        e.decisionTimer = 0.55 + Math.random() * 0.65;
        this.enterEnemyPhase(e, 'kneel_idle');
      }
      return;
    }

    if (e.phase === 'move_end') {
      e.facingYaw = this.lerpAngle(e.facingYaw, yawToPlayer, Math.min(1, dt * 8));
      e.anchor.rotation.y = e.facingYaw;
      e.phaseTimer -= dt;
      if (e.phaseTimer <= 0) {
        e.decisionTimer = 0.25 + Math.random() * 0.35;
        this.enterEnemyPhase(e, 'idle');
      }
      return;
    }

    if (e.phase === 'move' && e.moveGoal) {
      const toGoal = new THREE.Vector3().subVectors(e.moveGoal, e.anchor.position);
      toGoal.y = 0;
      const distGoal = toGoal.length();

      if (distGoal <= 0.5) {
        const arrivedCover = e.pendingCover;
        e.moveGoal = null;
        e.pendingCover = null;

        if (arrivedCover) {
          e.inCover = true;
          e.activeCover = arrivedCover;
          e.facingYaw = yawToPlayer;
          e.anchor.rotation.y = e.facingYaw;
          this.enterEnemyPhase(e, 'cover_enter');
        } else {
          this.enterEnemyPhase(e, 'move_end');
        }
        return;
      }

      const dir = toGoal.normalize();
      const stepSpeed = ENEMY_BASE_MOVE_SPEED * e.stats.speed;
      const prevX = e.anchor.position.x;
      const prevZ = e.anchor.position.z;
      this.moveActorWithCollision(
        e.anchor.position,
        prevX + dir.x * stepSpeed * dt,
        prevZ + dir.z * stepSpeed * dt,
        ENEMY_RADIUS,
      );

      const movedDist = Math.hypot(e.anchor.position.x - prevX, e.anchor.position.z - prevZ);
      if (movedDist < 0.004) {
        // Sidestep around street cover obstacles instead of getting stuck
        if (distToPlayer > e.stats.maxRange - 1.2) {
          e.strafeSign *= -1;
          const sidestepX = THREE.MathUtils.clamp(
            e.anchor.position.x + e.strafeSign * 2.8,
            this.streetMap.bounds.minX + 1.2,
            this.streetMap.bounds.maxX - 1.2,
          );
          e.moveGoal = new THREE.Vector3(sidestepX, 0, e.anchor.position.z + Math.sign(toPlayer.z) * 1.6);
          e.pendingCover = null;
          return;
        }
        e.moveGoal = null;
        e.pendingCover = null;
        this.enterEnemyPhase(e, 'move_end');
        return;
      }

      const moveYaw = Math.atan2(-dir.x, -dir.z);
      e.facingYaw = this.lerpAngle(e.facingYaw, moveYaw, Math.min(1, dt * 11));
      e.anchor.rotation.y = e.facingYaw;
      return;
    }

    // Idle / Kneel_Idle AI Tactical Decision Making
    e.facingYaw = this.lerpAngle(e.facingYaw, yawToPlayer, Math.min(1, dt * 8));
    e.anchor.rotation.y = e.facingYaw;
    e.decisionTimer -= dt;
    if (e.decisionTimer > 0) return;

    if (e.ammo <= 0) {
      this.enterEnemyPhase(e, 'reload');
      return;
    }

    if (distToPlayer > e.stats.maxRange - 1.2) {
      this.commandEnemyAdvance(e, toPlayer, distToPlayer);
      return;
    }

    const shouldReposition = !e.inCover && Math.random() < 0.32;
    if (shouldReposition) {
      const tacticalCover = this.findTacticalCoverForEnemy(e);
      if (tacticalCover) {
        const hideSign = this.playerAnchor.position.z >= tacticalCover.center.z ? -1 : 1;
        e.moveGoal = new THREE.Vector3(
          tacticalCover.center.x,
          0,
          tacticalCover.center.z + hideSign * (tacticalCover.halfDepth + ENEMY_RADIUS + 0.28),
        );
        e.pendingCover = tacticalCover;
        this.enterEnemyPhase(e, 'move');
        return;
      }

      e.strafeSign *= -1;
      const strafeOffset = new THREE.Vector3(-toPlayer.z, 0, toPlayer.x)
        .normalize()
        .multiplyScalar(e.strafeSign * (2.4 + Math.random() * 2.0));
      const candidate = e.anchor.position.clone().add(strafeOffset);
      candidate.x = THREE.MathUtils.clamp(candidate.x, this.streetMap.bounds.minX + 1, this.streetMap.bounds.maxX - 1);
      candidate.z = THREE.MathUtils.clamp(candidate.z, this.streetMap.bounds.minZ + 1, this.streetMap.bounds.maxZ - 1);
      e.moveGoal = candidate;
      e.pendingCover = null;
      this.enterEnemyPhase(e, 'move');
      return;
    }

    if (e.inCover && distToPlayer < 4.5) {
      e.inCover = false;
      e.activeCover = null;
      const retreatDir = toPlayer.clone().normalize().multiplyScalar(-5.5);
      const retreatPt = e.anchor.position.clone().add(retreatDir);
      retreatPt.x = THREE.MathUtils.clamp(retreatPt.x, -5.5, 5.5);
      retreatPt.z = THREE.MathUtils.clamp(retreatPt.z, this.streetMap.bounds.minZ + 2, this.streetMap.bounds.maxZ - 2);
      e.moveGoal = retreatPt;
      e.pendingCover = null;
      this.enterEnemyPhase(e, 'move');
      return;
    }

    e.burstRemaining = Math.min(e.ammo, 2 + Math.floor(Math.random() * 2));
    e.bufferedNextShot = false;
    this.enterEnemyPhase(e, 'attack_start');
  }

  private commandEnemyAdvance(e: EnemyRuntime, toPlayer: THREE.Vector3, distToPlayer: number): void {
    e.inCover = false;
    e.activeCover = null;

    const tacticalCover = this.findTacticalCoverForEnemy(e);
    if (tacticalCover && Math.random() < 0.6) {
      const hideSign = this.playerAnchor.position.z >= tacticalCover.center.z ? -1 : 1;
      e.moveGoal = new THREE.Vector3(
        tacticalCover.center.x,
        0,
        tacticalCover.center.z + hideSign * (tacticalCover.halfDepth + ENEMY_RADIUS + 0.28),
      );
      e.pendingCover = tacticalCover;
      this.enterEnemyPhase(e, 'move');
      return;
    }

    const approachDist = Math.min(distToPlayer - 12.0, 8.0);
    const dir = toPlayer.clone().normalize();
    const lateral = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(e.strafeSign * (1.2 + Math.random() * 1.4));
    e.strafeSign *= -1;
    const goal = e.anchor.position.clone().addScaledVector(dir, Math.max(3.5, approachDist)).add(lateral);
    goal.x = THREE.MathUtils.clamp(goal.x, -5.8, 5.8);
    goal.z = THREE.MathUtils.clamp(goal.z, this.streetMap.bounds.minZ + 2, this.streetMap.bounds.maxZ - 2);
    e.moveGoal = goal;
    e.pendingCover = null;
    this.enterEnemyPhase(e, 'move');
  }

  private findTacticalCoverForEnemy(e: EnemyRuntime): CoverSpot | null {
    const ePos = e.anchor.position;
    const pPos = this.playerAnchor.position;
    let best: CoverSpot | null = null;
    let bestScore = Infinity;

    for (const cover of this.streetMap.covers) {
      if (cover === this.activeCover) continue;
      const occupied = this.enemies.some(
        (other) => other !== e && other.hp > 0 && (other.activeCover === cover || other.pendingCover === cover),
      );
      if (occupied) continue;

      const distCoverToPlayer = cover.center.distanceTo(pPos);
      if (distCoverToPlayer > e.stats.maxRange - 2.0 || distCoverToPlayer < 6.0) continue;
      const distEnemyToCover = cover.center.distanceTo(ePos);
      if (distEnemyToCover < 1.5 || distEnemyToCover > 16) continue;
      if (distEnemyToCover < bestScore) {
        bestScore = distEnemyToCover;
        best = cover;
      }
    }
    return best;
  }

  private fireEnemyBullet(e: EnemyRuntime): void {
    if (e.ammo <= 0) return;

    e.ammo = Math.max(0, e.ammo - 1);
    this.callbacks.onEnemyShotFired();

    const muzzleY = e.inCover ? 1.02 : 1.18;
    const muzzleOffset = new THREE.Vector3(0.22, muzzleY, -0.45).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      e.facingYaw,
    );
    const origin = e.anchor.position.clone().add(muzzleOffset);

    const aimTarget = new THREE.Vector3(
      this.playerAnchor.position.x,
      this.inCover ? 0.72 : 1.02,
      this.playerAnchor.position.z,
    );
    const dir = aimTarget.sub(origin).normalize();

    const spreadYaw = (Math.random() - 0.5) * 0.09;
    const spreadPitch = (Math.random() - 0.5) * 0.04;
    dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), spreadYaw);
    dir.y = THREE.MathUtils.clamp(dir.y + spreadPitch, -0.45, 0.45);
    dir.normalize();

    const boltColor = e.archetypeId === 'shiroko' ? 0x5ce8ff : 0xff7fa3;
    const boltGeo = new THREE.SphereGeometry(0.11, 8, 8);
    const boltMat = new THREE.MeshBasicMaterial({ color: boltColor });
    const mesh = new THREE.Mesh(boltGeo, boltMat);
    mesh.position.copy(origin);
    this.scene.add(mesh);

    this.spawnTracer(origin, origin.clone().addScaledVector(dir, 2.4), boltColor);

    const boltSpeed = 22.0;
    this.enemyBolts.push({
      mesh,
      attackerStats: e.stats,
      attackerCover: e.activeCover,
      velocity: dir.multiplyScalar(boltSpeed),
      traveled: 0,
      maxRange: e.stats.maxRange,
      ttl: 1.5,
    });
  }

  private updateEnemyBolts(dt: number): void {
    for (let i = this.enemyBolts.length - 1; i >= 0; i -= 1) {
      const bolt = this.enemyBolts[i];
      const step = bolt.velocity.clone().multiplyScalar(dt);
      bolt.mesh.position.add(step);
      bolt.traveled += step.length();
      bolt.ttl -= dt;

      if (bolt.traveled > bolt.maxRange || bolt.ttl <= 0) {
        this.removeEnemyBolt(i);
        continue;
      }

      if (this.boltHitsCover(bolt.mesh.position, bolt.attackerCover)) {
        this.removeEnemyBolt(i);
        continue;
      }

      const playerCenter = new THREE.Vector3(
        this.playerAnchor.position.x,
        this.inCover ? 0.55 : 0.96,
        this.playerAnchor.position.z,
      );
      if (bolt.mesh.position.distanceTo(playerCenter) < 0.6) {
        this.removeEnemyBolt(i);

        const shieldedByCover =
          this.inCover &&
          this.activeCover !== null &&
          (this.phase === 'kneel_idle' || this.phase === 'cover_enter' || this.phase === 'reload');
        if (shieldedByCover) {
          this.callbacks.onCombatFeedback({ target: 'player', kind: 'cover_block', damage: 0 });
        } else {
          this.applyEnemyHitToPlayer(bolt.attackerStats);
        }
      }
    }
  }

  private applyEnemyHitToPlayer(attackerStats: CombatantStats): void {
    if (this.phase === 'death' || this.sceneMode !== 'playing') return;

    const res = resolveHitDamage(attackerStats, this.playerStats);
    if (res.evaded) {
      this.callbacks.onCombatFeedback({ target: 'player', kind: 'dodge', damage: 0 });
      return;
    }

    this.hp = Math.max(0, this.hp - res.damage);
    this.callbacks.onHpChange(this.hp, this.playerStats.maxHp);
    this.callbacks.onPlayerDamaged(this.hp, this.playerStats.maxHp);
    this.triggerHaptic(ImpactStyle.Heavy);

    const kind: CombatFeedbackKind = res.crit ? 'crit' : res.guarded ? 'guard' : 'hit';
    this.callbacks.onCombatFeedback({ target: 'player', kind, damage: res.damage });

    if (this.hp <= 0) {
      this.inCover = false;
      this.activeCover = null;
      this.bufferedNextShot = false;
      this.callbacks.onCoverChange(false);
      this.enterPhase('death');
    }
  }

  private intersectCoverAlongRay(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
  ): number | null {
    let closest: number | null = null;
    const hitPt = new THREE.Vector3();

    for (const cover of this.streetMap.covers) {
      if (cover === this.activeCover) continue;

      const box = new THREE.Box3(
        new THREE.Vector3(
          cover.center.x - cover.halfWidth,
          0,
          cover.center.z - cover.halfDepth,
        ),
        new THREE.Vector3(
          cover.center.x + cover.halfWidth,
          cover.height,
          cover.center.z + cover.halfDepth,
        ),
      );
      const ray = new THREE.Ray(origin, dir);
      if (ray.intersectBox(box, hitPt)) {
        const d = origin.distanceTo(hitPt);
        if (d > 0.25 && d < maxDist && (closest === null || d < closest)) {
          closest = d;
        }
      }
    }
    return closest;
  }

  private boltHitsCover(pos: THREE.Vector3, ignoreCover: CoverSpot | null): boolean {
    for (const cover of this.streetMap.covers) {
      if (cover === ignoreCover) continue;
      if (
        pos.y <= cover.height + 0.08 &&
        Math.abs(pos.x - cover.center.x) <= cover.halfWidth + 0.1 &&
        Math.abs(pos.z - cover.center.z) <= cover.halfDepth + 0.1
      ) {
        return true;
      }
    }
    return false;
  }

  private removeEnemyBolt(index: number): void {
    const bolt = this.enemyBolts[index];
    this.scene.remove(bolt.mesh);
    bolt.mesh.geometry.dispose();
    (bolt.mesh.material as THREE.Material).dispose();
    this.enemyBolts.splice(index, 1);
  }

  private finishStage(rank: ResultRank): void {
    const earnedSkillPoints = getSkillPointsForRank(rank);
    const stageId = this.currentStage.id;
    this.setSceneMode('result', rank);
    this.callbacks.onStageFinished({
      stageId,
      rank,
      score: this.score,
      hits: this.hits,
      hp: this.hp,
      maxHp: this.playerStats.maxHp,
      earnedSkillPoints,
    });
  }

  private spawnTracer(from: THREE.Vector3, to: THREE.Vector3, colorHex: number): void {
    const geometry = new THREE.BufferGeometry().setFromPoints([from, to]);
    const material = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.95 });
    const line = new THREE.Line(geometry, material);
    this.scene.add(line);
    this.tracers.push({ line, ttl: 0.08 });
  }

  private updateTracers(dt: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i -= 1) {
      const tracer = this.tracers[i];
      tracer.ttl -= dt;
      if (tracer.ttl <= 0) {
        this.scene.remove(tracer.line);
        tracer.line.geometry.dispose();
        (tracer.line.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      }
    }
  }

  private clearProjectiles(): void {
    for (let i = this.enemyBolts.length - 1; i >= 0; i -= 1) {
      this.removeEnemyBolt(i);
    }
  }

  private clearAllInputs(): void {
    this.keyMove = { up: false, down: false, left: false, right: false };
    this.stickMove = { x: 0, y: 0 };
    this.bufferedNextShot = false;
  }

  private emitAmmoState(): void {
    this.callbacks.onAmmoChange(
      this.ammo,
      this.playerStats.maxAmmo,
      this.phase === 'reload',
      this.phase === 'attack_delay',
    );
  }

  private emitHudState(): void {
    this.emitAmmoState();
    this.callbacks.onHpChange(this.hp, this.playerStats.maxHp);
    this.callbacks.onScoreChange(this.score, this.hits);
  }

  private findNearestCover(pos: THREE.Vector3, maxDistance: number): CoverSpot | null {
    let best: CoverSpot | null = null;
    let bestDist = maxDistance;

    for (const cover of this.streetMap.covers) {
      const dx = Math.max(0, Math.abs(pos.x - cover.center.x) - cover.halfWidth);
      const dz = Math.max(0, Math.abs(pos.z - cover.center.z) - cover.halfDepth);
      const dist = Math.hypot(dx, dz);
      if (dist <= bestDist) {
        bestDist = dist;
        best = cover;
      }
    }
    return best;
  }

  private moveActorWithCollision(pos: THREE.Vector3, targetX: number, targetZ: number, radius: number): void {
    const b = this.streetMap.bounds;
    const clampedX = THREE.MathUtils.clamp(targetX, b.minX, b.maxX);
    const clampedZ = THREE.MathUtils.clamp(targetZ, b.minZ, b.maxZ);

    if (!this.collidesAt(clampedX, pos.z, radius)) {
      pos.x = clampedX;
    }
    if (!this.collidesAt(pos.x, clampedZ, radius)) {
      pos.z = clampedZ;
    }
  }

  private collidesAt(x: number, z: number, radius: number): boolean {
    for (const c of this.streetMap.colliders) {
      if (
        x + radius > c.minX &&
        x - radius < c.maxX &&
        z + radius > c.minZ &&
        z - radius < c.maxZ
      ) {
        return true;
      }
    }
    return false;
  }

  private updateShowcaseCamera(elapsed: number): void {
    const isResult = this.sceneMode === 'result';
    const sway = Math.sin(elapsed * 0.42) * (isResult ? 0.14 : 0.32);
    const distance = isResult ? 2.65 : 2.55;
    const camX = this.playerAnchor.position.x + Math.sin(sway) * distance;
    const camZ = this.playerAnchor.position.z - Math.cos(sway) * distance;
    const camY = isResult ? 1.02 : 1.14;

    const camPos = new THREE.Vector3(camX, camY, camZ);
    const lookTarget = new THREE.Vector3(
      this.playerAnchor.position.x,
      isResult ? 0.86 : 0.96,
      this.playerAnchor.position.z,
    );

    const showcaseFov = 50;
    if (Math.abs(this.camera.fov - showcaseFov) > 0.1) {
      this.camera.fov = showcaseFov;
      this.camera.updateProjectionMatrix();
    }

    if (isResult) {
      const forward = lookTarget.clone().sub(camPos).normalize();
      const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
      const halfHeight = distance * Math.tan(THREE.MathUtils.degToRad(showcaseFov * 0.5));
      const truckRight = halfHeight * this.camera.aspect * 0.44;
      camPos.addScaledVector(right, truckRight);
      lookTarget.addScaledVector(right, truckRight);
    }

    this.camera.position.copy(camPos);
    this.camera.lookAt(lookTarget);
  }

  private updateGameplayCamera(dt: number, elapsed: number): void {
    if (this.phase === 'standby') {
      const orbitAngle = this.characterFacingYaw + Math.PI + Math.sin(elapsed * 0.45) * 0.28;
      const dist = 2.35;
      const desiredPos = new THREE.Vector3(
        this.playerAnchor.position.x + Math.sin(orbitAngle) * dist,
        1.12,
        this.playerAnchor.position.z + Math.cos(orbitAngle) * dist,
      );
      const desiredLook = new THREE.Vector3(
        this.playerAnchor.position.x,
        0.95,
        this.playerAnchor.position.z,
      );

      this.smoothCamPos.lerp(desiredPos, Math.min(1, dt * 4.5));
      this.smoothLookAt.lerp(desiredLook, Math.min(1, dt * 5.5));
      this.camera.position.copy(this.smoothCamPos);
      this.camera.lookAt(this.smoothLookAt);

      this.currentFov = THREE.MathUtils.lerp(this.currentFov, 48, Math.min(1, dt * 5));
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
      return;
    }

    const isAttacking =
      this.phase === 'attack_start' ||
      this.phase === 'attack_ing' ||
      this.phase === 'attack_delay';

    let targetOffset: THREE.Vector3;
    let targetFov: number;

    if (isAttacking) {
      targetFov = 47;
      targetOffset = this.inCover
        ? new THREE.Vector3(0.62, 1.26, 1.95)
        : new THREE.Vector3(0.68, 1.46, 2.05);
    } else if (this.inCover) {
      targetFov = 54;
      targetOffset = new THREE.Vector3(0.45, 1.32, 2.65);
    } else {
      targetFov = 55;
      targetOffset = new THREE.Vector3(0.58, 1.56, 2.85);
    }

    this.smoothOffset.lerp(targetOffset, Math.min(1, dt * 12));
    const rotatedOffset = this.smoothOffset.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.cameraYaw);
    const camPos = this.playerAnchor.position.clone().add(rotatedOffset);

    const lookDistance = 26;
    const lookDir = new THREE.Vector3(0, 0, -1)
      .applyAxisAngle(new THREE.Vector3(1, 0, 0), this.cameraPitch)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), this.cameraYaw);
    const lookTarget = camPos.clone().addScaledVector(lookDir, lookDistance);

    this.smoothCamPos.copy(camPos);
    this.smoothLookAt.copy(lookTarget);
    this.camera.position.copy(camPos);
    this.camera.lookAt(lookTarget);

    this.currentFov = THREE.MathUtils.lerp(this.currentFov, targetFov, Math.min(1, dt * 10));
    this.camera.fov = this.currentFov;
    this.camera.updateProjectionMatrix();
  }

  private setupLighting(): void {
    const hemi = new THREE.HemisphereLight(0xd9e8ff, 0x2a2632, 1.15);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffe1bf, 1.55);
    sun.position.set(14, 24, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 90;
    sun.shadow.camera.left = -28;
    sun.shadow.camera.right = 28;
    sun.shadow.camera.top = 28;
    sun.shadow.camera.bottom = -42;
    this.scene.add(sun);

    for (const z of [6, -12, -30]) {
      const lamp = new THREE.PointLight(0xffcf88, 3.2, 18, 1.4);
      lamp.position.set(0, 5.2, z);
      this.scene.add(lamp);
    }
  }

  private bindPointerControls(): void {
    const canvas = this.renderer.domElement;

    canvas.addEventListener('contextmenu', (e) => {
      if (this.sceneMode === 'playing') e.preventDefault();
    });

    canvas.addEventListener('pointerdown', (e) => {
      if (this.sceneMode !== 'playing' || this.inputBlocked || this.paused) return;
      this.registerActivity();

      if (e.pointerType === 'mouse' && e.button === 0) {
        if (document.pointerLockElement !== canvas && canvas.requestPointerLock) {
          canvas.requestPointerLock();
        }
        this.triggerFire();
        return;
      }

      if (this.activeDragPointerId === -1) {
        this.isDragging = true;
        this.activeDragPointerId = e.pointerId;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if capture is unsupported
        }
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (this.sceneMode !== 'playing' || this.inputBlocked || this.paused) return;
      if (document.pointerLockElement === canvas) {
        this.applyLookDelta(e.movementX, e.movementY, false);
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (this.sceneMode !== 'playing' || this.inputBlocked || this.paused) return;
      if (document.pointerLockElement === canvas) return;

      if (e.pointerType === 'mouse') {
        if (!this.hasHoverPos) {
          this.hasHoverPos = true;
          this.lastHoverX = e.clientX;
          this.lastHoverY = e.clientY;
          return;
        }
        const dx = e.clientX - this.lastHoverX;
        const dy = e.clientY - this.lastHoverY;
        this.lastHoverX = e.clientX;
        this.lastHoverY = e.clientY;
        this.applyLookDelta(dx, dy, false);
        return;
      }

      if (this.isDragging && e.pointerId === this.activeDragPointerId) {
        const dx = e.clientX - this.lastPointerX;
        const dy = e.clientY - this.lastPointerY;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.applyLookDelta(dx, dy, true);
      }
    });

    canvas.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse') {
        this.hasHoverPos = false;
      }
    });

    const endDrag = (e: PointerEvent) => {
      if (e.pointerId === this.activeDragPointerId) {
        this.isDragging = false;
        this.activeDragPointerId = -1;
      }
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
  }

  private lerpAngle(a: number, b: number, t: number): number {
    let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }

  private triggerHaptic(style: ImpactStyle): void {
    if (!Capacitor.isNativePlatform()) return;
    Haptics.impact({ style }).catch(() => {
      // Ignore if device lacks haptic feedback
    });
  }
}
