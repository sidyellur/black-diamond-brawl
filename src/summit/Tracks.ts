import * as T from 'three';
import { height, smooth } from './course';
import { SnowContact, Spray } from './Spray';
import { boardYaw } from './BoardLine';
import type { Racer } from './run';

const RIDERS = 5;
const SEGMENTS = 96;
const QUADS = RIDERS * (SEGMENTS + 1);
const STRIDE = 8; // position.xyz, imprint.xyzw, wash

function trace() {
  return { d: -100, x: 0, width: 0, edge: 0, pressure: 0, wash: 0, slot: 0, air: false, joined: false };
}

// Every board leaves a compressed strip flanked by a cut edge and a bank
// of displaced snow. Keep a short rolling history, independent of run length.
// The last five quads share the draw and carry the contact shadows.
export class Tracks {
  readonly root = new T.Group();
  private readonly spray = new Spray();
  private readonly patch = new SnowContact();
  private readonly traces = Array.from({ length: RIDERS }, trace);
  // One contiguous upload per new strip, instead of re-uploading the track
  // history of all five racers in three separate arrays on every frame.
  private readonly buffer = new T.InterleavedBuffer(new Float32Array(QUADS * 4 * STRIDE), STRIDE)
    .setUsage(T.DynamicDrawUsage);
  private readonly positions = new T.InterleavedBufferAttribute(this.buffer, 3, 0);
  private readonly imprint = new T.InterleavedBufferAttribute(this.buffer, 4, 3);
  private readonly wash = new T.InterleavedBufferAttribute(this.buffer, 1, 7);

  constructor() {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', this.positions);
    geo.setAttribute('imprint', this.imprint);
    geo.setAttribute('wash', this.wash);
    const indices: number[] = [];
    for (let i = 0; i < QUADS * 4; i += 4) indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    geo.setIndex(indices);
    const mat = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      vertexShader: `
        attribute vec4 imprint;
        attribute float wash;
        varying vec4 stamp;
        varying float skid;
        void main() {
          vec4 p = modelViewMatrix * vec4(position,1.);
          skid = wash;
          stamp = vec4(imprint.xy, imprint.z*(1.-smoothstep(14.,42.,-p.z)),imprint.w);
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `
        varying vec4 stamp;
        varying float skid;
        void main(){
          if (stamp.z < 0.) {
            float shade = max(0., 1.-dot(stamp.xy,stamp.xy));
            gl_FragColor = vec4(.095,.18,.29,-stamp.z*shade*shade);
            return;
          }
          float v = stamp.y;
          // A rolling edge cuts a line. A sideways board scuffs a wide,
          // broken swathe of churned snow without two parallel grooves.
          float x = stamp.x + (.012+.032*skid)*sin(v*8. + stamp.x*3.) + .014*sin(v*23.);
          float u = abs(x);
          float edge = clamp(1.+x*stamp.w*1.6,.12,1.35);
          float grains = .5 + .28*sin(x*38.+v*15.) + .22*sin(x*51.-v*11.);
          float grooves = .5+.18*grains+.07*sin(u*37.);
          float cut = (1.-smoothstep(.02,.13,abs(u-.56)))*(1.-.83*skid);
          float berm = 1.-smoothstep(.0,.17,abs(u-.77+.05*skid*grains));
          float depth = (.39*grooves + .24*skid*grains)*(1.-smoothstep(.35,.76,u))+.41*cut;
          vec3 color = mix(vec3(.28,.44,.62),vec3(1.),berm);
          berm *= .85-.26*skid;
          gl_FragColor = vec4(color,(depth+.82*berm)*stamp.z*edge);
        }`
    });
    mat.forceSinglePass = true;
    const decals = new T.Mesh(geo, mat);
    decals.frustumCulled = false;
    decals.renderOrder = 2;
    this.root.add(decals, this.spray.cloud);
  }

  reset() {
    this.buffer.array.fill(0);
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, this.buffer.array.length);
    for (const t of this.traces) Object.assign(t, trace());
    this.spray.reset();
  }

  // Reuse the trailing pair of vertices verbatim so adjacent strips
  // meet cleanly through turns. Split long frame intervals on steep bumps.
  private cut(r: Racer, x: number, d: number) {
    const t = this.traces[r.id];
    const dist = d - t.d;
    if (dist >= 0 && dist < 0.19) return;
    const { scrape, hip } = this.patch;
    const edge = Math.abs(r.edge);
    const wash = Math.max(scrape, Math.abs(hip));
    const w = 0.19 - edge * 0.045 + scrape * 0.54 + Math.abs(hip) * 0.17 + Number(r.powder) * 0.08;
    const intensity = 0.38 + 0.34 * edge + 0.21 * wash + 0.07 * r.load;
    if (dist > 0 && dist < 4) {
      const count = Math.ceil(dist / 0.7);
      const first = Math.min(count, SEGMENTS - t.slot);
      this.buffer.addUpdateRange((SEGMENTS * r.id + t.slot) * 4 * STRIDE, first * 4 * STRIDE);
      if (count > first) this.buffer.addUpdateRange(SEGMENTS * r.id * 4 * STRIDE, (count - first) * 4 * STRIDE);
      for (let j = 1; j <= count; j++) {
        const fraction = j / count;
        const cx = t.x + (x - t.x) * fraction;
        const cd = t.d + dist * fraction;
        const width = t.width + (w - t.width) * fraction;
        const churn = t.wash + (wash - t.wash) * fraction;
        const k = 4 * (SEGMENTS * r.id + t.slot);
        const previous = 4 * (SEGMENTS * r.id + ((t.slot + SEGMENTS - 1) % SEGMENTS)) + 2;
        if (j === 1 && !t.joined) {
          this.positions.setXYZ(k, t.x - t.width, height(t.x - t.width, t.d) + 0.018, -t.d);
          this.positions.setXYZ(k + 1, t.x + t.width, height(t.x + t.width, t.d) + 0.018, -t.d);
          this.imprint.setXYZW(k, -1, t.d, t.pressure, t.edge);
          this.imprint.setXYZW(k + 1, 1, t.d, t.pressure, t.edge);
          this.wash.setX(k, t.wash);
          this.wash.setX(k + 1, t.wash);
        } else {
          this.buffer.array.copyWithin(k * STRIDE, previous * STRIDE, (previous + 2) * STRIDE);
        }
        this.positions.setXYZ(k + 2, cx - width, height(cx - width, cd) + 0.018, -cd);
        this.positions.setXYZ(k + 3, cx + width, height(cx + width, cd) + 0.018, -cd);
        this.imprint.setXYZW(k + 2, -1, cd, intensity, r.edge);
        this.imprint.setXYZW(k + 3, 1, cd, intensity, r.edge);
        this.wash.setX(k + 2, churn);
        this.wash.setX(k + 3, churn);
        t.slot = (t.slot + 1) % SEGMENTS;
      }
    }
    t.x = x;
    t.d = d;
    t.width = w;
    t.wash = wash;
    t.pressure = intensity;
    t.edge = r.edge;
    t.joined = dist > 0 && dist < 4;
  }

  tick(racers: Racer[], dt: number, px: number, reduced: boolean, visibleMask = 31) {
    for (const r of racers) {
      const { x, d, id } = r;
      const t = this.traces[id];
      const k = 4 * (RIDERS * SEGMENTS + id);
      const slope = (height(x, d + 0.8) - height(x, d - 0.8)) / 1.6;
      const bank = (height(x + 0.45, d) - height(x - 0.45, d)) / 0.9;
      const yaw = boardYaw(r, reduced);
      const cos = Math.cos(yaw),
        sin = Math.sin(yaw);
      this.patch.sample(r, sin, cos);
      const { scrape, hip } = this.patch;
      const visible = !!(visibleMask & (1 << id));
      const shade = !visible ? 0 : -0.68 + smooth(0, 2, r.clearance) * 0.58 - 0.11 * Math.abs(hip);
      const y = height(x, d) + 0.043;
      for (let j = 0; j < 4; j++) {
        const side = j % 2 ? 1 : -1;
        const end = j < 2 ? -1 : 1;
        // Extend the soft contact shadow under the hip as it takes weight.
        const across = (0.72 + 0.36 * Math.abs(hip)) * side + 0.34 * hip;
        const dx = across * cos + 1.3 * sin * end;
        const dz = -across * sin + 1.3 * cos * end;
        this.positions.setXYZ(k + j, x + dx, y - dz * slope + dx * bank, -d + dz);
        this.imprint.setXYZW(k + j, side, end, shade, 0);
      }
      if (r.air || r.grind) {
        t.d = -100;
        t.air = !!r.air;
        continue;
      }
      if (!dt || r.finish) continue;
      const tail = 0.34 * (1 - scrape) + 0.2 * r.butter.press;
      this.cut(r, x + tail * sin + 0.26 * hip * cos, d - tail * cos + 0.26 * hip * sin);
      const landing = t.air ? r.load : 0;
      t.air = false;
      const proximity = 1 - smooth(14, 34, Math.abs(d - racers[0].d));
      if (visible && !reduced && proximity) this.spray.emit(r, dt, slope, bank, this.patch, landing, proximity);
    }
    // Contact shadows are packed together at the end of the buffer.
    this.buffer.addUpdateRange(RIDERS * SEGMENTS * 4 * STRIDE, RIDERS * 4 * STRIDE);
    this.buffer.needsUpdate = true;
    this.spray.advance(dt, px, reduced);
  }
}
