import * as THREE from 'three';

export interface CoverSpot {
  id: string;
  center: THREE.Vector3;
  halfWidth: number;
  halfDepth: number;
  height: number;
  /** Direction facing away from cover toward downrange enemies */
  frontZSign: -1 | 1;
}

export interface StreetCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface StreetMapData {
  root: THREE.Group;
  covers: CoverSpot[];
  colliders: StreetCollider[];
  bounds: StreetCollider;
}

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

export function buildJapaneseStreetMap(): StreetMapData {
  const root = new THREE.Group();
  root.name = 'JapaneseStreetMap';

  const covers: CoverSpot[] = [];
  const colliders: StreetCollider[] = [];

  const registerBoxCollider = (cx: number, cz: number, w: number, d: number) => {
    colliders.push({
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
    });
  };

  // 1. Asphalt Road & Sidewalks
  const roadLength = 100;
  const roadWidth = 11.4;
  const roadCenterZ = -18;

  const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x2d323b, roughness: 0.92 });
  const road = new THREE.Mesh(new THREE.PlaneGeometry(roadWidth, roadLength), asphaltMat);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0, roadCenterZ);
  road.receiveShadow = true;
  root.add(road);

  // Dashed white road centerline
  const paintMat = new THREE.MeshStandardMaterial({ color: 0xe9e6dc, roughness: 0.85 });
  for (let z = 24; z >= -60; z -= 5.2) {
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 2.5), paintMat);
    dash.rotation.x = -Math.PI / 2;
    dash.position.set(0, 0.015, z);
    root.add(dash);
  }

  // Side shoulder lines
  for (const side of [-1, 1]) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(0.15, roadLength), paintMat);
    line.rotation.x = -Math.PI / 2;
    line.position.set(side * 4.85, 0.015, roadCenterZ);
    root.add(line);
  }

  // Crosswalks (斑馬線)
  for (const cz of [6, -24]) {
    for (let x = -4.2; x <= 4.21; x += 1.05) {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 3.0), paintMat);
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(x, 0.018, cz);
      root.add(stripe);
    }
  }

  // Sidewalks & Curbs & Yellow Tactile Paving (導盲磚)
  const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x8b8e93, roughness: 0.88 });
  const curbMat = new THREE.MeshStandardMaterial({ color: 0xadb1b7, roughness: 0.82 });
  const tactileMat = new THREE.MeshStandardMaterial({ color: 0xd9b84a, roughness: 0.78 });

  for (const side of [-1, 1]) {
    const walk = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.16, roadLength), sidewalkMat);
    walk.position.set(side * 8.3, 0.08, roadCenterZ);
    walk.receiveShadow = true;
    root.add(walk);

    const curb = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, roadLength), curbMat);
    curb.position.set(side * 5.72, 0.09, roadCenterZ);
    curb.receiveShadow = true;
    root.add(curb);

    const tactile = new THREE.Mesh(new THREE.PlaneGeometry(0.36, roadLength - 6), tactileMat);
    tactile.rotation.x = -Math.PI / 2;
    tactile.position.set(side * 6.45, 0.165, roadCenterZ);
    root.add(tactile);
  }

  // 2. Japanese Shophouses / Townhouses along both sides
  const wallPalettes = [
    { wall: 0xd9cbb8, trim: 0x3a322e, roof: 0x253042, awning: 0x4db899 }, // Milk-tea + mint awning
    { wall: 0xc9b79f, trim: 0x2d2a32, roof: 0x1c283d, awning: 0x9c3d3d }, // Warm izakaya
    { wall: 0xd8dce0, trim: 0x2c3645, roof: 0x222c3c, awning: 0x2f5d80 }, // Konbini / shop
    { wall: 0xbfb2a1, trim: 0x3b3532, roof: 0x293241, awning: 0x6f8a6e }, // Tea house
  ];
  const signDefs = [
    { text: '喫茶みよ', bg: '#182840', fg: '#f6ebe0', border: '#82dec0' },
    { text: 'ラーメン', bg: '#7d2626', fg: '#f6ebe0', border: '#e8d3bc' },
    { text: '甘味処', bg: '#2b3d38', fg: '#f6ebe0', border: '#82dec0' },
    { text: '古書店', bg: '#2c2934', fg: '#e8d3bc', border: '#cdb193' },
    { text: '文具堂', bg: '#1e3552', fg: '#f6ebe0', border: '#82dec0' },
    { text: '商店街', bg: '#273142', fg: '#f6ebe0', border: '#e8d3bc' },
  ];

  const warmWindowMat = new THREE.MeshStandardMaterial({
    color: 0xffe4b8,
    emissive: 0xffc978,
    emissiveIntensity: 0.68,
    roughness: 0.25,
  });
  const lanternMat = new THREE.MeshStandardMaterial({
    color: 0xffe8cc,
    emissive: 0xff7f50,
    emissiveIntensity: 0.85,
    roughness: 0.4,
  });

  let signIdx = 0;
  for (const side of [-1, 1]) {
    for (let z = 18; z >= -54; z -= 8.4) {
      const palette = wallPalettes[Math.abs(Math.round(z) + side) % wallPalettes.length];
      const bWidth = 6.2;
      const bDepth = 7.4;
      const bHeight = 6.4 + ((Math.abs(Math.round(z * 3)) % 3) * 1.6);
      const bx = side * 12.2;

      const building = new THREE.Group();
      building.position.set(bx, 0.16, z);

      const body = new THREE.Mesh(
        new THREE.BoxGeometry(bWidth, bHeight, bDepth),
        new THREE.MeshStandardMaterial({ color: palette.wall, roughness: 0.86 }),
      );
      body.position.y = bHeight / 2;
      body.castShadow = true;
      body.receiveShadow = true;
      building.add(body);

      // Sloped tiled roof overhang
      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(bWidth + 0.8, 0.45, bDepth + 0.4),
        new THREE.MeshStandardMaterial({ color: palette.roof, roughness: 0.72 }),
      );
      roof.position.y = bHeight + 0.2;
      roof.castShadow = true;
      building.add(roof);

      // Ground-floor shopfront awning facing the street
      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(1.3, 0.16, bDepth - 0.6),
        new THREE.MeshStandardMaterial({ color: palette.awning, roughness: 0.65 }),
      );
      awning.position.set(-side * (bWidth / 2 + 0.55), 2.85, 0);
      awning.rotation.z = side * 0.22;
      awning.castShadow = true;
      building.add(awning);

      // Ground floor storefront window & second-floor windows
      const shopWin = new THREE.Mesh(new THREE.PlaneGeometry(bDepth - 1.8, 1.7), warmWindowMat);
      shopWin.position.set(-side * (bWidth / 2 + 0.02), 1.45, 0);
      shopWin.rotation.y = side === 1 ? -Math.PI / 2 : Math.PI / 2;
      building.add(shopWin);

      for (const wz of [-1.8, 1.8]) {
        const upWin = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.35), warmWindowMat);
        upWin.position.set(-side * (bWidth / 2 + 0.02), 4.6, wz);
        upWin.rotation.y = side === 1 ? -Math.PI / 2 : Math.PI / 2;
        building.add(upWin);
      }

      // Vertical Japanese Street Sign (突出看板)
      const sDef = signDefs[signIdx % signDefs.length];
      signIdx += 1;
      const signTex = makeSignTexture(sDef.text, sDef.bg, sDef.fg, sDef.border);
      const signMat = new THREE.MeshStandardMaterial({
        map: signTex,
        emissiveMap: signTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.45,
        roughness: 0.4,
      });
      const signBox = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.7, 0.16), signMat);
      signBox.position.set(-side * (bWidth / 2 + 0.68), 4.75, bDepth * 0.25);
      building.add(signBox);

      // Hanging paper lantern under awning
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 12), lanternMat);
      lantern.scale.set(0.85, 1.25, 0.85);
      lantern.position.set(-side * (bWidth / 2 + 0.85), 2.35, -bDepth * 0.25);
      building.add(lantern);

      root.add(building);
    }
  }

  // 3. Utility Poles (電線桿), Streetlamps & Overhead Wires
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x525760, roughness: 0.8 });
  const lampGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff0d4,
    emissive: 0xffd28a,
    emissiveIntensity: 1.4,
  });

  const poleZs = [16, 2, -12, -26, -40, -54];
  for (const side of [-1, 1]) {
    for (const pz of poleZs) {
      const px = side * 6.0;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 7.6, 10), poleMat);
      pole.position.set(px, 3.8, pz);
      pole.castShadow = true;
      root.add(pole);

      // Crossbar
      const cross = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.09, 0.09), poleMat);
      cross.position.set(px, 7.1, pz);
      root.add(cross);

      // Streetlamp arm & bulb
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.08), poleMat);
      arm.position.set(px - side * 0.6, 5.2, pz);
      root.add(arm);

      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), lampGlowMat);
      bulb.position.set(px - side * 1.15, 5.1, pz);
      root.add(bulb);
    }

    // Overhead power cables connecting poles
    const wireMat = new THREE.LineBasicMaterial({ color: 0x1d232c });
    for (const offset of [-0.45, 0.45]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < poleZs.length - 1; i += 1) {
        const z1 = poleZs[i];
        const z2 = poleZs[i + 1];
        for (let step = 0; step <= 6; step += 1) {
          const t = step / 6;
          const z = THREE.MathUtils.lerp(z1, z2, t);
          const sag = Math.sin(t * Math.PI) * 0.48;
          pts.push(new THREE.Vector3(side * 6.0 + offset, 7.05 - sag, z));
        }
      }
      const wireGeo = new THREE.BufferGeometry().setFromPoints(pts);
      root.add(new THREE.Line(wireGeo, wireMat));
    }
  }

  // 4. Japanese Vending Machines (自動販賣機) & Postbox on Sidewalks
  const vendingSpecs = [
    { x: -7.9, z: 10, color: 0x4db899 }, // Mint vending machine
    { x: 7.9, z: -4, color: 0xc94949 }, // Classic red vending machine
    { x: -7.9, z: -20, color: 0x3b6ca8 }, // Blue drink machine
    { x: 7.9, z: -34, color: 0xe8d3bc }, // Milk-tea machine
  ];
  const vendingDisplayMat = new THREE.MeshStandardMaterial({
    color: 0xeafbf4,
    emissive: 0xa4f0d6,
    emissiveIntensity: 0.75,
    roughness: 0.25,
  });

  for (const vm of vendingSpecs) {
    const group = new THREE.Group();
    group.position.set(vm.x, 0.16, vm.z);
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.95, 1.9, 1.25),
      new THREE.MeshStandardMaterial({ color: vm.color, roughness: 0.42, metalness: 0.15 }),
    );
    body.position.y = 0.95;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const facing = vm.x < 0 ? 1 : -1;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.92), vendingDisplayMat);
    screen.position.set(facing * 0.485, 1.28, 0);
    screen.rotation.y = facing === 1 ? Math.PI / 2 : -Math.PI / 2;
    group.add(screen);

    root.add(group);
    registerBoxCollider(vm.x, vm.z, 1.05, 1.35);
  }

  // Classic red Japanese Postbox
  const postbox = new THREE.Group();
  postbox.position.set(6.8, 0.16, 12.5);
  const redMat = new THREE.MeshStandardMaterial({ color: 0xc93535, roughness: 0.45 });
  const postStand = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.85, 10), redMat);
  postStand.position.y = 0.42;
  const postHead = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.42), redMat);
  postHead.position.y = 1.05;
  postHead.castShadow = true;
  postbox.add(postStand, postHead);
  root.add(postbox);
  registerBoxCollider(6.8, 12.5, 0.6, 0.6);

  // 5. Distant Vermilion Torii Gate (鳥居) framing the far end of the street
  const torii = new THREE.Group();
  torii.position.set(0, 0, -61);
  const toriiMat = new THREE.MeshStandardMaterial({ color: 0xc83e2b, roughness: 0.55 });
  const toriiCapMat = new THREE.MeshStandardMaterial({ color: 0x1c222d, roughness: 0.65 });
  for (const sx of [-3.6, 3.6]) {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 7.2, 12), toriiMat);
    pillar.position.set(sx, 3.6, 0);
    torii.add(pillar);
  }
  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.55, 0.65), toriiMat);
  topBeam.position.set(0, 7.1, 0);
  const topCap = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.24, 0.78), toriiCapMat);
  topCap.position.set(0, 7.45, 0);
  const subBeam = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.36, 0.42), toriiMat);
  subBeam.position.set(0, 5.8, 0);
  torii.add(topBeam, topCap, subBeam);
  root.add(torii);

  // 6. Tactical Street Cover Objects (掩體 — Player can hide behind them using Kneel_Idle!)
  const addCoverObject = (
    id: string,
    cx: number,
    cz: number,
    width: number,
    height: number,
    depth: number,
    style: 'concrete' | 'crates' | 'keivan' | 'planter',
  ) => {
    const group = new THREE.Group();
    group.position.set(cx, 0, cz);

    if (style === 'concrete') {
      const mat = new THREE.MeshStandardMaterial({ color: 0x8f969e, roughness: 0.85 });
      const stripe = new THREE.MeshStandardMaterial({ color: 0x82dec0, roughness: 0.5 });
      const block = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
      block.position.y = height / 2;
      block.castShadow = true;
      block.receiveShadow = true;
      const trim = new THREE.Mesh(new THREE.BoxGeometry(width + 0.02, 0.12, depth + 0.02), stripe);
      trim.position.y = height - 0.16;
      group.add(block, trim);
    } else if (style === 'crates') {
      const crateMat = new THREE.MeshStandardMaterial({ color: 0xc2a27c, roughness: 0.82 });
      const darkCrate = new THREE.MeshStandardMaterial({ color: 0x455061, roughness: 0.72 });
      const mainCrate = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), crateMat);
      mainCrate.position.y = height / 2;
      mainCrate.castShadow = true;
      mainCrate.receiveShadow = true;
      const topStrap = new THREE.Mesh(new THREE.BoxGeometry(width * 0.45, height * 0.65, depth * 0.85), darkCrate);
      topStrap.position.set(-width * 0.22, height * 0.33, 0);
      group.add(mainCrate, topStrap);
    } else if (style === 'planter') {
      const stoneMat = new THREE.MeshStandardMaterial({ color: 0xb9b0a2, roughness: 0.86 });
      const bushMat = new THREE.MeshStandardMaterial({ color: 0x3b7a5e, roughness: 0.9 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(width, height * 0.72, depth), stoneMat);
      base.position.y = (height * 0.72) / 2;
      base.castShadow = true;
      base.receiveShadow = true;
      const hedge = new THREE.Mesh(new THREE.BoxGeometry(width - 0.16, height * 0.36, depth - 0.16), bushMat);
      hedge.position.y = height * 0.82;
      hedge.castShadow = true;
      group.add(base, hedge);
    } else {
      // Compact Japanese Kei-Van (輕型廂型車)
      const vanBodyMat = new THREE.MeshStandardMaterial({ color: 0xebe3d7, roughness: 0.42, metalness: 0.18 });
      const cabinMat = new THREE.MeshStandardMaterial({ color: 0x24344d, roughness: 0.25, metalness: 0.4 });
      const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1c1f26, roughness: 0.9 });

      const lower = new THREE.Mesh(new THREE.BoxGeometry(width, height * 0.56, depth), vanBodyMat);
      lower.position.y = 0.22 + (height * 0.56) / 2;
      lower.castShadow = true;
      lower.receiveShadow = true;
      const upper = new THREE.Mesh(new THREE.BoxGeometry(width * 0.92, height * 0.42, depth * 0.84), cabinMat);
      upper.position.y = 0.22 + height * 0.56 + (height * 0.42) / 2;
      upper.castShadow = true;

      for (const wx of [-width * 0.34, width * 0.34]) {
        for (const wz of [-depth * 0.48, depth * 0.48]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.16, 14), wheelMat);
          wheel.rotation.x = Math.PI / 2;
          wheel.position.set(wx, 0.24, wz);
          group.add(wheel);
        }
      }
      group.add(lower, upper);
    }

    root.add(group);
    registerBoxCollider(cx, cz, width, depth);
    covers.push({
      id,
      center: new THREE.Vector3(cx, 0, cz),
      halfWidth: width / 2,
      halfDepth: depth / 2,
      height,
      frontZSign: -1,
    });
  };

  // Strategic street cover positions along the Japanese street
  addCoverObject('cover-barricade-left', -2.8, -3.5, 2.3, 1.05, 0.72, 'concrete');
  addCoverObject('cover-barricade-right', 2.9, -7.2, 2.4, 1.05, 0.72, 'concrete');
  addCoverObject('cover-planter-left', -4.2, -13.5, 2.1, 1.08, 0.82, 'planter');
  addCoverObject('cover-crates-center', 0.4, -17.5, 2.2, 1.02, 0.9, 'crates');
  addCoverObject('cover-keivan-right', 3.4, -23.0, 2.9, 1.48, 1.35, 'keivan');
  addCoverObject('cover-planter-mid', -3.2, -29.5, 2.3, 1.08, 0.82, 'planter');
  addCoverObject('cover-barricade-far', 1.6, -35.5, 2.5, 1.05, 0.72, 'concrete');

  return {
    root,
    covers,
    colliders,
    bounds: {
      minX: -8.2,
      maxX: 8.2,
      minZ: -52,
      maxZ: 20,
    },
  };
}
