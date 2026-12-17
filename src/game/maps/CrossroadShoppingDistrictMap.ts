import * as THREE from 'three';

export interface StreetCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface StreetObstacle {
  id: string;
  center: THREE.Vector3;
  halfWidth: number;
  halfDepth: number;
  height: number;
}

/**
 * Fast O(1) spatial hash grid for 500x500 city block collision & bullet obstacle checks.
 */
export class SpatialObstacleGrid {
  private readonly cellSize: number;
  private colliderCells = new Map<string, StreetCollider[]>();
  private obstacleCells = new Map<string, StreetObstacle[]>();

  constructor(cellSize = 20) {
    this.cellSize = cellSize;
  }

  addCollider(c: StreetCollider): void {
    const minCx = Math.floor(c.minX / this.cellSize);
    const maxCx = Math.floor(c.maxX / this.cellSize);
    const minCz = Math.floor(c.minZ / this.cellSize);
    const maxCz = Math.floor(c.maxZ / this.cellSize);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = `${cx},${cz}`;
        let list = this.colliderCells.get(key);
        if (!list) {
          list = [];
          this.colliderCells.set(key, list);
        }
        list.push(c);
      }
    }
  }

  addObstacle(o: StreetObstacle): void {
    const minCx = Math.floor((o.center.x - o.halfWidth) / this.cellSize);
    const maxCx = Math.floor((o.center.x + o.halfWidth) / this.cellSize);
    const minCz = Math.floor((o.center.z - o.halfDepth) / this.cellSize);
    const maxCz = Math.floor((o.center.z + o.halfDepth) / this.cellSize);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = `${cx},${cz}`;
        let list = this.obstacleCells.get(key);
        if (!list) {
          list = [];
          this.obstacleCells.set(key, list);
        }
        list.push(o);
      }
    }
  }

  collidesAt(x: number, z: number, radius: number): boolean {
    const minCx = Math.floor((x - radius) / this.cellSize);
    const maxCx = Math.floor((x + radius) / this.cellSize);
    const minCz = Math.floor((z - radius) / this.cellSize);
    const maxCz = Math.floor((z + radius) / this.cellSize);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const list = this.colliderCells.get(`${cx},${cz}`);
        if (!list) continue;
        for (const c of list) {
          if (
            x + radius > c.minX &&
            x - radius < c.maxX &&
            z + radius > c.minZ &&
            z - radius < c.maxZ
          ) {
            return true;
          }
        }
      }
    }
    return false;
  }

  pointHitsObstacle(pos: THREE.Vector3): boolean {
    const cx = Math.floor(pos.x / this.cellSize);
    const cz = Math.floor(pos.z / this.cellSize);
    const list = this.obstacleCells.get(`${cx},${cz}`);
    if (!list) return false;
    for (const o of list) {
      if (
        pos.y <= o.height + 0.08 &&
        Math.abs(pos.x - o.center.x) <= o.halfWidth + 0.1 &&
        Math.abs(pos.z - o.center.z) <= o.halfDepth + 0.1
      ) {
        return true;
      }
    }
    return false;
  }

  intersectRay(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): number | null {
    const endX = origin.x + dir.x * maxDist;
    const endZ = origin.z + dir.z * maxDist;
    const minCx = Math.floor(Math.min(origin.x, endX) / this.cellSize);
    const maxCx = Math.floor(Math.max(origin.x, endX) / this.cellSize);
    const minCz = Math.floor(Math.min(origin.z, endZ) / this.cellSize);
    const maxCz = Math.floor(Math.max(origin.z, endZ) / this.cellSize);

    const tested = new Set<StreetObstacle>();
    const ray = new THREE.Ray(origin, dir);
    const hitPt = new THREE.Vector3();
    let closest: number | null = null;

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const list = this.obstacleCells.get(`${cx},${cz}`);
        if (!list) continue;
        for (const o of list) {
          if (tested.has(o)) continue;
          tested.add(o);
          const box = new THREE.Box3(
            new THREE.Vector3(o.center.x - o.halfWidth, 0, o.center.z - o.halfDepth),
            new THREE.Vector3(o.center.x + o.halfWidth, o.height, o.center.z + o.halfDepth),
          );
          if (ray.intersectBox(box, hitPt)) {
            const d = origin.distanceTo(hitPt);
            if (d > 0.25 && d < maxDist && (closest === null || d < closest)) {
              closest = d;
            }
          }
        }
      }
    }
    return closest;
  }
}

export interface ArenaMapData {
  id: string;
  nameKey: string;
  size: { width: number; depth: number };
  root: THREE.Group;
  obstacles: StreetObstacle[];
  colliders: StreetCollider[];
  grid: SpatialObstacleGrid;
  bounds: StreetCollider;
}

export const MAP_ID_CROSSROAD_SHOPPING_DISTRICT = 'crossroad_shopping_district';

function makeSignTexture(text: string, bg: string, fg: string, border: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = border;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

  ctx.fillStyle = fg;
  ctx.font = 'bold 46px "Noto Sans JP", "Noto Sans TC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const chars = [...text];
  const spacing = Math.min(72, (canvas.height - 70) / Math.max(1, chars.length));
  const startY = canvas.height / 2 - ((chars.length - 1) * spacing) / 2;
  chars.forEach((ch, idx) => {
    ctx.fillText(ch, canvas.width / 2, startY + idx * spacing);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Reusable Map Asset: 「十字商店街」 (Crossroad Shopping District)
 * - Size: 500 x 500 units (-250..+250 on both X and Z)
 * - Central intersection with 4-way crossing zebra crosswalks
 * - Straight N/S/E/W motorways lined with Japanese shops, signs, awnings, lanterns
 * - Traversable narrow alleys weaving through all 4 city quadrants
 * - Built with InstancedMesh + SpatialObstacleGrid for 60 FPS mobile WebGL performance
 */
export function buildCrossroadShoppingDistrictMap(): ArenaMapData {
  const MAP_HALF = 250;
  const MAP_SIZE = 500;
  const ROAD_WIDTH = 18;
  const SIDEWALK_WIDTH = 4.2;
  const AVENUE_HALF = ROAD_WIDTH / 2 + SIDEWALK_WIDTH; // 13.2

  const root = new THREE.Group();
  root.name = 'Map:CrossroadShoppingDistrict';

  const obstacles: StreetObstacle[] = [];
  const colliders: StreetCollider[] = [];
  const grid = new SpatialObstacleGrid(22);

  const registerBox = (
    id: string,
    cx: number,
    cz: number,
    w: number,
    h: number,
    d: number,
  ) => {
    const col: StreetCollider = {
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
    };
    const obs: StreetObstacle = {
      id,
      center: new THREE.Vector3(cx, 0, cz),
      halfWidth: w / 2,
      halfDepth: d / 2,
      height: h,
    };
    colliders.push(col);
    obstacles.push(obs);
    grid.addCollider(col);
    grid.addObstacle(obs);
  };

  // =========================================================================
  // 1. Base Ground, N-S & E-W Straight Avenues, Sidewalks & Central Crosswalks
  // =========================================================================
  const alleyGroundMat = new THREE.MeshStandardMaterial({ color: 0x4b515c, roughness: 0.94 });
  const baseGround = new THREE.Mesh(new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE), alleyGroundMat);
  baseGround.rotation.x = -Math.PI / 2;
  baseGround.position.y = 0;
  baseGround.receiveShadow = true;
  root.add(baseGround);

  const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x2b303a, roughness: 0.92 });
  const roadNS = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_WIDTH, MAP_SIZE), asphaltMat);
  roadNS.rotation.x = -Math.PI / 2;
  roadNS.position.y = 0.015;
  roadNS.receiveShadow = true;
  root.add(roadNS);

  const roadEW = new THREE.Mesh(new THREE.PlaneGeometry(MAP_SIZE, ROAD_WIDTH), asphaltMat);
  roadEW.rotation.x = -Math.PI / 2;
  roadEW.position.y = 0.016;
  roadEW.receiveShadow = true;
  root.add(roadEW);

  // Sidewalk strips lining both sides of all 4 avenue arms (starting outside central intersection)
  const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x868a91, roughness: 0.88 });
  const tactileMat = new THREE.MeshStandardMaterial({ color: 0xd9b84a, roughness: 0.8 });
  const armLen = MAP_HALF - AVENUE_HALF;
  const armCenter = AVENUE_HALF + armLen / 2;

  for (const dirSign of [-1, 1]) {
    for (const side of [-1, 1]) {
      // N/S avenue sidewalks
      const swNS = new THREE.Mesh(new THREE.PlaneGeometry(SIDEWALK_WIDTH, armLen), sidewalkMat);
      swNS.rotation.x = -Math.PI / 2;
      swNS.position.set(side * (ROAD_WIDTH / 2 + SIDEWALK_WIDTH / 2), 0.028, dirSign * armCenter);
      root.add(swNS);

      const tacNS = new THREE.Mesh(new THREE.PlaneGeometry(0.36, armLen), tactileMat);
      tacNS.rotation.x = -Math.PI / 2;
      tacNS.position.set(side * (ROAD_WIDTH / 2 + 0.95), 0.032, dirSign * armCenter);
      root.add(tacNS);

      // E/W avenue sidewalks
      const swEW = new THREE.Mesh(new THREE.PlaneGeometry(armLen, SIDEWALK_WIDTH), sidewalkMat);
      swEW.rotation.x = -Math.PI / 2;
      swEW.position.set(dirSign * armCenter, 0.028, side * (ROAD_WIDTH / 2 + SIDEWALK_WIDTH / 2));
      root.add(swEW);

      const tacEW = new THREE.Mesh(new THREE.PlaneGeometry(armLen, 0.36), tactileMat);
      tacEW.rotation.x = -Math.PI / 2;
      tacEW.position.set(dirSign * armCenter, 0.032, side * (ROAD_WIDTH / 2 + 0.95));
      root.add(tacEW);
    }
  }

  // Paint Markings via InstancedMesh:
  // - Central 4-way Crossing Zebra Crosswalks (交叉斑馬線)
  // - Stop lines
  // - Dashed road centerlines extending N/S/E/W to all 4 ends
  const paintMat = new THREE.MeshBasicMaterial({ color: 0xeeebe1 });
  const paintMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  const pushPaintQuad = (x: number, z: number, w: number, d: number, y = 0.034) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(-Math.PI / 2, 0, 0);
    dummy.scale.set(w, d, 1);
    dummy.updateMatrix();
    paintMatrices.push(dummy.matrix.clone());
  };

  // 4 Crossing Zebra Crosswalks framing the central crossroad (North, South, East, West)
  for (const sign of [-1, 1]) {
    // North & South crosswalks across N/S road
    const cz = sign * (ROAD_WIDTH / 2 + 2.4);
    for (let x = -7.6; x <= 7.61; x += 1.38) {
      pushPaintQuad(x, cz, 0.72, 3.8);
    }
    // Stop line slightly behind crosswalk
    pushPaintQuad(0, sign * (ROAD_WIDTH / 2 + 5.1), ROAD_WIDTH - 1.2, 0.38);

    // East & West crosswalks across E/W road
    const cx = sign * (ROAD_WIDTH / 2 + 2.4);
    for (let z = -7.6; z <= 7.61; z += 1.38) {
      pushPaintQuad(cx, z, 3.8, 0.72);
    }
    pushPaintQuad(sign * (ROAD_WIDTH / 2 + 5.1), 0, 0.38, ROAD_WIDTH - 1.2);
  }

  // Diagonal scramble crossing stripes across the center intersection (日式交叉點斜向斑馬線!)
  const diagStripes = 7;
  for (const diagSign of [-1, 1]) {
    for (let i = -diagStripes; i <= diagStripes; i++) {
      const distAlong = i * 1.45;
      const dx = distAlong * Math.SQRT1_2;
      const dz = diagSign * distAlong * Math.SQRT1_2;
      dummy.position.set(dx, 0.035, dz);
      dummy.rotation.set(-Math.PI / 2, 0, diagSign * (Math.PI / 4));
      dummy.scale.set(0.62, 2.8, 1);
      dummy.updateMatrix();
      paintMatrices.push(dummy.matrix.clone());
    }
  }

  // Dashed white road centerlines extending straight N, S, E, W
  for (let d = 17.5; d <= MAP_HALF - 4; d += 6.2) {
    pushPaintQuad(0, -d, 0.22, 2.8);
    pushPaintQuad(0, d, 0.22, 2.8);
    pushPaintQuad(-d, 0, 2.8, 0.22);
    pushPaintQuad(d, 0, 2.8, 0.22);
  }

  // Road shoulder lines along all 4 avenue arms
  for (const dirSign of [-1, 1]) {
    for (const side of [-1, 1]) {
      pushPaintQuad(side * (ROAD_WIDTH / 2 - 0.55), dirSign * armCenter, 0.16, armLen);
      pushPaintQuad(dirSign * armCenter, side * (ROAD_WIDTH / 2 - 0.55), armLen, 0.16);
    }
  }

  const paintInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), paintMat, paintMatrices.length);
  paintMatrices.forEach((m, idx) => paintInst.setMatrixAt(idx, m));
  paintInst.instanceMatrix.needsUpdate = true;
  root.add(paintInst);

  // =========================================================================
  // 2. City Blocks, Shops & Traversable Narrow Alleys across all 4 Quadrants
  //    Using InstancedMesh for ultra-fast mobile rendering!
  // =========================================================================
  const wallColors = [0xd9cbb8, 0xc9b79f, 0xd8dce0, 0xbfb2a1];
  const awningColors = [0x4db899, 0x9c3d3d, 0x2f5d80, 0x6f8a6e];

  const wallMats = wallColors.map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.88 }));
  const awningMats = awningColors.map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.65 }));
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x232f42, roughness: 0.74 });
  const warmWindowMat = new THREE.MeshBasicMaterial({ color: 0xffdf9e });
  const lanternMat = new THREE.MeshBasicMaterial({ color: 0xff9a62 });

  const wallBuckets: THREE.Matrix4[][] = [[], [], [], []];
  const awningBuckets: THREE.Matrix4[][] = [[], [], [], []];
  const roofMatrices: THREE.Matrix4[] = [];
  const windowMatrices: THREE.Matrix4[] = [];
  const lanternMatrices: THREE.Matrix4[] = [];

  // City Grid Layout per Quadrant:
  // Starts cleanly behind sidewalks at coordinate 14.5;
  // Each cell is 24 units pitch = 18.5-unit shop block + 5.5-unit walkable narrow alley!
  // Plus occasional cross-alley plazas so players can weave freely through the shopping district.
  const GRID_START = AVENUE_HALF + 1.4; // 14.6
  const BLOCK_PITCH = 25.0;
  const ALLEY_GAP = 5.6; // Generous narrow alley width (~5.6 units) for Survivor kiting & flanking!
  const BLOCK_FOOTPRINT = BLOCK_PITCH - ALLEY_GAP; // 19.4
  const CELLS_PER_AXIS = 9; // 14.6 + 9 * 25 = 239.6 (fits neatly inside 250!)

  const signDefs = [
    { text: '喫茶みよ', bg: '#182840', fg: '#f6ebe0', border: '#82dec0' },
    { text: 'ラーメン', bg: '#7d2626', fg: '#f6ebe0', border: '#e8d3bc' },
    { text: '甘味処', bg: '#2b3d38', fg: '#f6ebe0', border: '#82dec0' },
    { text: '古書店', bg: '#2c2934', fg: '#e8d3bc', border: '#cdb193' },
    { text: '文具堂', bg: '#1e3552', fg: '#f6ebe0', border: '#82dec0' },
    { text: '商店街', bg: '#273142', fg: '#f6ebe0', border: '#e8d3bc' },
  ];
  const signMats = signDefs.map((s) => {
    const tex = makeSignTexture(s.text, s.bg, s.fg, s.border);
    return new THREE.MeshBasicMaterial({ map: tex });
  });
  const signBuckets: THREE.Matrix4[][] = signDefs.map(() => []);

  let blockCounter = 0;

  for (const qx of [-1, 1]) {
    for (const qz of [-1, 1]) {
      for (let gx = 0; gx < CELLS_PER_AXIS; gx++) {
        for (let gz = 0; gz < CELLS_PER_AXIS; gz++) {
          // Leave occasional mini alley pockets open deeper in the district for breathing room
          if (gx > 1 && gz > 1 && (gx + gz * 2) % 7 === 0) continue;

          const cx = qx * (GRID_START + gx * BLOCK_PITCH + BLOCK_FOOTPRINT / 2);
          const cz = qz * (GRID_START + gz * BLOCK_PITCH + BLOCK_FOOTPRINT / 2);

          // Split large 19.4x19.4 block into two side-by-side shophouses with a micro-gap OR keep as a solid block
          const hash = Math.abs(gx * 13 + gz * 29 + (qx > 0 ? 7 : 3) + (qz > 0 ? 11 : 5));
          const bW = BLOCK_FOOTPRINT - (hash % 3) * 0.8;
          const bD = BLOCK_FOOTPRINT - ((hash >> 1) % 3) * 0.8;
          const bH = 6.8 + (hash % 4) * 2.2;
          const paletteIdx = hash % 4;
          const awningIdx = (hash >> 2) % 4;

          // Building body
          dummy.position.set(cx, bH / 2, cz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(bW, bH, bD);
          dummy.updateMatrix();
          wallBuckets[paletteIdx].push(dummy.matrix.clone());

          // Roof overhang
          dummy.position.set(cx, bH + 0.28, cz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(bW + 0.9, 0.52, bD + 0.9);
          dummy.updateMatrix();
          roofMatrices.push(dummy.matrix.clone());

          // Register solid collider + bullet obstacle
          registerBox(`shop_${blockCounter++}`, cx, cz, bW, bH, bD);

          // Avenue-facing shopfronts (gx === 0 faces N/S avenue; gz === 0 faces E/W avenue)
          const facesNS = gx === 0;
          const facesEW = gz === 0;

          if (facesNS) {
            const faceX = cx - qx * (bW / 2 + 0.05);
            // Storefront glowing window
            dummy.position.set(faceX, 1.8, cz);
            dummy.rotation.set(0, qx === 1 ? -Math.PI / 2 : Math.PI / 2, 0);
            dummy.scale.set(bD * 0.62, 1.9, 1);
            dummy.updateMatrix();
            windowMatrices.push(dummy.matrix.clone());

            // Upper floor windows
            dummy.position.set(faceX, 4.9, cz);
            dummy.scale.set(bD * 0.56, 1.4, 1);
            dummy.updateMatrix();
            windowMatrices.push(dummy.matrix.clone());

            // Shop awning
            dummy.position.set(cx - qx * (bW / 2 + 0.72), 3.15, cz);
            dummy.rotation.set(0, 0, qx * 0.22);
            dummy.scale.set(1.5, 0.16, bD - 1.4);
            dummy.updateMatrix();
            awningBuckets[awningIdx].push(dummy.matrix.clone());

            // Hanging lantern
            dummy.position.set(cx - qx * (bW / 2 + 0.95), 2.55, cz - bD * 0.28);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(0.24, 0.34, 0.24);
            dummy.updateMatrix();
            lanternMatrices.push(dummy.matrix.clone());

            // Vertical Japanese Street Sign (突出看板)
            if (gz < 7) {
              const sIdx = (hash + gz) % signDefs.length;
              dummy.position.set(cx - qx * (bW / 2 + 0.75), 5.1, cz + bD * 0.26);
              dummy.rotation.set(0, 0, 0);
              dummy.scale.set(0.95, 2.8, 0.16);
              dummy.updateMatrix();
              signBuckets[sIdx].push(dummy.matrix.clone());
            }
          }

          if (facesEW) {
            const faceZ = cz - qz * (bD / 2 + 0.05);
            dummy.position.set(cx, 1.8, faceZ);
            dummy.rotation.set(0, qz === 1 ? Math.PI : 0, 0);
            dummy.scale.set(bW * 0.62, 1.9, 1);
            dummy.updateMatrix();
            windowMatrices.push(dummy.matrix.clone());

            dummy.position.set(cx, 4.9, faceZ);
            dummy.scale.set(bW * 0.56, 1.4, 1);
            dummy.updateMatrix();
            windowMatrices.push(dummy.matrix.clone());

            dummy.position.set(cx, 3.15, cz - qz * (bD / 2 + 0.72));
            dummy.rotation.set(-qz * 0.22, 0, 0);
            dummy.scale.set(bW - 1.4, 0.16, 1.5);
            dummy.updateMatrix();
            awningBuckets[awningIdx].push(dummy.matrix.clone());

            dummy.position.set(cx - bW * 0.28, 2.55, cz - qz * (bD / 2 + 0.95));
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(0.24, 0.34, 0.24);
            dummy.updateMatrix();
            lanternMatrices.push(dummy.matrix.clone());

            if (gx < 7) {
              const sIdx = (hash + gx + 2) % signDefs.length;
              dummy.position.set(cx + bW * 0.26, 5.1, cz - qz * (bD / 2 + 0.75));
              dummy.rotation.set(0, Math.PI / 2, 0);
              dummy.scale.set(0.95, 2.8, 0.16);
              dummy.updateMatrix();
              signBuckets[sIdx].push(dummy.matrix.clone());
            }
          }
        }
      }
    }
  }

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  const sphereGeo = new THREE.SphereGeometry(1, 8, 8);

  wallBuckets.forEach((mats, idx) => {
    if (mats.length === 0) return;
    const inst = new THREE.InstancedMesh(boxGeo, wallMats[idx], mats.length);
    mats.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    inst.receiveShadow = true;
    root.add(inst);
  });

  if (roofMatrices.length > 0) {
    const inst = new THREE.InstancedMesh(boxGeo, roofMat, roofMatrices.length);
    roofMatrices.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    root.add(inst);
  }

  awningBuckets.forEach((mats, idx) => {
    if (mats.length === 0) return;
    const inst = new THREE.InstancedMesh(boxGeo, awningMats[idx], mats.length);
    mats.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    root.add(inst);
  });

  if (windowMatrices.length > 0) {
    const inst = new THREE.InstancedMesh(planeGeo, warmWindowMat, windowMatrices.length);
    windowMatrices.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    root.add(inst);
  }

  if (lanternMatrices.length > 0) {
    const inst = new THREE.InstancedMesh(sphereGeo, lanternMat, lanternMatrices.length);
    lanternMatrices.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    root.add(inst);
  }

  signBuckets.forEach((mats, idx) => {
    if (mats.length === 0) return;
    const inst = new THREE.InstancedMesh(boxGeo, signMats[idx], mats.length);
    mats.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.instanceMatrix.needsUpdate = true;
    root.add(inst);
  });

  // =========================================================================
  // 3. Utility Streetlamps along all 4 Avenues (InstancedMesh)
  // =========================================================================
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x525760, roughness: 0.8 });
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe6b3 });
  const poleMatrices: THREE.Matrix4[] = [];
  const bulbMatrices: THREE.Matrix4[] = [];

  for (const dirSign of [-1, 1]) {
    for (const side of [-1, 1]) {
      for (let dist = 20; dist <= MAP_HALF - 16; dist += 26) {
        // N/S poles
        const px = side * (ROAD_WIDTH / 2 + 1.2);
        const pz = dirSign * dist;
        dummy.position.set(px, 3.8, pz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.14, 7.6, 0.14);
        dummy.updateMatrix();
        poleMatrices.push(dummy.matrix.clone());

        dummy.position.set(px - side * 1.1, 6.4, pz);
        dummy.scale.set(0.22, 0.22, 0.22);
        dummy.updateMatrix();
        bulbMatrices.push(dummy.matrix.clone());

        // E/W poles
        const ex = dirSign * dist;
        const ez = side * (ROAD_WIDTH / 2 + 1.2);
        dummy.position.set(ex, 3.8, ez);
        dummy.scale.set(0.14, 7.6, 0.14);
        dummy.updateMatrix();
        poleMatrices.push(dummy.matrix.clone());

        dummy.position.set(ex, 6.4, ez - side * 1.1);
        dummy.scale.set(0.22, 0.22, 0.22);
        dummy.updateMatrix();
        bulbMatrices.push(dummy.matrix.clone());
      }
    }
  }

  const poleGeo = new THREE.CylinderGeometry(1, 1.15, 1, 8);
  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, poleMatrices.length);
  poleMatrices.forEach((m, i) => poleInst.setMatrixAt(i, m));
  poleInst.instanceMatrix.needsUpdate = true;
  root.add(poleInst);

  const bulbInst = new THREE.InstancedMesh(sphereGeo, bulbMat, bulbMatrices.length);
  bulbMatrices.forEach((m, i) => bulbInst.setMatrixAt(i, m));
  bulbInst.instanceMatrix.needsUpdate = true;
  root.add(bulbInst);

  // =========================================================================
  // 4. Landmark Vermilion Torii Gates at all 4 Avenue Approaches
  // =========================================================================
  const toriiMat = new THREE.MeshStandardMaterial({ color: 0xc83e2b, roughness: 0.55 });
  const toriiCapMat = new THREE.MeshStandardMaterial({ color: 0x1c222d, roughness: 0.65 });

  const addTorii = (x: number, z: number, rotY: number) => {
    const torii = new THREE.Group();
    torii.position.set(x, 0, z);
    torii.rotation.y = rotY;
    for (const sx of [-5.2, 5.2]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 8.4, 10), toriiMat);
      pillar.position.set(sx, 4.2, 0);
      torii.add(pillar);
    }
    const topBeam = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.65, 0.78), toriiMat);
    topBeam.position.set(0, 8.2, 0);
    const topCap = new THREE.Mesh(new THREE.BoxGeometry(14.2, 0.28, 0.92), toriiCapMat);
    topCap.position.set(0, 8.6, 0);
    const subBeam = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.42, 0.5), toriiMat);
    subBeam.position.set(0, 6.7, 0);
    torii.add(topBeam, topCap, subBeam);
    root.add(torii);
  };

  addTorii(0, -76, 0);
  addTorii(0, 76, 0);
  addTorii(-76, 0, Math.PI / 2);
  addTorii(76, 0, Math.PI / 2);

  // =========================================================================
  // 5. Sparse Open Street Obstacles (Physical Colliders Only — No Crouching!)
  // =========================================================================
  const addStreetProp = (
    id: string,
    cx: number,
    cz: number,
    width: number,
    height: number,
    depth: number,
    style: 'concrete' | 'keivan' | 'planter',
  ) => {
    const group = new THREE.Group();
    group.position.set(cx, 0, cz);
    if (style === 'concrete') {
      const mat = new THREE.MeshStandardMaterial({ color: 0x8f969e, roughness: 0.85 });
      const stripe = new THREE.MeshStandardMaterial({ color: 0x82dec0, roughness: 0.5 });
      const block = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
      block.position.y = height / 2;
      const trim = new THREE.Mesh(new THREE.BoxGeometry(width + 0.02, 0.12, depth + 0.02), stripe);
      trim.position.y = height - 0.16;
      group.add(block, trim);
    } else if (style === 'planter') {
      const stoneMat = new THREE.MeshStandardMaterial({ color: 0xb9b0a2, roughness: 0.86 });
      const bushMat = new THREE.MeshStandardMaterial({ color: 0x3b7a5e, roughness: 0.9 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(width, height * 0.72, depth), stoneMat);
      base.position.y = (height * 0.72) / 2;
      const hedge = new THREE.Mesh(new THREE.BoxGeometry(width - 0.16, height * 0.36, depth - 0.16), bushMat);
      hedge.position.y = height * 0.82;
      group.add(base, hedge);
    } else {
      const vanBodyMat = new THREE.MeshStandardMaterial({ color: 0xebe3d7, roughness: 0.42 });
      const cabinMat = new THREE.MeshStandardMaterial({ color: 0x24344d, roughness: 0.3 });
      const lower = new THREE.Mesh(new THREE.BoxGeometry(width, height * 0.58, depth), vanBodyMat);
      lower.position.y = 0.2 + (height * 0.58) / 2;
      const upper = new THREE.Mesh(new THREE.BoxGeometry(width * 0.9, height * 0.4, depth * 0.84), cabinMat);
      upper.position.y = 0.2 + height * 0.58 + (height * 0.4) / 2;
      group.add(lower, upper);
    }
    root.add(group);
    registerBox(id, cx, cz, width, height, depth);
  };

  // A few spaced street props along the 4 avenues leaving central crossroad & lanes wide open
  addStreetProp('prop-north-barrier', -4.2, -24, 2.4, 1.05, 0.75, 'concrete');
  addStreetProp('prop-south-van', 4.5, 28, 2.9, 1.5, 1.4, 'keivan');
  addStreetProp('prop-east-planter', 26, -4.2, 2.2, 1.08, 0.85, 'planter');
  addStreetProp('prop-west-van', -28, 4.4, 1.4, 1.5, 2.9, 'keivan');

  return {
    id: MAP_ID_CROSSROAD_SHOPPING_DISTRICT,
    nameKey: 'ui:maps.crossroadShoppingDistrict',
    size: { width: MAP_SIZE, depth: MAP_SIZE },
    root,
    obstacles,
    colliders,
    grid,
    bounds: {
      minX: -242,
      maxX: 242,
      minZ: -242,
      maxZ: 242,
    },
  };
}
