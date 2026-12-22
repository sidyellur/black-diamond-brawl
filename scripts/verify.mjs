/**
 * The gate. Runs every check in sequence and fails loudly on the first break:
 *
 *   1. `tsc` type-check + `vite build`   — the code compiles
 *   2. `verifySolvability`               — every generated course is still beatable
 *   3. `smokeTest`                       — the game boots, renders, no console errors
 *
 * Step 2 is the important one during the v2 visual overhaul: the epic promises
 * that rendering work does not touch generation/collision logic, and this is
 * what turns that promise into something enforced rather than asserted.
 *
 * Usage: npm run verify
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';

const run = (cmd, args, opts = {}) =>
  new Promise((res, rej) => {
    const p = spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', ...opts });
    p.on('exit', (code) => (code === 0 ? res() : rej(new Error(`${cmd} ${args.join(' ')} → exit ${code}`))));
    p.on('error', rej);
  });

const step = async (label, fn) => {
  console.log(`\n\x1b[36m▶ ${label}\x1b[0m`);
  await fn();
  console.log(`\x1b[32m✔ ${label}\x1b[0m`);
};

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.map': 'application/json'
};

/** Serves `dist/` so the smoke test runs against the real production build. */
function serveDist(root, port) {
  const server = createServer((req, res) => {
    const url = (req.url || '/').split('?')[0];
    let file = join(root, url === '/' ? 'index.html' : decodeURIComponent(url));
    if (!existsSync(file) || file.endsWith('/')) file = join(root, 'index.html');
    try {
      const body = readFileSync(file);
      res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404).end('not found');
    }
  });
  return new Promise((ok, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => ok(server));
  });
}

try {
  await step('build (tsc + vite)', () => run('npm', ['run', 'build']));
  await step('native bundle configuration', () => run('npm', ['run', 'verify:native-config']));
  await step('palette contrast', () => run('npm', ['run', 'verify:palette']));
  await step('illustrated asset integrity', () => run('npm', ['run', 'verify:art']));
  await step('rendering geometry', () => run('npm', ['run', 'verify:rendering']));
  await step('downhill sightlines and momentum', () => run('node', ['--import', 'tsx', 'scripts/verifyDescent.ts']));
  await step('combat logic', () => run('npm', ['run', 'verify:combat']));
  await step('rival pack pacing', () => run('npm', ['run', 'verify:pacing']));
  await step('scoring and flow', () => run('npm', ['run', 'verify:scoring']));
  await step('responsive controls', () => run('npm', ['run', 'verify:controls']));
  await step('touchcancel browser compatibility', () => run('node', ['--import', 'tsx', 'scripts/verifyTouchCancel.ts']));
  await step('viewport rotation fit', () => run('node', ['--import', 'tsx', 'scripts/verifyViewportFit.ts']));
  await step('native and browser lifecycle', () => run('node', ['--import', 'tsx', 'scripts/verifyMobileLifecycle.ts']));
  await step('interrupted mobile audio recovery', () => run('node', ['--import', 'tsx', 'scripts/verifyAudioRecovery.ts']));
  await step('native and browser storage', () => run('node', ['--import', 'tsx', 'scripts/verifyStorage.ts']));
  await step('persistent records', () => run('node', ['scripts/verifyRecords.mjs']));
  for (const script of ['verifySummit', 'verifyCarving', 'verifyRivals', 'verifyRails', 'verifyTrails', 'verifyTrailProgress', 'verifyFlight', 'verifyAerials', 'verifyContact', 'verifyKnockback', 'verifySwitch', 'verifyButter', 'verifyBoarder', 'verifyLongTrails', 'verifyBigAir', 'verifyFreestyle', 'verifySkillCombat', 'verifyPersonalities', 'verifyMountains', 'verifyProgression', 'verifyGhosts', 'verifyPractice', 'verifyNaturalRaceDriver', 'verifyBoost', 'verifyTreeStrikes', 'verifyStagger', 'verifyShove', 'verifyStrike', 'verifyPickups', 'verifyGrudges', 'verifyPowder', 'verifyIce', 'verifyChute', 'verifyFeel', 'verifySteerZones', 'verifyFlames']) {
    await step(script, () => run('node', ['--import', 'tsx', `scripts/${script}.ts`]));
  }
  for (const script of ['verifyGround', 'verifyMarkers', 'verifyForest', 'verifyHighlights', 'verifyRenderWork', 'verifyCamera']) {
    await step(script, () => run('node', ['--import', 'tsx', `scripts/${script}.ts`]));
  }
  await step('course solvability', () => run('npm', ['run', 'verify:solvability']));

  if (process.argv.includes('--models-only')) {
    console.log('=== BUILD AND MODEL GATES PASSED (browser/native not run) ===');
    process.exit(0);
  }

  const PORT = 4173;
  const server = await serveDist(resolve('dist'), PORT);
  try {
    // Independent browser suites both run so a failure still leaves useful
    // screenshots and diagnostics. A failure in either still fails the gate.
    const failures = [];
    for (const [label, script] of [
      ['visual smoke test', 'scripts/smokeTest.mjs'],
      ['Summit snow, takeoff and contact audio', 'scripts/verifySnowAudio.mjs'],
      ['Summit 3D keyboard, touch and classic fallback', 'scripts/verifySummitBrowser.mjs'],
      ['browser controls and replay acceptance', 'scripts/browserAcceptance.mjs'],
      ['WebKit iPhone acceptance', 'scripts/mobileAcceptance.mjs'],
      ['expanded gameplay acceptance', 'scripts/expansionAcceptance.mjs'],
      ['feel pass acceptance (slow motion, effects, Sound Check)', 'scripts/feelAcceptance.mjs'],
      ['cup daily locker menus', 'scripts/verifyMenus.mjs']
    ]) {
      try {
        await step(label, () => run('node', [script, `--url=http://127.0.0.1:${PORT}`]));
      } catch (error) {
        failures.push(`${label}: ${error.message}`);
      }
    }
    if (failures.length) throw new Error(failures.join('\n'));
  } finally {
    server.close();
  }

  console.log('\n\x1b[32m=== ALL GATES PASSED ===\x1b[0m\n');
} catch (err) {
  console.error(`\n\x1b[31m=== GATE FAILED ===\x1b[0m\n${err.message}\n`);
  process.exit(1);
}
