import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Character } from './Character.js';
import { CharacterAnimator } from './CharacterAnimator.js';
import { CharacterController } from './CharacterController.js';
import { CameraController } from './CameraController.js';
import { createTouchControls } from './TouchControls.js';

// ------------------------------------------------------------ renderer & scene
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb9bdc4);
scene.fog = new THREE.Fog(0xb9bdc4, 20, 45);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.45;

const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.05, 120);
scene.add(new THREE.HemisphereLight(0xf2f5ff, 0x6c6f76, 1.1));
const sun = new THREE.DirectionalLight(0xfff4e8, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.5, far: 30 });
sun.shadow.bias = -0.0003;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

// ------------------------------------------------------------ grey demo world
class World {
  constructor(scene, size = 16) {
    this.size = size;
    this.boxes = []; // axis-aligned blocks you can stand on
    this.pillars = []; // cylinders
    const grid = document.createElement('canvas');
    grid.width = grid.height = 256;
    const g = grid.getContext('2d');
    g.fillStyle = '#8f9399';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#7d8187';
    g.lineWidth = 3;
    g.strokeRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(grid);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(size, size);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(size * 2, size * 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    this.mat = new THREE.MeshStandardMaterial({ color: 0x9a9ea5, roughness: 0.9 });
    [[0, -6, 2.4, 0.5, 2.4], [-5, -2, 1.4, 0.9, 1.4], [5, 2, 1.6, 1.3, 1.6], [-4.5, 5, 2, 0.4, 3], [6.5, -5, 1.2, 1.8, 1.2]].forEach(([x, z, w, h, d]) => this.addBox(scene, x, z, w, h, d));
    [[-8, -8], [8, -8], [-8, 8], [8, 8]].forEach(([x, z]) => this.addPillar(scene, x, z, 0.5, 3.5));
    for (const [x, z, w, d] of [[0, -size, size * 2, 0.4], [0, size, size * 2, 0.4], [-size, 0, 0.4, size * 2], [size, 0, 0.4, size * 2]]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 0.6, d), this.mat);
      wall.position.set(x, 0.3, z);
      wall.receiveShadow = true;
      scene.add(wall);
    }
  }

  addBox(scene, x, z, w, h, d) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mat);
    m.position.set(x, h / 2, z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    this.boxes.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, top: h });
  }

  addPillar(scene, x, z, r, h) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.08, h, 28), this.mat);
    m.position.set(x, h / 2, z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    this.pillars.push({ x, z, r });
  }

  /** Highest surface under the character that is not above its feet (small step tolerance). */
  groundHeight(x, z, radius, feetY) {
    let h = 0;
    const r = radius * 0.5;
    for (const b of this.boxes) {
      const inside = x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r;
      if (inside && b.top <= feetY + 0.05) h = Math.max(h, b.top);
    }
    return h;
  }

  /** Push the position out of box sides (when below the top) and pillars; clamp to the arena. */
  collide(p, radius) {
    for (const b of this.boxes) {
      if (p.y >= b.top - 0.05) continue;
      const cx = THREE.MathUtils.clamp(p.x, b.minX, b.maxX);
      const cz = THREE.MathUtils.clamp(p.z, b.minZ, b.maxZ);
      const dx = p.x - cx, dz = p.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        p.x = cx + (dx / d) * radius;
        p.z = cz + (dz / d) * radius;
      } else {
        // centre inside the box: push out along the shallowest axis
        const pushes = [[b.minX - radius - p.x, 0], [b.maxX + radius - p.x, 0], [0, b.minZ - radius - p.z], [0, b.maxZ + radius - p.z]];
        pushes.sort((a, c) => Math.abs(a[0] + a[1]) - Math.abs(c[0] + c[1]));
        p.x += pushes[0][0];
        p.z += pushes[0][1];
      }
    }
    for (const c of this.pillars) {
      const dx = p.x - c.x, dz = p.z - c.z;
      const d = Math.hypot(dx, dz), r = c.r + radius;
      if (d < r && d > 1e-6) {
        p.x = c.x + (dx / d) * r;
        p.z = c.z + (dz / d) * r;
      }
    }
    const lim = this.size - 0.2 - radius;
    p.x = THREE.MathUtils.clamp(p.x, -lim, lim);
    p.z = THREE.MathUtils.clamp(p.z, -lim, lim);
  }
}
const world = new World(scene);

// ------------------------------------------------------------ character
// default model: public/assets/character.glb  (override with ?model=path/to/other.glb)
const modelUrl = new URLSearchParams(location.search).get('model') ?? new URL('../public/assets/character.glb', import.meta.url).href;
const character = window.CHARACTER_BUFFER ? await Character.fromBuffer(await window.CHARACTER_BUFFER) : await Character.load(modelUrl);
scene.add(character.object);

const animator = new CharacterAnimator(character.model, character.clips);
const touch = createTouchControls();
const controller = new CharacterController(character, animator, world, { camera, touch });
const cameraController = new CameraController(camera, renderer.domElement, {
  get object() {
    return character.object;
  },
  get yaw() {
    return controller.yaw;
  },
});

window.game = { character, animator, controller, cameraController, camera, world, scene };

// ------------------------------------------------------------ export (G)
addEventListener('keydown', async (e) => {
  if (e.code !== 'KeyG') return;
  const buffer = await character.exportGLB();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([buffer], { type: 'model/gltf-binary' }));
  a.download = 'character_prepared.glb';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

// ------------------------------------------------------------ loop
const clock = new THREE.Clock();
const camForward = new THREE.Vector3();
function frame() {
  const dt = Math.min(clock.getDelta(), 1 / 20);
  controller.update(dt);

  camera.getWorldDirection(camForward);
  camForward.y = 0;
  camForward.normalize();
  const v = controller.velocity;
  const speed = controller.horizontalSpeed;
  const movingForward = speed > 0.5 && (v.x * camForward.x + v.z * camForward.z) / speed > 0.3;
  cameraController.update(dt, movingForward);

  const p = character.object.position;
  sun.position.set(p.x + 5, p.y + 10, p.z + 6);
  sun.target.position.copy(p);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
