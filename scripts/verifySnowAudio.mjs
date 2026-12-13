/**
 * Render the live Summit mixer with a Web Audio offline clock. No game hooks,
 * preview server, samples, or audio hardware are required.
 * CHROMIUM_PATH=/usr/bin/chromium node scripts/verifySnowAudio.mjs
 */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { build } from 'vite';

const [{ output }] = await build({
  configFile: false,
  logLevel: 'error',
  build: {
    lib: { entry: 'src/audio/RaceAudio.ts', name: 'audioTest', formats: ['iife'] },
    write: false,
    rollupOptions: { output: { inlineDynamicImports: true } }
  }
});

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: output.find((o) => o.type === 'chunk').code });
  // Check real gesture and suspension behavior before swapping in the offline clock.
  await page.evaluate(async () => {
    const a = new window.audioTest.RaceAudio();
    a.unlock();
    await a.ready();
    a.snow(1, 0, false, false, false, false, false, 1);
    a.impact('check', 0.9, -1, true);
    a.impact('slam', 0.9, -1);
    window.mixer = a;
  });
  await page.waitForFunction(() => window.mixer.rideLevel > 0.5, null, { timeout: 5000 });
  await page.evaluate(() => window.mixer.setActive(false));
  await page.waitForFunction(() => !window.mixer.isRunning, null, { timeout: 5000 });
  await page.evaluate(async () => {
    const a = window.mixer;
    a.setActive(true);
    a.unlock();
    await a.ready();
  });
  // resume() can resolve before the first audio quantum processes the
  // scheduled zero-gain events. Check again after rendering has resumed.
  await page.waitForFunction(() => window.mixer.isRunning && window.mixer.rideLevel === 0, null, {
    timeout: 5000
  });
  const quiet = await page.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    const a = window.mixer;
    const silent = a.isRunning && a.rideLevel === 0;
    a.destroy();
    a.destroy();
    return silent;
  });
  assert.ok(quiet, 'suspended edge pressure is clear after a new gesture');
  const levels = await page.evaluate(async () => {
    const rate = 44100;
    let seed = 7973;
    Math.random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 0x100000000;
    // The mixer reads "now" when scheduling each real-time event. Feed it a
    // synthetic clock while we schedule the entire performance up front.
    let clock = 0,
      ctx;
    window.AudioContext = class extends OfflineAudioContext {
      constructor() {
        super(2, 18 * rate, rate);
        ctx = this;
      }
      get state() {
        return 'running';
      }
      get currentTime() {
        return clock;
      }
    };
    const a = new window.audioTest.RaceAudio();
    a.unlock();
    const ride = (speed, lean = 0, brake = false, powder = false, air = false, rail = false) =>
      a.snow(speed, lean, brake, powder, air, rail, false);
    ride(0.55);
    clock = 1;
    ride(1);
    clock = 2;
    ride(1, -1);
    clock = 3;
    ride(1, 1);
    clock = 4;
    ride(1, 1, false, true);
    clock = 5;
    ride(1, 0, true);
    clock = 6;
    ride(1, 1, false, false, true);
    clock = 7;
    ride(1, 1, false, false, false, true);
    clock = 8;
    ride(0);
    clock = 9;
    a.impact('landing', 0.2, 0);
    clock = 9.5;
    a.impact('landing', 1, 0);
    clock = 10;
    a.impact('check', 0.9, -1);
    clock = 10.5;
    a.impact('check', 0.9, 1);
    clock = 11;
    a.impact('brush', 0.3, 1);
    clock = 11.5;
    a.impact('takeoff', 0.7, 0);
    clock = 12;
    a.impact('check', 0.25, -0.7);
    clock = 12.5;
    a.impact('check', 0.58, -0.7);
    clock = 13.5;
    a.impact('check', 1, -0.7, true);
    clock = 14.5;
    a.impact('slam', 1, 0.8);
    clock = 15.25;
    a.impact('slam', 0.25, 0.8);
    clock = 16;
    a.snow(0.55, 0, false, false, false, false, false, -0.7);
    clock = 17;
    a.snow(0.55, 0, false, false, false, false, false, 0.7);
    const audio = await ctx.startRendering();
    const stats = (start, end) => {
      const result = { peak: 0, high: 0, left: 0, right: 0, sum: 0 };
      for (const side of ['left', 'right']) {
        const data = audio.getChannelData(side === 'left' ? 0 : 1);
        const n = Math.round(start * rate),
          limit = Math.round(end * rate);
        for (let i = n; i < limit; i++) {
          const x = data[i];
          result.peak = Math.max(result.peak, Math.abs(x));
          result[side] += (x * x) / (limit - n);
          result.high += (x - data[i - 1]) ** 2 / (limit - n);
        }
      }
      result.sum = result.left + result.right;
      return result;
    };
    return [
      ...Array.from({ length: 9 }, (_, i) => stats(i + 0.55, i + 0.98)),
      ...Array.from({ length: 6 }, (_, i) => stats(9 + i * 0.5, 9.4 + i * 0.5)),
      ...[12, 12.5, 13.5, 14.5, 15.25].map((t) => stats(t, t + 0.4)),
      ...[16, 17].map((t) => stats(t + 0.55, t + 0.98)),
      // Sliding on snow lasts longer than staying upright and regaining an edge.
      ...[12.5, 14.5].map((t) => stats(t + 0.16, t + 0.3))
    ];
  });
  const [
    slow, fast, left, right, powder, brake, air, rail, idle,
    soft, hard, checkL, checkR, brush, lift,
    glance, slip, knockdown, slam, far, skidL, skidR, slipTail, fallTail
  ] = levels;
  if (process.argv.includes('--verbose')) console.table(levels);
  assert.ok(
    levels.every((s) => s.peak < 1 && (s === idle || s.sum > 1e-7)),
    'all active layers audible and unclipped'
  );
  assert.ok(fast.sum > slow.sum * 2, 'faster snow travel is louder');
  assert.ok(left.left > left.right * 2 && right.right > right.left * 2, 'edge chatter follows direction');
  assert.ok(brake.high > fast.high * 3, 'braking digs both edges in');
  assert.ok(powder.high < right.high * 0.25, 'powder damps the hard edge');
  assert.ok(air.sum > rail.sum * 1.4 && Math.abs(air.left - air.right) < 1e-6, 'air rush replaces board pressure');
  assert.ok(idle.sum < 1e-9, 'no residual board or wind after stopping');
  assert.ok(hard.sum > soft.sum * 1.8, 'landing force changes the impact');
  assert.ok(checkL.left > checkL.right * 3 && checkR.right > checkR.left * 3, 'shoulder impacts are directional');
  assert.ok(
    brush.sum < checkR.sum * 0.45 && lift.sum < hard.sum,
    'light contact and pop stay below major impacts'
  );
  assert.ok(slip.sum > glance.sum * 2 && knockdown.sum > slip.sum, 'contact weight follows the impulse');
  assert.ok(fallTail.sum > slipTail.sum * 2, 'a fall trails off into a longer snow scrape');
  assert.ok(slam.sum > far.sum * 2 && slam.right > slam.left * 3, 'snow impact follows the sliding rider');
  assert.ok(skidL.sum > slow.sum * 3 && skidR.sum > slow.sum * 3, 'low-speed skids still scrape');
  assert.ok(skidL.left > skidL.right * 1.5 && skidR.right > skidR.left * 1.5, 'scrape follows the skid');
  console.log('PASS Summit snow, turns, braking, powder, air, silence, landing load, contact and knockdown skids.');
} finally {
  await browser.close();
}
