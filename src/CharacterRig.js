import * as THREE from 'three';

/**
 * CharacterRig: wraps the skeleton of a loaded glTF character.
 * Finds the humanoid bones by role (works with Quaternius/RobotExpressive, Mixamo,
 * Ready Player Me and similar naming schemes) and validates the rig.
 */

// role -> regular expressions tried against sanitized bone names (GLTFLoader strips '.', ':' etc.)
const ROLE_PATTERNS = {
  hips: [/^(mixamorig)?hips$/i, /^pelvis$/i, /hips/i],
  spine: [/^(mixamorig)?spine$/i, /abdomen/i, /spine/i],
  chest: [/^(mixamorig)?spine2$/i, /torso/i, /chest/i, /spine1/i],
  neck: [/neck/i],
  head: [/^(mixamorig)?head$/i, /^head$/i],
  leftUpperArm: [/(left|^l_?)arm$/i, /upperarm\.?_?l$/i, /upperarml$/i, /leftupperarm/i],
  rightUpperArm: [/(right|^r_?)arm$/i, /upperarm\.?_?r$/i, /upperarmr$/i, /rightupperarm/i],
  leftLowerArm: [/leftforearm/i, /lowerarm\.?_?l$/i, /lowerarml$/i, /leftlowerarm/i],
  rightLowerArm: [/rightforearm/i, /lowerarm\.?_?r$/i, /lowerarmr$/i, /rightlowerarm/i],
  leftUpperLeg: [/leftupleg/i, /upperleg\.?_?l$/i, /upperlegl$/i, /leftupperleg/i, /thigh\.?_?l$/i],
  rightUpperLeg: [/rightupleg/i, /upperleg\.?_?r$/i, /upperlegr$/i, /rightupperleg/i, /thigh\.?_?r$/i],
  leftLowerLeg: [/leftleg$/i, /lowerleg\.?_?l$/i, /lowerlegl$/i, /leftlowerleg/i, /shin\.?_?l$/i],
  rightLowerLeg: [/rightleg$/i, /lowerleg\.?_?r$/i, /lowerlegr$/i, /rightlowerleg/i, /shin\.?_?r$/i],
  leftFoot: [/leftfoot/i, /foot\.?_?l$/i, /footl$/i],
  rightFoot: [/rightfoot/i, /foot\.?_?r$/i, /footr$/i],
};

export class CharacterRig {
  /** model: the glTF scene (THREE.Object3D) */
  constructor(model) {
    this.model = model;
    this.skinnedMeshes = [];
    const boneSet = new Set();
    model.traverse((o) => {
      if (o.isSkinnedMesh) {
        this.skinnedMeshes.push(o);
        o.skeleton.bones.forEach((b) => boneSet.add(b));
      }
    });
    this.bones = [...boneSet];
    this.skeleton = this.skinnedMeshes[0]?.skeleton ?? null;
    this.byRole = {};
    for (const [role, patterns] of Object.entries(ROLE_PATTERNS)) {
      for (const re of patterns) {
        const bone = this.bones.find((b) => re.test(b.name));
        if (bone) {
          this.byRole[role] = bone;
          break;
        }
      }
    }
  }

  bone(role) {
    return this.byRole[role] ?? null;
  }

  /** Lists problems that would prevent the character from working. Empty array = OK. */
  validate() {
    const problems = [];
    if (!this.skinnedMeshes.length) problems.push('no SkinnedMesh found');
    if (!this.skeleton) problems.push('no skeleton found');
    for (const role of ['hips', 'leftFoot', 'rightFoot', 'head']) if (!this.byRole[role]) problems.push(`bone for "${role}" not found`);
    return problems;
  }

  /** Human-readable summary for the console. */
  describe() {
    return {
      skinnedMeshes: this.skinnedMeshes.length,
      bones: this.bones.length,
      roles: Object.fromEntries(Object.entries(this.byRole).map(([r, b]) => [r, b.name])),
    };
  }

  /** World position of a role bone (call after updateMatrixWorld). */
  worldPosition(role, target = new THREE.Vector3()) {
    return this.byRole[role].getWorldPosition(target);
  }
}
