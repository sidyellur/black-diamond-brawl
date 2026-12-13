import * as T from 'three';
import { height, smooth } from './course';
import { Spray } from './Spray';
import type { Racer } from './run';

const RIDERS = 5;
const SEGMENTS = 96;
const QUADS = RIDERS * (SEGMENTS + 1);

function trace() {
  return { d: -100, x: 0, width: 0, edge: 0, pressure: 0, slot: 0, load: 0, joined: false };
}

// Every board leaves a compressed strip flanked by a cut edge and a bank
// of displaced snow. Keep a short rolling history, independent of run length.
// The last five quads share the draw and carry the contact shadows.
export class Tracks {
  readonly root = new T.Group();
  private readonly spray = new Spray();
  private readonly traces = Array.from({ length: RIDERS }, trace);
  private readonly positions = new T.BufferAttribute(new Float32Array(QUADS * 12), 3).setUsage(T.DynamicDrawUsage);
  private readonly imprint = new T.BufferAttribute(new Float32Array(QUADS * 16), 4).setUsage(T.DynamicDrawUsage);

  constructor() {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', this.positions);
    geo.setAttribute('imprint', this.imprint);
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
        varying vec4 stamp;
        void main() {
          vec4 p = modelViewMatrix * vec4(position,1.);
          stamp = vec4(imprint.xy, imprint.z*(1.-smoothstep(14.,42.,-p.z)),imprint.w);
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `
        varying vec4 stamp;
        void main(){
          if (stamp.z < 0.) {
            float shade = max(0., 1.-dot(stamp.xy,stamp.xy));
            gl_FragColor = vec4(.095,.18,.29,-stamp.z*shade*shade);
            return;
          }
          float v = stamp.y;
          float x = stamp.x + .021*sin(v*26.) + .03*sin(v*9.);
          float u = abs(x);
          float edge = clamp(1.+x*stamp.w*1.7,.08,1.35);
          float grooves = .54+.12*sin(u*84.+v*.72)+.09*sin(u*37.);
          float cut = 1.-smoothstep(.02,.13,abs(u-.56));
          float berm = 1.-smoothstep(.0,.16,abs(u-.77));
          float depth = .42*grooves*(1.-smoothstep(.35,.76,u))+.41*cut;
          vec3 color = mix(vec3(.28,.44,.62),vec3(1.),berm);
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
    this.positions.array.fill(0);
    for (const t of this.traces) Object.assign(t, trace());
    this.spray.reset();
  }

  // Reuse the trailing pair of vertices verbatim so adjacent strips
  // meet cleanly through turns. Split long frame intervals on steep bumps.
  private cut(r: Racer, x: number, d: number) {
    const t = this.traces[r.id];
    const dist = d - t.d;
    if (dist >= 0 && dist < 0.19) return;
    const skid = Math.max(Number(r.braking), r.contact.force, Math.min(1, r.stun * 3));
    const edge = Math.abs(r.edge);
    const w = 0.192 - edge * 0.048 + skid * 0.28 + r.load * 0.14 + Number(r.powder) * 0.08;
    const intensity = 0.38 + 0.34 * edge + 0.15 * skid + 0.12 * r.load;
    if (dist > 0 && dist < 4) {
      const count = Math.ceil(dist / 0.7);
      for (let j = 1; j <= count; j++) {
        const fraction = j / count;
        const cx = t.x + (x - t.x) * fraction;
        const cd = t.d + dist * fraction;
        const width = t.width + (w - t.width) * fraction;
        const k = 4 * (SEGMENTS * r.id + t.slot);
        const previous = 4 * (SEGMENTS * r.id + ((t.slot + SEGMENTS - 1) % SEGMENTS)) + 2;
        if (j === 1 && !t.joined) {
          this.positions.setXYZ(k, t.x - t.width, height(t.x - t.width, t.d) + 0.018, -t.d);
          this.positions.setXYZ(k + 1, t.x + t.width, height(t.x + t.width, t.d) + 0.018, -t.d);
          this.imprint.setXYZW(k, -1, t.d, t.pressure, t.edge);
          this.imprint.setXYZW(k + 1, 1, t.d, t.pressure, t.edge);
        } else {
          this.positions.copyAt(k, this.positions, previous);
          this.positions.copyAt(k + 1, this.positions, previous + 1);
          this.imprint.copyAt(k, this.imprint, previous);
          this.imprint.copyAt(k + 1, this.imprint, previous + 1);
        }
        this.positions.setXYZ(k + 2, cx - width, height(cx - width, cd) + 0.018, -cd);
        this.positions.setXYZ(k + 3, cx + width, height(cx + width, cd) + 0.018, -cd);
        this.imprint.setXYZW(k + 2, -1, cd, intensity, r.edge);
        this.imprint.setXYZW(k + 3, 1, cd, intensity, r.edge);
        t.slot = (t.slot + 1) % SEGMENTS;
      }
    }
    t.x = x;
    t.d = d;
    t.width = w;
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
      const yaw = 0.19 - Math.atan2(r.vx, r.speed) * 1.38 - r.edge * 0.15 + r.contact.kick * 0.22;
      const cos = Math.cos(yaw),
        sin = Math.sin(yaw);
      const visible = !!(visibleMask & (1 << id));
      const shade = !visible ? 0 : -0.68 + smooth(0, 2, r.clearance) * 0.58;
      const y = height(x, d) + 0.043;
      for (let j = 0; j < 4; j++) {
        const side = j % 2 ? 1 : -1;
        const end = j < 2 ? -1 : 1;
        const dx = 0.72 * cos * side + 1.3 * sin * end;
        const dz = -0.72 * sin * side + 1.3 * cos * end;
        this.positions.setXYZ(k + j, x + dx, y - dz * slope + dx * bank, -d + dz);
        this.imprint.setXYZW(k + j, side, end, shade, 0);
      }
      if (r.air || r.grind) {
        t.d = -100;
        t.load = 0;
        continue;
      }
      if (!dt || r.finish) continue;
      this.cut(r, x + 0.34 * sin, d - 0.34 * cos);
      const force = Math.max(r.load, r.contact.force);
      const burst = force > t.load + 0.17 ? force : 0;
      t.load = force;
      const proximity = 1 - smooth(14, 34, Math.abs(d - racers[0].d));
      if (visible && !reduced && proximity) this.spray.emit(r, dt, slope, bank, yaw, burst, proximity);
    }
    this.positions.needsUpdate = this.imprint.needsUpdate = true;
    this.spray.advance(dt, px, reduced);
  }
}
