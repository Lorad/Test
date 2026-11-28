import * as THREE from 'three';
import { createEnergyMaterial, createSparkMaterial } from '../materials.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Diamond cross-section blade along +Y. Width along Z, thickness along X. Flat shaded. */
function bladeGeometry(y0, len, widthFn, thickFn, sections = 40) {
  const rings = [];
  for (let i = 0; i <= sections; i++) {
    const s = i / sections;
    const y = y0 + s * len;
    const w = widthFn(s), t = thickFn(s);
    rings.push([V(0, y, w), V(t, y, 0), V(0, y, -w), V(-t, y, 0)]);
  }
  const pos = [];
  const uv = [];
  const push = (a, b, c, ua, ub, uc) => {
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    uv.push(...ua, ...ub, ...uc);
  };
  for (let i = 0; i < sections; i++) {
    const r0 = rings[i], r1 = rings[i + 1];
    const v0 = i / sections, v1 = (i + 1) / sections;
    for (let k = 0; k < 4; k++) {
      const k1 = (k + 1) % 4;
      push(r0[k], r0[k1], r1[k1], [k / 4, v0], [(k + 1) / 4, v0], [(k + 1) / 4, v1]);
      push(r0[k], r1[k1], r1[k], [k / 4, v0], [(k + 1) / 4, v1], [k / 4, v1]);
    }
  }
  // base cap
  const r0 = rings[0];
  push(r0[0], r0[2], r0[1], [0, 0], [0, 0], [0, 0]);
  push(r0[0], r0[3], r0[2], [0, 0], [0, 0], [0, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function ribbonGeometry(curve, width, segs = 120) {
  const pos = [], uv = [], idx = [];
  const P = V(0, 0, 0), T = V(0, 0, 0), N = V(0, 0, 0);
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, P);
    curve.getTangentAt(t, T);
    // ribbon spans along the sword axis-ish, perpendicular to tangent
    N.set(P.x, 0, P.z).normalize().cross(T).normalize();
    const w = width * Math.sin(Math.PI * t) + 0.004;
    pos.push(P.x + N.x * w, P.y + N.y * w, P.z + N.z * w, P.x - N.x * w, P.y - N.y * w, P.z - N.z * w);
    uv.push(t, 0, t, 1);
    if (i < segs) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/**
 * Builds the golden fantasy sword. Local frame: origin = grip centre, +Y = towards the tip,
 * blade width along Z. Returns { group, update(time) }.
 */
export function buildSword(mats, outlineMat) {
  const group = new THREE.Group();
  group.name = 'Sword';
  const meshes = [];
  const add = (geo, mat, outline = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    group.add(m);
    meshes.push({ mesh: m, key: mat.name, outline });
    if (outline) {
      const o = new THREE.Mesh(geo, outlineMat);
      o.userData.isOutline = true;
      group.add(o);
    }
    return m;
  };

  const L = 0.8;
  const y0 = 0.105;
  // silver edge (full blade)
  add(
    bladeGeometry(y0, L, (s) => (s < 0.82 ? 0.041 + 0.006 * Math.sin(s * Math.PI * 1.1) - s * 0.012 : 0.034 * Math.sqrt(Math.max(0, (1 - s) / 0.18))), (s) => 0.006 * (1 - s * 0.55)),
    mats.silver
  );
  // golden core with central ridge
  add(
    bladeGeometry(y0 - 0.002, L * 0.9, (s) => (s < 0.85 ? 0.024 - s * 0.006 : 0.019 * Math.sqrt(Math.max(0, (1 - s) / 0.15))), (s) => 0.0085 * (1 - s * 0.5)),
    mats.bladeGold,
    false
  );
  // ricasso plate
  const ric = new THREE.BoxGeometry(0.02, 0.05, 0.07);
  ric.translate(0, y0 + 0.02, 0);
  add(ric, mats.gold);

  // crossguard: centre block + curled arms
  const block = new THREE.SphereGeometry(0.03, 16, 12);
  block.scale(0.75, 0.75, 1.4);
  block.translate(0, 0.095, 0);
  add(block, mats.gold);
  for (const sz of [1, -1]) {
    const c = new THREE.CatmullRomCurve3([V(0, 0.095, sz * 0.03), V(0, 0.09, sz * 0.07), V(0, 0.1, sz * 0.105), V(0, 0.125, sz * 0.12), V(0, 0.145, sz * 0.108), V(0, 0.138, sz * 0.092)]);
    const arm = new THREE.TubeGeometry(c, 40, 0.009, 10, false);
    // taper the tube
    const p = arm.attributes.position;
    const tmp = V(0, 0, 0);
    for (let i = 0; i < p.count; i++) {
      const ring = Math.floor(i / 11) / 40;
      c.getPointAt(Math.min(ring, 1), tmp);
      const k = 1 - ring * 0.45;
      p.setXYZ(i, tmp.x + (p.getX(i) - tmp.x) * k, tmp.y + (p.getY(i) - tmp.y) * k, tmp.z + (p.getZ(i) - tmp.z) * k);
    }
    arm.computeVertexNormals();
    add(arm, mats.gold);
    const knob = new THREE.SphereGeometry(0.012, 10, 8);
    knob.translate(0, 0.138, sz * 0.092);
    add(knob, mats.gold);
  }
  // guard gems
  for (const sx of [1, -1]) {
    const gem = new THREE.OctahedronGeometry(0.014, 1);
    gem.scale(0.5, 1.3, 1);
    gem.translate(sx * 0.02, 0.098, 0);
    add(gem, mats.gem, false);
  }

  // grip
  const grip = new THREE.CylinderGeometry(0.016, 0.017, 0.16, 16, 1);
  grip.translate(0, 0.0, 0);
  add(grip, mats.grip);
  const helix = new THREE.Curve();
  helix.getPoint = (t, target = V(0, 0, 0)) => target.set(Math.cos(t * Math.PI * 14) * 0.0175, -0.075 + t * 0.15, Math.sin(t * Math.PI * 14) * 0.0175);
  add(new THREE.TubeGeometry(helix, 200, 0.0035, 6, false), mats.belt, false);
  // grip ferrules
  for (const y of [-0.08, 0.08]) {
    const f = new THREE.CylinderGeometry(0.02, 0.02, 0.014, 16);
    f.translate(0, y, 0);
    add(f, mats.gold);
  }
  // pommel
  const pom = new THREE.SphereGeometry(0.026, 18, 14);
  pom.scale(1, 1.15, 1);
  pom.translate(0, -0.11, 0);
  add(pom, mats.gold);
  const spike = new THREE.ConeGeometry(0.012, 0.03, 12);
  spike.rotateX(Math.PI);
  spike.translate(0, -0.15, 0);
  add(spike, mats.gold);
  const pgem = new THREE.SphereGeometry(0.011, 12, 10);
  pgem.scale(0.5, 1, 1);
  pgem.translate(0.022, -0.11, 0);
  add(pgem, mats.gem, false);
  const pgem2 = pgem.clone();
  pgem2.translate(-0.044, 0, 0);
  add(pgem2, mats.gem, false);

  // ---------- magic energy ----------
  const energyMat = createEnergyMaterial();
  const fx = new THREE.Group();
  fx.name = 'SwordFX';
  group.add(fx);
  const ribbons = [
    { r0: 0.05, r1: 0.13, turns: 1.6, phase: 0, w: 0.035 },
    { r0: 0.07, r1: 0.1, turns: 1.2, phase: 2.1, w: 0.025 },
    { r0: 0.04, r1: 0.16, turns: 2.0, phase: 4.0, w: 0.03 },
    { r0: 0.09, r1: 0.06, turns: 0.9, phase: 1.0, w: 0.02 },
  ];
  for (const rb of ribbons) {
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const a = rb.phase + t * rb.turns * Math.PI * 2;
      const r = THREE.MathUtils.lerp(rb.r0, rb.r1, t) * (0.8 + 0.3 * Math.sin(t * 9 + rb.phase));
      pts.push(V(Math.cos(a) * r, 0.05 + t * 0.95, Math.sin(a) * r * 1.2));
    }
    const m = new THREE.Mesh(ribbonGeometry(new THREE.CatmullRomCurve3(pts), rb.w), energyMat);
    m.renderOrder = 10;
    fx.add(m);
  }
  const sparkMat = createSparkMaterial();
  const N = 90;
  const sp = new Float32Array(N * 3), seeds = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = Math.random() * Math.PI * 2, r = 0.03 + Math.random() * 0.15;
    sp.set([Math.cos(a) * r, 0.1 + Math.random() * 0.85, Math.sin(a) * r], i * 3);
    seeds[i] = Math.random();
  }
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  pg.setAttribute('seed', new THREE.BufferAttribute(seeds, 1));
  const points = new THREE.Points(pg, sparkMat);
  points.frustumCulled = false;
  fx.add(points);

  // soft green glow light
  const light = new THREE.PointLight(0x66ffaa, 0.6, 1.2, 2);
  light.position.set(0, 0.5, 0);
  fx.add(light);

  return {
    group,
    meshes,
    update(time) {
      energyMat.uniforms.time.value = time;
      sparkMat.uniforms.time.value = time;
      light.intensity = 0.45 + 0.15 * Math.sin(time * 3.1);
    },
  };
}
