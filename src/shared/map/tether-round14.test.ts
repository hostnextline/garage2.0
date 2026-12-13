/* ERRATA-v2 88 (round 14): on the move map, the tether from the H.I.S badge to the route has the route's width (and its
   opacity) and a round join: no thin elbow where they meet (the fifth shoot's « 04-deplacement »: a 4 px tether met a
   5 px route, its light casing drawn across the route's start). */
import { describe, it, expect } from 'vitest';
import { setPush } from './MapView';

const disk = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync: (p: URL, enc: 'utf8') => string };
const src = import.meta.url.replace(/shared\/map\/[^/]*$/, '');
const css = disk.readFileSync(new URL(src + 'shared/map/mapview.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rule = (sel: string) => { const m = new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css); return m ? m[1] : ''; };

describe('ERRATA 88: the tether is the route leaving the badge', () => {
  it('it takes the width and the look (opacity over its casing) of the route line it joins (a stop moved apart: the default 4 px)', () => {
    const mk = document.createElement('span');
    mk.className = 'mv-mk mv-home';
    mk.innerHTML = '<span class="mv-badge"></span>';
    setPush(mk, -30, 40, '#d3000e', { weight: 5, opacity: 0.9 });
    const t = mk.querySelector<HTMLElement>(':scope > .mv-tether')!;
    expect(t.style.getPropertyValue('--tw')).toBe('5px');
    expect(t.style.getPropertyValue('--tp')).toBe('90%');
    expect(t.style.width).toBe('50px');
    setPush(mk, -30, 41, 'var(--c)');
    expect(mk.querySelector<HTMLElement>(':scope > .mv-tether')!.style.getPropertyValue('--tw')).toBe('4px');
  });
  it('its core is the route\'s width with round ends, its round end ON the route\'s start (half a width past the true place); its light casing stops before the join', () => {
    const core = rule('.mv-tether::after'), casing = rule('.mv-tether::before');
    expect(core).toMatch(/border-radius:\s*999px/);
    // the route's colour as it shows over its light casing, solid: no darker dot where the tether lies on the route
    expect(core).toMatch(/background:\s*color-mix\(in srgb, var\(--tc, var\(--ink-2\)\) var\(--tp, 100%\), var\(--solid\)\)/);
    expect(core).not.toMatch(/opacity:/);
    // the core's far end: half a width past the tether's end (its round cap centred on the true place, as the route's own)
    expect(core).toMatch(/right:\s*calc\(var\(--tw,\s*4px\)\s*\/\s*-2\)/);
    // the casing ends half a width before the true place: nothing light is drawn across the route where they meet
    expect(casing).toMatch(/right:\s*calc\(var\(--tw,\s*4px\)\s*\/\s*2\)/);
    // the element itself draws nothing (no thin box with a ring of its own)
    expect(rule('.mv-tether')).not.toMatch(/background:|box-shadow:/);
  });
});

describe('ERRATA 88 (b), 80 (b): the hair across the phone’s « Sur la carte »', () => {
  it('a tile is placed with a 2D translate, never translate3d (each tile its own composited layer: at ×3 the seam of two tile rows drew nothing, measured)', async () => {
    const { flatTile } = await import('./MapView');
    const img = document.createElement('img');
    img.style.transform = 'translate3d(143px, 204px, 0px)';
    flatTile(img);
    expect(img.style.transform).toBe('translate(143px, 204px)');
    img.style.transform = 'translate3d(-113.5px, -52px, 0px)';
    flatTile(img);
    expect(img.style.transform).toBe('translate(-113.5px, -52px)');
    // anything else is left alone
    img.style.transform = 'scale(2)';
    flatTile(img);
    expect(img.style.transform).toBe('scale(2)');
  });
  it('every tile layer of a map listens for its tiles as they are placed (tileloadstart), TomTom’s and OpenStreetMap’s', () => {
    const src = disk.readFileSync(new URL(import.meta.url.replace(/shared\/map\/[^/]*$/, '') + 'shared/map/MapView.tsx'), 'utf8');
    const made = src.match(/L\.tileLayer\([^)]*\)[^;]*/g) ?? [];
    expect(made.length).toBeGreaterThanOrEqual(2);
    for (const m of made) expect(m).toMatch(/\.on\('tileloadstart', flatOf\)/);
  });
});
