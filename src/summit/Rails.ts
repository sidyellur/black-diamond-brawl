import * as T from 'three';
import { mulberry32 } from '../track/prng';
import { lightUniforms } from './Light';
import { height, smooth } from './course';
import { type Rail, rails, railX, railY, RAIL_POP } from './railsModel';
import type { Racer } from './run';
import { type Finish, PAINT, type Point, propMaterial, Shape, SNOW, SNOW_FINISH, STEEL } from './Surfaces';

function print(width: number, height: number, paint: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d')!);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// Low-friction sheet over a steel frame. Hundreds of boards have polished
// the middle, dragged wax along it and worn the paint thin.
function deckMap() {
  return print(128, 2048, (c) => {
    const rand = mulberry32(9183);
    const lip = 2048 * (1 - RAIL_POP);
    c.fillStyle = '#08a0a8';
    c.fillRect(0, 0, 128, 2048);
    c.fillStyle = '#f2a81f';
    c.fillRect(0, 0, 128, lip);
    // Faded blotches first, so the stencils and scratches sit on top.
    for (let i = 0; i < 260; i++) {
      const y = rand() * 2048,
        h = 30 + rand() * 190;
      c.fillStyle = i % 2 ? 'rgba(255,255,255,.035)' : 'rgba(0,28,40,.05)';
      c.fillRect(rand() * 110, y, 10 + rand() * 60, h);
    }
    for (let y = 106; y < 2040; y += 114) {
      c.strokeStyle = y < lip ? '#fff0b0' : '#5cffee';
      c.lineWidth = 13;
      c.beginPath();
      c.moveTo(33, y + 24);
      c.lineTo(64, y - 18);
      c.lineTo(95, y + 24);
      c.stroke();
    }
    for (let i = 0; i < 2100; i++) {
      const x = 64 + (rand() + rand() + rand() - 1.5) * 74;
      c.fillStyle = i % 3 ? 'rgba(226,244,246,' + (0.05 + rand() * 0.16) + ')' : 'rgba(3,34,46,.15)';
      c.fillRect(x, rand() * 2048, 0.4 + rand() * 1.3, 8 + rand() ** 3 * 240);
    }
    // Joints between sheets, each held by four countersunk bolts.
    for (let y = 102; y < 2048; y += 204.8) {
      c.fillStyle = 'rgba(4,20,27,.8)';
      c.fillRect(0, y, 128, 2.5);
      c.fillStyle = 'rgba(255,255,255,.3)';
      c.fillRect(0, y + 2.5, 128, 1);
      for (const x of [10, 113])
        for (const dy of [-11, 10]) {
          c.fillStyle = '#16262c';
          c.fillRect(x, y + dy, 5, 6);
          c.fillStyle = '#d4dfe0';
          c.fillRect(x + 1, y + dy + 1, 3, 3);
        }
    }
    const shade = c.createLinearGradient(0, 0, 128, 0);
    shade.addColorStop(0, 'rgba(0,20,28,.42)');
    shade.addColorStop(0.09, 'rgba(0,20,28,0)');
    shade.addColorStop(0.91, 'rgba(0,20,28,0)');
    shade.addColorStop(1, 'rgba(0,20,28,.42)');
    c.fillStyle = shade;
    c.fillRect(0, 0, 128, 2048);
  });
}

function bannerMap() {
  return print(192, 576, (c) => {
    c.fillStyle = '#092b39';
    c.fillRect(0, 0, 192, 576);
    c.fillStyle = '#12e3c8';
    c.fillRect(0, 0, 192, 116);
    c.fillRect(0, 478, 192, 98);
    c.fillRect(0, 0, 10, 576);
    c.fillRect(182, 0, 10, 576);
    c.strokeStyle = '#062d38';
    c.lineWidth = 18;
    for (const y of [55, 516]) {
      c.beginPath();
      c.moveTo(42, y + 32);
      c.lineTo(96, y - 14);
      c.lineTo(150, y + 32);
      c.stroke();
    }
    c.translate(96, 294);
    c.rotate(-Math.PI / 2);
    c.fillStyle = 'white';
    c.font = 'italic 900 114px Arial';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('RAIL', 0, 4, 306);
  });
}

const COPING: Finish = { color: 0xe3eaec, layer: STEEL, rough: 0.24, metal: 0.72, tile: 1.6 };
const CYAN: Finish = { color: 0x08bdb2, layer: PAINT, rough: 0.36, tile: 1.7, frost: 0.2 };
const AMBER: Finish = { color: 0xf2a313, layer: PAINT, rough: 0.36, tile: 1.7, frost: 0.2 };
const FRAME: Finish = { color: 0x4d5a61, layer: STEEL, rough: 0.5, metal: 0.55, tile: 1.1, frost: 0.62 };
const DYE: Finish = { color: 0x10cbbd, layer: SNOW, rough: 0.9, tile: 0.9 };
const DYE_EDGE: Finish = { color: 0x0b5a6c, layer: SNOW, rough: 0.9, tile: 0.9 };

const SEGMENTS = 50;
const POP_SEGMENT = Math.round(SEGMENTS * RAIL_POP);

/** Coping, skirt and box beam, all swept along the curve the board follows. */
function chassis(s: Shape, rail: Rail, width: (t: number) => number) {
  const length = rail.end - rail.start;
  const sweep = (sign: number, from: number, to: number, section: [out: number, dy: number][]) =>
    s.sheet(
      section.map(([out, dy]) => {
        const row: Point[] = [];
        for (let i = from; i <= to; i++) {
          const t = i / SEGMENTS,
            d = rail.start + length * t;
          row.push([railX(rail, d) + sign * (width(t) + out), railY(rail, d) + dy, -d]);
        }
        return sign > 0 ? row : row.reverse();
      })
    );
  for (const sign of [-1, 1]) {
    s.use(COPING);
    sweep(sign, 0, SEGMENTS, [[0.006, -0.098], [0.04, -0.084], [0.055, -0.048], [0.038, -0.013], [0, 0]]);
    s.use(CYAN);
    sweep(sign, 0, POP_SEGMENT, [[-0.012, -0.245], [0.004, -0.235], [0.004, -0.09]]);
    s.use(AMBER);
    sweep(sign, POP_SEGMENT, SEGMENTS, [[-0.012, -0.245], [0.004, -0.235], [0.004, -0.09]]);
    s.use(FRAME, 0x2c363c);
    sweep(sign, 0, SEGMENTS, [[-0.2, -0.37], [-0.13, -0.36], [-0.13, -0.235]]);
  }
}

/** A splayed trestle, bolted under the beam and dug into the snow. */
function trestle(s: Shape, rail: Rail, d: number, paint: Finish) {
  const x = railX(rail, d),
    top = railY(rail, d) - 0.3;
  if (top - height(x, d) < 0.05) return;
  s.use(FRAME).box(x, top - 0.02, -d, 0.86, 0.1, 0.2);
  const feet: Point[] = [];
  for (const f of [-1, 1]) {
    const foot = x + f * 0.68,
      ground = height(foot, d);
    s.use(FRAME).rod([x + f * 0.32, top, -d], [foot, ground - 0.2, -d], 0.045, 0.045, 7);
    s.use(paint).rod([x + f * 0.36, top - 0.05, -d], [x + f * 0.42, top - 0.17, -d], 0.058, 0.058, 7);
    feet.push([foot, ground, -d]);
    // Snow packed around each foot by the shapers' shovels.
    const ring = (r: number, y: number): Point[] =>
      Array.from({ length: 9 }, (_, i) => {
        const t = (i / 9) * Math.PI * 2,
          k = r * (1 + 0.18 * Math.sin(i * 2.4 + d));
        return [foot + Math.cos(t) * k, ground + y, -d - Math.sin(t) * k * 1.25];
      });
    s.use(SNOW_FINISH).sheet([ring(0.5, -0.12), ring(0.34, 0.05), ring(0.14, 0.13), ring(0.01, 0.15)], true);
  }
  const mid = (a: Point, k: number): Point => [x + (a[0] - x) * k, top + (a[1] - top) * k, a[2]];
  s.use(FRAME).rod(mid(feet[0], 0.78), mid(feet[1], 0.78), 0.028, 0.028, 5);
}

/** The shaped snow that leads onto the feature and buries its first metres.
 * It never rises above the deck, which alone decides where a board rides. */
function lead(s: Shape, rail: Rail, width: (t: number) => number) {
  const reach = 5.4,
    steps = 9;
  const length = rail.end - rail.start;
  s.use(SNOW_FINISH);
  for (const sign of [-1, 1]) {
    const rows = [
      [0.95, -0.1, 0],
      [0.62, 0.04, 0.16],
      [0.3, 0, 0.66],
      [0.06, 0, 1]
    ].map(([out, lift, share], j) => {
      const row: Point[] = [];
      for (let i = 0; i <= steps; i++) {
        const q = i / steps,
          d = rail.start - 0.5 + (reach + 0.5) * q;
        const u = Math.max(0, (d - rail.start) / length);
        const x = railX(rail, d) + sign * (width(u) + out * (0.55 + 0.45 * Math.min(1, q * 4)) * (1 + 0.1 * Math.sin(i * 2.1 + j)));
        const ground = height(x, d),
          deck = railY(rail, d) - 0.1;
        const fill = share * (1 - smooth(0.52, 1, q));
        row.push([x, ground + lift + Math.max(0, deck - ground) * fill - (q === 1 ? 0.12 : 0), -d]);
      }
      return sign > 0 ? row : row.reverse();
    });
    s.sheet(rows);
  }
  const lip: Point[][] = [-1.3, -0.7, 0.02].map((s0, j) => {
    const d = rail.start + s0;
    return [-1, -0.5, 0, 0.5, 1].map((u): Point => {
      const x = railX(rail, d) + u * (1.12 + (j === 2 ? -0.18 : 0));
      return [x, height(x, d) + [-0.06, 0.02, 0.034][j], -d];
    });
  });
  s.sheet(lip);
}

function arrows(s: Shape, rail: Rail) {
  // Dyed arrows follow the entry arc, so even on steep sections they
  // point at the part of the rail that actually catches a grounded rider.
  for (const gap of [3.2, 6, 8.8, 11.6]) {
    const d = rail.start - gap;
    const snow = (u: number, t: number, y: number): Point => {
      const x = railX(rail, d + t) + u;
      return [x, height(x, d + t) + y, -d - t];
    };
    for (const side of [-1, 1]) {
      const chevron = (finish: Finish, tip: number, wide: number, grow: number, y: number) => {
        const p = [snow(0, tip - grow, y), snow(wide * side, tip - 0.8 - grow, y), snow(wide * side, tip - 0.4 + grow, y), snow(0, tip + 0.4 + grow, y)];
        s.use(finish).face(side > 0 ? p : p.reverse());
      };
      chevron(DYE_EDGE, 0.22, 1.17, 0.1, 0.066);
      chevron(DYE, 0.22, 1.06, 0, 0.082);
    }
  }
}

function build(rail: Rail, metal: T.Material, deck: T.Material, banner: T.Material, flags: Record<number, T.BufferGeometry>) {
  const group = new T.Group();
  const s = new Shape();
  const length = rail.end - rail.start;
  const width = (t: number) => 0.49 + 0.42 * (1 - smooth(0, 0.13, t));
  chassis(s, rail, width);
  for (let i = 5; i < SEGMENTS; i += 5) trestle(s, rail, rail.start + (length * i) / SEGMENTS, i < POP_SEGMENT ? CYAN : AMBER);
  lead(s, rail, width);
  arrows(s, rail);

  // The riding surface itself. Rows are sampled from the same functions as
  // the physics, so the board never floats over it or sinks in.
  const position: number[] = [],
    normal: number[] = [],
    uv: number[] = [],
    index: number[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const t = i / SEGMENTS,
      d = rail.start + length * t,
      w = width(t);
    const x = railX(rail, d),
      y = railY(rail, d);
    const slope = (railY(rail, d + 0.1) - railY(rail, d - 0.1)) / 0.2,
      n = Math.hypot(1, slope);
    for (const f of [-1, 1]) {
      position.push(x + f * w, y, -d);
      normal.push(0, 1 / n, slope / n);
      uv.push((f + 1) / 2, t);
    }
    const k = i * 2;
    if (i) index.push(k - 2, k - 1, k + 1, k - 2, k + 1, k);
  }
  const top = new T.BufferGeometry();
  top.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  top.setAttribute('normal', new T.Float32BufferAttribute(normal, 3));
  top.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  top.setIndex(index);

  const d = rail.start + 0.65;
  const x = railX(rail, d) + rail.side * 1.44;
  const y = height(x, d);
  s.use(FRAME, 0x2c363c).rod([x, y - 0.3, -d], [x, y + 3.1, -d], 0.038, 0.026, 7, true);
  s.use(CYAN).rod([x, y - 0.1, -d], [x, y + 0.5, -d], 0.085, 0.085, 8, true);
  const flag = new T.Mesh(flags[rail.side], banner);
  flag.position.set(x, y + 1.65, -d);
  flag.rotation.y = -rail.side * 0.15;
  const frame = new T.Mesh(s.geometry(), metal),
    sheet = new T.Mesh(top, deck);
  for (const mesh of [frame, sheet]) mesh.castShadow = mesh.receiveShadow = true;
  group.add(frame, sheet, flag);
  return group;
}

const SPARKS = 22;
class Filings {
  private readonly positions = new Float32Array(SPARKS * 9);
  readonly mesh: T.Mesh;
  constructor() {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(this.positions, 3).setUsage(T.DynamicDrawUsage));
    const rgb: number[] = [];
    for (let i = 0; i < SPARKS; i++) rgb.push(1, 0.83, 0.32, 1, 0.46, 0.05, 0.96, 0.25, 0.015);
    geo.setAttribute('color', new T.Float32BufferAttribute(rgb, 3));
    this.mesh = new T.Mesh(
      geo,
      new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, depthWrite: false })
    );
    this.mesh.frustumCulled = false;
  }
  update(player: Racer, reduced: boolean) {
    const ride = player.grind;
    this.mesh.visible = !!ride && !reduced;
    if (!ride || reduced) return;
    // Deterministic ballistic traces in the wake of the sliding board. A
    // replay can seek directly into a grind without a particle warm-up.
    for (let i = 0; i < SPARKS; i++) {
      const t = (player.d * 0.4 + i * 0.618034) % 1;
      const d = player.d - 0.04 - t * 1.73;
      const side = i % 2 ? 1 : -1;
      const dx = side * (0.38 + t * (0.3 + 0.48 * Math.abs(Math.sin(i * 18.1))));
      const x = railX(ride.rail, d) + dx;
      const y = railY(ride.rail, d) + 0.05 + t * (1 - t) * (0.4 + (i % 5) * 0.25);
      const k = i * 9,
        w = 0.018 * (1 - t);
      this.positions[k] = x;
      this.positions[k + 1] = y + w;
      this.positions[k + 2] = -d;
      this.positions[k + 3] = x - side * w;
      this.positions[k + 4] = y - w;
      this.positions[k + 5] = -d;
      this.positions[k + 6] = x + side * w * 7;
      this.positions[k + 7] = y + w * 5;
      this.positions[k + 8] = -d + w * 14;
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
  }
}

export class Rails {
  readonly root = new T.Group();
  private readonly features: T.Group[];
  private readonly sparks = new Filings();
  private readonly flutter = { value: 1 };
  constructor() {
    const deck = new T.MeshStandardMaterial({ map: deckMap(), roughness: 0.4, metalness: 0.12 });
    const print = bannerMap();
    // Sun shines through the cloth, so it keeps some of its own light.
    const banner = new T.MeshStandardMaterial({
      map: print,
      emissiveMap: print,
      emissive: 0x8a8a8a,
      roughness: 0.85,
      side: T.DoubleSide
    });
    banner.onBeforeCompile = (shader) => {
      shader.uniforms.windTime = lightUniforms.windTime;
      shader.uniforms.flutter = this.flutter;
      shader.vertexShader = ('uniform float windTime, flutter;\n' + shader.vertexShader).replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float slack = abs(position.x) * flutter;
        transformed.z += slack * (.13 * sin(windTime * 5.3 - abs(position.x) * 5. + position.y * 1.7 + modelMatrix[3].z)
          + .05 * sin(windTime * 11.7 + position.y * 4.3));`
      );
    };
    banner.customProgramCacheKey = () => 'summit-rail-banner';
    const cloth = (side: number) => new T.PlaneGeometry(0.88, 2.64, 5, 7).translate(side * 0.45, 0, 0);
    const flags = { [-1]: cloth(-1), 1: cloth(1) };
    this.features = rails.map((rail) => build(rail, propMaterial(), deck, banner, flags));
    this.root.add(...this.features, this.sparks.mesh);
  }
  update(player: Racer, _dt: number, reduced: boolean) {
    for (const rail of rails)
      this.features[rail.index].visible = rail.start < player.d + 155 && rail.end > player.d - 70;
    this.flutter.value = reduced ? 0 : 1;
    this.sparks.update(player, reduced);
  }
}
