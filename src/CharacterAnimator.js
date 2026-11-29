import * as THREE from 'three';
import { STATE_CONFIG } from './AnimationStates.js';

/**
 * CharacterAnimator: owns the THREE.AnimationMixer and plays exactly one state at a time,
 * crossfading between states. Walk and run stay phase-synchronised when switching between
 * them and their playback rate follows the actual ground speed, so the feet do not slide.
 */
export class CharacterAnimator {
  constructor(root, clips) {
    this.mixer = new THREE.AnimationMixer(root);
    this.clips = clips;
    this.actions = {};
    for (const [state, cfg] of Object.entries(STATE_CONFIG)) {
      const clip = clips[state];
      if (!clip) continue;
      const action = this.mixer.clipAction(clip);
      action.setLoop(cfg.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      action.clampWhenFinished = !cfg.loop;
      this.actions[state] = action;
    }
    this.state = null;
    this.stateTime = 0;
    this.listeners = new Set();
    this.mixer.addEventListener('finished', (e) => {
      const state = Object.keys(this.actions).find((k) => this.actions[k] === e.action);
      this.listeners.forEach((fn) => fn(state));
    });
    this.play('idle', 0);
  }

  /** Called with the state name when a non-looping state (jump, land) has finished. */
  onFinished(fn) {
    this.listeners.add(fn);
  }

  /** Switches to a state with a crossfade (duration defaults to the state's fadeIn). */
  play(state, fade = STATE_CONFIG[state].fadeIn) {
    if (state === this.state) return;
    const next = this.actions[state];
    const prev = this.state ? this.actions[this.state] : null;
    const prevCfg = this.state ? STATE_CONFIG[this.state] : null;
    next.reset();
    next.setEffectiveTimeScale(1);
    next.setEffectiveWeight(1);
    // keep the foot phase when switching between walk and run
    if (prev && prevCfg.gait && STATE_CONFIG[state].gait) {
      next.time = (prev.time / prev.getClip().duration) * next.getClip().duration;
    }
    next.play();
    if (prev && fade > 0) prev.crossFadeTo(next, fade, false);
    else if (prev) prev.stop();
    this.state = state;
    this.stateTime = 0;
  }

  /** groundSpeed (m/s) scales the walk / run playback rate. */
  update(dt, groundSpeed = 0) {
    this.stateTime += dt;
    const cfg = STATE_CONFIG[this.state];
    if (cfg.gait) {
      const action = this.actions[this.state];
      const nominal = action.getClip().userData.speed;
      action.setEffectiveTimeScale(THREE.MathUtils.clamp(groundSpeed / nominal, 0.55, 1.5));
    }
    this.mixer.update(dt);
  }
}
