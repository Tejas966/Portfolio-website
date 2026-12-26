// Photographs every section of the film on the home page, by really scrolling there: node scripts/scene-stills.mjs [outDir]
// Needs the dev server (npm run dev). Uses the installed Chrome with the real GPU, and prints the renderer so timings can be judged.
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const out = process.argv[2] ?? 'docs/invariant/stills';
mkdirSync(out, { recursive: true });
const sizes = [[1920, 1080, 'high'], [1366, 768, 'high'], [390, 844, 'low']];
// Film stops, plus the moment the refused move meets the text about it.
const sections = [['1-hero', 'hero'], ['2-veto', 'refused'], ['3-rings', 'rings'], ['4-survey', 'survey'], ['5-quiet', 'quiet'], ['6-sign', 'sign'], ['7-rest', 'rest']];

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
await Promise.all(sizes.map(async ([width, height, tier]) => {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('console', (m) => { if (m.type() === 'error') { console.error(m.text()); process.exitCode = 1; } });
  await page.goto('http://localhost:5173/');
  await page.waitForFunction(() => window.__scene?.ready(), null, { timeout: 15000 });
  await page.waitForTimeout(1000); // the headline's entrance
  const marks = await page.evaluate(async () => {
    const { STOP, measureMarks } = await import('/src/scene/director/film.ts');
    const found = measureMarks(document.querySelector('.cc-hero').parentElement);
    const y = Object.fromEntries(Object.entries(STOP).map(([name, film]) => [name, found.find((m) => m.film === film)?.y]));
    const reel = document.querySelector('.cc-reel'), top = (e) => e.getBoundingClientRect().top + scrollY;
    y.refused = reel.classList.contains('is-pinned')
      ? top(reel.parentElement) + document.querySelector('.cc-panel').offsetLeft - innerWidth * 0.435
      : top(document.querySelector('[data-veto-strip]')) - innerHeight * 0.39;
    return y;
  });
  const missing = sections.filter(([, stop]) => !Number.isFinite(marks[stop]));
  if (missing.length) throw new Error(`No place on the page for: ${missing.join()}`);
  await page.evaluate((t) => window.__scene.step({ tier: t }), tier);
  for (const [name, stop] of sections) {
    await page.evaluate((y) => window.scrollTo(0, Math.max(0, y)), stop === 'hero' ? 0 : marks[stop]);
    await page.waitForTimeout(1000); // smooth scrolling
    const frames = stop === 'refused' ? 30 : 420;
    const ms = await page.evaluate((n) => {
      const t = performance.now();
      for (let done = 0; done < n; done += 30) window.__scene.step({ frames: 30, dt: 1 / 60 });
      return (performance.now() - t) / n;
    }, frames);
    // Draw once more inside a frame, so the compositor has something to photograph.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => { window.__scene.step({ frames: 1, dt: 1 / 60 }); requestAnimationFrame(done); })));
    await page.screenshot({ path: `${out}/${name}-${width}.jpg`, type: 'jpeg', quality: 88 });
    console.log(`${name} ${width} (${tier}): ${ms.toFixed(1)} ms per frame`);
  }
  // Every state must balance to exactly 0, and no pair may be split.
  const { gpu, audit } = await page.evaluate(() => ({ gpu: window.__scene.info(), audit: window.__scene.audit() }));
  const balanced = Object.values(audit.states).every((state) => state.sum === 0) && !audit.split && !audit.asymmetric && !audit.broken;
  if (!balanced) process.exitCode = 1;
  console.log(`${width}: ${audit.count} particles, ${balanced ? 'balanced' : 'NOT BALANCED ' + JSON.stringify(audit)} · ${gpu}`);
  await page.close();
}));
await browser.close();
