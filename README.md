# Tejas Joshi · Portfolio

Personal portfolio for Tejas Joshi. It's a dark, cinematic site built around one idea: AI proposes, rules decide. A real-time scene called **The Invariant** runs behind the home page. Projects appear as chapters in a scroll-pinned reel, and each has its own engineering case study.

The home page has these sections: hero, chapter reel (3 projects), side rooms (smaller work), about, toolkit, record, and contact. Each case study is at `/work/:slug`.

What's on the page, briefly:

- **Hero.** "Tejas Joshi builds AI systems that answer to rules." above the thesis *It watches. It proposes. The rules decide.* The eye is a black hole and its iris is the disc around it. It follows the pointer or keyboard focus, and its caption links to the Echo case study.
- **The scene.** One continuous shot follows the scroll from the hero to the contact section. See [The Invariant](#the-invariant).
- **Chapter reel.** Each chapter pairs a short pitch with a framed "camera feed": the Echo cell, the FundamentalX home page in demo mode (its "illustrative data" banner visible), and the MPLADS dashboard. Echo's panel replays the real veto from the failure demo, stage by stage, as the reel moves. A chapter index (I · II · III) shows where you are and jumps between chapters. Below 900 px each chapter becomes feed first, then title, one line, one number and the case-study link.
- **Case studies.** "On this page" highlights the section you're reading. The Echo pipeline has a "Replay the review" button. FundamentalX shows its home page and a live HTML "metric validity board" (statuses and reasons, never values) in its overview.
- **Footer.** A colophon, and a **Motion: on/off** switch that turns off smooth scroll, the pinned reel and the live scene for visitors who want a calmer page. It's stored in `localStorage` and applied before first paint.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173 (includes the dev-only /previews routes)
npm run build      # typecheck → client build → SSR build → prerender into dist/
npm run preview    # serve dist/ at http://localhost:4173 like a static host
npm run typecheck
npm test           # unit tests for the ledger, shapes, camera path and quality control
npm run lint
```

Requires Node 20+ (developed on Node 22).

## Stack

| Piece | Why it's here |
|---|---|
| React 19 + TypeScript 6 + Vite 8 | Component model, type safety, fast builds |
| React Router 7 | `/`, `/work/:slug`, 404, dev-only `/previews/*` |
| GSAP 3.15 + ScrollTrigger | Pinned horizontal chapter reel, scrubbed about-text, the Echo pipeline diagram, reading progress |
| Lenis 1.3 | Smooth scrolling, driven by the GSAP ticker so both share one frame (`src/site/motion.tsx`) |
| WebGL2, written by hand | The scene (`src/scene/`), with no 3D library. 30 KB gzipped, in its own chunk, loaded after the text is on screen |
| Fontsource | Self-hosted Bricolage Grotesque and Geist, so no third-party font requests |

There's no backend. The site is static and prerendered.

## The Invariant

Every particle is half of a debit/credit pair with equal and opposite whole-number amounts, so the total is always exactly zero. The black hole is the eye, and the matter around it is what the model proposes.

| Section | What the matter does |
|---|---|
| Hero | Orbits the eye as its iris |
| Chapter I | Meets the rule. A vetoed proposal turns crimson, the only use of that colour on the site |
| Chapter II | Settles into rings |
| Chapter III | Forms 11,956 points, 1,355 of them brass: the projects scored and flagged in MPLADS |
| Side rooms, toolkit, record | Goes quiet, at about a quarter of the light |
| About | Writes the initials TJ |
| Contact | Comes to rest as a single ring |

How it's put together:

- `config.ts` holds every number, typed. `ledger.ts`, `formations.ts`, `quality.ts` and `director/` are plain functions with tests.
- `director/` turns scroll position into a camera and a state. `engine/` and `shaders/` draw it. `InvariantCanvas.tsx` is the only React part.
- **Quality.** It starts at 60,000 particles and climbs to 500,000, or 2 million on large screens, while frames stay on time. When they don't, it gives up resolution first, then light-bending detail, then particles.
- **Stills.** Without WebGL2, with reduced motion or data saver, or when the lowest setting can't hold 30 fps, the page shows pictures rendered from the scene instead.
- It stops in a hidden tab, rebuilds after a lost graphics context, and frees everything when you leave the page.

With `npm run dev` running and Chrome installed, two scripts photograph the scene. Run the second again after changing how it looks:

```bash
node scripts/scene-stills.mjs docs/invariant/phase-5   # every section at three screen sizes
node scripts/scene-posters.mjs                         # the stills in public/images/scene/
```

## How the build works

1. `vite build` builds the client bundle.
2. `vite build --ssr src/entry-server.tsx` builds a render function.
3. `scripts/                  prerender, scene stills and posters` renders every route to HTML, with a per-page `<title>`, description and Open Graph tags. It writes:
   - `dist/index.html`
   - `dist/work/<slug>/index.html` **and** `dist/work/<slug>.html`, so `/work/x`, `/work/x/` and `/work/x.html` all work without rewrites
   - `dist/404.html`
   - `dist/robots.txt`
4. The client then hydrates the prerendered HTML (`src/main.tsx`). Content is readable even without JavaScript.

## Deploying

`dist/` is plain static files, and works on Vercel, Netlify, Cloudflare Pages or GitHub Pages (root domain).

- Build command: `npm run build`. Output directory: `dist`.
- **The live domain** is `PRODUCTION_URL` in `scripts/                  prerender, scene stills and posters` (currently `https://tejas-joshi-portfolio.vercel.app`). It's used for canonical URLs, `og:url`, `og:image` (`/og.png`) and `sitemap.xml`. Change it there if the domain changes, or override a single build with `SITE_URL=https://example.com npm run build`.
- Hosts serve `404.html` for unknown paths automatically. `npm run preview` doesn't, and just returns a plain 404.
- GitHub Pages under a sub-path (`user.github.io/repo/`) would need Vite's `base` option; a user site or custom domain works as is.

**Live at https://tejas-joshi-portfolio.vercel.app**, deployed on Vercel from this repo's `main` branch; every push redeploys it.

## Updating content

All copy lives in **`src/data/content.ts`**:

| To change | Edit |
|---|---|
| Name, intro, about, links | `person` |
| Résumé | Put the PDF in `public/`, then set `person.resume = '/tejas-joshi-resume.pdf'`. The download button appears automatically. |
| Projects and case studies | `projects` (each case study is a list of typed blocks: `p`, `list`, `table`, `figure`, `diagram`, `decision`, `code`, `note`) |
| Skills | `toolkit` (each skill must name the project that shows it) |
| Timeline | `record` |
| Unverified fields | Marked `rolePending` / `contextPending`; they render a visible "to confirm" label. Remove the flag once the fact is confirmed. |

Images go in `public/images/` (WebP, with width and height set in the data).

New case studies need:

- a `slug` in `projects`
- an entry in `routes` (automatic, from `projects`)
- optionally a diagram in `src/site/diagrams/Diagrams.tsx`

## Project layout

```
src/
  data/content.ts         all copy + SEO
  site/
    motion.tsx            Lenis + GSAP provider, reduced-motion hook, scroll helper
    Layout.tsx            header/footer, per-route title/meta, scroll and focus on navigation
    pages/                Home, CaseStudy, NotFound
    diagrams/             accessible HTML diagrams (incl. the scroll-driven Echo pipeline)
    styles/site.css       tokens + all production styles (scoped under .cc)
  scene/                  The Invariant: config, director, engine, shaders, tests
  previews/               Phase 3 design concepts A/B/C (dev only, excluded from builds)
  entry-server.tsx        prerender entry
scripts/                  prerender, scene stills and posters
docs/                     research dossier, design directions
```

## Accessibility and motion

- Skip link, landmarks, one `h1` per page, visible focus rings.
- Focus moves to `<main>` (or to the target section) after navigation.
- Contrast is AA or better on every text token.
- `prefers-reduced-motion`:
  - no Lenis and no GSAP
  - the reel stacks vertically
  - still pictures replace the live scene
  - the headline doesn't animate
  - the pipeline diagram shows its final state
- The footer's **Motion** switch gives the same reduced-motion behaviour on request (class `motion-off` on `<html>`, set by an inline script in `index.html` before first paint). When the OS already asks for reduced motion, the switch shows "off (system setting)".
- The scene is `aria-hidden`, takes no focus or clicks, and dims itself behind text. The lowest contrast measured over it was 4.5:1.
- The eye follows keyboard focus as well as the pointer.
- Below 900 px the reel stacks instead of pinning.
- Keyboard focus inside the pinned reel scrolls the page so the focused panel slides into view.

## Measured results (local, `npm run preview`, Lighthouse 13.5 mobile emulation)

| Page | Perf | A11y | Best practices | SEO | LCP |
|---|---|---|---|---|---|
| `/` | 93 | 100 | 100 | 100 | 3.0–3.1 s |
| `/work/room-that-fights-back` | 94 | 100 | 100 | 100 | 3.0 s |
| `/work/fundamentalx` | 95 | 100 | 100 | 100 | 2.8 s |
| `/work/mplads-risk` | 92 | 100 | 100 | 100 | 3.2 s |

Measured on 26 Dec 2026: three runs for `/`, one for each case study. CLS is 0 on every page, and the largest paint on `/` is hero text, not the canvas. On the desktop preset `/` scores 100.

These are local runs on a dev laptop, not field data. A real host with HTTP/2 and compression will differ.

## Known limitations

- **JS weight.** About 153 KB gzipped on every page (React, Router, GSAP and Lenis), plus 30 KB for the scene on the home page.
- **The scene has only been measured on one machine**, a laptop with an RTX 4050. Phone layouts were checked by emulation, not on a real phone.
- **Echo screenshots** are 800 px wide (the mind panel) and 1124 px (the scene), captured from a local run. The live-Gemma latencies in the case study come from the project README; the capture session itself ran in fallback mode because the local model was too slow, and the caption says so.
- **FundamentalX screenshots** come from a local run in demo mode (`fundamentalx-home.webp`, the home page). Every figure it shows is illustrative, and the banner in the capture says so. More pages, such as a metric page with a `not_meaningful` status, would make good additions.
- **Chapter panels** show real captures in a framed “camera feed” (`monitor` in `content.ts`): the Echo cell scene, the FundamentalX home page in demo mode, and the MPLADS dashboard cropped to aggregate cards and the map, so no MP or vendor names appear. They have real alt text, are desaturated until hover or focus, and are lazy-loaded. Case-study heroes still use `bg` as a decorative backdrop.
- **Notes on content:** there's no résumé yet, so no résumé link is shown. The MPLADS live demo returns 404, so it isn't linked. Hackathon results are Tejas's own statements, with no public results page linked. See `docs/portfolio-research.md` §8–9.
- **Tests** cover the scene's logic only. The rest was verified by hand in a browser (see `docs/verification.md`, which predates the scene).
