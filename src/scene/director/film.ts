/** Stops of the film. Whole numbers are the scene's own moments; halves are the text that follows them. */
export const STOP = { hero: 0, veto: 1, vetoText: 1.5, rings: 2, ringsText: 2.5, survey: 3, surveyText: 3.5, quiet: 4, sign: 5, signText: 5.5, quiet2: 6, quiet3: 6.4, rest: 7 } as const;

export const FILM_END = STOP.rest;

/** Ties a scroll position to a stop. */
export interface Mark { y: number; film: number }

/** Piecewise-linear film position for a scroll offset. Marks may arrive out of order or overlap on odd screens. */
export function filmAt(marks: readonly Mark[], y: number): number {
  if (!marks.length) return 0;
  const m = [...marks].sort((a, b) => a.film - b.film);
  for (let i = 1; i < m.length; i++) if (m[i].y <= m[i - 1].y) m[i] = { ...m[i], y: m[i - 1].y + 1 };
  if (y <= m[0].y) return m[0].film;
  for (let i = 1; i < m.length; i++) {
    if (y <= m[i].y) return m[i - 1].film + ((y - m[i - 1].y) / (m[i].y - m[i - 1].y)) * (m[i].film - m[i - 1].film);
  }
  return m[m.length - 1].film;
}

/**
 * Reads the marks from the page itself, so the film follows any change in the length of the text.
 * `data-scene` elements are the empty stretches; the rest are the real sections.
 */
export function measureMarks(root: HTMLElement): Mark[] {
  const vh = window.innerHeight, vw = window.innerWidth, marks: Mark[] = [];
  const top = (e: Element) => e.getBoundingClientRect().top + window.scrollY;
  const centred = (e: Element) => { const r = e.getBoundingClientRect(); return r.top + window.scrollY + r.height / 2 - vh / 2; };
  const find = (s: string) => root.querySelector<HTMLElement>(s);

  marks.push({ y: vh * 0.12, film: STOP.hero });
  const reel = find('.cc-reel'), panels = [...root.querySelectorAll<HTMLElement>('.cc-panel')];
  const chapters = [[STOP.veto, STOP.vetoText], [STOP.rings, STOP.ringsText], [STOP.survey, STOP.surveyText]];
  if (reel) {
    const pinned = reel.classList.contains('is-pinned');
    const start = top(reel.parentElement?.classList.contains('pin-spacer') ? reel.parentElement : reel);
    chapters.forEach(([scene, text], i) => {
      const gap = root.querySelectorAll<HTMLElement>('.cc-gap')[i], panel = panels[i];
      if (!gap || !panel) return;
      const at = (e: HTMLElement) => (pinned ? start + e.offsetLeft + e.offsetWidth / 2 - vw / 2 : centred(e));
      marks.push({ y: at(gap), film: scene }, { y: at(panel), film: text });
    });
  }
  const also = find('.cc-also'), gap = find('.cc-gap--sign'), about = find('.cc-about'), tools = find('.cc-tools'), record = find('.cc-record'), contact = find('.cc-contact');
  if (also) marks.push({ y: top(also) - vh * 0.25, film: STOP.quiet });
  if (gap) marks.push({ y: centred(gap), film: STOP.sign });
  if (about) marks.push({ y: top(about) - vh * 0.1, film: STOP.signText });
  if (tools) marks.push({ y: top(tools) - vh * 0.4, film: STOP.quiet2 });
  if (record) marks.push({ y: top(record) - vh * 0.2, film: STOP.quiet3 });
  if (contact) marks.push({ y: Math.min(centred(contact), document.documentElement.scrollHeight - vh), film: STOP.rest });
  return marks;
}
