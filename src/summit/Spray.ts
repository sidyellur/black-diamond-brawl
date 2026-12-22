import * as T from 'three';
import { mulberry32 } from '../track/prng';
import { clamp, smooth } from './course';
import { SLAM_PROGRESS } from './Contact';
import { lightUniforms } from './Light';
import { air, discs, EyeSpeed, snowSprites } from './Particles';
import type { Tier } from './Quality';
import type { Racer } from './run';

const CAPACITY = 1600;
const LIMIT: Record<Tier, number> = { low: 576, medium: 900, high: 1600 };

// Loose snow separates by weight. Clumps fly like stones, the sheet of
// grains curls over and falls, and dust hangs until the wind takes it.
const CLUMP = 0,
  SHEET = 1,
  DUST = 2;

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

const motion = `
  attribute vec4 origin; // position, packed gradient of the snow below
  attribute vec4 velocity; // and the launch height above that snow
  attribute vec4 detail; // birth, lifetime, width, kind + seed
  uniform float clock;
  uniform vec3 wind;
  float kind, seed, age, t, clearance;
  vec2 gradient;
  vec3 flow;
  vec3 travelled() {
    kind = floor(detail.w);
    seed = fract(detail.w);
    age = clock - detail.x;
    t = age / detail.y;
    float tilt = floor(origin.w);
    gradient = vec2(fract(origin.w)*4.-2., tilt*.001-2.);
    float drag = kind < .5 ? .55 : kind < 1.5 ? 2. : 3.1;
    float weight = kind < .5 ? 9.81 : kind < 1.5 ? 6.6 : .75;
    float grip = kind < .5 ? 0. : kind < 1.5 ? .45 : 1.;
    float fade = exp(-drag*age);
    float reach = (1.-fade)/drag;
    vec3 gust = wind*grip;
    gust.y = dot(gradient, gust.xz*vec2(1.,-1.));
    // Eddies pull the lighter snow apart instead of letting it drift as one.
    float swirl = grip*age*.34;
    vec3 eddy = swirl*vec3(sin(seed*61.+age*3.1),.45*sin(seed*97.+age*2.3),cos(seed*43.+age*2.7));
    flow = velocity.xyz*fade + gust*(1.-fade);
    flow.y -= weight*reach;
    vec3 p = origin.xyz + velocity.xyz*reach + gust*(age-reach) + eddy;
    float fall = weight*(age-reach)/drag;
    p.y -= fall;
    float rise = velocity.y - dot(gradient, velocity.xz*vec2(1.,-1.));
    clearance = velocity.w + rise*reach - fall + eddy.y;
    return p;
  }
  float width() {
    return detail.z * (kind < .5 ? 1. : kind < 1.5 ? .43+.88*sqrt(t) : .36+1.13*sqrt(t));
  }`;

// One batch for all five boards. Integrate from launch time in the vertex
// shader so a low frame rate doesn't bunch the spray into discrete puffs.
export class Spray {
  private random = mulberry32(89);
  private readonly origin = new T.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(T.DynamicDrawUsage);
  private readonly velocity = new T.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(T.DynamicDrawUsage);
  private readonly detail = new T.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(T.DynamicDrawUsage);
  private readonly geometry = discs();
  private readonly time = { value: 0 };
  private readonly pixels = { value: 540 };
  private readonly eye = new EyeSpeed();
  private readonly eyeSpeed = { value: this.eye.value };
  private sampled = 0;
  private limit = CAPACITY;
  private slot = 0;
  private uploaded = 0;
  private until = -1;
  private readonly stun = new Float32Array(5);
  private readonly slide = new Float32Array(5);
  // The plane under the racer being emitted, and when this frame ends.
  private slope = 0;
  private bank = 0;
  private now = 0;
  readonly cloud: T.Mesh;
  private readonly shadow: T.Mesh;

  constructor() {
    const geo = this.geometry;
    geo.setAttribute('origin', this.origin);
    geo.setAttribute('velocity', this.velocity);
    geo.setAttribute('detail', this.detail);
    geo.instanceCount = 0;
    const sheet = { value: snowSprites() };
    const material = new T.ShaderMaterial({
      uniforms: {
        ...T.UniformsUtils.clone(T.UniformsLib.fog),
        sheet,
        clock: this.time,
        pixels: this.pixels,
        eyeSpeed: this.eyeSpeed,
        wind: air.wind,
        heat: air.heat,
        rider: air.rider,
        sunDirection: lightUniforms.sunDirection,
        sunColor: lightUniforms.sunColor,
        skyColor: lightUniforms.skyColor,
        snowShadow: lightUniforms.snowShadow
      },
      fog: true,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        ${motion}
        uniform float pixels;
        uniform vec3 eyeSpeed, sunDirection;
        uniform vec4 heat, rider;
        varying vec2 at;
        varying vec4 look; // kind, opacity, age, seed
        varying vec3 sun; // in the frame of the sprite
        varying float ground, forward, warmth, height;
        #include <fog_pars_vertex>
        void main() {
          vec3 p = travelled();
          at = position.xy;
          look = vec4(kind,0.,t,seed);
          sun = vec3(0.);
          ground = forward = warmth = 0.;
          // Sunlight reaches the crest of the plume before its root.
          height = smoothstep(0.,.75,clearance);
          vec4 mvPosition = viewMatrix * vec4(p,1.);
          if (t >= 1. || age < 0. || mvPosition.z > -.3) {
            gl_Position = vec4(2.,2.,2.,1.);
            return;
          }
          float w = width();
          float scale = .5*pixels*projectionMatrix[1][1] / -mvPosition.z;
          float minimum = max(1., 1.5/(w*scale));
          // Point the sprite along its path as the rider sees it. Grains
          // stream away from the edge and clumps blur into short streaks.
          vec3 path = mat3(viewMatrix) * (flow - eyeSpeed*(kind < .5 ? .9 : .8));
          float pace = length(path.xy);
          float turn = seed*6.283 + (seed-.5)*age*(kind < .5 ? 22. : 1.4);
          vec2 axis = vec2(cos(turn),sin(turn));
          if (kind < 1.5 && pace > .4) axis = path.xy/pace;
          float stretch = kind < .5 ? 1.+min(3.2,pace*.011/w) : kind < 1.5 ? 1.25+min(1.1,pace*.11) : 1.;
          vec2 local = position.xy*vec2(stretch,1.)*w*.5*minimum;
          vec2 corner = axis*local.x + vec2(-axis.y,axis.x)*local.y;
          vec3 world = vec3(corner,0.) * mat3(viewMatrix);
          ground = (clearance + world.y - dot(gradient,world.xz*vec2(1.,-1.))) / (w*(kind < .5 ? .5 : .55));
          vec3 light = mat3(viewMatrix) * sunDirection;
          sun = vec3(dot(light.xy,axis),dot(light.xy,vec2(-axis.y,axis.x)),light.z);
          float near = -mvPosition.z;
          mvPosition.xy += corner;
          forward = max(0.,dot(normalize(mvPosition.xyz),light));
          gl_Position = projectionMatrix * mvPosition;
          float opacity = kind < .5 ? .95*(1.-smoothstep(.7,1.,t)) :
            kind < 1.5 ? .72*(1.-smoothstep(.35,1.,t)) :
            .36*smoothstep(0.,.3,t)*(1.-smoothstep(.25,1.,t));
          // Dissolve before the lens, and thin out over the line ahead.
          opacity *= smoothstep(.8+w*.6,2.1+w*1.5,near) / (minimum*minimum);
          vec2 screen = gl_Position.xy/gl_Position.w;
          float line = (1.-smoothstep(.1,.42,abs(screen.x)))*smoothstep(4.5,10.,near)*smoothstep(-.5,-.2,screen.y);
          look.y = opacity*(1.-.68*line*step(.5,kind));
          // Keep the sightline to the player open whoever threw the snow.
          vec3 sight = rider.xyz-cameraPosition;
          float beside = clamp(dot(p-cameraPosition,sight)/dot(sight,sight),0.,1.);
          float off = length(p-cameraPosition-sight*beside);
          look.y *= mix(1.-.84*rider.w,1.,smoothstep(.3+w*.25,.75+w*.55,off));
          if (look.y < .035) {
            gl_Position = vec4(2.,2.,2.,1.);
            return;
          }
          vec3 toward = p-heat.xyz;
          warmth = heat.w*exp(-dot(toward,toward)*1.5);
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform sampler2D sheet;
        uniform vec3 sunColor, skyColor, snowShadow;
        varying vec2 at;
        varying vec4 look;
        varying vec3 sun;
        varying float ground, forward, warmth, height;
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          vec2 uv = vec2(at.x, look.w > .5 ? at.y : -at.y)*.5+.5;
          vec2 light = vec2(sun.x, look.w > .5 ? sun.y : -sun.y);
          vec4 s = texture2D(sheet,uv);
          float body = look.x < 1.5 ? max(s.b,s.r*.62) : mix(s.r,s.g,smoothstep(0.,.65,look.z));
          // Old clouds tear open from the thin places inwards.
          float tear = .04+look.z*(look.x < 1.5 ? .3 : .2);
          float cover = look.x < .5 ? s.a : smoothstep(tear,tear+(look.x < 1.5 ? .4 : .7),body);
          float alpha = look.y*cover*smoothstep(0.,1.,ground);
          if (alpha < .008) discard;
          float lit;
          if (look.x < .5) {
            vec3 n = vec3(at,sqrt(max(0.,1.-dot(at,at))));
            lit = clamp(.42+.62*dot(n,sun)+(s.b-.4)*.3,0.,1.);
          } else {
            // Look a little way towards the sun through the same cloud.
            // Dense snow in between leaves this side blue.
            vec4 q = texture2D(sheet,uv+light*.11);
            float between = look.x < 1.5 ? mix(q.r,q.b,.45) : mix(q.r,q.g,.4*look.z);
            lit = exp(-between*1.9)*(.84+.3*dot(vec3(at,.3),sun));
            lit = clamp(lit*(.72+.5*height)+.16*height,0.,1.);
            if (look.x > 1.5) lit = mix(.42,1.,lit);
          }
          // Forward scattering makes thin powder blaze against the sun.
          float glow = 1.+1.1*forward*forward*forward*(1.-cover*.6);
          vec3 color = mix(snowShadow*.98, (sunColor*.95+skyColor*.72)*glow, lit);
          color = mix(color, vec3(2.5,1.15,.34)*(.55+.6*lit), min(.85,warmth));
          gl_FragColor = vec4(color,alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`
    });
    this.cloud = new T.Mesh(geo, material);
    this.cloud.frustumCulled = false;
    this.cloud.renderOrder = 3;
    this.cloud.onBeforeRender = (_renderer, _scene, camera) => {
      this.eye.sample(camera.position, this.time.value - this.sampled);
      this.sampled = this.time.value;
    };

    // Lay the same cloud on the surface along the light. Snow in the air
    // reads as standing above the slope only once it shades the slope.
    this.shadow = new T.Mesh(
      geo,
      new T.ShaderMaterial({
        uniforms: {
          sheet,
          clock: this.time,
          wind: air.wind,
          sunDirection: lightUniforms.sunDirection,
          snowShadow: lightUniforms.snowShadow
        },
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
        vertexShader: `
          ${motion}
          uniform vec3 sunDirection;
          varying vec2 at;
          varying float opacity;
          void main() {
            vec3 p = travelled();
            at = position.xy*.5+.5;
            opacity = 0.;
            // Half of the soft pieces carry the shadow of all of them.
            if (t >= 1. || age < 0. || kind < .5 || fract(seed*7.) > .4) {
              gl_Position = vec4(2.,2.,2.,1.);
              return;
            }
            float h = max(0.,clearance);
            vec2 away = -sunDirection.xz/sunDirection.y*h + position.xy*width()*.78;
            p += vec3(away.x, .035-clearance+dot(gradient,away*vec2(1.,-1.)), away.y);
            vec4 view = viewMatrix * vec4(p,1.);
            // Towards the eye, so ripples in the real surface stay below it.
            view.xyz *= .985;
            opacity = (kind < 1.5 ? .5 : .3)*smoothstep(0.,.08,t)*(1.-smoothstep(.3,1.,t))
              * (1.-smoothstep(18.,34.,-view.z)) / (1.+h*.7);
            gl_Position = opacity < .02 ? vec4(2.,2.,2.,1.) : projectionMatrix * view;
          }`,
        fragmentShader: `
          uniform sampler2D sheet;
          uniform vec3 snowShadow;
          varying vec2 at;
          varying float opacity;
          void main() {
            float alpha = opacity*smoothstep(.05,.8,texture2D(sheet,at).r);
            if (alpha < .004) discard;
            gl_FragColor = vec4(snowShadow*.95,alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`
      })
    );
    this.shadow.frustumCulled = false;
    this.shadow.renderOrder = 2;
    this.cloud.add(this.shadow);
  }

  reset() {
    this.slot = this.uploaded = this.time.value = this.sampled = 0;
    this.until = -1;
    this.random = mulberry32(89);
    this.stun.fill(0);
    this.slide.fill(0);
    this.eye.reset();
    air.slough.left = 0;
    this.geometry.instanceCount = 0;
  }

  /** Launch one piece from a point on the local plane. Coordinates are
   * offsets from the rider, and lift is measured away from the slope. */
  private throw(
    r: Racer, kind: number, dx: number, dz: number, above: number,
    vx: number, lift: number, vz: number, width: number, life: number, late: number
  ) {
    this.push(kind, r.x + dx, r.y + above - this.slope * dz + this.bank * dx, dz - r.d, above, vx, lift, vz, width, life, late);
  }

  private push(
    kind: number, x: number, y: number, z: number, above: number,
    vx: number, lift: number, vz: number, width: number, life: number, late: number
  ) {
    const n = this.slot++ % this.limit;
    // Inherit the tangent velocity on a banked corner.
    this.origin.setXYZW(
      n, x, y, z,
      Math.round(clamp(this.slope + 2, 0, 4) * 1000) + clamp((this.bank + 2) / 4, 0, 0.999)
    );
    this.velocity.setXYZW(n, vx, lift - this.slope * vz + this.bank * vx, vz, above);
    const birth = this.now - late;
    this.detail.setXYZW(n, birth, life, width, kind + this.random() * 0.998);
    this.until = Math.max(this.until, birth + life);
  }

  /** Snow thrown out in every direction by a hard contact. The ring keeps
   * moving with the rider for a moment, so it opens around them. */
  private burst(r: Racer, downhill: number, power: number, plume: number, count: number) {
    const rng = this.random;
    for (let j = 0; j < count; j++) {
      const a = ((j + rng()) / count) * Math.PI * 2;
      const u = rng(),
        pick = rng();
      const kind = pick < 0.27 ? CLUMP : pick < 0.8 ? SHEET : DUST;
      const out = (1.6 + 3.6 * u) * power * (kind === DUST ? 0.75 : 1) * (1 - 0.35 * plume);
      // A ring stays low and wide. A body digging in throws snow upward.
      const lift = (0.6 + (1.3 + 1.5 * plume) * u + (0.5 + 2.4 * plume) * rng()) * power + 0.3;
      const carry = (kind === DUST ? 0.6 : 0.72) + 0.24 * rng();
      const from = 0.18 + 0.32 * rng();
      const ox = Math.cos(a),
        oz = Math.sin(a);
      const width =
        kind === CLUMP ? 0.016 + 0.062 * rng() ** 3 * (1 + plume * 0.5) :
        kind === SHEET ? (0.2 + 0.24 * rng()) * (0.7 + 0.45 * power) :
        (0.5 + 0.5 * rng()) * (0.7 + 0.4 * power);
      const life = kind === CLUMP ? 0.5 + 0.45 * rng() : kind === SHEET ? 0.42 + 0.42 * rng() : 0.9 + 0.9 * rng();
      this.throw(r, kind, ox * from, oz * from * 1.5, 0.05 + 0.12 * rng(),
        r.vx * carry + ox * out, lift, -downhill * carry + oz * out, width, life, rng() * 0.02);
    }
  }

  emit(r: Racer, dt: number, slope: number, bank: number, patch: SnowContact, landing: number, proximity: number) {
    if (!this.slot) {
      // The view picks its tier after building the tracks.
      this.limit = LIMIT[air.tier];
      this.shadow.visible = air.tier !== 'low';
    }
    const rng = this.random;
    const { sin, cos, downhill, slip, scrape, hip } = patch;
    const drag = Math.abs(hip);
    const loose = Number(r.powder);
    const press = r.butter.press;
    const share = (this.limit / CAPACITY) * proximity;
    this.slope = slope;
    this.bank = bank;
    this.now = this.time.value + dt;

    // A stun that wasn't there last frame is the blow itself. A caught
    // rider meets the snow a little later, and that is the big one.
    const c = r.contact;
    const struck = r.stun > this.stun[r.id] + 0.04;
    const slammed = c.knockdown && this.slide[r.id] < SLAM_PROGRESS && c.progress >= SLAM_PROGRESS;
    this.stun[r.id] = r.stun;
    this.slide[r.id] = c.progress;
    if (slammed) this.burst(r, downhill, 1.15, 1, Math.round(210 * share));
    else if (struck) {
      const wreck = !c.knockdown && !c.progress && !c.quiet;
      this.burst(r, downhill, wreck ? 1.2 : 0.6, wreck ? 1 : 0.35, Math.round((wreck ? 230 : 60) * share));
    }
    if (landing > 0.12) this.burst(r, downhill, 0.45 + 0.75 * landing, 0, Math.round((40 + 170 * landing) * share));
    const heat = r.id ? 0 : air.heat.value.w;
    if (!r.id && air.ignition) this.burst(r, downhill, 0.9, 0.3, Math.round(90 * share * air.ignition));

    const cut = Math.max(Math.abs(r.edge), 0.35 * press);
    // A check alone cannot throw snow. Material comes off the slipping
    // edge and from the body ploughing through the surface, per metre.
    const pressure = clamp(Math.max(cut, scrape) + 0.38 * loose + 0.44 * drag + 0.32 * heat, 0, 1.4);
    const speed = clamp(r.speed / 21, 0, 1.3);
    const rate = speed * (26 + 980 * pressure ** 1.5 + 160 * loose) * (r.id ? 0.24 + 0.3 * Math.max(scrape, drag) : 1);
    const count = Math.floor(share * dt * rate + rng());
    if (count) {
      const norm = 1 / Math.max(0.1, Math.hypot(downhill, r.vx));
      const side = Math.sign(scrape > cut ? slip : press ? sin : -r.edge);
      const focus = Math.max(cut, scrape) * (1 - 0.35 * loose);
      const energy = speed * Math.min(1.15, pressure + 0.2 * heat);
      const vertical = (1 - 0.39 * press - 0.28 * drag) * (1 + 0.25 * loose);
      const scale = 0.55 + 0.5 * Math.min(1, energy);
      const dust = 0.1 + 0.1 * scrape + 0.13 * loose + 0.1 * drag;
      for (let j = 0; j < count; j++) {
        const late = ((j + rng()) / count) * dt;
        const pick = rng();
        const kind = pick < dust ? DUST : pick < dust + 0.24 ? CLUMP : SHEET;
        const body = drag > 0 && rng() < 0.5 * drag;
        const dir = !body && side && rng() < 0.12 + focus ? side : rng() < 0.5 ? -1 : 1;
        // Scraping broadside moves the contact line from the tail to
        // the entire edge. A weighted tail press keeps a single pivot.
        const span = scrape * (1 - press);
        const back = body
          ? (rng() - 0.5) * 0.45
          : 0.1 + 0.43 * press - 0.65 * span + rng() * (0.56 - 0.45 * press + 0.64 * span);
        const across = body ? hip * (0.42 + rng() * 0.43) : dir * (0.1 + rng() * 0.05);
        // The fastest snow leaves highest. Sharing one roll between both
        // axes is what holds the grains together as a sheet, and the edge
        // chattering over the surface breaks that sheet into ribs.
        const launch = rng() ** 0.8;
        const tb = this.now - late;
        const chatter = 0.82 + 0.17 * Math.sin(tb * 39 + r.id) + 0.13 * Math.sin(tb * 91 + r.id * 2);
        const force = energy * chatter * (kind === DUST ? 0.6 : 1);
        const lateral = dir * (0.35 * speed + (1.5 + launch * 4.3) * force) * (body ? 0.55 : 1);
        const lift = 0.25 * speed + (1.3 + launch * 5 + rng() * (kind === CLUMP ? 1.2 : 0.35)) * force * vertical;
        const carry = body ? 0.4 + rng() * 0.3 :
          kind === DUST ? 0.45 + rng() * 0.3 : 0.78 - 0.16 * loose + rng() * 0.2;
        const vz = -downhill * carry + lateral * r.vx * norm;
        const vx = r.vx * carry + lateral * downhill * norm;
        const dx = sin * back + cos * across - r.vx * late;
        const dz = cos * back - sin * across + downhill * late;
        const width =
          kind === CLUMP ? (0.012 + rng() ** 3 * 0.05) * scale :
          kind === SHEET ? (0.17 + rng() * 0.24) * scale * (1 + 0.15 * loose) :
          (0.42 + rng() * 0.5) * scale * (1 + 0.2 * loose);
        const life = kind === CLUMP ? 0.45 + 0.4 * rng() : kind === SHEET ? 0.36 + 0.42 * rng() : 0.8 + 0.9 * rng();
        this.throw(r, kind, dx, dz, 0.04, vx, lift, vz, width, life, late);
      }
    }

    // The rockets melt a trench. Steam boils out behind the flames.
    if (heat > 0.05) {
      for (let n = Math.floor(170 * heat * share * dt + rng()); n > 0; n--) {
        const late = rng() * dt;
        const back = 1 + rng() * 0.9;
        const spread = (rng() - 0.5) * 0.5;
        const carry = 0.62 + 0.25 * rng();
        this.throw(r, DUST, sin * back + cos * spread - r.vx * late, cos * back - sin * spread + downhill * late, 0.1,
          r.vx * carry + spread * 3.4, 0.8 + rng() * 1.3, -downhill * carry, 0.42 + 0.45 * rng(), 0.55 + 0.5 * rng(), late);
      }
    }
  }

  /** A branch unloads: a veil of dust with a few heavy clods inside. */
  private shed(dt: number) {
    const s = air.slough;
    if (s.left <= 0) return;
    s.left -= dt;
    this.slope = this.bank = 0;
    this.now = this.time.value + dt;
    const rng = this.random;
    for (let n = Math.floor((190 * dt * this.limit) / CAPACITY + rng()); n > 0; n--) {
      const a = rng() * Math.PI,
        out = 1.5 + rng() * 0.9,
        above = 2 + rng() * 3;
      const pick = rng();
      const kind = pick < 0.2 ? CLUMP : pick < 0.82 ? SHEET : DUST;
      this.push(kind, s.x + Math.cos(a) * out, s.y + above, s.z + Math.sin(a) * out, above,
        (rng() - 0.5) * 0.5, -0.4 - rng(), (rng() - 0.5) * 0.5,
        kind === CLUMP ? 0.04 + 0.08 * rng() : 0.6 + 0.6 * rng(), kind === DUST ? 1.6 + rng() : 1 + 0.6 * rng(), rng() * dt);
    }
  }

  private upload(buffer: T.BufferAttribute, start: number, count: number) {
    const first = Math.min(count, this.limit - start);
    const n = buffer.itemSize;
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(start * n, first * n);
    if (count > first) buffer.addUpdateRange(0, (count - first) * n);
    buffer.needsUpdate = true;
  }

  advance(dt: number, px: number, reduced: boolean) {
    if (!reduced) this.shed(dt);
    this.time.value += dt;
    this.pixels.value = px;
    // An empty draw before the first turn compiles the shaders early.
    this.cloud.visible = !reduced && (this.time.value < this.until || !this.slot);
    // The shader advances old flakes. Only newly emitted slots need to
    // cross the CPU/GPU boundary, including a wrap at the end of the ring.
    if (this.cloud.visible && this.slot > this.uploaded) {
      const start = this.uploaded % this.limit;
      const count = Math.min(this.limit, this.slot - this.uploaded);
      this.upload(this.origin, start, count);
      this.upload(this.velocity, start, count);
      this.upload(this.detail, start, count);
      this.geometry.instanceCount = Math.min(this.limit, this.slot);
      this.uploaded = this.slot;
    }
  }
}
