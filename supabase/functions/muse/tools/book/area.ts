// « Trouve-moi une place jeudi à Laval » (contract §7.5.1, errata 7): the point of an AREA (a city, a borough, a
// 3-character postal area), for the planner to offer moments around it. In order: (a) the median of OUR customers there
// that the person may see (`muse_area_point`, as the person), when there are 3 or more; (b) a point already found
// (`muse_areas`, 90 days); (c) Photon (the service the app's AddressField already uses) asked with ONLY the area's words
// + « Québec », near Montréal, its first answer kept only inside the garage's area (`muse_in_area`); (d) none →
// `area_unknown`. Nothing about a customer is ever sent to Photon. Owner: E3.
import { adminDb, type Caller } from '../../../_shared/db.ts';
import { env } from '../../../_shared/http.ts';

/** an area's point, and where it came from (the card says « près de {label} », never « + N min ») */
export interface AreaPoint { label: string; lat: number; lng: number; source: 'customers' | 'cache' | 'photon' }

/** how long a point Photon gave is kept */
const KEEP_DAYS = 90;
/** Photon answers in this time or the area is not found (the person can give an address) */
const PHOTON_MS = 4000;

/** an area's words as the person said them, tidied: « près de Laval » → « Laval »; « h7n » → « H7N » (a postal area) */
export function areaWords(raw: string): { words: string; fsa: string | null } | null {
  const w = String(raw ?? '').replace(/\s+/g, ' ').trim()
    .replace(/^(?:(?:à|a|au|aux|dans|vers|près\s+de|pres\s+de|proche\s+de|du\s+côté\s+de|near|in|around)\s+)+/iu, '')
    .replace(/[.,;!?]+$/u, '').trim().slice(0, 60);
  if (!w || !/\p{L}/u.test(w)) return null;
  const fsa = /^[A-Za-z]\d[A-Za-z]$/.test(w) ? w.toUpperCase() : null;
  return { words: fsa ?? w, fsa };
}
/** the key of a point kept: the words folded (case, accents, dashes) */
export function areaKey(words: string): string {
  return words.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
/** Photon's address for the area's words: the words + « Québec », near Montréal, towns and districts only */
export function photonAsk(words: string, base = env('PHOTON_BASE', 'https://photon.komoot.io')): string {
  const q = encodeURIComponent(`${words}, Québec`);
  return `${base.replace(/\/+$/, '')}/api/?q=${q}&lang=fr&limit=5&lat=45.50&lon=-73.65&layer=city&layer=district&layer=locality`;
}
/** the places of Photon's answer, in its order: their position and name */
export function photonPlaces(answer: unknown): { label: string; lat: number; lng: number }[] {
  const feats = (answer as { features?: unknown } | null)?.features;
  if (!Array.isArray(feats)) return [];
  const out: { label: string; lat: number; lng: number }[] = [];
  for (const f of feats as Record<string, any>[]) {
    const c = f?.geometry?.coordinates;
    if (!Array.isArray(c) || typeof c[0] !== 'number' || typeof c[1] !== 'number') continue;
    const label = String(f?.properties?.name ?? '').trim();
    if (label) out.push({ label, lat: c[1], lng: c[0] });
  }
  return out;
}

/** Photon's first place inside the garage's area, or null (no answer in time, down, nothing inside) */
async function fromPhoton(me: Caller, words: string): Promise<{ label: string; lat: number; lng: number } | null> {
  let answer: unknown;
  try {
    const r = await fetch(photonAsk(words), { signal: AbortSignal.timeout(PHOTON_MS), headers: { accept: 'application/json' } });
    if (!r.ok) return null;
    answer = await r.json();
  } catch { return null; }
  for (const place of photonPlaces(answer)) {
    const { data, error } = await me.db.rpc('muse_in_area', { p_lat: place.lat, p_lng: place.lng });
    if (error) throw error;
    if (data === true) return place;
  }
  return null;
}

/** the point of an area, as the person (their customers only); null = not found in the garage's area */
export async function areaPoint(me: Caller, raw: string): Promise<AreaPoint | null> {
  const a = areaWords(raw);
  if (!a) return null;
  const { data: mid, error } = await me.db.rpc('muse_area_point', { p_city: a.fsa ? null : a.words, p_fsa: a.fsa });
  if (error) throw error;
  const m = mid as { lat?: unknown; lng?: unknown } | null;
  if (m && typeof m.lat === 'number' && typeof m.lng === 'number') return { label: a.words, lat: m.lat, lng: m.lng, source: 'customers' };
  const key = areaKey(a.words);
  const db = adminDb();
  const since = new Date(Date.now() - KEEP_DAYS * 86400000).toISOString();
  const { data: kept, error: e2 } = await db.from('muse_areas').select('label, lat, lng').eq('key', key).gt('at', since).maybeSingle();
  if (e2) throw e2;
  if (kept) return { label: String(kept.label), lat: Number(kept.lat), lng: Number(kept.lng), source: 'cache' };
  const found = await fromPhoton(me, a.words);
  if (!found) return null;
  const { error: e3 } = await db.from('muse_areas').upsert({ key, label: found.label, lat: found.lat, lng: found.lng, at: new Date().toISOString() });
  if (e3) throw e3;
  return { ...found, source: 'photon' };
}
