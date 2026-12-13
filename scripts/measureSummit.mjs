// Compare production builds with identical simulation time, course seed, and
// viewport. WebGL counters include the shadow pass. This is a workload probe,
// not a device FPS estimate. Run after npm run build.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';

const dist = resolve(process.argv[2] ?? 'dist');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});
try {
  for (const trail of ['ridge', 'timber', 'glacier']) {
    const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('http://localhost/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/') return route.fulfill({ path: resolve(dist, 'index.html') });
      if (!/^\/assets\/[\w.-]+$/.test(path)) return route.abort();
      return route.fulfill({ path: resolve(dist, path.slice(1)) });
    });
    await page.addInitScript(() => {
      let draws = 0, tris = 0, bytes = 0, hiddenWrites = 0;
      window.watchHud = () => {
        new MutationObserver(records => { hiddenWrites += records.length; })
          .observe(document.querySelector('#summit .hud'), { subtree: true, attributeFilter: ['hidden'] });
      };
      const gl = WebGL2RenderingContext.prototype;
      for (const key of ['drawElements', 'drawElementsInstanced', 'drawArrays', 'drawArraysInstanced']) {
        const draw = gl[key];
        gl[key] = function (...args) {
          draws++;
          if (args[0] === this.TRIANGLES) {
            const count = args[key.includes('Elements') ? 1 : 2];
            tris += count * (key.endsWith('Instanced') ? args.at(-1) : 1) / 3;
          }
          return draw.apply(this, args);
        };
      }
      const upload = gl.bufferSubData;
      gl.bufferSubData = function (target, offset, src, start, length) {
        bytes += length ? length * src.BYTES_PER_ELEMENT : src.byteLength - (start || 0) * src.BYTES_PER_ELEMENT;
        return upload.apply(this, arguments);
      };
      window.readWork = () => {
        const sample = { draws, tris, bytes, hiddenWrites };
        draws = tris = bytes = hiddenWrites = 0;
        return sample;
      };
    });
    const epoch = Date.now();
    await page.clock.install({ time: new Date(epoch) });
    await page.clock.pauseAt(new Date(epoch + 1000));
    await page.goto('http://localhost/?seed=202&trail=' + trail, { waitUntil: 'networkidle' });
    await page.waitForSelector('#summit .primary', { state: 'attached' });
    await page.keyboard.press('Enter');
    // Skip the countdown, then warm up at the same cadence as sampling.
    // Long in-race steps can legitimately trigger adaptive resolution.
    for (let i = 0; i < 20; i++) await page.clock.fastForward(100);
    for (let i = 0; i < 15; i++) await page.clock.fastForward(20);
    await page.evaluate(() => {
      window.watchHud();
      window.readWork();
    });
    const samples = [];
    for (let i = 0; i < 75; i++) {
      if (i === 15) await page.keyboard.down('ArrowLeft');
      if (i === 30) await page.keyboard.up('ArrowLeft');
      if (i === 40) await page.keyboard.press('Space');
      await page.clock.fastForward(20);
      samples.push(await page.evaluate(() => window.readWork()));
    }
    assert.deepEqual(errors, []);
    assert(samples.every(s => s.draws > 0 && s.tris > 0), 'must render every sampled frame');
    const mean = (key, digits = 0) => +(samples.reduce((total, s) => total + s[key], 0) / samples.length).toFixed(digits);
    const state = await page.evaluate(() => ({
      clock: document.querySelector('.time').textContent,
      speed: document.querySelector('#speed').textContent,
      width: document.querySelector('canvas').width
    }));
    assert(+state.speed > 0);
    assert.equal(state.width, 640, 'workload comparison requires the same render resolution');
    console.log(JSON.stringify({
      trail, ...state, draws: mean('draws'), triangles: mean('tris'), bufferBytes: mean('bytes'),
      hudHiddenWrites: mean('hiddenWrites', 2)
    }));
    await page.close();
  }
} finally {
  await browser.close();
}
