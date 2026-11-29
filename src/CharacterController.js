import * as THREE from 'three';
import { STATE } from './AnimationStates.js';

/**
 * CharacterController: input -> velocity -> position (gravity, jumping, ground and obstacle
 * collision, air control) and the choice of animation state from the movement state.
 *
 * world must provide:
 *   groundHeight(x, z, radius, currentY) -> height of the walkable surface under the character
 *   collide(position, radius)            -> pushes the position out of obstacles (mutates it)
 */
export class CharacterController {
  constructor(character, animator, world, { camera = null, touch = null } = {}) {
    this.character = character;
    this.timing = character.timing;
    this.animator = animator;
    this.world = world;
    this.camera = camera;
    this.touch = touch;

    this.settings = {
      // movement speeds follow the measured speed of the clips (feet stay planted)
      walkSpeed: character.clips.walk.userData.speed,
      runSpeed: character.clips.run.userData.speed * 1.15,
      acceleration: 10,
      deceleration: 12,
      airControl: 0.3,
      turnSpeed: 12,
      gravity: 22,
      jumpSpeed: 7.2,
      radius: 0.3,
      runThreshold: 0, // set below: switch walk -> run above this speed (m/s)
      walkThreshold: 0, // switch run -> walk below this speed (hysteresis)
    };

    const mid = (this.settings.walkSpeed + this.settings.runSpeed) / 2;
    this.settings.runThreshold = mid * 1.08;
    this.settings.walkThreshold = mid * 0.92;
    this.jumped = false;

    this.position = character.object.position;
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.grounded = true;
    this.jumpTimer = -1; // >= 0 while the jump wind-up is running
    this.airTime = 0;
    this.landTimer = 0;
    this.keys = new Set();

    this.#bindKeyboard();
    animator.onFinished((state) => {
      if (state === STATE.LAND) this.landTimer = 0;
    });
  }

  #bindKeyboard() {
    addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.code === 'Space' && !e.repeat) this.requestJump();
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  requestJump() {
    if (this.grounded && this.jumpTimer < 0 && this.landTimer < this.timing.land.duration - this.timing.land.recover) this.jumpTimer = 0;
  }

  /** Input as {x: right, y: forward} in [-1, 1] plus sprint flag. */
  #input() {
    const k = this.keys;
    let x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let sprint = k.has('ShiftLeft') || k.has('ShiftRight');
    let mag = Math.min(1, Math.hypot(x, y));
    if (this.touch?.active && this.touch.mag > 0) {
      x = this.touch.x;
      y = this.touch.y;
      mag = this.touch.mag;
      sprint = this.touch.mag > 0.9;
    }
    if (this.touch?.jump) {
      this.touch.jump = false;
      this.requestJump();
    }
    const len = Math.hypot(x, y);
    return { x: len ? x / len : 0, y: len ? y / len : 0, mag, sprint };
  }

  /** Camera-relative movement direction on the ground plane. */
  #wishDirection(input) {
    const forward = new THREE.Vector3();
    if (this.camera) {
      this.camera.getWorldDirection(forward);
      forward.y = 0;
      if (forward.lengthSq() < 1e-6) forward.set(0, 0, 1);
      forward.normalize();
    } else {
      forward.set(0, 0, 1);
    }
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    return forward.multiplyScalar(input.y).addScaledVector(right, input.x);
  }

  get horizontalSpeed() {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  update(dt) {
    const s = this.settings;
    const input = this.#input();
    const wish = this.#wishDirection(input);
    const targetSpeed = (input.sprint ? s.runSpeed : s.walkSpeed) * input.mag;
    const wishVel = wish.multiplyScalar(targetSpeed);

    // horizontal velocity: acceleration on the ground, reduced control in the air
    const rate = (wishVel.lengthSq() > 0 ? s.acceleration : s.deceleration) * (this.grounded ? 1 : s.airControl);
    const k = 1 - Math.exp(-rate * dt);
    const landing = this.landTimer > 0 && this.grounded;
    const slow = landing ? 0.55 : this.jumpTimer >= 0 ? 0.4 : 1;
    this.velocity.x += (wishVel.x * slow - this.velocity.x) * k;
    this.velocity.z += (wishVel.z * slow - this.velocity.z) * k;

    // jump wind-up -> take-off
    if (this.jumpTimer >= 0) {
      this.jumpTimer += dt;
      if (this.jumpTimer >= this.timing.jump.takeoff) {
        this.velocity.y = s.jumpSpeed;
        this.grounded = false;
        this.airTime = 0;
        this.jumpTimer = -1;
        this.jumped = true;
      }
    }

    // integrate + collide
    const before = this.position.clone();
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.world.collide(this.position, s.radius);
    const ground = this.world.groundHeight(this.position.x, this.position.z, s.radius, this.position.y);

    if (!this.grounded) {
      this.airTime += dt;
      this.velocity.y -= s.gravity * dt;
      this.position.y += this.velocity.y * dt;
      if (this.position.y <= ground && this.velocity.y <= 0) {
        this.position.y = ground;
        const impact = -this.velocity.y;
        this.velocity.y = 0;
        this.grounded = true;
        if (impact > 2.5 || this.jumped) this.landTimer = this.timing.land.duration;
        this.jumped = false;
      }
    } else if (this.position.y - ground > 0.05) {
      // walked off an edge
      this.grounded = false;
      this.velocity.y = 0;
      this.airTime = 0;
    } else {
      this.position.y = ground;
    }
    if (dt > 0) {
      // keep the real (post-collision) horizontal velocity
      this.velocity.x = (this.position.x - before.x) / dt;
      this.velocity.z = (this.position.z - before.z) / dt;
    }
    if (this.landTimer > 0) this.landTimer = Math.max(0, this.landTimer - dt);

    // face the direction of travel
    const speed = this.horizontalSpeed;
    if (speed > 0.2 && wishVel.lengthSq() > 0) {
      const targetYaw = Math.atan2(this.velocity.x, this.velocity.z);
      let d = targetYaw - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * (1 - Math.exp(-s.turnSpeed * dt));
    }
    this.character.object.rotation.y = this.yaw;

    this.animator.play(this.#chooseState(speed, wishVel.lengthSq() > 0));
    this.animator.update(dt, speed);
  }

  #chooseState(speed, hasInput) {
    const s = this.settings;
    if (this.jumpTimer >= 0) return STATE.JUMP;
    if (!this.grounded) {
      if (this.velocity.y > 0.5 && this.jumped) return STATE.JUMP;
      return this.airTime > 0.12 || this.velocity.y < 0 ? STATE.FALL : this.animator.state;
    }
    // landing: play the full absorb when standing, blend out early when moving on
    if (this.landTimer > 0) {
      const elapsed = this.timing.land.duration - this.landTimer;
      if (!hasInput || elapsed < this.timing.land.recover * 0.6) return STATE.LAND;
    }
    if (speed < 0.15 && !hasInput) return STATE.IDLE;
    if (speed < 0.15) return this.animator.state === STATE.RUN ? STATE.RUN : STATE.WALK;
    const current = this.animator.state;
    if (current === STATE.RUN) return speed < s.walkThreshold ? STATE.WALK : STATE.RUN;
    return speed > s.runThreshold ? STATE.RUN : STATE.WALK;
  }
}
