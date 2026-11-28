import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Rig } from './rig.js';
import { normalizeGeo } from './geometry.js';
import { createMaterials, createOutlineMaterial } from './materials.js';
import { buildBody } from './parts/body.js';
import { buildHair } from './parts/hair.js';
import { buildSword } from './parts/sword.js';
import { createLocomotionClips } from './animations.js';
import { Locomotion } from './locomotion.js';
import { SecondaryMotion, SpringChain, Collider } from './secondary.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/**
 * Anime swordsman character: skinned mesh + humanoid skeleton + locomotion blend space
 * + secondary motion (hair / cloth / ribbons). Drop-in for any Three.js scene.
 *
 *   const hero = new AnimeCharacter();
 *   scene.add(hero.object);
 *   hero.update(dt, localVelocity);   // localVelocity: THREE.Vector3 (x = left, z = forward)
 */
export class AnimeCharacter {
  constructor({ outline = true, shading = 'toon' } = {}) {
    this.object = new THREE.Group();
    this.object.name = 'AnimeSwordsman';
    this.rig = new Rig();
    this.materials = createMaterials();
    this.outlineMat = createOutlineMaterial();
    this.shading = shading;

    // ---- build parts ----
    const parts = [];
    const chainDefs = [];
    const add = (geo, mat, opts = {}) => parts.push({ geo, mat, outline: opts.outline ?? true, shadow: opts.shadow ?? true });
    buildBody(this.rig, add, chainDefs);
    buildHair(this.rig, add, chainDefs);
    this.#addFeather(add);

    const skeleton = this.rig.createSkeleton();
    const rootBone = this.rig.byName.root;
    this.object.add(rootBone);

    // ---- merge per material into skinned meshes sharing one skeleton ----
    this.meshes = [];
    const byMat = new Map();
    for (const p of parts) {
      const g = normalizeGeo(p.geo);
      if (!byMat.has(p.mat)) byMat.set(p.mat, []);
      byMat.get(p.mat).push({ ...p, geo: g });
    }
    const outlineGeos = [];
    for (const [matKey, list] of byMat) {
      const geo = mergeGeometries(list.map((l) => l.geo), false);
      const mesh = new THREE.SkinnedMesh(geo, this.materials[shading][matKey]);
      mesh.name = `Body_${matKey}`;
      mesh.userData.matKey = matKey;
      mesh.castShadow = list.some((l) => l.shadow) && matKey !== 'face';
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.bind(skeleton);
      this.object.add(mesh);
      this.meshes.push(mesh);
      list.filter((l) => l.outline).forEach((l) => outlineGeos.push(l.geo));
    }
    if (outline) {
      const og = mergeGeometries(outlineGeos, false);
      this.outlineMesh = new THREE.SkinnedMesh(og, this.outlineMat);
      this.outlineMesh.name = 'Outline';
      this.outlineMesh.frustumCulled = false;
      this.outlineMesh.userData.isOutline = true;
      this.outlineMesh.bind(skeleton);
      this.object.add(this.outlineMesh);
    }
    this.skeleton = skeleton;

    // ---- sword in left hand ----
    this.sword = buildSword(this.materials[shading], this.outlineMat);
    const hand = this.rig.byName['hand.L'];
    const holder = new THREE.Group();
    holder.name = 'SwordSocket';
    holder.position.set(-0.004, -0.048, 0.012);
    holder.quaternion.setFromUnitVectors(V(0, 1, 0), V(0, -0.32, -0.95).normalize());
    hand.add(holder);
    holder.add(this.sword.group);

    // ---- animation ----
    this.clips = createLocomotionClips();
    this.locomotion = new Locomotion(this.object, this.clips);

    // ---- secondary motion ----
    this.secondary = new SecondaryMotion();
    const B = this.rig.byName;
    const col = (bone, off, r) => new Collider(B[bone], V(...off), r);
    const head = col('head', [0, 0.095, 0.005], 0.1);
    const bodyCols = [
      head,
      col('neck', [0, 0.02, 0], 0.06),
      col('chest', [0.12, 0.08, -0.02], 0.15),
      col('chest', [-0.12, 0.08, -0.02], 0.15),
      col('chest', [0, 0.02, -0.06], 0.16),
      col('spine', [0, -0.02, -0.05], 0.15),
      col('hips', [0, -0.04, -0.05], 0.16),
    ];
    const legCols = [];
    for (const s of ['L', 'R']) {
      legCols.push(col(`thigh.${s}`, [0, -0.08, 0.0], 0.1), col(`thigh.${s}`, [0, -0.25, 0.01], 0.095), col(`shin.${s}`, [0, 0.0, 0.01], 0.075), col(`shin.${s}`, [0, -0.2, 0], 0.07));
      legCols.push(col(`upperArm.${s}`, [0, -0.12, 0], 0.06));
    }
    this.secondary.colliders = [...bodyCols, ...legCols];
    for (const d of chainDefs) {
      const bones = d.bones.map((n) => B[n]);
      const cols = d.colliders === 'legs' ? [...legCols, bodyCols[6]] : [...bodyCols, ...legCols];
      this.secondary.chains.push(new SpringChain(bones, d, cols));
    }

    this.time = 0;
    this.object.updateMatrixWorld(true);
    this.locomotion.update(0, V(0, 0, 0));
    this.object.updateMatrixWorld(true);
    this.secondary.reset();
  }

  #addFeather(add) {
    const I = (n) => this.rig.idx(n);
    const g = new THREE.PlaneGeometry(0.05, 0.17, 1, 6);
    // curve it a bit
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.pow(p.getY(i) / 0.085, 2) * 0.012);
    g.translate(0, -0.085, 0);
    g.rotateZ(0.35);
    g.rotateY(Math.PI / 2 - 0.3);
    g.translate(0.098, 1.66, -0.02);
    g.computeVertexNormals();
    const si = new Uint16Array(p.count * 4).fill(0);
    const sw = new Float32Array(p.count * 4);
    for (let i = 0; i < p.count; i++) {
      si[i * 4] = I('head');
      sw[i * 4] = 1;
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    add(g, 'feather', { outline: false });
    // feather clip
    const c = new THREE.SphereGeometry(0.011, 10, 8);
    c.translate(0.1, 1.665, -0.02);
    const n = c.attributes.position.count;
    c.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(n * 4).map((_, k) => (k % 4 === 0 ? I('head') : 0)), 4));
    c.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(n * 4).map((_, k) => (k % 4 === 0 ? 1 : 0)), 4));
    add(c, 'gold');
  }

  setShading(mode) {
    this.shading = mode;
    for (const m of this.meshes) m.material = this.materials[mode][m.userData.matKey];
    this.sword.meshes.forEach(({ mesh, key }) => (mesh.material = this.materials[mode][key]));
  }

  setOutline(on) {
    this.object.traverse((o) => {
      if (o.userData.isOutline) o.visible = on;
    });
  }

  /** dt in seconds, localVel = velocity in character space (x=left, z=forward). */
  /** jump (optional): { air 0..1, fall 0..1 (0 rising, 1 falling), land 0..1 crouch } */
  update(dt, localVel, jump) {
    this.time += dt;
    this.locomotion.update(dt, localVel, jump);
    this.object.updateMatrixWorld(true);
    const p = this.object.getWorldPosition(new THREE.Vector3());
    const delta = this._lastPos ? p.clone().sub(this._lastPos) : new THREE.Vector3();
    this._lastPos = p;
    this.secondary.update(dt, delta);
    this.sword.update(this.time);
  }

  /** Snap secondary motion (e.g. after teleport). */
  resetPhysics() {
    this.object.updateMatrixWorld(true);
    this.secondary.reset();
  }

  get animations() {
    return Object.values(this.clips);
  }
}
