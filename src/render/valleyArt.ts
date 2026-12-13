/** Three retreating wooded spurs framing a glacial lake. All ridges close
 * on a period of one texture, including the reflected far shore. */
export function paintValley(c: CanvasRenderingContext2D, width: number, random: () => number): void {
  const shore = 93;
  const water = c.createLinearGradient(0, shore, 0, shore + 64);
  water.addColorStop(0, '#98b9c9');
  water.addColorStop(0.09, '#86b2c7');
  water.addColorStop(0.63, '#579aba');
  water.addColorStop(1, '#4983aa');
  c.fillStyle = water;
  c.fillRect(0, shore, width, 172);

  const curve = (x: number, i: number): number => {
    const u = x / width * Math.PI * 2;
    const gap = -Math.cos(u * 2 - 0.19 + 0.22 * i);
    return 57 + i * 31 + gap * (25 + i * 5) + Math.cos(u * 4 + i * 3) * 8 +
      Math.sin(u * 11 + 2 * i) * 3 + 1.2 * Math.sin(u * 24 + i);
  };

  for (let i = 0; i < 3; i++) {
    const trees = ['#7c99b1', '#4e738c', '#234569'][i];
    const snow = ['#c7dce8', '#b4d3e9', '#a9c3dd'][i];
    const gradient = c.createLinearGradient(0, 32 + i * 42, 0, shore + i * 47);
    gradient.addColorStop(0, trees);
    gradient.addColorStop(1, snow);
    c.fillStyle = gradient;
    c.beginPath();
    for (let x = 0; x <= width; x += 4) c.lineTo(x, curve(x, i));
    c.lineTo(width, i ? 256 : shore);
    c.lineTo(0, i ? 256 : shore);
    c.closePath();
    c.fill();

    for (let x = 0; x < width; x++) {
      const y = curve(x, i);
      const tree = (1.4 + random() * 2.5) * (1 + 0.62 * i);
      const low = Math.min(i ? y + 29 + 10 * i : shore, y + 18 + random() * 32);
      c.fillStyle = trees;
      c.globalAlpha = 0.84;
      c.beginPath();
      c.moveTo(x, y - tree);
      c.lineTo(x + tree * 0.33, y + 2);
      c.lineTo(x - tree * 0.33, y + 2);
      c.fill();
      // Small stands of evergreen, interrupted by open snow runs.
      const open = Math.sin(x * 0.058 + i * 3) + Math.cos(x * 0.114) * 0.37;
      for (let j = 0; j < 8; j++) {
        const fraction = random();
        const h = y + (low - y) * fraction;
        const tx = x + fraction * 27;
        const gap = open > 0.84 || (fraction > 0.62 && open > -0.1);
        c.globalAlpha = (1 - fraction) * 0.6;
        c.fillStyle = gap ? snow : trees;
        c.fillRect(tx, h - tree * 0.5, 1 + random(), tree * 0.65);
      }
      c.globalAlpha = 1;
      if (i === 0) {
        c.fillStyle = '#e0eff8';
        c.fillRect(x, shore - 1, 1, 1 + random());
        c.fillStyle = '#6999bb';
        c.globalAlpha = 0.48;
        c.fillRect(x, shore + 2, 1, (shore - y) * 0.37 + random() * 3);
        c.globalAlpha = 1;
      }
    }
    if (i === 0) {
      for (let j = 0; j < 840; j++) {
        c.fillStyle = 'rgba(245,255,255,0.4)';
        c.fillRect(random() * width, shore + random() * 46, 1 + random() * 18, 0.65);
      }
    } else {
      // Tiny sun-facing chalets with shadowed eaves provide a sense of scale.
      if (i === 1) for (const center of [160, 507, 605, 897, 1470, 1623, 1908]) {
        for (let j = 0; j < 20; j++) {
          const x = Math.round(center + random() * 96 - 48);
          const y = Math.round(curve(x, i) + 9 + random() * 13);
          const w = Math.floor(random() * 4) + 2;
          c.fillStyle = '#5b778f';
          c.fillRect(x, y, w, 2);
          c.fillStyle = '#d0e0ee';
          c.beginPath();
          c.moveTo(x - 1, y);
          c.lineTo(x + 1, y - 2);
          c.lineTo(x + w - 1, y - 2);
          c.lineTo(x + w + 1, y);
          c.fill();
          c.fillStyle = '#ffcf82';
          c.fillRect(x + 1, y, 1, 1);
        }
      }
    }
    c.globalCompositeOperation = 'source-atop';
    c.fillStyle = i === 0 ? 'rgba(210,231,242,0.33)' : 'rgba(201,226,241,0.13)';
    c.fillRect(0, 0, width, 256);
    c.globalCompositeOperation = 'source-over';
  }
}
