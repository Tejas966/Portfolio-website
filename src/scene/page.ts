import { config } from './config';
import { MAX_WORDS, type Box, type Viewport } from './director';
import { FILM_END, filmAt, measureMarks, type Mark } from './director/film';

/** Everything on the home page the scene must stay dark behind. Whole blocks, so the list stays short. */
const WORDS = [
  '.cc-top__name', '.cc-top nav', '.cc-watcher__cap', '.cc-hero__role', '.cc-hero__id', '.cc-hero__line', '.cc-hero__foot > p', '.cc-hero__foot .cc-actions',
  '.cc-reel__intro', '.cc-panel__text', '.cc-monitor__cap', '.cc-chapters', '.cc-also > h2', '.cc-also ul', '.cc-about > h2', '.cc-about__big', '.cc-about__rest', '.cc-chips',
  '.cc-section-head > h2', '.cc-section-head > p', '.cc-tools__group', '.cc-record ol', '.cc-contact > .cc-eyebrow', '.cc-contact > h2', '.cc-contact__lede', '.cc-contact__row', '.cc-contact .cc-actions', '.cc-foot',
].join(',');

const approach = (from: number, to: number, rate: number, dt: number) => to + (from - to) * Math.exp(-rate * dt);

/** Reads the page for the director: where we are in the film, where the words are, and what the visitor is doing. */
export class Page {
  private marks: Mark[] = [];
  private words: Element[] = [];
  private readonly range = document.createRange();
  private readonly pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  private film: number | null = null;
  private dark: Box[] = [];
  /** The canvas in CSS pixels. On phones it is a little taller than the window while the address bar shows. */
  private size = { width: window.innerWidth, height: window.innerHeight };
  private refusedFor = -1;
  private hold = { active: false, x: 0, y: 0, seconds: 0, note: 0, left: 0 };
  /** Set by the scene each frame: the pupil on screen, for the hold. */
  pupil = { x: 0, y: 0, radius: 0 };

  constructor(private readonly root: HTMLElement) {
    window.addEventListener('pointermove', this.onMove, { passive: true });
    window.addEventListener('pointerdown', this.onDown, { passive: true });
    for (const end of ['pointerup', 'pointercancel', 'blur'] as const) window.addEventListener(end, this.onUp);
    this.measure();
  }

  /** Call when the layout may have changed. */
  measure() {
    this.marks = measureMarks(this.root);
    this.words = [...document.querySelectorAll(WORDS)];
  }

  private ndc(e: PointerEvent): [number, number] { return [(e.clientX / this.size.width) * 2 - 1, 1 - (e.clientY / this.size.height) * 2]; }

  private readonly onMove = (e: PointerEvent) => {
    [this.pointer.tx, this.pointer.ty] = this.ndc(e);
    if (this.hold.active && Math.hypot(e.clientX - this.hold.x, e.clientY - this.hold.y) > 14) this.hold.active = false;
  };
  /**
   * The canvas can't be clicked, so listen on the page, and leave links, buttons and text selection alone.
   * Text is judged by its own ink: a headline's element can stretch right across the eye.
   */
  private readonly onDown = (e: PointerEvent) => {
    if (e.button !== 0 || (e.target as Element | null)?.closest?.('a, button, input')) return;
    const [x, y] = this.ndc(e);
    if (this.dark.some(([l, b, r, t]) => x >= l && x <= r && y >= b && y <= t)) return;
    if (Math.hypot(e.clientX - this.pupil.x, e.clientY - this.pupil.y) > Math.max(this.pupil.radius, 28)) return;
    this.hold = { ...this.hold, active: true, x: e.clientX, y: e.clientY };
  };
  private readonly onUp = () => { this.hold.active = false; };

  private boxes(width: number, height: number): Box[] {
    const out: Box[] = [];
    for (const element of this.words) {
      const block = element.getBoundingClientRect();
      if (!block.width || block.bottom < -20 || block.top > height + 20 || block.right < -20 || block.left > width + 20) continue;
      // The box of the words themselves; a block's own box can run the full width of its container.
      this.range.selectNodeContents(element);
      const r = this.range.getBoundingClientRect();
      out.push([(r.left / width) * 2 - 1, 1 - (r.bottom / height) * 2, (r.right / width) * 2 - 1, 1 - (r.top / height) * 2]);
      if (out.length === MAX_WORDS) break;
    }
    return out;
  }

  /** `film` overrides the scroll position (development captures). */
  read(width: number, height: number, dt: number, film?: number): { progress: number; viewport: Viewport } {
    const wanted = film ?? filmAt(this.marks, window.scrollY);
    // A heavy camera: it follows the page a beat behind. Jumps (links, reloads) land directly.
    this.film = this.film === null || film !== undefined || dt === 0 || Math.abs(wanted - this.film) > 2.2 ? wanted : approach(this.film, wanted, 5.5, dt);
    this.pointer.x = approach(this.pointer.x, this.pointer.tx, 1.6, dt);
    this.pointer.y = approach(this.pointer.y, this.pointer.ty, 1.6, dt);

    const strip = this.root.querySelector<HTMLElement>('[data-veto-strip]');
    const travelled = Number(strip?.dataset.approach ?? 0);
    this.refusedFor = travelled < 1 ? -1 : this.refusedFor < 0 ? 0 : this.refusedFor + dt;

    const h = this.hold, { holdSeconds, showSeconds } = config.note;
    h.seconds = h.active && h.left <= 0 ? h.seconds + dt : approach(h.seconds, 0, 2.5, dt);
    if (h.seconds >= holdSeconds) { h.left = showSeconds; h.seconds = 0; h.active = false; }
    h.left = Math.max(0, h.left - dt);
    // Aims past 1, so the letters really arrive; at 99% every point still trails a haze.
    h.note = Math.min(1, approach(h.note, h.left > 0 ? 1.06 : 0, 2.2, dt));
    if (h.note < 0.003) h.note = 0;

    this.size = { width, height };
    this.dark = this.boxes(width, height);
    const eye = this.root.querySelector('.cc-eye')?.getBoundingClientRect();
    // On narrow screens the space under the contact links is kept free for the ring.
    const contact = width < 900 && width < height ? this.root.querySelector('.cc-contact') : null;
    const ring = contact && contact.getBoundingClientRect().bottom - parseFloat(getComputedStyle(contact).paddingBottom) / 2;
    return {
      progress: this.film / FILM_END,
      viewport: {
        width, height,
        anchor: eye?.width ? [((eye.left + eye.width / 2) / width) * 2 - 1, 1 - ((eye.top + eye.height / 2) / height) * 2] : undefined,
        rest: ring === null ? undefined : [0, 1 - (ring / height) * 2],
        words: this.dark,
        pointer: [this.pointer.x, this.pointer.y],
        ember: { approach: travelled, since: this.refusedFor },
        puzzle: { hold: Math.min(1, h.seconds / holdSeconds), note: h.note },
      },
    };
  }

  destroy() {
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerdown', this.onDown);
    for (const end of ['pointerup', 'pointercancel', 'blur'] as const) window.removeEventListener(end, this.onUp);
  }
}
