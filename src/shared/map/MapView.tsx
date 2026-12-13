/* A map (owner: map). Leaflet, loaded only when a map is shown, with TomTom's tiles when the app has its key, else
   OpenStreetMap's. TomTom's tiles refused (a key refused, the site missing from the key's list, the month's tiles used up)
   → OpenStreetMap's tiles with OpenStreetMap's credit, on every map open and every map after it until the app is opened
   again: never a blank map, never back and forth. Decided by TomTom's own answer to ONE plain request of a tile that
   failed (lib/tomtom.ts checkTile): the first failed tile is enough (a small map shows only 4), a tile from the phone's
   cache proves nothing, and a network that lets nothing through is never taken for a refusal.
   Markers: numbered stops in the truck's colour (a check when done), the Centrale with the H.I.S badge, people as a
   pulsing dot with their name, a customer's place (a pin). Lines in a colour, dashed for a trip on the way.
   Only what changed is drawn again (markers.ts): a marker that moves is moved, a label that changes gets a new icon,
   the others stay as they are (a pulse keeps pulsing, a finger on a marker keeps its tap, the keyboard keeps its place).
   The view fits the markers when they first come, on a new focus and on « Recentrer » (fitKey); when the set of markers
   changes, it fits again too (refit 'markers', the default: a booking moment shown on another day), or only while the
   person has not moved the map themselves (refit 'focus': the team map, where a mechanic starting his shift must not
   throw the dispatcher's zoom away). Light on purpose: used by the team map, the booking screens, the closing sheet and
   Réglages (no data layer, no dictionary: words come from props or the page's language).
   Optional props: full (the big map: wheel zoom, one-finger drag on phones), focus (marker ids to fit),
   fitPadding, controls (zoom buttons), label (for screen readers), onBackgroundClick, refit. */
import { useEffect, useRef, useState } from 'preact/hooks';
import type * as Leaflet from 'leaflet';
import { iconSpec, zIndexOf, drawable, markerSig, markerChange, sameLine, samePoints, safeColor, shouldFit, placeLabel, labelBox, nudgeOff, drawnBox, spreadStops, type Box, type Seg, type MapMarker, type MapLine, type MarkerSig } from './markers';
import { TOMTOM_KEY } from '../../lib/config';
import { tomtomTiles, tileWatch, checkTile, OSM_ATTRIBUTION } from '../../lib/tomtom';
import './mapview.css';

export type { MapMarker, MapLine } from './markers';
export interface MapViewProps {
  markers: MapMarker[]; lines?: MapLine[]; height?: string; class?: string; 'data-testid'?: string;
  full?: boolean;
  focus?: string[] | null;
  /** change it to fit the view again (a « Recentrer » button, another day) */
  fitKey?: string | number;
  fitPadding?: [number, number, number, number];
  controls?: boolean;
  label?: string;
  onBackgroundClick?: () => void;
  /** when a new set of markers fits the view again: always ('markers', the default), or only before the person moved the map ('focus') */
  refit?: 'markers' | 'focus';
}

type LeafletNS = typeof Leaflet;
const OSM_TILES = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
/** TomTom's map when the app has its key (config.ts), else OpenStreetMap's free tiles as before (TomTom's credit names
    OpenStreetMap too: the roads drawn may come from OSRM and the addresses from Photon) */
export function tilesFor(key: string): { url: string; options: Leaflet.TileLayerOptions } {
  if (key) {
    const t = tomtomTiles(key);
    // the page's own address goes with each tile (TomTom answers the key only for the app's addresses)
    return { url: t.url, options: { maxZoom: 19, attribution: t.attribution, crossOrigin: 'anonymous', referrerPolicy: 'strict-origin-when-cross-origin' } };
  }
  return { url: OSM_TILES, options: { maxZoom: 19, attribution: OSM_ATTRIBUTION, subdomains: 'abc', crossOrigin: 'anonymous' } };
}
const MONTREAL: [number, number] = [45.5017, -73.5673];

/** TomTom's tiles, for every map of this visit of the app: refused once → OpenStreetMap's everywhere from then on */
const tiles = tileWatch();
/** the maps showing TomTom's tiles now: each changes to OpenStreetMap's when TomTom refuses (one check for them all) */
const onTomtom = new Set<() => void>();
/** takes a map out of that list when its screen closes. Kept beside the map, not as a Leaflet « unload » listener: the
    screen's cleanup drops every listener of the map (map.off()) BEFORE it removes it, so such a listener never hears the
    map go. (Found by the end-to-end test, e2e-routes B1: a map closed earlier in the visit stayed in the list; when TomTom
    then refused its tiles, changing that dead map threw, and the map on screen was never changed: blank, « © TomTom ».) */
const tilesOff = new WeakMap<object, () => void>();
const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;
/** ERRATA 88 (b), 80 (b): a tile placed with a 2D translate. Leaflet places each tile with translate3d, which gives every
    tile its own composited layer; on a ×3 phone the seam between two ROWS of tiles then drew nothing at all (two device
    rows of the sheet behind: the hair across « Sur la carte », pure white in light, black in dark). Measured with the
    flat-tile detector: translate3d → 2 064 pixels off (rows 606–607), translate → 0, light and dark; the tile container
    and the map pane keep theirs (panning and zooming move the whole layer as before) */
export function flatTile(el: HTMLElement): void {
  const t = el.style.transform;
  if (!t.startsWith('translate3d(')) return;
  el.style.transform = t.replace(/^translate3d\(\s*([^,]+),\s*([^,]+),[^)]*\)/, 'translate($1, $2)');
}
/** a tile layer's « tileloadstart »: fired right after Leaflet placed the tile */
const flatOf = (e: Leaflet.TileEvent) => { if (e?.tile) flatTile(e.tile); };
/** the tile layer of a new map: TomTom's (watched: refused → OpenStreetMap's, once) or OpenStreetMap's */
function addTiles(L: LeafletNS, map: Leaflet.Map, key: string): void {
  const use = tiles.down ? '' : key;
  const first = tilesFor(use);
  const layer = L.tileLayer(first.url, first.options).on('tileloadstart', flatOf).addTo(map);
  if (!use) return;
  const toOsm = () => {
    onTomtom.delete(toOsm);
    // only our own listener: the credit's « remove » listener must hear the layer go (its words leave with it)
    layer.off('tileerror', failed);
    layer.remove();
    const osm = tilesFor('');
    L.tileLayer(osm.url, osm.options).on('tileloadstart', flatOf).addTo(map);
  };
  function failed(e: Leaflet.TileErrorEvent) {
    if (!tiles.error(online())) return;
    const url = e?.tile?.src || (e?.coords ? layer.getTileUrl(e.coords) : '');
    if (!url) { tiles.checked('network'); return; }
    // fetch read when the check runs (a test pretends it)
    void checkTile(url, (u, o) => fetch(u, o)).then((r) => {
      if (!tiles.checked(r)) return;
      // each map by itself: one that cannot change (already gone) never stops the others
      for (const change of [...onTomtom]) { try { change(); } catch { onTomtom.delete(change); } }
    });
  }
  layer.on('tileerror', failed);
  onTomtom.add(toOsm);
  // the map goes (its screen closed): nothing to change on it any more (called by the screen's cleanup)
  tilesOff.set(map, () => onTomtom.delete(toOsm));
}
/** forgets that TomTom's tiles were refused (tests) */
export function forgetTiles() { tiles.forget(); }

let leafletP: Promise<LeafletNS> | null = null;
function loadLeaflet(): Promise<LeafletNS> {
  if (!leafletP) {
    leafletP = Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')])
      .then(([m]) => ((m as unknown as { default?: LeafletNS }).default ?? (m as unknown as LeafletNS)))
      .catch((e) => { leafletP = null; throw e; });
  }
  return leafletP;
}

const isEn = () => typeof document !== 'undefined' && /^en/i.test(document.documentElement.lang || '');
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Drawn { mk: Leaflet.Marker; sig: MarkerSig }
interface DrawnLine { line: MapLine; casing: Leaflet.Polyline; stroke: Leaflet.Polyline }
interface State {
  L: LeafletNS; map: Leaflet.Map; layer: Leaflet.LayerGroup; zoom: Leaflet.Control.Zoom | null;
  markers: Map<string, Drawn>; lines: DrawnLine[]; ids: string; focus: string; fitKey: string; fitted: boolean; touched: boolean;
}

const divIcon = (L: LeafletNS, m: MapMarker) => { const s = iconSpec(m); return L.divIcon({ className: 'mv-icon', iconSize: s.size, iconAnchor: s.anchor, html: s.html }); };
const casingStyle = (l: MapLine): Leaflet.PolylineOptions => ({ className: 'mv-casing', weight: (l.weight ?? 4) + 4, opacity: Math.min(1, (l.opacity ?? 0.9) + 0.05), interactive: false, lineCap: 'round', lineJoin: 'round' });
const strokeStyle = (l: MapLine): Leaflet.PolylineOptions => ({ color: safeColor(l.color, '#5D6B78'), weight: l.weight ?? 4, opacity: l.opacity ?? 0.9, dashArray: l.dashed ? '2 10' : undefined, interactive: false, lineCap: 'round', lineJoin: 'round', className: l.dashed ? 'mv-line is-dashed' : 'mv-line' });

/** each marker's words on the side where they fit inside the map and cover no other marker's number, badge or pin (none:
    hidden; ERRATA 60: « Nouveau rendez-v… » and « Centrale » were cut at the edge, « Jean Tremblay » covered two numbers),
    nor a label already placed, preferring a side off the route lines (ERRATA 69: « Nouveau rendez-vous » over « Centrale »,
    « Centrale » on the red line); a start's badge that covers a stop moves off it first (ERRATA 69: the moved stop « 3 »
    sat on « Centrale »). Measured on the screen after every drawing, zoom, move and resize, and once more when the map has
    settled; a map not laid out yet keeps the usual sides */
const plain = (r: DOMRect | Box): Box => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
/** a map caught mid-animation (a zoom: the markers hidden, nothing measurable) is arranged again a moment later, a few
    times at most (ERRATA 74: one run in such a moment left the start's badge back under the moved stop) */
const again = new WeakMap<HTMLElement, number>();
function arrangeLabels(box: HTMLElement | null, s?: State | null) {
  if (!box) return;
  const map = box.getBoundingClientRect();
  const mks = [...box.querySelectorAll<HTMLElement>('.mv-mk')];
  const iconEl = (mk: HTMLElement) => mk.querySelector('.mv-num, .mv-badge, .mv-pin, .mv-dot') as HTMLElement | null;
  const rects = mks.map((mk) => iconEl(mk)?.getBoundingClientRect() ?? null);
  if (map.width <= 0 || box.querySelector('.leaflet-zoom-anim') || rects.some((r) => !r || r.width <= 0)) {
    const n = again.get(box) ?? 0;
    if (n < 8) { again.set(box, n + 1); setTimeout(() => arrangeLabels(box, s), 200); }
    return;
  }
  again.delete(box);
  // where each icon really is, the push of the last run taken off (never reset first: a run that stops half way left the
  // badge back on the stop)
  const pushOf = (mk: HTMLElement): [number, number] => [Number(mk.dataset.nx || 0), Number(mk.dataset.ny || 0)];
  const icons: (Box | null)[] = mks.map((mk, i) => {
    const r = rects[i]!;
    const [nx, ny] = pushOf(mk);
    return { left: r.left - nx, top: r.top - ny, right: r.right - nx, bottom: r.bottom - ny };
  });
  // a marker drawn bigger (the chosen stop's scale(1.12)) draws its rings and shadow bigger (ERRATA 80 d)
  const scaleOf = (mk: HTMLElement, i: number) => { const el = iconEl(mk); return el && el.offsetWidth ? rects[i]!.width / el.offsetWidth : 1; };
  const shadowOf = (mk: HTMLElement) => { const el = iconEl(mk); try { return el ? getComputedStyle(el).boxShadow : 'none'; } catch { return 'none'; } };
  const isHome = (mk: HTMLElement) => mk.classList.contains('mv-home');
  // ERRATA 80 d: two stops never touch — what they draw as rings stays 4 px apart (each moves half, inside the map); the
  // route keeps their true places, a short tether joins a stop moved far
  const stopIdx = mks.map((mk, i) => (mk.classList.contains('mv-job') && icons[i] ? i : -1)).filter((i) => i >= 0);
  const spread = spreadStops(stopIdx.map((i) => drawnBox(icons[i]!, shadowOf(mks[i]), scaleOf(mks[i], i), true)), { map: plain(map) });
  stopIdx.forEach((i, k) => {
    const [dx, dy] = spread[k];
    setPush(mks[i], dx, dy, 'var(--c)');
    const b = icons[i]!;
    icons[i] = { left: b.left + dx, right: b.right + dx, top: b.top + dy, bottom: b.bottom + dy };
  });
  // what each icon really draws: its rings and its shadow (ERRATA 74: the moved stop's rings lay over the start's badge)
  const drawn: (Box | null)[] = mks.map((mk, i) => {
    const own = icons[i];
    if (!iconEl(mk) || !own) return null;
    try { return drawnBox(own, shadowOf(mk), scaleOf(mk, i)); } catch { return own; }
  });
  // a start never sits on a stop: its badge moves off the stops it covers until what both DRAW is clear by 4 px (the stop
  // keeps its true place on its route)
  mks.forEach((mk, i) => {
    const own = drawn[i];
    if (!own || !mk.classList.contains('mv-home')) return;
    const stops = drawn.filter((b, k) => k !== i && !!b && !mks[k].classList.contains('mv-home')) as Box[];
    // and its own badge stays inside the map
    const [dx, dy] = nudgeOff(own, stops, { map: plain(map), core: icons[i] ?? own });
    // ERRATA 80 c: the route visibly starts at the DRAWN badge — a short tether, in the colour of the line leaving it, joins
    // the badge to its true place (where the line starts, under the stop)
    const line = lineAt(s, mk);
    setPush(mk, dx, dy, line?.color ?? 'var(--ink-2)', line ?? undefined);
    if (!dx && !dy) return;
    const b = icons[i]!;
    icons[i] = { left: b.left + dx, right: b.right + dx, top: b.top + dy, bottom: b.bottom + dy };
  });
  // the route lines on the screen (a label on a line hides the road)
  const segs: Seg[] = [];
  if (s) {
    try {
      for (const d of s.lines) {
        const pts = (d.stroke.getLatLngs() as Leaflet.LatLng[]).map((ll) => s.map.latLngToContainerPoint(ll));
        for (let k = 1; k < pts.length; k++) segs.push([pts[k - 1].x + map.left, pts[k - 1].y + map.top, pts[k].x + map.left, pts[k].y + map.top]);
      }
    } catch { /* a map going away */ }
  }
  // ERRATA 80 a: the map's own controls (+ / −, the credit) are no-go boxes for the words
  const noGo = [...box.querySelectorAll<HTMLElement>('.leaflet-control')].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0).map(plain);
  // a small map never puts a stop's name on a route line (ERRATA 80 c); the big map may, rather than none
  const strict = !box.classList.contains('mv-full');
  const placed: Box[] = [];
  mks.forEach((mk, i) => {
    const label = mk.querySelector<HTMLElement>(':scope > .mv-label');
    const own = icons[i];
    if (!label || !own) return;
    const others = [...(icons.filter((b, k) => k !== i && !!b) as Box[]), ...placed];
    const size = { w: label.offsetWidth, h: label.offsetHeight };
    const side = placeLabel(own, size, map, others, isHome(mk) ? 'home' : 'stop', segs, { noGo, strict });
    label.dataset.side = side ?? 'none';
    if (side) placed.push(labelBox(own, size, side));
  });
}
/** a marker moved off its true place by (dx, dy) px: kept on the element (the next run takes it off what it measures),
    drawn with a transform, and joined to its true place by a tether when it went more than a few pixels (ERRATA 80 c).
    ERRATA 88: the tether is the route leaving the badge — the width and the look of the line it joins (`line`; a stop
    moved apart: 4 px), its round end on the line's own round start (mapview.css) */
export function setPush(mk: HTMLElement, dx: number, dy: number, color: string, line?: { weight: number; opacity: number }): void {
  mk.dataset.nx = String(dx); mk.dataset.ny = String(dy);
  mk.style.transform = dx || dy ? `translate(${dx}px, ${dy}px)` : '';
  let tether = mk.querySelector<HTMLElement>(':scope > .mv-tether');
  const far = Math.hypot(dx, dy);
  if (far < 6) { tether?.remove(); return; }
  if (!tether) { tether = document.createElement('span'); tether.className = 'mv-tether'; tether.setAttribute('aria-hidden', 'true'); mk.prepend(tether); }
  tether.style.width = `${far.toFixed(1)}px`;
  tether.style.transform = `rotate(${Math.atan2(-dy, -dx)}rad)`;
  tether.style.setProperty('--tc', color);
  tether.style.setProperty('--tw', `${line?.weight ?? 4}px`);
  // the line's opacity over its own light casing, as one solid colour: where the tether's round end lies on the route's
  // round start the two are the very same colour (two see-through reds on each other made a darker dot, seen on the
  // first AFTER crop)
  tether.style.setProperty('--tp', `${Math.round(Math.min(1, Math.max(0, line?.opacity ?? 1)) * 100)}%`);
}
/** the route line that starts (or ends) where this marker really is: its colour, width and opacity; else null */
function lineAt(s: State | null | undefined, mk: HTMLElement): { color: string; weight: number; opacity: number } | null {
  if (!s) return null;
  try {
    const id = mk.dataset.mk;
    const d = id ? [...s.markers.entries()].find(([k]) => k === id)?.[1] : null;
    if (!d) return null;
    const at = s.map.latLngToContainerPoint(d.mk.getLatLng());
    let best: { l: MapLine; d: number } | null = null;
    for (const l of s.lines) {
      const pts = l.stroke.getLatLngs() as Leaflet.LatLng[];
      for (const ll of [pts[0], pts[pts.length - 1]]) {
        if (!ll) continue;
        const p = s.map.latLngToContainerPoint(ll);
        const dd = Math.hypot(p.x - at.x, p.y - at.y);
        if (dd < 3 && (!best || dd < best.d)) best = { l: l.line, d: dd };
      }
    }
    return best ? { color: safeColor(best.l.color, '#5D6B78'), weight: best.l.weight ?? 4, opacity: best.l.opacity ?? 0.9 } : null;
  } catch { return null; }
}
export function MapView(p: MapViewProps) {
  const box = useRef<HTMLDivElement>(null);
  const st = useRef<State | null>(null);
  const latest = useRef(p);
  latest.current = p;
  const [phase, setPhase] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);

  /* create the map once (and remove it, its listeners and its layers when the screen goes) */
  useEffect(() => {
    let alive = true;
    let ro: ResizeObserver | null = null;
    let el: HTMLDivElement | null = null;
    const touch = () => { if (st.current) st.current.touched = true; };
    setPhase('loading');
    loadLeaflet().then((L) => {
      if (!alive || !box.current) return;
      el = box.current;
      const full = !!latest.current.full;
      const map = L.map(el, {
        zoomControl: false, attributionControl: false, scrollWheelZoom: full, dragging: full || !L.Browser.mobile,
        // a small map takes whole zoom levels (ERRATA 74: at a half level the tiles are scaled and a hair shows between two of
        // them, « Sur la carte » on the computer); the big map keeps half levels for a closer fit
        touchZoom: true, doubleClickZoom: true, boxZoom: false, keyboard: true, zoomSnap: full ? 0.5 : 1, minZoom: 3, maxZoom: 19
      });
      L.control.attribution({ prefix: false, position: 'bottomright' }).addTo(map);
      // asked with CORS (the tile servers answer « * »): a real answer the « tuiles » cache keeps, so a map already seen
      // still shows its streets without signal (an opaque answer is never stored, R127)
      addTiles(L, map, TOMTOM_KEY);
      map.setView(MONTREAL, 11);
      map.on('click', () => latest.current.onBackgroundClick?.());
      map.on('zoomend moveend resize viewreset', () => arrangeLabels(box.current, st.current));
      const layer = L.layerGroup().addTo(map);
      st.current = { L, map, layer, zoom: null, markers: new Map(), lines: [], ids: '', focus: '', fitKey: '', fitted: false, touched: false };
      // the person put a finger (or the mouse, or the wheel) on the map: from now on their view is theirs
      el.addEventListener('pointerdown', touch);
      el.addEventListener('wheel', touch, { passive: true });
      if (typeof ResizeObserver === 'function') {
        ro = new ResizeObserver(() => {
          const s = st.current;
          if (!s) return;
          s.map.invalidateSize({ animate: false });
          if (!s.fitted) fit(s, true);
        });
        ro.observe(el);
      }
      setPhase('ready');
    }, () => { if (alive) setPhase('failed'); });
    return () => {
      alive = false;
      ro?.disconnect();
      el?.removeEventListener('pointerdown', touch);
      el?.removeEventListener('wheel', touch);
      const s = st.current;
      st.current = null;
      if (s) {
        s.markers.clear();
        s.lines = [];
        tilesOff.get(s.map)?.();
        // Leaflet may throw while it is busy (a zoom animation): the screen goes anyway (mh-7)
        try {
          s.layer.clearLayers();
          s.map.off();
          s.map.remove();
        } catch { /* already half gone */ }
      }
    };
  }, [attempt]);

  /* the zoom buttons and the big map's gestures follow the props (a tablet turned crosses the width of a computer) */
  useEffect(() => {
    const s = st.current;
    if (phase !== 'ready' || !s) return;
    const want = p.controls !== false;
    if (want && !s.zoom) s.zoom = s.L.control.zoom({ position: 'topleft', zoomInTitle: isEn() ? 'Zoom in' : 'Rapprocher', zoomOutTitle: isEn() ? 'Zoom out' : 'Éloigner' }).addTo(s.map);
    if (!want && s.zoom) { s.zoom.remove(); s.zoom = null; }
    const full = !!p.full;
    if (full) s.map.scrollWheelZoom.enable(); else s.map.scrollWheelZoom.disable();
    if (full || !s.L.Browser.mobile) s.map.dragging.enable(); else s.map.dragging.disable();
  }, [phase, p.controls, p.full]);

  /* markers and lines: only what changed */
  useEffect(() => {
    const s = st.current;
    if (phase !== 'ready' || !s) return;
    const { markers, lines } = drawable(p.markers, p.lines);
    drawLines(s, lines);
    drawMarkers(s, markers);
    const ids = markers.map((m) => m.id).sort().join('|');
    const focus = `${(p.focus || []).join('|')}#${p.fitKey ?? ''}`;
    const fitKey = String(p.fitKey ?? '');
    const focusChanged = s.fitted && focus !== s.focus;
    if (s.fitted && fitKey !== s.fitKey) s.touched = false;   // « Recentrer », another day: the view is the app's again
    if (shouldFit({ fitted: s.fitted, idsChanged: ids !== s.ids, focusChanged, refit: p.refit || 'markers', touched: s.touched })) fit(s, !s.fitted);
    s.ids = ids; s.focus = focus; s.fitKey = fitKey;
    // the words beside the markers, once the icons are on the page
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => arrangeLabels(box.current, st.current)) : 0;
    // and once more when the map has settled (a late fit, the fonts, the sheet's own rise: ERRATA 69 — a side chosen too
    // early went stale and « Centrale » was cut at the edge)
    const late = setTimeout(() => arrangeLabels(box.current, st.current), 450);
    return () => { if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf); clearTimeout(late); };
  }, [phase, p.markers, p.lines, (p.focus || []).join('|'), p.fitKey, p.refit]);

  function drawLines(s: State, lines: MapLine[]) {
    let remade = -1;   // the first line drawn anew: it went on top, so the ones after it go on top again, in order (mh-9)
    lines.forEach((l, i) => {
      const cur = s.lines[i];
      if (cur && sameLine(cur.line, l)) return;
      // dashed or not is a class of the drawn line, fixed when it is made
      if (cur && !!cur.line.dashed === !!l.dashed) {
        if (!samePoints(cur.line, l)) { cur.casing.setLatLngs(l.points); cur.stroke.setLatLngs(l.points); }
        cur.casing.setStyle(casingStyle(l));
        cur.stroke.setStyle(strokeStyle(l));
        cur.line = l;
        return;
      }
      if (cur) { cur.casing.remove(); cur.stroke.remove(); if (remade < 0) remade = i; }
      s.lines[i] = { line: l, casing: s.L.polyline(l.points, casingStyle(l)).addTo(s.layer), stroke: s.L.polyline(l.points, strokeStyle(l)).addTo(s.layer) };
    });
    for (const gone of s.lines.splice(lines.length)) { gone.casing.remove(); gone.stroke.remove(); }
    if (remade >= 0) for (const d of s.lines.slice(remade + 1)) { d.casing.bringToFront(); d.stroke.bringToFront(); }
  }

  function drawMarkers(s: State, markers: MapMarker[]) {
    const seen = new Set<string>();
    for (const m of markers) {
      if (seen.has(m.id)) continue;   // the same id twice: the first one counts
      seen.add(m.id);
      const sig = markerSig(m);
      const cur = s.markers.get(m.id);
      const change = markerChange(cur?.sig, sig);
      if (change === 'none') continue;
      if (cur && change !== 'make') {
        if (change === 'icon') { cur.mk.setIcon(divIcon(s.L, m)); cur.mk.setZIndexOffset(zIndexOf(m)); }
        if (cur.sig.at !== sig.at) cur.mk.setLatLng([m.lat, m.lng]);
        cur.sig = sig;
        continue;
      }
      cur?.mk.remove();
      s.markers.set(m.id, { mk: makeMarker(s, m), sig });
    }
    for (const [id, d] of s.markers) if (!seen.has(id)) { d.mk.remove(); s.markers.delete(id); }
  }

  function makeMarker(s: State, m: MapMarker): Leaflet.Marker {
    const { L } = s;
    const tap = !!m.onClick;
    const mk = L.marker([m.lat, m.lng], { icon: divIcon(L, m), title: m.title || m.label || '', alt: m.title || m.label || '', keyboard: tap, interactive: tap, riseOnHover: tap, zIndexOffset: zIndexOf(m) });
    if (tap) {
      // the marker's click asks the props of now: a marker kept from an earlier drawing never calls an old handler
      const id = m.id;
      const fire = () => latest.current.markers.find((x) => x.id === id)?.onClick?.();
      mk.on('click', (e: Leaflet.LeafletMouseEvent) => { if (e.originalEvent) L.DomEvent.stopPropagation(e.originalEvent); fire(); });
      mk.on('keypress', (e: Leaflet.LeafletKeyboardEvent) => { const k = (e.originalEvent as KeyboardEvent | undefined)?.key; if (k === 'Enter' || k === ' ') fire(); });
    }
    return mk.addTo(s.layer);
  }

  function fit(s: State, first: boolean) {
    const box0 = s.map.getContainer();
    if (!box0.clientWidth || !box0.clientHeight) return;   // not visible yet: done when it gets a size
    const cur = latest.current;
    const all = drawable(cur.markers).markers;
    const want = cur.focus && cur.focus.length ? all.filter((m) => cur.focus!.includes(m.id)) : all;
    const pts = (want.length ? want : all).map((m) => [m.lat, m.lng] as [number, number]);
    if (!pts.length) return;
    const [t, r, b, l] = cur.fitPadding || [36, 36, 36, 36];
    const animate = !first && !reduced();
    if (pts.length === 1) s.map.setView(pts[0], Math.max(s.map.getZoom(), 14), { animate });
    else s.map.fitBounds(s.L.latLngBounds(pts), { paddingTopLeft: [l, t], paddingBottomRight: [r, b], maxZoom: 15, animate });
    s.fitted = true;
  }

  const cls = ['mv', p.full && 'mv-full', p.class].filter(Boolean).join(' ');
  return (
    <div class="mv-wrap" style={{ height: p.height || '320px' }} data-testid={p['data-testid']}>
      <div ref={box} class={cls} role="region" aria-label={p.label || (isEn() ? 'Map' : 'Carte')} />
      {phase === 'loading' && <div class="mv-veil" aria-hidden="true"><span class="mv-spin" /></div>}
      {phase === 'failed' && (
        <div class="mv-veil mv-failed" role="status">
          <p>{isEn() ? 'The map can’t be shown (no connection?).' : 'La carte ne s’affiche pas (pas de réseau ?).'}</p>
          <button type="button" class="btn btn-secondary btn-sm" onClick={() => setAttempt((n) => n + 1)}>{isEn() ? 'Try again' : 'Réessayer'}</button>
        </div>
      )}
    </div>
  );
}
