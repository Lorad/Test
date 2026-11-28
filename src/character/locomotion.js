import * as THREE from 'three';

const smoothstep = (a, b, x) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * 2D directional + speed blend space on top of THREE.AnimationMixer.
 * All moving clips share one normalised gait phase (left-foot contact at 0),
 * and the phase advances at actualSpeed / blendedClipSpeed so feet do not slide.
 */
export class Locomotion {
  constructor(root, clips) {
    this.mixer = new THREE.AnimationMixer(root);
    this.clips = clips;
    this.actions = {};
    for (const [k, c] of Object.entries(clips)) {
      const a = this.mixer.clipAction(c);
      a.play();
      a.setEffectiveWeight(k === 'idle' ? 1 : 0);
      if (k !== 'idle') a.timeScale = 0; // driven manually through phase / static poses
      this.actions[k] = a;
    }
    for (const k of ['jumpUp', 'jumpFall', 'jumpLand']) if (this.actions[k]) this.actions[k].setEffectiveWeight(0);
    this.moving = ['walk', 'run', 'sprint', 'back', 'strafeL', 'strafeR'];
    this.weights = Object.fromEntries(Object.keys(clips).map((k) => [k, k === 'idle' ? 1 : 0]));
    this.phase = 0;
  }

  /** localVel: velocity in character space (x = left, z = forward), m/s */
  update(dt, localVel, jump = { air: 0, fall: 0, land: 0 }) {
    const speed = Math.hypot(localVel.x, localVel.z);
    const target = Object.fromEntries(Object.keys(this.clips).map((k) => [k, 0]));
    const m = smoothstep(0.03, 0.5, speed);
    target.idle = 1 - m;
    if (speed > 1e-3) {
      const th = Math.atan2(localVel.x, localVel.z);
      let f = Math.max(0, Math.cos(th)), b = Math.max(0, -Math.cos(th));
      let l = Math.max(0, Math.sin(th)), r = Math.max(0, -Math.sin(th));
      // sharpen so pure directions dominate
      [f, b, l, r] = [f, b, l, r].map((x) => x * x);
      const s = f + b + l + r;
      f /= s; b /= s; l /= s; r /= s;
      // forward speed tiers
      const vw = this.clips.walk.userData.speed, vr = this.clips.run.userData.speed, vs = this.clips.sprint.userData.speed;
      let tw = 0, tr = 0, ts = 0;
      if (speed <= vw) tw = 1;
      else if (speed <= vr) { tr = (speed - vw) / (vr - vw); tw = 1 - tr; }
      else { ts = Math.min(1, (speed - vr) / (vs - vr)); tr = 1 - ts; }
      target.walk = f * tw * m;
      target.run = f * tr * m;
      target.sprint = f * ts * m;
      target.back = b * m;
      target.strafeL = l * m;
      target.strafeR = r * m;
    }
    // smooth weights for soft transitions
    const k = 1 - Math.exp(-dt * 10);
    for (const key of Object.keys(target)) this.weights[key] += (target[key] - this.weights[key]) * k;

    // phase advance
    let wsum = 0, freq = 0, vref = 0;
    for (const key of this.moving) {
      const w = this.weights[key];
      const c = this.clips[key].userData;
      wsum += w;
      freq += w / c.period;
      vref += w * c.speed;
    }
    if (wsum > 1e-4) {
      freq /= wsum;
      vref /= wsum;
      const rate = freq * THREE.MathUtils.clamp(speed / vref, 0.35, 2.0);
      this.phase = (this.phase + dt * rate) % 1;
    }
    for (const key of this.moving) {
      const a = this.actions[key];
      a.setEffectiveWeight(this.weights[key]);
      a.time = this.phase * this.clips[key].duration;
    }
    // jump poses override the ground blend
    const air = jump.air ?? 0, land = jump.land ?? 0;
    const over = Math.min(1, air + land);
    const ground = 1 - over;
    for (const key of this.moving) this.actions[key].setEffectiveWeight(this.weights[key] * ground);
    this.actions.idle.setEffectiveWeight(Math.max(1e-4, this.weights.idle * ground));
    if (this.actions.jumpUp) {
      const fall = jump.fall ?? 0;
      this.actions.jumpUp.setEffectiveWeight(air * (1 - fall));
      this.actions.jumpFall.setEffectiveWeight(air * fall);
      this.actions.jumpLand.setEffectiveWeight(land);
    }
    this.mixer.update(dt);
  }
}
