import * as T from 'three';
import { mulberry32 } from '../track/prng';
import { clamp, smooth } from './course';
import type { Racer } from './run';

// The red channel is aerated powder, the green one a chipped flake. A few
// octaves of broken-up edges keep the sunlit mist from looking like smoke.
function flakes() {
  const side = 96;
  const data = new Uint8Array(side * side * 4);
  const rand = mulberry32(8292);
  const noise = new Float32Array(32 * 32).map(() => rand() - 0.5);
  const at = (x: number, y: number) => noise[(x & 31) + (y & 31) * 32];
  function sample(x: number, y: number) {
    const i = Math.floor(x),
      j = Math.floor(y);
    const a = smooth(0, 1, x - i),
      b = smooth(0, 1, y - j);
    return ((1 - a) * at(i, j) + a * at(i + 1, j)) * (1 - b) + ((1 - a) * at(i, j + 1) + a * at(i + 1, j + 1)) * b;
  }
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const x = ((i + 0.5) / side) * 2 - 1,
        y = ((j + 0.5) / side) * 2 - 1;
      const n = sample(4 * x, 4 * y) * 0.45 + sample(13 * x, 13 * y) * 0.3 + sample(33 * x, 33 * y) * 0.14;
      const d = Math.hypot(x, y);
      const k = 4 * (j * side + i);
      data[k] = 255 * (1 - smooth(0.02, 1, d + n)) * (1 - smooth(0.75, 1, d)) * (0.7 + 0.3 * rand());
      data[k + 1] = 255 * (1 - smooth(0.58, 0.85, Math.hypot(x, y * 1.25) + n * 0.55));
    }
  }
  const tex = new T.DataTexture(data, side, side);
  tex.magFilter = tex.minFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const CAPACITY = 576;

// One batch for all five boards. Integrate from launch time in the vertex
// shader so a low frame rate doesn't bunch the spray into discrete puffs.
export class Spray {
  private random = mulberry32(89);
  private readonly origin = new T.BufferAttribute(new Float32Array(CAPACITY * 3), 3).setUsage(T.DynamicDrawUsage);
  private readonly velocity = new T.BufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(
    T.DynamicDrawUsage
  );
  private readonly detail = new T.BufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(T.DynamicDrawUsage);
  private readonly time = { value: 0 };
  private readonly pixels = { value: 540 };
  private slot = 0;
  private dirty = false;
  private last = -1;
  readonly cloud: T.Points;

  constructor() {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', this.origin);
    geo.setAttribute('velocity', this.velocity);
    geo.setAttribute('detail', this.detail);
    const material = new T.ShaderMaterial({
      uniforms: { sheet: { value: flakes() }, clock: this.time, pixels: this.pixels },
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec4 velocity;
        attribute vec4 detail;
        uniform float pixels, clock;
        varying vec4 tint;
        void main() {
          float age = clock - detail.x;
          if (detail.y <= age || age < 0.) {
            gl_Position = vec4(2.,2.,2.,1.);
            gl_PointSize = 1.;
            return;
          }
          float chip = step(0.,detail.z);
          float t = age / detail.y;
          // Snow crystals keep their momentum. The suspended fraction
          // loses speed quickly as it expands in the board's wake.
          float drag = mix(2.3,.7,chip);
          float travel = (1.-exp(-drag*age))/drag;
          vec3 pos = position + velocity.xyz*travel;
          float fall = 9.81*(age-travel)/drag;
          pos.y -= fall;
          float clearance = .05 + velocity.w*travel - fall;
          vec4 view = modelViewMatrix * vec4(pos,1.);
          gl_Position = projectionMatrix * view;
          float width = abs(detail.z) * mix(.6+t*1.3,1.,chip);
          float size = .5*pixels*projectionMatrix[1][1]*width / max(.5,-view.z);
          gl_PointSize = clamp(size,1.,128.);
          float opacity = mix(.69,.98,chip) * (1.-smoothstep(.31,1.,t));
          tint = vec4(chip,opacity * min(1.,size) * smoothstep(.8,2.2,-view.z),detail.w,clearance/width);
        }`,
      fragmentShader: `
        uniform sampler2D sheet;
        varying vec4 tint;
        void main() {
          vec2 coord = gl_PointCoord;
          coord.x = tint.z > .5 ? 1.-coord.x : coord.x;
          vec2 a = texture2D(sheet,coord).rg;
          float coverage = mix(a.r,a.g,tint.x);
          // Feather the intersection with the local tangent plane.
          coverage *= smoothstep(-.025,.21,tint.w+.5-coord.y);
          // Blue self-shadow at the base, high white rim toward the sun.
          float light = clamp(1.25-1.25*coord.y + .72*(tint.z-.5),0.,1.);
          vec3 color = mix(vec3(.55,.69,.82),vec3(1.08,1.1,1.11),light);
          gl_FragColor = vec4(color,tint.y*coverage);
        }`
    });
    this.cloud = new T.Points(geo, material);
    this.cloud.frustumCulled = false;
    this.cloud.renderOrder = 3;
  }

  reset() {
    this.slot = this.time.value = 0;
    this.last = -1;
    this.random = mulberry32(89);
    this.detail.array.fill(0);
    this.dirty = true;
  }

  emit(r: Racer, dt: number, slope: number, bank: number, yaw: number, burst: number, proximity: number) {
    const rng = this.random;
    const load = Math.max(r.load, r.contact.force);
    const loose = Number(r.powder);
    const skid = Math.max(Number(r.braking), r.contact.force, Math.min(1, r.stun * 3));
    const edge = Math.abs(r.edge);
    const pressure = clamp(edge + 0.6 * loose + skid + 0.6 * load, 0, 1.5);
    const speed = clamp(r.speed / 21, 0.3, 1.25);
    const density = (r.id ? 0.32 : 1) * proximity;
    const chips = Math.floor(density * (burst * 107 + dt * speed * (20 + pressure * 425)) + rng());
    const sin = Math.sin(yaw),
      cos = Math.cos(yaw);
    const downhill = Math.sqrt(Math.max(r.speed * r.speed * 0.6, r.speed * r.speed - r.vx * r.vx));
    const norm = 1 / Math.max(0.1, Math.hypot(downhill, r.vx));
    // Board-local outward normal of the compressed edge. A pop of
    // displaced snow spreads both ways on landing or an abrupt skid.
    const collision = r.contact.force > 0.25;
    const side = -Math.sign(collision ? r.contact.kick : r.edge);
    const focus = collision ? 0.62 : edge * (1 - skid) * (1 - burst);
    const strength = Math.max(pressure * 0.81, burst);
    for (let j = 0; j < chips; j++) {
      const n = this.slot++ % CAPACITY;
      const chip = rng() > 0.31;
      const dir = side && rng() < focus ? side : rng() < 0.5 ? -1 : 1;
      const back = 0.12 + rng() * 0.52;
      const across = dir * (0.1 + rng() * 0.05);
      const elapsed = burst ? rng() * Math.min(0.04, this.time.value + dt) : ((j + rng()) / chips) * dt;
      const lateral = dir * speed * (0.3 + (2 + rng() * 5.8) * strength);
      const lift = (0.3 + (1 + rng() * 4.5) * strength + burst * 1.4) * speed;
      const carry = 0.49 + rng() * 0.42;
      const vz = -downhill * carry + lateral * r.vx * norm;
      const vx = r.vx * carry + lateral * downhill * norm;
      const dx = sin * back + cos * across - r.vx * elapsed;
      const dz = cos * back - sin * across + downhill * elapsed;
      // Start at the local snow plane and inherit its tangent velocity
      // so chips skim a banked corner instead of vanishing into the hill.
      this.origin.setXYZ(n, r.x + dx, r.y + 0.05 - slope * dz + bank * dx, -r.d + dz);
      this.velocity.setXYZW(n, vx, lift - slope * vz + bank * vx, vz, lift);
      const width = chip
        ? (0.01 + Math.pow(rng(), 3) * 0.049) * (0.45 + strength)
        : -(0.26 + rng() * 0.58) * (0.36 + strength + loose * 0.3);
      this.detail.setXYZW(n, this.time.value + dt - elapsed, 0.25 + 0.35 * rng(), width, rng());
    }
    if (chips) {
      this.dirty = true;
      this.last = this.time.value + dt;
    }
  }

  advance(dt: number, px: number, reduced: boolean) {
    this.time.value += dt;
    this.pixels.value = px;
    this.cloud.visible = !reduced && this.time.value - this.last < 0.61;
    if (this.dirty) {
      this.origin.needsUpdate = this.velocity.needsUpdate = this.detail.needsUpdate = true;
      this.dirty = false;
    }
  }
}
