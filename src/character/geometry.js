import * as THREE from 'three';

const _v = new THREE.Vector3();

/** Assign skin weights through a callback fn(x, y, z, i) -> [[boneIndex, weight], ...] (max 4). */
export function skinFn(geo, fn) {
  const pos = geo.attributes.position;
  const n = pos.count;
  const si = new Uint16Array(n * 4);
  const sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    let list = fn(pos.getX(i), pos.getY(i), pos.getZ(i), i)
      .filter((e) => e[1] > 1e-4)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    // merge duplicates
    const m = new Map();
    for (const [b, w] of list) m.set(b, (m.get(b) || 0) + w);
    list = [...m.entries()];
    const sum = list.reduce((s, e) => s + e[1], 0) || 1;
    list.forEach(([b, w], k) => {
      si[i * 4 + k] = b;
      sw[i * 4 + k] = w / sum;
    });
    if (list.length === 0) sw[i * 4] = 1;
  }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  return geo;
}

export const skinRigid = (geo, bone) => skinFn(geo, () => [[bone, 1]]);

export const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Piecewise linear weights along a scalar (e.g. height). levels: [[boneIndex, value], ...] sorted by value. */
export function weightsAlong(levels, x) {
  if (x <= levels[0][1]) return [[levels[0][0], 1]];
  for (let i = 0; i < levels.length - 1; i++) {
    const [b0, x0] = levels[i];
    const [b1, x1] = levels[i + 1];
    if (x <= x1) {
      const t = smooth(x0, x1, x);
      return [[b0, 1 - t], [b1, t]];
    }
  }
  return [[levels[levels.length - 1][0], 1]];
}

/**
 * Lathe around the segment a->b. profile: [[t, r], ...] with t in [0,1] from a to b.
 * opts: segments, sx/sz (cross-section ellipse scale), phiStart, phiLength, twist (vec for local +Z)
 * Returns geometry with userData.t (per-vertex param along the axis).
 */
export function latheBetween(a, b, profile, opts = {}) {
  const segs = opts.segments ?? 16;
  const len = a.distanceTo(b);
  const pts = profile.map(([t, r]) => new THREE.Vector2(Math.max(r, 1e-4), -t * len));
  // LatheGeometry wants points ordered; we go from top (t=0) to bottom -> reverse so normals face out
  pts.reverse();
  const geo = new THREE.LatheGeometry(pts, segs, opts.phiStart ?? 0, opts.phiLength ?? Math.PI * 2);
  if (opts.sx || opts.sz) geo.scale(opts.sx ?? 1, 1, opts.sz ?? 1);
  const pos = geo.attributes.position;
  const ts = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) ts[i] = -pos.getY(i) / len;
  // orient: local -Y -> (b-a)
  const dir = _v.copy(b).sub(a).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
  if (opts.roll) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), opts.roll));
  geo.applyQuaternion(q);
  geo.translate(a.x, a.y, a.z);
  geo.computeVertexNormals();
  geo.userData.t = ts;
  return geo;
}

/** Lathe around vertical axis. profile [[y, r], ...] from bottom to top. */
export function latheY(profile, opts = {}) {
  const pts = profile.map(([y, r]) => new THREE.Vector2(Math.max(r, 1e-4), y));
  const geo = new THREE.LatheGeometry(pts, opts.segments ?? 32, opts.phiStart ?? 0, opts.phiLength ?? Math.PI * 2);
  if (opts.sx || opts.sz) {
    geo.scale(opts.sx ?? 1, 1, opts.sz ?? 1);
  }
  if (opts.cx || opts.cz) geo.translate(opts.cx ?? 0, 0, opts.cz ?? 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Tapered ribbon/tube along a smooth curve with elliptical cross-section.
 * opts: radial, segments, width(t), thick(t), ref(point, t) -> Vector3 (direction the flat side faces)
 * userData.t per vertex.
 */
export function strandGeometry(points, opts) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const segs = opts.segments ?? 20;
  const radial = opts.radial ?? 8;
  const positions = [];
  const normals = [];
  const uvs = [];
  const ts = [];
  const index = [];
  const T = new THREE.Vector3();
  const N = new THREE.Vector3();
  const S = new THREE.Vector3();
  const P = new THREE.Vector3();
  let prevN = null;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, P);
    curve.getTangentAt(t, T).normalize();
    const ref = opts.ref(P, t).clone();
    // normal = ref projected perpendicular to tangent
    N.copy(ref).addScaledVector(T, -ref.dot(T));
    if (N.lengthSq() < 1e-8) N.copy(prevN || new THREE.Vector3(0, 0, 1));
    N.normalize();
    if (prevN && N.dot(prevN) < 0) N.negate();
    prevN = N.clone();
    S.crossVectors(T, N).normalize();
    const w = opts.width(t);
    const th = opts.thick(t);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      positions.push(P.x + S.x * c * w + N.x * s * th, P.y + S.y * c * w + N.y * s * th, P.z + S.z * c * w + N.z * s * th);
      // ellipse normal
      const nx = c / Math.max(w, 1e-4), ny = s / Math.max(th, 1e-4);
      const nl = Math.hypot(nx, ny) || 1;
      normals.push((S.x * nx + N.x * ny) / nl, (S.y * nx + N.y * ny) / nl, (S.z * nx + N.z * ny) / nl);
      uvs.push(j / radial, t);
      ts.push(t);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = a + radial + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(index);
  geo.userData.t = Float32Array.from(ts);
  geo.userData.curve = curve;
  return geo;
}

/**
 * A cloth panel: a grid hanging from a top edge curve down along a direction.
 * topPts: points of the top edge (left->right). drop: Vector3 per-row offset generator fn(u, v) -> Vector3 position.
 */
export function gridSurface(cols, rows, fn) {
  const positions = [];
  const uvs = [];
  const index = [];
  const vs = [];
  const P = new THREE.Vector3();
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const u = c / cols, v = r / rows;
      fn(u, v, P);
      positions.push(P.x, P.y, P.z);
      uvs.push(u, 1 - v);
      vs.push(v);
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      const b = a + cols + 1;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  geo.userData.t = Float32Array.from(vs);
  return geo;
}

/** Gives a flat panel thickness by duplicating it offset along normals (closed shell, single-sided render). */
export function thicken(geo, thickness) {
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const n = pos.count;
  const idx = geo.index.array;
  const P = [], N = [], U = [], T = [];
  const t = geo.userData.t;
  for (let side = 0; side < 2; side++) {
    const s = side === 0 ? 0.5 : -0.5;
    for (let i = 0; i < n; i++) {
      P.push(pos.getX(i) + nor.getX(i) * thickness * s, pos.getY(i) + nor.getY(i) * thickness * s, pos.getZ(i) + nor.getZ(i) * thickness * s);
      const f = side === 0 ? 1 : -1;
      N.push(nor.getX(i) * f, nor.getY(i) * f, nor.getZ(i) * f);
      U.push(uv.getX(i), uv.getY(i));
      if (t) T.push(t[i]);
    }
  }
  const I = [];
  for (let k = 0; k < idx.length; k += 3) {
    I.push(idx[k], idx[k + 1], idx[k + 2]);
    I.push(idx[k] + n, idx[k + 2] + n, idx[k + 1] + n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  if (t) g.userData.t = Float32Array.from(T);
  return g;
}

/** Ensure geometry has the attribute set needed for merging. */
export function normalizeGeo(geo) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) {
    if (!['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].includes(k)) g.deleteAttribute(k);
  }
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (!g.attributes.normal) g.computeVertexNormals();
  g.clearGroups();
  g.morphAttributes = {};
  return g;
}
