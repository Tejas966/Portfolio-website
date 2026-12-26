// Captures the scene from the dev server at a fixed moment: node scripts/scene-stills.mjs [outDir] [seconds]
// Uses the installed Chrome with the real GPU when there is one; prints the renderer so timings can be judged.
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const out = process.argv[2] ?? 'docs/invariant/stills';
const seconds = Number(process.argv[3] ?? 12);
mkdirSync(out, { recursive: true });
const shots = [
  ['scene-1920-ultra', 1920, 1080, 0, 'ultra'], ['hero-1920-high', 1920, 1080, 1, 'high'],
  ['hero-1366-high', 1366, 768, 1, 'high'], ['hero-390-low', 390, 844, 1, 'low'],
];
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
for (const [name, width, height, text, tier] of shots) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('console', (m) => { if (m.type() === 'error') { console.error(m.text()); process.exitCode = 1; } });
  await page.goto(`http://localhost:5173/previews/invariant?text=${text}&tier=${tier}`);
  await page.waitForFunction(() => window.__scene?.ready(), null, { timeout: 9000 });
  await page.waitForTimeout(text ? 1600 : 200); // the headline's entrance
  const { gpu, ms, audit } = await page.evaluate((frames) => {
    const scene = window.__scene, dt = 1 / 60;
    scene.step({ reset: true, frames: 1, dt });
    const t = performance.now();
    for (let done = 0; done < frames; done += 30) scene.step({ frames: 30, dt });
    return { ms: (performance.now() - t) / frames, gpu: scene.info(), audit: scene.audit() };
  }, seconds * 60);
  // Every state must balance to exactly 0, and no pair may be split.
  const balanced = Object.values(audit.states).every((state) => state.sum === 0) && !audit.split && !audit.asymmetric && !audit.broken;
  if (!balanced) { console.error('Books do not balance', audit); process.exitCode = 1; }
  // Draw once more inside a frame, so the compositor has something to photograph.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => { window.__scene.step({ frames: 1, dt: 1 / 60 }); requestAnimationFrame(done); })));
  await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 92 });
  console.log(`${name}: ${audit.count} particles, ${ms.toFixed(1)} ms per frame, ${balanced ? 'balanced' : 'NOT BALANCED'} · ${gpu}`);
  await page.close();
}
await browser.close();
