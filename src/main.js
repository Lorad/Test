import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createTouchJoystick } from './touchControls.js';

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb9bcc2);
scene.fog = new THREE.Fog(0xb9bcc2, 18, 40);

const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.05, 100);
camera.position.set(1.6, 1.7, 3.6);

scene.add(new THREE.HemisphereLight(0xf2f4ff, 0x6b6e75, 1.3));
const sun = new THREE.DirectionalLight(0xffffff, 2.4);
sun.position.set(4, 8, 5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = sun.shadow.camera.bottom = -4;
sun.shadow.camera.right = sun.shadow.camera.top = 4;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

// ---------- small grey demo world ----------
const WORLD = 14;
const grid = document.createElement('canvas');
grid.width = grid.height = 256;
{
  const g = grid.getContext('2d');
  g.fillStyle = '#8f9298';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#7f8288';
  g.lineWidth = 3;
  g.strokeRect(0, 0, 256, 256);
  g.strokeStyle = '#888b91';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(128, 0); g.lineTo(128, 256); g.moveTo(0, 128); g.lineTo(256, 128);
  g.stroke();
}
const gridTex = new THREE.CanvasTexture(grid);
gridTex.wrapS = gridTex.wrapT = THREE.RepeatWrapping;
gridTex.repeat.set(WORLD, WORLD);
gridTex.anisotropy = 8;
gridTex.colorSpace = THREE.SRGBColorSpace;
const ground = new THREE.Mesh(new THREE.PlaneGeometry(WORLD * 2, WORLD * 2), new THREE.MeshStandardMaterial({ map: gridTex, roughness: 0.95 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const greyMat = new THREE.MeshStandardMaterial({ color: 0x9a9da3, roughness: 0.9 });
const obstacles = [];
const block = (geo, x, z, y, r, h = 99) => {
  const m = new THREE.Mesh(geo, greyMat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
  obstacles.push({ x, z, r, h });
};
block(new THREE.CylinderGeometry(0.45, 0.5, 3, 24), -4, -3, 1.5, 0.5);
block(new THREE.CylinderGeometry(0.45, 0.5, 3, 24), 4, -3, 1.5, 0.5);
block(new THREE.CylinderGeometry(0.45, 0.5, 3, 24), -4, 5, 1.5, 0.5);
block(new THREE.CylinderGeometry(0.45, 0.5, 3, 24), 4, 5, 1.5, 0.5);
block(new THREE.BoxGeometry(1.4, 0.6, 1.4), 0, -7, 0.3, 0.95, 0.6);
block(new THREE.BoxGeometry(1, 1.2, 1), 7, 1, 0.6, 0.7, 1.2);
block(new THREE.BoxGeometry(1, 0.8, 1), -7, 1, 0.4, 0.7, 0.8);
// border walls
for (const [x, z, w, d] of [[0, -WORLD, WORLD * 2, 0.4], [0, WORLD, WORLD * 2, 0.4], [-WORLD, 0, 0.4, WORLD * 2], [WORLD, 0, 0.4, WORLD * 2]]) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.5, d), greyMat);
  m.position.set(x, 0.25, z);
  m.receiveShadow = true;
  scene.add(m);
}

// ---------- character ----------
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.35;
// No character loaded. Plug a rigged character in here (see README), e.g.:
//   const hero = await SomeCharacter.load(url); scene.add(hero.object);
const hero = null;
window.hero = hero;

// ---------- camera controls ----------
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1.15, 0);
controls.enableDamping = true;
controls.minDistance = 1.2;
controls.maxDistance = 9;
controls.maxPolarAngle = Math.PI * 0.49;
controls.enablePan = false;
window.demo = { camera, controls };

// ---------- input ----------
const keys = new Set();
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (!hero) return;
  if (e.code === 'KeyT') hero.setShading(hero.shading === 'toon' ? 'pbr' : 'toon');
  if (e.code === 'KeyO') hero.setOutline(hero._outline === false);
  if (e.code === 'KeyG') exportGLB();
  if (e.code === 'Space' && !e.repeat) jump.queued = true;
  if (e.code === 'AltLeft' || e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

const SPEED = { walk: 1.35, run: 3.7, sprint: 6.4, back: 1.5, side: 1.6 };
const vel = new THREE.Vector3();
let yaw = 0;

// ---------- jump state ----------
const JUMP = { speed: 4.6, gravity: 13, windup: 0.09 };
const jump = { queued: false, grounded: true, vy: 0, windup: 0, air: 0, land: 0, fall: 0 };
const groundAt = (x, z) => {
  let g = 0;
  for (const o of obstacles) if (o.h < 5 && Math.hypot(x - o.x, z - o.z) < o.r) g = Math.max(g, o.h);
  return g;
};

const joy = hero ? createTouchJoystick() : { active: false, mag: 0, x: 0, y: 0, jump: false };

function desiredLocalVelocity() {
  let fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  let left = (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0);
  let sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
  let slow = keys.has('KeyC') || keys.has('AltLeft');
  if (joy.active && joy.mag > 0) {
    // touch joystick: push distance selects walk / run / sprint
    fwd = joy.y;
    left = -joy.x;
    slow = joy.mag < 0.55;
    sprint = joy.mag > 0.92;
  }
  if (!fwd && !left) return new THREE.Vector3();
  const fwdSpeed = slow ? SPEED.walk : sprint ? SPEED.sprint : SPEED.run;
  const mul = slow ? 0.85 : sprint ? 1.5 : 1;
  const d = new THREE.Vector3(left, 0, fwd).normalize();
  // speed depends on direction (forward fastest)
  const f = Math.max(0, d.z) ** 2, b = Math.max(0, -d.z) ** 2, s = d.x * d.x;
  const sp = (f * fwdSpeed + b * SPEED.back * mul + s * SPEED.side * mul) / (f + b + s);
  return d.multiplyScalar(sp);
}

// ---------- export ----------
function exportGLB() {
  const prevShading = hero.shading;
  hero.setShading('pbr');
  new GLTFExporter().parse(
    hero.object,
    (buf) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([buf], { type: 'model/gltf-binary' }));
      a.download = 'warrior_rigged.glb';
      a.click();
      hero.setShading(prevShading);
    },
    (err) => console.error(err),
    { binary: true, animations: hero.animations, onlyVisible: true }
  );
}

// ---------- loop ----------
const clock = new THREE.Clock();
const tmp = new THREE.Vector3();
function frame() {
  const dt = Math.min(clock.getDelta(), 1 / 20);
  if (!hero) {
    controls.update();
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
    return;
  }
  const camYaw = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z) + Math.PI;

  const want = desiredLocalVelocity();
  const moving = want.lengthSq() > 0;
  // strafe-style: while moving the hero faces the camera direction
  if (moving && !window.demo.lockYaw) {
    let dy = camYaw - yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    yaw += dy * (1 - Math.exp(-dt * 8));
  }
  // world desired velocity
  const wantWorld = want.clone().applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
  const accel = jump.grounded ? (moving ? 7 : 10) : 1.5; // little air control
  vel.lerp(wantWorld, 1 - Math.exp(-dt * accel));

  const pos = hero.object.position;
  const before = pos.clone();
  pos.addScaledVector(vel, dt);
  // collisions with obstacles and borders
  for (const o of obstacles) {
    tmp.set(pos.x - o.x, 0, pos.z - o.z);
    const r = o.r + 0.3;
    const l = tmp.length();
    if (l < r && pos.y < o.h - 0.05) pos.addScaledVector(tmp, (r - l) / (l || 1));
  }
  pos.x = THREE.MathUtils.clamp(pos.x, -WORLD + 0.6, WORLD - 0.6);
  pos.z = THREE.MathUtils.clamp(pos.z, -WORLD + 0.6, WORLD - 0.6);
  const realVel = pos.clone().sub(before).divideScalar(dt || 1);
  realVel.y = 0;
  if (dt > 0) vel.copy(realVel);

  // ----- jump / gravity -----
  if (joy.jump) { jump.queued = true; joy.jump = false; }
  const ground = groundAt(pos.x, pos.z);
  if (jump.queued && jump.grounded && jump.windup <= 0) jump.windup = JUMP.windup;
  jump.queued = false;
  if (jump.windup > 0) {
    jump.windup -= dt;
    jump.land = Math.max(jump.land, 0.55);
    if (jump.windup <= 0) {
      jump.vy = JUMP.speed;
      jump.grounded = false;
      pos.y += 0.01;
    }
  }
  if (!jump.grounded || pos.y > ground + 0.02) {
    jump.grounded = false;
    jump.vy -= JUMP.gravity * dt;
    pos.y += jump.vy * dt;
    if (pos.y <= ground) {
      pos.y = ground;
      jump.land = THREE.MathUtils.clamp(-jump.vy / 7, 0.35, 0.9);
      jump.vy = 0;
      jump.grounded = true;
    }
  } else pos.y = ground;
  const airTarget = jump.grounded ? 0 : 1;
  jump.air += (airTarget - jump.air) * (1 - Math.exp(-dt * (jump.grounded ? 25 : 14)));
  jump.fall += ((jump.vy < 0.5 ? 1 : 0) - jump.fall) * (1 - Math.exp(-dt * 8));
  if (jump.windup <= 0) jump.land *= Math.exp(-dt * 6);
  hero.object.rotation.y = yaw;

  const localVel = realVel.clone().applyAxisAngle(THREE.Object3D.DEFAULT_UP, -yaw);
  hero.update(dt, localVel, jump);

  // camera follows
  const delta = pos.clone().sub(before);
  delta.y *= 0.5;
  camera.position.add(delta);
  controls.target.add(delta);
  controls.update();
  sun.position.set(pos.x + 4, 8, pos.z + 5);
  sun.target.position.set(pos.x, 0, pos.z);

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
