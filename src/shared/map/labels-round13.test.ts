/* ERRATA-v2 80 (round 13, the fourth shoot): the maps. (a) a label never sits under the map's controls (the + / − buttons,
   the credit): no-go boxes — the phone's « Sur la carte » slid « Nouveau rendez-vous » under the « − »; (b) the tile hair
   on the phone's « Sur la carte »: NOT fixed this round (fix13.md: three tries measured, none kept); (c) the move map: the route visibly
   starts at the DRAWN Centrale badge (a tether to its true place), and a stop's name never lies on a route line on a small
   map; (d) two stops never touch: their drawn rings ≥ 4 px apart, the chosen stop's scale(1.12) counted. */
import { describe, it, expect } from 'vitest';
import { placeLabel, labelBox, drawnBox, spreadStops, crossesSeg, STOP_GAP, type Box, type Seg } from './markers';
import { setPush } from './MapView';


const MAP: Box = { left: 0, top: 0, right: 390, bottom: 300 };
const at = (x: number, y: number, r = 17): Box => ({ left: x - r, top: y - r, right: x + r, bottom: y + r });
const shift = (b: Box, [dx, dy]: [number, number]): Box => ({ left: b.left + dx, right: b.right + dx, top: b.top + dy, bottom: b.bottom + dy });
const hits = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const gap = (a: Box, b: Box) => Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom);
const STOP = 'rgb(255, 255, 255) 0px 0px 0px 3px, rgba(0, 0, 0, 0.6) 0px 5px 12px -5px';
const STOP_ACTIVE = 'rgb(255, 255, 255) 0px 0px 0px 3px, rgb(17, 24, 39) 0px 0px 0px 6px, rgba(0, 0, 0, 0.65) 0px 8px 16px -6px';

describe('ERRATA 80 (a): the map\'s controls are no-go boxes', () => {
  it('the new stop beside the zoom buttons (top left): its label never takes a side that meets them (nor their 4 px of air)', () => {
    const zoom: Box = { left: 10, top: 10, right: 60, bottom: 108 };      // + and − (48 px each), Leaflet's top-left corner
    const stop = at(150, 90);
    const size = { w: 120, h: 38 };
    // the right side is taken (another label): the next side, « left », slides under the « − » (round 12's picture)
    const others = [labelBox(stop, size, 'right')];
    const side = placeLabel(stop, size, MAP, others, 'stop', [], { noGo: [zoom] });
    expect(side).not.toBeNull();
    const b = labelBox(stop, size, side!);
    expect(hits(b, { left: zoom.left - 4, top: zoom.top - 4, right: zoom.right + 4, bottom: zoom.bottom + 4 })).toBe(false);
    // without the no-go box the same map would have put it on the buttons
    const before = placeLabel(stop, size, MAP, others, 'stop', []);
    expect(hits(labelBox(stop, size, before!), zoom)).toBe(true);
  });
  it('the credit at the bottom right is one too', () => {
    const credit: Box = { left: 250, top: 278, right: 390, bottom: 300 };
    const stop = at(300, 250);
    const side = placeLabel(stop, { w: 120, h: 34 }, MAP, [], 'stop', [], { noGo: [credit] });
    expect(side === null || !hits(labelBox(stop, { w: 120, h: 34 }, side), credit)).toBe(true);
  });
});

describe('ERRATA 80 (c): a stop\'s name never on a route line (small maps); the route starts at the drawn badge', () => {
  it('every place of « Jean » meets a line: not shown on a small map (the strip names him); the big map keeps the first that fits', () => {
    const jean = at(200, 150);
    const size = { w: 60, h: 24 };
    // lines through every side and corner
    const lines: Seg[] = [[0, 150, 390, 150], [200, 0, 200, 300], [0, 0, 390, 300], [390, 0, 0, 300]];
    for (const side of ['right', 'left', 'below', 'above'] as const) expect(lines.some((l) => crossesSeg(labelBox(jean, size, side), l))).toBe(true);
    expect(placeLabel(jean, size, MAP, [], 'stop', lines, { strict: true })).toBeNull();
    expect(placeLabel(jean, size, MAP, [], 'stop', lines)).toBe('right');
    // a free side is always taken
    expect(placeLabel(jean, size, MAP, [], 'stop', [[0, 150, 100, 150]], { strict: true })).toBe('right');
  });
  it('a marker moved off its true place carries a tether back to it, in the route\'s colour, the icon above it', () => {
    const mk = document.createElement('span');
    mk.className = 'mv-mk mv-home';
    mk.innerHTML = '<span class="mv-badge"></span>';
    setPush(mk, -30, 40, '#d3000e');
    const tether = mk.querySelector<HTMLElement>(':scope > .mv-tether')!;
    expect(tether).not.toBeNull();
    expect(mk.firstElementChild).toBe(tether);                     // painted first: the badge on top
    expect(tether.style.width).toBe('50px');                       // √(30² + 40²)
    expect(tether.style.transform).toBe(`rotate(${Math.atan2(-40, 30)}rad)`);   // back toward the true place
    expect(tether.style.getPropertyValue('--tc')).toBe('#d3000e');
    expect(mk.style.transform).toBe('translate(-30px, 40px)');
    // moved back (or barely): no tether
    setPush(mk, 2, 1, '#d3000e');
    expect(mk.querySelector('.mv-tether')).toBeNull();
  });
});

describe('ERRATA 80 (d): two stops never touch', () => {
  it('the chosen stop drawn at scale(1.12): its rings (and shadow) are drawn bigger too', () => {
    const b = at(100, 100, 19);   // 34 × 1.12 ≈ 38
    const flat = drawnBox(b, STOP_ACTIVE);
    const big = drawnBox(b, STOP_ACTIVE, 1.12);
    // the soft shadow `0 8px 16px -6px` reaches 16 − 6 = 10 px past the side, × 1.12 = 11.2 (round 12 counted 10: verify12's 3.8 px)
    expect(b.left - flat.left).toBeCloseTo(10, 5);
    expect(b.left - big.left).toBeCloseTo(11.2, 5);
    // the rings alone: no blur
    const rings = drawnBox(b, STOP_ACTIVE, 1.12, true);
    expect([b.left - rings.left, rings.bottom - b.bottom].map((v) => +v.toFixed(2))).toEqual([6.72, 6.72]);
  });
  it('« 2 » and « 1 » 2 px apart → moved apart until their rings are ≥ 4 px apart, each half, inside the map', () => {
    const one = drawnBox(at(150, 150), STOP, 1, true), two = drawnBox(at(190, 158), STOP, 1, true);
    expect(gap(one, two)).toBeLessThan(STOP_GAP);
    const [p1, p2] = spreadStops([one, two], { map: MAP });
    expect(gap(shift(one, p1), shift(two, p2))).toBeGreaterThanOrEqual(STOP_GAP);
    expect(p1[0]).toBeLessThan(0); expect(p2[0]).toBeGreaterThan(0);  // away from each other
    expect(Math.abs(Math.abs(p1[0]) - Math.abs(p2[0]))).toBeLessThanOrEqual(1);   // half each
  });
  it('three in a row, the chosen one bigger, one against the map\'s edge: all clear, none out of the map', () => {
    const a = drawnBox(at(22, 100), STOP, 1, true), b = drawnBox(at(60, 104, 19), STOP_ACTIVE, 1.12, true), c = drawnBox(at(98, 100), STOP, 1, true);
    const push = spreadStops([a, b, c], { map: MAP });
    const moved = [a, b, c].map((x, i) => shift(x, push[i]));
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) expect(gap(moved[i], moved[j])).toBeGreaterThanOrEqual(STOP_GAP);
    for (const m of moved) expect(m.left >= MAP.left + 2 && m.right <= MAP.right - 2 && m.top >= 2 && m.bottom <= 298).toBe(true);
  });
  it('stops already apart never move', () => {
    expect(spreadStops([drawnBox(at(50, 50), STOP, 1, true), drawnBox(at(150, 150), STOP, 1, true)], { map: MAP })).toEqual([[0, 0], [0, 0]]);
  });
});
