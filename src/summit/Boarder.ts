import {
  BufferGeometry,
  Color,
  Euler,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3
} from 'three';
import { SLAM_PROGRESS } from './Contact';
import { smooth } from './course';
import type { Grab } from './Freestyle';

type Vec = [number, number, number];
// Height, left/right radius, front/back radius, front offset, lateral offset.
type Ring = [number, number, number, number?, number?];
type Paint = number | Color;
const ink = 0x122033,
  sole = 0x0a1421,
  steel = 0x86a2af;
const pants = 0x233951,
  knee = 0x364b63,
  pearl = 0xf5f7f5,
  amber = 0xff9120;
const tone = (color: Paint, n: number) => new Color(color).multiplyScalar(n);
const tau = 2 * Math.PI;

/** A rigid part, including all its details, shares one indexed mesh and draw. */
class Part {
  private pos: number[] = [];
  private color: number[] = [];
  private ix: number[] = [];
  private matrix = new Matrix4();
  private v = new Vector3();
  private c = new Color();

  constructor(readonly low: boolean) {}

  place(at: Vec = [0, 0, 0], angle: Vec = [0, 0, 0]): void {
    this.matrix.makeRotationFromEuler(new Euler(...angle, 'YXZ')).setPosition(...at);
  }
  private add(p: Vec, color: Paint): number {
    this.v.set(...p).applyMatrix4(this.matrix);
    this.pos.push(this.v.x, this.v.y, this.v.z);
    this.c.set(color);
    this.color.push(this.c.r, this.c.g, this.c.b);
    return this.pos.length / 3 - 1;
  }
  private connect(a: number, b: number, c: number, d: number) {
    this.ix.push(a, b, c, b, d, c);
  }
  quad(a: Vec, b: Vec, c: Vec, d: Vec, color: Paint): void {
    this.connect(this.add(a, color), this.add(b, color), this.add(c, color), this.add(d, color));
  }

  /** Tailored cylindrical sections. A partial sweep makes a stripe or patch
   * which stays flush to the shell, even across a change of radius. */
  shell(rings: Ring[], color: Paint | Paint[], slices = 14, start = 0, end = tau): void {
    const full = end - start >= tau;
    const n = this.low ? Math.max(full ? 6 : 1, Math.ceil(slices * 0.52)) : slices;
    const stride = full ? n : n + 1;
    let previous = 0;
    rings.forEach(([y, w, d, z = 0, x = 0], i) => {
      const row = this.pos.length / 3;
      const paint = Array.isArray(color) ? color[i] : color;
      for (let j = 0; j < stride; ++j) {
        const a = start + (j * (end - start)) / n;
        this.add([x + w * Math.sin(a), y, z + d * Math.cos(a)], paint);
      }
      if (i)
        for (let j = 0; j < n; ++j) {
          const k = (j + 1) % stride;
          this.connect(previous + j, previous + k, row + j, row + k);
        }
      previous = row;
    });
    if (!full) return;
    // Flat ends keep hems and soles crisp.
    for (const i of [0, rings.length - 1]) {
      const [y, w, d, z = 0, x = 0] = rings[i];
      const paint = Array.isArray(color) ? color[i] : color;
      const center = this.add([x, y, z], paint);
      for (let j = 0; j < n; j++) {
        const a = (tau * j) / n;
        this.add([x + w * Math.sin(a), y, z + d * Math.cos(a)], paint);
      }
      for (let j = 0; j < n; j++) {
        const a = center + j + 1,
          b = center + ((j + 1) % n) + 1;
        if (i) this.ix.push(center, a, b);
        else this.ix.push(center, b, a);
      }
    }
  }

  /** Rounded equipment pads and stitching. */
  pad([x, y, z]: Vec, [w, h, d]: Vec, color: Paint, sides = 8): void {
    this.shell(
      [
        [y - h, w * 0.65, d * 0.65, z, x],
        [y - h * 0.55, w, d, z, x],
        [y + h * 0.55, w, d, z, x],
        [y + h, w * 0.65, d * 0.65, z, x]
      ],
      color,
      sides
    );
  }
  mesh(mat: MeshStandardMaterial): Mesh {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.color, 3));
    g.setIndex(this.ix);
    g.computeVertexNormals();
    const mesh = new Mesh(g, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

function deck(b: Part, paint: number): void {
  // A sidecut, a slightly cambered waist and rockered tips, in metres.
  const sections: Vec[] = [
    [-0.81, 0.083, 0.018],
    [-0.797, 0.076, 0.081],
    [-0.767, 0.058, 0.125],
    [-0.718, 0.031, 0.149],
    [-0.634, 0.011, 0.153],
    [-0.512, 0.009, 0.148],
    [-0.28, 0.009, 0.135],
    [0, 0.012, 0.127],
    [0.28, 0.009, 0.135],
    [0.512, 0.009, 0.148],
    [0.634, 0.012, 0.153],
    [0.714, 0.03, 0.148],
    [0.761, 0.052, 0.122],
    [0.789, 0.066, 0.075],
    [0.798, 0.07, 0.018]
  ];
  for (let i = 1; i < sections.length; ++i) {
    const [s, y, a] = sections[i - 1],
      [e, h, c] = sections[i];
    const top = i < 5 || i > 10 ? paint : i === 5 || i === 10 ? pearl : ink;
    b.quad([a, y + 0.009, s], [-a, y + 0.009, s], [c, h + 0.009, e], [-c, h + 0.009, e], top);
    b.quad(
      [-a, y - 0.009, s],
      [a, y - 0.009, s],
      [-c, h - 0.009, e],
      [c, h - 0.009, e],
      i > 5 && i < 10 ? paint : ink
    );
    for (const k of [-1, 1]) {
      b.quad(
        [k * a, y - 0.009 * k, s],
        [k * a, y + 0.009 * k, s],
        [k * c, h - 0.009 * k, e],
        [k * c, h + 0.009 * k, e],
        sole
      );
      if (!b.low)
        b.quad(
          [k * a + 0.004 - k * 0.004, y + 0.01, s],
          [k * a - 0.004 - k * 0.004, y + 0.01, s],
          [k * c + 0.004 - k * 0.004, h + 0.01, e],
          [k * c - 0.004 - k * 0.004, h + 0.01, e],
          k > 0 ? pearl : amber
        );
    }
  }
  for (const k of [-1, 1]) {
    b.place();
    const [tip, height, radius] = sections[k > 0 ? sections.length - 1 : 0];
    b.quad(
      [-k * radius, height - 0.009, tip],
      [k * radius, height - 0.009, tip],
      [-k * radius, height + 0.009, tip],
      [k * radius, height + 0.009, tip],
      sole
    );
    for (let i = 0; i < 3; ++i) {
      const z = (0.539 + i * 0.032) * k;
      b.quad(
        [0.075, 0.022, z - 0.023],
        [-0.075, 0.022, z + 0.023],
        [0.075, 0.022, z - 0.008],
        [-0.075, 0.022, z + 0.038],
        i === 1 ? amber : ink
      );
    }
    // Duck stance, with an outward turn of each foot.
    b.place([0, 0, 0.286 * k], [0, Math.PI / 2 - 0.235 * k, 0]);
    b.shell(
      [
        [0.018, 0.074, 0.157],
        [0.035, 0.08, 0.163],
        [0.053, 0.073, 0.156]
      ],
      sole,
      10
    );
    b.shell(
      [
        [0.052, 0.068, 0.153],
        [0.065, 0.072, 0.148]
      ],
      steel,
      10
    );
    b.shell(
      [
        [0.065, 0.068, 0.15],
        [0.109, 0.07, 0.145],
        [0.14, 0.075, 0.101, -0.026],
        [0.185, 0.073, 0.081, -0.052],
        [0.25, 0.073, 0.08, -0.06]
      ],
      ink,
      10
    );
    // Highback, ankle harness and toe strap.
    b.shell(
      [
        [0.05, 0.078, 0.161],
        [0.13, 0.083, 0.174],
        [0.218, 0.071, 0.168],
        [0.233, 0.047, 0.163]
      ],
      knee,
      8,
      1.87,
      4.42
    );
    b.shell(
      [
        [0.09, 0.081, 0.168],
        [0.123, 0.082, 0.146]
      ],
      sole,
      8,
      -1.58,
      1.58
    );
    b.shell(
      [
        [0.127, 0.083, 0.105, -0.008],
        [0.167, 0.083, 0.095, -0.032]
      ],
      paint,
      8,
      -1.6,
      1.6
    );
    if (!b.low) {
      for (const side of [-1, 1]) {
        b.pad([side * 0.074, 0.142, -0.012], [0.012, 0.016, 0.024], steel);
        b.pad([side * 0.072, 0.083, 0.088], [0.013, 0.012, 0.02], amber);
      }
    }
  }
}

function shellJacket(b: Part, color: number): void {
  const folds = tone(color, 0.62),
    trim = tone(color, 1.23);
  b.shell(
    [
      [-0.068, 0.18, 0.128],
      [-0.038, 0.202, 0.147],
      [0.015, 0.208, 0.156],
      [0.065, 0.196, 0.15, 0.006],
      [0.084, 0.205, 0.152],
      [0.127, 0.184, 0.138, -0.004],
      [0.207, 0.181, 0.143],
      [0.316, 0.209, 0.157],
      [0.388, 0.221, 0.156, 0.002],
      [0.439, 0.205, 0.132],
      [0.478, 0.144, 0.111],
      [0.497, 0.075, 0.083]
    ],
    [folds, folds, color, color, trim, folds, color, color, color, color, folds, ink],
    20
  );
  // Contrasting hem and a bonded shoulder yoke.
  b.shell(
    [
      [-0.068, 0.182, 0.13],
      [-0.052, 0.2, 0.146]
    ],
    ink,
    18
  );
  b.shell(
    [
      [0.348, 0.224, 0.17],
      [0.413, 0.235, 0.161],
      [0.459, 0.195, 0.15],
      [0.49, 0.114, 0.106]
    ],
    ink,
    20
  );
  b.shell(
    [
      [0.335, 0.218, 0.166],
      [0.348, 0.224, 0.17]
    ],
    pearl,
    20
  );
  // Double-layer hood, gathered behind the neck.
  b.shell(
    [
      [0.31, 0.057, 0.04, -0.134],
      [0.362, 0.133, 0.081, -0.119],
      [0.427, 0.169, 0.116, -0.102],
      [0.492, 0.167, 0.141, -0.077],
      [0.516, 0.133, 0.108, -0.071]
    ],
    [folds, folds, color, trim, folds],
    16
  );
  b.shell(
    [
      [0.443, 0.139, 0.128],
      [0.491, 0.152, 0.143],
      [0.545, 0.124, 0.116]
    ],
    folds,
    16
  );
  b.shell(
    [
      [0.505, 0.115, 0.118],
      [0.57, 0.105, 0.098]
    ],
    ink,
    14
  );
  // White mountain badge centred on the back panel.
  for (const k of [-1, 1]) {
    const mark = (y: number, width: number, paint: Paint) => {
      const center: Vec = [0, y, -0.16],
        tip: Vec = [k * width, y - width * 0.83, -0.147];
      const base: Vec = [0, y - 0.031, -0.16],
        end: Vec = [k * width, y - width * 0.83 - 0.03, -0.147];
      if (k > 0) b.quad(center, tip, base, end, paint);
      else b.quad(tip, center, end, base, paint);
    };
    mark(0.264, 0.079, pearl);
    mark(0.214, 0.051, ink);
  }
  if (b.low) return;
  b.shell(
    [
      [-0.056, 0.21, 0.156],
      [0.115, 0.208, 0.156],
      [0.21, 0.194, 0.15],
      [0.35, 0.216, 0.164],
      [0.46, 0.213, 0.151],
      [0.539, 0.128, 0.129]
    ],
    ink,
    2,
    -0.035,
    0.035
  );
  for (const k of [-1, 1]) {
    const a = k * 0.83;
    b.shell(
      [
        [-0.018, 0.217, 0.162],
        [0.085, 0.215, 0.162],
        [0.203, 0.192, 0.15]
      ],
      ink,
      2,
      a - 0.035,
      a + 0.035
    );
    b.pad([k * 0.139, 0.191, 0.104], [0.009, 0.016, 0.008], pearl);
  }
  b.shell(
    [
      [0.272, 0.205, 0.154],
      [0.286, 0.21, 0.154]
    ],
    ink,
    6,
    0.2,
    0.78
  );
  b.pad([0.062, 0.286, 0.151], [0.009, 0.017, 0.007], amber);
  b.shell(
    [
      [0.45, 0.176, 0.128, -0.11],
      [0.462, 0.173, 0.133, -0.1]
    ],
    trim,
    16,
    1.4,
    4.9
  );
}

function helmet(b: Part, color: number): void {
  // Hooded balaclava, helmet liner, shell, goggles and strap.
  b.shell(
    [
      [-0.124, 0.073, 0.069, 0.039],
      [-0.089, 0.104, 0.107, 0.029],
      [-0.035, 0.127, 0.137],
      [0.058, 0.128, 0.139]
    ],
    ink,
    16
  );
  b.shell(
    [
      [-0.058, 0.099, 0.105, 0.054],
      [-0.028, 0.125, 0.151, 0.011],
      [0.058, 0.13, 0.155],
      [0.118, 0.098, 0.118]
    ],
    sole,
    16
  );
  b.shell(
    [
      [-0.027, 0.14, 0.157, -0.01],
      [0.022, 0.151, 0.171, -0.009],
      [0.085, 0.15, 0.176, -0.002],
      [0.129, 0.132, 0.158],
      [0.16, 0.098, 0.12],
      [0.181, 0.05, 0.063],
      [0.184, 0.019, 0.02]
    ],
    [steel, pearl, pearl, pearl, pearl, pearl, pearl],
    20
  );
  b.shell(
    [
      [-0.029, 0.145, 0.163, -0.01],
      [0.001, 0.153, 0.174, -0.008]
    ],
    knee,
    18
  );
  b.shell(
    [
      [0.002, 0.155, 0.177, -0.006],
      [0.047, 0.159, 0.181, -0.005]
    ],
    sole,
    20
  );
  // Curved mirror, with a painted horizon carried in vertex colors.
  b.shell(
    [
      [-0.044, 0.136, 0.189, 0.009],
      [0.012, 0.15, 0.204, 0.008],
      [0.07, 0.148, 0.196, 0.008]
    ],
    ink,
    14,
    -1.31,
    1.31
  );
  b.shell(
    [
      [-0.034, 0.136, 0.198, 0.012],
      [-0.01, 0.147, 0.208, 0.012],
      [0.004, 0.151, 0.211, 0.013],
      [0.017, 0.151, 0.213, 0.013],
      [0.061, 0.15, 0.198, 0.013]
    ],
    [0x1974a4, 0x43d6e9, 0xc0f4fa, 0x1377bd, 0x103466],
    14,
    -1.23,
    1.23
  );
  for (const k of [-1, 1]) {
    b.pad([k * 0.121, -0.039, -0.026], [0.028, 0.062, 0.066], ink);
    b.pad([k * 0.158, 0.024, 0.004], [0.009, 0.016, 0.041], color);
    if (!b.low) {
      b.pad([k * 0.066, 0.162, 0.031], [0.01, 0.007, 0.028], knee);
      b.pad([k * 0.129, 0.09, -0.08], [0.006, 0.009, 0.02], sole);
      b.pad([k * 0.054, 0.071, -0.165], [0.022, 0.007, 0.012], ink);
    }
  }
  b.pad([0, 0.026, -0.189], [0.039, 0.016, 0.006], pearl);
  b.pad([0, 0.026, -0.195], [0.023, 0.011, 0.003], color);
}

function arm(b: Part, upper: boolean, color: number): void {
  const shadow = tone(color, 0.62);
  if (upper) {
    b.shell(
      [
        [-0.04, 0.047, 0.054],
        [0.012, 0.079, 0.085],
        [0.063, 0.087, 0.088],
        [0.084, 0.08, 0.084],
        [0.193, 0.095, 0.102],
        [0.283, 0.098, 0.101],
        [0.329, 0.077, 0.084],
        [0.348, 0.046, 0.044]
      ],
      [shadow, color, color, shadow, color, color, color, color],
      12
    );
    b.shell(
      [
        [0.165, 0.097, 0.104],
        [0.186, 0.098, 0.105]
      ],
      pearl,
      12
    );
    b.shell(
      [
        [0.19, 0.099, 0.106],
        [0.25, 0.102, 0.109],
        [0.297, 0.096, 0.102],
        [0.339, 0.073, 0.077],
        [0.352, 0.04, 0.042]
      ],
      ink,
      12
    );
  } else {
    b.shell(
      [
        [-0.01, 0.061, 0.059],
        [0.048, 0.076, 0.075],
        [0.065, 0.069, 0.069],
        [0.091, 0.079, 0.081],
        [0.162, 0.074, 0.077],
        [0.209, 0.088, 0.082],
        [0.225, 0.076, 0.079],
        [0.259, 0.08, 0.086],
        [0.297, 0.067, 0.069],
        [0.312, 0.045, 0.054]
      ],
      [shadow, color, shadow, color, color, color, shadow, color, color, shadow],
      12
    );
    b.shell(
      [
        [-0.018, 0.066, 0.063],
        [0.014, 0.077, 0.072],
        [0.031, 0.074, 0.071]
      ],
      ink,
      12
    );
    // A mitten, with thumb and knuckle reinforcement.
    b.shell(
      [
        [-0.164, 0.026, 0.025, 0.021],
        [-0.147, 0.049, 0.035, 0.018],
        [-0.097, 0.058, 0.043],
        [-0.057, 0.053, 0.044],
        [-0.009, 0.049, 0.044],
        [0.012, 0.043, 0.041]
      ],
      sole,
      10
    );
    b.pad([0.05, -0.073, 0.01], [0.023, 0.051, 0.025], knee);
    b.pad([0, -0.081, -0.038], [0.042, 0.032, 0.012], knee);
    if (!b.low) {
      b.pad([0, -0.087, -0.051], [0.031, 0.006, 0.004], steel);
      b.shell(
        [
          [0.016, 0.078, 0.077],
          [0.025, 0.077, 0.076]
        ],
        amber,
        12
      );
    }
  }
}

function leg(b: Part, upper: boolean) {
  if (upper) {
    b.shell(
      [
        [-0.044, 0.069, 0.064],
        [0.013, 0.11, 0.116],
        [0.085, 0.118, 0.13],
        [0.124, 0.114, 0.117],
        [0.17, 0.123, 0.14],
        [0.283, 0.129, 0.143],
        [0.373, 0.125, 0.138],
        [0.435, 0.083, 0.077]
      ],
      [ink, knee, pants, ink, pants, pants, pants, ink],
      14
    );
    b.shell(
      [
        [-0.039, 0.086, 0.082],
        [0.011, 0.116, 0.119],
        [0.076, 0.119, 0.14]
      ],
      [ink, knee, pants],
      8,
      -1.4,
      1.4
    );
    if (!b.low)
      for (const k of [-1, 1]) {
        b.pad([k * 0.114, 0.231, 0.009], [0.029, 0.09, 0.098], knee);
        b.pad([k * 0.132, 0.285, 0.007], [0.015, 0.019, 0.101], ink);
        b.pad([k * 0.144, 0.284, 0.046], [0.003, 0.009, 0.02], amber);
      }
  } else {
    b.shell(
      [
        [0.005, 0.103, 0.094],
        [0.043, 0.111, 0.109],
        [0.063, 0.097, 0.096],
        [0.102, 0.108, 0.11],
        [0.162, 0.096, 0.108],
        [0.23, 0.1, 0.108],
        [0.286, 0.091, 0.097],
        [0.347, 0.103, 0.114],
        [0.394, 0.105, 0.112],
        [0.452, 0.071, 0.07]
      ],
      [sole, knee, ink, pants, pants, pants, ink, pants, knee, ink],
      14
    );
    b.shell(
      [
        [-0.002, 0.11, 0.101],
        [0.028, 0.115, 0.113]
      ],
      sole,
      12
    );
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
/** Articulated rider in board coordinates. The host owns all root transforms.
 * Legs are solved from fixed bindings and a moving pelvis. Arms use the same
 * two-link construction to reach the chosen edge or tip with the correct hand. */
export class Boarder {
  readonly root = new Group();
  private readonly torso: Mesh;
  private readonly head: Mesh;
  private readonly hips: Mesh;
  private readonly limbs: { side: number; ankle: Vector3; thigh: Mesh; shin: Mesh; sleeve: Mesh; wrist: Mesh }[];
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly joint = new Vector3();
  private readonly direction = new Vector3();
  private readonly bend = new Vector3();
  private readonly axis = new Vector3();
  private readonly q = new Quaternion();
  private readonly angle = new Euler();

  constructor(jacket = 0xfa5518, board = 0x20cbdb, low = false) {
    const fabric = new MeshStandardMaterial({ vertexColors: true, roughness: 0.84 });
    const hard = new MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.07 });
    const build = (name: string, draw: (b: Part) => void, mat = fabric) => {
      const batch = new Part(low);
      draw(batch);
      const mesh = batch.mesh(mat);
      mesh.name = name;
      this.root.add(mesh);
      return mesh;
    };
    build('Snowboard', (b) => deck(b, board), hard);
    this.head = build('Helmet', (b) => helmet(b, jacket), hard);
    this.torso = build('Shell', (b) => shellJacket(b, jacket));
    this.hips = build('Bib', (b) => {
      b.shell(
        [
          [-0.105, 0.11, 0.09],
          [-0.055, 0.167, 0.127],
          [0.024, 0.168, 0.123],
          [0.109, 0.144, 0.107]
        ],
        pants
      );
    });
    this.limbs = [-1, 1].map((side) => ({
      side,
      ankle: new Vector3(-0.044, 0.138, -side * 0.286),
      thigh: build('Thigh', (b) => leg(b, true)),
      shin: build('Shin', (b) => leg(b, false)),
      sleeve: build('Sleeve', (b) => arm(b, true, jacket)),
      wrist: build('Glove', (b) => arm(b, false, jacket))
    }));
    this.pose({ time: 0, edge: 0, tuck: 0, air: 0, grab: 0, load: 0, speed: 0, wipe: 0 });
  }

  private link(mesh: Mesh, start: Vector3, end: Vector3, length: number): void {
    this.axis.subVectors(end, start);
    mesh.position.copy(start);
    mesh.scale.y = this.axis.length() / length;
    mesh.quaternion.setFromUnitVectors(up, this.axis.normalize());
  }

  private solve(upper: Mesh, lower: Mesh, length: number, glove = 0) {
    // A grab constrains the palm instead of the wrist. Solve two rigid
    // segments of different lengths and place the wrist back up the arm.
    const d = this.direction.subVectors(this.b, this.a).normalize();
    const span = Math.min(this.a.distanceTo(this.b), length * 1.994 + glove);
    const elbow = span * 0.5 - (glove * (2 * length + glove)) / (2 * Math.max(span, 0.001));
    const radius = Math.sqrt(Math.max(0, length * length - elbow * elbow));
    this.bend.addScaledVector(d, -d.dot(this.bend)).normalize();
    this.joint.copy(this.a).addScaledVector(d, elbow).addScaledVector(this.bend, radius);
    this.b.copy(this.a).addScaledVector(d, span);
    if (glove) this.b.lerp(this.joint, glove / (length + glove));
    this.link(upper, this.joint, this.a, length);
    this.link(lower, this.b, this.joint, length);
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
    const vibration = (Math.sin(time * 9) + Math.sin(time * 13.5) * 0.38) * 0.011 * cruise * (1 - air);
    const flex = Math.sin(time * 2.8) * 0.012 + vibration;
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
    this.hips.rotation.set(0, facing(1.76, stance), -0.066 * edge * stance, 'YXZ');
    this.torso.position.copy(hip);
    const yaw = 2.11 + tuck * 0.26 - edge * 0.069 + thrust * 0.63 - grind * 0.47 + tip * 0.23;
    this.torso.rotation.set(
      0.265 + 0.34 * absorb + 0.16 * wipe + flex + flip * 0.44 - 0.17 * grind,
      facing(yaw, stance),
      stance * (-0.135 - tuck * 0.21 + 0.12 * grind + press * 0.29),
      'YXZ'
    );
    const chest = this.torso.quaternion;
    // The board is already banked in a carve. Unload some of the lean
    // as the shoulder rotates to keep the rider over the bindings.
    const lean = edge * (0.26 - 0.18 * thrust) + 0.66 * check + 0.29 * recoil + 0.58 * skid;
    chest.premultiply(this.q.setFromAxisAngle(this.axis.set(0, 0, 1), -lean));
    if (drag) chest.slerp(this.attitude(stance, edge * (edge > 0 ? 0.83 : 0.61), 1.88, -0.24), drag);
    if (fold) {
      const twist = toes ? 1.97 : 2.35;
      chest.slerp(this.attitude(stance, toes ? 0.94 : -0.37, twist, toes ? 0.02 : -0.23), fold);
    }
    if (grab) chest.slerp(this.attitude(departure, ...reach.chest), grab);
    this.head.position.set(0, 0.61, 0.025).applyQuaternion(chest).add(hip);
    this.head.rotation.set(
      0.092 + tuck * 0.21 + wipe * 0.4 + flip * 0.72 + 0.14 * preload - 0.08 * impact,
      facing(2.81 - 0.43 * edge + 0.04 * Math.sin(time * 1.8) - 0.62 * check - 1.18 * grind, stance),
      stance * (edge * 0.18 - 0.17 * check - 0.11 * recoil - 0.17 * skid),
      'YXZ'
    );
    if (fold) this.head.quaternion.slerp(this.attitude(stance, toes ? 0.43 : 0.12, 2.57, -0.13), fold);
    if (grab) this.head.quaternion.slerp(this.attitude(departure, ...reach.gaze), grab);

    for (const { side, ankle, thigh, shin, sleeve, wrist } of this.limbs) {
      this.a
        .set(side * 0.105, -0.01, 0)
        .applyQuaternion(this.hips.quaternion)
        .add(hip);
      this.b.copy(ankle);
      this.bend.set(1, 0.09 + 0.25 * grab, -side * (0.37 + 0.28 * absorb + 0.11 * grab) - 0.155 * stance * (1 - grab));
      if (down) this.bend.lerp(this.axis.set(1, toes ? -0.132 : 1.3, -side * 0.78), down);
      this.solve(thigh, shin, 0.422);

      const lead = side * departure > 0;
      const forward = (1 + side * stance) * 0.5;
      this.a
        .set(side * 0.196, 0.39, 0.003)
        .applyQuaternion(chest)
        .add(hip);
      // The arms trail at speed, flare for take-off and touch-down, then
      // pull close to the knees to reduce the moment of inertia in a flip.
      const spread = Math.abs(edge) * 0.196 + air * 0.135 + 0.13 * Math.max(load, brace);
      this.b.set(
        0.13 + edge * 0.14 + Math.sin(time * 3.1 + side) * 0.04 - forward * 0.37,
        -0.466 + spread * 0.91 + flex,
        -side * (0.293 + spread) + stance * (tuck * 0.305 + preload * 0.22)
      );
      this.b.x -= edge * (edge < 0 ? 0.43 - 0.75 * forward : 0.26 * forward);
      if (edge < 0) this.b.y -= edge * 0.1 * forward;
      this.bend.set(-1, -0.17, -side * 0.62);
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
      if (impact) this.b.lerp(this.axis.set(-0.24 * recoil, -0.095, -side * 0.47), impact);
      if (tip) {
        // Reach to the loaded edge. The free arm stays out for balance.
        const inside = side === braceSide;
        this.b.lerp(
          this.axis.set(inside ? skid * 0.27 : 0.15, inside ? -0.38 : 0.08 - 0.24 * progress, -side * 0.46),
          tip
        );
      }
      if (flip) this.b.lerp(this.axis.set(-0.02, -0.367, -side * 0.14), flip);
      const holding = lead === reach.lead ? grab : 0;
      if (grab && !holding) this.b.lerp(this.target(reach.free, departure), grab * (1 - flip * 0.8));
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
      if (wipe) this.b.lerp(this.axis.set(lead ? -0.45 : 0.48, lead ? 0.29 : 0.4, -side * 0.48), wipe);
      this.solve(sleeve, wrist, 0.303, (holding + tracing + support) * 0.124);
    }
  }
}
