import { Bone, Color, DetachedBindMode, Euler, Group, Matrix4, Mesh, Quaternion, Skeleton, SkinnedMesh, Sphere, Vector3 } from 'three';
import { SLAM_PROGRESS } from './Contact';
import { smooth } from './course';
import type { Grab } from './Freestyle';
import { boardMaterial, riderMaterial } from './RiderMaterials';
import {
  ARM, ARM_SPLAY, bindPose, CHEST, deckGeometry, FOOT, FOREARM, HAND, HEAD, HEAD_Y, HEAD_Z, HEM, HIP_X, HIP_Y, HIPS, HOOD,
  type Kit, LEG, LIMBS, PER_SIDE, riderGeometry, SHIN, SHOULDER, SHOULDER_X, SHOULDER_Y, SLEEVE, THIGH
} from './RiderMesh';

type Vec = [number, number, number];

/** The player's gear. Jacket and board take the equipped colours. */
const hero = { pants: 0x4c5664, helmet: 0xe9eced, gloves: 0x1b2027, accent: 0xffc24a, lens: 0x2f9be0, coating: 0xff7a3c, gaiter: 0x222a35 };
/** Rivals differ in cut, trousers and helmet, never in jacket dominance. */
const rivals: Record<number, Partial<Kit>> = {
  0x008476: { pants: 0x6f6450, helmet: 0x20262b, accent: 0xf2f4ee, lens: 0xe08a2a, coating: 0x4be0a0 },
  0x6535cf: { pants: 0x363b45, helmet: 0xe4e4ea, accent: 0xd8ff4a, lens: 0x7a5cf0, coating: 0x3fe0ff, puffer: true },
  0x1684eb: { pants: 0x8d9196, helmet: 0xf0f2f3, accent: 0xff6a3a, lens: 0xb9c4cc, coating: 0x4aa8ff },
  0xffac13: { pants: 0x2a3a34, helmet: 0x23272c, accent: 0x1c2530, lens: 0xd2452c, coating: 0xffd05a, puffer: true }
};

/** Builds bone matrices in the rider's own frame. World matrices this far
 * down the mountain would lose the precision that keeps cloth still. */
class LocalSkeleton extends Skeleton {
  private readonly offset = new Matrix4();
  override update() {
    for (let i = 0; i < this.bones.length; i++)
      this.offset.multiplyMatrices(this.bones[i].matrix, this.boneInverses[i]).toArray(this.boneMatrices!, i * 16);
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

/** A damped spring for everything that arrives late. */
class Lag {
  x = 0;
  private v = 0;
  constructor(private readonly stiffness: number, private readonly damping: number, private readonly limit: number) {}
  step(target: number, dt: number) {
    if (!dt) return this.x;
    const n = Math.ceil(dt / 0.012),
      h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += ((target - this.x) * this.stiffness - this.v * this.damping) * h;
      this.x += this.v * h;
    }
    if (Math.abs(this.x) > this.limit) {
      this.x = Math.sign(this.x) * this.limit;
      this.v = 0;
    }
    return this.x;
  }
  settle(x = 0) {
    this.x = x;
    this.v = 0;
  }
}

export interface BoarderPose {
  time: number;
  edge: number;
  tuck: number;
  air: number;
  grab: number;
  load: number;
  speed: number;
  /** Seconds remaining in a rock crash or missed landing. */
  wipe: number;
  /** Remaining fraction of the 340 ms shoulder check. */
  swing?: number;
  swingSide?: number;
  tail?: boolean;
  trick?: Grab;
  /** Blend weights. Recoil is signed, in the direction of the impulse. */
  flip?: number;
  brace?: number;
  preload?: number;
  recoil?: number;
  grind?: number;
  /** Sideways deflection and elapsed fraction of a single loss of balance. */
  skid?: number;
  progress?: number;
  knockdown?: boolean;
  bracing?: number;
  /** Foot leading at takeoff, and the live transfer toward riding switch. */
  switch?: boolean;
  switchBlend?: number;
  press?: number;
}

interface Reach {
  lead: boolean;
  hip: Vec;
  chest: Vec;
  gaze: Vec;
  hand: Vec;
  elbow: Vec;
  free: Vec;
}

// Targets are in the board's frame, nose at -Z, toes toward +X. Pull the
// deck to the hand with the knees and torso first. 'free' is relative to
// the opposite shoulder so the counterbalancing arm follows the twist.
const reaches: Record<Grab, Reach> = {
  indy: {
    lead: false,
    hip: [-0.17, 0.491, 0.055],
    chest: [1.04, 1.89, 0.2],
    gaze: [0.52, 2.46, 0.04],
    hand: [0.147, 0.04, 0.021],
    elbow: [1, -0.1, -0.35],
    free: [-0.28, 0.23, -0.44]
  },
  tail: {
    lead: false,
    hip: [-0.225, 0.55, 0.218],
    chest: [0.76, 1.24, 0.69],
    gaze: [0.46, 1.98, 0.21],
    hand: [0, 0.075, 0.767],
    elbow: [-0.1, 0.15, 1],
    free: [0.22, 0.14, -0.506]
  },
  nose: {
    lead: true,
    hip: [-0.21, 0.55, -0.21],
    chest: [0.76, 1.9, -0.69],
    gaze: [0.35, 2.78, -0.2],
    hand: [0, 0.076, -0.773],
    elbow: [-0.1, 0.15, -1],
    free: [-0.12, 0.26, 0.49]
  },
  melon: {
    lead: true,
    hip: [-0.246, 0.426, -0.032],
    chest: [0.82, 2.5, -0.13],
    gaze: [0.31, 3.04, 0.1],
    hand: [-0.143, 0.032, -0.085],
    elbow: [-1, 0, 0.38],
    free: [0.45, 0.03, 0.32]
  },
  method: {
    lead: true,
    hip: [-0.17, 0.55, 0.013],
    chest: [-0.125, 1.96, -0.964],
    gaze: [-0.04, 2.68, -0.5],
    hand: [-0.148, 0.035, -0.152],
    elbow: [-1, 0.1, -0.21],
    free: [0.5, 0.091, 0.28]
  }
};

// The bindings never move. Turn hips, shoulders and gaze toward the new
// downhill foot during a 180, keeping any grab on its original edge.
const facing = (yaw: number, stance: number) => Math.PI / 2 + (yaw - Math.PI / 2) * stance;
const up = new Vector3(0, 1, 0);
const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion:reduce)').matches;
const names: Record<number, string> = {
  [HIPS]: 'Bib', [CHEST]: 'Shell', [HEAD]: 'Helmet', [HOOD]: 'Hood', [HEM]: 'Hem',
  [LIMBS + THIGH]: 'Thigh', [LIMBS + SHIN]: 'Shin', [LIMBS + FOOT]: 'Boot', [LIMBS + SHOULDER]: 'Yoke',
  [LIMBS + SLEEVE]: 'Sleeve', [LIMBS + FOREARM]: 'Glove', [LIMBS + HAND]: 'Hand'
};
interface Limb {
  side: number;
  ankle: Vector3;
  thigh: Bone;
  shin: Bone;
  yoke: Bone;
  sleeve: Bone;
  wrist: Bone;
  hand: Bone;
  /** Direction of the resting arm, and the inverse of its turn, on the chest. */
  rest: Vector3;
  unturn: Quaternion;
  reachX: Lag;
  reachY: Lag;
}

/** Articulated rider in board coordinates. The host owns all root transforms.
 * Legs are solved from fixed bindings and a moving pelvis. Arms use the same
 * two-link construction to reach the chosen edge or tip with the correct hand.
 * One skinned mesh follows the bones, so cloth stretches across every joint. */
export class Boarder {
  readonly root = new Group();
  private readonly torso: Bone;
  private readonly head: Bone;
  private readonly hips: Bone;
  private readonly hood: Bone;
  private readonly hem: Bone;
  private readonly limbs: Limb[];
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly joint = new Vector3();
  private readonly direction = new Vector3();
  private readonly bend = new Vector3();
  private readonly axis = new Vector3();
  private readonly hinge = new Vector3();
  private readonly y = new Vector3();
  private readonly z = new Vector3();
  private readonly basis = new Matrix4();
  private readonly q = new Quaternion();
  private readonly swingOnly = new Quaternion();
  private readonly angle = new Euler();

  // Motion that arrives late. It only ever reads the host's transform.
  private readonly uniforms = { caked: { value: 0 }, flutter: { value: 0 } };
  private clock = NaN;
  private readonly place = new Vector3();
  private readonly velocity = new Vector3();
  private readonly force = new Vector3();
  private readonly turn = new Lag(150, 22, 1.2);
  private readonly slideX = new Lag(140, 13, 0.075);
  private readonly squash = new Lag(210, 17, 0.07);
  private readonly slideZ = new Lag(120, 15, 0.05);
  private readonly nod = new Lag(150, 11, 0.3);
  private readonly tilt = new Lag(130, 10, 0.34);
  private readonly drape = new Lag(95, 7, 0.55);
  private readonly drift = new Lag(80, 6.5, 0.5);

  constructor(jacket = 0xfa5518, board = 0x20cbdb, low = false) {
    const kit: Kit = { ...hero, ...(low ? rivals[jacket] : undefined), jacket };
    const bones = bindPose().map((bind, i) => {
      const bone = new Bone();
      bone.name = names[i < LIMBS ? i : LIMBS + ((i - LIMBS) % PER_SIDE)];
      bind.decompose(bone.position, bone.quaternion, bone.scale);
      this.root.add(bone);
      return bone;
    });
    const skeleton = new LocalSkeleton(bones, bindPose().map((bind) => bind.invert()));
    const body = new SkinnedMesh(riderGeometry(kit, low), riderMaterial(this.uniforms, new Color(kit.coating).multiplyScalar(1.4)));
    body.name = 'Rider';
    body.bindMode = DetachedBindMode;
    body.bind(skeleton, new Matrix4());
    // Covers every pose. Measuring the skinned vertices would cost far more.
    body.boundingSphere = new Sphere(new Vector3(0, 0.8, 0), 1.7);
    const deck = new Mesh(deckGeometry(low), boardMaterial(new Color(board), new Color(low ? jacket : kit.accent)));
    deck.name = 'Snowboard';
    for (const mesh of [body, deck]) {
      mesh.castShadow = mesh.receiveShadow = true;
      this.root.add(mesh);
    }
    [this.hips, this.torso, this.head, this.hood, this.hem] = bones;
    this.limbs = [-1, 1].map((side, i) => {
      const at = (part: number) => bones[LIMBS + i * PER_SIDE + part];
      const ankle = new Vector3(-0.044, 0.138, -side * 0.286);
      const foot = at(FOOT);
      // Duck stance, with an outward turn of each foot.
      foot.position.copy(ankle);
      foot.quaternion.setFromAxisAngle(up, Math.PI / 2 + 0.235 * side);
      return {
        side,
        ankle,
        thigh: at(THIGH),
        shin: at(SHIN),
        yoke: at(SHOULDER),
        sleeve: at(SLEEVE),
        wrist: at(FOREARM),
        hand: at(HAND),
        rest: new Vector3(side * Math.sin(ARM_SPLAY), -Math.cos(ARM_SPLAY), 0),
        unturn: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -side * ARM_SPLAY),
        reachX: new Lag(side > 0 ? 95 : 78, 9, 0.12),
        reachY: new Lag(side > 0 ? 88 : 104, 8, 0.12)
      };
    });
    this.pose({ time: 0, edge: 0, tuck: 0, air: 0, grab: 0, load: 0, speed: 0, wipe: 0 });
    this.clock = NaN;
  }

  /** Stand a bone on `start`, pointing at `end`, turned about the hinge. */
  private link(bone: Bone, start: Vector3, end: Vector3, length: number): void {
    this.y.subVectors(end, start);
    bone.position.copy(start);
    bone.scale.y = this.y.length() / length;
    this.y.normalize();
    this.z.crossVectors(this.hinge, this.y).normalize();
    this.axis.crossVectors(this.y, this.z);
    bone.quaternion.setFromRotationMatrix(this.basis.makeBasis(this.axis, this.y, this.z));
  }

  /** `fold` is 1 for a knee, which bends forward, and -1 for an elbow. */
  private solve(upper: Bone, lower: Bone, length: number, fold: number, glove = 0) {
    // A grab constrains the palm instead of the wrist. Solve two rigid
    // segments of different lengths and place the wrist back up the arm.
    const d = this.direction.subVectors(this.b, this.a).normalize();
    const span = Math.min(this.a.distanceTo(this.b), length * 1.994 + glove);
    const elbow = span * 0.5 - (glove * (2 * length + glove)) / (2 * Math.max(span, 0.001));
    const radius = Math.sqrt(Math.max(0, length * length - elbow * elbow));
    this.bend.addScaledVector(d, -d.dot(this.bend)).normalize();
    this.hinge.crossVectors(this.bend, d).multiplyScalar(fold);
    this.joint.copy(this.a).addScaledVector(d, elbow).addScaledVector(this.bend, radius);
    this.b.copy(this.a).addScaledVector(d, span);
    if (glove) this.b.lerp(this.joint, glove / (length + glove));
    this.link(upper, this.joint, this.a, length);
    this.link(lower, this.b, this.joint, length);
  }

  /** Spread the turn of the upper arm between the shoulder and the sleeve. */
  private shrug({ yoke, sleeve, rest, unturn }: Limb) {
    const chest = this.torso.quaternion;
    yoke.position.copy(this.a);
    this.y.subVectors(this.joint, this.a).normalize().applyQuaternion(this.q.copy(chest).invert());
    this.swingOnly.setFromUnitVectors(rest, this.y).premultiply(chest);
    yoke.quaternion.copy(sleeve.quaternion).multiply(unturn).slerp(this.swingOnly, 0.5);
  }

  /** The body is heavier than the board: it keeps going when the board is
   * kicked, dropped or stopped, and catches up a moment later. */
  private follow(p: BoarderPose, edge: number, free: number) {
    let dt = p.time - this.clock;
    this.clock = p.time;
    const { place, velocity, force, root } = this;
    const { reachX: ax, reachY: ay } = this.limbs[0],
      { reachX: bx, reachY: by } = this.limbs[1];
    if (!(dt >= 0 && dt < 0.12) || place.distanceToSquared(root.position) > 9) {
      dt = 0;
      velocity.set(0, 0, 0);
      force.set(0, 0, 0);
      this.uniforms.caked.value = 0;
      for (const lag of [this.slideX, this.squash, this.slideZ, this.nod, this.tilt, this.drape, this.drift, ax, ay, bx, by])
        lag.settle();
      this.turn.settle(edge);
    }
    if (dt > 0) {
      // Smooth the velocity first, or uneven frames would read as jolts.
      this.axis.subVectors(root.position, place).divideScalar(dt);
      if (velocity.lengthSq() === 0) velocity.copy(this.axis);
      force.copy(velocity);
      velocity.lerp(this.axis, 1 - Math.exp(-dt * 24));
      force.subVectors(velocity, force).divideScalar(dt).clampLength(0, 45).multiplyScalar(-free);
      force.applyQuaternion(this.q.copy(root.quaternion).invert());
    }
    place.copy(root.position);
    const { x, y, z } = force;
    this.turn.step(edge, dt);
    this.slideX.step(x * 0.0016, dt);
    this.squash.step(y * 0.0017, dt);
    this.slideZ.step(z * 0.0012, dt);
    this.nod.step(y * -0.0065, dt);
    this.tilt.step(x * 0.006, dt);
    this.drape.step(y * -0.014 + z * 0.006, dt);
    this.drift.step(x * 0.016 + (edge - this.turn.x) * 0.5, dt);
    ax.step(x * 0.0034, dt);
    bx.step(x * 0.0029, dt);
    ay.step(y * 0.0036, dt);
    by.step(y * 0.0042, dt);
    // A fall packs snow into the cloth. It blows and melts off again.
    const { caked, flutter } = this.uniforms;
    const landed = p.knockdown ? 0.6 * smooth(0.24, 0.4, p.progress ?? 0) : 0;
    caked.value = Math.max(landed, caked.value * Math.exp(-dt * 0.22));
    flutter.value = calm ? 0 : 0.0045 * smooth(6, 27, p.speed);
  }

  private target([x, y, z]: Vec, stance: number) {
    return this.axis.set(x, y, z * stance);
  }

  private attitude(stance: number, pitch: number, yaw: number, roll: number) {
    return this.q.setFromEuler(this.angle.set(pitch, facing(yaw, stance), roll * stance, 'YXZ'));
  }

  pose(p: BoarderPose): void {
    const { time, air, grab, flip = 0, brace = 0, preload = 0, grind = 0, press = 0 } = p;
    const reach = reaches[p.trick ?? (p.tail ? 'tail' : 'indy')];
    const departure = p.switch ? -1 : 1;
    const stance = p.switchBlend === undefined ? departure : 1 - 2 * p.switchBlend;
    const edge = p.edge * (1 - 0.85 * air);
    const tuck = p.tuck * (1 - air);
    const sideSign = Math.sign(p.swingSide || edge || 1);
    const { skid = 0, progress = 0, bracing = 0 } = p;
    const swing = skid ? 0 : Math.min(1, Math.max(0, p.swing ?? 0));
    const kick = p.recoil ?? 0;
    const driving = swing > 0 && kick * sideSign < 0;
    // A racing check starts with the knees and rotates through the chest.
    // On contact the hands and shoulders follow the impulse over several
    // ticks, while a planted rider can brace and hold a compact stance.
    const phase = 1 - swing;
    const plant = progress || p.knockdown ? smooth(0, 0.16, progress) : driving ? smooth(0, 0.18, phase) : 1;
    const load = p.load * plant;
    const recoil = kick * plant * (driving ? 0.22 : 0.68);
    const impact = Math.abs(recoil);
    const coil = driving || phase >= 0.29 ? 0 : Math.sin((Math.PI * phase) / 0.29);
    const thrust = smooth(driving ? 0 : 0.13, driving ? 0.15 : 0.4, phase) * (1 - smooth(0.4, 0.96, phase));
    const check = sideSign * (thrust - coil * 0.14);
    const cruise = Math.min(1, p.speed / 18);
    const wipe = smooth(0.74, 0.5, p.wipe) * smooth(0, 0.49, p.wipe) * (1 - air);
    const release = Math.max(air, load, grind, press, wipe, swing, impact, bracing);
    const drag = smooth(0.4, 1, Math.abs(edge)) ** 1.4 * cruise * (1 - release);

    // The slipping feet lead. Let the legs fold under the rider, catch the
    // uphill hip (heels) or bent knee (toes), then push off one planted hand.
    // The torso comes back over the edge before the legs extend.
    const tip = Math.abs(skid);
    const toes = skid > 0;
    const down = p.knockdown ? smooth(0.035, SLAM_PROGRESS, progress) * (1 - smooth(0.47, 0.91, progress)) : 0;
    const reachOut = p.knockdown ? smooth(0.06, SLAM_PROGRESS, progress) * (1 - smooth(0.52, 0.79, progress)) : 0;
    const recover = p.knockdown ? smooth(0.36, 0.7, progress) * (1 - smooth(0.67, 1, progress)) : 0;
    const fold = down * (1 - 0.52 * recover);
    const braceSide = toes ? -departure : departure;
    // Plane of the snow in deck coordinates, allowing for the remaining
    // bank of the board and its kick as the edge lets go.
    const incline = 0.25 * edge + 0.12 * skid - 0.14 * kick;
    const lift = 0.03 * Math.abs(edge);
    const absorb = Math.min(
      1,
      Math.max(
        air * 0.49 + flip * 0.51,
        tuck * 0.69,
        load,
        preload * 0.94,
        Math.abs(edge) * 0.53,
        wipe,
        0.62 * grind,
        0.85 * impact,
        0.6 * coil,
        0.6 * thrust,
        0.84 * bracing,
        0.63 * press,
        tip,
        recover
      )
    );
    const loose = (1 - down) * (1 - grab) * (1 - air * 0.6) * (1 - flip) * (calm ? 0.3 : 1);
    this.follow(p, edge, loose);
    // The shoulders open a turn before the board, and close it after.
    const lead = (edge - this.turn.x) * (1 - down) * (1 - grab);
    const rest = 1 - smooth(0.5, 6, p.speed);
    const breath = Math.sin(time * 1.75) * rest;
    const chatter = cruise * cruise * (1 - air) * (1 - down) * (calm ? 0.25 : 1);
    const buzz = (Math.sin(time * 27) * 0.6 + Math.sin(time * 41 + 1.3) * 0.4) * chatter;
    const flex =
      Math.sin(time * 2.8) * 0.009 * (1 - rest) + breath * 0.004 + Math.sin(time * 7.3) * 0.007 * chatter + buzz * 0.0045;
    // Snow stops a falling rider dead, so the body bounces off it once.
    const rebound = p.knockdown ? Math.sin(Math.PI * smooth(SLAM_PROGRESS, SLAM_PROGRESS + 0.17, progress)) : 0;
    const whip = p.knockdown ? smooth(0.12, SLAM_PROGRESS, progress) * (1 - smooth(SLAM_PROGRESS, 0.52, progress)) : 0;
    const hip = this.hips.position.set(
      -0.092 + edge * 0.15 - absorb * 0.064 - wipe * 0.103 + 0.19 * check + recoil * 0.043 + skid * 0.14,
      0.87 - absorb * 0.305 + flex - wipe * 0.12 - thrust * 0.021 - flip * 0.081 + brace * 0.064 - recover * 0.112,
      stance * (-0.023 - tuck * 0.047 + wipe * 0.088 - preload * 0.052 + coil * 0.046) + departure * press * 0.26
    );
    if (drag) hip.lerp(this.axis.set(edge * 0.27 - 0.08, (edge > 0 ? 0.44 : 0.39) + flex, -0.03 * stance), drag);
    if (down) {
      const x = toes ? 0.47 : -0.57;
      const seat = (toes ? 0.169 : 0.092) + x * incline - lift;
      hip.lerp(this.axis.set(x, seat + recover * 0.06, -0.11 * braceSide), down);
    }
    if (grab) hip.lerp(this.target(reach.hip, departure), grab);
    hip.x += this.slideX.x - lead * 0.03;
    hip.y += this.squash.x + rebound * 0.045;
    hip.z += this.slideZ.x + Math.sin(time * 0.62) * 0.016 * rest;
    this.torso.position.copy(hip);
    const yaw = 2.11 + tuck * 0.26 - edge * 0.069 + thrust * 0.63 - grind * 0.47 + tip * 0.23 - lead * 0.42 + kick * plant * 0.34 * (1 - down);
    this.torso.rotation.set(
      0.265 + 0.34 * absorb + 0.16 * wipe + flex - breath * 0.018 + flip * 0.44 - 0.17 * grind + this.nod.x * 0.5,
      facing(yaw, stance),
      stance * (-0.135 - tuck * 0.21 + 0.12 * grind + press * 0.29),
      'YXZ'
    );
    const chest = this.torso.quaternion;
    // The board is already banked in a carve. Unload some of the lean
    // as the shoulder rotates to keep the rider over the bindings.
    const lean = edge * (0.26 - 0.18 * thrust) + 0.66 * check + 0.29 * recoil + 0.58 * skid + lead * 0.1 + this.tilt.x * 0.6;
    chest.premultiply(this.q.setFromAxisAngle(this.axis.set(0, 0, 1), -lean));
    if (drag) chest.slerp(this.attitude(stance, edge * (edge > 0 ? 0.83 : 0.61), 1.88, -0.24), drag);
    if (fold) {
      const twist = toes ? 1.97 : 2.35;
      chest.slerp(this.attitude(stance, toes ? 0.94 : -0.37, twist, toes ? 0.02 : -0.23), fold);
    }
    if (grab) chest.slerp(this.attitude(departure, ...reach.chest), grab);
    // The pelvis follows the spine, so the waist bends over its length.
    this.hips.rotation.set(0, facing(1.76, stance), -0.066 * edge * stance, 'YXZ');
    this.hips.quaternion.slerp(chest, 0.4);
    this.torso.scale.set(1 + 0.008 * breath, 1, 1 + 0.022 * breath);
    this.head.position.set(0, HEAD_Y, HEAD_Z).applyQuaternion(chest).add(hip);
    this.head.rotation.set(
      0.092 + tuck * 0.21 + wipe * 0.4 + flip * 0.72 + 0.14 * preload - 0.08 * impact + this.nod.x + buzz * 0.012,
      facing(2.81 - 0.43 * edge + 0.04 * Math.sin(time * 1.8) - 0.62 * check - 1.18 * grind - 0.5 * lead, stance),
      stance * (edge * 0.18 - 0.17 * check - 0.11 * recoil - 0.17 * skid - 0.12 * lead + this.tilt.x),
      'YXZ'
    );
    if (fold) this.head.quaternion.slerp(this.attitude(stance, toes ? 0.43 : 0.12, 2.57, -0.13), fold);
    if (grab) this.head.quaternion.slerp(this.attitude(departure, ...reach.gaze), grab);

    if (whip) this.head.quaternion.multiply(this.q.setFromAxisAngle(this.axis.set(0.8, 0, 0.6 * braceSide), 0.42 * whip));

    // The hood and hem hang from the body and arrive after it.
    const gust = calm ? 0 : Math.sin(time * 11) * 0.05 * cruise + Math.sin(time * 17.3) * 0.03 * cruise;
    this.hood.position.set(0, 0.46, -0.07).applyQuaternion(chest).add(hip);
    this.hood.quaternion
      .copy(chest)
      .multiply(this.q.setFromEuler(this.angle.set(this.drape.x + gust + 0.1 * cruise, 0, this.drift.x * 0.5, 'YXZ')));
    this.hem.position.copy(hip);
    this.hem.quaternion
      .copy(this.hips.quaternion)
      .multiply(
        this.q.setFromEuler(this.angle.set(this.drape.x * 0.3 + gust * 0.6 - 0.05 * absorb, 0, -this.drift.x * 0.35, 'YXZ'))
      );

    for (const limb of this.limbs) {
      const { side, ankle, thigh, shin, sleeve, wrist, hand } = limb;
      this.a
        .set(side * HIP_X, HIP_Y, 0)
        .applyQuaternion(this.hips.quaternion)
        .add(hip);
      this.b.copy(ankle);
      this.bend.set(1, 0.09 + 0.25 * grab, -side * (0.37 + 0.28 * absorb + 0.11 * grab) - 0.155 * stance * (1 - grab));
      if (down) this.bend.lerp(this.axis.set(1, toes ? -0.132 : 1.3, -side * 0.78), down);
      this.bend.z += buzz * 0.05 * side;
      this.solve(thigh, shin, LEG, 1);

      const front = side * departure > 0;
      const forward = (1 + side * stance) * 0.5;
      this.a
        .set(side * SHOULDER_X, SHOULDER_Y + 0.007 * breath, 0.003)
        .applyQuaternion(chest)
        .add(hip);
      // The arms trail at speed, flare for take-off and touch-down, then
      // pull close to the knees to reduce the moment of inertia in a flip.
      const spread = Math.abs(edge) * 0.196 + air * 0.135 + 0.13 * Math.max(load, brace);
      this.b.set(
        0.19 + edge * 0.08 + Math.sin(time * 3.1 + side) * 0.04 - forward * 0.37,
        -0.405 + spread * 0.8 + flex,
        -side * (0.205 + spread * 1.15) + stance * (tuck * 0.305 + preload * 0.22)
      );
      this.b.x -= edge * (edge < 0 ? 0.43 - 0.75 * forward : 0.26 * forward);
      if (edge < 0) this.b.y -= edge * 0.1 * forward;
      this.bend.set(-0.85, -0.17 - 0.68 * (1 - air), -side * 0.5);
      if (grind) this.b.lerp(this.axis.set(0.05, -0.075 - edge * side * stance * 0.32, -side * 0.568), grind);
      if (press) this.b.lerp(this.axis.set(-side * stance * 0.19, -0.09 - side * stance * 0.27, -side * 0.49), press);
      if (bracing) this.b.lerp(this.axis.set(0.23, -0.25, -side * 0.34), bracing);
      if (thrust) {
        if (side * departure === -sideSign) {
          const liftArm = 0.08 + 0.11 * Math.max(0, edge * sideSign);
          this.b.lerp(this.axis.set(sideSign > 0 ? 0.54 : -0.48, liftArm, side * 0.12), thrust);
          this.bend.lerp(this.axis.set(0.7 * sideSign, 0.28, -side * 0.79), thrust);
        } else this.b.lerp(this.axis.set(-sideSign * 0.32, -0.21, -side * 0.37), thrust);
      }
      if (impact) this.b.lerp(this.axis.set(-0.24 * recoil, -0.095 + 0.3 * recoil * side * stance, -side * 0.47), impact);
      if (tip) {
        // Reach to the loaded edge. The free arm stays out for balance.
        const inside = side === braceSide;
        this.b.lerp(
          this.axis.set(inside ? skid * 0.27 : 0.15, inside ? -0.38 : 0.08 - 0.24 * progress, -side * 0.46),
          tip
        );
      }
      if (flip) this.b.lerp(this.axis.set(-0.02, -0.367, -side * 0.14), flip);
      const holding = front === reach.lead ? grab : 0;
      if (grab && !holding) this.b.lerp(this.target(reach.free, departure), grab * (1 - flip * 0.8));
      // Each hand balances on its own, and is thrown by what hits the board.
      const poise = 1 - Math.max(grab, flip, down);
      this.b.x += limb.reachX.x + Math.sin(time * 2.3 + side * 1.9) * 0.022 * poise;
      this.b.y += limb.reachY.x + (Math.sin(time * 1.7 - side) * 0.018 + lead * side * stance * 0.12) * poise + rebound * 0.1;
      this.b.add(this.a);
      const support = side === braceSide ? reachOut : 0;
      if (support) {
        // Bring the palm in toward the binding as the hips rise.
        const x = toes ? 1.13 - 0.3 * recover : -1.165 + 0.33 * recover;
        this.b.lerp(this.axis.set(x, 0.008 + incline * x - lift + 0.045 * (1 - support), -side * 0.47), support);
        this.bend.lerp(this.axis.set(toes ? -0.55 : 0.14, -0.38, -side * 0.81), support);
      }
      const tracing = edge * side * stance < 0 ? drag : 0;
      if (tracing) {
        // The inside glove follows the snow plane beneath the tipped deck.
        this.b.lerp(this.axis.set(edge * 0.89, 0.191, -side * 0.33), tracing);
        this.bend.lerp(this.axis.set(0.9 * edge, 0, -side * 0.54), tracing);
      }
      if (holding) {
        this.b.lerp(this.target(reach.hand, departure), holding);
        this.bend.lerp(this.target(reach.elbow, departure), holding);
        // Sweep the elbow around the outside of the knee while crossing
        // from the heel side to the toe side of the board.
        if (reach === reaches.indy) {
          const arc = holding * (1 - holding);
          this.b.x += 0.99 * arc;
          this.bend.x += 1.4 * arc;
          this.bend.z -= (3 - 1.3 * stance * departure) * arc * departure;
        }
      }
      if (wipe) this.b.lerp(this.axis.set(front ? -0.45 : 0.48, front ? 0.29 : 0.4, -side * 0.48), wipe);
      const fixed = holding + tracing + support;
      this.solve(sleeve, wrist, ARM, -1, fixed * 0.124);
      this.shrug(limb);
      hand.position.copy(wrist.position);
      const relax = Math.max(0, 1 - fixed);
      hand.quaternion
        .copy(wrist.quaternion)
        .multiply(this.q.setFromAxisAngle(this.axis.set(0.5, 0, side), relax * (0.16 + 0.05 * Math.sin(time * 2.1 + side)) + limb.reachY.x * 1.5));
    }
  }
}
