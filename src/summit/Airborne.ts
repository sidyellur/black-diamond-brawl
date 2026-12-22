import * as T from 'three';
import { mulberry32 } from '../track/prng';
import { center, height } from './course';
import { lightUniforms } from './Light';
import { air, EyeSpeed, quads, turbulence } from './Particles';
import type { Tier } from './Quality';
import type { SummitRun } from './run';

const CRYSTALS: Record<Tier, number> = { low: 60, medium: 170, high: 300 };
const RIBBONS: Record<Tier, number> = { low: 0, medium: 7, high: 11 };
const JOINTS = 15;

/** The air above the run: ice crystals in the sun, snow snaking low over
 * the surface, and a branch letting go of its load now and then. */
export class Airborne {
  readonly root = new T.Group();
  private readonly random = mulberry32(5531);
  private readonly eye = new EyeSpeed();
  private readonly eyeSpeed = { value: this.eye.value };
  private readonly pixels = { value: 540 };
  private readonly time = { value: 0 };
  private readonly crystals: T.Mesh;
  private readonly drift?: T.Mesh;
  private readonly ribbon: T.InterleavedBuffer;
  private readonly ends: Float32Array;
  private readonly far: Float32Array;
  private nextSlough = 1.6;

  constructor(tier: Tier) {
    air.tier = tier;
    const rng = this.random;
    const count = CRYSTALS[tier];
    const geo = quads();
    geo.setAttribute('seed', new T.InstancedBufferAttribute(new Float32Array(count * 4).map(() => rng()), 4));
    geo.instanceCount = count;
    this.crystals = new T.Mesh(
      geo,
      new T.ShaderMaterial({
        uniforms: {
          clock: lightUniforms.windTime,
          eyeSpeed: this.eyeSpeed,
          pixels: this.pixels,
          wind: air.wind,
          sunDirection: lightUniforms.sunDirection,
          sunColor: lightUniforms.sunColor,
          skyColor: lightUniforms.skyColor
        },
        transparent: true,
        depthWrite: false,
        premultipliedAlpha: true,
        vertexShader: `
          attribute vec4 seed;
          uniform float clock, pixels;
          uniform vec3 eyeSpeed, wind, sunDirection;
          varying vec2 at;
          varying vec2 shine; // opacity, glint
          void main() {
            // Wrap one box of crystals around the eye. They stay put in the
            // world, so the rider travels through them.
            vec3 box = vec3(24.,9.,24.);
            vec3 middle = cameraPosition + vec3(0.,.6,-9.);
            vec3 drift = wind*(.35+.5*seed.w)*clock;
            drift.y = -(.16+.3*seed.w)*clock;
            vec3 p = seed.xyz*box + drift - middle;
            p = middle + p - box*floor(p/box) - box*.5;
            p += .16*vec3(sin(clock*1.7+seed.w*40.),sin(clock*1.3+seed.x*50.),cos(clock*1.1+seed.y*60.));
            at = position.xy;
            shine = vec2(0.);
            vec4 head = viewMatrix * vec4(p,1.);
            vec4 tail = head + vec4(mat3(viewMatrix)*(eyeSpeed*.017),0.);
            if (max(head.z,tail.z) > -.7) {
              gl_Position = vec4(2.,2.,2.,1.);
              return;
            }
            vec4 a = projectionMatrix * head, b = projectionMatrix * tail;
            float aspect = projectionMatrix[1][1]/projectionMatrix[0][0];
            vec2 along = (b.xy/b.w - a.xy/a.w)*vec2(aspect,1.);
            float size = (.005+.009*seed.w*seed.w)*projectionMatrix[1][1]/a.w;
            float least = 2./pixels;
            float blur = length(along)*.5;
            vec2 axis = blur > .0005 ? along/(2.*blur) : vec2(1.,0.);
            float half_ = max(size,least);
            vec2 q = axis*position.x*(half_+blur) + vec2(-axis.y,axis.x)*position.y*half_;
            vec4 m = mix(a,b,.5);
            m.xy += q*vec2(1./aspect,1.)*m.w;
            gl_Position = m;
            float depth = -head.z;
            // Each one flashes as it tumbles through the angle of the sun.
            float flash = pow(abs(sin(clock*(.9+2.4*seed.y)+seed.x*50.)),7.);
            float facing = max(0.,dot(normalize(p-cameraPosition),sunDirection));
            shine.y = flash*(.35+1.5*facing*facing);
            // Leave the line ahead clear and dissolve at the walls of the box.
            float edge = smoothstep(.12,.62,length(m.xy/m.w*vec2(1.,.8)));
            shine.x = edge*smoothstep(.7,2.,depth)*(1.-smoothstep(13.,20.,depth));
            // Streaks across the open snow would read as scratches.
            shine.x *= mix(.4,1.,smoothstep(-.45,.15,m.y/m.w));
            shine.x *= min(1.,size*size/(least*least)+.55)*(half_+.6*blur)/(half_+blur);
          }`,
        fragmentShader: `
          uniform vec3 sunColor, skyColor;
          varying vec2 at;
          varying vec2 shine;
          void main() {
            float r = dot(at,at);
            float soft = max(0.,1.-r);
            float alpha = min(1.,shine.x*soft*1.35)*(.55+.45*min(1.,shine.y));
            if (alpha < .004) discard;
            gl_FragColor = vec4(mix(skyColor,sunColor,.6)*(.95+3.*shine.y),alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            gl_FragColor.rgb *= alpha;
            gl_FragColor.a *= .75;
          }`
      })
    );
    this.crystals.frustumCulled = false;
    this.crystals.renderOrder = 5;
    this.root.add(this.crystals);

    // Every ribbon is laid on the real surface once, when it appears. After
    // that only the snow streaming along it moves, in the shader.
    const n = RIBBONS[tier];
    this.ends = new Float32Array(n);
    this.far = new Float32Array(n).fill(Infinity);
    this.ribbon = new T.InterleavedBuffer(new Float32Array(n * JOINTS * 2 * 8), 8).setUsage(T.DynamicDrawUsage);
    if (!n) return;
    const strips = new T.BufferGeometry();
    strips.setAttribute('position', new T.InterleavedBufferAttribute(this.ribbon, 3, 0));
    strips.setAttribute('lane', new T.InterleavedBufferAttribute(this.ribbon, 3, 3)); // along, side, metres
    strips.setAttribute('life', new T.InterleavedBufferAttribute(this.ribbon, 2, 6)); // birth, seconds
    const index: number[] = [];
    for (let i = 0; i < n; i++)
      for (let j = 0; j < JOINTS - 1; j++) {
        const k = 2 * (i * JOINTS + j);
        index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
      }
    strips.setIndex(index);
    const material = new T.ShaderMaterial({
      uniforms: {
        noise: { value: turbulence() },
        clock: this.time,
        sunColor: lightUniforms.sunColor,
        skyColor: lightUniforms.skyColor,
        snowShadow: lightUniforms.snowShadow
      },
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      vertexShader: `
        attribute vec3 lane;
        attribute vec2 life;
        uniform float clock;
        varying vec3 way;
        varying vec2 phase;
        varying float fade;
        void main() {
          way = lane;
          phase = vec2(clock-life.x, (clock-life.x)/life.y);
          vec4 view = modelViewMatrix * vec4(position,1.);
          view.xyz *= .985;
          fade = smoothstep(2.5,6.,-view.z)*(1.-smoothstep(34.,58.,-view.z));
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        uniform sampler2D noise;
        uniform float clock;
        uniform vec3 sunColor, skyColor, snowShadow;
        varying vec3 way;
        varying vec2 phase;
        varying float fade;
        void main() {
          if (phase.y <= 0. || phase.y >= 1.) discard;
          float run = way.z - phase.x*6.5;
          float bend = texture2D(noise,vec2(run*.05,way.y*.1)).r-.5;
          float side = way.y + bend*1.5;
          // Long threads travelling with the wind over a thinner veil.
          float threads = texture2D(noise,vec2(run*.034,side*.62)).r;
          float veil = texture2D(noise,vec2(run*.021+.4,side*.3+.3)).g;
          float body = smoothstep(.4,.74,threads*.62+veil*.45);
          float across = max(0.,1.-side*side);
          float head = smoothstep(0.,.3,phase.y*1.7-way.x)*(1.-smoothstep(.15,.95,phase.y*1.9-way.x-.45));
          float alpha = body*across*fade*head*smoothstep(0.,.12,way.x)*(1.-smoothstep(.75,1.,way.x));
          if (alpha < .006) discard;
          // Dense threads catch the sun. The thin edges only shade the slope.
          vec3 color = mix(snowShadow,sunColor*.95+skyColor*.95,smoothstep(0.,.75,body*across+.12));
          gl_FragColor = vec4(color,alpha*.9);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    });
    material.forceSinglePass = true;
    this.drift = new T.Mesh(strips, material);
    this.drift.frustumCulled = false;
    this.drift.renderOrder = 2;
    this.root.add(this.drift);
  }

  reset() {
    this.eye.reset();
    this.far.fill(Infinity);
    this.nextSlough = 1.6;
    air.heat.value.w = air.ignition = air.slough.left = 0;
  }

  private lay(i: number, d: number, prewarm: boolean) {
    const rng = this.random;
    const from = d + (prewarm ? 4 + rng() * 40 : 18 + rng() * 30);
    const reach = 8 + rng() * 9,
      wide = 1.1 + rng() * 1.2;
    const u = -reach * 0.5 + (rng() - 0.5) * 19;
    // Mostly across the slope and a little down it, like the wind itself.
    const heading = Math.atan2(air.wind.value.z, air.wind.value.x) + (rng() - 0.5) * 0.5;
    const cx = Math.cos(heading),
      cz = Math.sin(heading);
    const sway = 0.5 + rng() * 0.9,
      phase = rng() * 6.3;
    const x0 = center(from) + u;
    const life = 2.6 + rng() * 1.8;
    const birth = this.time.value - (prewarm ? rng() * life * 0.7 : 0);
    const data = this.ribbon.array;
    let k = i * JOINTS * 2 * 8;
    for (let j = 0; j < JOINTS; j++) {
      const t = j / (JOINTS - 1);
      const snake = sway * Math.sin(phase + t * 7);
      for (let side = -1; side < 2; side += 2) {
        const off = snake + side * wide * (0.55 + 0.6 * t);
        const x = x0 + cx * t * reach - cz * off,
          z = -from + cz * t * reach + cx * off;
        data[k++] = x;
        data[k++] = height(x, -z) + 0.055;
        data[k++] = z;
        data[k++] = t;
        data[k++] = side;
        data[k++] = t * reach + phase * 9;
        data[k++] = birth;
        data[k++] = life;
      }
    }
    this.ends[i] = birth + life;
    this.far[i] = from;
    this.ribbon.addUpdateRange(i * JOINTS * 16, JOINTS * 16);
    this.ribbon.needsUpdate = true;
  }

  private shake(run: SummitRun, dt: number) {
    if ((this.nextSlough -= dt) > 0) return;
    this.nextSlough = 0.6;
    const d = run.player.d;
    for (const h of run.hazards) {
      if (h.d < d + 15) continue;
      if (h.d > d + 40) break;
      if (h.kind !== 'tree' || this.random() < 0.45) continue;
      Object.assign(air.slough, { x: h.x, y: height(h.x, h.d), z: -h.d, left: 0.55 });
      this.nextSlough = 3.5 + this.random() * 4;
      break;
    }
  }

  update(run: SummitRun, eye: T.Vector3, dt: number, px: number, reduced: boolean) {
    this.root.visible = !reduced;
    if (reduced) return;
    this.pixels.value = px;
    this.time.value += dt;
    this.eye.sample(eye, dt);
    if (!this.drift) return;
    const d = run.player.d;
    for (let i = 0; i < this.far.length; i++) {
      const fresh = this.far[i] === Infinity;
      if (fresh || this.time.value > this.ends[i] || this.far[i] < d - 14 || this.far[i] > d + 90)
        this.lay(i, d, fresh);
    }
    if (dt) this.shake(run, dt);
  }
}
