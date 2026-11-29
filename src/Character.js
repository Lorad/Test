import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { CharacterRig } from './CharacterRig.js';
import { prepareClips } from './AnimationStates.js';

/**
 * Character: loads a rigged glTF/GLB character, normalises it (height, feet on the ground,
 * centred, facing +Z), validates skeleton and animations and prepares the state clips.
 *
 *   const character = await Character.load('public/assets/character.glb');
 *   scene.add(character.object);
 */
export class Character {
  static async load(url, options = {}) {
    const gltf = await new GLTFLoader().loadAsync(url);
    return new Character(gltf, options);
  }

  /** Same as load(), from GLB bytes already in memory. */
  static async fromBuffer(arrayBuffer, options = {}) {
    const gltf = await new GLTFLoader().parseAsync(arrayBuffer, '');
    return new Character(gltf, options);
  }

  /**
   * options.height: target height in metres (default 1.8)
   * options.rotationY: extra yaw if the model does not face +Z (radians)
   */
  constructor(gltf, { height = 1.8, rotationY = 0 } = {}) {
    this.gltf = gltf;
    this.model = gltf.scene;
    this.model.rotation.y += rotationY;
    this.model.updateMatrixWorld(true);

    this.rig = new CharacterRig(this.model);
    const problems = this.rig.validate();
    if (problems.length) throw new Error(`Character rig invalid: ${problems.join(', ')}`);

    this.model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false; // skinned bounds do not follow the animation
      }
    });

    // measure in the rest pose
    const box = new THREE.Box3().setFromObject(this.model);
    const size = box.getSize(new THREE.Vector3());
    const scale = height / size.y;

    // clips are measured on the unscaled model
    const { clips, info } = prepareClips(this.model, this.rig, gltf.animations, scale);
    this.clips = clips;
    this.timing = info;

    // object (moved by the controller) -> model (scaled, centred, feet at y = 0)
    this.object = new THREE.Group();
    this.object.name = 'Character';
    this.model.scale.multiplyScalar(scale);
    const center = box.getCenter(new THREE.Vector3());
    this.model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
    this.object.add(this.model);
    this.height = height;

    this.report = this.verify();
    console.info('[Character] loaded', this.report);
  }

  /** Checks scale, skeleton, animations and ground contact. */
  verify() {
    this.object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.model);
    return {
      height: +box.getSize(new THREE.Vector3()).y.toFixed(3),
      feetOnGround: Math.abs(box.min.y) < 0.02,
      skeleton: this.rig.describe(),
      animationsInFile: this.gltf.animations.map((c) => c.name),
      states: Object.fromEntries(Object.entries(this.clips).map(([k, c]) => [k, +c.duration.toFixed(2)])),
      walkSpeed: +this.clips.walk.userData.speed.toFixed(2),
      runSpeed: +this.clips.run.userData.speed.toFixed(2),
      jumpTakeoff: +this.timing.jump.takeoff.toFixed(2),
    };
  }

  /** Exports the character (mesh, skeleton, prepared state clips) as GLB. Resolves with an ArrayBuffer. */
  exportGLB() {
    return new GLTFExporter().parseAsync(this.model, { binary: true, animations: Object.values(this.clips) });
  }
}
