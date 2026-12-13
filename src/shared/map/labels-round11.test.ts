/* ERRATA-v2 69 (round 11, the second shoot): the maps. A label covered another label (« Nouveau rendez-vous » over
   « Centrale »), « Centrale » sat on the route's red line, the moved stop « 3 » sat on the start's pin, the day-map card
   showed numbers with no names, and a thin seam crossed the map between two tiles. `placeLabel` now takes the labels
   already placed as obstacles (the caller adds each one it places) and prefers a side that crosses no route line; `nudgeOff`
   moves a start's badge off a stop it covers; the day map has its strip; the map's own background is the land's colour (no seam line). */
import { describe, it, expect } from 'vitest';
import { placeLabel, nudgeOff, crossesSeg, type Box, type Seg } from './markers';

const disk = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync: (p: URL, enc: 'utf8') => string };
const src = import.meta.url.replace(/shared\/map\/[^/]*$/, '');
const read = (p: string) => disk.readFileSync(new URL(src + p), 'utf8');

const MAP: Box = { left: 0, top: 0, right: 400, bottom: 240 };
const at = (x: number, y: number, r = 17): Box => ({ left: x - r, top: y - r, right: x + r, bottom: y + r });

describe('ERRATA 69: labels never over each other, off the route when they can, the start never under a stop', () => {
  it('a label already placed is an obstacle: « Centrale » goes to another side than « Nouveau rendez-vous »', () => {
    const home = at(200, 150, 23);
    // the new stop's label, placed first, sits right under the start's usual place (below)
    const placed: Box = { left: 150, top: 178, right: 300, bottom: 204 };
    expect(placeLabel(home, { w: 90, h: 26 }, MAP, [], 'home')).toBe('below');
    expect(placeLabel(home, { w: 90, h: 26 }, MAP, [placed], 'home')).not.toBe('below');
  });
  it('a side that crosses the route line is taken only when no other fits (« Centrale » sat on the red line)', () => {
    const home = at(200, 120, 23);
    const route: Seg = [200, 120, 200, 230];   // the line goes straight down from the start
    expect(placeLabel(home, { w: 90, h: 26 }, MAP, [], 'home', [route])).toBe('above');
    // every side crossed: since round 12 (ERRATA 74) a free corner is tried before a side on a line, for a stop and the
    // start; when every place meets a line a stop's name takes its usual side still (a word on a line beats no word), the
    // START's name is not shown (« Centrale » covered the line): labels-round12.test.ts
    const all: Seg[] = [[0, 120, 400, 120], [200, 0, 200, 240]];
    expect(placeLabel(at(200, 120), { w: 90, h: 26 }, MAP, [], 'stop', all)).toMatch(/-(up|down)$/);
    expect(placeLabel(home, { w: 90, h: 26 }, MAP, [], 'home', all)).toMatch(/-(up|down)$/);
  });
  it('a segment meets a box when it passes through it, not when it passes beside it', () => {
    const b: Box = { left: 10, top: 10, right: 50, bottom: 30 };
    expect(crossesSeg(b, [0, 20, 60, 20])).toBe(true);
    expect(crossesSeg(b, [20, 15, 30, 25])).toBe(true);
    expect(crossesSeg(b, [0, 40, 60, 40])).toBe(false);
    expect(crossesSeg(b, [0, 0, 5, 60])).toBe(false);
  });
  it('the start\'s badge moves off a stop it covers (the moved stop « 3 » sat on « Centrale »), the least it must', () => {
    const home = at(100, 100, 23), stop = at(108, 96);
    const [dx, dy] = nudgeOff(home, [stop]);
    const moved: Box = { left: home.left + dx, right: home.right + dx, top: home.top + dy, bottom: home.bottom + dy };
    const meet = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    expect(meet(moved, stop)).toBe(false);
    expect(Math.hypot(dx, dy)).toBeLessThan(60);
    expect(nudgeOff(home, [at(300, 100)])).toEqual([0, 0]);
  });
  it('the day-map card names its stops (the strip under the map), and no seam line between two tiles', () => {
    expect(read('shared/moment/RouteListsInline.tsx')).toMatch(/data-testid="route-lists-stops"/);
    // the hair between two tiles is the land's colour (a tile drawn larger blurred its own edge into a brighter line)
    const css = read('shared/map/mapview.css').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/\.mv\.leaflet-container \{ background-color: #ebe8e1; \}/);
    expect(css).not.toMatch(/\.leaflet-tile[^{]*\{[^}]*width: 25\d/);
  });
  it('the map arranges its words again once it settles (a resize, a late fit), not only after a zoom or a move', () => {
    const mv = read('shared/map/MapView.tsx');
    expect(mv).toMatch(/map\.on\('zoomend moveend resize viewreset'/);
    expect(mv).toMatch(/setTimeout\(\(\) => arrangeLabels/);
  });
});
