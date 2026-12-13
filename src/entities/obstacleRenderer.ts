import Phaser from 'phaser';
import { placeShadow } from '../render/castShadow';
import { MAX_ENTITY_SCREEN_FRACTION, SCREEN_W, SEGMENT_LENGTH } from '../config';
import { entityDepth } from '../render/depth';
import { ShadowRenderer } from '../render/ShadowRenderer';
import { Camera, projectEntity, softClampWidth } from '../render/projectEntity';
import { DrawnSegment } from '../render/RoadRenderer';
import { Segment } from '../track/segment';
import { obstacleLaneFraction, Obstacle, ObstacleKind } from './obstacle';
import { OBSTACLE_FRAME_SIZE, OBSTACLE_FRAMES, OBSTACLE_TEXTURE_KEY, TREE_VARIANT_FRAMES } from './obstacleSprites';

// On-screen width of each obstacle as a fraction of the projected road
// half-width at its depth — so obstacles scale naturally with the road.
const WIDTH_FRACTION: Record<ObstacleKind, number> = {
  tree: 0.42,
  rock: 0.34,
  mogul: 0.5
};


/**
 * Draws all visible obstacles each frame (design-spec §3.5/§3.6). Pools Phaser
 * sprites (obstacles far outnumber what's ever on-screen: only ~a draw-distance
 * window is visible at once) and, per frame, projects every obstacle with the
 * shared entity-projection helper, hides those culled/crest-clipped, positions/
 * scales the rest, and depth-sorts them far-to-near.
 */
export class ObstacleRenderer {
  private readonly pool: Phaser.GameObjects.Sprite[] = [];
  private readonly casts: Phaser.GameObjects.Sprite[] = [];
  private readonly scene: Phaser.Scene;
  /** Called for every sprite the pool creates. The pool grows lazily
   *  mid-race, so a UI camera must be told to ignore each new sprite as it
   *  appears or it renders twice — once in the world, once over the HUD. */
  private readonly onCreate?: (obj: Phaser.GameObjects.GameObject) => void;

  constructor(scene: Phaser.Scene, onCreate?: (obj: Phaser.GameObjects.GameObject) => void) {
    this.scene = scene;
    this.onCreate = onCreate;
  }

  render(
    obstacles: Obstacle[],
    track: Segment[],
    drawnSegments: Map<number, DrawnSegment>,
    camera: Camera,
    shadows?: ShadowRenderer
  ): void {
    let used = 0, castCount = 0;

    for (const obstacle of obstacles) {
      const projected = projectEntity(
        obstacleLaneFraction(obstacle),
        obstacle.z,
        track,
        drawnSegments,
        camera
      );
      if (!projected) {
        continue; // behind camera, beyond draw distance, or crest-clipped
      }

      const sprite = this.acquire(used++);
      // Stable world placement selects art only: projection, size and collision
      // geometry remain identical for every conifer variant.
      const variant = Math.abs(Math.floor(obstacle.z / SEGMENT_LENGTH) + obstacle.lane * 7) % TREE_VARIANT_FRAMES.length;
      const frame = obstacle.kind === 'tree' ? TREE_VARIANT_FRAMES[variant] : OBSTACLE_FRAMES[obstacle.kind];
      sprite.setFrame(frame);
      // Origin bottom-centre plants the base on the projected road surface.
      const widthPx = softClampWidth(
        projected.screenW * WIDTH_FRACTION[obstacle.kind],
        SCREEN_W * MAX_ENTITY_SCREEN_FRACTION
      );
      const scale = widthPx / OBSTACLE_FRAME_SIZE;
      sprite.setScale(scale, obstacle.kind === 'tree' ? scale * 1.38 : scale);
      sprite.setPosition(projected.screenX, projected.screenY);
      // Nearer (smaller world-Z) → higher depth → drawn on top (far-to-near).
      sprite.setDepth(entityDepth(obstacle.z));
      sprite.setVisible(true);
      // Moguls are part of the surface, so they cast no separate shadow —
      // their own shading already carries one.
      if (shadows && obstacle.kind !== 'mogul') {
        shadows.draw(projected.screenX, projected.screenY, widthPx * 0.75);
        if (widthPx > 19) {
          let cast = this.casts[castCount];
          if (!cast) {
            this.casts[castCount] = cast = this.scene.add.sprite(0, 0, OBSTACLE_TEXTURE_KEY);
            this.onCreate?.(cast);
          }
          placeShadow(cast, frame, projected.screenX, projected.screenY, widthPx, Math.min(1, (widthPx - 19) / 35));
          castCount++;
        }
      }
    }

    for (let i = castCount; i < this.casts.length; i++) this.casts[i].setVisible(false);
    // Hide any pooled sprites not used this frame.
    for (let i = used; i < this.pool.length; i++) {
      this.pool[i].setVisible(false);
    }
  }

  private acquire(index: number): Phaser.GameObjects.Sprite {
    let sprite = this.pool[index];
    if (!sprite) {
      sprite = this.scene.add.sprite(0, 0, OBSTACLE_TEXTURE_KEY, OBSTACLE_FRAMES.tree);
      sprite.setOrigin(0.5, 1);
      this.pool[index] = sprite;
      this.onCreate?.(sprite);
    }
    return sprite;
  }
}
