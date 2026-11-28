import * as THREE from 'three';
import { skinFn, skinRigid, smooth, weightsAlong, latheBetween, latheY, gridSurface, thicken } from '../geometry.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export const HEAD_CENTER = V(0, 1.625, 0.008);
export const HEAD_R = 0.1;

/** Anime head shape: big cranium, narrow tapered chin. v is head-local (relative to HEAD_CENTER). */
export function deformHead(v) {
  v.x *= 0.93;
  if (v.y < 0) {
    const k = Math.min(1, -v.y / HEAD_R);
    const p = Math.pow(k, 1.5);
    v.x *= 1 - 0.42 * p;
    v.z *= 1 - 0.18 * p;
    v.y *= 1.22;
    v.z += 0.016 * p * Math.max(0, v.z / HEAD_R + 0.2);
    // flatten cheeks at side-front a bit
  } else {
    v.z -= 0.006 * (v.y / HEAD_R);
  }
  // slightly flatter face plane
  if (v.z > 0.06) v.z = 0.06 + (v.z - 0.06) * 0.8;
  return v;
}

function sphere(r, ws, hs, sx, sy, sz, c) {
  const g = new THREE.SphereGeometry(r, ws, hs);
  g.scale(sx, sy, sz);
  g.translate(c.x, c.y, c.z);
  return g;
}

function torusAround(R, tube, y, { sz = 0.75, tiltZ = 0, tiltX = 0, cz = -0.01, cx = 0, seg = 48 } = {}) {
  const g = new THREE.TorusGeometry(R, tube, 8, seg);
  g.rotateX(Math.PI / 2);
  g.scale(1, 1, sz);
  g.rotateZ(tiltZ);
  g.rotateX(tiltX);
  g.translate(cx, y, cz);
  return g;
}

/** A skirt / tabard panel wrapping around the body. Returns {geo, chainPts}. */
function panel({ ang, span, yTop, yBot, rTop, rBot, zs = 0.75, cz = -0.01, flare = 0, cols = 10, rows = 10, bulge = 0 }) {
  const geo = gridSurface(cols, rows, (u, v, P) => {
    const a = ang + (u - 0.5) * span * (1 + flare * v);
    const r = THREE.MathUtils.lerp(rTop, rBot, v) + bulge * Math.sin(v * Math.PI);
    P.set(Math.sin(a) * r, THREE.MathUtils.lerp(yTop, yBot, v), cz + Math.cos(a) * r * zs);
  });
  const chainPts = [];
  const n = 3;
  for (let i = 0; i <= n; i++) {
    const v = i / n;
    const r = THREE.MathUtils.lerp(rTop, rBot, v) + bulge * Math.sin(v * Math.PI);
    chainPts.push(V(Math.sin(ang) * r, THREE.MathUtils.lerp(yTop, yBot, v), cz + Math.cos(ang) * r * zs));
  }
  return { geo, chainPts };
}

/** Skin by chain parameter t in [0,1]: blends smoothly along chain bones. anchor = parent bone index. */
export function chainWeights(t, bones, anchor) {
  const n = bones.length;
  const f = Math.min(t * n, n - 1e-4);
  const k = Math.floor(f);
  const fr = f - k;
  const out = [[bones[k], 1]];
  if (fr > 0.5 && k + 1 < n) {
    const w = 0.5 * smooth(0.5, 1, fr);
    out[0][1] -= w;
    out.push([bones[k + 1], w]);
  }
  if (fr < 0.5) {
    const prev = k > 0 ? bones[k - 1] : anchor;
    const w = 0.5 * (1 - smooth(0, 0.5, fr));
    out[0][1] -= w;
    out.push([prev, w]);
  }
  return out;
}

export function buildBody(rig, add, chains) {
  const I = (n) => rig.idx(n);
  const W = rig.worldBind;

  // ---------------- Torso ----------------
  const torsoLevels = [[I('hips'), 1.0], [I('spine'), 1.12], [I('chest'), 1.27], [I('neck'), 1.47]];
  const torsoSkin = (g) => skinFn(g, (x, y) => weightsAlong(torsoLevels, y));
  const sz = 0.72;
  // pelvis (pink trousers top)
  add(torsoSkin(latheY([[0.855, 0.02], [0.875, 0.095], [0.91, 0.138], [0.96, 0.145], [1.0, 0.142], [1.045, 0.134]], { sz, cz: -0.01 })), 'pink');
  // bare midriff
  add(torsoSkin(latheY([[1.04, 0.137], [1.08, 0.128], [1.12, 0.125], [1.16, 0.131], [1.19, 0.138]], { sz: 0.7, cz: -0.01 })), 'skin');
  // navel hint
  add(skinRigid(sphere(0.006, 8, 6, 1, 1.4, 0.4, V(0, 1.09, 0.078)), I('spine')), 'pink', { outline: false });
  // chest / shirt
  add(torsoSkin(latheY([[1.185, 0.139], [1.24, 0.15], [1.3, 0.157], [1.36, 0.15], [1.4, 0.125], [1.43, 0.07], [1.45, 0.045]], { sz: 0.66, cz: -0.012 })), 'shirt');

  // ---------------- Neck & head ----------------
  const neck = latheBetween(V(0, 1.42, -0.012), V(0, 1.585, -0.0), [[0, 0.042], [0.5, 0.036], [1, 0.034]], { segments: 14, sz: 0.9 });
  add(skinFn(neck, (x, y) => weightsAlong([[I('neck'), 1.47], [I('head'), 1.55]], y)), 'skin');

  const head = new THREE.SphereGeometry(HEAD_R, 48, 36);
  {
    const p = head.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      deformHead(v);
      p.setXYZ(i, v.x + HEAD_CENTER.x, v.y + HEAD_CENTER.y, v.z + HEAD_CENTER.z);
    }
    head.computeVertexNormals();
  }
  add(skinRigid(head, I('head')), 'skin');

  // face decal (eyes, brows, mouth), same deformation, slightly inflated
  const face = new THREE.SphereGeometry(HEAD_R * 1.006, 48, 36, Math.PI / 2 - 1.05, 2.1, 0.95, 1.5);
  {
    const p = face.attributes.position;
    const uv = face.attributes.uv;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      deformHead(v);
      uv.setXY(i, 0.5 + v.x / 0.2, 0.5 + v.y / 0.2);
      p.setXYZ(i, v.x + HEAD_CENTER.x, v.y + HEAD_CENTER.y, v.z + HEAD_CENTER.z);
    }
    face.computeVertexNormals();
  }
  add(skinRigid(face, I('head')), 'face', { outline: false, shadow: false });

  // ears (mostly hidden under hair)
  for (const s of [1, -1]) {
    const ear = sphere(0.022, 12, 10, 0.45, 1, 0.75, V(s * 0.087, 1.615, -0.005));
    ear.rotateZ(0);
    add(skinRigid(ear, I('head')), 'skin');
  }

  // ---------------- Arms ----------------
  for (const s of ['L', 'R']) {
    const sx = s === 'L' ? 1 : -1;
    const sh = W[`upperArm.${s}`];
    const el = W[`lowerArm.${s}`];
    const wr = W[`hand.${s}`];
    const ua = I(`upperArm.${s}`), la = I(`lowerArm.${s}`), ha = I(`hand.${s}`);

    const upper = latheBetween(sh.clone().add(V(-sx * 0.01, 0.03, 0)), el, [[0, 0.05], [0.2, 0.047], [0.7, 0.04], [1, 0.036]], { segments: 14 });
    const ut = upper.userData.t;
    add(skinFn(upper, (x, y, z, i) => {
      const t = ut[i];
      const wc = 1 - smooth(0, 0.25, t);
      const wl = smooth(0.8, 1.05, t) * 0.5;
      return [[I('chest'), wc * 0.4], [ua, 1 - wc * 0.4 - wl], [la, wl]];
    }), 'skin');

    // flared white sleeve with zigzag + fringe
    const sleeve = latheBetween(sh.clone().add(V(-sx * 0.015, 0.045, 0)), sh.clone().lerp(el, 0.72), [[0, 0.06], [0.25, 0.075], [0.6, 0.095], [1, 0.12]], { segments: 22, sz: 0.85 });
    add(skinFn(sleeve, (x, y, z, i) => [[ua, 0.85 + 0.15 * sleeve.userData.t[i]], [I('chest'), 0.15 * (1 - sleeve.userData.t[i])]]), 'sleeve', { outline: false });

    // forearm with glove / bracer
    const fore = latheBetween(el, wr, [[0, 0.037], [0.3, 0.041], [0.85, 0.034], [1, 0.032]], { segments: 14 });
    const ft = fore.userData.t;
    add(skinFn(fore, (x, y, z, i) => {
      const t = ft[i];
      const wu = 0.5 * (1 - smooth(0, 0.2, t));
      const wh = 0.5 * smooth(0.85, 1.05, t);
      return [[ua, wu], [la, 1 - wu - wh], [ha, wh]];
    }), 'glove');
    // bands
    const bands = s === 'L' ? [0.25, 0.45, 0.65, 0.88] : [0.88];
    for (const bt of bands) {
      const c = el.clone().lerp(wr, bt);
      const r = bt < 0.5 ? 0.043 : 0.038;
      const ring = latheBetween(c.clone().addScaledVector(wr.clone().sub(el).normalize(), -0.012), c.clone().addScaledVector(wr.clone().sub(el).normalize(), 0.012), [[0, r], [0.5, r + 0.004], [1, r]], { segments: 16 });
      add(skinRigid(ring, la), 'gold');
    }
    // hand: fist
    const hc = wr.clone().add(V(0, -0.045, 0.006));
    add(skinRigid(sphere(0.03, 14, 12, 0.85, 1.25, 1.15, hc), ha), 'glove');
    // fingers curled (knuckles)
    for (let f = 0; f < 4; f++) {
      const fy = hc.y + 0.02 - f * 0.018;
      const fing = sphere(0.0125, 10, 8, 1.6, 0.9, 1, V(hc.x - sx * 0.006, fy - 0.012, hc.z + 0.03));
      add(skinRigid(fing, ha), 'skin');
    }
    const thumb = latheBetween(hc.clone().add(V(-sx * 0.022, 0.025, 0.012)), hc.clone().add(V(-sx * 0.016, -0.015, 0.038)), [[0, 0.012], [1, 0.01]], { segments: 8 });
    add(skinRigid(thumb, ha), 'skin');
  }

  // ---------------- Legs ----------------
  for (const s of ['L', 'R']) {
    const sx = s === 'L' ? 1 : -1;
    const th = I(`thigh.${s}`), sh = I(`shin.${s}`), ft = I(`foot.${s}`), to = I(`toe.${s}`);
    const hip = W[`thigh.${s}`];
    const knee = W[`shin.${s}`];
    const ank = W[`foot.${s}`];

    // puffy pink trousers on thigh
    const pant = latheBetween(hip.clone().add(V(sx * 0.005, 0.07, -0.005)), knee.clone().add(V(0, -0.03, 0)), [[0, 0.08], [0.25, 0.088], [0.6, 0.085], [0.85, 0.074], [1, 0.062]], { segments: 18, sz: 1.05 });
    const pt = pant.userData.t;
    add(skinFn(pant, (x, y, z, i) => {
      const t = pt[i];
      const wh = 1 - smooth(0.0, 0.3, t);
      const ws = 0.5 * smooth(0.86, 1.05, t);
      return [[I('hips'), wh * 0.85], [th, 1 - wh * 0.85 - ws], [sh, ws]];
    }), 'pink');

    // white striped puffy lower legs
    const shinG = latheBetween(knee.clone().add(V(0, 0.03, 0)), ank.clone().add(V(0, 0.08, 0)), [[0, 0.06], [0.2, 0.07], [0.55, 0.074], [0.85, 0.064], [1, 0.05]], { segments: 18, sz: 1.05 });
    const stt = shinG.userData.t;
    add(skinFn(shinG, (x, y, z, i) => {
      const t = stt[i];
      const wt = 0.5 * (1 - smooth(0, 0.18, t));
      return [[th, wt], [sh, 1 - wt]];
    }), 'stripes');
    // knee band
    const kb = latheBetween(knee.clone().add(V(0, 0.035, 0)), knee.clone().add(V(0, 0.005, 0)), [[0, 0.067], [0.5, 0.071], [1, 0.064]], { segments: 18 });
    add(skinFn(kb, () => [[th, 0.4], [sh, 0.6]]), 'red');

    // boot shaft
    const boot = latheY([[0.02, 0.05], [0.06, 0.05], [0.1, 0.047], [0.15, 0.05], [0.19, 0.056]], { segments: 18, cx: ank.x, cz: -0.005 });
    add(skinFn(boot, (x, y) => [[ft, 1 - smooth(0.1, 0.17, y)], [sh, smooth(0.1, 0.17, y)]]), 'leather');
    // folded cuff
    const cuff = latheY([[0.17, 0.058], [0.2, 0.066], [0.235, 0.07], [0.245, 0.06]], { segments: 18, cx: ank.x, cz: -0.003 });
    add(skinRigid(cuff, sh), 'leatherDark');
    // foot
    const foot = new THREE.SphereGeometry(1, 20, 14);
    {
      const p = foot.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let x = p.getX(i) * 0.05, y = p.getY(i) * 0.048, z = p.getZ(i) * 0.125;
        y = Math.max(y, -0.04);
        if (z > 0.05) y *= 1 - 0.35 * smooth(0.05, 0.125, z); // flatter toe
        p.setXYZ(i, ank.x + x, 0.048 + y, 0.045 + z);
      }
      foot.computeVertexNormals();
    }
    add(skinFn(foot, (x, y, z) => [[ft, 1 - smooth(0.08, 0.13, z)], [to, smooth(0.08, 0.13, z)]]), 'leather');
    // sole
    const sole = new THREE.BoxGeometry(0.096, 0.014, 0.25, 2, 1, 6);
    sole.translate(ank.x, 0.007, 0.045);
    {
      const p = sole.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const z = p.getZ(i) - 0.045;
        const k = Math.abs(z) / 0.125;
        p.setX(i, ank.x + (p.getX(i) - ank.x) * (1 - 0.35 * k * k));
      }
      sole.computeVertexNormals();
    }
    add(skinFn(sole, (x, y, z) => [[ft, 1 - smooth(0.08, 0.13, z)], [to, smooth(0.08, 0.13, z)]]), 'leatherDark');
    // straps + buckle
    for (const [y, r] of [[0.075, 0.052], [0.13, 0.05]]) {
      const st = latheY([[y - 0.008, r], [y, r + 0.004], [y + 0.008, r]], { segments: 18, cx: ank.x, cz: -0.004 });
      add(skinFn(st, (x, yy) => [[ft, 1 - smooth(0.1, 0.17, yy)], [sh, smooth(0.1, 0.17, yy)]]), 'leatherDark');
      const bk = new THREE.BoxGeometry(0.02, 0.018, 0.008);
      bk.translate(ank.x + sx * 0.0, y, r + 0.0);
      add(skinFn(bk, () => [[y > 0.11 ? sh : ft, 1]]), 'gold');
    }
  }

  // ---------------- Capelet ----------------
  const cape = latheY([[1.215, 0.262], [1.27, 0.245], [1.33, 0.222], [1.385, 0.19], [1.425, 0.142], [1.455, 0.09], [1.478, 0.07], [1.55, 0.074]], { segments: 48, sz: 0.58, cz: -0.02 });
  add(skinFn(cape, (x, y, z) => {
    const ax = Math.abs(x);
    const wArm = 0.45 * smooth(0.12, 0.27, ax) * (1 - smooth(1.36, 1.43, y));
    const arm = x > 0 ? I('upperArm.L') : I('upperArm.R');
    const wn = smooth(1.46, 1.52, y);
    return [[I('chest'), 1 - wArm - wn * 0.8], [arm, wArm], [I('neck'), wn * 0.8]];
  }), 'cape');
  // clasp
  add(skinRigid(torusAround(0.016, 0.004, 1.44, { sz: 1, cz: 0.045, tiltX: Math.PI / 2 }), I('chest')), 'gold');
  add(skinRigid(sphere(0.012, 12, 10, 1, 1, 0.6, V(0, 1.44, 0.048)), I('chest')), 'gemBlue', { outline: false });

  // ---------------- Waist: sash, crossed belts, bow ----------------
  add(skinFn(torusAround(0.142, 0.016, 1.045, { sz: 0.75, cz: -0.012 }), (x, y) => [[I('hips'), 0.6], [I('spine'), 0.4]]), 'red');
  for (const tilt of [0.2, -0.2]) {
    add(skinRigid(torusAround(0.16, 0.011, 0.985, { sz: 0.74, tiltZ: tilt, cz: -0.01 }), I('hips')), 'belt');
  }
  add(skinRigid(sphere(0.018, 12, 10, 1.2, 1, 0.5, V(0, 0.985, 0.112)), I('hips')), 'gold');
  // bow at the back
  for (const sx of [1, -1]) {
    const loop = new THREE.TorusGeometry(0.035, 0.012, 8, 20);
    loop.scale(1.3, 0.75, 0.6);
    loop.translate(sx * 0.045, 1.045, -0.13);
    add(skinRigid(loop, I('hips')), 'red');
  }
  add(skinRigid(sphere(0.018, 10, 8, 1, 1, 0.7, V(0, 1.045, -0.125)), I('hips')), 'red');
  for (const sx of [1, -1]) {
    const pts = [V(sx * 0.012, 1.04, -0.128), V(sx * 0.03, 0.95, -0.15), V(sx * 0.045, 0.86, -0.16), V(sx * 0.06, 0.76, -0.165)];
    const names = rig.addChain(`ribbon${sx > 0 ? 'L' : 'R'}`, 'hips', pts);
    const g = gridSurface(2, 12, (u, v, P) => {
      const c = new THREE.CatmullRomCurve3(pts).getPointAt(v);
      P.set(c.x + (u - 0.5) * 0.045, c.y, c.z);
    });
    const tg = thicken(g, 0.004);
    add(skinFn(tg, (x, y, z, i) => chainWeights(tg.userData.t[i], names.map(I), I('hips'))), 'red');
    chains.push({ bones: names, stiffness: 0.05, damping: 0.06, gravity: 1, radius: 0.02, colliders: 'legs' });
  }

  // ---------------- Apron & tassets (physics panels) ----------------
  const panels = [
    { name: 'apronF', mat: 'apron', ang: 0, span: 1.0, yTop: 1.03, yBot: 0.6, rTop: 0.158, rBot: 0.205, zs: 0.76, flare: 0.25, stiff: 0.09 },
    { name: 'apronB', mat: 'apron', ang: Math.PI, span: 1.1, yTop: 1.03, yBot: 0.66, rTop: 0.158, rBot: 0.21, zs: 0.8, flare: 0.25, stiff: 0.09 },
    { name: 'tassetLF', mat: 'swirl', ang: 0.95, span: 0.95, yTop: 1.02, yBot: 0.78, rTop: 0.165, rBot: 0.2, zs: 0.82, bulge: 0.012, stiff: 0.12 },
    { name: 'tassetRF', mat: 'swirl', ang: -0.95, span: 0.95, yTop: 1.02, yBot: 0.78, rTop: 0.165, rBot: 0.2, zs: 0.82, bulge: 0.012, stiff: 0.12 },
    { name: 'tassetLB', mat: 'swirl', ang: 2.0, span: 0.9, yTop: 1.015, yBot: 0.8, rTop: 0.163, rBot: 0.195, zs: 0.82, bulge: 0.01, stiff: 0.12 },
    { name: 'tassetRB', mat: 'swirl', ang: -2.0, span: 0.9, yTop: 1.015, yBot: 0.8, rTop: 0.163, rBot: 0.195, zs: 0.82, bulge: 0.01, stiff: 0.12 },
  ];
  for (const p of panels) {
    const { geo, chainPts } = panel({ ...p, cols: 10, rows: 9 });
    const names = rig.addChain(p.name, 'hips', chainPts);
    const g = thicken(geo, 0.006);
    add(skinFn(g, (x, y, z, i) => chainWeights(g.userData.t[i], names.map(I), I('hips'))), p.mat);
    chains.push({ bones: names, stiffness: p.stiff, damping: 0.08, gravity: 0.6, radius: 0.03, colliders: 'legs' });
  }
}
