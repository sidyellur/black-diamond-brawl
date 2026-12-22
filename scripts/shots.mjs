// Repeatable screenshots of the 3D view, for comparing looks before and after.
//   node scripts/shots.mjs --out=.verify/shots [--trail=ridge,timber,glacier]
//     [--scene=start,carve,ride,deep,boost,air,land,hit,closeup,portrait] [--quality=high]
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=') ?? fallback;
const out = resolve(arg('out', '.verify/shots'));
const trails = arg('trail', 'ridge').split(',');
const names = arg('scene', 'start,carve,ride,boost,air,hit,closeup').split(',');
const quality = arg('quality', 'high');
mkdirSync(out, { recursive: true });
const server = await createServer({ logLevel: 'error', server: { port: 0, open: false, host: '127.0.0.1', hmr: false, watch: null } });
await server.listen();
const { port } = server.httpServer.address();
const local = '/opt/pw-browsers/chromium';
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || (existsSync(local) ? local : undefined),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
});
let failed = false;
try {
  const jobs = trails.flatMap((trail) => names.map((scene) => [trail, scene]));
  const worker = async () => {
    for (let job; (job = jobs.shift()); ) {
      const [trail, scene] = job;
      const viewport = scene === 'portrait' ? { width: 390, height: 844 } : { width: 844, height: 390 };
      const page = await browser.newPage({ viewport, deviceScaleFactor: Number(arg('scale', '1.5')) });
      page.on('pageerror', (e) => { failed = true; console.error(trail, scene, e.message); });
      page.on('console', (m) => { if ((m.type() === 'error' && !/404/.test(m.text())) || /THREE\.|shader/i.test(m.text())) console.error(trail, scene, m.text()); });
      await page.goto(`http://127.0.0.1:${port}/scripts/shots/index.html?trail=${trail}&scene=${scene}&quality=${quality}`, { waitUntil: 'commit', timeout: 90000 });
      try {
        await page.waitForFunction(() => window.capture, null, { timeout: 90000 });
        const data = await page.evaluate(() => window.capture());
        writeFileSync(`${out}/${trail}-${scene}.png`, Buffer.from(data.split(',')[1], 'base64'));
        console.log(trail, scene, JSON.stringify(await page.evaluate(() => window.stats)));
      } catch (e) { failed = true; console.error(trail, scene, e.message); }
      await page.close();
    }
  };
  await Promise.all([worker(), worker()]);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
