// Minimal canvas for the Summit snow, marker and forest geometry checks under Node.
// Only image data needs a backing buffer. Glyphs and strokes use browser tests.
const context = {
  createImageData(width: number, height: number) {
    return { data: new Uint8ClampedArray(width * height * 4) };
  },
  getImageData(_x: number, _y: number, width: number, height: number) {
    return this.createImageData(width, height);
  },
  createRadialGradient() {
    return { addColorStop() {} };
  },
  putImageData() {},
  save() {},
  restore() {},
  beginPath() {},
  moveTo() {},
  quadraticCurveTo() {},
  ellipse() {},
  fill() {},
  lineTo() {},
  stroke() {},
  fillRect() {},
  translate() {},
  rotate() {},
  fillText() {}
};
Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: { createElement: () => ({ getContext: () => context }) }
});
