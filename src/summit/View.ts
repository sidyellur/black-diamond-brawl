import * as T from 'three';
import { Boarder } from './Boarder';
import { Forest } from './Forest';
import { Horizon } from './Horizon';
import { Snow } from './Snow';
import { Rails } from './Rails';
import { Landmarks } from './Landmarks';
import { windup } from './Rivals';
import { Tracks } from './Tracks';
import { center, clamp, elevation, height, LENGTH, smooth } from './course';
import type { SummitRun, Racer } from './run';
import { getCareer } from '../progression/career';
import { cosmetic } from '../progression/cosmetics';

const palette = [0xf65417, 0x008476, 0x6535cf, 0x1684eb, 0xffac13];

export class View {
  readonly renderer: T.WebGLRenderer;
  readonly scene = new T.Scene();
  readonly camera = new T.PerspectiveCamera(59, 1, 0.08, 1600);
  readonly hero: T.Group;
  private readonly light = new T.DirectionalLight(0xfff1d4, 2.35);
  private readonly horizon = new Horizon();
  private readonly snow = new Snow();
  private readonly tracks = new Tracks();
  private readonly rails = new Rails();
  private readonly landmarks = new Landmarks();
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
  private followX = 0;
  private pitch = -0.29;
  private zoom = 0;
  private roll = 0;
  private scale = 1;
  private perf = 0;
  private slowed = 0;
  private readonly lightOffset = new T.Vector3(-28, 34, -25);
  private readonly targetPose = new T.Quaternion();
  private readonly forward = new T.Quaternion();
  private readonly watchPoint = new T.Vector3();
  private compression = 0;

  constructor(canvas: HTMLCanvasElement, run: SummitRun) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' });
    if (!gl) throw Error('WebGL 2 unavailable');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    this.soft = !!ext && /swiftshader|llvmpipe|software/i.test(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
    this.renderer = new T.WebGLRenderer({ canvas, context: gl, antialias: true });
    this.scene.background = new T.Color(0xcddeec);
    this.scene.fog = new T.Fog(0xcddeec, 62, 226);
    this.forest = new Forest(height, center, run.hazards, LENGTH);
    this.scene.add(
      this.horizon.root,
      this.snow.root,
      this.forest.root,
      this.tracks.root,
      this.rails.root,
      this.landmarks.root
    );
    this.scene.add(new T.HemisphereLight(0xd6e7ff, 0x9cbbdf, 1.88), this.light, this.light.target);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = this.soft ? T.PCFSoftShadowMap : T.PCFShadowMap;
    this.light.castShadow = true;
    this.light.shadow.mapSize.setScalar(this.soft ? 768 : 1536);
    this.light.shadow.normalBias = 0.035;
    this.light.shadow.bias = -0.00032;
    Object.assign(this.light.shadow.camera, { left: -24, right: 24, bottom: -24, top: 24, near: 1, far: 107 });
    this.light.shadow.camera.updateProjectionMatrix();
    const gear = getCareer().equipped;
    if (gear.jacket !== 'classic-jacket') palette[0] = cosmetic(gear.jacket)?.color ?? palette[0];
    this.riders = palette.map((color, id) => {
      const rider = new Boarder(color, id ? 0x151934 : cosmetic(gear.board)?.color, id !== 0);
      this.scene.add(rider.root);
      return rider;
    });
    this.hero = this.riders[0].root;
    this.resize();
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    const ratio = Math.min(
      window.devicePixelRatio || 1,
      Math.sqrt((this.soft ? 680000 : 2180000) / Math.max(1, w * h))
    );
    this.renderer.setPixelRatio(ratio * this.scale);
    this.renderer.setSize(w, h, false);
  }
  reset() {
    this.followX = 0;
    this.pitch = -0.29;
    this.perf = this.compression = this.zoom = this.roll = this.slowed = 0;
    this.tracks.reset();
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
    const lerp = (a: number, b: number, rate: number) => a + (b - a) * (1 - Math.exp(-dt * rate));
    const soil = height(p.x, d);
    const orbiting = replay !== undefined;
    this.forest.update(d, p.x, orbiting);
    this.snow.update(d, run.passed, orbiting || d >= LENGTH);
    this.rails.update(p, dt, this.reduced);
    this.landmarks.update(d, wind, this.reduced);
    if (this.ghost) this.ghost.root.visible = false;
    for (const r of ghost ? [...run.racers, ghost] : run.racers) {
      const echo = ghost === r;
      if (echo && (r.d < d - 0.7 || r.d > d + 50 || r.finish)) continue;
      const b = echo ? (this.ghost ??= this.makeGhost()) : this.riders[r.id],
        m = b.root;
      m.visible =
        !r.id ||
        (r.d > d - (orbiting || finish ? 60 : 2.5) &&
          r.d < d + 100 &&
          Math.hypot(r.x - p.x, r.d - d) > 0.85 &&
          (orbiting || finish > 0 || r.d > d - 0.65 || Math.abs(r.x - p.x) > 1.05));
      if (echo) {
        const gap = Math.hypot(r.x - p.x, r.d - d);
        this.ghostMaterial.opacity = 0.36 * smooth(0.96, 3, gap) * (1 - smooth(35, 50, gap));
        m.visible = this.ghostMaterial.opacity > 0.02;
      }
      if (!m.visible) continue;
      const edge = r.edge,
        air = smooth(0, 0.7, r.clearance);
      const yaw = 0.19 - Math.atan2(r.vx, r.speed) * 1.38 - edge * 0.15;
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
      m.position.set(r.x, r.y + 0.047 + 0.03 * Math.abs(edge), -r.d);
      m.rotation.set(
        angle * (1 - air) + air * (0.24 - 0.55 * r.progress),
        yaw + (this.reduced ? 0 : r.spin * Math.PI * 2),
        bank * (1 - air) - edge * (0.25 - air * 0.09) + air * 0.26,
        'YXZ'
      );
      if (r.grind) {
        // Turn the board across the steel, then settle the weight over the rail.
        const slide = smooth(0, 0.1, r.grind.progress);
        m.rotation.set(angle * (1 - slide), yaw - slide * 1.55, -edge * 0.23, 'YXZ');
      }
      const windupPose = r === run.threat ? 1 - run.warning / windup(r) : 0;
      b.pose({
        time: wind,
        edge,
        air: r.grind ? 0.42 : air,
        load: Math.max(r.load, windupPose * 0.7),
        tuck: r.tuck,
        grab: r.grab ? air * smooth(0.1, 0.3, r.progress) * (1 - smooth(0.72, 1, r.progress)) : 0,
        speed: run.time ? r.speed : 0,
        wipe: Math.min(r.stun * 2, 1),
        swing: windupPose ? 1 - 0.13 * windupPose : r.swing / 0.34,
        swingSide: windupPose ? Math.sign(p.x - r.x || 1) : r.swingSide,
        tail: !!r.spinDir
      });
    }
    this.light.target.position.set(p.x, soil - 2.5, -d - 8);
    this.light.position.copy(this.light.target.position).add(this.lightOffset);
    const portrait = cam.aspect < 1;
    this.followX = clamp(lerp(this.followX, p.x, this.reduced ? 50 : 11), p.x - 1, p.x + 1);
    const grade = (elevation(d + 17) - elevation(d - 1)) / 18;
    this.pitch = lerp(this.pitch, Math.atan(grade), 4.5);
    this.zoom = lerp(this.zoom, this.reduced ? 0 : run.boosting ? 1 : clamp((p.speed - 11) / 29, 0, 0.42), 4);
    this.roll = lerp(this.roll, this.reduced ? 0 : -p.edge * 0.044, 5);
    const orbit = finish * 2.55;
    const back = (portrait ? 5.65 : 4.3) + this.zoom * 0.48 + intro * 0.32;
    const swing = this.reduced ? 0 : intro * (0.39 + 0.08 * Math.sin(wind * 0.41)) + orbit;
    const dir = (center(d + 22) - center(d)) / 22;
    const lift = p.clearance * 0.45 + (p.grind ? Math.max(0, p.y - soil) * 0.65 : 0);
    const stable = elevation(d);
    this.compression = lerp(this.compression, this.reduced ? 0 : p.load, 18);
    const floor = stable - this.compression * 0.32 + clamp(soil - stable, -0.65, 2) * 0.55;
    const camX = this.followX + back * Math.sin(swing) - dir * back * 0.46;
    const camZ = -d + back * Math.cos(swing);
    cam.position.set(
      camX,
      Math.max(
        height(camX, -camZ) + 0.95,
        floor + lift + back * (0.49 - Math.sin(this.pitch) * Math.cos(swing)) + 0.1 - intro * 0.52
      ),
      camZ
    );
    const yaw = Math.atan(dir * 0.69 + p.vx * 0.004);
    cam.rotation.set(
      this.pitch - 0.058 + intro * 0.078 + smooth(0, 3, p.clearance) * 0.07,
      swing - yaw,
      this.roll,
      'YXZ'
    );
    cam.fov = (portrait ? 70 : 58) + this.zoom * 7;
    if (finish > 0 && !this.reduced) {
      this.forward.copy(cam.quaternion);
      cam.lookAt(p.x, p.y + 1.05, -d);
      this.targetPose.copy(cam.quaternion);
      cam.quaternion.copy(this.forward).slerp(this.targetPose, smooth(0, 0.36, finish));
      cam.rotateY(0.11 * finish);
    }
    if (replay !== undefined && !this.reduced) {
      // Swing from a low three-quarter view to the tail. Keep clear of
      // the slope even on landings beside an elevated powder bank.
      const spin = 1.99 - 1.84 * smooth(0, 1, replay);
      const radius = portrait ? 4.55 : 3.62;
      const x = p.x + radius * Math.sin(spin),
        back = radius * Math.cos(spin);
      const y = Math.max(height(x, d - back) + 0.64, p.y + 1.36 + 0.28 * back - 0.38 * p.clearance);
      cam.position.set(x, y, -d + back);
      cam.lookAt(this.watchPoint.set(p.x, p.y + 0.86, -d - 0.24));
      cam.fov = portrait ? 65 : 48;
    }
    cam.updateProjectionMatrix();
    this.horizon.update(cam);
    this.tracks.tick(run.racers, dt, this.renderer.domElement.height, this.reduced);
    this.renderer.render(this.scene, cam);
    this.perf = lerp(this.perf, dt, 1.7);
    if (this.perf > 0.034 && run.time > 1 && !p.finish && !orbiting) {
      this.slowed += dt;
      if (this.slowed > 1.4 && this.scale > 0.64) {
        this.scale *= 0.84;
        this.resize();
        this.slowed = 0;
      }
    }
  }
}
