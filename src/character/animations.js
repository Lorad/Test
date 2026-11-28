import * as THREE from 'three';
import { BIND, ANKLE_H } from './rig.js';

/*
 * Procedural, physically-consistent locomotion clips.
 * Foot trajectories are authored in root space (stance foot moves backwards at exactly
 * the clip's nominal speed) and legs are solved with analytic two-bone IK, so feet stay
 * planted when the clip is played at   playbackRate = actualSpeed / clip.userData.speed.
 */

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();
const E = (x, y, z, o = 'YXZ') => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, o));
const TAU = Math.PI * 2;

const W = Object.fromEntries(Object.entries(BIND).map(([k, v]) => [k, V(...v[1])]));
const local = (name) => W[name].clone().sub(W[BIND[name][0]] ?? V(0, 0, 0));

const smooth = (t) => t * t * (3 - 2 * t);
const lerp = THREE.MathUtils.lerp;

// rotation matrix from rest frame (dir,pole) to target frame
function frameQuat(dir, pole) {
  const y = dir.clone().normalize();
  const z = pole.clone().addScaledVector(y, -pole.dot(y)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

const LEG = {};
for (const s of ['L', 'R']) {
  const thigh = local(`shin.${s}`);
  const shin = local(`foot.${s}`);
  LEG[s] = {
    hipOff: local(`thigh.${s}`),
    l1: thigh.length(),
    l2: shin.length(),
    restThighQ: frameQuat(thigh, V(0, 0, 1)),
    restShinQ: frameQuat(shin, V(0, 0, 1)),
  };
}

/** Solve leg: returns local quaternions for thigh, shin, foot. */
function solveLeg(side, hipsPos, hipsQ, ankleTarget, footWorldQ, poleWorld) {
  const L = LEG[side];
  const H = L.hipOff.clone().applyQuaternion(hipsQ).add(hipsPos);
  const toT = ankleTarget.clone().sub(H);
  let d = toT.length();
  const maxD = (L.l1 + L.l2) * 0.999;
  d = Math.min(Math.max(d, Math.abs(L.l1 - L.l2) + 0.01), maxD);
  const dir = toT.normalize();
  const cosA = (L.l1 * L.l1 + d * d - L.l2 * L.l2) / (2 * L.l1 * d);
  const a = Math.acos(THREE.MathUtils.clamp(cosA, -1, 1));
  const perp = poleWorld.clone().addScaledVector(dir, -poleWorld.dot(dir)).normalize();
  const K = H.clone().addScaledVector(dir, Math.cos(a) * L.l1).addScaledVector(perp, Math.sin(a) * L.l1);
  const T = H.clone().addScaledVector(dir, d);
  const thighDir = K.clone().sub(H);
  const shinDir = T.clone().sub(K);
  // world rotations = targetFrame * restFrame^-1
  const thighW = frameQuat(thighDir, poleWorld).multiply(L.restThighQ.clone().invert());
  const shinW = frameQuat(shinDir, poleWorld).multiply(L.restShinQ.clone().invert());
  const thighL = hipsQ.clone().invert().multiply(thighW);
  const shinL = thighW.clone().invert().multiply(shinW);
  const footL = shinW.clone().invert().multiply(footWorldQ);
  return { thighL, shinL, footL };
}

/** Foot pose: ground point F (under ankle), height h, yaw, pitch a (>0 heel up, pivot toe; <0 toe up, pivot heel). */
function footPose(side, F, h, yawQ, pitch) {
  const toeRel = V(0, 0.02 - ANKLE_H, 0.115); // from ankle
  const heelRel = V(0, 0.0 - ANKLE_H, -0.06);
  const ankle0 = F.clone().add(V(0, ANKLE_H + h, 0));
  const pq = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), pitch);
  const worldQ = yawQ.clone().multiply(pq);
  let ankle;
  const pivotRel = pitch >= 0 ? toeRel : heelRel;
  const pivot = ankle0.clone().add(pivotRel.clone().applyQuaternion(yawQ));
  ankle = pivot.clone().sub(pivotRel.clone().applyQuaternion(worldQ));
  return { ankle, worldQ };
}

/**
 * Build a locomotion clip.
 * p: { name, speed, period, dir:[x,z], stance, hipY, bounce, bounceTwice, lean, sway, twist,
 *      lift, width, armSwing, elbow, toeOff, heelStrike, stanceShift, swordArm, roll }
 */
export function makeGaitClip(p) {
  const N = 48;
  const times = [];
  const tracks = {};
  const put = (name, prop, val) => {
    const k = `${name}.${prop}`;
    (tracks[k] ||= []).push(...val.toArray());
  };
  const dir = V(p.dir[0], 0, p.dir[1]).normalize();
  const side = V(dir.z, 0, -dir.x); // perpendicular (right of motion)
  const L = p.speed * p.period; // distance per cycle
  const span = L * p.stance;

  for (let f = 0; f <= N; f++) {
    const t = f / N;
    times.push(t * p.period);

    // ----- pelvis -----
    const bouncePh = p.runBounce ? Math.cos(TAU * 2 * (t - p.stance / 2)) : Math.cos(TAU * 2 * t);
    const hipY = p.hipY - p.bounce * bouncePh;
    const swayX = p.sway * Math.sin(TAU * t);
    const hipsPos = V(swayX, hipY, p.hipZ ?? 0);
    const yaw = -p.twist * Math.cos(TAU * t);
    const roll = (p.roll ?? 0.04) * Math.sin(TAU * t);
    const hipsQ = E(p.lean * 0.5, yaw, -roll);
    put('hips', 'position', hipsPos);
    put('hips', 'quaternion', hipsQ);

    // ----- legs -----
    const legQ = {};
    for (const [s, off] of [['L', 0], ['R', 0.5]]) {
      const ph = (t + off) % 1;
      const baseX = (s === 'L' ? 1 : -1) * p.width;
      let along, h = 0, pitch = 0, lat = 0;
      if (ph < p.stance) {
        const u = ph / p.stance;
        along = span * (0.5 - u) + p.stanceShift;
        // heel rise at end of stance, heel strike at start
        pitch = p.toeOff * smooth(Math.max(0, (u - 0.55) / 0.45)) - p.heelStrike * (1 - smooth(Math.min(1, u / 0.18)));
      } else {
        const u = (ph - p.stance) / (1 - p.stance);
        along = -span / 2 + span * smooth(u) + p.stanceShift;
        h = p.lift * Math.pow(Math.sin(Math.PI * u), 1.2) * (1 - 0.3 * u);
        pitch = p.toeOff * (1 - smooth(Math.min(1, u / 0.35))) * 1.1 - p.heelStrike * smooth(Math.max(0, (u - 0.6) / 0.4)) + p.swingPitch * Math.sin(Math.PI * u);
        lat = (p.swingOut ?? 0) * Math.sin(Math.PI * u);
      }
      const F = V(baseX, 0, 0).addScaledVector(dir, along).add(V(0, 0, lat));
      const footYaw = E(0, (s === 'L' ? 1 : -1) * 0.06, 0);
      const { ankle, worldQ } = footPose(s, F, h, footYaw, pitch);
      const pole = V(Math.sin(yaw) * 0.6 + (s === 'L' ? 0.12 : -0.12), 0, Math.cos(yaw)).normalize();
      const r = solveLeg(s, hipsPos, hipsQ, ankle, worldQ, pole);
      legQ[s] = r;
      put(`thigh.${s}`, 'quaternion', r.thighL);
      put(`shin.${s}`, 'quaternion', r.shinL);
      put(`foot.${s}`, 'quaternion', r.footL);
      // toe stays flat while heel is up
      put(`toe.${s}`, 'quaternion', E(Math.max(0, pitch) * -0.85, 0, 0));
    }

    // ----- spine / chest counter-rotation -----
    const spineQ = E(p.lean * 0.4 + p.breath * Math.sin(TAU * 2 * t), -yaw * 0.5, roll * 0.5);
    const chestQ = E(p.lean * 0.35, -yaw * 0.9, roll * 0.4);
    put('spine', 'quaternion', spineQ);
    put('chest', 'quaternion', chestQ);
    const headPitch = -p.lean * 1.05 + 0.03 * Math.sin(TAU * 2 * t + 0.6);
    put('neck', 'quaternion', E(headPitch * 0.4, yaw * 0.25, 0));
    put('head', 'quaternion', E(headPitch * 0.6, yaw * 0.15, -roll * 0.3));

    // ----- arms (right arm swings freely, left arm carries the sword) -----
    const swingR = p.armSwing * Math.cos(TAU * t);
    put('shoulder.R', 'quaternion', E(0, 0, -0.02 * swingR));
    put('upperArm.R', 'quaternion', E(-swingR + p.armBias, 0.05, -0.13 - p.armOut, 'XYZ'));
    put('lowerArm.R', 'quaternion', E(-(p.elbow + p.elbowSwing * Math.max(0, swingR)), 0, 0));
    put('hand.R', 'quaternion', E(-0.15, 0, -0.1));

    const sw = p.swordArm;
    const swingL = -p.armSwing * sw.swing * Math.cos(TAU * t);
    put('shoulder.L', 'quaternion', E(0, 0, 0.02 * swingL));
    put('upperArm.L', 'quaternion', E(-swingL + sw.shoulderX, sw.shoulderY ?? 0, 0.2 + sw.out, 'XYZ'));
    put('lowerArm.L', 'quaternion', E(-sw.elbow, 0, 0));
    put('hand.L', 'quaternion', E(sw.wrist + 0.05 * Math.sin(TAU * t), sw.wristY ?? 0, sw.wristZ ?? 0));
  }

  const kf = Object.entries(tracks).map(([k, vals]) =>
    k.endsWith('position') ? new THREE.VectorKeyframeTrack(k, times, vals) : new THREE.QuaternionKeyframeTrack(k, times, vals)
  );
  const clip = new THREE.AnimationClip(p.name, p.period, kf);
  clip.userData = { speed: p.speed, period: p.period, dir: [dir.x, dir.z] };
  return clip;
}

const baseGait = {
  stance: 0.6, hipY: 0.955, bounce: 0.012, sway: 0.018, twist: 0.08, lift: 0.08, width: 0.1, lean: 0.04,
  armSwing: 0.32, armBias: 0.05, armOut: 0.0, elbow: 0.25, elbowSwing: 0.25, toeOff: 0.45, heelStrike: 0.2,
  stanceShift: 0.0, swingPitch: 0.1, breath: 0.004,
  swordArm: { swing: 0.45, shoulderX: 0.1, elbow: 0.35, wrist: -0.3, wristY: -0.45, wristZ: 0.3, out: 0.12 },
};

export function createLocomotionClips() {
  const clips = {};
  clips.walk = makeGaitClip({ ...baseGait, name: 'walk', speed: 1.35, period: 1.0, dir: [0, 1] });
  clips.run = makeGaitClip({
    ...baseGait, name: 'run', speed: 3.7, period: 0.68, dir: [0, 1], stance: 0.36, hipY: 0.945, bounce: 0.028, runBounce: true,
    sway: 0.01, twist: 0.14, lift: 0.2, lean: 0.2, armSwing: 0.75, armBias: 0.1, elbow: 1.25, elbowSwing: 0.2, toeOff: 0.75,
    heelStrike: 0.1, stanceShift: -0.05, swingPitch: 0.25, width: 0.085, roll: 0.03,
    swordArm: { swing: 0.35, shoulderX: 0.25, elbow: 0.8, wrist: 0.05, wristY: -0.45, wristZ: 0.3, out: 0.18 },
  });
  clips.sprint = makeGaitClip({
    ...baseGait, name: 'sprint', speed: 6.4, period: 0.56, dir: [0, 1], stance: 0.29, hipY: 0.925, bounce: 0.035, runBounce: true,
    sway: 0.005, twist: 0.18, lift: 0.3, lean: 0.42, armSwing: 1.05, armBias: 0.15, elbow: 1.45, elbowSwing: 0.15, toeOff: 1.0,
    heelStrike: 0.0, stanceShift: -0.1, swingPitch: 0.4, width: 0.075, roll: 0.02,
    swordArm: { swing: 0.25, shoulderX: 0.6, elbow: 0.7, wrist: -0.2, wristY: -0.45, wristZ: 0.3, out: 0.22 },
  });
  clips.back = makeGaitClip({
    ...baseGait, name: 'back', speed: 1.5, period: 0.9, dir: [0, -1], stance: 0.6, lean: -0.02, toeOff: -0.1, heelStrike: -0.25,
    lift: 0.09, swingPitch: 0.15, armSwing: 0.2, twist: 0.06,
  });
  for (const [name, dx] of [['strafeL', 1], ['strafeR', -1]]) {
    clips[name] = makeGaitClip({
      ...baseGait, name, speed: 1.6, period: 0.7, dir: [dx, 0], stance: 0.5, width: 0.15, lift: 0.1, twist: 0.04, sway: 0.0,
      toeOff: 0.25, heelStrike: 0.05, swingPitch: 0.15, swingOut: 0.07, armSwing: 0.12, lean: 0.06, roll: 0.06 * dx,
    });
  }
  clips.idle = makeIdleClip();
  Object.assign(clips, makeJumpClips());
  return clips;
}

/** Static pose clip solved with leg IK. pose: { hips:[x,y,z], hipsRot:[x,y,z], feet:{L:{p,h,pitch,yaw},R:...}, bones:{name:[x,y,z,order?]} } */
function makePoseClip(name, pose) {
  const tracks = [];
  const times = [0, 1];
  const q = (n, quat) => tracks.push(new THREE.QuaternionKeyframeTrack(`${n}.quaternion`, times, [...quat.toArray(), ...quat.toArray()]));
  const hipsPos = V(...pose.hips);
  const hipsQ = E(...pose.hipsRot);
  tracks.push(new THREE.VectorKeyframeTrack('hips.position', times, [...hipsPos.toArray(), ...hipsPos.toArray()]));
  q('hips', hipsQ);
  for (const s of ['L', 'R']) {
    const f = pose.feet[s];
    const { ankle, worldQ } = footPose(s, V(...f.p), f.h ?? 0, E(0, f.yaw ?? 0, 0), f.pitch ?? 0);
    const pole = V(s === 'L' ? 0.15 : -0.15, 0, 1).normalize();
    const r = solveLeg(s, hipsPos, hipsQ, ankle, worldQ, pole);
    q(`thigh.${s}`, r.thighL);
    q(`shin.${s}`, r.shinL);
    q(`foot.${s}`, r.footL);
    q(`toe.${s}`, E(f.toe ?? 0, 0, 0));
  }
  for (const [n, [x, y, z, o]] of Object.entries(pose.bones)) q(n, E(x, y, z, o ?? 'YXZ'));
  const clip = new THREE.AnimationClip(name, 1, tracks);
  clip.userData = { speed: 0, period: 1, pose: true };
  return clip;
}

export function makeJumpClips() {
  const upper = (lean, armUp) => ({
    spine: [lean * 0.4, 0, 0], chest: [lean * 0.3, 0.05, 0], neck: [-lean * 0.4, 0, 0], head: [-lean * 0.5, 0, 0],
    'shoulder.R': [0, 0, -0.08 * armUp], 'shoulder.L': [0, 0, 0.05 * armUp],
    'upperArm.R': [-0.5 * armUp, 0.1, -0.35 - 0.6 * armUp, 'XYZ'], 'lowerArm.R': [-0.9, 0, 0], 'hand.R': [-0.2, 0, -0.2],
    'upperArm.L': [0.35, 0, 0.35 + 0.35 * armUp, 'XYZ'], 'lowerArm.L': [-0.4, 0, 0], 'hand.L': [-0.4, -0.45, 0.3],
  });
  return {
    // rising: knees tucked, one leg forward
    jumpUp: makePoseClip('jumpUp', {
      hips: [0, 0.98, 0], hipsRot: [0.12, 0.05, 0],
      feet: { L: { p: [0.1, 0.32, 0.12], pitch: 0.25 }, R: { p: [-0.1, 0.4, -0.22], pitch: 0.7, toe: -0.3 } },
      bones: upper(0.15, 1),
    }),
    // falling: legs reach down for the landing
    jumpFall: makePoseClip('jumpFall', {
      hips: [0, 0.98, 0], hipsRot: [0.04, 0.0, 0],
      feet: { L: { p: [0.12, 0.1, 0.1], pitch: 0.35 }, R: { p: [-0.12, 0.16, -0.05], pitch: 0.45 } },
      bones: upper(0.05, 0.7),
    }),
    // crouch on take-off / landing (feet planted)
    jumpLand: makePoseClip('jumpLand', {
      hips: [0, 0.76, -0.03], hipsRot: [0.32, 0, 0],
      feet: { L: { p: [0.13, 0, 0.06], yaw: 0.15 }, R: { p: [-0.13, 0, -0.02], yaw: -0.15 } },
      bones: { ...upper(0.45, 0.2), neck: [-0.25, 0, 0], head: [-0.2, 0, 0] },
    }),
  };
}

/** Idle: relaxed stance, sword tip lowered to the ground, breathing and weight shift. */
export function makeIdleClip() {
  const D = 4.0, N = 64;
  const times = [];
  const tracks = {};
  const put = (name, prop, val) => (tracks[`${name}.${prop}`] ||= []).push(...val.toArray());
  for (let f = 0; f <= N; f++) {
    const t = f / N;
    times.push(t * D);
    const br = Math.sin(TAU * t * 2); // breathing (2 breaths / loop)
    const shift = Math.sin(TAU * t);
    const hipsPos = V(0.022 * shift, 0.952 + 0.004 * Math.sin(TAU * t * 2 + 1), 0.0);
    const hipsQ = E(0.02, 0.05 + 0.02 * Math.sin(TAU * t), -0.035 * shift);
    put('hips', 'position', hipsPos);
    put('hips', 'quaternion', hipsQ);
    // feet planted
    const feet = { L: V(0.135, 0, 0.03), R: V(-0.12, 0, -0.04) };
    for (const s of ['L', 'R']) {
      const yawQ = E(0, s === 'L' ? 0.22 : -0.28, 0);
      const { ankle, worldQ } = footPose(s, feet[s], 0, yawQ, 0);
      const pole = V(s === 'L' ? 0.35 : -0.35, 0, 1).normalize();
      const r = solveLeg(s, hipsPos, hipsQ, ankle, worldQ, pole);
      put(`thigh.${s}`, 'quaternion', r.thighL);
      put(`shin.${s}`, 'quaternion', r.shinL);
      put(`foot.${s}`, 'quaternion', r.footL);
      put(`toe.${s}`, 'quaternion', Q());
    }
    put('spine', 'quaternion', E(0.01 + 0.012 * br, -0.03, 0.02 * shift));
    put('chest', 'quaternion', E(-0.02 + 0.018 * br, -0.04, 0.012 * shift));
    const look = Math.sin(TAU * t + 0.8);
    put('neck', 'quaternion', E(-0.02, 0.08 * look, 0));
    put('head', 'quaternion', E(-0.03 - 0.01 * br, 0.1 * look, 0.04));
    put('shoulder.R', 'quaternion', E(0, 0, -0.03 * br));
    put('shoulder.L', 'quaternion', E(0, 0, 0.03 * br));
    put('upperArm.R', 'quaternion', E(0.06 + 0.02 * br, 0.1, -0.16, 'XYZ'));
    put('lowerArm.R', 'quaternion', E(-0.3, 0, 0));
    put('hand.R', 'quaternion', E(-0.1, 0, -0.12));
    // sword hand: point the blade down to the ground at the side
    put('upperArm.L', 'quaternion', E(-0.08 + 0.015 * br, 0.0, 0.2, 'XYZ'));
    put('lowerArm.L', 'quaternion', E(-0.45, 0, 0));
    put('hand.L', 'quaternion', E(-0.78, 0.0, -0.06));
  }
  const kf = Object.entries(tracks).map(([k, vals]) =>
    k.endsWith('position') ? new THREE.VectorKeyframeTrack(k, times, vals) : new THREE.QuaternionKeyframeTrack(k, times, vals)
  );
  const clip = new THREE.AnimationClip('idle', D, kf);
  clip.userData = { speed: 0, period: D };
  return clip;
}
