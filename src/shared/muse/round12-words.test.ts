/* Round 12 (ERRATA-v2 75–77, the third shoot): the layout and the words outside the cards. 75: the computer's « La carte de
   Muse » keeps air under its buttons (a sheet keeps room under what is scrolled into view), the autopilot's « Éteint · Essai ·
   En vrai » fills its bar in three equal parts. 76: every French word of Muse's dictionaries has its no-break spaces
   (verify11's W6 reader: before « : ; ? ! », inside « », a number and its unit), the hour lists, today's request
   « Aujourd’hui, 6 h 11 ». 77: a 320 px phone — the top bar's title in a few words, the tab labels inside their tab, the
   red count on ✨ inside the screen. (The same reader runs over every Muse screen in a browser: tests/e2e/muse.test.cjs
   step 16.) */
import { describe, it, expect } from 'vitest';
import { muse } from '../../i18n/fr/muse';
import { museAdmin } from '../../i18n/fr/museAdmin';
import { museCards } from '../../i18n/fr/museCards';
import { museChat } from '../../i18n/fr/museChat';
import { talkStamp } from '../../lib/dates';
import { shortName } from '../../app/bars';

const disk = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync: (p: URL, enc: 'utf8') => string };
const src = import.meta.url.replace(/shared\/muse\/[^/]*$/, '');
const read = (p: string) => disk.readFileSync(new URL(src + p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** every string of a dictionary, with its key */
function strings(o: unknown, at = ''): [string, string][] {
  if (typeof o === 'string') return [[at, o]];
  if (o && typeof o === 'object') return Object.entries(o).flatMap(([k, v]) => strings(v, at ? `${at}.${k}` : k));
  return [];
}
/** verify11's W6 reader on one string (placeholders filled the way the screens fill them) */
function faults(s: string): string[] {
  const t = s.replace(/\{[a-z]+\}/gi, (m) => (/n|count|total|d|min|time/i.test(m) ? '12' : 'Mot'));
  const out: string[] = [];
  if (/\d (min|h|\$|km|%)(?![\p{L}])/u.test(t)) out.push('plain space before a unit');
  if (/(^|\s)[+−] \d/.test(t)) out.push('plain space after a sign');
  if (/[\p{L}\d»)] ([?!;:])/u.test(t)) out.push('plain space before ? ! ; :');
  if (/« | »/.test(t)) out.push('plain space inside « »');
  if (/[\p{L}]'[\p{L}]/u.test(t)) out.push('straight apostrophe');
  return out;
}

describe('ERRATA 76: Muse\'s words have their no-break spaces', () => {
  it('every French string of Muse\'s four dictionaries passes verify11\'s W6 reader (« Écrit par Muse : … », « Essai : … », the empty requests text…)', () => {
    const all = [muse, museAdmin, museCards, museChat].flatMap((d, i) => strings(d, ['muse', 'museAdmin', 'museCards', 'museChat'][i]));
    expect(all.length).toBeGreaterThan(200);
    const bad = all.map(([k, v]) => [k, v, faults(v)] as const).filter(([, , f]) => f.length);
    expect(bad.map(([k, v, f]) => `${k}: ${f.join(', ')} — ${v}`)).toEqual([]);
    expect(museChat.written).toBe('Écrit par Muse : relis avant d’envoyer');
  });
  it('the hour lists and a text\'s time never break (« 8 h 15 », « 5 h 25 »)', () => {
    expect(read('shared/muse/chat/PilotSettings.tsx')).toMatch(/unbroken\(clock\(/);
    const now = new Date();
    expect(talkStamp(now.toISOString())).not.toMatch(/ /);
  });
  it('a request sent today: « Aujourd’hui, 6 h 11 », like the texts (this year: no year)', () => {
    expect(museAdmin.sentToday).toBe('Aujourd’hui, {time}');
    const r = read('features/muse/admin/Requests.tsx');
    expect(r).toMatch(/isToday\(iso\)/);
    expect(r).toMatch(/talkStamp\(iso, lang\.value\)/);
    expect(r).toMatch(/\.join\(SEP\)/);
  });
});

describe('ERRATA 75: the layout', () => {
  it('a sheet keeps air under what is scrolled into view (the computer\'s « La carte de Muse »: « Réserver » sat on its bottom edge)', () => {
    const body = /\.sheet-body \{([^}]*)\}/.exec(read('ui/styles/components.css'))?.[1] ?? '';
    expect(body).toMatch(/scroll-padding-block:\s*var\(--sp-4\)\s*calc\(/);
  });
  it('the autopilot\'s « Éteint · Essai · En vrai » fills its bar in three equal parts', () => {
    expect(read('shared/muse/chat/PilotSettings.tsx')).toMatch(/class="seg-fill" data-testid="muse-pilot-mode"/);
    const rule = /\.seg\.seg-fill \{([^}]*)\}/.exec(read('ui/styles/components.css'))?.[1] ?? '';
    expect(rule).toMatch(/grid-auto-columns:\s*minmax\(0, 1fr\)/);
    expect(rule).toMatch(/width:\s*100%/);
  });
  it('the move card\'s buttons: the first the whole row, the others sharing the row under it', () => {
    const css = read('shared/muse/cards.css');
    expect(css).toMatch(/\.muse-card-actions\.is-lead \{ display: flex; flex-direction: column; \}/);
    // the row under « Confirmer » never wraps: each button takes its words' room and shares what is left
    expect(css).toMatch(/\.muse-card-actions-rest \{ display: flex; gap: var\(--sp-2\); \}/);
    expect(css).toMatch(/\.muse-card-actions-rest > \.btn \{ flex: 1 1 auto; min-width: 0; white-space: normal;/);
  });
});

describe('ERRATA 77: a 320 px phone', () => {
  it('the top bar\'s title in a few words under 360 px (« H.I.S »), the whole name above', () => {
    expect(shortName('Mécanique Mobile H.I.S')).toBe('H.I.S');
    expect(shortName('Garage')).toBe('Garage');
    const css = read('app/shell.css');
    expect(css).toMatch(/@media \(max-width: 359px\) \{[\s\S]*\.topbar \.brand-long \{ display: none; \}[\s\S]*\.topbar \.brand-short \{ display: block; \}/);
  });
  it('the tab labels get room (smaller words, a smaller « + »), the red count on ✨ stays inside the screen', () => {
    const css = read('app/shell.css');
    expect(css).toMatch(/@media \(max-width: 359px\) \{[\s\S]*\.tab \{ font-size: 10\.5px;/);
    const m = /\.muse-bubble\.in-bar \.muse-count \{ top: (-?\d+)px/.exec(read('features/muse/muse.css'));
    // the bubble's top sits 4 px under the screen's top (the bar's 8 px, its -4 px margin): the count never goes above it
    expect(Number(m?.[1])).toBeGreaterThanOrEqual(-4);
  });
});
