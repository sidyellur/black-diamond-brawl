import Phaser from 'phaser';
import { MAX_ENTITY_SCREEN_FRACTION, SCREEN_W } from '../config';
import { DEPTH } from './depth';
import { softClampWidth } from './projectEntity';
import { RIDER_SHADOW_KEY, SHADOW_SIZE, SHADOW_TEXTURE_KEY } from './shadowSprite';
import { placeShadow } from './castShadow';

/**
 * Pooled contact shadows.
 *
 * Each shadow is its own sprite rather than one batched Graphics pass: a
 * single batched layer would have one depth, so a near entity's shadow would
 * draw over a *far* entity's body. Per-sprite shadows sit in their own depth
 * band below all entities, which sorts correctly against everything.
 */
export class ShadowRenderer {
  private readonly pool: Phaser.GameObjects.Sprite[] = [];
  private readonly scene: Phaser.Scene;
  private readonly onCreate?: (obj: Phaser.GameObjects.GameObject) => void;
  private used = 0;
  private readonly silhouettes: Phaser.GameObjects.Sprite[] = [];
  private riders = 0;

  constructor(scene: Phaser.Scene, onCreate?: (obj: Phaser.GameObjects.GameObject) => void) {
    this.scene = scene;
    this.onCreate = onCreate;
  }

  /** Call once per frame before any `draw` calls. */
  begin(): void {
    this.used = 0;
    this.riders = 0;
  }

  /**
   * @param screenX  where the object stands
   * @param groundY  the road surface Y under it — NOT the sprite's own Y, so
   *                 an airborne rider's shadow stays on the ground
   * @param widthPx  the object's on-screen width
   * @param height01 Rider jump fraction. Omit for ordinary contact shadows.
   *                 the shadow so altitude is readable
   */
  draw(screenX: number, groundY: number, widthPx: number, height01?: number): void {
    const lift = height01 ?? 0;
    const sprite = this.acquire(this.used++);
    // A shadow shrinks as its caster rises — the size gap is what communicates
    // height, more than the vertical offset does.
    const shrink = 1 - lift * 0.45;
    const w = softClampWidth(widthPx * 1.05 * shrink, SCREEN_W * MAX_ENTITY_SCREEN_FRACTION);
    sprite.setDisplaySize(w, w * 0.5);
    sprite.setPosition(screenX, groundY);
    sprite.setAlpha((1 - lift * 0.55) * 0.9);
    sprite.setVisible(true);
    if (height01 === undefined || widthPx < 15) return;
    let mask = this.silhouettes[this.riders];
    if (!mask) {
      mask = this.scene.add.sprite(0, 0, RIDER_SHADOW_KEY);
      this.silhouettes[this.riders] = mask;
      this.onCreate?.(mask);
    }
    this.riders++;
    const alpha = Math.min(1, (widthPx - 15) / 32) * (1 - lift * 0.36);
    placeShadow(mask, lift > 0 ? 'jump' : 'ground', screenX + widthPx * lift * 0.58,
      groundY + widthPx * lift * 0.22, widthPx * 0.83, alpha);
  }

  /** Hides any shadow not drawn this frame. */
  end(): void {
    for (let i = this.riders; i < this.silhouettes.length; i++) this.silhouettes[i].setVisible(false);
    for (let i = this.used; i < this.pool.length; i++) {
      this.pool[i].setVisible(false);
    }
  }

  private acquire(index: number): Phaser.GameObjects.Sprite {
    let sprite = this.pool[index];
    if (!sprite) {
      sprite = this.scene.add.sprite(0, 0, SHADOW_TEXTURE_KEY);
      sprite.setOrigin(0.5, 0.5);
      sprite.setDepth(DEPTH.SHADOW);
      this.pool[index] = sprite;
      this.onCreate?.(sprite);
    }
    return sprite;
  }

  get frameSize(): number {
    return SHADOW_SIZE;
  }
}
