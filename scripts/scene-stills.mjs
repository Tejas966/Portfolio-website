// Captures finished stills of the scene from the dev server: node scripts/scene-stills.mjs [outDir]
// Uses the installed Chrome with the real GPU when there is one; prints the renderer so timings can be judged.
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const out = process.argv[2] ?? 'docs/invariant/stills';
mkdirSync(out, { recursive: true });
const shots = [['scene-1920', 1920, 1080, 0], ['hero-1920', 1920, 1080, 1], ['hero-1366', 1366, 768, 1], ['hero-390', 390, 844, 1]];
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
for (const [name, width, height, text] of shots) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('console', (m) => { if (m.type() === 'error') { console.error(m.text()); process.exitCode = 1; } });
  await page.goto(`http://localhost:5173/previews/invariant?text=${text}`);
  await page.waitForFunction(() => window.__scene, null, { timeout: 9000 });
  await page.waitForTimeout(text ? 1600 : 200); // the headline's entrance
  const [gpu, ms] = await page.evaluate(() => {
    window.__scene.step({ frames: 1 });
    const t = performance.now();
    window.__scene.step({ frames: 63 });
    return [window.__scene.info(), (performance.now() - t) / 63];
  });
  // Draw once more inside a frame, so the compositor has something to photograph.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => { window.__scene.step({ frames: 1 }); requestAnimationFrame(done); })));
  await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 92 });
  console.log(`${name}: ${ms.toFixed(1)} ms per sample on ${gpu}`);
  await page.close();
}
await browser.close();
