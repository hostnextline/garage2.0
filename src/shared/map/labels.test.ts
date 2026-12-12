/* ERRATA-v2 60 (round 10, the photographer's pictures): on the maps, a marker's words never go past the map's edge
   (« Nouveau rendez-v… », « Centrale » cut at the bottom) and never cover a stop's number (« Jean Tremblay » over the stops 1
   and 2). `placeLabel` chooses the side of each label from the marker's box, the label's size, the map's box and the other
   markers' boxes: its usual side first, then the others, else none (the strip under the map still names the stop). The
   new / moved stop is drawn in a colour of the theme (`--new-stop`): dark in the light theme, light in the dark one. */
import { describe, it, expect } from 'vitest';
import { placeLabel, iconSpec, type Box } from './markers';
import { NEW_STOP_COLOR } from '../moment/preview';

// the test runner empties CSS imports (even ?raw): the stylesheets are read from the disk
const disk = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync: (p: URL, enc: 'utf8') => string };
const src = import.meta.url.replace(/shared\/map\/[^/]*$/, '');
const read = (p: string) => disk.readFileSync(new URL(src + p), 'utf8');

const MAP: Box = { left: 0, top: 0, right: 300, bottom: 200 };
const at = (x: number, y: number, r = 17): Box => ({ left: x - r, top: y - r, right: x + r, bottom: y + r });
const SIZE = { w: 140, h: 26 };

describe('placeLabel: never past the edge, never over a number', () => {
  it('room on the right: the usual side', () => {
    expect(placeLabel(at(60, 100), SIZE, MAP, [])).toBe('right');
  });
  it('near the right edge: the left side (« Nouveau rendez-v… » was cut)', () => {
    expect(placeLabel(at(250, 100), SIZE, MAP, [])).toBe('left');
  });
  it('another stop\'s number on the right: the other side (« Jean Tremblay » covered 1 and 2)', () => {
    const wide: Box = { left: 0, top: 0, right: 400, bottom: 200 };
    expect(placeLabel(at(180, 100), SIZE, wide, [at(260, 100)])).toBe('left');
    expect(placeLabel(at(180, 100), SIZE, wide, [])).toBe('right');
  });
  it('the start\'s name goes below; at the bottom edge, above (« Centrale » was cut)', () => {
    expect(placeLabel(at(150, 60, 23), { w: 80, h: 26 }, MAP, [], 'home')).toBe('below');
    expect(placeLabel(at(150, 180, 23), { w: 80, h: 26 }, MAP, [], 'home')).toBe('above');
  });
  it('nowhere: no words on the map at all (better than a word over a number)', () => {
    const crowd = [at(60, 100), at(130, 100), at(95, 60), at(95, 140)];
    expect(placeLabel(at(95, 100), { w: 60, h: 26 }, MAP, crowd)).toBeNull();
  });
  it('a map not laid out yet (no size): the usual side, nothing measured', () => {
    expect(placeLabel(at(0, 0), SIZE, { left: 0, top: 0, right: 0, bottom: 0 }, [])).toBe('right');
  });
});

describe('the new / moved stop in dark mode', () => {
  it('its colour is the theme\'s (`--new-stop`), its number in the theme\'s ink', () => {
    expect(NEW_STOP_COLOR).toBe('var(--new-stop)');
    const html = iconSpec({ id: 'new', kind: 'job', lat: 45.5, lng: -73.6, color: NEW_STOP_COLOR, number: 3, active: true, label: 'Jean T.' }).html;
    expect(html).toContain('--c:var(--new-stop)');
    expect(html).toContain('--ci:var(--new-stop-ink)');
  });
  it('the light theme draws it dark, the dark themes light, with a readable number; the strip\'s chip too', () => {
    const tokens = read('ui/styles/tokens.css');
    const light = /:root, \[data-theme='his'\]\[data-mode='light'\] \{[^}]*--new-stop: (#[0-9A-Fa-f]{6});[^}]*--new-stop-ink: (#[0-9A-Fa-f]{6})/.exec(tokens);
    const dark = /\[data-theme='his'\]\[data-mode='dark'\], \[data-mode='dark'\] \{[^}]*--new-stop: (#[0-9A-Fa-f]{6});[^}]*--new-stop-ink: (#[0-9A-Fa-f]{6})/.exec(tokens);
    expect(light && dark, 'tokens: --new-stop / --new-stop-ink in the light and the dark block').toBeTruthy();
    const lum = (hex: string) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((s) => (s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const ratio = (a: string, b: string) => { const [p, q] = [lum(a), lum(b)].sort((x, y) => y - x); return (p + 0.05) / (q + 0.05); };
    expect(lum(light![1])).toBeLessThan(0.1);
    expect(lum(dark![1])).toBeGreaterThan(0.6);
    expect(ratio(light![1], light![2])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(dark![1], dark![2])).toBeGreaterThanOrEqual(4.5);
    for (const theme of ['or', 'emeraude', 'saphir', 'bordeaux']) expect(new RegExp(`\\[data-theme='${theme}'\\] \\{[^}]*--new-stop: #`).test(tokens), theme).toBe(true);
    const booking = read('shared/moment/booking.css');
    expect(booking).toMatch(/\.bp-pop-stop\.is-new \{[^}]*background: var\(--new-stop\)/);
    expect(read('shared/map/mapview.css')).toMatch(/\.mv-num \{[^}]*color: var\(--ci, #fff\)/);
  });
});
