/* What MapView draws, as plain data: the props a screen gives (markers and lines), the HTML of a marker's icon, and what
   changed since the last drawing, so the map updates only the markers and lines that really changed (a moving dot, a
   label that went from « il y a 3 min » to « 4 min ») instead of drawing everything again. No Leaflet here: tested in
   markers.test.ts. */

export interface MapMarker {
  id: string; lat: number; lng: number;
  kind: 'home' | 'job' | 'person' | 'customer';
  color?: string | null; label?: string; number?: number | string | null; done?: boolean; title?: string; onClick?: () => void;
  /** a second short line under the label (« il y a 2 min », « arrivée vers 10 h 40 ») */
  sub?: string;
  /** draws attention (the stop chosen, the destination of a trip) */
  active?: boolean;
  /** faded (another truck while one is chosen, a position that is getting old) */
  dim?: boolean;
}
export interface MapLine { points: [number, number][]; color?: string | null; dashed?: boolean; weight?: number; opacity?: number }

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export const safeColor = (c: string | null | undefined, fallback: string) => (c && /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\)|[a-z]{3,20}|var\(--[a-z][a-z0-9-]{0,30}\))$/i.test(c.trim()) ? c.trim() : fallback);
/** the new / moved stop's colour is the theme's (`--new-stop`: dark in a light theme, light in a dark one, ERRATA 60): its
    number takes the theme's ink for it */
const inkOf = (c: string) => (c === 'var(--new-stop)' ? ';--ci:var(--new-stop-ink)' : '');

/* ———— where a marker's words go (ERRATA 60): never past the map's edge, never over another marker ———— */
export interface Box { left: number; top: number; right: number; bottom: number }
export type LabelSide = 'right' | 'left' | 'below' | 'above' | 'right-up' | 'right-down' | 'left-up' | 'left-down';
const GAP = 6, EDGE = 2, CORNER = 3;
/** the box the label would take on that side of the marker's own box */
export function labelBox(at: Box, size: { w: number; h: number }, side: LabelSide): Box {
  const cx = (at.left + at.right) / 2, cy = (at.top + at.bottom) / 2;
  if (side === 'right') return { left: at.right + GAP, right: at.right + GAP + size.w, top: cy - size.h / 2, bottom: cy + size.h / 2 };
  if (side === 'left') return { left: at.left - GAP - size.w, right: at.left - GAP, top: cy - size.h / 2, bottom: cy + size.h / 2 };
  if (side === 'below') return { left: cx - size.w / 2, right: cx + size.w / 2, top: at.bottom + GAP, bottom: at.bottom + GAP + size.h };
  if (side === 'above') return { left: cx - size.w / 2, right: cx + size.w / 2, top: at.top - GAP - size.h, bottom: at.top - GAP };
  // the four corners (ERRATA 74): beside the marker, the label's bottom (up) or top (down) just off the marker's middle
  const right = side.startsWith('right');
  const x0 = right ? at.right + GAP : at.left - GAP - size.w;
  const y0 = side.endsWith('up') ? cy - CORNER - size.h : cy + CORNER;
  return { left: x0, right: x0 + size.w, top: y0, bottom: y0 + size.h };
}
const inside = (b: Box, map: Box) => b.left >= map.left + EDGE && b.right <= map.right - EDGE && b.top >= map.top + EDGE && b.bottom <= map.bottom - EDGE;
const hits = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
/** a piece of a route line on the screen: x1, y1, x2, y2 */
export type Seg = [number, number, number, number];
/** does the segment pass through the box (Liang–Barsky) */
export function crossesSeg(b: Box, [x1, y1, x2, y2]: Seg): boolean {
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dy = y2 - y1;
  for (const [p, q] of [[-dx, x1 - b.left], [dx, b.right - x1], [-dy, y1 - b.top], [dy, b.bottom - y1]] as [number, number][]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return t0 < t1;
}
/** the side of a marker's label: its usual side first (the start: below; a stop: right), then the others, the first one
    inside the map and over no other marker NOR another label already placed (`others`: the caller adds each label it
    places, ERRATA 69: « Nouveau rendez-vous » was drawn over « Centrale »), preferring a side that crosses no route line
    (`lines`, ERRATA 69: « Centrale » sat on the red line; when every side that fits crosses one, the first that fits);
    null: none (the label is not shown: the strip under the map names the stop). A map with no size yet: the usual side */
export function placeLabel(at: Box, size: { w: number; h: number }, map: Box, others: readonly Box[], kind: 'home' | 'stop' = 'stop', lines: readonly Seg[] = [],
  o: { noGo?: readonly Box[]; strict?: boolean } = {}): LabelSide | null {
  const order: LabelSide[] = kind === 'home' ? ['below', 'above', 'right', 'left'] : ['right', 'left', 'below', 'above'];
  if (map.right - map.left <= 0 || map.bottom - map.top <= 0) return order[0];
  // ERRATA 74: the four corners too, after the four sides, when the sides all meet a line
  const corners: LabelSide[] = ['right-down', 'right-up', 'left-down', 'left-up'];
  // ERRATA 80 (a): the map's own controls (the + / − buttons, the credit) are no-go boxes, 4 px around them: a label never
  // sits under them (« Nouveau rendez-vous » slid under the phone's « − » on « Sur la carte »)
  const noGo = (o.noGo ?? []).map((b) => ({ left: b.left - NOGO, top: b.top - NOGO, right: b.right + NOGO, bottom: b.bottom + NOGO }));
  let fits: LabelSide | null = null;
  for (const side of [...order, ...corners]) {
    const b = labelBox(at, size, side);
    if (!inside(b, map) || others.some((x) => hits(b, x)) || noGo.some((x) => hits(b, x))) continue;
    if (!lines.some((l) => crossesSeg(b, l))) return side;
    if (!corners.includes(side)) fits ??= side;
  }
  // the start's name never lies on a route line (ERRATA 74: « Centrale » covered the line on the phone's move card): no
  // free place → not shown (its badge, the H.I.S logo, says it); on a small map a stop's name neither (ERRATA 80 c: « Jean »
  // lay on the red line of the move card): the strip under the map names it. The big map keeps a stop's name on a line
  // rather than none (ERRATA 69)
  return kind === 'home' || o.strict ? null : fits;
}
/** the room kept around a map's control (ERRATA 80 a) */
const NOGO = 4;
/** the room kept between two stops' drawn rings (ERRATA 80 d) */
export const STOP_GAP = 4;
/** how far to move each stop so that no two stops' RINGS touch (ERRATA 80 d: « 2 » and « 1 » almost touched): two that are
    closer than `gap` px move apart along the line between their centres, half each, a pixel at a time, never out of the
    map; [dx, dy] per stop (0, 0: unmoved). `rings` = what each stop draws without its soft shadow (`ringBox`, scale counted) */
export function spreadStops(rings: readonly Box[], o: { map?: Box; gap?: number } = {}): [number, number][] {
  const gap = o.gap ?? STOP_GAP;
  const push: [number, number][] = rings.map(() => [0, 0]);
  const at = (i: number): Box => ({ left: rings[i].left + push[i][0], right: rings[i].right + push[i][0], top: rings[i].top + push[i][1], bottom: rings[i].bottom + push[i][1] });
  const apart = (a: Box, b: Box) => Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);
  const ok = (b: Box) => !o.map || o.map.right - o.map.left <= 0 || inside(b, o.map);
  for (let round = 0; round < 60; round++) {
    let moved = false;
    for (let i = 0; i < rings.length; i++) for (let j = i + 1; j < rings.length; j++) {
      const a = at(i), b = at(j);
      if (apart(a, b) >= gap) continue;
      let vx = (b.left + b.right - a.left - a.right) / 2, vy = (b.top + b.bottom - a.top - a.bottom) / 2;
      const len = Math.hypot(vx, vy);
      if (len < 0.5) { vx = 1; vy = 0; } else { vx /= len; vy /= len; }
      // one pixel each, away from the other (a stop that would leave the map stays: the other goes on alone)
      const ai: Box = { left: a.left - vx, right: a.right - vx, top: a.top - vy, bottom: a.bottom - vy };
      const bj: Box = { left: b.left + vx, right: b.right + vx, top: b.top + vy, bottom: b.bottom + vy };
      if (ok(ai)) { push[i] = [push[i][0] - vx, push[i][1] - vy]; moved = true; }
      if (ok(bj)) { push[j] = [push[j][0] + vx, push[j][1] + vy]; moved = true; }
    }
    if (!moved) break;
  }
  // whole pixels, rounded away from the other stop (never back into the gap)
  return push.map(([x, y]) => [x < 0 ? Math.floor(x) : Math.ceil(x), y < 0 ? Math.floor(y) : Math.ceil(y)] as [number, number]);
}
/** the box a marker's icon really DRAWS (ERRATA 74): its own box grown by each outer `box-shadow` of its computed style
    (the rings `0 0 0 3px`, the soft shadow below it: offset, spread and the whole blur radius); an inset shadow draws
    inside. `shadow` = getComputedStyle(icon).boxShadow ('none' or the list the browser gives) */
export function drawnBox(b: Box, shadow: string | null | undefined, scale = 1, rings = false): Box {
  const out = { ...b };
  if (!shadow || shadow === 'none') return out;
  // split the list at the commas outside a colour's parentheses
  const parts: string[] = [];
  let depth = 0, cur = '';
  for (const ch of shadow) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  for (const part of parts) {
    if (/\binset\b/.test(part)) continue;
    const n = part.replace(/[a-z-]+\([^)]*\)/gi, ' ').split(/\s+/).filter((w) => /^-?[\d.]+(px)?$/.test(w)).map((w) => parseFloat(w));
    if (n.length < 2) continue;
    // ERRATA 80 d: a marker drawn bigger (the chosen stop's scale(1.12)) draws its shadow bigger too; the rings alone:
    // the shadows with no blur (what the eye reads as the marker)
    const [x0, y0, blur0 = 0, spread0 = 0] = n;
    if (rings && blur0) continue;
    const [x, y, blur, spread] = [x0 * scale, y0 * scale, blur0 * scale, spread0 * scale];
    out.left = Math.min(out.left, b.left + x - spread - blur);
    out.right = Math.max(out.right, b.right + x + spread + blur);
    out.top = Math.min(out.top, b.top + y - spread - blur);
    out.bottom = Math.max(out.bottom, b.bottom + y + spread + blur);
  }
  return out;
}
/** how far to move a start's badge so it covers none of these markers (ERRATA 69: the moved stop « 3 » sat on « Centrale »):
    away from the centre of the one it covers most, the least it must (+ 4 px), [0, 0] when it covers none. Give it the
    DRAWN boxes (`drawnBox`: rings and shadow, ERRATA 74), so what the eye sees is clear by 4 px */
export function nudgeOff(home: Box, stops: readonly Box[], o: { map?: Box; core?: Box } = {}): [number, number] {
  let dx = 0, dy = 0;
  for (let round = 0; round < 3; round++) {
    const b: Box = { left: home.left + dx, right: home.right + dx, top: home.top + dy, bottom: home.bottom + dy };
    const hit = stops.find((o) => hits(b, o));
    if (!hit) break;
    const cx = (b.left + b.right) / 2, cy = (b.top + b.bottom) / 2, ox = (hit.left + hit.right) / 2, oy = (hit.top + hit.bottom) / 2;
    let vx = cx - ox, vy = cy - oy;
    const len = Math.hypot(vx, vy);
    if (len < 0.5) { vx = 0; vy = 1; } else { vx /= len; vy /= len; }
    // the distance along that direction at which the two boxes no longer meet
    const need = Math.min(vx ? ((b.right - b.left) / 2 + (hit.right - hit.left) / 2) / Math.abs(vx) : Infinity, vy ? ((b.bottom - b.top) / 2 + (hit.bottom - hit.top) / 2) / Math.abs(vy) : Infinity);
    const step = need - (len < 0.5 ? 0 : len) + 4;
    dx += vx * step; dy += vy * step;
  }
  const away: [number, number] = [Math.round(dx), Math.round(dy)];
  // ERRATA 74: the badge stays inside the map (pushed straight away from the stop it went out at the bottom, half hidden):
  // the shortest push, in any of 16 directions, that leaves what both draw clear by 4 px with the badge inside the map
  const map = o.map, core = o.core ?? home;
  if (!map || (!away[0] && !away[1]) || map.right - map.left <= 0) return away;
  const at = (b: Box, x: number, y: number): Box => ({ left: b.left + x, right: b.right + x, top: b.top + y, bottom: b.bottom + y });
  const clear = (x: number, y: number) => { const b = at(home, x, y); return !stops.some((s) => b.left < s.right + 4 && s.left < b.right + 4 && b.top < s.bottom + 4 && s.top < b.bottom + 4); };
  if (inside(at(core, ...away), map) && clear(...away)) return away;
  let best: [number, number] | null = null, far = Infinity;
  for (let k = 0; k < 16; k++) {
    const ux = Math.cos((k * Math.PI) / 8), uy = Math.sin((k * Math.PI) / 8);
    for (let d = 2; d <= 240 && d < far; d += 2) {
      const x = Math.round(ux * d), y = Math.round(uy * d);
      if (!clear(x, y)) continue;
      if (inside(at(core, x, y), map)) { best = [x, y]; far = d; }
      break;
    }
  }
  return best ?? away;
}
const CHECK = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** a marker's icon: its size, its anchor and its HTML (classes of mapview.css) */
export interface IconSpec { size: [number, number]; anchor: [number, number]; html: string }

function labelHtml(m: MapMarker): string {
  if (!m.label && !m.sub) return '';
  return `<span class="mv-label">${m.label ? `<b>${esc(m.label)}</b>` : ''}${m.sub ? `<small>${esc(m.sub)}</small>` : ''}</span>`;
}
export function iconSpec(m: MapMarker): IconSpec {
  const cls = ['mv-mk', `mv-${m.kind}`, m.done && 'is-done', m.active && 'is-active', m.dim && 'is-dim', m.onClick && 'is-tap'].filter(Boolean).join(' ');
  if (m.kind === 'home') {
    return { size: [46, 46], anchor: [23, 23],
      html: `<span data-mk="${esc(m.id)}" class="${cls}"><span class="mv-badge"><img src="./logo-his.png" alt="" draggable="false" /></span>${labelHtml(m)}</span>` };
  }
  if (m.kind === 'person') {
    return { size: [22, 22], anchor: [11, 11],
      html: `<span data-mk="${esc(m.id)}" class="${cls}" style="--c:${safeColor(m.color, '#2F6FD0')}"><span class="mv-pulse"></span><span class="mv-dot"></span>${labelHtml(m)}</span>` };
  }
  if (m.kind === 'customer') {
    return { size: [30, 40], anchor: [15, 38],
      html: `<span data-mk="${esc(m.id)}" class="${cls}" style="--c:${safeColor(m.color, '#D3000E')}"><span class="mv-pin"><span></span></span>${labelHtml(m)}</span>` };
  }
  const n = m.number == null || m.number === '' ? '' : String(m.number);
  return { size: [34, 34], anchor: [17, 17],
    html: `<span data-mk="${esc(m.id)}" class="${cls}" style="--c:${safeColor(m.color, '#5D6B78')}${inkOf(safeColor(m.color, ''))}"><span class="mv-num${n.length > 2 ? ' is-long' : ''}">${m.done ? CHECK : esc(n)}</span>${labelHtml(m)}</span>` };
}

/** above or below the others: the people on top, a faded marker at the bottom, the chosen stop high */
export function zIndexOf(m: MapMarker): number {
  return m.kind === 'person' ? (m.dim ? 400 : 950) : m.dim ? -800 : m.active ? 900 : m.kind === 'job' || m.kind === 'customer' ? 300 : 100;
}

/** only what can be drawn: a real position, a line of at least two points */
export function drawable(markers: MapMarker[] = [], lines: MapLine[] = []): { markers: MapMarker[]; lines: MapLine[] } {
  return {
    markers: markers.filter((m) => Number.isFinite(m.lat) && Number.isFinite(m.lng) && Math.abs(m.lat) <= 90 && Math.abs(m.lng) <= 180),
    lines: lines.map((l) => {
      const pts = l.points || [];
      const clean = pts.every((x) => Array.isArray(x) && Number.isFinite(x[0]) && Number.isFinite(x[1])) ? pts : pts.filter((x) => Array.isArray(x) && Number.isFinite(x[0]) && Number.isFinite(x[1]));
      return clean === pts ? l : { ...l, points: clean };
    }).filter((l) => l.points.length >= 2)
  };
}

/** a marker as drawn: `make` = what needs a new Leaflet marker (its tooltip and whether it can be tapped are fixed at creation),
    `icon` = what its icon shows, `at` = where it is */
export interface MarkerSig { make: string; icon: string; at: string }
export function markerSig(m: MapMarker): MarkerSig {
  return {
    make: `${m.kind}|${!!m.onClick}|${m.title || m.label || ''}`,
    icon: `${iconSpec(m).html}|${zIndexOf(m)}`,
    at: `${m.lat},${m.lng}`
  };
}
export type MarkerChange = 'none' | 'move' | 'icon' | 'make';
/** the smallest change that brings a drawn marker to what is asked now (a move and a new icon can both be needed: 'icon' then moves it too) */
export function markerChange(before: MarkerSig | undefined, now: MarkerSig): MarkerChange {
  if (!before || before.make !== now.make) return 'make';
  if (before.icon !== now.icon) return 'icon';
  return before.at !== now.at ? 'move' : 'none';
}

/** the same line as drawn before (the road of a leg is the same array while it is known: compared by reference first) */
export function sameLine(a: MapLine | undefined, b: MapLine): boolean {
  if (!a) return false;
  if (a.color !== b.color || !!a.dashed !== !!b.dashed || a.weight !== b.weight || a.opacity !== b.opacity) return false;
  if (a.points === b.points) return true;
  if (a.points.length !== b.points.length) return false;
  return a.points.every((p, i) => p[0] === b.points[i][0] && p[1] === b.points[i][1]);
}
/** the same points, whatever the style (a line whose colour only changed keeps its shape: only its style is set) */
export function samePoints(a: MapLine | undefined, b: MapLine): boolean {
  if (!a) return false;
  if (a.points === b.points) return true;
  return a.points.length === b.points.length && a.points.every((p, i) => p[0] === b.points[i][0] && p[1] === b.points[i][1]);
}

/** the view fits again: the first drawing; a new focus or « Recentrer » (fitKey); a new set of markers, unless the screen asked
    to keep the person's view once they moved the map (refit 'focus') */
export function shouldFit(o: { fitted: boolean; idsChanged: boolean; focusChanged: boolean; refit: 'markers' | 'focus'; touched: boolean }): boolean {
  if (!o.fitted || o.focusChanged) return true;
  if (!o.idsChanged) return false;
  return o.refit === 'markers' || !o.touched;
}
