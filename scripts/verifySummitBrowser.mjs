/** Production 3D launch, controls and compatibility fallback with the real browser renderer. */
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
    // Exercise older WebKit's dialog fallback as well as the native modal.
    if (touch)
      await page.addInitScript(() => {
        if (window.HTMLDialogElement) HTMLDialogElement.prototype.showModal = undefined;
      });
    // A saved music preference from an earlier build must never restore
    // a soundtrack. Exercise the public root as well as a seeded link.
    await page.addInitScript(() => localStorage.setItem('bdb-music', '1'));
    const requested = touch ? new URL(url) : base;
    await page.goto(requested.href);
    await page.locator('#summit .primary').waitFor();
    await page.locator('#loading').waitFor({ state: 'detached' });
    assert.equal(page.url(), requested.href);
    assert.equal(await page.locator('canvas').count(), 1);
    assert.equal(await page.locator('#music, #back').count(), 0);
    assert.equal(await page.evaluate(() => !!window.__game), false);
    assert.equal(await page.evaluate(() => performance.getEntriesByType('resource').some(r => /\/classic-/.test(r.name))), false);
    await page.keyboard.press('Escape');
    await page.locator('#map').waitFor();
    await page.locator('#sound').click();
    assert.equal(await page.locator('#sound').textContent(), 'Sound off');
    await page.locator('#sound').click();
    assert.equal(await page.locator('#sound').textContent(), 'Sound on');
    await page.waitForLoadState('networkidle');
    assert.match(await page.locator('#eyebrow').textContent(), /3.6 km/);
    await shot('ready');
    if (touch) await page.locator('#manual').tap();
    else await page.keyboard.press('h');
    await page.locator('.moves').waitFor();
    assert.match(await page.locator('.moves').textContent(), /1080/);
    assert.match(await page.locator('.moves').textContent(), /Brace/);
    assert.equal(await page.locator('.chain').count(), 0);
    await shot('guide');
    if (touch) await page.locator('#closeTrails').tap();
    else await page.keyboard.press('Escape');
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
    const selected = new URL(page.url());
    assert.ok(!selected.searchParams.has('classic') && !selected.searchParams.has('summit'));
    assert.match(selected.searchParams.get('seed'), /^\d+$/);
    if (!touch) assert.equal(selected.searchParams.get('seed'), '202');
    assert.ok((await page.locator('#map').textContent()).includes(touch ? 'Timber Run' : 'Glacier Rush'));
    if (touch) {
      await page.setViewportSize({ width: 390, height: 844 });
      await shot('portrait');
      await page.setViewportSize({ width: 844, height: 390 });
      await page.locator('.primary').tap();
    } else await page.keyboard.press('Enter');

    await page.waitForFunction(() => Number(document.querySelector('#speed')?.textContent) > 0);
    await shot('race');
    // A short steer still sets an edge for 100 ms. Let it release
    // before testing the neutral grab, or the input requests a tail grab.
    const releaseEdge = () =>
      page.evaluate(
        () =>
          new Promise((resolve) => {
            const elapsed = () => Number(document.querySelector('.time').textContent.split(':')[1]);
            const start = elapsed();
            requestAnimationFrame(function wait() {
              if (elapsed() - start >= 0.16) resolve();
              else requestAnimationFrame(wait);
            });
          })
      );
    let grabPoint;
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
      await releaseEdge();
      // The button keeps its position throughout a short ollie. Locate it
      // before takeoff so actionability waits don't consume the grab window
      // on software-rendered devices.
      grabPoint = finger(await page.locator('[data-key=hit]').boundingBox());
      await page.locator('[data-key=jump]').tap();
    } else {
      await page.keyboard.press('ArrowRight');
      await releaseEdge();
      await page.keyboard.press('Space');
    }
    await page.waitForFunction(() => document.querySelector('[data-key=hit]').textContent === 'Grab');
    if (touch) await page.touchscreen.tap(grabPoint.x, grabPoint.y);
    else await page.keyboard.press('f');
    await page.waitForFunction(() => /grab$/i.test(document.querySelector('.callout span').textContent));
    assert.equal(await page.locator('.callout span').textContent(), 'Indy grab');
    if (touch) await page.locator('#pause').tap();
    else await page.keyboard.press('Escape');
    await page.locator('#retry').waitFor();
    await shot('pause');
    await page.locator('#manual').click();
    await page.locator('.moves').waitFor();
    await page.locator('#closeTrails').click();
    await page.locator('#retry').click();
    await page.waitForFunction(() => document.querySelector('.time').textContent === '0:00.00');
    if (!touch) {
      // Glacier's first jump is reachable by coasting on this seed. Drive
      // the same keyboard bindings shown in the visible rider guide.
      await page.locator('.air-panel:visible').waitFor({ timeout: 120000 });
      await page.keyboard.press('b');
      await page.keyboard.down('ArrowLeft');
      await page.keyboard.press('f');
      await page.keyboard.up('ArrowLeft');
      await page.waitForFunction(() => document.querySelector('#comboName')?.textContent.includes('360'));
      await shot('air');
      // The gold window lasts only 190 ms. Poll each animation frame so a
      // locator retry cannot skip it and end up bracing on the next jump.
      const gold = await page.waitForFunction(() => {
        const panel = document.querySelector('.air-panel');
        return panel.hidden ? 'landed' : panel.classList.contains('gold') && 'gold';
      });
      assert.equal(await gold.jsonValue(), 'gold');
      await page.keyboard.press('Space');
      await page.waitForFunction(() => document.querySelector('.air-panel').hidden);
      assert.match(await page.locator('.callout span').textContent(), /Backflip.*360/);
      console.log('PASS Glacier jump, backflip, spin and grab in the real renderer.');
    }
    await page.keyboard.press('Escape');
    await page.locator('#quit').click();
    await page.locator('#map').waitFor();
    assert.match(await page.locator('.primary').textContent(), /Drop in/);
    assert.equal(new URL(page.url()).searchParams.get('trail'), trail);
    assert.ok(await page.locator('#quit').isHidden());
    await page.close();
    console.log(
      'PASS Summit 3D ' + (touch ? 'touch' : 'keyboard') + ' controls, grab, pause, restart and return to trail selection.'
    );
  }
  // Use the public controls and a stepped browser clock to land a switch
  // ollie just before the first gate. The score must count both rewards,
  // and the gate must not immediately overwrite the trick callout.
  const sequence = await browser.newPage({ viewport: { width: 900, height: 508 } });
  sequence.on('pageerror', (e) => errors.push(e.message));
  const opening = new URL(base);
  opening.searchParams.set('summit', '1');
  opening.searchParams.set('trail', 'ridge');
  const advance = async (frames) => {
    for (let i = 0; i < frames; i++) await sequence.clock.fastForward(100);
  };
  const start = Date.now();
  await sequence.clock.install({ time: new Date(start) });
  await sequence.clock.pauseAt(new Date(start + 1000));
  await sequence.goto(opening.href, { waitUntil: 'networkidle' });
  await sequence.keyboard.press('Enter');
  await advance(25);
  await sequence.keyboard.press('f');
  await advance(2);
  assert.equal(await sequence.locator('.callout span').textContent(), 'Shoulder check');
  await advance(9);
  await sequence.keyboard.down('ArrowLeft');
  await sequence.keyboard.press('b');
  await advance(1);
  await sequence.keyboard.up('ArrowLeft');
  await advance(8);
  assert.equal(await sequence.locator('.callout span').textContent(), 'Butter 180°');
  assert.ok(await sequence.locator('#stance').isVisible());
  await sequence.keyboard.press('Space');
  await advance(2);
  assert.equal(await sequence.locator('[data-key=jump]').textContent(), '180°');
  await sequence.keyboard.press('Space');
  await advance(10);
  assert.ok(await sequence.locator('#stance').isHidden());
  assert.equal(await sequence.locator('.callout span').textContent(), 'Switch 180°');
  assert.match(await sequence.locator('#gates').textContent(), /^1 /);
  // Restart without steering. A tap between two render frames must reach
  // the model in time to absorb Slate's check after the first gate.
  await sequence.keyboard.press('Escape');
  await sequence.locator('#retry').evaluate(button => button.click());
  await advance(51);
  assert.ok(await sequence.locator('.callout').isHidden(), 'restart clears the previous run’s trick');
  await advance(2);
  assert.match(await sequence.locator('.tip.alert').textContent(), /brace on gold/i);
  await advance(4);
  assert.match(await sequence.locator('.tip.alert.gold').textContent(), /brace now/i);
  await sequence.keyboard.press('ArrowDown');
  await advance(1);
  assert.equal(await sequence.locator('.tip span').textContent(), 'Braced');
  await advance(4);
  assert.equal(await sequence.locator('.callout span').textContent(), 'Held line');
  assert.match(await sequence.locator('.callout small').textContent(), /Slate/i);
  await sequence.close();
  console.log('PASS opening check, butter, switch 180 through the first gate and a timed brace.');
  assert.deepEqual(errors, []);
  const fallback = await browser.newPage();
  await fallback.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type === 'webgl2' ? null : get.call(this, type, ...args);
    };
  });
  const unsupported = new URL(base);
  await fallback.goto(unsupported.href);
  await fallback.locator('#loading a').click();
  await fallback.waitForFunction(() => window.__game?.scene.isActive('TitleScene'));
  assert.equal(new URL(fallback.url()).searchParams.get('classic'), '1');
  console.log('PASS playable classic fallback without WebGL 2.');
} finally {
  await browser.close();
}
