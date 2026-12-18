import * as THREE from 'three';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import type { ViewportMetrics } from '../core/OrientationManager';
import {
  computeMiyoStats,
  createDefaultUpgradeLevels,
  MAX_CONCURRENT_ENEMIES,
  resolveEnemyRosterRuntime,
  resolveHitDamage,
  type CombatantStats,
  type EnemyCategory,
  type EnemyStrengthTier,
} from '../core/CombatStats';
import {
  getActiveStudent,
  normalizeCanonicalName,
  pickEligibleEnemyForTier,
  pickRandomEligibleBoss,
  pickRandomEligibleElite,
  type EnemyRosterEntry,
} from '../core/CharacterRoster';
import {
  CASCADE_SPAWN_CONFIG,
  CROSSROAD_SURVIVOR_RUN,
  type SpawnDirection,
  type SurvivorRunDefinition,
} from '../core/SurvivorRunConfig';
import type { LoadedCharacter } from './ModelLoader';
import type { ArenaMapData } from './maps/CrossroadShoppingDistrictMap';
import { createArenaMap } from './maps/MapRegistry';
import { SenseiNpc } from './SenseiNpc';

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

export interface RunResultSummary {
  mapId: string;
  rank: ResultRank;
  kills: number;
  score: number;
  elapsedSec: number;
  hp: number;
  maxHp: number;
}

export interface ShooterStateSnapshot {
  kills: number;
  score: number;
  elapsedSec: number;
  hp: number;
  ammo: number;
}

export interface ShooterCallbacks {
  onAmmoChange: (ammo: number, maxAmmo: number, reloading: boolean, coolingDown: boolean) => void;
  onHpChange: (hp: number, maxHp: number) => void;
  onEnemyKilled: (
    tier: EnemyStrengthTier,
    xpReward: number,
    scoreReward: number,
    totalKills: number,
  ) => void;
  onShotFired: () => void;
  onEnemyShotFired: () => void;
  onCombatFeedback: (event: CombatFeedbackEvent) => void;
  onPlayerDamaged: (hp: number, maxHp: number) => void;
  onOutOfAmmo: () => void;
  onReloadStart: () => void;
  onReloadComplete: (ammo: number, maxAmmo: number) => void;
  onRunFinished: (summary: RunResultSummary) => void;
}

type ActionPhase =
  | 'idle'
  | 'move'
  | 'move_end'
  | 'attack_start'
  | 'attack_ing'
  | 'attack_delay'
  | 'attack_end'
  | 'attack_combined'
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
  tier: EnemyStrengthTier;
  category: EnemyCategory;
  modelId: string;
  canonicalName: string;
  xpReward: number;
  scoreReward: number;
  anchor: THREE.Group;
  hitbox: THREE.Mesh;
  tierRing: THREE.Mesh | null;
  character: LoadedCharacter | null;
  stats: CombatantStats;
  hp: number;
  ammo: number;
  facingYaw: number;
  phase: ActionPhase;
  phaseTimer: number;
  shotsPlannedInPhase: number;
  shotsFiredInPhase: number;
  ammoConsumedInAttack: boolean;
  combinedAttackClip: string | null;
  combinedAttackFireTimes: readonly number[];
  combinedAttackDuration: number;
  combinedAttackTimeScale: number;
  decisionTimer: number;
  moveGoal: THREE.Vector3 | null;
  strafeSign: number;
  animAccumDt: number;
  removed: boolean;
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

  private arenaMap: ArenaMapData;
  private sunLight: THREE.DirectionalLight | null = null;
  private blobShadowGeo: THREE.CircleGeometry;
  private blobShadowMat: THREE.MeshBasicMaterial;
  private tierRingGeo: THREE.RingGeometry;
  private tierRingMats = new Map<number, THREE.MeshBasicMaterial>();
  private playerAnchor = new THREE.Group();
  private activeCharacter: LoadedCharacter | null = null;
  private targetLockRing: THREE.Mesh;
  private senseiNpc: SenseiNpc;
  // Temporarily hide Sensei NPC from the battlefield while keeping SenseiNpc intact for future use
  private static readonly ENABLE_SENSEI_IN_BATTLE = false;

  // Cascade Endless Enemy Spawner (1 Weak1/5s -> 4 Weak1 = 1 Weak2 -> 4 Weak2 = 1 Weak3 -> 4 Weak3 = 1 random Elite -> 4 Elite = 1 random Boss)
  // Concurrent Field Caps: max 20 Weak / 5 Elite / 1 Boss
  private activePlayerCanonicalName = getActiveStudent('miyo').canonicalName;
  private playerLevel = 0;
  private weak1SpawnTimer = CASCADE_SPAWN_CONFIG.weak1IntervalSec;
  private weak1SpawnedCount = 0;
  private weak2SpawnedCount = 0;
  private weak3SpawnedCount = 0;
  private eliteSpawnedCount = 0;
  private pendingWeak2Spawns = 0;
  private pendingWeak3Spawns = 0;
  private pendingEliteSpawns = 0;
  private pendingBossSpawns = 0;
  private nextEnemyUid = 1;
  private animFrameCounter = 0;
  private enemies: EnemyRuntime[] = [];
  private enemySpawner: ((modelId: string) => LoadedCharacter | null) | null = null;

  private enemyBolts: EnemyBolt[] = [];
  private tracers: TracerBeam[] = [];

  private sceneMode: SceneMode = 'title';
  private resultRank: ResultRank = 'victory';
  private paused = false;

  // Camera & Character Orientation (Survivor-like spacious orbit camera)
  private cameraYaw = 0;
  private cameraPitch = -0.22;
  private characterFacingYaw = 0;
  private smoothCamPos = new THREE.Vector3(0, 2.4, 4.2);
  private smoothLookAt = new THREE.Vector3(0, 1.0, 0);
  private currentFov = 56;
  private inputBlocked = false;

  // Dual Input Sources (Keyboard WASD + Mobile Left Move Orb + Mobile Right Camera Orb)
  private keyMove = { up: false, down: false, left: false, right: false };
  private stickMove = { x: 0, y: 0 };
  private cameraStick = { x: 0, y: 0 };

  // Player Auto-Combat State Machine (No cover/crouch; manual reload only)
  private phase: ActionPhase = 'idle';
  private phaseTimer = 0;
  private shotsPlannedInPhase = 1;
  private shotsFiredInPhase = 0;
  private delayMovingVisual = false;
  private idleTimer = 0;
  private lockedTargetUid = -1;

  // Player Dynamic Stats & Endless Survivor Run Counters
  private playerStats: CombatantStats = computeMiyoStats(createDefaultUpgradeLevels());
  private ammo = this.playerStats.maxAmmo;
  private hp = this.playerStats.maxHp;
  private kills = 0;
  private score = 0;
  private elapsedSec = 0;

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
    this.scene.fog = new THREE.Fog(0x223047, 48, 155);

    this.camera = new THREE.PerspectiveCamera(56, 16 / 9, 0.1, 185);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);

    // Lightweight blob shadow & shared tier ring geometry for smooth endless mobile crowds
    this.blobShadowGeo = new THREE.CircleGeometry(0.42, 14);
    this.blobShadowGeo.rotateX(-Math.PI / 2);
    this.blobShadowMat = new THREE.MeshBasicMaterial({
      color: 0x0b0f18,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.tierRingGeo = new THREE.RingGeometry(0.45, 0.56, 22);
    this.tierRingGeo.rotateX(-Math.PI / 2);

    this.setupLighting();
    this.arenaMap = createArenaMap(CROSSROAD_SURVIVOR_RUN.mapId);
    this.scene.add(this.arenaMap.root);

    this.playerAnchor.position.set(0, 0, 0);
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

    this.senseiNpc = new SenseiNpc();
    this.senseiNpc.setVisible(false);
    this.scene.add(this.senseiNpc.anchor);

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
    this.scene.remove(this.senseiNpc.anchor);
    this.senseiNpc.dispose();
    this.blobShadowGeo.dispose();
    this.blobShadowMat.dispose();
    this.tierRingGeo.dispose();
    for (const mat of this.tierRingMats.values()) {
      mat.dispose();
    }
    this.tierRingMats.clear();
    this.renderer.dispose();
  }

  setEnemySpawner(spawner: (modelId: string) => LoadedCharacter | null): void {
    this.enemySpawner = spawner;
  }

  /**
   * Registers the currently controlled Student's canonical name so any matching
   * entry in Weak / Elite / Boss tiers is excluded from spawning as an enemy!
   */
  setActiveStudentName(canonicalName: string): void {
    this.activePlayerCanonicalName = normalizeCanonicalName(canonicalName);
  }

  setPlayerStats(nextStats: CombatantStats): void {
    const prevMaxAmmo = this.playerStats.maxAmmo;
    this.playerStats = { ...nextStats };

    if (this.sceneMode !== 'playing') {
      this.hp = this.playerStats.maxHp;
      this.ammo = this.playerStats.maxAmmo;
    } else {
      // Do NOT auto-heal when upgrading stats mid-run; healing is explicitly done via "Heal HP"
      this.hp = Math.min(this.playerStats.maxHp, this.hp);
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
      this.senseiNpc.setVisible(false);
      this.targetLockRing.visible = false;
      this.phase = 'idle';
      this.playerAnchor.position.set(0, 0, 0);
      this.playerAnchor.rotation.set(0, 0, 0);
      this.characterFacingYaw = 0;
      this.activeCharacter?.animator?.playClip('Victory_Start', { loop: true, fadeSec: 0.2 });
    } else if (mode === 'result') {
      this.isDragging = false;
      this.activeDragPointerId = -1;
      this.clearAllInputs();
      this.clearProjectiles();
      this.clearAllEnemies();
      this.senseiNpc.setVisible(false);
      this.targetLockRing.visible = false;
      this.playerAnchor.position.set(0, 0, 0);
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

  /** Restores Miyo's HP to 100% (called on every Level Up) */
  healToFull(): void {
    this.hp = this.playerStats.maxHp;
    this.callbacks.onHpChange(this.hp, this.playerStats.maxHp);
  }

  /** Syncs current player level (used for gentle 5-level bracket enemy scaling) */
  setPlayerLevel(level: number): void {
    this.playerLevel = Math.max(0, Math.floor(level));
  }

  startSurvivorRun(
    run: SurvivorRunDefinition = CROSSROAD_SURVIVOR_RUN,
    initial?: Partial<ShooterStateSnapshot> & { level?: number },
  ): void {
    this.playerLevel = Math.max(0, Math.floor(initial?.level ?? 0));
    this.weak1SpawnTimer = CASCADE_SPAWN_CONFIG.weak1IntervalSec;
    this.weak1SpawnedCount = 0;
    this.weak2SpawnedCount = 0;
    this.weak3SpawnedCount = 0;
    this.eliteSpawnedCount = 0;
    this.pendingWeak2Spawns = 0;
    this.pendingWeak3Spawns = 0;
    this.pendingEliteSpawns = 0;
    this.pendingBossSpawns = 0;

    this.kills = Math.max(0, initial?.kills ?? 0);
    this.score = Math.max(0, initial?.score ?? 0);
    this.elapsedSec = Math.max(0, initial?.elapsedSec ?? 0);
    this.hp = Math.max(
      1,
      Math.min(this.playerStats.maxHp, initial?.hp ?? this.playerStats.maxHp),
    );
    this.ammo = Math.max(
      0,
      Math.min(this.playerStats.maxAmmo, initial?.ammo ?? this.playerStats.maxAmmo),
    );
    this.shotsPlannedInPhase = 1;
    this.shotsFiredInPhase = 0;
    this.idleTimer = 0;
    this.lockedTargetUid = -1;
    this.cameraYaw = 0;
    this.cameraPitch = -0.22;
    this.characterFacingYaw = 0;
    this.playerAnchor.position.set(run.playerSpawn.x, 0, run.playerSpawn.z);
    this.playerAnchor.rotation.set(0, 0, 0);
    this.smoothCamPos.set(run.playerSpawn.x, 2.4, run.playerSpawn.z + 4.2);
    this.smoothLookAt.set(run.playerSpawn.x, 1.0, run.playerSpawn.z);

    this.clearProjectiles();
    this.clearAllEnemies();
    this.spawnSenseiForRun(run.playerSpawn.x, run.playerSpawn.z);

    this.enterPhase('idle');
    this.emitHudState();
  }

  private spawnSenseiForRun(originX: number, originZ: number): void {
    if (!ShooterScene.ENABLE_SENSEI_IN_BATTLE) {
      this.senseiNpc.setVisible(false);
      return;
    }
    const candidates = [
      { x: originX + 3.4, z: originZ - 5.2 },
      { x: originX - 3.4, z: originZ - 5.2 },
      { x: originX + 5.0, z: originZ },
      { x: originX, z: originZ - 6.0 },
    ];
    let spawnPos = { x: originX + 3.4, z: originZ - 5.2 };
    for (const c of candidates) {
      if (!this.collidesAt(c.x, c.z, 0.85)) {
        spawnPos = c;
        break;
      }
    }
    const facePlayerYaw = this.yawFromTo(
      new THREE.Vector3(spawnPos.x, 0, spawnPos.z),
      new THREE.Vector3(originX, 0, originZ),
    );
    this.senseiNpc.resetAt(spawnPos.x, spawnPos.z, facePlayerYaw);
    this.senseiNpc.setVisible(true);
  }

  getStateSnapshot(): ShooterStateSnapshot {
    return {
      kills: this.kills,
      score: this.score,
      elapsedSec: this.elapsedSec,
      hp: this.hp,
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
  // Endless Level-Driven Spawning & Multi-Enemy Lifecycle (500x500 Crossroad)
  // Concurrent Field Caps: max 20 Weak, max 5 Elite, max 1 Boss
  // =========================================================================
  private getTierRingMaterial(colorHex: number): THREE.MeshBasicMaterial {
    let mat = this.tierRingMats.get(colorHex);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.tierRingMats.set(colorHex, mat);
    }
    return mat;
  }

  private countAliveByCategory(): Record<EnemyCategory, number> {
    const counts: Record<EnemyCategory, number> = { weak: 0, elite: 0, boss: 0 };
    for (const e of this.enemies) {
      if (e.phase === 'death' || e.removed) continue;
      counts[e.category] += 1;
    }
    return counts;
  }

  private findValidSpawnPosition(
    direction: SpawnDirection,
    minDist: number,
    maxDist: number,
  ): { x: number; z: number } {
    const px = this.playerAnchor.position.x;
    const pz = this.playerAnchor.position.z;
    const b = this.arenaMap.bounds;

    const isClear = (x: number, z: number): boolean => {
      if (x < b.minX + 3 || x > b.maxX - 3 || z < b.minZ + 3 || z > b.maxZ - 3) return false;
      if (Math.hypot(x - px, z - pz) < 15) return false;
      if (this.arenaMap.grid.collidesAt(x, z, 1.15)) return false;
      for (const existing of this.enemies) {
        if (existing.phase === 'death') continue;
        if (Math.hypot(existing.anchor.position.x - x, existing.anchor.position.z - z) < 1.6) {
          return false;
        }
      }
      return true;
    };

    const pickAngle = (dir: SpawnDirection): number => {
      const spread = 0.62; // ~35 degrees around avenue axis
      switch (dir) {
        case 'north':
          return -Math.PI / 2 + (Math.random() - 0.5) * spread * 2;
        case 'south':
          return Math.PI / 2 + (Math.random() - 0.5) * spread * 2;
        case 'east':
          return (Math.random() - 0.5) * spread * 2;
        case 'west':
          return Math.PI + (Math.random() - 0.5) * spread * 2;
        default:
          return Math.random() * Math.PI * 2;
      }
    };

    // Pass 1: Preferred direction cone on open avenues/alleys
    for (let attempt = 0; attempt < 28; attempt += 1) {
      const angle = pickAngle(direction);
      const dist = minDist + Math.random() * Math.max(1, maxDist - minDist);
      const cx = px + Math.cos(angle) * dist;
      const cz = pz + Math.sin(angle) * dist;
      if (isClear(cx, cz)) return { x: cx, z: cz };
    }

    // Pass 2: Full 360-degree search around Miyo
    for (let attempt = 0; attempt < 36; attempt += 1) {
      const angle = (attempt / 36) * Math.PI * 2 + Math.random() * 0.15;
      const dist = minDist + Math.random() * Math.max(1, maxDist - minDist);
      const cx = px + Math.cos(angle) * dist;
      const cz = pz + Math.sin(angle) * dist;
      if (isClear(cx, cz)) return { x: cx, z: cz };
    }

    // Pass 3: Guaranteed fallback along central N/S or E/W motorway
    const fallbackDist = Math.max(22, minDist);
    const candidates = [
      { x: 0, z: THREE.MathUtils.clamp(pz - fallbackDist, b.minZ + 6, b.maxZ - 6) },
      { x: 0, z: THREE.MathUtils.clamp(pz + fallbackDist, b.minZ + 6, b.maxZ - 6) },
      { x: THREE.MathUtils.clamp(px + fallbackDist, b.minX + 6, b.maxX - 6), z: 0 },
      { x: THREE.MathUtils.clamp(px - fallbackDist, b.minX + 6, b.maxX - 6), z: 0 },
    ];
    for (const c of candidates) {
      if (!this.arenaMap.grid.collidesAt(c.x, c.z, 0.8)) return c;
    }
    return { x: 0, z: -26 };
  }

  private spawnEnemyTier(
    tier: EnemyStrengthTier,
    direction: SpawnDirection,
    minDist: number,
    maxDist: number,
  ): boolean {
    const rosterEntry = pickEligibleEnemyForTier(tier, this.activePlayerCanonicalName);
    if (!rosterEntry) {
      return false;
    }
    return this.spawnEnemyEntry(rosterEntry, direction, minDist, maxDist);
  }

  private spawnEnemyEntry(
    rosterEntry: EnemyRosterEntry,
    direction: SpawnDirection,
    minDist: number,
    maxDist: number,
  ): boolean {
    const aliveCounts = this.countAliveByCategory();
    if (aliveCounts[rosterEntry.category] >= MAX_CONCURRENT_ENEMIES[rosterEntry.category]) {
      return false;
    }

    const uid = this.nextEnemyUid++;
    const resolved = resolveEnemyRosterRuntime(rosterEntry, this.playerLevel);
    const pos = this.findValidSpawnPosition(direction, minDist, maxDist);

    const anchor = new THREE.Group();
    anchor.name = `enemy:${rosterEntry.tier}:${rosterEntry.id}:${uid}`;
    anchor.position.set(pos.x, 0, pos.z);

    // Lightweight blob shadow under each enemy (zero GPU shadow-pass cost!)
    const shadowDisc = new THREE.Mesh(this.blobShadowGeo, this.blobShadowMat);
    shadowDisc.position.set(0, 0.03, 0);
    shadowDisc.scale.setScalar(rosterEntry.visualScale);
    anchor.add(shadowDisc);

    // Ground tier indicator ring so Elite & Boss tiers stand out immediately
    let tierRing: THREE.Mesh | null = null;
    if (rosterEntry.ringColorHex !== null) {
      tierRing = new THREE.Mesh(this.tierRingGeo, this.getTierRingMaterial(rosterEntry.ringColorHex));
      tierRing.position.set(0, 0.035, 0);
      const ringScale =
        rosterEntry.category === 'boss'
          ? 1.48
          : rosterEntry.category === 'elite'
            ? 1.24
            : 0.96;
      tierRing.scale.setScalar(ringScale);
      anchor.add(tierRing);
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

    const character = this.enemySpawner ? this.enemySpawner(rosterEntry.id) : null;
    if (character) {
      character.root.scale.setScalar(rosterEntry.visualScale);
      anchor.add(character.root);
    }

    const toPlayerX = this.playerAnchor.position.x - anchor.position.x;
    const toPlayerZ = this.playerAnchor.position.z - anchor.position.z;
    const facingYaw = Math.atan2(-toPlayerX, -toPlayerZ);
    anchor.rotation.set(0, facingYaw, 0);

    this.scene.add(anchor);
    anchor.updateMatrixWorld(true);

    const detectedCombinedClip =
      rosterEntry.combinedAttackClip ??
      (character?.animator?.hasClip('Normal_Attack_Start_Ing_End') &&
      !character.animator.hasClip('Normal_Attack_Start')
        ? 'Normal_Attack_Start_Ing_End'
        : null);

    const runtime: EnemyRuntime = {
      uid,
      tier: rosterEntry.tier,
      category: rosterEntry.category,
      modelId: rosterEntry.id,
      canonicalName: rosterEntry.canonicalName,
      xpReward: resolved.xpReward,
      scoreReward: resolved.scoreReward,
      anchor,
      hitbox,
      tierRing,
      character,
      stats: resolved.stats,
      hp: resolved.stats.maxHp,
      ammo: resolved.stats.maxAmmo,
      facingYaw,
      phase: 'idle',
      phaseTimer: 0,
      shotsPlannedInPhase: 1,
      shotsFiredInPhase: 0,
      ammoConsumedInAttack: false,
      combinedAttackClip: detectedCombinedClip,
      combinedAttackFireTimes: rosterEntry.combinedAttackFireTimes,
      combinedAttackDuration: 0,
      combinedAttackTimeScale: 1.0,
      decisionTimer: 0.12 + Math.random() * 0.25,
      moveGoal: null,
      strafeSign: uid % 2 === 0 ? 1 : -1,
      animAccumDt: 0,
      removed: false,
    };

    this.enemies.push(runtime);
    this.enterEnemyPhase(runtime, 'idle');
    return true;
  }

  private removeEnemyAt(index: number): void {
    const e = this.enemies[index];
    this.scene.remove(e.anchor);
    e.hitbox.geometry.dispose();
    (e.hitbox.material as THREE.Material).dispose();
    this.enemies.splice(index, 1);
  }

  private clearAllEnemies(): void {
    for (let i = this.enemies.length - 1; i >= 0; i -= 1) {
      this.removeEnemyAt(i);
    }
  }

  /**
   * Returns true ONLY when there is no wall, cover, or street obstacle between two actors.
   * Checks both muzzle/chest height (1.12 -> 1.05) and cover/waist height (0.75 -> 0.75)
   * so low street covers (barriers, planters) and tall shop walls all block shooting.
   */
  private hasClearLineOfSight(fromPos: THREE.Vector3, toPos: THREE.Vector3): boolean {
    const horizDist = Math.hypot(toPos.x - fromPos.x, toPos.z - fromPos.z);
    if (horizDist <= 0.15) {
      return true;
    }

    const highOrigin = new THREE.Vector3(fromPos.x, 1.12, fromPos.z);
    const highTarget = new THREE.Vector3(toPos.x, 1.05, toPos.z);
    const highDelta = highTarget.sub(highOrigin);
    const highDist = highDelta.length();
    if (highDist > 0.01) {
      const highDir = highDelta.divideScalar(highDist);
      if (this.intersectObstacleAlongRay(highOrigin, highDir, highDist) !== null) {
        return false;
      }
    }

    const coverOrigin = new THREE.Vector3(fromPos.x, 0.75, fromPos.z);
    const coverTarget = new THREE.Vector3(toPos.x, 0.75, toPos.z);
    const coverDelta = coverTarget.sub(coverOrigin);
    const coverDist = coverDelta.length();
    if (coverDist > 0.01) {
      const coverDir = coverDelta.divideScalar(coverDist);
      if (this.intersectObstacleAlongRay(coverOrigin, coverDir, coverDist) !== null) {
        return false;
      }
    }

    return true;
  }

  /**
   * Survivor-like Auto-Aim Priority:
   * Strictly prioritizes the CLOSEST alive enemy within Miyo's maxRange
   * that has an unobstructed line of sight (never locks onto enemies behind walls/covers/obstacles).
   */
  private findAutoAimTarget(): EnemyRuntime | null {
    const pPos = this.playerAnchor.position;

    let closestEnemy: EnemyRuntime | null = null;
    let closestDist = Infinity;

    for (const e of this.enemies) {
      if (e.hp <= 0 || e.phase === 'death') continue;
      const dist = pPos.distanceTo(e.anchor.position);
      if (dist > this.playerStats.maxRange || dist >= closestDist) continue;
      if (!this.hasClearLineOfSight(pPos, e.anchor.position)) continue;

      closestDist = dist;
      closestEnemy = e;
    }

    return closestEnemy;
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
    this.shotsFiredInPhase = 0;
    this.shotsPlannedInPhase = Math.min(
      Math.max(1, this.ammo),
      Math.max(1, Math.floor(this.playerStats.shotsPerAttack)),
    );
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
    e.shotsFiredInPhase = 0;
    e.ammoConsumedInAttack = false;
    e.shotsPlannedInPhase = Math.max(1, Math.floor(e.stats.shotsPerAttack));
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

      case 'attack_combined': {
        // Single combined attack clip (e.g. Hoshino Terror's Normal_Attack_Start_Ing_End)
        // Plays at natural 1.0x animation speed so scripted fire timestamps (1.923s, 2.72s, ...) align frame-accurately.
        const clipName = e.combinedAttackClip || 'Normal_Attack_Start_Ing_End';
        const timeScale = 1.0;
        const duration = anim
          ? anim.playClip(clipName, {
              loop: false,
              fadeSec: 0.1,
              timeScale,
              forceRestart: true,
            })
          : 6.5;
        e.combinedAttackDuration = duration;
        e.combinedAttackTimeScale = timeScale;
        e.phaseTimer = duration;
        e.shotsPlannedInPhase =
          e.combinedAttackFireTimes.length > 0
            ? e.combinedAttackFireTimes.length
            : Math.max(1, Math.floor(e.stats.shotsPerAttack));
        break;
      }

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

    this.animFrameCounter += 1;
    const elapsed = this.clock.elapsedTime;

    if (this.sceneMode === 'playing') {
      this.elapsedSec += dt;
      this.updateGameplay(dt, elapsed);
    }

    // Keep shadow frustum centered around Miyo as she roams the 500x500 city
    if (this.sunLight) {
      const p = this.playerAnchor.position;
      this.sunLight.position.set(p.x + 14, 24, p.z + 12);
      this.sunLight.target.position.set(p.x, 0, p.z);
      this.sunLight.target.updateMatrixWorld();
    }

    if (this.activeCharacter?.animator) {
      this.activeCharacter.animator.update(dt);
    } else if (this.activeCharacter) {
      const halo = this.activeCharacter.root.getObjectByName('halo');
      if (halo) {
        halo.position.y = 1.62 + Math.sin(elapsed * 3.0) * 0.03;
      }
    }

    // Animation LOD: update far enemies (>30u) at half frame rate with accumulated dt
    const pPos = this.playerAnchor.position;
    for (const enemy of this.enemies) {
      if (!enemy.character?.animator) continue;
      enemy.animAccumDt += dt;
      const distSq = pPos.distanceToSquared(enemy.anchor.position);
      if (distSq <= 900 || ((this.animFrameCounter + enemy.uid) & 1) === 0) {
        enemy.character.animator.update(enemy.animAccumDt);
        enemy.animAccumDt = 0;
      }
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

    // 1. Update Sensei NPC (when enabled), Wave Director, All Active Enemies & Enemy Projectiles
    if (ShooterScene.ENABLE_SENSEI_IN_BATTLE) {
      this.senseiNpc.update(dt, this.arenaMap);
    }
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
        this.finishRun('defeat');
      }
      return;
    }

    if (this.phase === 'reload') {
      // Manual Reload CD: finishes reloading before moving or shooting
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.ammo = this.playerStats.maxAmmo;
        this.callbacks.onReloadComplete(this.ammo, this.playerStats.maxAmmo);
        this.enterPhase('idle');
      }
      return;
    }

    // NOTE: Auto-reload is DISABLED! When ammo === 0, player moves freely to cover/alleys and reloads manually.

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
      if (!autoTarget && this.shotsFiredInPhase === 0) {
        this.enterPhase(isMovingInput ? 'move' : 'attack_end');
        return;
      }
      if (autoTarget) {
        const aimYaw = this.yawFromTo(this.playerAnchor.position, autoTarget.anchor.position);
        this.characterFacingYaw = this.lerpAngle(this.characterFacingYaw, aimYaw, Math.min(1, dt * 22));
        this.playerAnchor.rotation.y = this.characterFacingYaw;
      }
      this.phaseTimer -= dt;

      // Multi-shot support: fires `shotsPlannedInPhase` dense bullets inside Normal_Attack_Ing
      const totalDur = ATTACK_ING_DURATION / this.playerStats.speed;
      const elapsedInPhase = Math.max(0, totalDur - this.phaseTimer);
      while (this.shotsFiredInPhase < this.shotsPlannedInPhase && this.ammo > 0) {
        const shotTime = this.computeScheduledShotTime(
          this.shotsFiredInPhase,
          this.shotsPlannedInPhase,
          totalDur,
          ATTACK_ING_SHOT_TIME / this.playerStats.speed,
        );
        if (elapsedInPhase >= shotTime) {
          this.shotsFiredInPhase += 1;
          this.fireActualBullet(autoTarget);
        } else {
          break;
        }
      }

      if (this.phaseTimer <= 0) {
        while (this.shotsFiredInPhase < this.shotsPlannedInPhase && this.ammo > 0) {
          this.shotsFiredInPhase += 1;
          this.fireActualBullet(autoTarget);
        }
        if (this.sceneMode === 'playing') {
          if (this.ammo <= 0 || !autoTarget) {
            // Out of ammo or no unobstructed target -> exit shooting cleanly without auto-reloading
            this.enterPhase(isMovingInput ? 'move' : 'attack_end');
          } else {
            this.enterPhase('attack_delay');
          }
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
        if (this.ammo > 0 && autoTarget) {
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
      if (autoTarget && this.ammo > 0) {
        this.registerActivity();
        if (isMovingInput) this.applyMovementOnly(move.x, move.y, move.mag * 0.65, dt);
        this.characterFacingYaw = this.yawFromTo(this.playerAnchor.position, autoTarget.anchor.position);
        this.playerAnchor.rotation.y = this.characterFacingYaw;
        this.enterPhase('attack_start');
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

    // Any enemy within maxRange triggers auto-fire when ammo > 0 (NEVER auto-reloads when empty!)
    if (autoTarget && this.ammo > 0) {
      this.registerActivity();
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

  private computeScheduledShotTime(
    shotIndex: number,
    totalShots: number,
    totalDuration: number,
    singleShotTime: number,
  ): number {
    if (totalShots <= 1) {
      return singleShotTime;
    }
    const startT = Math.min(singleShotTime, totalDuration * 0.12);
    const endT = totalDuration * 0.88;
    return startT + (shotIndex / (totalShots - 1)) * Math.max(0.01, endT - startT);
  }

  private fireActualBullet(preferredTarget: EnemyRuntime | null): void {
    if (this.ammo <= 0) return;

    const pPos = this.playerAnchor.position;
    let target: EnemyRuntime | null = null;
    if (
      preferredTarget &&
      preferredTarget.hp > 0 &&
      preferredTarget.phase !== 'death' &&
      pPos.distanceTo(preferredTarget.anchor.position) <= this.playerStats.maxRange + 0.6 &&
      this.hasClearLineOfSight(pPos, preferredTarget.anchor.position)
    ) {
      target = preferredTarget;
    } else {
      target = this.findAutoAimTarget();
    }

    // Never fire or waste ammo when no enemy has an unobstructed line of sight
    if (!target) return;

    this.characterFacingYaw = this.yawFromTo(pPos, target.anchor.position);
    this.playerAnchor.rotation.y = this.characterFacingYaw;

    const prevAmmo = this.ammo;
    this.ammo = Math.max(0, this.ammo - 1);
    this.emitAmmoState();
    this.callbacks.onShotFired();
    this.triggerHaptic(ImpactStyle.Light);
    if (prevAmmo > 0 && this.ammo === 0) {
      this.callbacks.onOutOfAmmo();
    }

    const muzzleOffset = new THREE.Vector3(0.24, 1.16, -0.45).applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      this.characterFacingYaw,
    );
    const startPoint = pPos.clone().add(muzzleOffset);
    const targetPoint = new THREE.Vector3(
      target.anchor.position.x,
      1.08,
      target.anchor.position.z,
    );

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
    this.triggerHaptic(res.crit ? ImpactStyle.Heavy : ImpactStyle.Medium);

    const kind: CombatFeedbackKind = res.crit ? 'crit' : res.guarded ? 'guard' : 'hit';
    this.callbacks.onCombatFeedback({ target: 'enemy', kind, damage: res.damage });

    if (e.hp <= 0) {
      this.kills += 1;
      this.score += e.scoreReward;
      this.enterEnemyPhase(e, 'death');
      this.callbacks.onEnemyKilled(e.tier, e.xpReward, e.scoreReward, this.kills);
    }
  }

  // =========================================================================
  // Endless Level-Driven Spawn Director & Multi-Enemy AI (Caps: 20/5/1)
  // =========================================================================
  private flushPendingCascadeSpawns(counts: Record<EnemyCategory, number>): void {
    let progressed = true;
    while (progressed) {
      progressed = false;

      // 0. Pending random Boss (pooled across Boss1..Boss3, excluding active Student; cap 1)
      while (this.pendingBossSpawns > 0 && counts.boss < MAX_CONCURRENT_ENEMIES.boss) {
        const bossEntry = pickRandomEligibleBoss(this.activePlayerCanonicalName);
        if (!bossEntry) {
          this.pendingBossSpawns = 0;
          break;
        }
        if (this.spawnEnemyEntry(bossEntry, 'around', 28, 42)) {
          this.pendingBossSpawns -= 1;
          counts.boss += 1;
          progressed = true;
        } else {
          break;
        }
      }

      // 1. Pending random Elite (pooled across Elite1..Elite3, excluding active Student; every 4 Elite -> +1 random Boss)
      while (this.pendingEliteSpawns > 0 && counts.elite < MAX_CONCURRENT_ENEMIES.elite) {
        const eliteEntry = pickRandomEligibleElite(this.activePlayerCanonicalName);
        if (!eliteEntry) {
          this.pendingEliteSpawns = 0;
          break;
        }
        if (this.spawnEnemyEntry(eliteEntry, 'around', 26, 40)) {
          this.pendingEliteSpawns -= 1;
          counts.elite += 1;
          this.eliteSpawnedCount += 1;
          if (this.eliteSpawnedCount >= CASCADE_SPAWN_CONFIG.elitePerBoss) {
            this.eliteSpawnedCount -= CASCADE_SPAWN_CONFIG.elitePerBoss;
            this.pendingBossSpawns += 1;
          }
          progressed = true;
        } else {
          break;
        }
      }

      // 2. Pending random Weak3 (every 4 Weak3 spawned -> +1 random Elite)
      while (this.pendingWeak3Spawns > 0 && counts.weak < MAX_CONCURRENT_ENEMIES.weak) {
        if (this.spawnEnemyTier('Weak3', 'around', 24, 38)) {
          this.pendingWeak3Spawns -= 1;
          counts.weak += 1;
          this.weak3SpawnedCount += 1;
          if (this.weak3SpawnedCount >= CASCADE_SPAWN_CONFIG.weak3PerElite) {
            this.weak3SpawnedCount -= CASCADE_SPAWN_CONFIG.weak3PerElite;
            this.pendingEliteSpawns += 1;
          }
          progressed = true;
        } else {
          break;
        }
      }

      // 3. Pending random Weak2 (every 4 Weak2 spawned -> +1 random Weak3)
      while (this.pendingWeak2Spawns > 0 && counts.weak < MAX_CONCURRENT_ENEMIES.weak) {
        if (this.spawnEnemyTier('Weak2', 'around', 24, 38)) {
          this.pendingWeak2Spawns -= 1;
          counts.weak += 1;
          this.weak2SpawnedCount += 1;
          if (this.weak2SpawnedCount >= CASCADE_SPAWN_CONFIG.weak2PerWeak3) {
            this.weak2SpawnedCount -= CASCADE_SPAWN_CONFIG.weak2PerWeak3;
            this.pendingWeak3Spawns += 1;
          }
          progressed = true;
        } else {
          break;
        }
      }
    }
  }

  private updateWaveAndEnemies(dt: number): void {
    const pPos = this.playerAnchor.position;

    for (let i = this.enemies.length - 1; i >= 0; i -= 1) {
      const e = this.enemies[i];
      this.updateSingleEnemyAI(e, dt);

      // Recycle far-behind enemies (>64u away) in the 200x200 city so active cap slots stay near Miyo
      if (!e.removed && e.phase !== 'death' && pPos.distanceToSquared(e.anchor.position) > 64 * 64) {
        const nextPos = this.findValidSpawnPosition('around', 28, 42);
        e.anchor.position.set(nextPos.x, 0, nextPos.z);
        e.moveGoal = null;
      }

      if (e.removed) {
        this.removeEnemyAt(i);
      }
    }

    if (this.sceneMode !== 'playing' || this.phase === 'death') {
      return;
    }

    const counts = this.countAliveByCategory();

    // Flush any queued higher-tier cascade spawns (Boss -> Elite -> Weak3 -> Weak2) first when slots are free
    this.flushPendingCascadeSpawns(counts);

    // Weak1: 1 random Weak1 every 5.0s; every 4 Weak1 -> +1 Weak2 -> every 4 Weak2 -> +1 Weak3 -> every 4 Weak3 -> +1 random Elite -> every 4 Elite -> +1 random Boss
    if (
      counts.weak < MAX_CONCURRENT_ENEMIES.weak &&
      this.pendingWeak2Spawns === 0 &&
      this.pendingWeak3Spawns === 0
    ) {
      this.weak1SpawnTimer -= dt;
      if (this.weak1SpawnTimer <= 0) {
        if (this.spawnEnemyTier('Weak1', 'around', 22, 36)) {
          counts.weak += 1;
          this.weak1SpawnedCount += 1;
          if (this.weak1SpawnedCount >= CASCADE_SPAWN_CONFIG.weak1PerWeak2) {
            this.weak1SpawnedCount -= CASCADE_SPAWN_CONFIG.weak1PerWeak2;
            this.pendingWeak2Spawns += 1;
            this.flushPendingCascadeSpawns(counts);
          }
        }
        this.weak1SpawnTimer = CASCADE_SPAWN_CONFIG.weak1IntervalSec;
      }
    } else {
      this.weak1SpawnTimer = Math.min(this.weak1SpawnTimer, CASCADE_SPAWN_CONFIG.weak1IntervalSec);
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
        if (
          distToPlayer <= e.stats.maxRange + 0.6 &&
          this.hasClearLineOfSight(e.anchor.position, this.playerAnchor.position)
        ) {
          this.enterEnemyPhase(e, 'attack_ing');
        } else {
          this.enterEnemyPhase(e, 'attack_end');
        }
      }
      return;
    }

    if (e.phase === 'attack_combined') {
      e.facingYaw = this.lerpAngle(e.facingYaw, yawToPlayer, Math.min(1, dt * 10));
      e.anchor.rotation.y = e.facingYaw;
      e.phaseTimer -= dt;

      const elapsedClipSec = Math.max(
        0,
        (e.combinedAttackDuration - e.phaseTimer) * e.combinedAttackTimeScale,
      );
      while (e.shotsFiredInPhase < e.shotsPlannedInPhase) {
        const fireTime =
          e.combinedAttackFireTimes[e.shotsFiredInPhase] ??
          this.computeScheduledShotTime(
            e.shotsFiredInPhase,
            e.shotsPlannedInPhase,
            Math.max(0.5, e.combinedAttackDuration * e.combinedAttackTimeScale),
            0.35,
          );
        if (elapsedClipSec >= fireTime) {
          e.shotsFiredInPhase += 1;
          this.fireEnemyBullet(e);
        } else {
          break;
        }
      }

      if (e.phaseTimer <= 0) {
        if (e.ammo <= 0) {
          this.enterEnemyPhase(e, 'reload');
        } else {
          e.decisionTimer = 0.65 + Math.random() * 0.65;
          this.enterEnemyPhase(e, 'idle');
        }
      }
      return;
    }

    if (e.phase === 'attack_ing') {
      if (
        e.shotsFiredInPhase === 0 &&
        !this.hasClearLineOfSight(e.anchor.position, this.playerAnchor.position)
      ) {
        this.enterEnemyPhase(e, 'attack_end');
        return;
      }
      e.facingYaw = this.lerpAngle(e.facingYaw, yawToPlayer, Math.min(1, dt * 12));
      e.anchor.rotation.y = e.facingYaw;
      e.phaseTimer -= dt;

      // Fires all `shotsPerAttack` rounds densely inside Normal_Attack_Ing (e.g. Shiroko fires 3, Hoshino Battle fires 4!)
      const totalDur = ENEMY_ATTACK_ING_DURATION / e.stats.speed;
      const elapsedInPhase = Math.max(0, totalDur - e.phaseTimer);
      while (e.shotsFiredInPhase < e.shotsPlannedInPhase) {
        const shotTime = this.computeScheduledShotTime(
          e.shotsFiredInPhase,
          e.shotsPlannedInPhase,
          totalDur,
          ENEMY_ATTACK_ING_SHOT_TIME / e.stats.speed,
        );
        if (elapsedInPhase >= shotTime) {
          e.shotsFiredInPhase += 1;
          this.fireEnemyBullet(e);
        } else {
          break;
        }
      }

      if (e.phaseTimer <= 0) {
        while (e.shotsFiredInPhase < e.shotsPlannedInPhase) {
          e.shotsFiredInPhase += 1;
          this.fireEnemyBullet(e);
        }
        this.enterEnemyPhase(e, 'attack_delay');
      }
      return;
    }

    if (e.phase === 'attack_delay') {
      e.facingYaw = this.lerpAngle(e.facingYaw, yawToPlayer, Math.min(1, dt * 10));
      e.anchor.rotation.y = e.facingYaw;
      e.phaseTimer -= dt;

      if (e.phaseTimer <= 0) {
        if (e.ammo <= 0) {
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
        // Steer cleanly around building corners in the 500x500 city
        e.strafeSign *= -1;
        const perp = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(e.strafeSign * 4.5);
        const b = this.arenaMap.bounds;
        e.moveGoal = new THREE.Vector3(
          THREE.MathUtils.clamp(e.anchor.position.x + perp.x, b.minX + 2, b.maxX - 2),
          0,
          THREE.MathUtils.clamp(e.anchor.position.z + perp.z, b.minZ + 2, b.maxZ - 2),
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

    // Advance toward Miyo until within enemy maxRange
    const hasLosToPlayer = this.hasClearLineOfSight(e.anchor.position, this.playerAnchor.position);
    if (distToPlayer > e.stats.maxRange - 1.2 || !hasLosToPlayer) {
      const desiredEngageDist = Math.max(4.5, Math.min(11.0, e.stats.maxRange * 0.65));
      const approachDist = !hasLosToPlayer
        ? Math.min(Math.max(3.5, distToPlayer * 0.55), 8.0)
        : Math.min(distToPlayer - desiredEngageDist, 9.5);
      const dir = toPlayer.clone().normalize();
      const lateralMag = !hasLosToPlayer ? 3.2 + Math.random() * 2.4 : 1.2 + Math.random() * 1.6;
      const lateral = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(e.strafeSign * lateralMag);
      e.strafeSign *= -1;
      const goal = e.anchor.position
        .clone()
        .addScaledVector(dir, Math.max(3.0, approachDist))
        .add(lateral);
      const b = this.arenaMap.bounds;
      goal.x = THREE.MathUtils.clamp(goal.x, b.minX + 2, b.maxX - 2);
      goal.z = THREE.MathUtils.clamp(goal.z, b.minZ + 2, b.maxZ - 2);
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
      const b = this.arenaMap.bounds;
      candidate.x = THREE.MathUtils.clamp(candidate.x, b.minX + 1.5, b.maxX - 1.5);
      candidate.z = THREE.MathUtils.clamp(candidate.z, b.minZ + 1.5, b.maxZ - 1.5);
      e.moveGoal = candidate;
      this.enterEnemyPhase(e, 'move');
      return;
    }

    // Execute attack sequence: combined single-clip (e.g. Hoshino Terror) or standard Start -> Ing -> Delay -> End
    if (e.combinedAttackClip) {
      this.enterEnemyPhase(e, 'attack_combined');
    } else {
      this.enterEnemyPhase(e, 'attack_start');
    }
  }

  private fireEnemyBullet(e: EnemyRuntime): void {
    if (!e.ammoConsumedInAttack && e.ammo <= 0) return;
    if (!this.hasClearLineOfSight(e.anchor.position, this.playerAnchor.position)) return;

    // Consume 1 magazine round per attack burst so multi-shot weapons (e.g. 3 ammo × 4-5 shots/attack) fire their full burst
    if (!e.ammoConsumedInAttack) {
      e.ammo = Math.max(0, e.ammo - 1);
      e.ammoConsumedInAttack = true;
    }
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

    const boltColor =
      e.modelId === 'shiroko'
        ? 0x5ce8ff
        : e.modelId === 'hoshino_terror'
          ? 0xc85cff
          : e.modelId === 'hoshino' || e.modelId === 'hoshino_battle'
            ? 0xff9cd6
            : 0xff7fa3;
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
    return this.arenaMap.grid.intersectRay(origin, dir, maxDist);
  }

  private boltHitsObstacle(pos: THREE.Vector3): boolean {
    return this.arenaMap.grid.pointHitsObstacle(pos);
  }

  private removeEnemyBolt(index: number): void {
    const bolt = this.enemyBolts[index];
    this.scene.remove(bolt.mesh);
    bolt.mesh.geometry.dispose();
    (bolt.mesh.material as THREE.Material).dispose();
    this.enemyBolts.splice(index, 1);
  }

  private finishRun(rank: ResultRank): void {
    const mapId = this.arenaMap.id;
    const kills = this.kills;
    const score = this.score;
    const elapsedSec = this.elapsedSec;
    const hp = this.hp;
    const maxHp = this.playerStats.maxHp;
    this.setSceneMode('result', rank);
    this.callbacks.onRunFinished({
      mapId,
      rank,
      kills,
      score,
      elapsedSec,
      hp,
      maxHp,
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
  }

  private moveActorWithCollision(pos: THREE.Vector3, targetX: number, targetZ: number, radius: number): void {
    const b = this.arenaMap.bounds;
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
    return this.arenaMap.grid.collidesAt(x, z, radius);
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
    sun.shadow.camera.far = 75;
    sun.shadow.camera.left = -20;
    sun.shadow.camera.right = 20;
    sun.shadow.camera.top = 20;
    sun.shadow.camera.bottom = -20;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sunLight = sun;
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
