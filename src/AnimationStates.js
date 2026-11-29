import * as THREE from 'three';

/*
 * AnimationStates: state definitions and preparation of the clips that come with the model.
 *
 * - finds the clips for every state by name (aliases for common naming schemes)
 * - measures the ground speed of walk / run from the feet, so the playback rate can follow
 *   the real movement speed (no foot sliding)
 * - if the model has no separate Fall / Land clips, splits its Jump clip into
 *   jump (wind-up + take-off), fall (in-air loop) and land (impact + recovery)
 * - removes the height baked into the jump clip, because the controller's physics lifts the character
 */

export const STATE = { IDLE: 'idle', WALK: 'walk', RUN: 'run', JUMP: 'jump', FALL: 'fall', LAND: 'land' };

/** Playback settings per state. fadeIn = crossfade time when entering the state (s). */
export const STATE_CONFIG = {
  idle: { loop: true, fadeIn: 0.3 },
  walk: { loop: true, fadeIn: 0.25, gait: true },
  run: { loop: true, fadeIn: 0.2, gait: true },
  jump: { loop: false, fadeIn: 0.08 },
  fall: { loop: true, fadeIn: 0.2 },
  land: { loop: false, fadeIn: 0.05 },
};

/** Clip names tried for each state (case-insensitive, first match wins). */
export const CLIP_ALIASES = {
  idle: ['Idle', 'idle', 'Breathing Idle', 'Standing'],
  walk: ['Walking', 'Walk', 'walk'],
  run: ['Running', 'Run', 'run', 'Jog'],
  jump: ['Jump', 'jump', 'Jumping'],
  fall: ['Fall', 'Falling', 'Falling Idle', 'InAir'],
  land: ['Land', 'Landing', 'Falling To Landing'],
};

function findClip(animations, names) {
  const lower = names.map((n) => n.toLowerCase());
  return animations.find((c) => lower.includes(c.name.toLowerCase())) ?? null;
}

/** Samples a clip on the model and returns per-frame world positions of hips and feet. */
function sampleClip(model, rig, clip, frames = 60) {
  const mixer = new THREE.AnimationMixer(model);
  const action = mixer.clipAction(clip);
  action.play();
  const out = [];
  for (let i = 0; i <= frames; i++) {
    const t = (i / frames) * clip.duration;
    action.time = t;
    mixer.update(0);
    model.updateMatrixWorld(true);
    out.push({ t, left: rig.worldPosition('leftFoot'), right: rig.worldPosition('rightFoot'), hips: rig.worldPosition('hips') });
  }
  action.stop();
  mixer.uncacheRoot(model);
  return out;
}

/** Median speed of a foot while it is on the ground (in model units per second). */
function measureGroundSpeed(samples, height) {
  const groundY = Math.min(...samples.flatMap((s) => [s.left.y, s.right.y]));
  const tol = groundY + height * 0.015;
  const speeds = [];
  for (const side of ['left', 'right']) {
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1][side], b = samples[i][side];
      if (a.y < tol && b.y < tol) speeds.push(Math.hypot(b.x - a.x, b.z - a.z) / (samples[i].t - samples[i - 1].t));
    }
  }
  speeds.sort((x, y) => x - y);
  return speeds.length ? speeds[speeds.length >> 1] : 0;
}

/** New clip resampled between t0 and t1 (optionally played forward then backward for a seamless loop). */
function resample(clip, name, t0, t1, { fps = 30, pingPong = false } = {}) {
  const n = Math.max(2, Math.round((t1 - t0) * fps));
  const times = [];
  for (let i = 0; i <= n; i++) times.push(t0 + ((t1 - t0) * i) / n);
  const seq = pingPong ? [...times, ...times.slice(0, -1).reverse()] : times;
  const outTimes = seq.map((_, i) => (i * (t1 - t0)) / n);
  const tracks = clip.tracks.map((track) => {
    const size = track.getValueSize();
    const interp = track.createInterpolant();
    const values = new Float32Array(seq.length * size);
    seq.forEach((t, i) => values.set(interp.evaluate(t), i * size));
    return new track.constructor(track.name, outTimes, values);
  });
  const out = new THREE.AnimationClip(name, outTimes[outTimes.length - 1], tracks);
  out.userData = {};
  return out;
}

/**
 * Removes the vertical lift baked into a jump clip: for every position track of the
 * hierarchy root and of foot IK targets, subtracts the feet's height above the ground.
 */
function removeBakedLift(model, rig, clip, samples) {
  const ground = Math.min(samples[0].left.y, samples[0].right.y);
  const lift = samples.map((s) => Math.max(0, Math.min(s.left.y, s.right.y) - ground));
  const liftAt = (t) => {
    const f = (t / clip.duration) * (samples.length - 1);
    const i = Math.min(samples.length - 2, Math.floor(f));
    return lift[i] + (lift[i + 1] - lift[i]) * (f - i);
  };
  const hipsAncestors = new Set();
  for (let o = rig.bone('hips'); o; o = o.parent) hipsAncestors.add(o);
  const footBones = new Set([rig.bone('leftFoot'), rig.bone('rightFoot')]);
  const positionTracks = clip.tracks.filter((t) => t.name.endsWith('.position'));
  const candidates = positionTracks
    .map((track) => ({ track, bone: model.getObjectByName(track.name.slice(0, -'.position'.length)) }))
    .filter(({ bone }) => bone && (hipsAncestors.has(bone) || footBones.has(bone)));
  // only the top-most animated ancestor of the hips moves the body
  const bodyTracks = candidates.filter(({ bone }) => hipsAncestors.has(bone));
  const depth = (b) => {
    let d = 0;
    for (let o = b; o; o = o.parent) d++;
    return d;
  };
  bodyTracks.sort((a, b) => depth(a.bone) - depth(b.bone));
  const targets = [...bodyTracks.slice(0, 1), ...candidates.filter(({ bone }) => footBones.has(bone))];

  model.updateMatrixWorld(true);
  for (const { track, bone } of targets) {
    const parentInv = bone.parent.matrixWorld.clone().invert();
    const origin = new THREE.Vector3().applyMatrix4(parentInv);
    const up = new THREE.Vector3(0, 1, 0).applyMatrix4(parentInv).sub(origin); // world +1 Y in parent space
    const v = track.values;
    for (let k = 0; k < track.times.length; k++) {
      const l = liftAt(track.times[k]);
      v[k * 3] -= up.x * l;
      v[k * 3 + 1] -= up.y * l;
      v[k * 3 + 2] -= up.z * l;
    }
  }
  return lift;
}

/**
 * Builds the final clip set for the states.
 * model must be at the origin with identity parent transform (call before scaling it).
 * scale: factor that converts model units to metres. Returns { clips, info }.
 */
export function prepareClips(model, rig, animations, scale) {
  const height = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()).y;
  const clips = {};
  for (const state of Object.keys(STATE_CONFIG)) {
    const clip = findClip(animations, CLIP_ALIASES[state]);
    if (clip) {
      clips[state] = clip.clone();
      clips[state].userData = {};
    }
  }
  if (!clips.idle || !clips.walk) throw new Error('The model needs at least an Idle and a Walk animation');
  clips.run ||= clips.walk;

  const info = {};
  for (const state of ['walk', 'run']) {
    const speed = measureGroundSpeed(sampleClip(model, rig, clips[state]), height) * scale;
    clips[state].userData.speed = speed > 0.1 ? speed : state === 'walk' ? 1.5 : 4;
    info[state] = { speed: clips[state].userData.speed };
  }

  // jump / fall / land
  info.jump = { takeoff: 0.15 };
  info.land = { duration: 0.35, recover: 0.2 };
  if (clips.jump && (!clips.fall || !clips.land)) {
    const src = clips.jump;
    const samples = sampleClip(model, rig, src);
    const lift = removeBakedLift(model, rig, src, samples);
    const air = height * 0.02;
    const ti = lift.findIndex((l) => l > air);
    let di = -1;
    for (let i = lift.length - 1; i >= 0; i--) if (lift[i] > air) { di = i; break; }
    const D = src.duration;
    let takeoff, apex, touchdown;
    if (ti > 0 && di > ti) {
      takeoff = samples[ti - 1].t;
      touchdown = samples[Math.min(lift.length - 1, di + 1)].t;
      const ai = lift.indexOf(Math.max(...lift));
      apex = samples[ai].t;
    } else {
      // no measurable lift: fall back to typical proportions of a jump clip
      takeoff = D * 0.22;
      apex = D * 0.42;
      touchdown = D * 0.68;
    }
    const fallStart = apex + (touchdown - apex) * 0.35;
    const fallEnd = apex + (touchdown - apex) * 0.75;
    clips.jump = resample(src, 'jump', 0, apex);
    clips.fall ||= resample(src, 'fall', fallStart, fallEnd, { pingPong: true });
    clips.land ||= resample(src, 'land', Math.max(0, touchdown - 0.03), D);
    info.jump = { takeoff };
    info.land = { duration: clips.land.duration, recover: clips.land.duration * 0.5 };
  } else if (clips.jump) {
    clips.jump.name = 'jump';
    info.land = { duration: clips.land.duration, recover: clips.land.duration * 0.5 };
  } else {
    // no jump clip at all: hold the idle pose in the air
    clips.jump = resample(clips.idle, 'jump', 0, 0.2);
    clips.fall = resample(clips.idle, 'fall', 0, 0.2);
    clips.land = resample(clips.idle, 'land', 0, 0.2);
    info.land = { duration: 0.2, recover: 0.1 };
  }
  for (const [state, clip] of Object.entries(clips)) {
    clip.name = state;
    clip.userData = { ...(clip.userData || {}), ...(info[state] || {}) };
  }
  return { clips, info };
}
