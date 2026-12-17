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
  burstRemaining: number;
  decisionTimer: number;
  moveGoal: THREE.Vector3 | null;
  strafeSign: number;
  removed: boolean;
}

interface PendingEnemySpawn {
  spec: WaveEnemySpawn;
  remainingSec: number;
}

const PLAYER_RADIUS = 0.36;
const ENEMY_RADIUS = 0.36;
const BASE_MOVE_SPEED = 4.8;
const ENEMY_BASE_MOVE_SPEED = 4.0;
const STANDBY_IDLE_SECONDS = 8.0;
const ATTACK_ING_SHOT_TIME = 0.08;
const ATTACK_ING_DURATION = 0.42;
const ENEMY_ATTACK_ING_SHOT_TIME = 0.1;
const ENEMY_ATTACK_ING_DURATION = 0.34;
const CAMERA_STICK_YAW_SPEED = 2.65; // rad/sec continuous rotation when holding right orb
const CAMERA_STICK_PITCH_SPEED = 1.25; // rad/sec continuous vertical tilt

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
  private targetLockRing: THREE.Mesh;

  // Multi-enemy & Wave Management
  private currentStage: StageDefinition = getStageById('stage-1');
  private currentWaveIndex = 0;
  private nextEnemyUid = 1;
  private enemies: EnemyRuntime[] = [];
  private pendingSpawns: PendingEnemySpawn[] = [];
  private enemySpawner: ((enemyId: EnemyArchetypeId) => LoadedCharacter | null) | null = null;

  private enemyBolts: EnemyBolt[] = [];
  private tracers: TracerBeam[] = [];

  private sceneMode: SceneMode = 'title';
  private resultRank: ResultRank = 'victory';
  private paused = false;

  // Camera & Character Orientation (Survivor-like spacious orbit camera)
  private cameraYaw = 0;
  private cameraPitch = -0.22;
  private characterFacingYaw = 0;
  private smoothCamPos = new THREE.Vector3(0, 2.4, 9.6);
  private smoothLookAt = new THREE.Vector3(0, 1.0, 0);
  private currentFov = 56;
  private inputBlocked = false;

  // Dual Input Sources (Keyboard WASD + Mobile Left Move Orb + Mobile Right Camera Orb)
  private keyMove = { up: false, down: false, left: false, right: false };
  private stickMove = { x: 0, y: 0 };
  private cameraStick = { x: 0, y: 0 };

  // Player Auto-Combat State Machine (No cover/crouch)
  private phase: ActionPhase = 'idle';
  private phaseTimer = 0;
  private shotFiredThisPhase = false;
  private delayMovingVisual = false;
  private idleTimer = 0;
  private lockedTargetUid = -1;

  // Player Dynamic Stats (driven by Upgrade System)
  private playerStats: CombatantStats = computeMiyoStats(createDefaultUpgradeLevels());
  private ammo = this.playerStats.maxAmmo;
  private hp = this.playerStats.maxHp;
  private score = 0;
  private hits = 0;

  // Pointer Look (Camera rotation ONLY — no manual shooting on click)
  private isDragging = false;
  private activeDragPointerId = -1;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private rafId = 0;

  constructor(container: HTMLElement, callbacks: ShooterCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x223047);
    this.scene.fog = new THREE.Fog(0x223047, 28, 86);

    this.camera = new THREE.PerspectiveCamera(56, 16 / 9, 0.1, 145);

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

    // Fluorescent mint-green target lock ring placed under Miyo's auto-aimed closest enemy
    const ringGeo = new THREE.RingGeometry(0.52, 0.66, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x5dff9e,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.targetLockRing = new THREE.Mesh(ringGeo, ringMat);
    this.targetLockRing.visible = false;
    this.scene.add(this.targetLockRing);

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
      this.clearAllInputs();
      this.clearProjectiles();
      this.clearAllEnemies();
      this.targetLockRing.visible = false;
      this.phase = 'idle';
      this.playerAnchor.position.set(0, 0, 5.5);
      this.playerAnchor.rotation.set(0, 0, 0);
      this.characterFacingYaw = 0;
      this.activeCharacter?.animator?.playClip('Victory_Start', { loop: true, fadeSec: 0.2 });
    } else if (mode === 'result') {
      this.isDragging = false;
      this.activeDragPointerId = -1;
      this.clearAllInputs();
      this.clearProjectiles();
      this.clearAllEnemies();
      this.targetLockRing.visible = false;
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
    this.shotFiredThisPhase = false;
    this.idleTimer = 0;
    this.lockedTargetUid = -1;
    this.cameraYaw = 0;
    this.cameraPitch = -0.22;
    this.characterFacingYaw = 0;
    this.playerAnchor.position.set(stage.playerSpawn.x, 0, stage.playerSpawn.z);
    this.playerAnchor.rotation.set(0, 0, 0);

    this.clearProjectiles();
    this.clearAllEnemies();

    this.enterPhase('idle');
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

  /**
   * Manual Reload Command (allowed anytime ammo < maxAmmo and not already reloading/dead).
   * Reload is a hard CD state: Miyo finishes reloading before moving or shooting again.
   */
  triggerReload(): void {
    if (this.sceneMode !== 'playing' || this.paused) return;
    if (this.phase === 'death' || this.phase === 'reload') return;
    if (this.ammo >= this.playerStats.maxAmmo) return;

    this.registerActivity();
    this.startReload();
  }

  setInputBlocked(blocked: boolean): void {
    this.inputBlocked = blocked;
    if (blocked) {
      this.isDragging = false;
      this.activeDragPointerId = -1;
      this.cameraStick.x = 0;
      this.cameraStick.y = 0;
    }
  }

  setCameraStickVector(x: number, y: number): void {
    if (this.sceneMode !== 'playing' || this.paused || this.inputBlocked) {
      this.cameraStick.x = 0;
      this.cameraStick.y = 0;
      return;
    }
    if (Math.hypot(x, y) > 0.08) {
      this.registerActivity();
    }
    this.cameraStick.x = THREE.MathUtils.clamp(x, -1, 1);
    this.cameraStick.y = THREE.MathUtils.clamp(y, -1, 1);
  }

  applyLookDelta(dx: number, dy: number, isTouch = false): void {
    if (this.sceneMode !== 'playing' || this.inputBlocked || this.paused) return;
    if (dx === 0 && dy === 0) return;
    this.registerActivity();
    const sens = isTouch ? 0.0052 : 0.0036;
    this.cameraYaw -= dx * sens;
    this.cameraPitch = THREE.MathUtils.clamp(this.cameraPitch - dy * sens, -0.58, 0.15);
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
      burstRemaining: 0,
      decisionTimer: spec.spawnAt === 'far_end' ? 0.08 : 0.4 + Math.random() * 0.4,
      moveGoal: null,
      strafeSign: uid % 2 === 0 ? 1 : -1,
      removed: false,
    };

    this.enemies.push(runtime);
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

  /**
   * Survivor-like Auto-Aim Priority:
   * Strictly prioritizes the CLOSEST alive enemy within Miyo's maxRange
   * (preferring an unobstructed enemy over one hidden behind a street obstacle).
   */
  private findAutoAimTarget(): EnemyRuntime | null {
    const pPos = this.playerAnchor.position;
    const muzzleOrigin = new THREE.Vector3(pPos.x, 1.16, pPos.z);

    const inRange: { enemy: EnemyRuntime; dist: number; clearLos: boolean }[] = [];

    for (const e of this.enemies) {
      if (e.hp <= 0 || e.phase === 'death') continue;
      const dist = pPos.distanceTo(e.anchor.position);
      if (dist > this.playerStats.maxRange) continue;

      const targetCenter = new THREE.Vector3(e.anchor.position.x, 1.0, e.anchor.position.z);
      const dir = targetCenter.clone().sub(muzzleOrigin).normalize();
      const segDist = muzzleOrigin.distanceTo(targetCenter);
      const blocked = this.intersectObstacleAlongRay(muzzleOrigin, dir, segDist) !== null;
      inRange.push({ enemy: e, dist, clearLos: !blocked });
    }

    if (inRange.length === 0) return null;

    inRange.sort((a, b) => {
      if (a.clearLos !== b.clearLos) return a.clearLos ? -1 : 1;
      return a.dist - b.dist;
    });
    return inRange[0].enemy;
  }

  private yawFromTo(from: THREE.Vector3, to: THREE.Vector3): number {
    return Math.atan2(-(to.x - from.x), -(to.z - from.z));
  }

  private startReload(): void {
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

      case 'attack_start':
        this.phaseTimer = anim
          ? anim.playClip('Normal_Attack_Start', {
              loop: false,
              fadeSec: 0.08,
              timeScale: 1.25 * spd,
              forceRestart: true,
            })
          : 0.32 / spd;
        break;

      case 'attack_ing':
        anim?.playClip('Normal_Attack_Ing', {
          loop: false,
          fadeSec: 0.06,
          timeScale: 1.1 * spd,
          forceRestart: true,
        });
        this.phaseTimer = ATTACK_ING_DURATION / spd;
        break;

      case 'attack_delay':
        this.delayMovingVisual = false;
        this.phaseTimer = anim
          ? anim.playClip('Normal_Attack_Delay', {
              loop: false,
              fadeSec: 0.08,
              timeScale: 1.15 * spd,
              forceRestart: true,
            })
          : 0.95 / spd;
        break;

      case 'attack_end':
        this.phaseTimer = anim
          ? anim.playClip('Normal_Attack_End', {
              loop: false,
              fadeSec: 0.1,
              timeScale: 1.15 * spd,
              forceRestart: true,
            })
          : 0.55 / spd;
        break;

      case 'reload':
        this.phaseTimer = anim
          ? anim.playClip('Normal_Reload', {
              loop: false,
              fadeSec: 0.14,
              timeScale: 1.0 * spd,
              forceRestart: true,
            })
          : 2.2 / spd;
        break;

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

      case 'attack_start':
        e.phaseTimer = anim
          ? anim.playClip('Normal_Attack_Start', {
              loop: false,
              fadeSec: 0.08,
              timeScale: 1.35 * spd,
              forceRestart: true,
            })
          : 0.55;
        break;

      case 'attack_ing':
        anim?.playClip('Normal_Attack_Ing', {
          loop: false,
          fadeSec: 0.06,
          timeScale: 1.2 * spd,
          forceRestart: true,
        });
        e.phaseTimer = ENEMY_ATTACK_ING_DURATION / spd;
        break;

      case 'attack_delay':
        e.phaseTimer = anim
          ? anim.playClip('Normal_Attack_Delay', {
              loop: false,
              fadeSec: 0.08,
              timeScale: 1.55 * spd,
              forceRestart: true,
            })
          : 0.85;
        break;

      case 'attack_end':
        e.phaseTimer = anim
          ? anim.playClip('Normal_Attack_End', {
              loop: false,
              fadeSec: 0.1,
              timeScale: 1.25 * spd,
              forceRestart: true,
            })
          : 0.45;
        break;

      case 'reload':
        e.phaseTimer = anim
          ? anim.playClip('Normal_Reload', {
              loop: false,
              fadeSec: 0.14,
              timeScale: 1.0 * spd,
              forceRestart: true,
            })
          : 2.0;
        break;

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
  }

  private registerActivity(): void {
    this.idleTimer = 0;
    if (this.phase === 'standby') {
      this.enterPhase('idle');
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
      this.updateGameplay(dt, elapsed);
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

  private updateGameplay(dt: number, elapsed: number): void {
    // 0. Continuous 360° Camera Rotation from Right Analog Orb (keeps rotating while held!)
    if (!this.inputBlocked && Math.hypot(this.cameraStick.x, this.cameraStick.y) > 0.05) {
      this.registerActivity();
      this.cameraYaw -= this.cameraStick.x * CAMERA_STICK_YAW_SPEED * dt;
      this.cameraPitch = THREE.MathUtils.clamp(
        this.cameraPitch - this.cameraStick.y * CAMERA_STICK_PITCH_SPEED * dt,
        -0.58,
        0.15,
      );
    }

    const move = this.getCombinedMoveVector();
    const isMovingInput = move.mag > 0.1;

    // 1. Update Wave Director, All Active Enemies & Enemy Projectiles
    this.updateWaveAndEnemies(dt);
    this.updateEnemyBolts(dt);

    if (this.sceneMode !== 'playing') return;

    // 2. Survivor Auto-Aim Target Lock (closest enemy within Miyo's maxRange)
    const autoTarget = this.findAutoAimTarget();
    this.lockedTargetUid = autoTarget ? autoTarget.uid : -1;

    if (autoTarget && this.phase !== 'death') {
      this.targetLockRing.visible = true;
      this.targetLockRing.position.set(autoTarget.anchor.position.x, 0.04, autoTarget.anchor.position.z);
      const pulse = 1 + Math.sin(elapsed * 7.5) * 0.08;
      this.targetLockRing.scale.set(pulse, 1, pulse);
    } else {
      this.targetLockRing.visible = false;
    }

    // 3. Player Phase State Machine (True Survivor Auto-Fire: NEVER blocked by movement!)
    if (this.phase === 'death') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.finishStage('defeat');
      }
      return;
    }

    if (this.phase === 'reload') {
      // Reload CD: finishes reloading before moving or shooting
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.ammo = this.playerStats.maxAmmo;
        this.callbacks.onReloadComplete(this.ammo, this.playerStats.maxAmmo);
        this.enterPhase('idle');
      }
      return;
    }

    // Auto-reload immediately if magazine is empty and player isn't mid-shot/cooldown
    if (this.ammo <= 0 && this.phase !== 'attack_ing' && this.phase !== 'attack_delay') {
      this.startReload();
      return;
    }

    if (this.phase === 'attack_start') {
      // Allow responsive strafe movement WITHOUT cancelling auto-fire!
      if (isMovingInput) {
        this.registerActivity();
        this.applyMovementOnly(move.x, move.y, move.mag * 0.65, dt);
      }
      if (autoTarget) {
        const aimYaw = this.yawFromTo(this.playerAnchor.position, autoTarget.anchor.position);
        this.characterFacingYaw = this.lerpAngle(this.characterFacingYaw, aimYaw, Math.min(1, dt * 20));
        this.playerAnchor.rotation.y = this.characterFacingYaw;
      }
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        if (autoTarget && this.ammo > 0) {
          this.enterPhase('attack_ing');
        } else {
          this.enterPhase(isMovingInput ? 'move' : 'attack_end');
        }
      }
      return;
    }

    if (this.phase === 'attack_ing') {
      if (isMovingInput) {
        this.registerActivity();
        this.applyMovementOnly(move.x, move.y, move.mag * 0.55, dt);
      }
      if (autoTarget) {
        const aimYaw = this.yawFromTo(this.playerAnchor.position, autoTarget.anchor.position);
        this.characterFacingYaw = this.lerpAngle(this.characterFacingYaw, aimYaw, Math.min(1, dt * 22));
        this.playerAnchor.rotation.y = this.characterFacingYaw;
      }
      this.phaseTimer -= dt;

      const totalDur = ATTACK_ING_DURATION / this.playerStats.speed;
      const fireAt = ATTACK_ING_SHOT_TIME / this.playerStats.speed;
      if (!this.shotFiredThisPhase && totalDur - this.phaseTimer >= fireAt) {
        this.shotFiredThisPhase = true;
        this.fireActualBullet(autoTarget);
      }

      if (this.phaseTimer <= 0) {
        if (!this.shotFiredThisPhase) {
          this.shotFiredThisPhase = true;
          this.fireActualBullet(autoTarget);
        }
        if (this.sceneMode === 'playing') {
          this.enterPhase('attack_delay');
        }
      }
      return;
    }

    if (this.phase === 'attack_delay') {
      // Shell-ejection CD ticks down smoothly even while running/dodging with Move_Ing!
      if (isMovingInput) {
        this.registerActivity();
        this.applyMovement(move.x, move.y, move.mag, dt);
        if (!this.delayMovingVisual) {
          this.delayMovingVisual = true;
          this.activeCharacter?.animator?.playClip('Move_Ing', {
            loop: true,
            fadeSec: 0.1,
            timeScale: this.playerStats.speed,
          });
        }
      } else {
        if (this.delayMovingVisual) {
          this.delayMovingVisual = false;
          this.activeCharacter?.animator?.playClip('Normal_Attack_Delay', {
            loop: false,
            fadeSec: 0.1,
            timeScale: 1.15 * this.playerStats.speed,
          });
        }
        if (autoTarget) {
          const aimYaw = this.yawFromTo(this.playerAnchor.position, autoTarget.anchor.position);
          this.characterFacingYaw = this.lerpAngle(this.characterFacingYaw, aimYaw, Math.min(1, dt * 16));
          this.playerAnchor.rotation.y = this.characterFacingYaw;
        }
      }

      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        if (this.ammo <= 0) {
          this.startReload();
        } else if (autoTarget) {
          // Immediately snap toward nearest enemy and fire next shot (even while kiting!)
          this.characterFacingYaw = this.yawFromTo(this.playerAnchor.position, autoTarget.anchor.position);
          this.playerAnchor.rotation.y = this.characterFacingYaw;
          this.enterPhase('attack_ing');
        } else {
          this.enterPhase(isMovingInput ? 'move' : 'attack_end');
        }
      }
      return;
    }

    if (this.phase === 'attack_end') {
      if (autoTarget) {
        this.registerActivity();
        if (this.ammo <= 0) {
          this.startReload();
        } else {
          if (isMovingInput) this.applyMovementOnly(move.x, move.y, move.mag * 0.65, dt);
          this.characterFacingYaw = this.yawFromTo(this.playerAnchor.position, autoTarget.anchor.position);
          this.playerAnchor.rotation.y = this.characterFacingYaw;
          this.enterPhase('attack_start');
        }
        return;
      }
      if (isMovingInput) {
        this.registerActivity();
        this.applyMovement(move.x, move.y, move.mag, dt);
        this.enterPhase('move');
        return;
      }
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.enterPhase('idle');
      }
      return;
    }

    // Any enemy within maxRange ALWAYS triggers auto-fire — whether standing still OR moving!
    if (autoTarget) {
      this.registerActivity();
      if (this.ammo <= 0) {
        this.startReload();
        return;
      }
      if (isMovingInput) {
        this.applyMovementOnly(move.x, move.y, move.mag * 0.65, dt);
      }
      this.characterFacingYaw = this.yawFromTo(this.playerAnchor.position, autoTarget.anchor.position);
      this.playerAnchor.rotation.y = this.characterFacingYaw;
      this.enterPhase('attack_start');
      return;
    }

    // No enemy in range: Free Movement / Stop / Idle / Standby
    if (isMovingInput) {
      this.registerActivity();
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

  /** Moves player position without overriding characterFacingYaw (used while auto-aiming at enemy) */
  private applyMovementOnly(inputX: number, inputY: number, mag: number, dt: number): void {
    const moveSpeed = BASE_MOVE_SPEED * this.playerStats.speed * mag;
    const moveDir = new THREE.Vector3(inputX, 0, -inputY).normalize();
    moveDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.cameraYaw);

    const nextX = this.playerAnchor.position.x + moveDir.x * moveSpeed * dt;
    const nextZ = this.playerAnchor.position.z + moveDir.z * moveSpeed * dt;
    this.moveActorWithCollision(this.playerAnchor.position, nextX, nextZ, PLAYER_RADIUS);
  }

  private fireActualBullet(preferredTarget: EnemyRuntime | null): void {
    if (this.ammo <= 0) return;

    const target =
      preferredTarget && preferredTarget.hp > 0 && preferredTarget.phase !== 'death'
        ? preferredTarget
        : this.findAutoAimTarget();

    if (target) {
      this.characterFacingYaw = this.yawFromTo(this.playerAnchor.position, target.anchor.position);
      this.playerAnchor.rotation.y = this.characterFacingYaw;
    }

    this.ammo = Math.max(0, this.ammo - 1);
    this.emitAmmoState();
    this.callbacks.onShotFired();
    this.triggerHaptic(ImpactStyle.Light);

    const muzzleOffset = new THREE.Vector3(0.24, 1.16, -0.45).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      this.characterFacingYaw,
    );
    const startPoint = this.playerAnchor.position.clone().add(muzzleOffset);

    if (!target) {
      const forward = new THREE.Vector3(0, 0, -1).applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        this.characterFacingYaw,
      );
      const endPoint = startPoint.clone().addScaledVector(forward, this.playerStats.maxRange);
      this.spawnTracer(startPoint, endPoint, 0xffd27d);
      return;
    }

    const targetPoint = new THREE.Vector3(
      target.anchor.position.x,
      1.08,
      target.anchor.position.z,
    );
    const losOrigin = new THREE.Vector3(
      this.playerAnchor.position.x,
      1.16,
      this.playerAnchor.position.z,
    );
    const toTarget = targetPoint.clone().sub(losOrigin);
    const dist = toTarget.length();
    const dir = dist > 0.001 ? toTarget.clone().divideScalar(dist) : new THREE.Vector3(0, 0, -1);

    if (dist > this.playerStats.maxRange + 0.6) {
      const endPoint = startPoint.clone().addScaledVector(dir, this.playerStats.maxRange);
      this.spawnTracer(startPoint, endPoint, 0xffd27d);
      return;
    }

    // Check obstacle blocking only when target is not point-blank right beside Miyo
    if (dist > 0.9) {
      const obstacleHitDist = this.intersectObstacleAlongRay(losOrigin, dir, dist);
      if (obstacleHitDist !== null) {
        const endPoint = losOrigin.clone().addScaledVector(dir, obstacleHitDist);
        this.spawnTracer(startPoint, endPoint, 0xffd27d);
        this.callbacks.onCombatFeedback({ target: 'enemy', kind: 'cover_block', damage: 0 });
        return;
      }
    }

    this.spawnTracer(startPoint, targetPoint, 0xffd27d);
    this.handleEnemyHit(target);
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
      this.score += 100;
      this.callbacks.onScoreChange(this.score, this.hits);
      e.bufferedNextShot = false;
      e.burstRemaining = 0;
      this.enterEnemyPhase(e, 'death');
    }
  }

  // =========================================================================
  // Multi-Enemy AI & Wave Progression Director (No Cover/Crouching)
  // =========================================================================
  private updateWaveAndEnemies(dt: number): void {
    for (let i = this.pendingSpawns.length - 1; i >= 0; i -= 1) {
      const pending = this.pendingSpawns[i];
      pending.remainingSec -= dt;
      if (pending.remainingSec <= 0) {
        this.pendingSpawns.splice(i, 1);
        this.spawnEnemyFromSpec(pending.spec);
      }
    }

    for (let i = this.enemies.length - 1; i >= 0; i -= 1) {
      const e = this.enemies[i];
      this.updateSingleEnemyAI(e, dt);
      if (e.removed) {
        this.removeEnemyAt(i);
      }
    }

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
        this.enterEnemyPhase(e, 'idle');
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
        e.decisionTimer = 0.65 + Math.random() * 0.65;
        this.enterEnemyPhase(e, 'idle');
      }
      return;
    }

    if (e.phase === 'move_end') {
      e.facingYaw = this.lerpAngle(e.facingYaw, yawToPlayer, Math.min(1, dt * 8));
      e.anchor.rotation.y = e.facingYaw;
      e.phaseTimer -= dt;
      if (e.phaseTimer <= 0) {
        e.decisionTimer = 0.22 + Math.random() * 0.32;
        this.enterEnemyPhase(e, 'idle');
      }
      return;
    }

    if (e.phase === 'move' && e.moveGoal) {
      const toGoal = new THREE.Vector3().subVectors(e.moveGoal, e.anchor.position);
      toGoal.y = 0;
      const distGoal = toGoal.length();

      if (distGoal <= 0.55) {
        e.moveGoal = null;
        this.enterEnemyPhase(e, 'move_end');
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
        e.strafeSign *= -1;
        const sidestepX = THREE.MathUtils.clamp(
          e.anchor.position.x + e.strafeSign * 2.8,
          this.streetMap.bounds.minX + 1.2,
          this.streetMap.bounds.maxX - 1.2,
        );
        e.moveGoal = new THREE.Vector3(
          sidestepX,
          0,
          THREE.MathUtils.clamp(
            e.anchor.position.z + Math.sign(toPlayer.z || 1) * 1.6,
            this.streetMap.bounds.minZ + 1.5,
            this.streetMap.bounds.maxZ - 1.5,
          ),
        );
        return;
      }

      const moveYaw = Math.atan2(-dir.x, -dir.z);
      e.facingYaw = this.lerpAngle(e.facingYaw, moveYaw, Math.min(1, dt * 11));
      e.anchor.rotation.y = e.facingYaw;
      return;
    }

    // Idle AI Decision Making (Pursuit, Lateral Strafe & Standing Burst Fire)
    e.facingYaw = this.lerpAngle(e.facingYaw, yawToPlayer, Math.min(1, dt * 8));
    e.anchor.rotation.y = e.facingYaw;
    e.decisionTimer -= dt;
    if (e.decisionTimer > 0) return;

    if (e.ammo <= 0) {
      this.enterEnemyPhase(e, 'reload');
      return;
    }

    // Advance toward Miyo until within enemy maxRange (20 units)
    if (distToPlayer > e.stats.maxRange - 1.2) {
      const approachDist = Math.min(distToPlayer - 11.0, 8.5);
      const dir = toPlayer.clone().normalize();
      const lateral = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(
        e.strafeSign * (1.2 + Math.random() * 1.4),
      );
      e.strafeSign *= -1;
      const goal = e.anchor.position
        .clone()
        .addScaledVector(dir, Math.max(3.5, approachDist))
        .add(lateral);
      goal.x = THREE.MathUtils.clamp(goal.x, -5.8, 5.8);
      goal.z = THREE.MathUtils.clamp(
        goal.z,
        this.streetMap.bounds.minZ + 2,
        this.streetMap.bounds.maxZ - 2,
      );
      e.moveGoal = goal;
      this.enterEnemyPhase(e, 'move');
      return;
    }

    // Occasionally strafe laterally so combat stays dynamic
    if (Math.random() < 0.28) {
      e.strafeSign *= -1;
      const strafeOffset = new THREE.Vector3(-toPlayer.z, 0, toPlayer.x)
        .normalize()
        .multiplyScalar(e.strafeSign * (2.4 + Math.random() * 2.0));
      const candidate = e.anchor.position.clone().add(strafeOffset);
      candidate.x = THREE.MathUtils.clamp(
        candidate.x,
        this.streetMap.bounds.minX + 1,
        this.streetMap.bounds.maxX - 1,
      );
      candidate.z = THREE.MathUtils.clamp(
        candidate.z,
        this.streetMap.bounds.minZ + 1,
        this.streetMap.bounds.maxZ - 1,
      );
      e.moveGoal = candidate;
      this.enterEnemyPhase(e, 'move');
      return;
    }

    // Fire a 2-3 round standing burst!
    e.burstRemaining = Math.min(e.ammo, 2 + Math.floor(Math.random() * 2));
    e.bufferedNextShot = false;
    this.enterEnemyPhase(e, 'attack_start');
  }

  private fireEnemyBullet(e: EnemyRuntime): void {
    if (e.ammo <= 0) return;

    e.ammo = Math.max(0, e.ammo - 1);
    this.callbacks.onEnemyShotFired();

    const muzzleOffset = new THREE.Vector3(0.22, 1.18, -0.45).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      e.facingYaw,
    );
    const origin = e.anchor.position.clone().add(muzzleOffset);

    const aimTarget = new THREE.Vector3(
      this.playerAnchor.position.x,
      1.0,
      this.playerAnchor.position.z,
    );
    const dir = aimTarget.sub(origin).normalize();

    const spreadYaw = (Math.random() - 0.5) * 0.095;
    const spreadPitch = (Math.random() - 0.5) * 0.04;
    dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), spreadYaw);
    dir.y = THREE.MathUtils.clamp(dir.y + spreadPitch, -0.45, 0.45);
    dir.normalize();

    const boltColor = e.archetypeId === 'shiroko' ? 0x5ce8ff : 0xff7fa3;
    const boltGeo = new THREE.SphereGeometry(0.12, 8, 8);
    const boltMat = new THREE.MeshBasicMaterial({ color: boltColor });
    const mesh = new THREE.Mesh(boltGeo, boltMat);
    mesh.position.copy(origin);
    this.scene.add(mesh);

    this.spawnTracer(origin, origin.clone().addScaledVector(dir, 2.4), boltColor);

    const boltSpeed = 19.0;
    this.enemyBolts.push({
      mesh,
      attackerStats: e.stats,
      velocity: dir.multiplyScalar(boltSpeed),
      traveled: 0,
      maxRange: e.stats.maxRange,
      ttl: 1.8,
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

      if (this.boltHitsObstacle(bolt.mesh.position)) {
        this.removeEnemyBolt(i);
        continue;
      }

      const playerCenter = new THREE.Vector3(
        this.playerAnchor.position.x,
        0.96,
        this.playerAnchor.position.z,
      );
      if (bolt.mesh.position.distanceTo(playerCenter) < 0.58) {
        this.removeEnemyBolt(i);
        this.applyEnemyHitToPlayer(bolt.attackerStats);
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
      this.enterPhase('death');
    }
  }

  private intersectObstacleAlongRay(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
  ): number | null {
    let closest: number | null = null;
    const hitPt = new THREE.Vector3();

    for (const obstacle of this.streetMap.covers) {
      const box = new THREE.Box3(
        new THREE.Vector3(
          obstacle.center.x - obstacle.halfWidth,
          0,
          obstacle.center.z - obstacle.halfDepth,
        ),
        new THREE.Vector3(
          obstacle.center.x + obstacle.halfWidth,
          obstacle.height,
          obstacle.center.z + obstacle.halfDepth,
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

  private boltHitsObstacle(pos: THREE.Vector3): boolean {
    for (const obstacle of this.streetMap.covers) {
      if (
        pos.y <= obstacle.height + 0.08 &&
        Math.abs(pos.x - obstacle.center.x) <= obstacle.halfWidth + 0.1 &&
        Math.abs(pos.z - obstacle.center.z) <= obstacle.halfDepth + 0.1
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
    this.tracers.push({ line, ttl: 0.09 });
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
    this.cameraStick = { x: 0, y: 0 };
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
      const dist = 2.4;
      const desiredPos = new THREE.Vector3(
        this.playerAnchor.position.x + Math.sin(orbitAngle) * dist,
        1.14,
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

    // Survivor-like spacious third-person orbit camera around Miyo
    const orbitDist = 4.2;
    const pitchElev = THREE.MathUtils.clamp(-this.cameraPitch, 0.08, 0.62);
    const horizDist = Math.cos(pitchElev) * orbitDist;
    const heightOffset = 1.45 + Math.sin(pitchElev) * orbitDist;

    const desiredCamPos = new THREE.Vector3(
      this.playerAnchor.position.x + Math.sin(this.cameraYaw) * horizDist,
      heightOffset,
      this.playerAnchor.position.z + Math.cos(this.cameraYaw) * horizDist,
    );

    const lookAheadDir = new THREE.Vector3(-Math.sin(this.cameraYaw), 0, -Math.cos(this.cameraYaw));
    const desiredLook = new THREE.Vector3(
      this.playerAnchor.position.x + lookAheadDir.x * 1.4,
      1.05,
      this.playerAnchor.position.z + lookAheadDir.z * 1.4,
    );

    this.smoothCamPos.lerp(desiredCamPos, Math.min(1, dt * 14));
    this.smoothLookAt.lerp(desiredLook, Math.min(1, dt * 14));
    this.camera.position.copy(this.smoothCamPos);
    this.camera.lookAt(this.smoothLookAt);

    const targetFov = this.lockedTargetUid !== -1 ? 54 : 56;
    this.currentFov = THREE.MathUtils.lerp(this.currentFov, targetFov, Math.min(1, dt * 8));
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

    // Dragging on viewport (mouse or touch) rotates camera ONLY — zero manual firing
    canvas.addEventListener('pointerdown', (e) => {
      if (this.sceneMode !== 'playing' || this.inputBlocked || this.paused) return;
      this.registerActivity();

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

    canvas.addEventListener('pointermove', (e) => {
      if (this.sceneMode !== 'playing' || this.inputBlocked || this.paused) return;

      if (this.isDragging && e.pointerId === this.activeDragPointerId) {
        const dx = e.clientX - this.lastPointerX;
        const dy = e.clientY - this.lastPointerY;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.applyLookDelta(dx, dy, e.pointerType !== 'mouse');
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
