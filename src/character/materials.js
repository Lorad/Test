import * as THREE from 'three';
import * as TX from './textures.js';

let gradientMap;
function toonGradient() {
  if (gradientMap) return gradientMap;
  const data = new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]);
  gradientMap = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  gradientMap.minFilter = gradientMap.magFilter = THREE.NearestFilter;
  gradientMap.generateMipmaps = false;
  gradientMap.needsUpdate = true;
  return gradientMap;
}

/** Adds an anime rim light to a toon / standard material. */
function addRim(mat, strength = 0.35, color = new THREE.Color(1, 0.95, 0.9)) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.rimColor = { value: color };
    shader.uniforms.rimStrength = { value: strength };
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform vec3 rimColor;\nuniform float rimStrength;\nvoid main() {')
      .replace(
        '#include <opaque_fragment>',
        `{
          float rim = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
          rim = smoothstep(0.62, 0.78, rim);
          outgoingLight += rimColor * rim * rimStrength * diffuseColor.rgb;
        }
        #include <opaque_fragment>`
      );
  };
  mat.customProgramCacheKey = () => `rim${strength}`;
  return mat;
}

/**
 * Material definitions. Each entry produces a toon and a PBR variant sharing maps.
 */
export function createMaterials() {
  const defs = {
    skin: { color: 0xffe2d2, roughness: 0.6 },
    face: { color: 0xffffff, map: TX.faceTexture(), transparent: true, alphaTest: 0.02, depthWrite: false, rim: 0, polygonOffset: true },
    hair: { color: 0xffffff, map: TX.hairTexture(), roughness: 0.45, rim: 0.5 },
    hairDark: { color: 0x9c4a49, roughness: 0.6 },
    cape: { color: 0xffffff, map: TX.capeTexture(), side: THREE.DoubleSide, roughness: 0.75 },
    capeInner: { color: 0x1f5a8c, roughness: 0.8 },
    shirt: { color: 0x2f7fb0, roughness: 0.8 },
    sleeve: { color: 0xffffff, map: TX.sleeveTexture(), side: THREE.DoubleSide, alphaTest: 0.5, roughness: 0.85 },
    white: { color: 0xf5f1ea, roughness: 0.85 },
    swirl: { color: 0xffffff, map: TX.swirlTexture(), side: THREE.DoubleSide, roughness: 0.7 },
    pink: { color: 0xd8727c, roughness: 0.75 },
    apron: { color: 0xffffff, map: TX.apronTexture(), side: THREE.DoubleSide, roughness: 0.8 },
    stripes: { color: 0xffffff, map: TX.stripeTexture(), roughness: 0.85 },
    leather: { color: 0xffffff, map: TX.leatherTexture(), roughness: 0.65 },
    leatherDark: { color: 0x7d4a36, roughness: 0.6 },
    glove: { color: 0x2c3263, roughness: 0.6 },
    belt: { color: 0x9fd04c, roughness: 0.6 },
    red: { color: 0xd04a5a, roughness: 0.6 },
    gold: { color: 0xf0c050, metalness: 1, roughness: 0.3 },
    silver: { color: 0xe8eef5, metalness: 1, roughness: 0.18 },
    bladeGold: { color: 0xe2b24a, metalness: 1, roughness: 0.25 },
    grip: { color: 0xffffff, map: TX.gripTexture(), roughness: 0.7 },
    gem: { color: 0x44e08a, emissive: 0x0f5a2a, roughness: 0.1, metalness: 0.2 },
    gemBlue: { color: 0x3b8cff, emissive: 0x0a2a66, roughness: 0.1, metalness: 0.2 },
    feather: { color: 0xffffff, map: TX.featherTexture(), side: THREE.DoubleSide, alphaTest: 0.4 },
    mouth: { color: 0x7a2e2a },
  };

  const toon = {};
  const pbr = {};
  for (const [k, d] of Object.entries(defs)) {
    const common = {
      color: d.color,
      map: d.map ?? null,
      side: d.side ?? THREE.FrontSide,
      transparent: !!d.transparent,
      alphaTest: d.alphaTest ?? 0,
      depthWrite: d.depthWrite ?? true,
      emissive: d.emissive ?? 0x000000,
      polygonOffset: !!d.polygonOffset,
      polygonOffsetFactor: d.polygonOffset ? -2 : 0,
      polygonOffsetUnits: d.polygonOffset ? -2 : 0,
    };
    const tm = new THREE.MeshToonMaterial({ ...common, gradientMap: toonGradient() });
    if (d.metalness) {
      // fake metal for toon: brighter base + strong rim
      tm.color.multiplyScalar(1.05);
    }
    if ((d.rim ?? 0.3) > 0) addRim(tm, d.metalness ? 0.9 : d.rim ?? 0.3);
    tm.name = k;
    toon[k] = tm;
    const pm = new THREE.MeshStandardMaterial({ ...common, roughness: d.roughness ?? 0.6, metalness: d.metalness ?? 0 });
    pm.name = k;
    pbr[k] = pm;
  }
  return { toon, pbr };
}

/** Inverted hull outline material that works with skinning. */
export function createOutlineMaterial(width = 0.0035, color = 0x2a1418) {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.outlineWidth = { value: width };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float outlineWidth;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += normalize(normal) * outlineWidth;');
  };
  m.customProgramCacheKey = () => 'outline';
  return m;
}

/** Flowing magic energy ribbons (additive). */
export function createEnergyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, color: { value: new THREE.Color(0x7dffb0) }, color2: { value: new THREE.Color(0xd8fff0) } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float time; uniform vec3 color; uniform vec3 color2; varying vec2 vUv;
      void main(){
        float along = vUv.x;
        float across = abs(vUv.y - 0.5) * 2.0;
        float flow = sin(along * 18.0 - time * 6.0) * 0.5 + 0.5;
        float flow2 = sin(along * 7.0 + time * 2.3) * 0.5 + 0.5;
        float edge = 1.0 - smoothstep(0.2, 1.0, across);
        float ends = smoothstep(0.0, 0.15, along) * (1.0 - smoothstep(0.75, 1.0, along));
        float a = edge * ends * (0.35 + 0.65 * flow * flow2);
        vec3 c = mix(color, color2, pow(1.0 - across, 3.0) * flow);
        gl_FragColor = vec4(c * a * 1.3, a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

export function createSparkMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float time; attribute float seed; varying float vA;
      void main(){
        vec3 p = position;
        float t = fract(time * 0.35 + seed);
        p.y += t * 0.25;
        p.x += sin(seed * 40.0 + time * 2.0) * 0.03;
        vA = sin(t * 3.14159);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (5.0 + seed * 6.0) * vA * (1.5 / -mv.z) * 3.0;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d) * vA;
        gl_FragColor = vec4(vec3(0.7, 1.0, 0.8) * a, a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}
