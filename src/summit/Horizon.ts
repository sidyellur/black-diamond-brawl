/// <reference types="vite/client" />
import * as THREE from 'three';
import front from './Horizon0.webp?url';
import back from './Horizon1.webp?url';
import { mulberry32 } from '../track/prng';
import { glsl, HAZE, skyDrift, UNFILM } from './Atmosphere';
import { backSkyline, frontSkyline } from './Skyline';

// The two halves of the high-resolution mountain panorama were rendered
// offline by HorizonBake.cpp. Splitting at the sides keeps the main view
// seamless, and each individual texture fits the 4096px limit on mobile.
// Above the skyline the shader draws a live sky instead of the painted one.
const segments = 32;
const rows = 24;

// Where the peaks stop, one byte per column of the painting.
function skylineMap(encoded: string) {
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  const map = new THREE.DataTexture(bytes, bytes.length, 1, THREE.RedFormat);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Tiling value noise for cirrus and valley mist.
function vapour() {
  const size = 256;
  const rng = mulberry32(2718);
  const total = new Float32Array(size * size);
  for (let cells = 8, amp = 0.5; cells <= 128; cells *= 2, amp *= 0.52) {
    const grid = Float32Array.from({ length: cells * cells }, rng);
    const step = size / cells;
    for (let y = 0; y < size; y++) {
      const j = Math.floor(y / step), below = ((j + 1) % cells) * cells;
      let v = y / step - j;
      v = v * v * (3 - 2 * v);
      for (let x = 0; x < size; x++) {
        const i = Math.floor(x / step), next = (i + 1) % cells;
        let u = x / step - i;
        u = u * u * (3 - 2 * u);
        const a = grid[j * cells + i], b = grid[below + i];
        total[y * size + x] += amp * ((a + (grid[j * cells + next] - a) * u) * (1 - v) + (b + (grid[below + next] - b) * u) * v);
      }
    }
  }
  const map = new THREE.DataTexture(Uint8Array.from(total, (v) => v * 255), size, size, THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return map;
}

function dome(west: number, url: string, skyline: string, noise: THREE.Texture): THREE.Mesh {
  const vertices: number[] = [],
    along: number[] = [],
    indices: number[] = [];
  for (let y = 0; y <= rows; y++) {
    const latitude = (y / rows - 0.5) * Math.PI;
    for (let x = 0; x <= segments; x++) {
      const u = x / segments;
      const longitude = west + u * Math.PI;
      const r = Math.cos(latitude);
      vertices.push(r * Math.sin(longitude), Math.sin(latitude), -r * Math.cos(longitude));
      along.push(u);
      if (x < segments && y < rows) {
        const i = y * (segments + 1) + x;
        const j = i + segments + 1;
        indices.push(i, i + 1, j, j, i + 1, j + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
  geometry.setIndex(indices);
  // Haze stands in for the peaks while they decode.
  const painted = { value: 0 };
  const map = new THREE.TextureLoader().load(url, () => {
    painted.value = 1;
  });
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 2;
  const material = new THREE.ShaderMaterial({
    depthWrite: false,
    uniforms: { map: { value: map }, skyline: { value: skylineMap(skyline) }, noise: { value: noise }, painted, skyDrift },
    vertexShader: `
      attribute float along;
      varying vec3 vDir;
      varying float across;
      void main() {
        vDir = position;
        across = along;
        gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      uniform sampler2D map, skyline, noise;
      uniform float painted;
      uniform vec4 skyDrift;
      varying vec3 vDir;
      varying float across;
      ${HAZE}
      ${UNFILM}
      vec3 sky(vec3 dir, float el, float r) {
        vec3 c = mix(${glsl.tint(0xb0cfe6)},${glsl.tint(0x4f90c6)},smoothstep(-2.,9.,el));
        c = mix(c,${glsl.tint(0x2a68ab)},smoothstep(7.,27.,el));
        c = mix(c,${glsl.tint(0x123f80)},smoothstep(24.,65.,el));
        // Cirrus on a high deck: broad billows combed out by the wind.
        vec2 deck = dir.xz/(max(dir.y,0.)+.1);
        vec2 wind = vec2(.0021,.0007)*skyDrift.x;
        float billow = texture2D(noise,deck*.055+wind).r;
        float comb = texture2D(noise,vec2(deck.x*.075+deck.y*.02,deck.y*.33+billow*.42)+wind*1.7).r;
        float fibre = texture2D(noise,vec2(deck.x*.26-deck.y*.09,deck.y*1.05+comb*.35)+wind*2.3).r;
        float veil = smoothstep(.44,.68,billow)*smoothstep(.34,.82,comb*.55+fibre*.6);
        veil *= smoothstep(-2.,5.,el)*(1.-smoothstep(28.,55.,el));
        vec3 lit = mix(${glsl.tint(0xecf1f5)},${glsl.tint(0xfffaf0)},exp(-r*.05));
        c = mix(c,lit*(1.+.8*exp(-r*.14)),veil*.7);
        // Forward scattering, then the disc itself. Blue has to pale before
        // it warms, or the two meet in an evening mauve.
        c = mix(c,${glsl.tint(0xe2edf0)},.75*exp(-r*.062));
        c = mix(c,${glsl.tint(0xfff9ea)},.86*exp(-r*.15));
        c += vec3(1.,.92,.74)*(1.7*exp(-r*.42)+9.*exp(-r*1.7));
        return c + vec3(1.,.95,.84)*22.*(1.-smoothstep(.42,.62,r));
      }
      void main() {
        vec3 dir = normalize(vDir);
        float el = degrees(asin(clamp(dir.y,-1.,1.)));
        // The chord keeps its precision at small angles, unlike acos.
        float r = degrees(2.*asin(min(1.,.5*distance(dir,SUN_DISC))));
        vec3 haze = hazeTint(dir);
        float ridge = texture2D(skyline,vec2(across,.5)).r*20.-4.;
        float open = smoothstep(ridge-.05,ridge+.05,el);
        // Only the central 75 degrees of the sphere are painted.
        vec3 peaks = unfilm(texture2D(map,vec2(across,(el+33.)/75.)).rgb);
        // Sunlight scattered in the air in front of the peaks.
        peaks += vec3(1.,.87,.66)*.2*exp(-r*.13);
        float curl = texture2D(noise,vec2(across*3.,el*.035)+vec2(.0016,.0004)*skyDrift.x).r;
        float mist = smoothstep(-5.,-12.,el+(curl-.5)*9.);
        peaks = mix(haze,peaks,painted*(1.-mist));
        gl_FragColor = vec4(mix(peaks,sky(dir,el,r),open),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const mesh = new THREE.Mesh(geometry, material);
  // Last of the opaque objects, so only the pixels left uncovered are shaded.
  mesh.renderOrder = 100;
  mesh.frustumCulled = false;
  return mesh;
}

export class Horizon {
  readonly root = new THREE.Group();

  constructor() {
    const noise = vapour();
    this.root.add(dome(-Math.PI / 2, front, frontSkyline, noise), dome(Math.PI / 2, back, backSkyline, noise));
  }

  update(camera: THREE.PerspectiveCamera): void {
    this.root.position.copy(camera.position);
    this.root.scale.setScalar(camera.far * 0.8);
  }
}
