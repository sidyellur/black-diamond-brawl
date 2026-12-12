import type Phaser from 'phaser';

// Custom block lettering. Each glyph occupies a 70 × 96 design grid.
const glyphs = [
  'M0 0H59L70 11V39L61 47L70 55V85L59 96H0Z M22 18V38H47V18Z M22 56V78H47V56Z',
  'M0 0H58L70 12V52L56 64L71 96H46L32 65H23V96H0Z M23 19V45H47V19Z',
  'M-2 96L15 0H55L72 96H48L45 77H25L22 96Z M27 58H43L37 19H33Z',
  'M0 0H22L26 69L36 16H53L63 69L67 0H89L79 96H51L44 58L38 96H10Z',
  'M0 0H24V75H65V96H0Z'
];

export function titleLogo(scene: Phaser.Scene): void {
  const key = 'circuit-logo';
  if (!scene.textures.exists(key)) {
    const tex = scene.textures.createCanvas(key, 940, 360);
    if (!tex) return;
    const ctx = tex.getContext();
    ctx.scale(2, 2);
    ctx.transform(1.06, -0.038, -0.19, 1, 38, 20);
    ctx.font = '900 44px Arial, sans-serif';
    ctx.fillStyle = '#fff8e6';
    ctx.scale(397 / ctx.measureText('BLACK DIAMOND').width, 1);
    ctx.fillText('BLACK DIAMOND', 0, 34);
    ctx.setTransform(2.12, -0.076, -0.38, 2, 76, 40);
    ctx.translate(0, 44);
    const gold = ctx.createLinearGradient(0, 0, 0, 96);
    gold.addColorStop(0, '#fff28e');
    gold.addColorStop(0.51, '#ffb632');
    gold.addColorStop(0.52, '#ff9c23');
    gold.addColorStop(1, '#ff652a');
    glyphs.forEach((path, i) => {
      const shape = new Path2D(path);
      ctx.save();
      ctx.translate([0, 78, 158, 233, 330][i], 0);
      ctx.fillStyle = '#992c40';
      for (let d = 7; d > 0; d--) {
        ctx.translate(0, d);
        ctx.fill(shape, 'evenodd');
        ctx.translate(0, -d);
      }
      ctx.fillStyle = gold;
      ctx.fill(shape, 'evenodd');
      ctx.restore();
    });
    tex.refresh();
  }
  scene.add.image(27, 59, key).setOrigin(0).setScale(0.5);
}
