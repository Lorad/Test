import * as THREE from 'three';
import { skinFn, skinRigid, strandGeometry, gridSurface } from '../geometry.js';
import { HEAD_CENTER as HC, HEAD_R, chainWeights } from './body.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// deterministic random
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const rr = (a, b) => a + (b - a) * rnd();

/** Point on scalp. az: 0 = front, +PI/2 = character left (+X). el: elevation from equator. */
function scalp(az, el, k = 1) {
  const r = HEAD_R * k;
  return V(Math.sin(az) * Math.cos(el) * r * 0.95, Math.sin(el) * r, Math.cos(az) * Math.cos(el) * r).add(HC);
}

function refFn(P) {
  // flat side of the strand faces away from head (top) or body axis (below)
  const c = V(0, Math.min(P.y, HC.y), HC.z - 0.02);
  if (P.y < HC.y) c.y = P.y;
  return P.clone().sub(c).normalize();
}

/** Resample a curve into n+1 evenly spaced chain points. */
function chainPoints(curvePts, n) {
  const c = new THREE.CatmullRomCurve3(curvePts, false, 'centripetal');
  return Array.from({ length: n + 1 }, (_, i) => c.getPointAt(i / n));
}

export function buildHair(rig, add, chains) {
  const I = (n) => rig.idx(n);
  const head = I('head');

  // ---------- scalp cap ----------
  const cap = gridSurface(48, 18, (u, v, P) => {
    const az = u * Math.PI * 2;
    const front = (1 + Math.cos(az)) / 2; // 1 at front
    const thMax = THREE.MathUtils.lerp(2.25, 1.12, Math.pow(front, 1.4));
    const th = v * thMax;
    const r = HEAD_R * 1.035;
    const p = V(Math.sin(az) * Math.sin(th) * r * 0.97, Math.cos(th) * r, Math.cos(az) * Math.sin(th) * r);
    if (p.y < 0) {
      // follow back of skull/neck nape, narrow a bit
      p.x *= 1 - 0.25 * Math.min(1, -p.y / HEAD_R);
    }
    P.copy(p).add(HC);
  });
  // make sure normals point outward
  {
    const n = cap.attributes.normal, p = cap.attributes.position;
    const i = 200;
    const out = V(p.getX(i), p.getY(i), p.getZ(i)).sub(HC);
    if (out.dot(V(n.getX(i), n.getY(i), n.getZ(i))) < 0) {
      const idx = cap.index.array;
      for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
      cap.computeVertexNormals();
    }
  }
  add(skinRigid(cap, head), 'hair');

  // ---------- strands helper ----------
  const lock = ({ name, pts, strands = 4, spread = 0.03, width = 0.045, thick = 0.014, bones = 0, stiffness = 0.06, gravity = 1, segments = 18, lenVar = 0.15, curlOut = 0 }) => {
    let boneIdx = null;
    if (bones > 0) {
      const cp = chainPoints(pts, bones);
      const names = rig.addChain(name, 'head', cp);
      boneIdx = names.map(I);
      chains.push({ bones: names, stiffness, damping: 0.07, gravity, radius: 0.035, colliders: 'body' });
    }
    // lateral direction for spreading sub-strands
    const root = pts[0];
    const down = pts[pts.length - 1].clone().sub(root).normalize();
    const out = refFn(pts[Math.floor(pts.length / 2)]);
    const side = new THREE.Vector3().crossVectors(down, out).normalize();
    for (let s = 0; s < strands; s++) {
      const off = strands === 1 ? 0 : (s / (strands - 1) - 0.5) * 2;
      const lenK = 1 - rnd() * lenVar;
      const jit = rr(-0.3, 0.3);
      const sp = pts.map((p, i) => {
        const t = i / (pts.length - 1);
        const q = p.clone().addScaledVector(side, (off + jit * 0.5) * spread * (0.35 + t));
        q.addScaledVector(out, (Math.abs(off) < 0.4 ? 0.006 : -0.004) + curlOut * t * t);
        return q;
      });
      // shorten
      const c = new THREE.CatmullRomCurve3(sp, false, 'centripetal');
      const sp2 = Array.from({ length: sp.length + 2 }, (_, i) => c.getPointAt((i / (sp.length + 1)) * lenK));
      const wK = rr(0.8, 1.15) * (1 - Math.abs(off) * 0.25);
      const geo = strandGeometry(sp2, {
        segments,
        radial: 7,
        width: (t) => width * wK * Math.pow(1 - t, 0.75) * (0.75 + 0.6 * Math.sin(Math.min(1, t * 2.2) * Math.PI * 0.5)) + 0.0008,
        thick: (t) => thick * (1 - t * 0.8) + 0.0006,
        ref: (P) => refFn(P),
      });
      const ts = geo.userData.t;
      if (boneIdx) {
        add(skinFn(geo, (x, y, z, i) => chainWeights(ts[i] * lenK, boneIdx, head)), 'hair');
      } else {
        add(skinRigid(geo, head), 'hair');
      }
    }
  };

  // ---------- long back mane (down to the knees) ----------
  const backLocks = 9;
  for (let i = 0; i < backLocks; i++) {
    const u = i / (backLocks - 1); // 0 = right side, 1 = left side
    const az = Math.PI + (u - 0.5) * 2.3;
    const el = 0.55 - Math.abs(u - 0.5) * 0.5 + rr(-0.05, 0.05);
    const len = 0.82 + (1 - Math.abs(u - 0.5) * 1.6) * 0.17 + rr(-0.05, 0.05);
    const sx = Math.sin(az);
    const S = scalp(az, el, 1.02);
    const fan = sx * 0.12;
    const pts = [
      S,
      V(S.x + sx * 0.05, S.y + 0.015, S.z - 0.045),
      V(sx * 0.16 + fan * 0.2, HC.y - 0.12, -0.19 - (1 - Math.abs(sx)) * 0.02),
      V(sx * 0.2 + fan * 0.6, HC.y - 0.38, -0.255),
      V(sx * 0.22 + fan * 1.0, HC.y - 0.62 * len, -0.27),
      V(sx * 0.2 + fan * 1.5 + rr(-0.03, 0.03), HC.y - 0.92 * len, -0.25 + rr(-0.04, 0.0)),
    ];
    lock({ name: `hairB${i}`, pts, strands: 4, spread: 0.032, width: 0.05, thick: 0.016, bones: 5, stiffness: 0.035, segments: 24, curlOut: 0.02 });
  }
  // inner back layer (fills volume, slightly shorter)
  for (let i = 0; i < 6; i++) {
    const u = i / 5;
    const az = Math.PI + (u - 0.5) * 1.7;
    const sx = Math.sin(az);
    const S = scalp(az, 0.15, 1.0);
    const pts = [
      S,
      V(sx * 0.12, HC.y - 0.1, -0.16),
      V(sx * 0.15, HC.y - 0.33, -0.235),
      V(sx * 0.17, HC.y - 0.55, -0.245),
      V(sx * 0.2, HC.y - 0.74, -0.23),
    ];
    lock({ name: `hairI${i}`, pts, strands: 3, spread: 0.035, width: 0.05, thick: 0.014, bones: 4, stiffness: 0.04, segments: 20 });
  }

  // ---------- side locks over the shoulders ----------
  for (const sx of [1, -1]) {
    for (let k = 0; k < 2; k++) {
      const az = sx * (1.25 + k * 0.35);
      const S = scalp(az, 0.25 + k * 0.1, 1.02);
      const pts = [
        S,
        V(sx * 0.108, HC.y - 0.04, S.z - 0.01 - k * 0.02),
        V(sx * (0.125 + k * 0.02), HC.y - 0.13, -0.025 - k * 0.04),
        V(sx * (0.22 + k * 0.02), HC.y - 0.24, -0.1 - k * 0.04),
        V(sx * (0.28 + k * 0.02), HC.y - 0.42, -0.17 - k * 0.03),
        V(sx * (0.3 + k * 0.03), HC.y - 0.58, -0.2),
      ];
      lock({ name: `hairS${sx > 0 ? 'L' : 'R'}${k}`, pts, strands: 3, spread: 0.025, width: 0.04, thick: 0.013, bones: 4, stiffness: 0.05, segments: 20 });
    }
    // face framing strands (rigid)
    const S = scalp(sx * 0.75, 0.45, 1.03);
    lock({
      pts: [S, V(sx * 0.085, HC.y + 0.01, 0.075), V(sx * 0.082, HC.y - 0.06, 0.06), V(sx * 0.07, HC.y - 0.12, 0.045)],
      strands: 2, spread: 0.012, width: 0.022, thick: 0.009, segments: 12,
    });
  }

  // ---------- bangs (rigid to head) ----------
  const bangs = [
    [-0.88, 0.0, 0.06], [-0.58, 0.012, 0.045], [-0.3, 0.035, 0.04], [0.0, -0.03, 0.045], [0.3, 0.035, 0.04], [0.58, 0.012, 0.045], [0.88, 0.0, 0.06],
  ];
  for (const [az, tipY, w] of bangs) {
    const S = scalp(az * 1.1 + Math.PI * 0, 0.95, 1.03);
    const sx = Math.sin(az);
    const pts = [
      S,
      V(S.x + sx * 0.03, HC.y + 0.095, 0.09),
      V(sx * 0.085 + Math.sign(az) * 0.01, HC.y + 0.05, 0.112),
      V(sx * 0.095 + Math.sign(az) * 0.012, HC.y + tipY, 0.1 - Math.abs(sx) * 0.02),
    ];
    lock({ pts, strands: 2, spread: 0.018, width: w * 0.55, thick: 0.01, segments: 14, lenVar: 0.08 });
  }

  // ---------- spiky crown volume (short springy chains) ----------
  const spikes = [
    [0.6, 0.8, V(0.09, 0.12, -0.03)], [-0.6, 0.8, V(-0.09, 0.12, -0.04)],
    [2.2, 0.9, V(0.12, 0.08, -0.12)], [-2.2, 0.9, V(-0.12, 0.09, -0.12)],
    [Math.PI, 1.1, V(0.0, 0.12, -0.15)], [1.5, 0.7, V(0.15, 0.03, -0.05)], [-1.5, 0.7, V(-0.15, 0.03, -0.06)],
    [0, 1.3, V(0.02, 0.15, 0.02)],
  ];
  spikes.forEach(([az, el, d], i) => {
    const S = scalp(az, el, 1.0);
    const mid = S.clone().addScaledVector(d, 0.45).add(V(0, 0.025, 0));
    const tip = S.clone().add(d).add(V(0, -0.02, -0.04));
    lock({ name: `hairT${i}`, pts: [S, mid, tip], strands: 3, spread: 0.022, width: 0.05, thick: 0.017, bones: 2, stiffness: 0.25, gravity: 0.3, segments: 12, lenVar: 0.2 });
  });
}
