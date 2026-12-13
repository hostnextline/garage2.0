/* ERRATA-v2 74 (round 12, the third shoot): the maps. On the move card the moved stop « 3 » still lay on the start's pin:
   the badge was pushed until the two BOXES met no more, but the stop's rings and the badge's rings and shadow are drawn
   past those boxes. `drawnBox` grows a box by what its `box-shadow` draws, and the start's badge is pushed until what both
   draw is clear by ≥ 4 px. « Centrale » covered the route line on the phone: the start's name tries the four corners after
   the four sides, and is not shown when every place meets a line. The tile seam on « Sur la carte » (computer): a small map
   takes whole zoom levels. */
import { describe, it, expect } from 'vitest';
import { placeLabel, nudgeOff, drawnBox, labelBox, crossesSeg, type Box, type Seg } from './markers';

const disk = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync: (p: URL, enc: 'utf8') => string };
const src = import.meta.url.replace(/shared\/map\/[^/]*$/, '');
const read = (p: string) => disk.readFileSync(new URL(src + p), 'utf8');
const MAP: Box = { left: 0, top: 0, right: 390, bottom: 300 };
const at = (x: number, y: number, r = 17): Box => ({ left: x - r, top: y - r, right: x + r, bottom: y + r });
const shift = (b: Box, [dx, dy]: [number, number]): Box => ({ left: b.left + dx, right: b.right + dx, top: b.top + dy, bottom: b.bottom + dy });
/** the gap between two boxes (negative: they overlap) */
const gap = (a: Box, b: Box) => Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom);

// the shadows mapview.css gives, as Chromium computes them
const STOP_ACTIVE = 'rgb(255, 255, 255) 0px 0px 0px 3px, rgb(17, 24, 39) 0px 0px 0px 6px, rgba(0, 0, 0, 0.65) 0px 8px 16px -6px';
const BADGE = 'rgb(209, 213, 219) 0px 0px 0px 2px, rgb(156, 163, 175) 0px 0px 0px 3.5px, rgba(0, 0, 0, 0.75) 0px 10px 20px -8px';

describe('ERRATA 74: what the markers DRAW, and the start\'s name off the route', () => {
  it('drawnBox: the rings grow the box on every side, the soft shadow below it, an inset draws nothing outside', () => {
    const b = at(100, 100);
    const d = drawnBox(b, STOP_ACTIVE);
    expect([b.left - d.left, d.right - b.right, b.top - d.top, d.bottom - b.bottom]).toEqual([10, 10, 6, 18]);
    expect(drawnBox(b, 'none')).toEqual(b);
    expect(drawnBox(b, 'inset 0 0 0 9px red')).toEqual(b);
    expect(drawnBox(b, '0 0 0 4px var(--solid)')).toEqual({ left: 79, right: 121, top: 79, bottom: 121 });
  });
  it('the moved stop on the start: the badge is pushed until both rings and shadows are clear by ≥ 4 px (the boxes alone touched)', () => {
    const stop = at(150, 120, 19), badge = at(150, 150, 23);
    const ds = drawnBox(stop, STOP_ACTIVE), db = drawnBox(badge, BADGE);
    // round 11's push: boxes only — the drawn marks still overlap
    const old = nudgeOff(badge, [stop]);
    expect(gap(drawnBox(shift(badge, old), BADGE), ds)).toBeLessThan(4);
    // round 12: the drawn boxes
    const now = nudgeOff(db, [ds]);
    expect(gap(shift(db, now), ds)).toBeGreaterThanOrEqual(4);
    expect(Math.hypot(...now)).toBeLessThan(120);
  });
  it('the pushed badge stays inside the map: the shortest push that clears the stop with the badge inside (straight down it went half out at the bottom)', () => {
    const map: Box = { left: 0, top: 0, right: 390, bottom: 200 };
    const stop = at(150, 150, 19), badge = at(150, 175, 23);
    const ds = drawnBox(stop, STOP_ACTIVE), db = drawnBox(badge, BADGE);
    const straight = nudgeOff(db, [ds]);
    expect(shift(badge, straight).bottom).toBeGreaterThan(map.bottom);           // round 11's way: out of the map
    const now = nudgeOff(db, [ds], { map, core: badge });
    const moved = shift(badge, now);
    expect(moved.bottom).toBeLessThanOrEqual(map.bottom - 2);
    expect(moved.top).toBeGreaterThanOrEqual(map.top + 2);
    expect(gap(shift(db, now), ds)).toBeGreaterThanOrEqual(4);
  });
  it('the start\'s name tries the four corners when the four sides all meet a line; nowhere free → not shown (a stop\'s name still takes a side on a line)', () => {
    const home = at(150, 150, 23);
    // a line through the start horizontally and one vertically: every side meets one, the corners do not
    const cross: Seg[] = [[0, 150, 390, 150], [150, 0, 150, 300]];
    const side = placeLabel(home, { w: 90, h: 26 }, MAP, [], 'home', cross);
    expect(side).toMatch(/^(right|left)-(up|down)$/);
    expect(cross.some((l) => crossesSeg(labelBox(home, { w: 90, h: 26 }, side!), l))).toBe(false);
    // diagonals too: no free place at all
    const all: Seg[] = [...cross, [0, 0, 390, 300], [0, 300, 390, 0], [0, 130, 390, 130], [0, 170, 390, 170]];
    expect(placeLabel(home, { w: 90, h: 26 }, MAP, [], 'home', all)).toBeNull();
    expect(placeLabel(at(150, 150), { w: 90, h: 26 }, MAP, [], 'stop', all)).toBe('right');
  });
  it('the CSS draws each corner where labelBox says, and the map measures the drawn marks', () => {
    const css = read('shared/map/mapview.css');
    for (const s of ['right-up', 'right-down', 'left-up', 'left-down']) expect(css).toMatch(new RegExp(`\\.mv-label\\[data-side='${s}'\\]`));
    const mv = read('shared/map/MapView.tsx');
    // round 13: the shadow read once (`shadowOf`) and the marker's scale counted (ERRATA 80 d)
    expect(mv).toMatch(/drawnBox\(own, shadowOf\(mk\), scaleOf\(mk, i\)\)/);
  });
  it('a small map takes whole zoom levels (no scaled tile, no hair between two tiles); the big map keeps half levels', () => {
    expect(read('shared/map/MapView.tsx')).toMatch(/zoomSnap: full \? 0\.5 : 1/);
  });
});
