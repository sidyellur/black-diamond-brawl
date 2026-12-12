/// <reference types="vite/client" />
import * as THREE from 'three';
import front from './Horizon0.webp?url';
import back from './Horizon1.webp?url';

// The two halves of the high-resolution mountain panorama were rendered
// offline by HorizonBake.cpp. Splitting at the sides keeps the main view
// seamless, and each individual texture fits the 4096px limit on mobile.
const segments = 48;
const rows = 36;

function dome(west: number, url: string): THREE.Mesh {
  const vertices: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  for (let y = 0; y <= rows; y++) {
    const latitude = (y / rows - 0.5) * Math.PI;
    // Only the central 75 degrees need texture. Both polar caps fade
    // to a solid colour in the source image.
    const v = ((latitude * 180) / Math.PI + 33) / 75;
    for (let x = 0; x <= segments; x++) {
      const u = x / segments;
      const longitude = west + u * Math.PI;
      const r = Math.cos(latitude);
      vertices.push(r * Math.sin(longitude), Math.sin(latitude), -r * Math.cos(longitude));
      uv.push(u, v);
      if (x < segments && y < rows) {
        const i = y * (segments + 1) + x;
        const j = i + segments + 1;
        indices.push(i, i + 1, j, j, i + 1, j + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  // Show the clear colour while decoding, avoiding a black first frame.
  const map = new THREE.TextureLoader().load(url, () => {
    mesh.visible = true;
  });
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      map,
      depthWrite: false,
      fog: false,
      toneMapped: false
    })
  );
  mesh.visible = false;
  mesh.renderOrder = -100;
  mesh.frustumCulled = false;
  return mesh;
}

export class Horizon {
  readonly root = new THREE.Group();

  constructor() {
    this.root.add(dome(-Math.PI / 2, front), dome(Math.PI / 2, back));
  }

  update(camera: THREE.PerspectiveCamera): void {
    this.root.position.copy(camera.position);
    this.root.scale.setScalar(camera.far * 0.8);
  }
}
