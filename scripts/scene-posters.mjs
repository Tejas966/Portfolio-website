// Renders the pictures shown where the scene can't run: node scripts/scene-posters.mjs (with the dev server running)
// They come from the scene itself, on an empty page, so they always match it. Run it again after changing the look.
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const out = 'public/images/scene';
mkdirSync(out, { recursive: true });
// `film` is the moment (director/film.ts). `box` is the element the page centres the picture on, in CSS pixels.
// `small` adds a second file for phones.
const pictures = [
  { name: 'eye', film: 0, width: 1600, height: 1100, box: [727, 413] },
  { name: 'veto', film: 1, width: 1400, height: 1000, veto: true, small: true },
  { name: 'rings', film: 2, width: 1400, height: 1000, small: true },
  { name: 'survey', film: 3, width: 1400, height: 1000, small: true },
  { name: 'sign', film: 5, width: 1400, height: 1000, small: true },
  { name: 'rest', film: 7, width: 1400, height: 900, crop: [588, 141, 840, 600] },
];
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
await Promise.all([0, 1].map(async (worker) => {
  for (const p of pictures.filter((_, i) => i % 2 === worker)) {
    const page = await browser.newPage({ viewport: { width: p.width, height: p.height }, deviceScaleFactor: 1.5 });
    page.on('console', (m) => { if (m.type() === 'error') { console.error(m.text()); process.exitCode = 1; } });
    const [w, h] = p.box ?? [0, 0], x = (p.width - w) / 2, y = (p.height - h) / 2;
    // Words may appear all around the eye, so the light is held down there exactly as it is behind real words.
    const words = p.box ? [[0, 0, p.width, y - 90], [0, y + h, p.width, p.height - y - h], [0, y - 90, x - 60, h + 90], [x + w + 60, y - 90, x - 60, h + 90]] : [];
    await page.route('**/poster', (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><style>
      body { margin: 0; background: #0b0b0d; overflow: hidden } canvas { position: fixed; inset: 0; width: 100%; height: 100% } div { position: absolute }</style>
      <main><canvas></canvas>${p.box ? `<div class="cc-eye" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"></div>` : ''}
      ${p.veto ? '<div data-veto-strip data-approach="1"></div>' : ''}
      ${words.map((r) => `<div class="cc-hero__line" style="left:${r[0]}px;top:${r[1]}px"><div style="position:static;width:${r[2]}px;height:${r[3]}px"></div></div>`).join('')}</main>` }));
    await page.goto('http://localhost:5173/poster');
    await page.evaluate(async () => {
      const { createScene } = await import('/src/scene/index.ts');
      createScene(document.querySelector('canvas'), { root: document.querySelector('main'), onState() {} });
    });
    await page.waitForFunction(() => window.__scene?.ready(), null, { timeout: 15000 });
    const files = await page.evaluate(async ({ film, veto, crop, small }) => {
      const scene = window.__scene, strip = document.querySelector('[data-veto-strip]');
      if (strip) strip.dataset.approach = '0.5';
      scene.step({ tier: 'high', progress: film, frames: 1, dt: 1 / 60 });
      await new Promise((r) => setTimeout(r, 200));
      for (let i = 0; i < 26; i++) scene.step({ progress: film, frames: 30, dt: 1 / 60 });
      if (strip) strip.dataset.approach = '1';
      if (veto) scene.step({ progress: film, frames: 26, dt: 1 / 60 });
      scene.step({ progress: film, frames: 96, dt: 0, settle: true }); // one moment, averaged until it is clean
      const from = document.querySelector('canvas'), to = document.createElement('canvas');
      const [cx, cy, cw, ch] = crop ?? [0, 0, from.clientWidth, from.clientHeight], k = from.width / from.clientWidth;
      to.width = cw; to.height = ch;
      const c = to.getContext('2d');
      c.imageSmoothingQuality = 'high';
      c.drawImage(from, cx * k, cy * k, cw * k, ch * k, 0, 0, cw, ch);
      // Fade to nothing at the edges, so the picture has no frame on the page.
      c.globalCompositeOperation = 'destination-in';
      c.setTransform(to.width / 2, 0, 0, to.height / 2, to.width / 2, to.height / 2);
      const g = c.createRadialGradient(0, 0, 0.62, 0, 0, 1);
      for (let i = 0; i <= 10; i++) g.addColorStop(i / 10, `rgba(0,0,0,${(1 + Math.cos((Math.PI * i) / 10)) / 2})`);
      c.fillStyle = g;
      c.fillRect(-1, -1, 2, 2);
      const less = document.createElement('canvas');
      less.width = 900; less.height = Math.round((900 * ch) / cw);
      const l = less.getContext('2d');
      l.imageSmoothingQuality = 'high';
      l.drawImage(to, 0, 0, less.width, less.height);
      return (small ? [to, less] : [to]).map((c) => c.toDataURL('image/webp', 0.6).split(',')[1]);
    }, p);
    files.forEach((data, i) => {
      const file = `${out}/${p.name}${i ? '-small' : ''}.webp`;
      writeFileSync(file, Buffer.from(data, 'base64'));
      console.log(`${file}: ${(statSync(file).size / 1024).toFixed(0)} KB`);
    });
    await page.close();
  }
}));
await browser.close();
