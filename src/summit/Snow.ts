import * as T from 'three';
import { mulberry32 } from '../track/prng';
import { center, gates, height, LENGTH, lips, smooth, type Gate } from './course';

// Two scales of groomer ridges, old board lines and wind scours. A tiled
// surface in metre coordinates keeps texture travelling past the boots.
function snowMap() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  const rng = mulberry32(6566);
  const frame = c.createImageData(1024, 1024);
  for (let y = 0; y < 1024; y++)
    for (let x = 0; x < 1024; x++) {
      const i = 4 * (y * 1024 + x);
      const k = (x * Math.PI) / 512,
        t = (y * Math.PI) / 512;
      const ridge = Math.sin(128 * k + Math.cos(7 * k) * 0.5 + 0.3 * Math.sin(t * 2));
      const f =
        223 + 6 * ridge + 5 * Math.sin(19 * k + Math.sin(4 * t)) + 5 * Math.cos(24 * k - t) + 25 * (rng() - 0.5);
      frame.data[i] = f - 4;
      frame.data[i + 1] = f - 1;
      frame.data[i + 2] = f;
      frame.data[i + 3] = 255;
    }
  c.putImageData(frame, 0, 0);
  for (let i = 0; i < 19; i++) {
    const mid = 1024 * rng(),
      width = (rng() - 0.5) * 430,
      phase = rng() * Math.PI * 2;
    for (let j = -1; j <= 1; j++) {
      c.beginPath();
      for (let y = 0; y <= 1024; y += 4)
        c.lineTo(j * 1024 + mid + width * Math.sin((y * Math.PI) / 512 + phase), y);
      c.strokeStyle = 'rgba(78,125,167,.10)';
      c.lineWidth = 3 + rng() * 9;
      c.stroke();
      c.strokeStyle = 'rgba(255,255,255,.48)';
      c.lineWidth = 2;
      c.stroke();
    }
  }
  const tex = new T.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}
function ground(root: T.Group) {
  const sections: { mesh: T.Mesh; near: T.BufferGeometry; far: T.BufferGeometry }[] = [];
  const texture = snowMap();
  const mat = new T.MeshStandardMaterial({ vertexColors: true, map: texture, roughness: 0.93 });
  // Concentrate triangles where a board can actually touch the snow.
  const xs = [-86, -80, -75, -55, -40, -31, -25, -22, -20];
  for (let i = -36; i <= 36; i++) xs.push(i * 0.5);
  xs.push(20, 22, 25, 31, 40, 55, 75, 80, 86);
  // Distant patches share the same vertex attributes and seam vertices.
  // One index buffer skips intermediate rows beyond the visible play area.
  const subset: number[] = [];
  for (let j = 4; j <= 80; j += 4)
    for (let i = 1; i < xs.length; i++) {
      const k = j * xs.length + i,
        prev = k - 4 * xs.length;
      subset.push(prev - 1, prev, k, prev - 1, k, k - 1);
    }
  const farIndex = new T.Uint16BufferAttribute(subset, 1);
  for (let start = -60; start < LENGTH + 240; start += 60) {
    const positions: number[] = [],
      colors: number[] = [],
      indices: number[] = [],
      uv: number[] = [];
    const cols = xs.length;
    for (let j = 0; j <= 80; j++) {
      const d = start + j * 0.75;
      for (let i = 0; i < cols; i++) {
        const u = xs[i],
          x = u + center(d),
          a = Math.abs(u);
        const y = height(x, d);
        positions.push(x, y, -d);
        uv.push(u / 15, d / 24);
        const mottling =
          Math.sin(1.12 * x + 0.3 * d) * Math.cos(x * 0.7 - d * 0.31) + 0.55 * Math.sin(x * 4.7 + d * 0.6);
        const powder = smooth(9.5, 13, a + 0.65 * mottling);
        const offpiste = smooth(11, 19, a);
        const light =
          0.92 + 0.021 * mottling + 0.04 * Math.sin(0.36 * x + 0.063 * d) + 0.11 * powder - 0.23 * offpiste;
        colors.push(light * 0.97, light, light * (1.04 + 0.07 * offpiste));
        if (j && i) {
          const k = j * cols + i;
          indices.push(k - cols - 1, k - cols, k, k - cols - 1, k, k - 1);
        }
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const patch = new T.Mesh(geo, mat);
    patch.receiveShadow = true;
    const far = new T.BufferGeometry();
    for (const [key, attribute] of Object.entries(geo.attributes)) far.setAttribute(key, attribute);
    far.setIndex(farIndex);
    root.add(patch);
    sections.push({ mesh: patch, near: geo, far });
  }
  return sections;
}

function cloth(text: string, long = false) {
  const cv = document.createElement('canvas');
  cv.width = long ? 1024 : 128;
  cv.height = long ? 128 : 512;
  const c = cv.getContext('2d')!;
  const w = cv.width,
    h = cv.height;
  c.fillStyle = long ? '#102335' : '#ff591c';
  c.fillRect(0, 0, w, h);
  c.fillStyle = long ? '#ff8133' : '#fff4d7';
  for (const x of [0, w - 12]) c.fillRect(x, 0, 12, h);
  c.translate(w / 2, h / 2);
  if (!long) c.rotate(-Math.PI / 2);
  c.fillStyle = '#fff';
  c.font = 'italic 900 ' + (long ? 77 : 65) + 'px Arial';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, 0, 3, long ? 930 : 450);
  const map = new T.CanvasTexture(cv);
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshBasicMaterial({ map, side: T.DoubleSide });
}

export class Snow {
  readonly root = new T.Group();
  private readonly markers: { d: number; group: T.Group }[] = [];
  private readonly arches: { g: Gate; flags: T.Mesh[] }[] = [];
  private readonly flag = cloth('◆  B D B');
  private readonly clear = new T.MeshBasicMaterial({ color: 0x76ffe2, side: T.DoubleSide });
  private readonly leg = new T.MeshStandardMaterial({ color: 0x14212b });
  private readonly blue = new T.MeshBasicMaterial({ color: 0x0b79ba });
  private readonly orange = new T.MeshBasicMaterial({ color: 0xff5917 });
  private readonly box = new T.BoxGeometry();
  private readonly plane = new T.PlaneGeometry(1, 1);
  private readonly sections = ground(this.root);
  constructor() {
    for (const g of gates) {
      const group = this.group(g.d),
        flags: T.Mesh[] = [];
      for (const side of [-1, 1]) {
        const x = g.x + side * g.half,
          y = height(x, g.d);
        this.bar(group, this.leg, x, y + 1.25, g.d, 0.065, 3, 0.065);
        const panel = new T.Mesh(this.plane, this.flag);
        panel.scale.set(0.54, 2.16, 1);
        panel.position.set(x + side * 0.28, y + 1.62, -g.d);
        panel.rotation.y = side * 0.14;
        group.add(panel);
        flags.push(panel);
        this.bar(group, this.orange, x, y + 0.18, g.d, 0.13, 0.55, 0.13);
      }
      this.arches.push({ g, flags });
    }
    // Low blue whiskers mark the boundary between packed snow and powder.
    for (let d = 8; d < LENGTH; d += 22) {
      const group = this.group(d);
      for (const side of [-1, 1]) {
        const x = center(d) + side * 11.5,
          y = height(x, d);
        this.bar(group, this.leg, x, y + 0.45, d, 0.06, 1.15, 0.06);
        this.bar(group, this.blue, x, y + 0.93, d, 0.105, 0.43, 0.105);
      }
    }
    const jump = cloth('AIR  ↑');
    for (const lip of lips) {
      const group = this.group(lip.d);
      const edges = new T.InstancedMesh(this.box, this.blue, 26);
      const edge = new T.Object3D();
      edges.count = 0;
      group.add(edges);
      for (const side of [-1, 1]) {
        const x = lip.x + side * 3,
          y = height(x, lip.d);
        this.bar(group, this.leg, x, y + 1.2, lip.d, 0.075, 3.55, 0.075);
        const flag = new T.Mesh(this.plane, jump);
        flag.scale.set(0.66, 2.5, 1);
        flag.position.set(x + side * 0.34, y + 1.65, -lip.d);
        group.add(flag);
        for (let k = 0; k < 13; k++) {
          const d = lip.d - k * 0.75;
          const a = new T.Vector3(x, height(x, d) + 0.035, -d);
          const b = new T.Vector3(x, height(x, d - 0.75) + 0.035, 0.75 - d);
          edge.position.lerpVectors(a, b, 0.5);
          edge.scale.set(0.19, 0.028, a.distanceTo(b));
          edge.lookAt(b);
          edge.updateMatrix();
          edges.setMatrixAt(edges.count++, edge.matrix);
        }
      }
    }
    const finish = this.group(LENGTH);
    const x = center(LENGTH),
      y = height(x, LENGTH);
    for (const side of [-1, 1]) this.bar(finish, this.orange, x + side * 15, y + 3, LENGTH, 0.6, 11, 0.7);
    this.bar(finish, this.leg, x, y + 7, LENGTH, 30, 2.6, 0.65);
    const header = new T.Mesh(this.plane, cloth('◆   FINISH   /   BLACK DIAMOND   ◆', true));
    header.scale.set(21, 2.5, 1);
    header.position.set(x, y + 7, 0.34 - LENGTH);
    finish.add(header);
  }
  private group(d: number) {
    const group = new T.Group();
    this.markers.push({ d, group });
    this.root.add(group);
    return group;
  }
  private bar(
    parent: T.Group,
    material: T.Material,
    x: number,
    y: number,
    d: number,
    w: number,
    h: number,
    l: number
  ) {
    const mesh = new T.Mesh(this.box, material);
    mesh.scale.set(w, h, l);
    mesh.position.set(x, y, -d);
    parent.add(mesh);
  }
  update(d: number, passed: Set<number>, orbit: boolean) {
    const rear = orbit ? 232 : 12;
    for (let i = 0; i < this.sections.length; i++) {
      const patch = this.sections[i],
        distance = (i - 1) * 60 - d;
      patch.mesh.visible = distance + 60 >= -rear && distance < 232;
      if (patch.mesh.visible) patch.mesh.geometry = distance < 51 && distance > -100 ? patch.near : patch.far;
    }
    for (const m of this.markers) m.group.visible = m.d > d - rear && m.d < d + 144;
    for (const a of this.arches)
      for (const flag of a.flags) flag.material = passed.has(a.g.d) ? this.clear : this.flag;
  }
}
