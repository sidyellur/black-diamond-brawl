import Phaser from 'phaser';
import { DRAW_DISTANCE, SCREEN_W, SEGMENT_LENGTH } from '../config';
import { OBSTACLE_FRAME_SIZE, OBSTACLE_TEXTURE_KEY, TREE_VARIANT_FRAMES } from '../entities/obstacleSprites';
import { themeAtSegment } from '../track/mountain';
import { Segment } from '../track/segment';
import { entityDepth } from './depth';
import { Camera, projectEntity, softClampWidth } from './projectEntity';
import { DrawnSegment } from './RoadRenderer';
import { placeShadow } from './castShadow';

// Two sides at five-segment spacing. Even with 5.7 segments of jitter,
// an 80-segment horizon needs at most 36 sprites per layer.
const RANGE = Math.min(80, DRAW_DISTANCE);
interface SceneryPoint {
  z: number;
  side: number;
  hash: number;
  outer: boolean;
}

/** Evergreen stands are clustered at two lateral depths. Scenery never
 * touches gameplay RNG and always lies beyond the five playable lanes. */
export class SceneryRenderer {
  private readonly inner: Phaser.GameObjects.Sprite[] = [];
  private readonly outer: Phaser.GameObjects.Sprite[] = [];
  private readonly shade: Phaser.GameObjects.Sprite[] = [];
  private readonly scenery: SceneryPoint[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    seed: number,
    segmentCount: number,
    private readonly register: (object: Phaser.GameObjects.GameObject) => void
  ) {
    for (let segment = 9; segment < segmentCount - 4; segment += 5) {
      for (const side of [-1, 1]) {
        let hash = (Math.imul(segment + (side > 0 ? 173 : 0), 0x45d9f3b) ^ seed) >>> 0;
        for (const outer of [false, true]) {
          hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 0;
          const z = (segment + ((hash >>> 8) % 58) / 10) * SEGMENT_LENGTH;
          this.scenery.push({ z, side, hash, outer });
        }
      }
    }
    this.scenery.sort((a, b) => a.z - b.z);
  }

  private acquire(pool: Phaser.GameObjects.Sprite[], index: number): Phaser.GameObjects.Sprite {
    if (!pool[index]) {
      pool[index] = this.scene.add.sprite(0, 0, OBSTACLE_TEXTURE_KEY, 'tree').setOrigin(0.5, 1);
      this.register(pool[index]);
    }
    return pool[index];
  }

  render(track: Segment[], drawn: Map<number, DrawnSegment>, camera: Camera): void {
    let inside = 0, outside = 0, casts = 0;
    let lo = 0;
    let hi = this.scenery.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (this.scenery[mid].z < camera.z) lo = mid + 1;
      else hi = mid;
    }
    const farZ = camera.z + RANGE * SEGMENT_LENGTH;
    for (let index = lo; index < this.scenery.length; index++) {
      const item = this.scenery[index];
      if (item.z > farZ) break;
      const theme = themeAtSegment(track[Math.floor(item.z / SEGMENT_LENGTH)]);
      const h = item.hash;
      // Dense forest, an exposed granite crest, open bowls with distant woods.
      const forest = theme === 'forest';
      const ridge = theme === 'ridge';
      if (!forest && !item.outer && h % 3 !== 0) continue;
      if (!forest && item.outer && h % (ridge ? 5 : 3) !== 0) continue;
      const spread = (h % 100) / 100;
      const lateral = item.outer ? 2.3 + spread * 1.7 : (forest ? 1.42 : 1.67) + spread * 0.55;
      const at = projectEntity(item.side * lateral, item.z, track, drawn, camera);
      if (!at) continue;
      const tree = forest || (item.outer && !ridge);
      const scale = 0.76 + ((h >>> 16) % 137) / 190;
      const width = softClampWidth(at.screenW * scale * (tree ? 1 : ridge ? 1.37 : 0.64), SCREEN_W * 0.7);
      const x = at.screenX, y = at.screenY;
      const dist = (item.z - camera.z) / (RANGE * SEGMENT_LENGTH);
      const alpha = (1 - 0.45 * dist) * Math.min(1, (1 - dist) * 5);
      const frame = tree ? TREE_VARIANT_FRAMES[(h >>> 2) % TREE_VARIANT_FRAMES.length] : 'spur-' + ((h >>> 4) % 3);
      // A tree just offscreen on the sunward side can still shadow the run.
      if (!item.outer && width > 40 && x + width * 1.45 > -60 && x - width * 0.5 < SCREEN_W + 60) {
        placeShadow(this.acquire(this.shade, casts++), frame, x, y, width,
          Math.min(0.85, (width - 40) / 60) * alpha);
      }
      if (x + width * 0.5 < -60 || x - width * 0.5 > SCREEN_W + 60) continue;
      const sprite = item.outer ? this.acquire(this.outer, outside++) : this.acquire(this.inner, inside++);
      const size = width / OBSTACLE_FRAME_SIZE;
      const tall = tree ? (item.outer ? 1.55 : 1.42) : ridge ? 0.6 + (h % 51) * 0.01 : 0.42;
      sprite.setFrame(frame).setOrigin(0.5, 0.97).setVisible(true).setPosition(x, y).setScale(size, size * tall);
      sprite.setDepth(entityDepth(item.z) - 1);
      sprite.setTint(item.outer ? 0x87a4bb : tree ? 0xd7e8f1 : ridge ? 0xd4deed : 0xe4ecf4)
        .setAlpha(alpha * (item.outer ? forest ? 0.8 : 0.66 : 0.95));
    }
    for (let i = inside; i < this.inner.length; i++) this.inner[i].setVisible(false);
    for (let i = outside; i < this.outer.length; i++) this.outer[i].setVisible(false);
    for (let i = casts; i < this.shade.length; i++) this.shade[i].setVisible(false);
  }
}
