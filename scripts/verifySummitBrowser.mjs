/** Production controls, mode switching and fallback with the real browser renderer. */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const url = (process.argv.find((arg) => arg.startsWith('--url=')) ?? '--url=http://127.0.0.1:4173').slice(6);
const base = new URL(url);
base.searchParams.set('seed', '202');
mkdirSync('.verify', { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
});
try {
  const errors = [];
  for (const touch of [false, true]) {
    const page = await browser.newPage({
      hasTouch: touch,
      viewport: touch ? { width: 844, height: 390 } : { width: 1280, height: 720 }
    });
    page.setDefaultTimeout(60000);
    const shot = (name) =>
      page.screenshot({
        path: '.verify/summit-' + (touch ? 'phone' : 'desktop') + '-' + name + '.jpg',
        quality: 94
      });
    page.on('pageerror', (e) => errors.push(e.message));
    const title = () => page.waitForFunction(() => window.__game?.scene.isActive('TitleScene'));
    // Exercise older WebKit's dialog fallback as well as the native modal.
    if (touch)
      await page.addInitScript(() => {
        if (window.HTMLDialogElement) HTMLDialogElement.prototype.showModal = undefined;
      });
    await page.goto(base.href);
    await title();
    if (touch) {
      const rect = await page.locator('canvas').boundingBox();
      await page.touchscreen.tap(rect.x + (rect.width * 420) / 960, rect.y + (rect.height * 270) / 540);
    } else await page.keyboard.press('r');
    await page.locator('#summit .primary').waitFor();
    await page.locator('#loading').waitFor({ state: 'detached' });
    assert.equal(new URL(page.url()).searchParams.get('seed'), '202');
    assert.equal(await page.locator('canvas').count(), 1);
    await page.waitForLoadState('networkidle');
    await shot('ready');
    if (touch) await page.locator('#map').tap();
    else await page.keyboard.press('t');
    const map = page.locator('#trailMap');
    await map.waitFor({ state: 'visible' });
    assert.equal(await map.locator('[data-trail]').count(), 3);
    await shot('map');
    if (touch) await map.locator('#closeTrails').tap();
    else await page.keyboard.press('Escape');
    await map.waitFor({ state: 'hidden' });
    await page.locator('#map').click();
    await map.waitFor({ state: 'visible' });
    const trail = touch ? 'timber' : 'glacier';
    if (touch) await map.locator('[data-trail=timber]').tap();
    else await page.keyboard.press('3');
    await page.waitForURL((u) => u.searchParams.get('trail') === trail);
    await page.locator('#summit .primary').waitFor();
    await page.locator('#loading').waitFor({ state: 'detached' });
    assert.equal(new URL(page.url()).searchParams.get('seed'), '202');
    assert.ok((await page.locator('#map').textContent()).includes(touch ? 'Timber Run' : 'Glacier Rush'));
    if (touch) {
      await page.setViewportSize({ width: 390, height: 844 });
      await shot('portrait');
      await page.setViewportSize({ width: 844, height: 390 });
      await page.locator('.primary').tap();
    } else await page.keyboard.press('Enter');

    await page.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) > 0);
    await shot('race');
    if (touch) {
      const left = await page.locator('[data-key=left]').boundingBox();
      const right = await page.locator('[data-key=right]').boundingBox();
      const cdp = await page.context().newCDPSession(page);
      const finger = (rect) => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
      for (const [type, rect] of [
        ['touchStart', left],
        ['touchMove', right]
      ]) {
        await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [finger(rect)] });
      }
      await page.locator('[data-key=right].held').waitFor();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.locator('.held').waitFor({ state: 'detached' });
      await page.locator('[data-key=jump]').tap();
    } else {
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Space');
    }
    await page.waitForFunction(() => document.querySelector('[data-key=hit]').textContent === 'Grab');
    if (touch) await page.locator('[data-key=hit]').tap();
    else await page.keyboard.press('f');
    await page.waitForFunction(() => document.querySelector('.callout span').textContent === 'Indy grab');
    if (touch) await page.locator('#pause').tap();
    else await page.keyboard.press('Escape');
    await page.locator('#retry').waitFor();
    await shot('pause');
    await page.locator('#retry').click();
    await page.waitForFunction(() => document.querySelector('.time').textContent === '0:00.00');
    await page.keyboard.press('Escape');
    await page.locator('#back').click();
    await title();
    await page.close();
    console.log(
      'PASS Summit 3D ' + (touch ? 'touch' : 'keyboard') + ' controls, grab, pause, restart and Base Camp.'
    );
  }
  assert.deepEqual(errors, []);
  const fallback = await browser.newPage();
  await fallback.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type === 'webgl2' ? null : get.call(this, type, ...args);
    };
  });
  const unsupported = new URL(base);
  unsupported.searchParams.set('summit', '1');
  await fallback.goto(unsupported.href);
  await fallback.locator('#loading a').click();
  await fallback.waitForFunction(() => window.__game?.scene.isActive('TitleScene'));
  console.log('PASS playable classic fallback without WebGL 2.');
} finally {
  await browser.close();
}
