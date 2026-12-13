import Phaser from 'phaser';
import { SCREEN_H, SCREEN_W } from '../config';
import { SKY, mix } from './palette';
import { generateMountainTextures, MOUNTAIN_LAYERS, SKY_DETAILS_KEY } from './mountainArt';
import { DEPTH } from './depth';

// The gradient and cloud textures are painted once at boot.
const SKY_TEXTURE_KEY = 'sky-gradient';

/** Fraction of screen height the horizon sits at. The road's own vanishing
 *  point is SCREEN_H/2; the sky is generated to run well past it so the haze
 *  band always has gradient underneath it however the terrain moves. */
const HORIZON_FRACTION = 0.62;

/** Fine enough for a smooth 30px transition, while keeping a single Graphics
 * object and avoiding runtime texture uploads or per-frame colour math. */
const HAZE_STRIPS = 32;

/**
 * Builds the sky gradient texture. Called once from `BootScene`; no-ops if it
 * already exists, matching the convention the sprite generators use.
 */
export function generateSkyTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(SKY_TEXTURE_KEY)) {
    return;
  }

  const h = SCREEN_H;
  const tex = scene.textures.createCanvas(SKY_TEXTURE_KEY, 1, h);
  if (!tex) {
    return;
  }
  const ctx = tex.getContext();

  for (let y = 0; y < h; y++) {
    ctx.fillStyle = `#${skyColorAt(y / h).toString(16).padStart(6, '0')}`;
    ctx.fillRect(0, y, 1, 1);
  }

  tex.refresh();
}

/**
 * Sky colour at a normalised screen height (0 = top of screen, 1 = bottom).
 * Exported so the fog can sample the same curve the sky is drawn from —
 * sampling fog from the sky itself is what makes distance read as a shift in
 * colour temperature instead of a grey wash laid over everything.
 */
export function skyColorAt(screenFraction: number): number {
  const t = Math.max(0, screenFraction);
  if (t < 0.24) return mix(0x1a517f, 0x62b6e8, t / 0.24);
  if (t < 0.36) return mix(0x62b6e8, 0xbde7f8, (t - 0.24) / 0.12);
  if (t < 0.46) return mix(0xbde7f8, 0xfffde9, (t - 0.36) / 0.1);
  return mix(0xfffde9, SKY.murk, Math.min(1, (t - 0.46) / 0.15));
}

/** Fog colour for geometry at the far plane — sampled from the sky right at
 *  the horizon, so distant snow converges on the air in front of it. */
const HORIZON_FOG_COLOR = skyColorAt(HORIZON_FRACTION - 0.012);
export function horizonFogColor(): number {
  return HORIZON_FOG_COLOR;
}

/** A few cached texture layers make the mountains richer without rebuilding
 * hundreds of paths every frame. TileSprite wraps in either direction, so a
 * right-hand bend can never scroll the entire range out of view. */
export class SkyRenderer {
  private readonly sky: Phaser.GameObjects.Image;
  private readonly details: Phaser.GameObjects.Image;
  private readonly mountains: Phaser.GameObjects.TileSprite[] = [];
  private readonly graphics: Phaser.GameObjects.Graphics;
  private readonly hazeColors = Array.from({ length: HAZE_STRIPS }, (_, i) =>
    mix(HORIZON_FOG_COLOR, SKY.murk, (i + 0.5) / (HAZE_STRIPS * 2)));

  private vistaX?: number;

  constructor(private readonly scene: Phaser.Scene) {
    generateMountainTextures(scene);
    this.sky = scene.add.image(SCREEN_W / 2, SCREEN_H / 2, SKY_TEXTURE_KEY);
    this.sky.setDisplaySize(SCREEN_W + 160, SCREEN_H + 96);
    this.sky.setScrollFactor(0);

    this.details = scene.add.image(0, 0, SKY_DETAILS_KEY).setOrigin(0);
    if (scene.sys?.settings.key === "TitleScene") this.details.setFlipX(true);
    for (const layer of MOUNTAIN_LAYERS) {
      this.mountains.push(scene.add.tileSprite(
        -64, layer.top, SCREEN_W + 128, layer.height, layer.key
      ).setOrigin(0));
    }
    this.graphics = scene.add.graphics();
    this.setDepth(DEPTH.BACKDROP);
  }

  /** Every object must be excluded from the HUD camera. */
  get displayObjects(): Phaser.GameObjects.GameObject[] {
    return [this.sky, this.details, ...this.mountains, this.graphics];
  }

  setDepth(depth: number): void {
    this.sky.setDepth(depth);
    this.details.setDepth(depth + 1);
    this.mountains.forEach((mountain, i) => mountain.setDepth(depth + 2 + i));
    this.graphics.setDepth(depth + 2 + this.mountains.length);
  }

  /** The same curve and lateral-camera parallax used by the road. Clouds and
   * sun stay still, while nearer ridges move more quickly. */
  render(curveOffset: number, camX: number, topScreenY: number, grade = 0): void {
    // A crest can hide the far bend in one frame. Ease the panorama to its
    // new bearing to keep the skyline continuous.
    const dt = Math.min(80, this.scene.game?.loop?.delta ?? 1000 / 60);
    this.vistaX = this.vistaX === undefined ? curveOffset :
      this.vistaX + (curveOffset - this.vistaX) * (1 - Math.exp(-dt / 125));
    const pitch = Math.atan(grade) * 140;
    this.details.y = -pitch * 0.7;
    this.sky.y = SCREEN_H / 2 - Math.min(36, pitch * 0.54);
    for (let i = 0; i < this.mountains.length; i++) {
      const layer = MOUNTAIN_LAYERS[i];
      this.mountains[i].y = layer.top - pitch * (0.68 + i * 0.16);
      this.mountains[i].tilePositionX =
        this.vistaX * layer.parallax + camX * layer.parallax * 0.015;
    }
    this.graphics.clear();
    this.drawHazeBand(topScreenY);
  }

  /**
   * Fills from the mountain bases down to wherever the snow actually starts.
   *
   * This band is what removes the hard seam the road used to end on. Because
   * it is drawn to the road's *measured* top edge rather than to a fixed
   * horizon, it closes the gap on flat ground, over a crest, and mid-climb
   * alike — the three cases where a constant horizon line falls apart.
   */
  private drawHazeBand(topScreenY: number): void {
    const horizonY = SCREEN_H * HORIZON_FRACTION;
    const bandTop = Math.min(horizonY - 10, topScreenY - 30);
    const bandBottom = Math.max(topScreenY + 2, bandTop + 2);

    // Haze builds toward the measured snow edge, including flat ground where
    // that edge is ABOVE the nominal backdrop horizon. Sample each narrow
    // strip at its midpoint. These translucent rectangles must not overlap:
    // the old +1px bleed composited the haze twice at every boundary and drew
    // bright horizontal scanlines, especially visible at high crests.
    for (let i = 0; i < HAZE_STRIPS; i++) {
      const t0 = i / HAZE_STRIPS;
      const midpoint = (i + 0.5) / HAZE_STRIPS;
      const y0 = bandTop + (bandBottom - bandTop) * t0;
      const y1 = bandTop + (bandBottom - bandTop) * ((i + 1) / HAZE_STRIPS);
      const density = midpoint * midpoint * (3 - 2 * midpoint);
      this.graphics.fillStyle(this.hazeColors[i], 0.014 + density * 0.986);
      this.graphics.fillRect(-64, y0, SCREEN_W + 128, y1 - y0);
    }
  }
}
