import * as THREE from 'three';
import { BIND } from './rig.js';

/*
 * Procedural, physically-consistent locomotion clips for any humanoid bind pose
 * (same bone names as rig.js). Foot trajectories are authored in root space
 * (the stance foot moves backwards at exactly the clip's nominal speed) and the
 * legs are solved with analytic two-bone IK, so feet stay planted when a clip
 * is played at playbackRate = actualSpeed / clip.userData.speed.
 */

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();
const E = (x, y, z, o = 'YXZ') => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, o));
const TAU = Math.PI * 2;
const smooth = (t) => t * t * (3 - 2 * t);

// reference proportions the gait parameters were tuned for
const REF_HIPS_Y = 0.98;
const REF_LEG = 0.93; // hip joint height when standing

function frameQuat(dir, pole) {
  const y = dir.clone().normalize();
  const z = pole.clone().addScaledVector(y, -pole.dot(y)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

/** Rig context derived from a bind table. */
function makeContext(bind) {
  const W = Object.fromEntries(Object.entries(bind).map(([k, v]) => [k, V(...v[1])]));
  const local = (name) => W[name].clone().sub(W[bind[name][0]] ?? V(0, 0, 0));
  const C = { W, legs: {} };
  for (const s of ['L', 'R']) {
    const thigh = local(`shin.${s}`);
    const shin = local(`foot.${s}`);
    const ankleH = W[`foot.${s}`].y;
    C.legs[s] = {
      hipOff: local(`thigh.${s}`),
      l1: thigh.length(),
      l2: shin.length(),
      restThighQ: frameQuat(thigh, V(0, 0, 1)),
      restShinQ: frameQuat(shin, V(0, 0, 1)),
      ankleH,
      toeRel: V(0, W[`toe.${s}`].y - ankleH, W[`toe.${s}`].z - W[`foot.${s}`].z),
      heelRel: V(0, -ankleH, -0.06),
    };
  }
  const hipJoint = (W['thigh.L'].y + W['thigh.R'].y) / 2;
  C.hips = W.hips;
  C.scale = (hipJoint - C.legs.L.ankleH + 0.09) / REF_LEG;
  C.hipW = Math.abs(W['thigh.L'].x - W['thigh.R'].x) / 2;
  /** convert a reference hips height into this rig */
  C.hy = (y) => C.hips.y + (y - REF_HIPS_Y) * C.scale;
  return C;
}

function solveLeg(C, side, hipsPos, hipsQ, ankleTarget, footWorldQ, poleWorld) {
  const L = C.legs[side];
  const H = L.hipOff.clone().applyQuaternion(hipsQ).add(hipsPos);
  const toT = ankleTarget.clone().sub(H);
  let d = toT.length();
  d = Math.min(Math.max(d, Math.abs(L.l1 - L.l2) + 0.01), (L.l1 + L.l2) * 0.999);
  const dir = toT.normalize();
  const cosA = (L.l1 * L.l1 + d * d - L.l2 * L.l2) / (2 * L.l1 * d);
  const a = Math.acos(THREE.MathUtils.clamp(cosA, -1, 1));
  const perp = poleWorld.clone().addScaledVector(dir, -poleWorld.dot(dir)).normalize();
  const K = H.clone().addScaledVector(dir, Math.cos(a) * L.l1).addScaledVector(perp, Math.sin(a) * L.l1);
  const T = H.clone().addScaledVector(dir, d);
  const thighW = frameQuat(K.clone().sub(H), poleWorld).multiply(L.restThighQ.clone().invert());
  const shinW = frameQuat(T.clone().sub(K), poleWorld).multiply(L.restShinQ.clone().invert());
  return {
    thighL: hipsQ.clone().invert().multiply(thighW),
    shinL: thighW.clone().invert().multiply(shinW),
    footL: shinW.clone().invert().multiply(footWorldQ),
  };
}

/** Foot pose: ground point F (under ankle), height h, yaw, pitch (>0 heel up / toe pivot, <0 toe up / heel pivot). */
function footPose(C, side, F, h, yawQ, pitch) {
  const L = C.legs[side];
  const ankle0 = F.clone().add(V(0, L.ankleH + h, 0));
  const worldQ = yawQ.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), pitch));
  const pivotRel = pitch >= 0 ? L.toeRel : L.heelRel;
  const pivot = ankle0.clone().add(pivotRel.clone().applyQuaternion(yawQ));
  return { ankle: pivot.sub(pivotRel.clone().applyQuaternion(worldQ)), worldQ };
}

function toClip(name, duration, times, tracks, userData) {
  const kf = Object.entries(tracks).map(([k, vals]) =>
    k.endsWith('position') ? new THREE.VectorKeyframeTrack(k, times, vals) : new THREE.QuaternionKeyframeTrack(k, times, vals)
  );
  const clip = new THREE.AnimationClip(name, duration, kf);
  clip.userData = userData;
  return clip;
}

/** Sword in the right hand, shield on the left forearm (the bind pose already holds both). */
function swordShieldArms(put, a, t) {
  const sw = a.swing * Math.cos(TAU * t); // right arm forward while the left leg is forward
  put('shoulder.R', 'quaternion', E(0, 0, -0.02 * sw));
  put('upperArm.R', 'quaternion', E(-sw + a.biasR, 0, -a.outR, 'XYZ'));
  put('lowerArm.R', 'quaternion', E(-(a.elbowR + 0.2 * Math.max(0, sw)), 0, 0));
  put('hand.R', 'quaternion', E(a.wristR, 0, 0));
  const sl = -a.swing * a.shieldSwing * Math.cos(TAU * t);
  put('shoulder.L', 'quaternion', E(0, 0, 0.02 * sl));
  put('upperArm.L', 'quaternion', E(-sl + a.biasL, 0, a.outL, 'XYZ'));
  put('lowerArm.L', 'quaternion', E(-a.elbowL, 0, 0));
  put('hand.L', 'quaternion', Q());
}

export function makeGaitClip(C, p) {
  const N = 48;
  const times = [];
  const tracks = {};
  const put = (name, prop, val) => (tracks[`${name}.${prop}`] ||= []).push(...val.toArray());
  const dir = V(p.dir[0], 0, p.dir[1]).normalize();
  const span = p.speed * p.period * p.stance;

  for (let f = 0; f <= N; f++) {
    const t = f / N;
    times.push(t * p.period);

    const bouncePh = p.runBounce ? Math.cos(TAU * 2 * (t - p.stance / 2)) : Math.cos(TAU * 2 * t);
    const hipsPos = V(C.hips.x + p.sway * Math.sin(TAU * t), C.hy(p.hipY - p.bounce * bouncePh), C.hips.z);
    const yaw = -p.twist * Math.cos(TAU * t);
    const roll = (p.roll ?? 0.04) * Math.sin(TAU * t);
    const hipsQ = E(p.lean * 0.5, yaw, -roll);
    put('hips', 'position', hipsPos);
    put('hips', 'quaternion', hipsQ);

    for (const [s, off] of [['L', 0], ['R', 0.5]]) {
      const ph = (t + off) % 1;
      const baseX = (s === 'L' ? 1 : -1) * (C.hipW + p.width) + C.hips.x;
      let along, h = 0, pitch = 0, lat = 0;
      if (ph < p.stance) {
        const u = ph / p.stance;
        along = span * (0.5 - u) + p.stanceShift;
        pitch = p.toeOff * smooth(Math.max(0, (u - 0.55) / 0.45)) - p.heelStrike * (1 - smooth(Math.min(1, u / 0.18)));
      } else {
        const u = (ph - p.stance) / (1 - p.stance);
        along = -span / 2 + span * smooth(u) + p.stanceShift;
        h = p.lift * Math.pow(Math.sin(Math.PI * u), 1.2) * (1 - 0.3 * u);
        pitch = p.toeOff * (1 - smooth(Math.min(1, u / 0.35))) * 1.1 - p.heelStrike * smooth(Math.max(0, (u - 0.6) / 0.4)) + p.swingPitch * Math.sin(Math.PI * u);
        lat = (p.swingOut ?? 0) * Math.sin(Math.PI * u);
      }
      const F = V(baseX, 0, C.hips.z).addScaledVector(dir, along).add(V(0, 0, lat));
      const { ankle, worldQ } = footPose(C, s, F, h, E(0, (s === 'L' ? 1 : -1) * 0.06, 0), pitch);
      const pole = V(Math.sin(yaw) * 0.6 + (s === 'L' ? 0.12 : -0.12), 0, Math.cos(yaw)).normalize();
      const r = solveLeg(C, s, hipsPos, hipsQ, ankle, worldQ, pole);
      put(`thigh.${s}`, 'quaternion', r.thighL);
      put(`shin.${s}`, 'quaternion', r.shinL);
      put(`foot.${s}`, 'quaternion', r.footL);
      put(`toe.${s}`, 'quaternion', E(Math.max(0, pitch) * -0.85, 0, 0));
    }

    put('spine', 'quaternion', E(p.lean * 0.4 + p.breath * Math.sin(TAU * 2 * t), -yaw * 0.5, roll * 0.5));
    put('chest', 'quaternion', E(p.lean * 0.35, -yaw * 0.9, roll * 0.4));
    const headPitch = -p.lean * 1.05 + 0.03 * Math.sin(TAU * 2 * t + 0.6);
    put('neck', 'quaternion', E(headPitch * 0.4, yaw * 0.25, 0));
    put('head', 'quaternion', E(headPitch * 0.6, yaw * 0.15, -roll * 0.3));
    swordShieldArms(put, p.arms, t);
  }
  return toClip(p.name, p.period, times, tracks, { speed: p.speed, period: p.period, dir: [dir.x, dir.z] });
}

const ARMS = {
  walk: { swing: 0.22, shieldSwing: 0.3, biasR: 0.15, outR: 0, elbowR: 0.08, wristR: 0, biasL: 0.0, outL: 0, elbowL: 0.05 },
  run: { swing: 0.45, shieldSwing: 0.25, biasR: 0.3, outR: 0.05, elbowR: 0.45, wristR: 0.1, biasL: 0.15, outL: 0.03, elbowL: 0.3 },
  sprint: { swing: 0.65, shieldSwing: 0.2, biasR: 0.4, outR: 0.08, elbowR: 0.7, wristR: 0.15, biasL: 0.3, outL: 0.05, elbowL: 0.45 },
  slow: { swing: 0.12, shieldSwing: 0.4, biasR: 0.02, outR: 0, elbowR: 0.1, wristR: 0, biasL: 0.05, outL: 0, elbowL: 0.1 },
};

const baseGait = {
  arms: ARMS.walk,
  stance: 0.6, hipY: 0.955, bounce: 0.012, sway: 0.018, twist: 0.08, lift: 0.08, width: 0.0, lean: 0.04,
  toeOff: 0.45, heelStrike: 0.2, stanceShift: 0.0, swingPitch: 0.1, breath: 0.004,
};

/** Creates idle, walk, run, sprint, back, strafeL, strafeR and the jump poses for the given bind table. */
export function createLocomotionClips(bind = BIND) {
  const C = makeContext(bind);
  const clips = {};
  clips.walk = makeGaitClip(C, { ...baseGait, name: 'walk', speed: 1.35, period: 1.0, dir: [0, 1] });
  clips.run = makeGaitClip(C, {
    ...baseGait, name: 'run', speed: 3.7, period: 0.68, dir: [0, 1], stance: 0.36, hipY: 0.945, bounce: 0.028, runBounce: true,
    sway: 0.01, twist: 0.14, lift: 0.2, lean: 0.2, toeOff: 0.75, heelStrike: 0.1, stanceShift: -0.05, swingPitch: 0.25,
    width: -0.015, roll: 0.03, arms: ARMS.run,
  });
  clips.sprint = makeGaitClip(C, {
    ...baseGait, name: 'sprint', speed: 6.4, period: 0.56, dir: [0, 1], stance: 0.29, hipY: 0.925, bounce: 0.035, runBounce: true,
    sway: 0.005, twist: 0.18, lift: 0.3, lean: 0.42, toeOff: 1.0, heelStrike: 0.0, stanceShift: -0.1, swingPitch: 0.4,
    width: -0.025, roll: 0.02, arms: ARMS.sprint,
  });
  clips.back = makeGaitClip(C, {
    ...baseGait, name: 'back', speed: 1.5, period: 0.9, dir: [0, -1], lean: -0.02, toeOff: -0.1, heelStrike: -0.25,
    lift: 0.09, swingPitch: 0.15, twist: 0.06, arms: ARMS.slow,
  });
  for (const [name, dx] of [['strafeL', 1], ['strafeR', -1]]) {
    clips[name] = makeGaitClip(C, {
      ...baseGait, name, speed: 1.6, period: 0.7, dir: [dx, 0], stance: 0.5, width: 0.05, lift: 0.1, twist: 0.04, sway: 0.0,
      toeOff: 0.25, heelStrike: 0.05, swingPitch: 0.15, swingOut: 0.07, lean: 0.06, roll: 0.06 * dx, arms: ARMS.slow,
    });
  }
  clips.idle = makeIdleClip(C);
  Object.assign(clips, makeJumpClips(C));
  return clips;
}

/** Static pose clip solved with leg IK. Heights are in reference units and converted to the rig. */
function makePoseClip(C, name, pose) {
  const tracks = {};
  const put = (n, prop, v) => (tracks[`${n}.${prop}`] ||= []).push(...v.toArray(), ...v.toArray());
  const hipsPos = V(C.hips.x + pose.hips[0], C.hy(pose.hips[1]), C.hips.z + pose.hips[2]);
  const hipsQ = E(...pose.hipsRot);
  put('hips', 'position', hipsPos);
  put('hips', 'quaternion', hipsQ);
  for (const s of ['L', 'R']) {
    const f = pose.feet[s];
    const sx = s === 'L' ? 1 : -1;
    const F = V(C.hips.x + sx * C.hipW + f.p[0], f.p[1] * C.scale, C.hips.z + f.p[2]);
    const { ankle, worldQ } = footPose(C, s, F, 0, E(0, f.yaw ?? 0, 0), f.pitch ?? 0);
    const r = solveLeg(C, s, hipsPos, hipsQ, ankle, worldQ, V(sx * 0.15, 0, 1).normalize());
    put(`thigh.${s}`, 'quaternion', r.thighL);
    put(`shin.${s}`, 'quaternion', r.shinL);
    put(`foot.${s}`, 'quaternion', r.footL);
    put(`toe.${s}`, 'quaternion', E(f.toe ?? 0, 0, 0));
  }
  for (const [n, [x, y, z, o]] of Object.entries(pose.bones)) put(n, 'quaternion', E(x, y, z, o ?? 'YXZ'));
  return toClip(name, 1, [0, 1], tracks, { speed: 0, period: 1, pose: true });
}

function makeJumpClips(C) {
  const upper = (lean, armUp) => ({
    spine: [lean * 0.4, 0, 0], chest: [lean * 0.3, 0.05, 0], neck: [-lean * 0.4, 0, 0], head: [-lean * 0.5, 0, 0],
    'upperArm.R': [-0.3 * armUp, 0, -0.25 * armUp, 'XYZ'], 'lowerArm.R': [-0.5 * armUp, 0, 0], 'hand.R': [0, 0, 0],
    'upperArm.L': [-0.25 * armUp, 0, 0.2 * armUp, 'XYZ'], 'lowerArm.L': [-0.35 * armUp, 0, 0], 'hand.L': [0, 0, 0],
  });
  return {
    jumpUp: makePoseClip(C, 'jumpUp', {
      hips: [0, 0.98, 0], hipsRot: [0.12, 0.05, 0],
      feet: { L: { p: [0.0, 0.32, 0.12], pitch: 0.25 }, R: { p: [0.0, 0.4, -0.22], pitch: 0.7, toe: -0.3 } },
      bones: upper(0.15, 1),
    }),
    jumpFall: makePoseClip(C, 'jumpFall', {
      hips: [0, 0.98, 0], hipsRot: [0.04, 0.0, 0],
      feet: { L: { p: [0.02, 0.1, 0.1], pitch: 0.35 }, R: { p: [-0.02, 0.16, -0.05], pitch: 0.45 } },
      bones: upper(0.05, 0.7),
    }),
    jumpLand: makePoseClip(C, 'jumpLand', {
      hips: [0, 0.78, -0.03], hipsRot: [0.3, 0, 0],
      feet: { L: { p: [0.04, 0, 0.06], yaw: 0.15 }, R: { p: [-0.04, 0, -0.02], yaw: -0.15 } },
      bones: { ...upper(0.45, 0.3), neck: [-0.25, 0, 0], head: [-0.2, 0, 0] },
    }),
  };
}

/** Idle: guard stance, breathing, weight shift, looking around. Feet stay planted via IK. */
function makeIdleClip(C) {
  const D = 4.0, N = 64;
  const times = [];
  const tracks = {};
  const put = (name, prop, val) => (tracks[`${name}.${prop}`] ||= []).push(...val.toArray());
  // feet stay where the model stands in its bind pose
  const feet = { L: C.W['foot.L'].clone().setY(0), R: C.W['foot.R'].clone().setY(0) };
  for (let f = 0; f <= N; f++) {
    const t = f / N;
    times.push(t * D);
    const br = Math.sin(TAU * t * 2);
    const shift = Math.sin(TAU * t);
    const hipsPos = V(C.hips.x + 0.02 * shift, C.hy(0.965 + 0.004 * Math.sin(TAU * t * 2 + 1)), C.hips.z);
    const hipsQ = E(0.02, 0.03 * Math.sin(TAU * t), -0.03 * shift);
    put('hips', 'position', hipsPos);
    put('hips', 'quaternion', hipsQ);
    for (const s of ['L', 'R']) {
      const { ankle, worldQ } = footPose(C, s, feet[s], 0, Q(), 0);
      const r = solveLeg(C, s, hipsPos, hipsQ, ankle, worldQ, V(s === 'L' ? 0.3 : -0.3, 0, 1).normalize());
      put(`thigh.${s}`, 'quaternion', r.thighL);
      put(`shin.${s}`, 'quaternion', r.shinL);
      put(`foot.${s}`, 'quaternion', r.footL);
      put(`toe.${s}`, 'quaternion', Q());
    }
    put('spine', 'quaternion', E(0.01 + 0.012 * br, -0.02, 0.02 * shift));
    put('chest', 'quaternion', E(-0.01 + 0.018 * br, -0.03, 0.012 * shift));
    const look = Math.sin(TAU * t + 0.8);
    put('neck', 'quaternion', E(-0.01, 0.08 * look, 0));
    put('head', 'quaternion', E(-0.01 - 0.01 * br, 0.1 * look, 0.02));
    put('shoulder.R', 'quaternion', E(0, 0, -0.02 * br));
    put('shoulder.L', 'quaternion', E(0, 0, 0.02 * br));
    put('upperArm.R', 'quaternion', E(0.02 * br, 0, -0.02 * br, 'XYZ'));
    put('lowerArm.R', 'quaternion', E(-0.04 - 0.03 * br, 0, 0));
    put('hand.R', 'quaternion', E(0.05 * Math.sin(TAU * t + 2), 0, 0));
    put('upperArm.L', 'quaternion', E(0.015 * br, 0, 0.015 * br, 'XYZ'));
    put('lowerArm.L', 'quaternion', E(-0.03 * br, 0, 0));
    put('hand.L', 'quaternion', Q());
  }
  return toClip('idle', D, times, tracks, { speed: 0, period: D });
}
