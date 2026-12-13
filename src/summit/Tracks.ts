import * as T from 'three';
import { height, smooth } from './course';
import { mulberry32 } from '../track/prng';
import type { Racer } from './run';

function puff() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d')!;
  const fade = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, '#fff');
  fade.addColorStop(0.4, 'rgba(255,255,255,.53)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = fade;
  c.fillRect(0, 0, 64, 64);
  return new T.CanvasTexture(canvas);
}
const COUNT = 220;

// Ballistic plumes are simulated in world coordinates so they stay on the
// outside edge of the turn after the camera and board have moved on.
export class Tracks {
  readonly root = new T.Group();
  private readonly rng = mulberry32(89);
  private readonly p = new Float32Array(COUNT * 3);
  private readonly v = new Float32Array(COUNT * 3);
  private readonly size = new Float32Array(COUNT);
  private readonly life = new Float32Array(COUNT);
  private readonly cloud: T.Points;
  private readonly trail: T.BufferGeometry;
  private readonly cuts = new Float32Array(5 * 96 * 18);
  private readonly traces = Array.from({ length: 5 }, () => ({ x: 0, d: -100, slot: 0, load: 0 }));
  private slot = 0;
  private readonly shade: T.Mesh[] = [];
  constructor() {
    const tex = puff();
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(this.p, 3));
    geo.setAttribute('size', new T.BufferAttribute(this.size, 1));
    const mat = new T.ShaderMaterial({
      uniforms: { tex: { value: tex }, pixels: { value: 540 } },
      transparent: true,
      depthWrite: false,
      vertexShader: `attribute float size; uniform float pixels;
        void main(){vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;
          gl_PointSize=min(80.,pixels*size/max(.5,-p.z));if(size<=0.)gl_Position=vec4(2.,2.,2.,1.);}`,
      fragmentShader: `uniform sampler2D tex;
        void main(){gl_FragColor=vec4(.95,.99,1.,texture2D(tex,gl_PointCoord).a*.76);}`
    });
    this.cloud = new T.Points(geo, mat);
    this.cloud.frustumCulled = false;
    this.root.add(this.cloud);
    this.trail = new T.BufferGeometry();
    this.trail.setAttribute('position', new T.BufferAttribute(this.cuts, 3));
    const marks = new T.Mesh(
      this.trail,
      new T.MeshBasicMaterial({
        color: 0x51799d,
        transparent: true,
        opacity: 0.23,
        side: T.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1
      })
    );
    marks.frustumCulled = false;
    this.root.add(marks);
    for (let i = 0; i < 5; i++) {
      const s = new T.Mesh(
        new T.PlaneGeometry(1.4, 2.7),
        new T.MeshBasicMaterial({
          color: 0x192f4d,
          transparent: true,
          map: tex,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2
        })
      );
      this.root.add(s);
      this.shade.push(s);
    }
  }

  reset() {
    this.cuts.fill(0);
    this.life.fill(0);
    for (const t of this.traces) {
      t.d = -100;
      t.load = 0;
    }
  }
  tick(racers: Racer[], dt: number, px: number, reduced: boolean) {
    (this.cloud.material as T.ShaderMaterial).uniforms.pixels.value = px;
    for (const r of racers) {
      const { x, d, id } = r,
        t = this.traces[id];
      const s = this.shade[id];
      const y = height(x, d);
      s.position.set(x, y + 0.045, -d);
      const slope = (height(x, d + 0.8) - height(x, d - 0.8)) / 1.6;
      s.rotation.set(-Math.PI / 2 + Math.atan(slope), 0, -r.vx * 0.04);
      (s.material as T.MeshBasicMaterial).opacity = 0.66 - smooth(0, 2, r.clearance) * 0.54;
      if (r.air || r.grind) {
        t.d = -100;
        continue;
      }
      const w = 0.095 + 0.1 * Math.abs(r.edge);
      if (d - t.d > 0.14) {
        if (d - t.d < 2) {
          const k = 18 * (96 * id + t.slot);
          const y0 = height(t.x, t.d) + 0.025;
          this.cuts.set(
            [
              t.x - w,
              y0,
              -t.d,
              t.x + w,
              y0,
              -t.d,
              x + w,
              y + 0.025,
              -d,
              t.x - w,
              y0,
              -t.d,
              x + w,
              y + 0.025,
              -d,
              x - w,
              y + 0.025,
              -d
            ],
            k
          );
          t.slot = (t.slot + 1) % 96;
        }
        t.x = x;
        t.d = d;
      }
      const land = r.load > t.load + 0.25;
      t.load = r.load;
      if (dt <= 0 || reduced || Math.abs(d - racers[0].d) > 29) continue;
      const edge = Math.abs(r.edge),
        power = 0.2 + edge + (r.powder ? 0.5 : 0) + r.stun;
      const amount = land ? 34 : Math.floor((id ? 27 : 129) * dt * power + this.rng());
      for (let j = 0; j < amount; j++) {
        const n = this.slot++ % COUNT,
          i = n * 3,
          side = land ? (this.rng() - 0.5) * 2 : -r.edge;
        this.p[i] = x + (this.rng() - 0.5) * 0.24;
        this.p[i + 1] = y + 0.075;
        this.p[i + 2] = 0.6 - d;
        this.v[i] = side * (2 + this.rng() * 4) + this.rng() - 0.5;
        this.v[i + 1] = 1 + this.rng() * (land ? 4 : power * 3);
        this.v[i + 2] = -r.speed * (0.3 + this.rng() * 0.46);
        this.life[n] = 0.2 + this.rng() * 0.38;
      }
    }
    for (let n = 0; n < COUNT; n++) {
      const i = n * 3;
      if (this.life[n] <= 0) {
        this.size[n] = 0;
        continue;
      }
      this.life[n] -= dt;
      for (let j = 0; j < 3; j++) this.p[i + j] += this.v[i + j] * dt;
      this.v[i + 1] -= 10 * dt;
      this.size[n] = (n % 3 === 0 ? 0.44 : 0.1) * smooth(0, 0.24, this.life[n]);
    }
    this.trail.attributes.position.needsUpdate = true;
    this.cloud.geometry.attributes.position.needsUpdate = true;
    this.cloud.geometry.attributes.size.needsUpdate = true;
  }
}
