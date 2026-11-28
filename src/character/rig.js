import * as THREE from 'three';

// Humanoid bind pose (world space, metres). Character faces +Z, character's left = +X.
// All bones have identity rotation in bind pose -> local offset = child - parent.
export const BIND = {
  root: [null, [0, 0, 0]],
  hips: ['root', [0, 0.98, 0]],
  spine: ['hips', [0, 1.08, -0.005]],
  chest: ['spine', [0, 1.24, -0.01]],
  neck: ['chest', [0, 1.445, -0.012]],
  head: ['neck', [0, 1.53, -0.005]],

  'shoulder.L': ['chest', [0.035, 1.4, -0.015]],
  'upperArm.L': ['shoulder.L', [0.165, 1.385, -0.02]],
  'lowerArm.L': ['upperArm.L', [0.2, 1.125, -0.025]],
  'hand.L': ['lowerArm.L', [0.228, 0.885, -0.01]],

  'shoulder.R': ['chest', [-0.035, 1.4, -0.015]],
  'upperArm.R': ['shoulder.R', [-0.165, 1.385, -0.02]],
  'lowerArm.R': ['upperArm.R', [-0.2, 1.125, -0.025]],
  'hand.R': ['lowerArm.R', [-0.228, 0.885, -0.01]],

  'thigh.L': ['hips', [0.092, 0.93, 0]],
  'shin.L': ['thigh.L', [0.098, 0.52, 0.012]],
  'foot.L': ['shin.L', [0.1, 0.09, 0]],
  'toe.L': ['foot.L', [0.1, 0.02, 0.115]],

  'thigh.R': ['hips', [-0.092, 0.93, 0]],
  'shin.R': ['thigh.R', [-0.098, 0.52, 0.012]],
  'foot.R': ['shin.R', [-0.1, 0.09, 0]],
  'toe.R': ['foot.R', [-0.1, 0.02, 0.115]],
};

export const ANKLE_H = 0.09;

/** Builds and holds the skeleton. Extra (hair/cloth) bones are added via addChain(). */
export class Rig {
  constructor(bind = BIND) {
    this.bind = bind;
    this.bones = [];
    this.byName = {};
    this.worldBind = {}; // name -> Vector3 (bind world position)
    for (const [name, [parent, pos]] of Object.entries(bind)) {
      this.addBone(name, parent, new THREE.Vector3(...pos));
    }
  }

  addBone(name, parentName, worldPos) {
    const b = new THREE.Bone();
    b.name = name;
    this.worldBind[name] = worldPos.clone();
    if (parentName) {
      const p = this.byName[parentName];
      b.position.copy(worldPos).sub(this.worldBind[parentName]);
      p.add(b);
    } else {
      b.position.copy(worldPos);
    }
    this.byName[name] = b;
    b.userData.index = this.bones.length;
    this.bones.push(b);
    return b;
  }

  /** Adds a chain of bones along the given world points (points.length-1 bones). Returns bone names. */
  addChain(prefix, parentName, points) {
    const names = [];
    let parent = parentName;
    for (let i = 0; i < points.length - 1; i++) {
      const n = `${prefix}_${i}`;
      this.addBone(n, parent, points[i]);
      names.push(n);
      parent = n;
    }
    // remember tip offset for physics
    const last = this.byName[names[names.length - 1]];
    last.userData.tip = points[points.length - 1].clone().sub(points[points.length - 2]);
    return names;
  }

  idx(name) {
    return this.byName[name].userData.index;
  }

  createSkeleton() {
    this.bones.forEach((b) => b.updateMatrixWorld(true));
    this.byName.root.updateMatrixWorld(true);
    const inverses = this.bones.map((b) => {
      const m = new THREE.Matrix4().makeTranslation(this.worldBind[b.name]);
      return m.invert();
    });
    this.skeleton = new THREE.Skeleton(this.bones, inverses);
    return this.skeleton;
  }
}
