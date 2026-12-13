import * as T from 'three';
import { mulberry32 } from '../track/prng';
import { height, smooth } from './course';
import { type Rail, rails, railX, railY, RAIL_POP } from './railsModel';
import type { Racer } from './run';

type Point = [number, number, number];

// Each thirty-metre park feature is one rigid mesh, plus its two printed
// faces. Generate the bevels along the same curve the board will follow.
class Surface {
  private positions: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];
  private uv: number[] = [];
  private readonly color = new T.Color();

  quad(a: Point, b: Point, c: Point, d: Point, tint: number, v0 = 0, v1 = 1) {
    const first = this.positions.length / 3;
    this.positions.push(...a, ...b, ...c, ...d);
    this.uv.push(0, v0, 1, v0, 1, v1, 0, v1);
    this.color.setHex(tint);
    for (let j = 0; j < 4; j++) this.colors.push(this.color.r, this.color.g, this.color.b);
    this.indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }

  box(x: number, y: number, d: number, w: number, h: number, l: number, color: number) {
    const corners: Point[] = [];
    for (const dy of [0, h])
      for (const [dx, dz] of [
        [-1, 1],
        [1, 1],
        [1, -1],
        [-1, -1]
      ]) {
        corners.push([x + (dx * w) / 2, y + dy, (dz * l) / 2 - d]);
      }
    for (let j = 0; j < 4; j++) {
      const next = (j + 1) % 4;
      this.quad(corners[j], corners[next], corners[next + 4], corners[j + 4], color);
    }
    this.quad(corners[4], corners[5], corners[6], corners[7], color);
  }

  mesh(material: T.Material) {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2));
    geo.setIndex(this.indices);
    geo.computeVertexNormals();
    const mesh = new T.Mesh(geo, material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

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

function deckMap() {
  return print(128, 2048, (c) => {
    const rand = mulberry32(9183);
    c.fillStyle = '#028598';
    c.fillRect(0, 0, 128, 2048);
    const lip = 2048 * (1 - RAIL_POP);
    c.fillStyle = '#ffbc12';
    c.fillRect(0, 0, 128, lip);
    // Steel coping, oxide, welds, wax streaks and long scratches.
    for (const x of [0, 110]) {
      const tube = c.createLinearGradient(x, 0, x + 18, 0);
      for (const [n, tint] of [
        [0, '#143e51'],
        [0.18, '#789aaf'],
        [0.43, '#edf9ff'],
        [0.72, '#89afbe'],
        [1, '#163242']
      ] as const)
        tube.addColorStop(n, tint);
      c.fillStyle = tube;
      c.fillRect(x, 0, 18, 2048);
    }
    c.fillStyle = '#082536';
    c.fillRect(30, 0, 68, 2048);
    c.fillStyle = '#2d5463';
    c.fillRect(34, 0, 60, 2048);
    for (let y = 90; y < 2048; y += 180) {
      c.fillStyle = '#142633';
      c.fillRect(18, y, 92, 4);
      c.fillStyle = '#e2f1ee';
      for (const x of [21, 101]) c.fillRect(x, y + 9, 6, 6);
    }
    for (let i = 0; i < 1600; i++) {
      c.fillStyle = i % 3 ? 'rgba(235,255,255,.17)' : 'rgba(2,34,53,.29)';
      c.fillRect(rand() * 128, rand() * 2048, 0.5 + rand() * 1.6, rand() * 52);
    }
    for (let y = 106; y < 2040; y += 114) {
      c.strokeStyle = y < lip ? '#ffe369' : '#31ffe3';
      c.lineWidth = 12;
      c.beginPath();
      c.moveTo(41, y + 21);
      c.lineTo(64, y - 17);
      c.lineTo(87, y + 21);
      c.stroke();
    }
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

function build(rail: Rail, metal: T.Material, deck: T.Material, banner: T.Material) {
  const group = new T.Group();
  const steel = new Surface(),
    top = new Surface();
  const point = (d: number, u: number, dy: number): Point => [railX(rail, d) + u, railY(rail, d) + dy, -d];
  const length = rail.end - rail.start;
  const width = (t: number) => 0.49 + 0.42 * (1 - smooth(0, 0.13, t));
  const segments = 50;
  for (let i = 0; i < segments; i++) {
    const t = i / segments,
      u = (i + 1) / segments;
    const a = rail.start + length * t,
      b = rail.start + length * u;
    const w = width(t),
      v = width(u);
    top.quad(point(a, -w, 0), point(a, w, 0), point(b, v, 0), point(b, -v, 0), 0xffffff, t, u);
    const paint = t >= RAIL_POP ? 0xffb411 : 0x00d6c0;
    for (const sign of [-1, 1]) {
      const edge = (y: number, z: number, offset: number, color: number) => {
        steel.quad(
          point(a, sign * (w + offset), y),
          point(b, sign * (v + offset), y),
          point(b, sign * (v + offset), z),
          point(a, sign * (w + offset), z),
          color
        );
      };
      edge(0, -0.056, 0, 0xb0d0dc);
      edge(-0.056, -0.116, 0, paint);
      edge(-0.116, -0.24, -0.04, 0x103b4a);
      edge(-0.24, -0.28, -0.04, paint);
    }
    if (i > 0 && i % 5 === 0) {
      const x = railX(rail, a);
      const low = height(x, a) - 0.13,
        h = railY(rail, a) - low;
      if (h > 0.3) {
        steel.box(x, low, a, 0.97, 0.2, 0.55, 0x142e43);
        steel.box(x, low, a, 0.36, h - 0.04, 0.25, 0x153749);
        steel.box(x, low + 0.2, a, 0.4, 0.08, 0.28, paint);
        steel.box(x, low + h - 0.31, a, 0.91, 0.13, 0.38, 0x245365);
      }
    }
  }

  // Arrow decals follow the entry arc, so even on steep sections they
  // point at the part of the rail that actually catches a grounded rider.
  for (const gap of [3.2, 6, 8.8, 11.6]) {
    const d = rail.start - gap;
    const snow = (u: number, s: number, y: number): Point => {
      const x = railX(rail, d + s) + u;
      return [x, height(x, d + s) + y, -d - s];
    };
    for (const side of [-1, 1]) {
      steel.quad(
        snow(0, 0.12, 0.057),
        snow(1.17 * side, -0.74, 0.057),
        snow(1.17 * side, -0.12, 0.057),
        snow(0, 0.74, 0.057),
        0x092e3c
      );
      steel.quad(
        snow(0, 0.22, 0.074),
        snow(1.06 * side, -0.56, 0.074),
        snow(1.06 * side, -0.16, 0.074),
        snow(0, 0.62, 0.074),
        0x12e3c8
      );
    }
  }

  const d = rail.start + 0.65;
  const x = railX(rail, d) + rail.side * 1.44;
  const y = height(x, d);
  steel.box(x, y - 0.15, d, 0.075, 3.18, 0.075, 0x113040);
  steel.box(x, y - 0.05, d, 0.18, 0.55, 0.18, 0x0ec9b6);
  const flag = new T.Mesh(new T.PlaneGeometry(0.88, 2.64), banner);
  flag.position.set(x + rail.side * 0.45, y + 1.65, -d);
  flag.rotation.y = -rail.side * 0.15;
  group.add(steel.mesh(metal), top.mesh(deck), flag);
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
  constructor() {
    const metal = new T.MeshPhongMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      shininess: 30,
      specular: 0x394f56
    });
    const deck = new T.MeshPhongMaterial({
      map: deckMap(),
      side: T.DoubleSide,
      shininess: 55,
      specular: 0x8caab8
    });
    const banner = new T.MeshBasicMaterial({ map: bannerMap(), side: T.DoubleSide });
    this.features = rails.map((rail) => build(rail, metal, deck, banner));
    this.root.add(...this.features, this.sparks.mesh);
  }
  update(player: Racer, _dt: number, reduced: boolean) {
    for (const rail of rails)
      this.features[rail.index].visible = rail.start < player.d + 155 && rail.end > player.d - 70;
    this.sparks.update(player, reduced);
  }
}
