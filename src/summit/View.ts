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
import { center, clamp, elevation, height, LENGTH, lips, smooth } from './course';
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
  private readonly pivot = new T.Vector3();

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
    this.light.target.position.set(p.x, soil - 2.5, -d - 8);
    this.light.position.copy(this.light.target.position).add(this.lightOffset);
    const portrait = cam.aspect < 1;
    this.followX = clamp(lerp(this.followX, p.x, this.reduced ? 50 : 11), p.x - 1, p.x + 1);
    const grade = (elevation(d + 17) - elevation(d - 1)) / 18;
    this.pitch = lerp(this.pitch, Math.atan(grade), 4.5);
    this.zoom = lerp(this.zoom, this.reduced ? 0 : run.boosting ? 1 : clamp((p.speed - 11) / 29, 0, 0.42), 4);
    this.roll = lerp(this.roll, this.reduced ? 0 : -p.edge * 0.044, 5);
    const orbit = finish * 2.55;
    const flight = smooth(0.1, 4.8, p.clearance);
    const strike = this.reduced ? 0 : p.contact.kick;
    // Keep the sightline on the next feature during contact. Only the
    // optional end-of-race replay reframes around a passing rival.
    const back = (portrait ? 5.65 : 4.3) + this.zoom * 0.48 + intro * 0.32 + flight * 0.64;
    const swing = this.reduced ? 0 : intro * (0.39 + 0.08 * Math.sin(wind * 0.41)) + orbit;
    const dir = (center(d + 22) - center(d)) / 22;
    const lift = p.clearance * (0.6 + 0.23 * flight) + (p.grind ? Math.max(0, p.y - soil) * 0.65 : 0);
    const stable = elevation(d);
    this.compression = lerp(this.compression, this.reduced ? 0 : p.load, 18);
    const floor = stable - this.compression * 0.29 + clamp(soil - stable, -0.65, 2) * 0.55;
    const camX = this.followX - strike * 0.09 + back * Math.sin(swing) - dir * back * 0.46;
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
      this.roll - strike * 0.024,
      'YXZ'
    );
    cam.fov = (portrait ? 70 : 58) + this.zoom * 7 + (this.reduced ? 0 : flight * 2.3);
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
      const elapsed = run.time - run.lastCheck;
      const foe = run.racers[run.checkedId];
      const accent = run.lastPower * smooth(0, 0.25, elapsed) * (1 - smooth(0.48, 1.2, elapsed));
      const frame = accent * clamp((foe.x - p.x) * 0.36, -1.8, 1.8);
      const radius = portrait ? 4.55 : 3.62;
      const x = p.x + (radius + accent * 1.5) * Math.sin(spin),
        back = (radius + accent * 1.5) * Math.cos(spin);
      const y = Math.max(height(x, d - back) + 0.64, p.y + 1.36 + 0.28 * back - 0.38 * p.clearance);
      cam.position.set(x, y, -d + back);
      cam.lookAt(this.watchPoint.set(p.x + frame * 0.8, p.y + 0.86, -d - 0.24 + accent * 0.7));
      cam.fov = portrait ? 65 : 48;
    }
    cam.updateProjectionMatrix();
    this.horizon.update(cam);
    this.tracks.tick(run.racers, dt, this.renderer.domElement.height, this.reduced, visibleMask);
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
