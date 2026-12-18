import * as THREE from 'three';
import type { ArenaMapData } from './maps/CrossroadShoppingDistrictMap';

const SENSEI_PORTRAIT_URL = './assets/textures/sensei-portrait.png';
const SENSEI_RADIUS = 0.36;
const SENSEI_WANDER_SPEED = 1.65;

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Sensei ("老師") NPC:
 * - Zero attack power and zero defense power (non-combatant moving target)
 * - Simple placeholder body: cylinder torso + spherical head
 * - White paper sheet taped to the front of the head with the Sensei portrait illustration
 * - Slowly wanders around the playable arena while avoiding walls and obstacles
 */
export class SenseiNpc {
  readonly id = 'sensei';
  readonly attack = 0;
  readonly defense = 0;
  readonly radius = SENSEI_RADIUS;

  readonly anchor = new THREE.Group();
  readonly hitbox: THREE.Mesh;

  private readonly bodyRig = new THREE.Group();
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private facingYaw = 0;
  private wanderGoal: THREE.Vector3 | null = null;
  private waitTimer = 0.8;
  private travelTimer = 0;
  private stuckTimer = 0;
  private walkCycle = 0;

  constructor() {
    this.anchor.name = 'npc:sensei';
    this.anchor.add(this.bodyRig);

    // 1. Lightweight ground blob shadow + soft Schale sky-blue NPC ring
    const shadowGeo = new THREE.CircleGeometry(0.42, 16);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x0b0f18,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDisc.position.set(0, 0.03, 0);
    this.anchor.add(shadowDisc);
    this.disposables.push(shadowGeo, shadowMat);

    const ringGeo = new THREE.RingGeometry(0.46, 0.56, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x52c4ff,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const npcRing = new THREE.Mesh(ringGeo, ringMat);
    npcRing.position.set(0, 0.035, 0);
    this.anchor.add(npcRing);
    this.disposables.push(ringGeo, ringMat);

    // 2. Cylinder Body (一根圓柱體作為身體)
    const bodyGeo = new THREE.CylinderGeometry(0.24, 0.28, 1.12, 22);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xe6ecf5,
      roughness: 0.78,
      metalness: 0.04,
    });
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.name = 'sensei_body_cylinder';
    bodyMesh.position.set(0, 0.56, 0);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = false;
    this.bodyRig.add(bodyMesh);
    this.disposables.push(bodyGeo, bodyMat);

    // 3. Spherical Head (一個圓形的頭)
    const headGeo = new THREE.SphereGeometry(0.27, 24, 20);
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xf7f3ea,
      roughness: 0.74,
      metalness: 0.02,
    });
    const headMesh = new THREE.Mesh(headGeo, headMat);
    headMesh.name = 'sensei_head_sphere';
    headMesh.position.set(0, 1.4, 0);
    headMesh.castShadow = true;
    headMesh.receiveShadow = false;
    this.bodyRig.add(headMesh);
    this.disposables.push(headGeo, headMat);

    // 4. White Paper Sheet with Sensei Portrait stuck onto front (-Z) of the spherical head
    const paperGroup = new THREE.Group();
    paperGroup.name = 'sensei_face_paper';
    paperGroup.position.set(0, 1.39, -0.286);

    const paperBackGeo = new THREE.BoxGeometry(0.38, 0.54, 0.012);
    const paperBackMat = new THREE.MeshStandardMaterial({
      color: 0xfcfbf5,
      roughness: 0.9,
      metalness: 0,
    });
    const paperBackMesh = new THREE.Mesh(paperBackGeo, paperBackMat);
    paperBackMesh.castShadow = true;
    paperGroup.add(paperBackMesh);
    this.disposables.push(paperBackGeo, paperBackMat);

    const textureLoader = new THREE.TextureLoader();
    const portraitTex = textureLoader.load(SENSEI_PORTRAIT_URL);
    portraitTex.colorSpace = THREE.SRGBColorSpace;
    portraitTex.anisotropy = 4;

    const portraitGeo = new THREE.PlaneGeometry(0.35, 0.51);
    const portraitMat = new THREE.MeshBasicMaterial({
      map: portraitTex,
      color: 0xffffff,
    });
    const portraitMesh = new THREE.Mesh(portraitGeo, portraitMat);
    // Character forward is local -Z, so rotate plane 180 deg around Y to face -Z
    portraitMesh.position.set(0, 0, -0.0075);
    portraitMesh.rotation.y = Math.PI;
    paperGroup.add(portraitMesh);
    this.disposables.push(portraitTex, portraitGeo, portraitMat);

    // Small strip of translucent tape holding the paper to the spherical head
    const tapeGeo = new THREE.BoxGeometry(0.11, 0.045, 0.018);
    const tapeMat = new THREE.MeshBasicMaterial({
      color: 0xf3e4b8,
      transparent: true,
      opacity: 0.78,
    });
    const tapeMesh = new THREE.Mesh(tapeGeo, tapeMat);
    tapeMesh.position.set(0, 0.255, 0.004);
    tapeMesh.rotation.z = 0.08;
    paperGroup.add(tapeMesh);
    this.disposables.push(tapeGeo, tapeMat);

    this.bodyRig.add(paperGroup);

    // 5. Non-combatant Hitbox (moving target marker for future interactions)
    const hitboxGeo = new THREE.CylinderGeometry(0.42, 0.42, 1.68, 12);
    const hitboxMat = new THREE.MeshBasicMaterial({
      visible: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });
    this.hitbox = new THREE.Mesh(hitboxGeo, hitboxMat);
    this.hitbox.position.set(0, 0.84, 0);
    this.hitbox.userData.npcId = this.id;
    this.anchor.add(this.hitbox);
    this.disposables.push(hitboxGeo, hitboxMat);
  }

  resetAt(x: number, z: number, facingYaw = 0): void {
    this.anchor.position.set(x, 0, z);
    this.facingYaw = facingYaw;
    this.anchor.rotation.set(0, facingYaw, 0);
    this.bodyRig.position.set(0, 0, 0);
    this.bodyRig.rotation.set(0, 0, 0);
    this.wanderGoal = null;
    this.waitTimer = 0.65;
    this.travelTimer = 0;
    this.stuckTimer = 0;
    this.walkCycle = 0;
  }

  setVisible(visible: boolean): void {
    this.anchor.visible = visible;
  }

  update(dt: number, map: ArenaMapData): void {
    if (!this.anchor.visible) return;

    if (this.waitTimer > 0) {
      this.waitTimer -= dt;
      // Gently relax walking bob back to upright idle posture
      this.bodyRig.position.y = THREE.MathUtils.lerp(this.bodyRig.position.y, 0, Math.min(1, dt * 8));
      this.bodyRig.rotation.z = THREE.MathUtils.lerp(this.bodyRig.rotation.z, 0, Math.min(1, dt * 8));
      if (this.waitTimer <= 0) {
        this.wanderGoal = this.pickWanderGoal(map);
        this.travelTimer = 9 + Math.random() * 6;
        this.stuckTimer = 0;
      }
      return;
    }

    if (!this.wanderGoal) {
      this.wanderGoal = this.pickWanderGoal(map);
      this.travelTimer = 9 + Math.random() * 6;
      this.stuckTimer = 0;
    }

    const pos = this.anchor.position;
    const dx = this.wanderGoal.x - pos.x;
    const dz = this.wanderGoal.z - pos.z;
    const dist = Math.hypot(dx, dz);
    this.travelTimer -= dt;

    if (dist <= 0.5 || this.travelTimer <= 0) {
      this.wanderGoal = null;
      this.waitTimer = 0.9 + Math.random() * 1.7;
      return;
    }

    const dirX = dx / dist;
    const dirZ = dz / dist;
    const prevX = pos.x;
    const prevZ = pos.z;

    const b = map.bounds;
    const targetX = THREE.MathUtils.clamp(prevX + dirX * SENSEI_WANDER_SPEED * dt, b.minX + 2, b.maxX - 2);
    const targetZ = THREE.MathUtils.clamp(prevZ + dirZ * SENSEI_WANDER_SPEED * dt, b.minZ + 2, b.maxZ - 2);

    if (!map.grid.collidesAt(targetX, pos.z, this.radius)) {
      pos.x = targetX;
    }
    if (!map.grid.collidesAt(pos.x, targetZ, this.radius)) {
      pos.z = targetZ;
    }

    const movedDist = Math.hypot(pos.x - prevX, pos.z - prevZ);
    if (movedDist < 0.0025) {
      this.stuckTimer += dt;
      if (this.stuckTimer >= 0.35) {
        this.wanderGoal = this.pickWanderGoal(map);
        this.travelTimer = 9 + Math.random() * 6;
        this.stuckTimer = 0;
      }
      return;
    }

    this.stuckTimer = 0;

    // Face movement direction (-Z forward convention)
    const moveYaw = Math.atan2(-(pos.x - prevX), -(pos.z - prevZ));
    this.facingYaw = lerpAngle(this.facingYaw, moveYaw, Math.min(1, dt * 6.5));
    this.anchor.rotation.y = this.facingYaw;

    // Gentle strolling bob & sway
    this.walkCycle += dt * 5.2;
    this.bodyRig.position.y = Math.abs(Math.sin(this.walkCycle)) * 0.055;
    this.bodyRig.rotation.z = Math.sin(this.walkCycle) * 0.045;
  }

  private pickWanderGoal(map: ArenaMapData): THREE.Vector3 {
    const pos = this.anchor.position;
    const b = map.bounds;
    const margin = 4;

    // Try random clear points around Sensei's current location (8..22u away)
    for (let attempt = 0; attempt < 28; attempt += 1) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 8 + Math.random() * 14;
      const cx = THREE.MathUtils.clamp(pos.x + Math.cos(angle) * dist, b.minX + margin, b.maxX - margin);
      const cz = THREE.MathUtils.clamp(pos.z + Math.sin(angle) * dist, b.minZ + margin, b.maxZ - margin);
      if (Math.hypot(cx - pos.x, cz - pos.z) < 4) continue;
      if (!map.grid.collidesAt(cx, cz, 0.9)) {
        return new THREE.Vector3(cx, 0, cz);
      }
    }

    // Fallback: open crossroad avenues
    const fallbacks = [
      new THREE.Vector3(0, 0, -10),
      new THREE.Vector3(0, 0, 10),
      new THREE.Vector3(10, 0, 0),
      new THREE.Vector3(-10, 0, 0),
      new THREE.Vector3(0, 0, 0),
    ];
    for (const candidate of fallbacks) {
      if (!map.grid.collidesAt(candidate.x, candidate.z, 0.9)) {
        return candidate;
      }
    }
    return new THREE.Vector3(0, 0, 0);
  }

  dispose(): void {
    for (const item of this.disposables) {
      item.dispose();
    }
    this.disposables.length = 0;
  }
}
