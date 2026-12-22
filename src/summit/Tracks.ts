import * as T from 'three';
import { clamp, height, smooth } from './course';
import { SnowContact, Spray } from './Spray';
import { trackMaterial } from './SnowMaterial';
import { boardYaw } from './BoardLine';
import type { Racer } from './run';

const RIDERS = 5;
const SEGMENTS = 96;
const QUADS = RIDERS * (SEGMENTS + 1);
const STRIDE = 12; // position.xyz, imprint.xyzw, wash, lie.xyzw

function trace() {
  return { d: -100, x: 0, width: 0, edge: 0, pressure: 0, wash: 0, heading: 0, slot: 0, air: false, joined: false };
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
  // Half width, sideways drift per metre and the slope across and downhill.
  // The shader needs them to stand walls and lips up from the surface.
  private readonly lie = new T.InterleavedBufferAttribute(this.buffer, 4, 8);

  constructor() {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', this.positions);
    geo.setAttribute('imprint', this.imprint);
    geo.setAttribute('wash', this.wash);
    geo.setAttribute('lie', this.lie);
    const indices: number[] = [];
    for (let i = 0; i < QUADS * 4; i += 4) indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    geo.setIndex(indices);
    const decals = new T.Mesh(geo, trackMaterial());
    decals.receiveShadow = true;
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

  /** One pair of vertices across the track. */
  private rib(k: number, x: number, d: number, width: number, pressure: number, edge: number, wash: number, heading: number) {
    const left = height(x - width, d),
      right = height(x + width, d);
    const across = (right - left) / (2 * width),
      along = (height(x, d + 0.3) - height(x, d - 0.3)) / 0.6;
    for (let side = 0; side < 2; side++) {
      this.positions.setXYZ(k + side, x + (side ? width : -width), (side ? right : left) + 0.018, -d);
      this.imprint.setXYZW(k + side, side ? 1 : -1, d, pressure, edge);
      this.wash.setX(k + side, wash);
      this.lie.setXYZW(k + side, width, heading, across, along);
    }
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
    const w = 0.27 - edge * 0.045 + scrape * 0.5 + Math.abs(hip) * 0.17 + Number(r.powder) * 0.08;
    const intensity = 0.38 + 0.34 * edge + 0.21 * wash + 0.07 * r.load;
    let heading = 0;
    if (dist > 0 && dist < 4) {
      const count = Math.ceil(dist / 0.7);
      heading = clamp((x - t.x) / dist, -1.5, 1.5);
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
        // A fresh mark fades in instead of starting with a square end.
        if (j === 1 && !t.joined) this.rib(k, t.x, t.d, t.width, 0, t.edge, t.wash, heading);
        else this.buffer.array.copyWithin(k * STRIDE, previous * STRIDE, (previous + 2) * STRIDE);
        this.rib(
          k + 2, cx, cd, width, t.pressure + (intensity - t.pressure) * fraction, t.edge + (r.edge - t.edge) * fraction,
          churn, t.joined ? t.heading + (heading - t.heading) * fraction : heading
        );
        t.slot = (t.slot + 1) % SEGMENTS;
      }
    }
    t.x = x;
    t.d = d;
    t.width = w;
    t.wash = wash;
    t.heading = heading;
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
        this.lie.setXYZW(k + j, 1, 0, bank, slope);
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
