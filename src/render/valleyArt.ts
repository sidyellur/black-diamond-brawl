// A distant valley floor seen between the foothills. The repeating skyline
// hides the edge of the tile and the lake comes into view on steep pitches.
export function paintValley(c: CanvasRenderingContext2D, width: number, random: () => number): void {
  c.save();
  c.globalCompositeOperation = 'source-over';
  const poly = (fill: string, ...coords: number[]) => {
    c.fillStyle = fill;
    c.beginPath();
    for (let i = 0; i < coords.length; i += 2) c.lineTo(coords[i], coords[i + 1]);
    c.closePath();
    c.fill();
  };
  const water = c.createLinearGradient(0, 88, 0, 160);
  water.addColorStop(0, '#b4d4e3');
  water.addColorStop(0.32, '#79bed5');
  water.addColorStop(1, '#448cb6');
  c.fillStyle = water;
  c.fillRect(0, 88, width, 168);
  for (let i = 0; i < 340; i++) {
    c.fillStyle = 'rgba(248,255,255,0.45)';
    c.fillRect(random() * width, 90 + random() * 64, 4 + random() * 48, 0.8);
  }
  // Successively closer headlands, with snowfields, treelines and chalets.
  for (let layer = 0; layer < 3; layer++) {
    const base = [82, 110, 148][layer];
    const ridge = (x: number) => {
      const a = x / width * Math.PI * 2;
      return base + Math.sin(a * 2 + layer * 4) * (9 + layer * 13) +
        4 * Math.cos(a * 9 - layer) + 2 * Math.sin(a * 16);
    };
    const shade = ['#94b8ce', '#759fbc', '#4d7896'][layer];
    for (let i = 0; i < width; i += 4) {
      const y = ridge(i), end = ridge(i + 4);
      poly(shade, i, y, i + 4, end, i + 4, end + 6, i, y + 6);
      const h = 1 + random() * (2 + layer * 3);
      poly(shade, i - 2, y + 1, i + 1, y - h, i + 4, y + 1);
      c.fillStyle = layer ? '#d0e4ef' : '#dcebf2';
      c.fillRect(i, y + 4, 4, 3 + random() * 2);
      if (layer === 0) c.fillRect(i, y + 6, 4, Math.max(0, 90 - y));
      if (layer > 0) c.fillRect(i, y + 6, 4, 148);
    }
    if (layer === 0) continue;
    for (let center = 90 + layer * 58; center < width - 30; center += 253) {
      for (let j = 0; j < 11; j++) {
        const x = center + random() * 80 - 40;
        const y = ridge(x) + random() * 5 + 5;
        const w = 3 + random() * 5;
        c.fillStyle = '#658aa2';
        c.fillRect(x, y - 4, w, 4);
        poly('#fffdf0', x - 1, y - 4, x + 2, y - 7, x + w + 1, y - 6, x + w, y - 4);
        c.fillStyle = '#ffe2a6';
        c.fillRect(x + 1, y - 3, 1.5, 1.5);
      }
    }
  }
  c.fillStyle = 'rgba(207,232,244,0.26)';
  c.fillRect(0, 88, width, 168);
  c.restore();
}
