import * as T from 'three';
import { Boarder } from './Boarder';
import { boardYaw } from './BoardLine';
import { Forest } from './Forest';
import { Horizon } from './Horizon';
import { Snow } from './Snow';
import { Rails } from './Rails';
import { Landmarks } from './Landmarks';
import { flightPitch } from './Flight';
import { windup } from './Rivals';
import { Tracks } from './Tracks';
import { Airborne } from './Airborne';
import { BoostFx } from './BoostFx';
import { RenderScale } from './RenderScale';
import { CameraRig } from './CameraRig';
import { pickTier, type Tier } from './Quality';
import { blow, SHADOW_DEPTH } from './Atmosphere';
import { PostFx } from './PostFx';
import {
  AMBIENT_INTENSITY, BOUNCE_COLOR, EXPOSURE, FOG_COLOR, FOG_FAR, FOG_NEAR, lightUniforms,
  SKY_COLOR, skyEnvironment, SUN_COLOR, SUN_DIRECTION, SUN_INTENSITY
} from './Light';
import { center, height, LENGTH, lips, smooth } from './course';
import type { SummitRun, Racer } from './run';
import { getCareer } from '../progression/career';
import { cosmetic } from '../progression/cosmetics';

// Half extents of the shadow map across and along the sun's azimuth. The low
// sun stretches the second one to about twice this length on the snow.
const SHADOW_WIDE = 30, SHADOW_LONG = 22;
const palette = [0xf65417, 0x008476, 0x6535cf, 0x1684eb, 0xffac13];

export class View {
  readonly renderer: T.WebGLRenderer;
  readonly scene = new T.Scene();
  readonly camera = new T.PerspectiveCamera(59, 1, 0.08, 1600);
  readonly hero: T.Group;
  private readonly light = new T.DirectionalLight(SUN_COLOR, SUN_INTENSITY);
  private readonly horizon = new Horizon();
  private readonly snow: Snow;
  private readonly tracks = new Tracks();
  private readonly rails = new Rails();
  private readonly landmarks = new Landmarks();
  private readonly airborne: Airborne;
  private readonly boost: BoostFx;
  private ghost?: Boarder;
  private readonly ghostMaterial = new T.MeshBasicMaterial({
    color: 0x12d9f7,
    transparent: true,
    depthWrite: false
  });
  private readonly forest: Forest;
  private readonly riders: Boarder[];
  private readonly reduced = matchMedia('(prefers-reduced-motion:reduce)').matches;
  private readonly soft: boolean;
  readonly tier: Tier;
  private readonly rig = new CameraRig(this.reduced);
  private readonly scale = new RenderScale();
  private readonly pivot = new T.Vector3();
  private readonly shadowAxes = new T.Matrix4().lookAt(SUN_DIRECTION, new T.Vector3(), new T.Vector3(0, 1, 0));
  private readonly shadowSpace = this.shadowAxes.clone().transpose();
  private post: PostFx | null;

  constructor(canvas: HTMLCanvasElement, run: SummitRun) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' });
    if (!gl) throw Error('WebGL 2 unavailable');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    this.soft = !!ext && /swiftshader|llvmpipe|software/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
    this.tier = pickTier(this.soft);
    this.renderer = new T.WebGLRenderer({ canvas, context: gl, antialias: true });
    // A camera frame is several passes. Count them together.
    this.renderer.info.autoReset = false;
    // Atmosphere.ts supplies the curve: ACES with a light film grade.
    this.renderer.toneMapping = T.CustomToneMapping;
    this.renderer.toneMappingExposure = EXPOSURE;
    this.scene.environment = skyEnvironment(this.renderer);
    // Rendered textures don't survive a lost context. Three's own listener
    // runs first and has rebuilt its state by now.
    canvas.addEventListener('webglcontextrestored', () => {
      this.scene.environment = skyEnvironment(this.renderer);
    });
    this.post = PostFx.create(this.renderer, this.tier, this.reduced);
    this.scene.environmentIntensity = 0.55;
    this.scene.background = FOG_COLOR.clone();
    this.scene.fog = new T.Fog(FOG_COLOR, FOG_NEAR, FOG_FAR);
    this.snow = new Snow(this.tier);
    this.forest = new Forest(height, center, run.hazards, LENGTH, this.tier);
    this.scene.add(
      this.horizon.root,
      this.snow.root,
      this.forest.root,
      this.tracks.root,
      this.rails.root,
      this.landmarks.root
    );
    this.scene.add(new T.HemisphereLight(SKY_COLOR, BOUNCE_COLOR, AMBIENT_INTENSITY), this.light, this.light.target);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = this.tier === 'low' ? T.PCFSoftShadowMap : T.PCFShadowMap;
    this.light.castShadow = true;
    const texels = { low: 768, medium: 1536, high: 2048 }[this.tier];
    this.light.shadow.mapSize.set(texels, Math.round((texels * SHADOW_LONG) / SHADOW_WIDE));
    this.light.shadow.normalBias = 0.035;
    this.light.shadow.bias = -0.00025;
    Object.assign(this.light.shadow.camera, {
      left: -SHADOW_WIDE, right: SHADOW_WIDE, bottom: -SHADOW_LONG, top: SHADOW_LONG, near: 1, far: 1 + SHADOW_DEPTH
    });
    this.light.shadow.camera.updateProjectionMatrix();
    const gear = getCareer().equipped;
    if (gear.jacket !== 'classic-jacket') palette[0] = cosmetic(gear.jacket)?.color ?? palette[0];
    this.riders = palette.map((color, id) => {
      const rider = new Boarder(color, id ? 0x151934 : cosmetic(gear.board)?.color, id !== 0);
      this.scene.add(rider.root);
      return rider;
    });
    this.hero = this.riders[0].root;
    this.airborne = new Airborne(this.tier);
    this.boost = new BoostFx(this.tier);
    this.scene.add(this.airborne.root, this.boost.fire);
    this.resize();
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement;
    if (!w || !h) return;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    const ratio = Math.min(
      window.devicePixelRatio || 1,
      Math.sqrt((this.tier === 'low' ? 680000 : 2180000) / Math.max(1, w * h))
    );
    // setPixelRatio followed by setSize allocates the drawing buffer twice.
    this.renderer.setDrawingBufferSize(w, h, ratio * this.scale.value);
    const { width, height } = this.renderer.domElement;
    this.post?.resize(width, height);
  }
  pace(frameTime: number) {
    if (this.scale.sample(frameTime)) this.resize();
    if (this.post && (this.scale.exhausted || this.post.strength < 1)) this.retireLens(this.post, frameTime);
  }

  // Direct rendering needs its own variant of every shader. Compile them in
  // the background while the lens effects fade, then stay with it: going
  // back and forth on a borderline device would look worse than either.
  private retireLens(post: PostFx, frameTime: number) {
    if (post.strength === 1) void this.renderer.compileAsync(this.scene, this.camera);
    post.strength = Math.max(0, post.strength - frameTime / 2.5);
    if (post.strength) return;
    post.dispose();
    this.post = null;
  }

  // Shift the shadow map by whole texels, so the edges stay put on the snow.
  private aimSun(x: number, y: number, z: number) {
    const { target, position, shadow } = this.light;
    const u = (2 * SHADOW_WIDE) / shadow.mapSize.x, v = (2 * SHADOW_LONG) / shadow.mapSize.y;
    target.position.set(x, y, z).applyMatrix4(this.shadowSpace);
    target.position.x = Math.round(target.position.x / u) * u;
    target.position.y = Math.round(target.position.y / v) * v;
    target.position.applyMatrix4(this.shadowAxes);
    position.copy(target.position).addScaledVector(SUN_DIRECTION, SHADOW_DEPTH / 2);
  }
  reset() {
    this.rig.reset();
    this.scale.reset();
    this.tracks.reset();
    this.airborne.reset();
    this.boost.reset();
  }

  private makeGhost() {
    const ghost = new Boarder(0x22d3ff, 0xf6ffff, true);
    ghost.root.traverse((part) => {
      if (part instanceof T.Mesh) {
        part.castShadow = part.receiveShadow = false;
        part.material = this.ghostMaterial;
      }
    });
    this.scene.add(ghost.root);
    return ghost;
  }
  draw(run: SummitRun, dt: number, wind: number, intro: number, finish: number, replay?: number, ghost?: Racer) {
    const p = run.player,
      d = p.d,
      cam = this.camera;
    const soil = height(p.x, d);
    const orbiting = replay !== undefined;
    lightUniforms.windTime.value = wind;
    blow(this.reduced ? 0 : wind);
    this.snow.update(d, run.passed, orbiting || d >= LENGTH);
    this.rails.update(p, dt, this.reduced);
    this.landmarks.update(d, wind, this.reduced);
    let visibleMask = 0;
    if (this.ghost) this.ghost.root.visible = false;
    for (const r of ghost ? [...run.racers, ghost] : run.racers) {
      const echo = ghost === r;
      if (echo && (r.d < d - 0.7 || r.d > d + 50 || r.finish)) continue;
      const b = echo ? (this.ghost ??= this.makeGhost()) : this.riders[r.id],
        m = b.root;
      // An upright rider in the camera's blind spot can hide the board.
      // A sliding rider passes below it. Keep the full slide visible even
      // when the player cuts back across the rider's line.
      const sliding = r.contact.progress > 0 || r.contact.knockdown;
      m.visible =
        !r.id ||
        (r.d > d - (orbiting || finish ? 60 : 3.45) &&
          r.d < d + 100 &&
          (sliding ||
            (Math.hypot(r.x - p.x, r.d - d, r.y - p.y) > 0.73 &&
              (orbiting || finish > 0 || r.d > d - 0.75 || Math.abs(r.x - p.x) > 0.85 || p.y - r.y > 1.9))));
      if (echo) {
        const gap = Math.hypot(r.x - p.x, r.d - d);
        this.ghostMaterial.opacity = 0.36 * smooth(0.96, 3, gap) * (1 - smooth(35, 50, gap));
        m.visible = this.ghostMaterial.opacity > 0.02;
      }
      if (!m.visible) continue;
      if (!echo) visibleMask |= 1 << r.id;
      const edge = r.edge,
        air = smooth(0, 0.7, r.clearance);
      const face = r.switch ? -1 : 1;
      const spin = this.reduced ? 0 : -r.spin * Math.PI * 2;
      const localEdge = edge * face * Math.cos(r.butter.turn * Math.PI + spin);
      const yaw = boardYaw(r, this.reduced) + (r.switch ? Math.PI : 0) + spin;
      const angle = Math.atan(
        (height(r.x - Math.sin(yaw) * 0.67, r.d + 0.67 * Math.cos(yaw)) -
          height(r.x + Math.sin(yaw) * 0.67, r.d - 0.67 * Math.cos(yaw))) /
          1.34
      );
      const bank = Math.atan(
        (height(r.x + Math.cos(yaw) * 0.32, r.d + Math.sin(yaw) * 0.32) -
          height(r.x - Math.cos(yaw) * 0.32, r.d - Math.sin(yaw) * 0.32)) /
          0.64
      );
      const trick = r.freestyle;
      const grip = r.grab
        ? air * (r.id ? smooth(0.2, 0.43, r.progress) * (1 - smooth(0.64, 0.95, r.progress)) : trick.grip(r))
        : 0;
      const hold = r.id ? 'tail' : trick.poseName(r);
      const flip = r.air && !this.reduced ? trick.pitch.angle : 0;
      const curl = Math.sin(Math.PI * Math.abs(flip));
      const tweak = grip * (this.reduced ? 0.24 : 1);
      const nose = tweak * (hold === 'nose' ? 0.42 : hold === 'tail' ? -0.41 : hold === 'method' ? -0.23 : 0);
      const bankAir = tweak * (hold === 'method' ? -0.73 : hold === 'melon' ? -0.29 : hold === 'indy' ? 0.18 : 0);
      const slope = air ? face * Math.cos(spin) * flightPitch(r) : angle;
      const kick = r.contact.kick;
      const skid = r.contact.skid;
      const press = r.butter.press;
      m.position.set(r.x, r.y + 0.047 + 0.03 * Math.abs(edge) + press * 0.14, -r.d);
      m.rotation.set(
        angle + (slope - angle) * air + face * (nose + flip * 2 * Math.PI + press * 0.22),
        yaw,
        bank * (1 - air) - localEdge * (0.25 - air * 0.12) + face * (kick * 0.14 - 0.12 * skid) + bankAir,
        'YXZ'
      );
      if (flip) {
        // Pitch around the tucked rider's mass, not a point under the bindings.
        const radius = 0.59 * curl;
        this.pivot.set(0, radius, 0).applyQuaternion(m.quaternion);
        m.position.y += radius;
        m.position.sub(this.pivot);
      }
      const slide = r.grind ? smooth(0, 0.115, r.grind.progress) * (1 - smooth(0.87, 1, r.grind.progress)) : 0;
      if (r.grind) m.rotation.set(angle * (1 - slide), yaw + slide * 1.55, -edge * 0.23 * face, 'YXZ');
      const ramp = !r.air && !r.grind && lips.find((l) => l.d > r.d && l.d < r.d + 8 && Math.abs(l.x - r.x) < 3.6);
      const anticipation = ramp ? smooth(8, 2, ramp.d - r.d) * (1 - smooth(0.85, 0, ramp.d - r.d)) : 0;
      const windupPose = r === run.threat ? 1 - run.warning / windup(r) : 0;
      b.pose({
        time: wind,
        edge: localEdge,
        press,
        switch: r.switch,
        switchBlend: r.air ? trick.switchBlend(r) :
          Number(r.switch) + face * smooth(0.16, 0.9, Math.abs(r.butter.turn)),
        skid: skid * face,
        progress: r.contact.progress,
        knockdown: r.contact.knockdown,
        bracing: r.braceLoad,
        air: r.grind ? 0.42 : air,
        load: Math.max(r.load, windupPose * 0.7),
        tuck: r.tuck,
        grab: grip,
        trick: hold,
        flip: curl,
        grind: slide,
        brace: r.brace ? smooth(0, 0.1, r.air - r.braceAt) : 0,
        preload: anticipation,
        recoil: kick * face,
        speed: run.time ? r.speed : 0,
        wipe: r.contact.quiet || r.contact.progress ? 0 : r.stun,
        swing: windupPose ? 1 - 0.13 * windupPose : r.swing / 0.34,
        swingSide: face * (windupPose ? Math.sign(p.x - r.x || 1) : r.swingSide),
        tail: !!r.spinDir
      });
    }
    this.aimSun(p.x, soil - 4, -d - 11);
    this.rig.update(cam, run, dt, wind, soil, intro, finish, replay);
    this.forest.update(d, p.x, orbiting, cam, this.light);
    this.horizon.update(cam);
    this.boost.update(run, this.hero, dt, this.reduced);
    this.airborne.update(run, cam.position, dt, this.renderer.domElement.height, this.reduced);
    this.tracks.tick(run.racers, dt, this.renderer.domElement.height, this.reduced, visibleMask);
    this.renderer.info.reset();
    if (this.post) this.post.render(this.renderer, this.scene, cam, run.time && !finish ? p.speed : 0);
    else this.renderer.render(this.scene, cam);
  }
}
