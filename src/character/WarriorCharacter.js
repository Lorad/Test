import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Rig } from './rig.js';
import { skinFn, smooth } from './geometry.js';
import { createOutlineMaterial, toonGradient } from './materials.js';
import { createLocomotionClips } from './animations.js';
import { Locomotion } from './locomotion.js';
import { SecondaryMotion, SpringChain, Collider } from './secondary.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/*
 * Auto-rig for the static "warrior.glb" mesh (no skeleton in the file).
 * The mesh is scaled to 1.8 m and moved so the body stands at the origin facing +Z.
 * Joint positions below were measured on the mesh in that space.
 */
const MESH_SCALE = 10;
const MESH_OFFSET = V(0.09, 0, 0.13);

export const WARRIOR_BIND = {
  root: [null, [0, 0, 0]],
  hips: ['root', [0, 0.97, 0]],
  spine: ['hips', [0, 1.08, -0.01]],
  chest: ['spine', [0, 1.24, -0.02]],
  neck: ['chest', [0, 1.44, -0.03]],
  head: ['neck', [0, 1.52, -0.01]],

  'shoulder.L': ['chest', [0.06, 1.38, -0.03]],
  'upperArm.L': ['shoulder.L', [0.22, 1.36, -0.04]],
  'lowerArm.L': ['upperArm.L', [0.31, 1.12, -0.06]],
  'hand.L': ['lowerArm.L', [0.4, 1.05, 0.1]],

  'shoulder.R': ['chest', [-0.06, 1.38, -0.03]],
  'upperArm.R': ['shoulder.R', [-0.22, 1.36, -0.03]],
  'lowerArm.R': ['upperArm.R', [-0.36, 1.12, -0.02]],
  'hand.R': ['lowerArm.R', [-0.42, 0.93, 0.0]],

  'thigh.L': ['hips', [0.1, 0.9, 0]],
  'shin.L': ['thigh.L', [0.14, 0.5, -0.03]],
  'foot.L': ['shin.L', [0.17, 0.1, -0.08]],
  'toe.L': ['foot.L', [0.18, 0.03, 0.06]],

  'thigh.R': ['hips', [-0.1, 0.9, 0]],
  'shin.R': ['thigh.R', [-0.15, 0.5, 0.0]],
  'foot.R': ['shin.R', [-0.2, 0.1, -0.04]],
  'toe.R': ['foot.R', [-0.2, 0.03, 0.09]],
};

// bone -> end point of its deformation segment (defaults to the first child)
const SEG_END = {
  head: [0, 1.75, 0],
  'hand.L': [0.44, 1.02, 0.18],
  'hand.R': [-0.46, 0.85, 0.03],
  'toe.L': [0.19, 0.03, 0.16],
  'toe.R': [-0.21, 0.03, 0.19],
  'shoulder.L': null,
  'shoulder.R': null,
};
const FIRST_CHILD = {
  hips: 'spine', spine: 'chest', chest: 'neck', neck: 'head',
  'upperArm.L': 'lowerArm.L', 'lowerArm.L': 'hand.L', 'upperArm.R': 'lowerArm.R', 'lowerArm.R': 'hand.R',
  'thigh.L': 'shin.L', 'shin.L': 'foot.L', 'foot.L': 'toe.L', 'thigh.R': 'shin.R', 'shin.R': 'foot.R', 'foot.R': 'toe.R',
};

// rigid props
// blade capsule + blade plane (the blade is up to 9 cm wide but thin)
const SWORD = { a: V(-0.46, 0.79, 0.04), b: V(0.27, 0.34, 0.52), r: 0.065, rPlane: 0.105, n: V(-0.257, 0.529, 0.809).normalize(), c: V(-0.064, 0.551, 0.287), thick: 0.03 };
const SHIELD = { c: V(0.492, 1.11, 0.093), n: V(0.787, 0.117, 0.606).normalize(), r: 0.53, back: -0.06, front: 0.15 };
// hilt + cross guard + gripping fist
const HILT = { xMax: -0.29, yMin: 0.74, yMax: 0.95 };

// tunic skirt chains: angle around the body (0 = front, +PI/2 = left side)
const SKIRT = { top: 0.97, bottom: 0.58, chains: [0, Math.PI / 2, Math.PI, -Math.PI / 2] };

function segDist(p, a, b) {
  const ab = b.clone().sub(a);
  const t = THREE.MathUtils.clamp(p.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1);
  return { d: p.distanceTo(a.clone().addScaledVector(ab, t)), t };
}

export class WarriorCharacter {
  /** Loads the GLB and returns a ready character. */
  /**
   * Loads from a glTF JSON (buffer embedded as base64, no images) + a separate texture file.
   * Needs no blob:/data: fetches, so it also works in sandboxed pages with a strict CSP.
   */
  static async loadParts(gltfJsonUrl, textureUrl, opts = {}) {
    const json = await (await fetch(gltfJsonUrl)).json();
    const b64 = json.buffers[0].uri.split(',')[1];
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    delete json.buffers[0].uri;
    // assemble an in-memory GLB and parse it without any network access
    const enc = new TextEncoder().encode(JSON.stringify(json));
    const jsonLen = Math.ceil(enc.length / 4) * 4;
    const binLen = Math.ceil(bin.length / 4) * 4;
    const glb = new Uint8Array(12 + 8 + jsonLen + 8 + binLen);
    const dv = new DataView(glb.buffer);
    dv.setUint32(0, 0x46546c67, true);
    dv.setUint32(4, 2, true);
    dv.setUint32(8, glb.length, true);
    dv.setUint32(12, jsonLen, true);
    dv.setUint32(16, 0x4e4f534a, true);
    glb.fill(0x20, 20, 20 + jsonLen);
    glb.set(enc, 20);
    dv.setUint32(20 + jsonLen, binLen, true);
    dv.setUint32(24 + jsonLen, 0x004e4942, true);
    glb.set(bin, 28 + jsonLen);
    const gltf = await new GLTFLoader().parseAsync(glb.buffer, '');
    const map = await new THREE.TextureLoader().loadAsync(textureUrl);
    map.colorSpace = THREE.SRGBColorSpace;
    map.flipY = false;
    return new WarriorCharacter(gltf, { ...opts, map });
  }

  static async load(url, opts) {
    const gltf = await new GLTFLoader().loadAsync(url);
    return new WarriorCharacter(gltf, opts);
  }

  constructor(gltf, { outline = true, shading = 'pbr', map: mapOverride = null } = {}) {
    this.object = new THREE.Group();
    this.object.name = 'Warrior';
    this.rig = new Rig(WARRIOR_BIND);
    const I = (n) => this.rig.idx(n);

    // ---- source mesh -> bind space ----
    let src = null;
    gltf.scene.traverse((o) => o.isMesh && !src && (src = o));
    src.updateWorldMatrix(true, false);
    const geo = src.geometry.clone();
    geo.applyMatrix4(src.matrixWorld);
    geo.scale(MESH_SCALE, MESH_SCALE, MESH_SCALE);
    geo.translate(MESH_OFFSET.x, MESH_OFFSET.y, MESH_OFFSET.z);

    // ---- skirt chains ----
    const chainDefs = [];
    const skirtBones = SKIRT.chains.map((ang, k) => {
      const pts = [0, 1, 2, 3].map((i) => {
        const y = THREE.MathUtils.lerp(SKIRT.top, SKIRT.bottom, i / 3);
        const r = 0.16 + 0.05 * (i / 3);
        return V(Math.sin(ang) * r, y, Math.cos(ang) * r * 0.85);
      });
      const names = this.rig.addChain(`tunic${k}`, 'hips', pts);
      chainDefs.push({ bones: names, stiffness: 0.12, damping: 0.1, gravity: 0.5, radius: 0.04 });
      return names.map(I);
    });

    // ---- automatic skin weights ----
    const W = this.rig.worldBind;
    const segs = [];
    for (const name of Object.keys(WARRIOR_BIND)) {
      if (name === 'root' || SEG_END[name] === null) continue;
      const end = SEG_END[name] ? V(...SEG_END[name]) : W[FIRST_CHILD[name]];
      segs.push({ name, idx: I(name), a: W[name], b: end, side: name.endsWith('.L') ? 1 : name.endsWith('.R') ? -1 : 0, leg: /thigh|shin|foot|toe/.test(name), arm: /Arm|hand/.test(name) });
    }
    const p = new THREE.Vector3();
    this.debugBone = new Int16Array(geo.attributes.position.count);
    skinFn(geo, (x, y, z, i) => {
      p.set(x, y, z);
      // rigid props
      const sdist = segDist(p, SWORD.a, SWORD.b).d;
      if (sdist < SWORD.r || (sdist < SWORD.rPlane && Math.abs(p.clone().sub(SWORD.c).dot(SWORD.n)) < SWORD.thick)) return [[I('hand.R'), 1]];
      if (x < HILT.xMax && y > HILT.yMin && y < HILT.yMax) return [[I('hand.R'), 1]];
      const sd = p.clone().sub(SHIELD.c).dot(SHIELD.n);
      if (sd > SHIELD.back && sd < SHIELD.front && p.clone().sub(SHIELD.c).addScaledVector(SHIELD.n, -sd).length() < SHIELD.r) return [[I('lowerArm.L'), 1]];

      const cand = [];
      for (const s of segs) {
        if (s.side && Math.sign(x) !== s.side && Math.abs(x) > 0.04) continue;
        if (s.leg && y > 1.0) continue;
        if (s.arm && Math.abs(x) < 0.12) continue;
        const { d } = segDist(p, s.a, s.b);
        cand.push([s.idx, d]);
      }
      cand.sort((a, b) => a[1] - b[1]);
      const d0 = cand[0][1];
      let w = cand.slice(0, 4).map(([b, d]) => [b, Math.exp(-(((d - d0) / 0.025) ** 2))]);

      // tunic skirt: outer cloth between belt and hem follows the spring chains
      if (y < SKIRT.top && y > SKIRT.bottom - 0.04) {
        const dl = Math.min(segDist(p, W['thigh.L'], W['shin.L']).d, segDist(p, W['thigh.R'], W['shin.R']).d);
        const k = smooth(0.075, 0.12, dl) * smooth(SKIRT.top, SKIRT.top - 0.12, y);
        if (k > 0) {
          const ang = Math.atan2(x, z);
          const t = THREE.MathUtils.clamp((SKIRT.top - y) / (SKIRT.top - SKIRT.bottom), 0, 1);
          const sector = (((ang / (Math.PI / 2)) % 4) + 4) % 4;
          const c0 = Math.floor(sector) % 4, c1 = (c0 + 1) % 4, f = sector - Math.floor(sector);
          const bi = Math.min(2, Math.floor(t * 3));
          w = w.map(([b, ww]) => [b, ww * (1 - k)]);
          w.push([skirtBones[c0][bi], k * (1 - f)], [skirtBones[c1][bi], k * f]);
        }
      }
      return w;
    });
    {
      const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
      for (let i = 0; i < si.count; i++) this.debugBone[i] = sw.getX(i) >= sw.getY(i) ? si.getX(i) : si.getY(i);
    }
    geo.computeBoundingSphere();

    // ---- materials ----
    const map = mapOverride ?? src.material.map;
    this.materials = {
      pbr: new THREE.MeshStandardMaterial({ map, roughness: 0.75, metalness: 0.25 }),
      toon: new THREE.MeshToonMaterial({ map, gradientMap: toonGradient() }),
    };
    this.shading = shading;

    const skeleton = this.rig.createSkeleton();
    this.object.add(this.rig.byName.root);
    this.mesh = new THREE.SkinnedMesh(geo, this.materials[shading]);
    this.mesh.name = 'WarriorBody';
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.bind(skeleton);
    this.object.add(this.mesh);
    this.meshes = [this.mesh];
    if (outline) {
      this.outlineMesh = new THREE.SkinnedMesh(geo, createOutlineMaterial(0.004));
      this.outlineMesh.userData.isOutline = true;
      this.outlineMesh.frustumCulled = false;
      this.outlineMesh.visible = shading === 'toon';
      this.outlineMesh.bind(skeleton);
      this.object.add(this.outlineMesh);
    }
    this.skeleton = skeleton;

    // ---- animation ----
    this.clips = createLocomotionClips(WARRIOR_BIND);
    this.locomotion = new Locomotion(this.object, this.clips);

    // ---- secondary motion (tunic) ----
    this.secondary = new SecondaryMotion();
    const B = this.rig.byName;
    const legCols = [];
    for (const s of ['L', 'R']) {
      legCols.push(
        new Collider(B[`thigh.${s}`], V(0, -0.1, 0.0), 0.09),
        new Collider(B[`thigh.${s}`], V(0, -0.28, 0.0), 0.085),
        new Collider(B[`shin.${s}`], V(0, -0.05, 0), 0.075)
      );
    }
    this.secondary.colliders = legCols;
    for (const d of chainDefs) this.secondary.chains.push(new SpringChain(d.bones.map((n) => B[n]), d, legCols));

    this.time = 0;
    this.object.updateMatrixWorld(true);
    this.locomotion.update(0, V(0, 0, 0));
    this.object.updateMatrixWorld(true);
    this.secondary.reset();
  }

  setShading(mode) {
    this.shading = mode;
    this.mesh.material = this.materials[mode];
    if (this.outlineMesh) this.outlineMesh.visible = mode === 'toon' && this._outline !== false;
  }

  setOutline(on) {
    this._outline = on;
    if (this.outlineMesh) this.outlineMesh.visible = on && this.shading === 'toon';
  }

  /** Colors the mesh by dominant bone (debug). */
  showWeights(on = true) {
    if (!on) return this.setShading(this.shading);
    const geo = this.mesh.geometry;
    const col = new Float32Array(geo.attributes.position.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < this.debugBone.length; i++) {
      c.setHSL((this.debugBone[i] * 0.137) % 1, 0.75, 0.55);
      col.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.mesh.material = new THREE.MeshBasicMaterial({ vertexColors: true });
  }

  /** jump (optional): { air 0..1, fall 0..1, land 0..1 } */
  update(dt, localVel, jump) {
    this.time += dt;
    this.locomotion.update(dt, localVel, jump);
    this.object.updateMatrixWorld(true);
    const p = this.object.getWorldPosition(new THREE.Vector3());
    const delta = this._lastPos ? p.clone().sub(this._lastPos) : new THREE.Vector3();
    this._lastPos = p;
    this.secondary.update(dt, delta);
  }

  get animations() {
    return Object.values(this.clips);
  }
}
