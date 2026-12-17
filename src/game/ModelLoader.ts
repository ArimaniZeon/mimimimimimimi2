import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MiyoAnimator } from './MiyoAnimator';

export interface CharacterModelConfig {
  id: string;
  nameKey: string;
  modelPath: string | null;
  targetHeight?: number;
  rotationY?: number;
  sourceUrl?: string;
  credits?: string;
}

export interface ModelManifest {
  defaultCharacterId: string;
  characters: CharacterModelConfig[];
}

export interface LoadedCharacter {
  config: CharacterModelConfig;
  root: THREE.Group;
  animator: MiyoAnimator | null;
  clips: THREE.AnimationClip[];
  usedFallback: boolean;
}

interface CachedTemplate {
  config: CharacterModelConfig;
  normalizedModel: THREE.Object3D;
  clips: THREE.AnimationClip[];
  usedFallback: boolean;
}

export class ModelLoader {
  private gltfLoader = new GLTFLoader();
  private manifest: ModelManifest | null = null;
  private templateCache = new Map<string, CachedTemplate>();

  async loadManifest(): Promise<ModelManifest> {
    if (this.manifest) {
      return this.manifest;
    }

    const res = await fetch('./assets/models/manifest.json');
    if (!res.ok) {
      throw new Error(`Failed to fetch model manifest (${res.status})`);
    }
    this.manifest = (await res.json()) as ModelManifest;
    return this.manifest;
  }

  async loadCharacter(config: CharacterModelConfig): Promise<LoadedCharacter> {
    const cached = this.templateCache.get(config.id);
    if (cached) {
      return this.instantiateFromTemplate(cached);
    }

    const targetHeight = config.targetHeight ?? 1.55;

    if (!config.modelPath) {
      const placeholder = this.createPlaceholderRig(targetHeight);
      const tpl: CachedTemplate = {
        config,
        normalizedModel: placeholder,
        clips: [],
        usedFallback: true,
      };
      this.templateCache.set(config.id, tpl);
      return this.instantiateFromTemplate(tpl);
    }

    try {
      const gltf = await this.gltfLoader.loadAsync(config.modelPath);
      const model = gltf.scene;
      let bodyMesh: THREE.Object3D | null = null;
      let fallbackBodyMesh: THREE.Object3D | null = null;
      let hipBone: THREE.Object3D | null = null;

      model.traverse((obj) => {
        if (/SkillProp|Dron/i.test(obj.name)) {
          obj.visible = false;
        }
        if ((obj as THREE.Mesh).isMesh) {
          if (/Body$/i.test(obj.name)) {
            bodyMesh = obj;
          } else if (
            !fallbackBodyMesh &&
            !/Halo|Mouth|Weapon|SkillProp|Dron|Bag|Brazier/i.test(obj.name)
          ) {
            fallbackBodyMesh = obj;
          }
        }
        if (obj.name === 'Bip001' || (!hipBone && /Pelvis$/i.test(obj.name))) {
          hipBone = obj;
        }
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.castShadow = true;
          mesh.receiveShadow = false;
          mesh.frustumCulled = false;

          // Convert all character materials strictly to pure Unlit (MeshBasicMaterial)
          if (Array.isArray(mesh.material)) {
            const next = mesh.material.map((m) => this.toUnlitMaterial(m));
            mesh.material.forEach((m) => m.dispose());
            mesh.material = next;
          } else if (mesh.material) {
            const oldMat = mesh.material;
            mesh.material = this.toUnlitMaterial(oldMat);
            oldMat.dispose();
          }
        }
      });

      this.normalizeModel(model, bodyMesh ?? fallbackBodyMesh, hipBone, targetHeight, config.rotationY ?? Math.PI);

      const tpl: CachedTemplate = {
        config,
        normalizedModel: model,
        clips: gltf.animations,
        usedFallback: false,
      };
      this.templateCache.set(config.id, tpl);
      return this.instantiateFromTemplate(tpl);
    } catch (err) {
      console.warn(`[ModelLoader] Failed to load "${config.modelPath}", using placeholder rig.`, err);
      const placeholder = this.createPlaceholderRig(targetHeight);
      const tpl: CachedTemplate = {
        config,
        normalizedModel: placeholder,
        clips: [],
        usedFallback: true,
      };
      this.templateCache.set(config.id, tpl);
      return this.instantiateFromTemplate(tpl);
    }
  }

  /**
   * Synchronously spawns an independent animated clone of an already-loaded character ID
   * using SkeletonUtils.clone so multiple enemies animate independently!
   */
  spawnCharacterInstance(
    characterId: string,
    options?: { castShadow?: boolean },
  ): LoadedCharacter | null {
    const cached = this.templateCache.get(characterId);
    if (!cached) return null;
    return this.instantiateFromTemplate(cached, options?.castShadow ?? true);
  }

  private instantiateFromTemplate(tpl: CachedTemplate, castShadow = true): LoadedCharacter {
    const container = new THREE.Group();
    container.name = `character:${tpl.config.id}`;

    const clonedModel = tpl.usedFallback
      ? tpl.normalizedModel.clone(true)
      : SkeletonUtils.clone(tpl.normalizedModel);

    const skillProps: THREE.Object3D[] = [];
    clonedModel.traverse((obj) => {
      if (/SkillProp|Dron/i.test(obj.name)) {
        skillProps.push(obj);
        obj.visible = false;
      }
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = castShadow;
        mesh.receiveShadow = false;
        mesh.frustumCulled = false;
      }
    });

    container.add(clonedModel);

    let animator: MiyoAnimator | null = null;
    if (tpl.clips.length > 0) {
      const mixer = new THREE.AnimationMixer(clonedModel);
      animator = new MiyoAnimator(mixer, tpl.clips, skillProps);
      animator.playClip('Normal_Idle', { loop: true, fadeSec: 0 });
    }

    return {
      config: tpl.config,
      root: container,
      animator,
      clips: tpl.clips,
      usedFallback: tpl.usedFallback,
    };
  }

  private toUnlitMaterial(mat: THREE.Material): THREE.MeshBasicMaterial {
    const std = mat as THREE.MeshStandardMaterial;
    const map = std.map ?? null;
    if (map) {
      map.colorSpace = THREE.SRGBColorSpace;
      map.needsUpdate = true;
    }

    const name = mat.name || '';
    const isOverlay = /EyeMouth|Mouth|Eyebrow/i.test(name);

    return new THREE.MeshBasicMaterial({
      name,
      map,
      color: std.color ? std.color.clone() : new THREE.Color(0xffffff),
      transparent: Boolean(mat.transparent),
      opacity: typeof mat.opacity === 'number' ? mat.opacity : 1,
      alphaTest: typeof mat.alphaTest === 'number' ? mat.alphaTest : 0,
      side: mat.side ?? THREE.DoubleSide,
      depthWrite: mat.depthWrite ?? true,
      toneMapped: false,
      polygonOffset: isOverlay,
      polygonOffsetFactor: isOverlay ? -1 : 0,
      polygonOffsetUnits: isOverlay ? -1 : 0,
    });
  }

  private normalizeModel(
    model: THREE.Object3D,
    bodyMesh: THREE.Object3D | null,
    hipBone: THREE.Object3D | null,
    targetHeight: number,
    rotationY: number,
  ): void {
    model.rotation.y = rotationY;
    model.updateMatrixWorld(true);

    const measureTarget = bodyMesh ?? model;
    const box = new THREE.Box3().setFromObject(measureTarget);
    const size = new THREE.Vector3();
    box.getSize(size);

    if (size.y > 0.001) {
      const scale = targetHeight / size.y;
      model.scale.multiplyScalar(scale);
      model.updateMatrixWorld(true);
    }

    const scaledBox = new THREE.Box3().setFromObject(measureTarget);
    const center = new THREE.Vector3();
    // Center X/Z on Bip001 (pelvis bone) so asymmetric baked props/weapons never shift the body away from its hitbox!
    if (hipBone) {
      hipBone.getWorldPosition(center);
    } else {
      scaledBox.getCenter(center);
    }

    model.position.x -= center.x;
    model.position.z -= center.z;
    model.position.y -= scaledBox.min.y;
  }

  private createPlaceholderRig(targetHeight: number): THREE.Group {
    const group = new THREE.Group();
    group.name = 'character:placeholder';

    const uniformMat = new THREE.MeshBasicMaterial({ color: 0x1b2944 });
    const accentMat = new THREE.MeshBasicMaterial({ color: 0xe8d3bc });
    const skinMat = new THREE.MeshBasicMaterial({ color: 0xfde2d2 });
    const haloMat = new THREE.MeshBasicMaterial({ color: 0x82dec0 });
    const gunMat = new THREE.MeshBasicMaterial({ color: 0x272c35 });

    const legGeo = new THREE.CapsuleGeometry(0.08, 0.48, 6, 12);
    const leftLeg = new THREE.Mesh(legGeo, uniformMat);
    leftLeg.position.set(-0.11, 0.32, 0);

    const rightLeg = new THREE.Mesh(legGeo, uniformMat);
    rightLeg.position.set(0.11, 0.32, 0);

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.56, 16), accentMat);
    torso.position.set(0, 0.88, 0);

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.045, 8, 20), haloMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 1.15, 0);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 20), skinMat);
    head.position.set(0, 1.34, 0);

    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.016, 8, 32), haloMat);
    halo.rotation.x = Math.PI / 2 - 0.15;
    halo.position.set(0, 1.62, -0.02);
    halo.name = 'halo';

    const rifle = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.11, 0.68), gunMat);
    rifle.position.set(0.27, 0.94, -0.24);

    group.add(leftLeg, rightLeg, torso, collar, head, halo, rifle);
    group.scale.setScalar(targetHeight / 1.55);
    return group;
  }
}
