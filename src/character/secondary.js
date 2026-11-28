import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);

/**
 * Verlet spring chain for secondary motion (hair, cloth panels, ribbons).
 * Particles live in world space; each frame they are pulled towards the rigid
 * (animated) rest pose, integrated with inertia + gravity, length-constrained,
 * collided against body spheres and finally converted back into bone rotations.
 */
export class SpringChain {
  constructor(bones, { stiffness = 0.05, damping = 0.08, gravity = 1, radius = 0.03 } = {}, colliders = []) {
    this.bones = bones;
    this.stiffness = stiffness;
    this.damping = damping;
    this.gravity = gravity;
    this.radius = radius;
    this.colliders = colliders;
    this.offsets = bones.map((b, i) => (i < bones.length - 1 ? bones[i + 1].position.clone() : b.userData.tip.clone()));
    this.lengths = this.offsets.map((o) => o.length());
    this.restQ = bones.map((b) => b.quaternion.clone());
    const n = bones.length + 1;
    this.p = Array.from({ length: n }, () => new THREE.Vector3());
    this.prev = Array.from({ length: n }, () => new THREE.Vector3());
    this.target = Array.from({ length: n }, () => new THREE.Vector3());
    this.initialized = false;
  }

  computeTargets() {
    const b0 = this.bones[0];
    _m.copy(b0.parent.matrixWorld);
    // T0 = parentWorld * local(b0 rest)
    _m2.compose(b0.position, this.restQ[0], ONE);
    _m.multiply(_m2);
    this.target[0].setFromMatrixPosition(_m);
    for (let i = 0; i < this.bones.length; i++) {
      const off = this.offsets[i];
      this.target[i + 1].copy(off).applyMatrix4(_m);
      if (i + 1 < this.bones.length) {
        _m2.compose(off, this.restQ[i + 1], ONE);
        _m.multiply(_m2);
      }
    }
  }

  reset() {
    this.computeTargets();
    for (let i = 0; i < this.p.length; i++) {
      this.p[i].copy(this.target[i]);
      this.prev[i].copy(this.target[i]);
    }
    this.initialized = true;
  }

  /** Called once per frame before substeps: remember start/end targets for interpolation. */
  beginFrame(shift) {
    if (!this.initialized) this.reset();
    this.startT ||= this.target.map((v) => v.clone());
    this.startT.forEach((v, i) => v.copy(this.target[i]));
    this.computeTargets();
    this.endT ||= this.target.map((v) => v.clone());
    this.endT.forEach((v, i) => v.copy(this.target[i]));
    // transfer part of the world translation directly (reduces whipping at high speed)
    for (let i = 1; i < this.p.length; i++) {
      this.p[i].add(shift);
      this.prev[i].add(shift);
    }
  }

  step(dt, gravityVec, alpha = 1) {
    if (!this.initialized) this.reset();
    if (this.startT) this.target.forEach((v, i) => v.lerpVectors(this.startT[i], this.endT[i], alpha));
    else this.computeTargets();
    const n = this.p.length;
    this.p[0].copy(this.target[0]);
    this.prev[0].copy(this.target[0]);
    const damp = 1 - this.damping;
    const dt2 = dt * dt;
    for (let i = 1; i < n; i++) {
      const p = this.p[i];
      const vel = _v.copy(p).sub(this.prev[i]).multiplyScalar(damp);
      const vl = vel.length();
      if (vl > 0.04) vel.multiplyScalar(0.04 / vl);
      this.prev[i].copy(p);
      p.add(vel).addScaledVector(gravityVec, this.gravity * dt2);
      // pull to animated pose; stronger near the root
      const k = this.stiffness * (1 + 1.5 * (1 - i / (n - 1)));
      p.lerp(this.target[i], Math.min(1, k));
    }
    for (let it = 0; it < 3; it++) {
      for (let i = 1; i < n; i++) {
        const a = this.p[i - 1];
        const b = this.p[i];
        const d = _v.copy(b).sub(a);
        const len = d.length() || 1e-6;
        const L = this.lengths[i - 1];
        b.copy(a).addScaledVector(d, L / len);
        // collisions
        for (const c of this.colliders) {
          const dd = _v2.copy(b).sub(c.world);
          const r = c.radius + this.radius;
          const l2 = dd.lengthSq();
          if (l2 < r * r) {
            const l = Math.sqrt(l2) || 1e-6;
            b.addScaledVector(dd, (r - l) / l);
          }
        }
      }
    }
  }

  apply() {
    if (this.endT) this.p[0].copy(this.endT[0]);
    for (let i = 0; i < this.bones.length; i++) {
      const bone = this.bones[i];
      const parent = bone.parent;
      parent.getWorldQuaternion(_q); // parent world rotation
      // world rotation if bone had its rest local rotation
      _q2.copy(_q).multiply(this.restQ[i]);
      const cur = _v.copy(this.offsets[i]).normalize().applyQuaternion(_q2);
      const want = _v2.copy(this.p[i + 1]).sub(this.p[i]).normalize();
      const delta = new THREE.Quaternion().setFromUnitVectors(cur, want);
      const worldQ = delta.multiply(_q2);
      bone.quaternion.copy(_q.invert().multiply(worldQ));
      bone.updateMatrixWorld(true);
    }
  }
}

export class Collider {
  constructor(bone, offset, radius) {
    this.bone = bone;
    this.offset = offset;
    this.radius = radius;
    this.world = new THREE.Vector3();
  }
  update() {
    this.world.copy(this.offset).applyMatrix4(this.bone.matrixWorld);
  }
}

export class SecondaryMotion {
  constructor() {
    this.chains = [];
    this.colliders = [];
    this.gravity = new THREE.Vector3(0, -9.81, 0);
    this.acc = 0;
    this.fixed = 1 / 90;
    this.inertiaTransfer = 0.55;
  }
  reset() {
    this.chains.forEach((c) => c.reset());
  }
  /** rootDelta: world translation of the character since last frame. */
  update(dt, rootDelta = new THREE.Vector3()) {
    this.colliders.forEach((c) => c.update());
    this.acc = Math.min(this.acc + dt, this.fixed * 6);
    const steps = Math.floor(this.acc / this.fixed);
    const shift = rootDelta.clone().multiplyScalar(this.inertiaTransfer);
    this.chains.forEach((c) => c.beginFrame(shift));
    for (let s = 1; s <= steps; s++) {
      this.chains.forEach((c) => c.step(this.fixed, this.gravity, s / steps));
    }
    this.acc -= steps * this.fixed;
    this.chains.forEach((c) => c.apply());
  }
}
