import * as T from 'three';
import { mulberry32 } from '../track/prng';
import { clamp, height } from './course';
import { air, quads, turbulence } from './Particles';
import type { Tier } from './Quality';
import type { SummitRun } from './run';

const EMBERS: Record<Tier, number> = { low: 16, medium: 36, high: 64 };
const GLOW = 0,
  RING = 1,
  PLUME = 2,
  FLARE = 3,
  EMBER = 4;

/** Twin rockets under the tail of the board. The whole fire is one draw:
 * premultiplied colour lets the glow tint the snow, the tongue cover it and
 * the core add light, which plain additive fire cannot do on white. */
export class BoostFx {
  readonly fire: T.Mesh;
  private level = 0;
  private lit = false;
  private readonly side = new T.Vector3();
  private readonly tail = { value: new T.Vector3() };
  private readonly axis = { value: new T.Vector3(0, 0, 1) };
  private readonly across = { value: new T.Vector3(1, 0, 0) };
  private readonly bend = { value: new T.Vector3() };
  private readonly trail = new T.Vector3(0, 0, 1);
  private readonly snow = { value: new T.Vector4() };
  /** Time, thrust, seconds since ignition, calm. */
  private readonly burn = { value: new T.Vector4(0, 0, 9, 0) };

  constructor(tier: Tier) {
    const parts: number[] = [GLOW, 0, 0, 0, RING, 0, 0, 0];
    const rng = mulberry32(777);
    for (let layer = 0; layer < 3; layer++) for (const side of [-1, 1]) parts.push(PLUME, side, layer, rng());
    for (const side of [-1, 1]) parts.push(FLARE, side, 0, rng());
    for (let i = 0; i < EMBERS[tier]; i++) parts.push(EMBER, i % 2 ? 1 : -1, rng(), rng());
    const geo = quads();
    geo.setAttribute('part', new T.InstancedBufferAttribute(new Float32Array(parts), 4));
    geo.instanceCount = parts.length / 4;
    const material = new T.ShaderMaterial({
      uniforms: {
        noise: { value: turbulence() },
        tail: this.tail,
        axis: this.axis,
        across: this.across,
        bend: this.bend,
        snow: this.snow,
        burn: this.burn
      },
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      side: T.DoubleSide,
      vertexShader: `
        attribute vec4 part; // kind, side, layer or seed, seed
        uniform vec3 tail, axis, across, bend;
        uniform vec4 snow; // height under the flames, gradient, clearance
        uniform vec4 burn;
        varying vec2 at;
        varying vec4 kind;
        varying float strength;
        float jitter(float n) { return fract(sin(n*91.7)*4375.5); }
        void main() {
          at = position.xy;
          kind = part;
          float thrust = burn.y;
          float kick = exp(-burn.z*7.)*(1.-burn.w);
          strength = thrust;
          vec3 mount = tail + across*part.y*.145;
          vec3 way = normalize(axis + across*part.y*.07);
          vec4 view;
          if (part.x < 1.5) {
            // Light and shock wave, both flat on the slope.
            vec2 reach = part.x < .5 ? vec2(1.5,2.)*(.7+.3*thrust+.5*kick) : vec2(.3+burn.z*7.5);
            vec3 middle = part.x < .5 ? tail+axis*.85 : tail;
            vec2 flat_ = normalize(axis.xz);
            vec2 q = vec2(flat_.y,-flat_.x)*position.x*reach.x + flat_*position.y*reach.y;
            vec3 p = vec3(middle.x+q.x,0.,middle.z+q.y);
            vec2 from = p.xz-tail.xz;
            p.y = snow.x + from.x*snow.y - from.y*snow.z + .045;
            // Same place on screen but nearer, clear of ripples in the snow.
            view = viewMatrix * vec4(p,1.);
            view.xyz *= .95;
            if (part.x > .5) strength = (1.-smoothstep(.0,.26,burn.z))*(1.-burn.w)*thrust;
          } else if (part.x < 2.5) {
            float core = step(1.5,part.z);
            float size = part.z < .5 ? 1. : part.z < 1.5 ? .76 : .55;
            float flutter = 1.+(1.-burn.w)*(.09*sin(burn.x*47.+part.w*30.)+.07*sin(burn.x*83.+part.w*50.));
            float reach = (2.35*size*flutter+kick*1.2)*(.25+.75*thrust)*mix(1.,.62,burn.w);
            float along = position.y*.5+.5;
            vec3 spine = mount + way*along*reach + bend*along*along*reach;
            vec3 heading = normalize(way + bend*2.*along);
            vec4 v = viewMatrix * vec4(spine,1.);
            // Turn the tongue about its own axis to face the eye.
            vec3 h = mat3(viewMatrix) * heading;
            vec3 wide = normalize(cross(h,normalize(v.xyz)));
            float girth = (core > .5 ? .065 : .245*(.7+.3*size))*(1.+.5*kick)*(.5+.5*thrust);
            view = v + vec4(wide*position.x*girth,0.);
          } else if (part.x < 3.5) {
            view = viewMatrix * vec4(mount+way*.05,1.);
            view.xy += position.xy*(.12+.26*kick+.02*sin(burn.x*61.+part.w*9.))*(.4+.6*thrust);
            view.z += .04;
          } else {
            float rate = 1.7+1.9*part.z;
            float n = burn.x*rate+part.w*17.;
            float age = fract(n);
            float roll = floor(n)*.37+part.w*7.;
            vec3 spread = vec3(jitter(roll)-.5,jitter(roll+1.)*.8-.12,jitter(roll+2.)-.5);
            float pace = 4.+5.*jitter(roll+3.)+6.*kick;
            float s = age/rate;
            vec3 swirl = .1*age*vec3(sin(n*13.),cos(n*11.),sin(n*9.));
            vec3 p = mount + way*(.25+pace*s) + (spread*2.6+vec3(0.,.8,0.))*s + swirl - vec3(0.,2.6*s*s,0.);
            view = viewMatrix * vec4(p,1.);
            vec3 along = mat3(viewMatrix) * (way*pace+spread*2.6);
            float speed = length(along.xy);
            vec2 dir = speed > .01 ? along.xy/speed : vec2(1.,0.);
            float width = .008+.012*part.z;
            view.xy += dir*position.x*(width+speed*.006) + vec2(-dir.y,dir.x)*position.y*width;
            strength = thrust*(1.-age*age)*(1.-burn.w);
          }
          // Never flare up in front of the lens.
          strength *= smoothstep(.5,1.5,-view.z);
          gl_Position = strength > .001 ? projectionMatrix * view : vec4(2.,2.,2.,1.);
        }`,
      fragmentShader: `
        uniform sampler2D noise;
        uniform vec4 burn;
        varying vec2 at;
        varying vec4 kind;
        varying float strength;
        vec3 ramp(float h) {
          vec3 c = mix(vec3(.42,.03,.005),vec3(1.5,.24,.012),smoothstep(.0,.3,h));
          c = mix(c,vec3(2.3,.85,.07),smoothstep(.3,.7,h));
          return mix(c,vec3(3.4,2.5,1.1),smoothstep(.72,1.,h));
        }
        void main() {
          vec3 color;
          float alpha, cover;
          float r = length(at);
          float calm = 1.-burn.w;
          if (kind.x < .5) {
            float n = texture2D(noise,at*.35+vec2(0.,-burn.x*1.4*calm)).r;
            float fall = max(0.,1.-r);
            alpha = strength*fall*fall*(1.05+(n-.5)*1.3*calm);
            color = mix(vec3(1.5,.34,.05),vec3(2.1,.8,.2),smoothstep(.3,1.,fall));
            cover = .92;
          } else if (kind.x < 1.5) {
            alpha = strength*.34*smoothstep(.2,.8,r)*(1.-smoothstep(.72,1.,r));
            color = vec3(2.4,1.1,.4);
            cover = .5;
          } else if (kind.x < 2.5) {
            float s = at.y*.5+.5, q = at.x;
            float t = burn.x*mix(.45,1.,calm);
            vec2 flow = vec2(q*.3+kind.w*3.7,s*.62-t*2.7);
            float n1 = texture2D(noise,flow).r-.5;
            float n2 = texture2D(noise,vec2(q*.62-kind.w*5.,s*1.3-t*4.3)).g-.5;
            n1 *= mix(.3,1.,calm);
            n2 *= mix(.4,1.,calm);
            if (kind.z < 1.5) {
              q += (n1*1.5+n2*.5)*s*1.15;
              // Pinched at the nozzle, swelling, then torn into tongues.
              float w = mix(.3,.86,smoothstep(0.,.28,s))*(1.-.62*smoothstep(.45,1.,s));
              float body = 1.-abs(q)/w;
              float heat = clamp(body*1.35+n2*.9*s,0.,1.)*(1.-s*s*.8) - smoothstep(.4,1.,s)*(.26+n1*1.2);
              heat *= kind.z < .5 ? .8 : 1.12;
              alpha = strength*smoothstep(.0,.34,heat)*(1.-smoothstep(.86,1.,abs(at.x)))*(1.-smoothstep(.9,1.,s));
              color = ramp(clamp(heat*.92+.12*(1.-s)-.06,0.,1.));
              cover = .88;
            } else {
              // Supersonic exhaust: a blue-white blade with shock diamonds.
              float w = mix(.8,.34,s);
              float body = max(0.,1.-abs(q+n2*.5*s)/w);
              float beat = .72+.28*cos(s*31.-1.2)*(1.-s);
              alpha = strength*pow(body,1.3)*beat*(1.-smoothstep(.42,1.,s+n1*.5*s));
              color = mix(vec3(1.05,2.1,4.4),vec3(3.6,2.8,1.5),smoothstep(.12,.6,s));
              cover = .62;
            }
          } else if (kind.x < 3.5) {
            float fall = max(0.,1.-r);
            alpha = strength*fall*fall*1.15;
            color = mix(vec3(.5,.7,1.9),vec3(2.2,3.2,5.4),smoothstep(.25,.7,fall));
            cover = .3;
          } else {
            alpha = strength*(1.-smoothstep(.3,1.,r));
            color = mix(vec3(2.6,.5,.05),vec3(4.,2.2,.7),strength);
            cover = .85;
          }
          alpha = min(1.,alpha);
          if (alpha < .004) discard;
          gl_FragColor = vec4(color,alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor.rgb *= alpha;
          gl_FragColor.a *= cover;
        }`
    });
    material.forceSinglePass = true;
    this.fire = new T.Mesh(geo, material);
    this.fire.frustumCulled = false;
    this.fire.renderOrder = 4;
  }

  reset() {
    this.level = 0;
    this.lit = false;
    this.fire.visible = false;
  }

  /** Call once the rider is posed and before the spray, which the flames heat. */
  update(run: SummitRun, board: T.Object3D, dt: number, reduced: boolean) {
    const p = run.player;
    const on = run.boosting && !p.finish;
    const burn = this.burn.value;
    air.ignition = 0;
    if (on && !this.lit) {
      if (this.level < 0.2) burn.z = 0;
      if (!reduced) air.ignition = 1;
    } else burn.z += dt;
    this.lit = on;
    // A fall may swallow them for a moment. There is nothing to steer.
    air.rider.value.set(board.position.x, board.position.y + 0.95, board.position.z, p.stun ? 0.35 : 1);
    // Light almost at once. Cut off quickly, with one last lick of flame.
    this.level = clamp(this.level + dt * (on ? 14 : -5.5), 0, 1);
    burn.x += dt;
    burn.y = this.level * (reduced ? 0.7 : 1);
    burn.w = reduced ? 1 : 0;
    // Drawn cold until the clock starts, so the first ignition has its
    // shader compiled already.
    this.fire.visible = board.visible && (this.level > 0 || !burn.x);
    const face = p.switch ? -1 : 1;
    const tail = this.tail.value.set(0, 0.05, 0.74 * face).applyQuaternion(board.quaternion).add(board.position);
    // Half with the board and half with the way it is really travelling, so
    // the fire streams behind a rider who is drifting at an angle.
    const slope = (height(p.x, p.d + 0.8) - height(p.x, p.d - 0.8)) / 1.6;
    this.side.set(-p.vx, -slope * p.speed, p.speed).normalize();
    const axis = this.axis.value.set(0, 0, face).applyQuaternion(board.quaternion).add(this.side);
    axis.y += 0.12;
    axis.normalize();
    this.across.value.set(1, 0, 0).applyQuaternion(board.quaternion);
    // The far end of the flame still points where the tail was a moment ago.
    if (this.level <= 0) this.trail.copy(axis);
    else this.trail.lerp(axis, 1 - Math.exp(-dt * 9)).normalize();
    this.bend.value.copy(this.trail).sub(axis).multiplyScalar(reduced ? 0.3 : 0.9);
    this.bend.value.y += 0.1;
    const { x, z } = tail;
    this.snow.value.set(
      height(x, -z),
      (height(x + 0.4, -z) - height(x - 0.4, -z)) / 0.8,
      (height(x, 0.6 - z) - height(x, -0.6 - z)) / 1.2,
      0
    );
    this.side.copy(tail).addScaledVector(axis, 0.7);
    air.heat.value.set(this.side.x, this.side.y, this.side.z, board.visible ? burn.y : 0);
  }
}
