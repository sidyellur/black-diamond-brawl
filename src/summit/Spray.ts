import * as T from 'three';
import { mulberry32 } from '../track/prng';
import { clamp, smooth } from './course';
import { SLAM_PROGRESS } from './Contact';
import type { Racer } from './run';

// Pack powder, a broken crust silhouette and its facets into one texture.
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
      const ridge = Math.max(x - y * 0.5, y + x * 0.6, -x - y * 0.4, -y * 1.3 - x * 0.12, 1.4 * y - x * 0.2);
      data[k + 1] = 255 * (1 - smooth(0.52, 0.72, ridge + n * 0.26));
      data[k + 2] = 255 * clamp(0.53 + (x - y + n > 0 ? 0.15 : -0.15) - 0.36 * ridge + n * 0.3, 0, 1);
    }
  }
  const tex = new T.DataTexture(data, side, side);
  tex.magFilter = tex.minFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const CAPACITY = 576;

/** What the board and sliding hip are doing to the snow this frame.
 * Shared by the mark in the surface and the loose snow above it. */
export class SnowContact {
  sin = 0;
  cos = 1;
  downhill = 0;
  slip = 0;
  scrape = 0;
  hip = 0;

  sample(r: Racer, sin: number, cos: number) {
    this.sin = sin;
    this.cos = cos;
    this.downhill = Math.sqrt(Math.max(r.speed * r.speed * 0.6, r.speed * r.speed - r.vx * r.vx));
    // Velocity perpendicular to the long edge. A clean carve leaves a
    // narrow scar even while moving rapidly sideways across the slope.
    this.slip = r.vx * cos + this.downhill * sin;
    const shear = smooth(0.22, 0.9, Math.abs(this.slip) / Math.max(1, r.speed));
    const c = r.contact;
    this.scrape = Math.max(shear, 0.76 * Math.abs(c.skid), r.braking ? 0.73 : 0);
    // Board-local side of the rider. Let the hip settle into the snow
    // and lift clear again as they get the board back beneath them.
    this.hip = c.knockdown
      ? Math.sign(c.skid) * smooth(SLAM_PROGRESS - 0.08, SLAM_PROGRESS, c.progress) *
        (1 - smooth(0.54, 0.78, c.progress))
      : 0;
  }
}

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
  private uploaded = 0;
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
        varying vec2 spin;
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
          float drag = mix(2.7,.65,chip);
          float travel = (1.-exp(-drag*age))/drag;
          vec3 pos = position + velocity.xyz*travel;
          float fall = 9.81*(age-travel)/drag;
          pos.y -= fall;
          float clearance = .05 + velocity.w*travel - fall;
          vec4 view = modelViewMatrix * vec4(pos,1.);
          gl_Position = projectionMatrix * view;
          float width = abs(detail.z) * mix(.57+t*1.45,1.,chip);
          float size = .5*pixels*projectionMatrix[1][1]*width / max(.5,-view.z);
          gl_PointSize = clamp(size,1.,128.);
          float turn = detail.w * 6.28 + (detail.w - .5) * 26. * age;
          spin = vec2(cos(turn), sin(turn));
          float opacity = mix(.57,.93,chip) * (1.-smoothstep(.35,1.,t));
          tint = vec4(chip,opacity * min(1.,size) * smoothstep(1.,2.65,-view.z),detail.w,clearance/width);
        }`,
      fragmentShader: `
        uniform sampler2D sheet;
        varying vec4 tint;
        varying vec2 spin;
        void main() {
          vec2 coord = gl_PointCoord;
          coord.x = tint.z > .5 ? 1.-coord.x : coord.x;
          // Tumble the hard pieces, leaving the diffuse part suspended.
          if (tint.x > .5) coord = mat2(spin, -spin.y, spin.x) * (coord - .5) + .5;
          vec3 a = texture2D(sheet,coord).rgb;
          float coverage = mix(a.r,a.g,tint.x);
          // Feather the intersection with the local tangent plane.
          coverage *= smoothstep(-.025,.21,tint.w+.5-gl_PointCoord.y);
          // Blue self-shadow at the base, high white rim toward the sun.
          float light = 1.22-1.3*gl_PointCoord.y + .72*(tint.z-.5) + tint.x*(a.b-.47);
          vec3 shade = mix(vec3(.54,.68,.84),vec3(.43,.6,.76),tint.x);
          vec3 color = mix(shade,vec3(1.13,1.13,1.11),clamp(light,0.,1.));
          gl_FragColor = vec4(color,tint.y*coverage);
        }`
    });
    this.cloud = new T.Points(geo, material);
    this.cloud.frustumCulled = false;
    this.cloud.renderOrder = 3;
  }

  reset() {
    this.slot = this.uploaded = this.time.value = 0;
    this.last = -1;
    this.random = mulberry32(89);
    this.cloud.geometry.setDrawRange(0, 0);
  }

  emit(r: Racer, dt: number, slope: number, bank: number, patch: SnowContact, landing: number, proximity: number) {
    const rng = this.random;
    const { sin, cos, downhill, slip, scrape, hip } = patch;
    const drag = Math.abs(hip);
    const loose = Number(r.powder);
    const press = r.butter.press;
    const cut = Math.max(Math.abs(r.edge), 0.35 * press);
    // A check alone cannot throw snow. Material comes off the slipping
    // edge and from the body ploughing through the surface, per metre.
    const pressure = clamp(Math.max(cut, scrape) + 0.43 * loose + 0.44 * drag, 0, 1.4);
    const speed = clamp(r.speed / 21, 0, 1.3);
    const density = (r.id ? 0.32 + 0.44 * scrape : 1) * proximity;
    const count = Math.floor(density * (landing * 82 + dt * speed * (19 + pressure * 425)) + rng());
    if (!count) return;

    const norm = 1 / Math.max(0.1, Math.hypot(downhill, r.vx));
    const side = Math.sign(scrape > cut ? slip : press ? sin : -r.edge);
    const focus = Math.max(cut, scrape) * (1 - landing);
    const energy = Math.max(speed * Math.min(1.1, pressure), 0.87 * landing);
    const vertical = energy * (1 - 0.39 * press - 0.28 * drag);
    const scale = 0.3 + Math.min(1, energy);
    for (let j = 0; j < count; j++) {
      const n = this.slot++ % CAPACITY;
      const body = drag > 0 && rng() < 0.44 * drag;
      const chip = rng() > (body ? 0.53 : 0.27);
      const dir = !body && side && rng() < focus ? side : rng() < 0.5 ? -1 : 1;
      // Scraping broadside moves the contact line from the tail to
      // the entire edge. A weighted tail press keeps a single pivot.
      const span = Math.max(scrape, landing) * (1 - press);
      const back = body
        ? (rng() - 0.5) * 0.45
        : 0.1 + 0.43 * press - 0.65 * span + rng() * (0.56 - 0.45 * press + 0.64 * span);
      const across = body ? hip * (0.42 + rng() * 0.43) : dir * (0.1 + rng() * 0.05);
      const elapsed = landing ? rng() * Math.min(0.03, dt) : ((j + rng()) / count) * dt;
      const launch = rng();
      const lateral = dir * (0.3 * speed + (1.6 + launch * 4.9 + landing) * energy) * (body ? 0.55 : 1);
      const lift = 0.22 * speed + (0.7 + launch * 1.6 + rng() * (chip ? 2.45 : 1.75) + landing) * vertical;
      const carry = (body ? 0.24 : 0.49) + rng() * 0.37;
      const vz = -downhill * carry + lateral * r.vx * norm;
      const vx = r.vx * carry + lateral * downhill * norm;
      const dx = sin * back + cos * across - r.vx * elapsed;
      const dz = cos * back - sin * across + downhill * elapsed;
      // Inherit the tangent velocity on a banked corner.
      this.origin.setXYZ(n, r.x + dx, r.y + 0.05 - slope * dz + bank * dx, -r.d + dz);
      this.velocity.setXYZW(n, vx, lift - slope * vz + bank * vx, vz, lift);
      const width = chip
        ? (0.009 + Math.pow(rng(), 3) * (0.039 + 0.014 * landing)) * scale
        : -(0.23 + rng() * 0.53) * (scale + loose * 0.3);
      this.detail.setXYZW(n, this.time.value + dt - elapsed, 0.24 + 0.32 * rng(), width, rng());
    }
    this.last = this.time.value + dt;
  }

  private upload(buffer: T.BufferAttribute, start: number, count: number) {
    const first = Math.min(count, CAPACITY - start);
    const n = buffer.itemSize;
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(start * n, first * n);
    if (count > first) buffer.addUpdateRange(0, (count - first) * n);
    buffer.needsUpdate = true;
  }

  advance(dt: number, px: number, reduced: boolean) {
    this.time.value += dt;
    this.pixels.value = px;
    this.cloud.visible = !reduced && this.time.value - this.last < 0.61;
    // The shader advances old flakes. Only newly emitted slots need to
    // cross the CPU/GPU boundary, including a wrap at the end of the ring.
    if (this.cloud.visible && this.slot > this.uploaded) {
      const start = this.uploaded % CAPACITY;
      const count = Math.min(CAPACITY, this.slot - this.uploaded);
      this.upload(this.origin, start, count);
      this.upload(this.velocity, start, count);
      this.upload(this.detail, start, count);
      this.cloud.geometry.setDrawRange(0, Math.min(CAPACITY, this.slot));
      this.uploaded = this.slot;
    }
  }
}
