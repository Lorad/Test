import * as THREE from 'three';

/**
 * CameraController: third-person orbit camera behind the character.
 * - smooth follow (critically damped towards the target)
 * - mouse / touch drag to orbit, wheel / pinch to zoom
 * - drifts back behind the character while it moves forward and the user is not orbiting
 * - never dips below the ground
 */
export class CameraController {
  constructor(camera, domElement, target) {
    this.camera = camera;
    this.dom = domElement;
    this.target = target; // { object: THREE.Object3D, yaw: number }
    this.settings = {
      height: 1.25, // look-at height above the character's feet
      distance: 4.3,
      minDistance: 1.6,
      maxDistance: 7,
      minPitch: -0.35,
      maxPitch: 1.1,
      followSharpness: 10,
      verticalSharpness: 6,
      recenterDelay: 1.2,
      recenterSpeed: 2.0,
      sensitivity: 0.005,
    };
    this.yaw = Math.PI; // camera sits behind the character (character faces +Z)
    this.pitch = 0.22;
    this.distance = this.settings.distance;
    this.focus = new THREE.Vector3();
    this.idleOrbitTime = 99;
    this.pointers = new Map();
    this.pinch = 0;
    this.#bindInput();
    this.snap();
  }

  #bindInput() {
    const el = this.dom;
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', (e) => {
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      el.setPointerCapture?.(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      if (this.pointers.size === 1) {
        this.yaw -= (e.clientX - p.x) * this.settings.sensitivity;
        this.pitch += (e.clientY - p.y) * this.settings.sensitivity;
        this.pitch = THREE.MathUtils.clamp(this.pitch, this.settings.minPitch, this.settings.maxPitch);
        this.idleOrbitTime = 0;
      }
      p.x = e.clientX;
      p.y = e.clientY;
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinch) this.zoom((this.pinch - d) * 0.01);
        this.pinch = d;
      }
    });
    const up = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = 0;
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom(e.deltaY * 0.002);
    }, { passive: false });
  }

  zoom(delta) {
    this.distance = THREE.MathUtils.clamp(this.distance * (1 + delta), this.settings.minDistance, this.settings.maxDistance);
  }

  /** Jump the camera to its resting position (no smoothing). */
  snap() {
    this.focus.copy(this.target.object.position).add(new THREE.Vector3(0, this.settings.height, 0));
    this.#place();
  }

  #place() {
    const offset = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch)).multiplyScalar(this.distance);
    const pos = this.focus.clone().add(offset);
    pos.y = Math.max(pos.y, 0.25);
    this.camera.position.copy(pos);
    this.camera.lookAt(this.focus);
  }

  /** movingForward: the character moves away from the camera (used for auto recentring). */
  update(dt, movingForward) {
    const s = this.settings;
    const goal = this.target.object.position.clone().add(new THREE.Vector3(0, s.height, 0));
    const kxz = 1 - Math.exp(-s.followSharpness * dt);
    const ky = 1 - Math.exp(-s.verticalSharpness * dt);
    this.focus.x += (goal.x - this.focus.x) * kxz;
    this.focus.z += (goal.z - this.focus.z) * kxz;
    this.focus.y += (goal.y - this.focus.y) * ky;

    this.idleOrbitTime += dt;
    if (movingForward && this.idleOrbitTime > s.recenterDelay && this.pointers.size === 0) {
      const behind = this.target.yaw + Math.PI;
      let d = behind - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * (1 - Math.exp(-s.recenterSpeed * dt));
    }
    this.#place();
  }
}
