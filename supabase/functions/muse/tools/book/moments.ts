// « Trouve-moi une place jeudi pour un changement d'huile » (contract §7.5): the planner's moments for a point, asked AS
// THE PERSON, with the app's own rules (src/domain/moment: a far moment is never offered; one whose trips are not all
// measured is never « Meilleur » and comes after the measured ones; the shared cases tests/fixtures/moments-cases.json
// are read by the app's test and by this one's, src/shared/muse/act-server.test.ts). The moments are kept as a `draft`
// booking (30 min); a tap is `{action:'pick'}` (the booking kind, tools/act/booking.ts), with no model round. To the model:
// only `{ moments_id, offers: [{ n, words }] }` — never a vehicle, a mechanic, a position. Owner: E3.
import type { Caller } from '../../../_shared/db.ts';
import { settings } from '../../../_shared/db.ts';
import { clock, type Lang } from '../../../_shared/texts.ts';
import type { Ctx, Tool, ToolResult } from '../registry.ts';
import type { CardArea, CardAsk, CardMoment, CardRow, VehicleKind } from '../../cards.ts';
import { kindOf, propose, loadProposal, fold } from '../../actions.ts';
import { callFn } from '../../callfn.ts';
import { addressWords } from '../../words.ts';
import { areaPoint } from './area.ts';
import { own } from '../../scrub.ts';
import { badArgs, refuse, isUuid, isDay, str, int, today, can, hasRole } from '../read/common.ts';

/* ———————————— the app's rules (src/domain/moment/logic.ts), on the planner's rows ———————————— */

/** a row of `suggest_blocks` / `suggest_windows` (the app's `Suggestion`, src/data/api.ts) */
export interface PlannerRow extends CardRow {
  day: string; block: string; truck?: string | null; drive_min?: number | null; eta?: number | null;
  win_start?: number | null; win_end?: number | null; far?: 'hop' | 'day' | null;
}
/** « Vraies routes »: a trip of that day is not measured yet (its minutes are the « unknown » time) */
export const unmeasured = (r: { unmeasured?: number | null }): boolean => (Number(r.unmeasured) || 0) > 0;
/** far = a limit of the settings passed, and measured (an unmeasured moment is never far: nothing is guessed) */
export const isFar = (r: Pick<PlannerRow, 'far' | 'unmeasured'>): boolean => (r.far === 'hop' || r.far === 'day') && !unmeasured(r);
/** the same moment (day, block, window) */
export const momentKey = (r: Pick<PlannerRow, 'day' | 'block' | 'win_start'>): string => `${r.day}|${r.block}|${r.win_start ?? ''}`;
/** how many moments a card offers */
export const OFFERS = 6;

/** the moments to offer, from the planner's rows in its order: one per moment (the first), never a far one, the measured
    ones first (each group in the planner's order), at most `n` */
export function offerRows<R extends PlannerRow>(rows: readonly R[], n = OFFERS): R[] {
  const seen = new Set<string>();
  const fine = rows.filter((r) => {
    const k = momentKey(r);
    if (seen.has(k)) return false;
    seen.add(k);
    return !isFar(r);
  });
  return [...fine.filter((r) => !unmeasured(r)), ...fine.filter(unmeasured)].slice(0, n);
}
/** « Meilleur »: the first moment offered, when it is measured (never a guess) */
export const isBest = (offers: readonly PlannerRow[], i: number): boolean => i === 0 && offers.length > 0 && !unmeasured(offers[0]);

/* ———————————— words ———————————— */

/** « jeu. 17 déc. » / “Thu, Dec 17” */
export function shortDay(day: string, lang: Lang): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-CA' : 'fr-CA', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, d, 12)));
}
/** a block's hours from the settings (the garage's three when they are not set) */
const DEFAULT_BLOCKS = [{ key: 'am', start: 480, end: 720 }, { key: 'pm', start: 720, end: 960 }, { key: 'eve', start: 960, end: 1200 }];
export type Blocks = readonly { key: string; start: number; end: number }[];
export const blocksOf = (booking: Record<string, any> | null | undefined): Blocks => (Array.isArray(booking?.blocks) ? booking!.blocks : DEFAULT_BLOCKS);
/** « 13 h – 17 h » of a moment: its window, else its block's hours; '' when neither is known */
export function hoursOf(m: Pick<CardMoment, 'block' | 'win_start' | 'win_end'>, blocks: Blocks, lang: Lang): string {
  if (m.win_start != null && m.win_end != null) return `${clock(m.win_start, lang)} – ${clock(m.win_end, lang)}`;
  const b = blocks.find((x) => x.key === m.block);
  return b ? `${clock(b.start, lang)} – ${clock(b.end, lang)}` : '';
}
/** « avec le camion » / « avec la voiture »: what a customer is told, never a mechanic's name */
export const withWords = (k: VehicleKind | null, lang: Lang): string =>
  !k ? '' : lang === 'en' ? (k === 'truck' ? 'with the truck' : 'with the car') : (k === 'truck' ? 'avec le camion' : 'avec la voiture');
/** a moment as the model reads it: « jeu. 17 déc. · 13 h – 17 h · avec le camion · + 12 min de route »; an area: no
    minutes, « (près de Laval) » */
export function offerWords(m: CardMoment, blocks: Blocks, lang: Lang, area: string | null): string {
  const parts = [shortDay(m.day, lang), hoursOf(m, blocks, lang), withWords(m.kind, lang)].filter(Boolean);
  if (area) return `${parts.join(' · ')} (${lang === 'en' ? 'near' : 'près de'} ${area})`;
  const road = m.unmeasured ? (lang === 'en' ? 'road not measured yet' : 'route pas encore mesurée')
    : m.add_min != null ? (lang === 'en' ? `+ ${m.add_min} min of driving` : `+ ${m.add_min} min de route`) : '';
  return [...parts, road].filter(Boolean).join(' · ');
}

/* ———————————— the planner, asked as the person ———————————— */

/** where the moments are asked: a customer's or a job's position, an area's point, a place picked in a card */
export interface Point { source: 'customer' | 'job' | 'area' | 'place'; lat: number; lng: number; label: string | null }
/** what the planner is asked */
export interface Ask { point: Point; duration: number; need: boolean; kind: VehicleKind | null; from: string; days: number; day: string | null; exclude: string | null }

/** the vehicles' kinds: the one with the tire machine is « le camion » (Part 24 terdecies; absent = true) */
async function kindsOf(me: Caller): Promise<Map<string, VehicleKind>> {
  const { data, error } = await me.db.from('trucks').select('id, tire_machine');
  if (error) throw error;
  return new Map(((data ?? []) as { id: string; tire_machine: boolean | null }[]).map((t) => [t.id, t.tire_machine === false ? 'car' : 'truck']));
}
/** « Vraies routes » on: this point's trips measured first, at most 3.5 s, never a refusal (as src/data/roads.ts) */
async function warm(me: Caller, a: Ask): Promise<void> {
  try { await callFn(me.jwt, 'drive', { action: 'warm', point: { lat: a.point.lat, lng: a.point.lng }, from: a.day ?? a.from, days: a.day ? 1 : a.days, only: 'point' }, 3500); }
  catch { /* the planner answers anyway: an unmeasured moment says so */ }
}
/** the planner's rows for this ask: windows of one day (« Plages d'arrivée » and a day asked), else the blocks (or each
    day's best window) of the days asked. A mechanic without « Réserver » books only on his own vehicles (`book_job`'s rule,
    the booking screen's `mechanicOnly`, §7.5): only their moments */
export async function plannerRows(me: Caller, a: Ask): Promise<PlannerRow[]> {
  const s = await settings();
  if (s.booking?.roads_on === true) await warm(me, a);
  const base = { p_lat: a.point.lat, p_lng: a.point.lng, p_duration: a.duration, p_exclude: a.exclude, p_need: a.need, p_kind: a.kind };
  const { data, error } = s.booking?.windows_on === true && a.day
    ? await me.db.rpc('suggest_windows', { ...base, p_day: a.day })
    : await me.db.rpc('suggest_blocks', { ...base, p_from: a.day ?? a.from, p_days: a.day ? 1 : a.days, p_limit: 60 });
  if (error) throw error;
  const rows = (Array.isArray(data) ? data : []) as PlannerRow[];
  if (can(me.access, 'book') || !hasRole(me.access, 'mechanic')) return rows;
  const mine = me.access.trucks ?? [];
  return rows.filter((r) => !!r.truck && mine.includes(r.truck));
}
/** the moments of a card from the planner's rows (numbered from 1); an area's have no minutes until an address is picked */
export async function momentsOf(me: Caller, a: Ask, rows: readonly PlannerRow[], n = OFFERS, lang: Lang): Promise<CardMoment[]> {
  const kinds = await kindsOf(me);
  const blocks = blocksOf((await settings()).booking);
  const offers = offerRows(rows, n);
  const area = a.point.source === 'area';
  return offers.map((r, i): CardMoment => {
    const m: CardMoment = {
      n: i + 1, day: r.day, block: r.block, win_start: r.win_start ?? null, win_end: r.win_end ?? null, flex: false,
      kind: (r.truck && kinds.get(r.truck)) || null, add_min: area || unmeasured(r) ? null : (r.add_min ?? null),
      unmeasured: unmeasured(r), best: isBest(offers, i), ask: null
    };
    const ask: CardAsk = { day: r.day, block: r.block, truckId: r.truck ?? null, lat: a.point.lat, lng: a.point.lng, when: '', eta: r.eta ?? null, row: area ? null : rowOf(r) };
    ask.when = [shortDay(r.day, lang), hoursOf(m, blocks, lang)].filter(Boolean).join(' · ');
    return { ...m, ask };
  });
}
/** the server's row of a moment as the app's map reads it (`ServerPlace`) */
const rowOf = (r: PlannerRow): CardRow => ({
  block: r.block, truck: r.truck ?? null, rank: r.rank ?? null, route: r.route ?? null, stops: r.stops ?? null, add_min: r.add_min ?? null,
  add_km: r.add_km ?? null, day_min: r.day_min ?? null, day_km: r.day_km ?? null, unmeasured: r.unmeasured ?? null
});
/** the same moment still offered at the same point (§7.5.6): same day, block or window, vehicle kind */
export function stillOffered(m: Pick<CardMoment, 'day' | 'block' | 'win_start' | 'kind'>, now: readonly CardMoment[]): CardMoment | null {
  return now.find((x) => x.day === m.day && x.block === m.block && (x.win_start ?? null) === (m.win_start ?? null) && (!m.kind || x.kind === m.kind)) ?? null;
}

/* ———————————— the work asked: services at their list price ———————————— */

/** a service line at its list price (`services.price_cents`; null = by the hour) */
export interface ServiceLine { service_id: string; name: string; qty: number; unit_cents: number | null; duration_min: number | null; taxable: boolean; needs_machine: boolean }
/** what the model sends: a service's id or its words, and a quantity */
export function serviceAsks(v: unknown): { id: string | null; words: string | null; qty: number }[] | null {
  if (!Array.isArray(v) || v.length > 12) return null;
  const out: { id: string | null; words: string | null; qty: number }[] = [];
  for (const x of v as unknown[]) {
    const o = (typeof x === 'string' ? { words: x } : x) as Record<string, unknown> | null;
    if (!o || typeof o !== 'object') return null;
    const id = isUuid(o.service_id) ? String(o.service_id) : null;
    const words = str(o.words ?? o.name, 80);
    const qty = o.qty == null ? 1 : Number(o.qty);
    if ((!id && !words) || !Number.isFinite(qty) || qty <= 0 || qty > 20) return null;
    out.push({ id, words, qty });
  }
  return out;
}
/** the services asked, read as the person from the price list (`services`, active, not deleted), in their words or by
    id; the words that name no service are given back (the model asks again with a name of the list) */
export async function servicesOf(me: Caller, asks: ReturnType<typeof serviceAsks> & object, lang: Lang): Promise<{ lines: ServiceLine[]; unknown: string[]; names: string[] }> {
  const { data, error } = await me.db.from('services').select('id, name_fr, name_en, price_cents, duration_min, taxable, needs_machine, active')
    .is('deleted_at', null).eq('active', true).order('sort');
  if (error) throw error;
  const list = (data ?? []) as Record<string, any>[];
  const nameOf = (s: Record<string, any>) => String((lang === 'en' && s.name_en) || s.name_fr);
  const lines: ServiceLine[] = [];
  const unknown: string[] = [];
  for (const a of asks) {
    const w = a.words ? fold(a.words) : '';
    const s = a.id ? list.find((x) => x.id === a.id)
      : list.find((x) => fold(String(x.name_fr)) === w || fold(String(x.name_en ?? '')) === w)
        ?? list.find((x) => fold(String(x.name_fr)).includes(w) || (x.name_en && fold(String(x.name_en)).includes(w)))
        ?? list.find((x) => w.includes(fold(String(x.name_fr))));
    if (!s) { unknown.push(a.words ?? a.id ?? ''); continue; }
    lines.push({ service_id: s.id, name: nameOf(s), qty: a.qty, unit_cents: s.price_cents ?? null, duration_min: s.duration_min ?? null, taxable: s.taxable !== false, needs_machine: !!s.needs_machine });
  }
  return { lines, unknown, names: list.map(nameOf) };
}
/** the minutes the planner books: the lines' (45 a service without minutes, times its quantity), or the minutes asked,
    else 60; between 15 min and 12 h, by 5 (the app's bookSummary / clampDuration) */
export function minutesOf(lines: readonly ServiceLine[], asked: number | null): number {
  const work = lines.reduce((n, l) => n + (l.duration_min ?? 45) * Math.max(1, l.qty), 0);
  const m = asked ?? (work > 0 ? work : 60);
  return Math.max(15, Math.min(720, Math.round(m / 5) * 5));
}

/* ———————————— the point ———————————— */

/** where to ask: a place picked in a card, an area's point, the job's or the customer's position — in that order, as the
    person */
export async function pointOf(ctx: Pick<Ctx, 'me'>, a: { customer_id?: string | null; job_id?: string | null; area?: string | null; place_ref?: string | null }):
  Promise<{ point: Point } | { refusal: ToolResult }> {
  const me = ctx.me;
  if (a.place_ref) {
    const p = await loadProposal<{ place?: { lat?: number; lng?: number; city?: string | null } }>(a.place_ref);
    const pl = p && p.staff_id === me.id ? p.args?.place : null;
    if (!pl || typeof pl.lat !== 'number' || typeof pl.lng !== 'number') return { refusal: refuse('not_found', 'Cette adresse n’est plus sur une carte : demande-la de nouveau.') };
    return { point: { source: 'place', lat: pl.lat, lng: pl.lng, label: pl.city ?? null } };
  }
  // an area named wins over the customer's or the job's file: « à Laval pour Marc » = the appointment is at Laval
  if (a.area) {
    const found = await areaPoint(me, a.area);
    if (!found) return { refusal: refuse('area_unknown', `Je ne trouve pas « ${a.area} » dans notre secteur : donne-moi l’adresse ou une autre ville.`) };
    return { point: { source: 'area', lat: found.lat, lng: found.lng, label: found.label } };
  }
  if (a.job_id) {
    const { data, error } = await me.db.from('jobs').select('id, lat, lng, customer_id').eq('id', a.job_id).is('deleted_at', null).maybeSingle();
    if (error) throw error;
    if (!data) return { refusal: refuse('not_found', 'Ce rendez-vous n’existe pas, ou la personne n’y a pas accès.') };
    if (typeof data.lat === 'number' && typeof data.lng === 'number') return { point: { source: 'job', lat: data.lat, lng: data.lng, label: null } };
    if (!data.customer_id) return { refusal: refuse('no_position', 'Ce rendez-vous n’a pas d’adresse sur la carte : demande l’adresse ou une ville.') };
    return pointOf(ctx, { customer_id: data.customer_id });
  }
  if (a.customer_id) {
    const { data, error } = await me.db.from('customers').select('id, lat, lng').eq('id', a.customer_id).is('deleted_at', null).maybeSingle();
    if (error) throw error;
    if (!data) return { refusal: refuse('not_found', 'Ce client n’existe pas, ou la personne n’y a pas accès.') };
    if (typeof data.lat !== 'number' || typeof data.lng !== 'number') return { refusal: refuse('no_position', 'Ce client n’a pas d’adresse sur la carte : demande l’adresse ou une ville.') };
    return { point: { source: 'customer', lat: data.lat, lng: data.lng, label: null } };
  }
  return { refusal: badArgs('Dis pour qui ou où : customer_id, job_id, area (une ville, un quartier, un code postal à 3 caractères) ou place_ref.') };
}
/** the card's area pin: « {Laval} (environ) » */
export const areaOf = (p: Point): CardArea | null => (p.source === 'area' ? { label: p.label ?? '', lat: p.lat, lng: p.lng } : null);

/* ———————————— the draft of a booking (what `suggest_moments` keeps; the booking kind turns it into a card) ———————————— */

/** a moments row's arguments: who or where, the work, the point, what the planner was asked */
export interface MomentsArgs {
  customer_id: string | null; job_id: string | null; services: ServiceLine[]; duration: number; need: boolean; kind: VehicleKind | null;
  point: Point; from: string; days: number; day: string | null; area: CardArea | null;
  /** the address WORDS of the person's raw question (words.ts): the booking card's « Adresse du rendez-vous » prefilled */
  prefill: string | null;
}
/** the moments row's preview: the offers (numbered), `taken` once a tapped one was gone */
export interface MomentsPreview { offers: CardMoment[]; taken: boolean }

/** the arguments of `suggest_moments` / `propose_booking` that name the moment's day: from (default today), days (≤ 14), day */
export function daysAsked(args: Record<string, unknown>): { from: string; days: number; day: string | null } | null {
  const day = args.day == null ? null : isDay(args.day) ? String(args.day) : undefined;
  const from = args.from == null ? today() : isDay(args.from) ? String(args.from) : undefined;
  const days = args.days == null ? 14 : int(args.days);
  if (day === undefined || from === undefined || days == null || days < 1 || days > 14) return null;
  return { from: day ?? (from < today() ? today() : from), days: day ? 1 : days, day };
}

const KINDS_ASKED: readonly (VehicleKind | null)[] = ['car', 'truck', null];

/** `suggest_moments` (§7.5): the moments for a customer, a job, an area or a place picked, kept as a draft booking */
export const suggestMoments: Tool = {
  name: 'suggest_moments', pack: ['reserver'],
  description: 'Les moments libres du planificateur pour un client (customer_id), un rendez-vous (job_id), une zone (area : ville, quartier, code postal à 3 caractères) ou une adresse choisie (place_ref), pour des services. Montre une carte où la personne touche un moment.',
  params: {
    type: 'object',
    properties: {
      customer_id: { type: 'string' }, job_id: { type: 'string' }, area: { type: 'string' }, place_ref: { type: 'string' },
      services: { type: 'array', items: { type: 'object', properties: { service_id: { type: 'string' }, words: { type: 'string' }, qty: { type: 'number' } } } },
      duration_min: { type: 'integer' }, from: { type: 'string', description: 'YYYY-MM-DD' }, days: { type: 'integer', description: '1 à 14' },
      day: { type: 'string', description: 'un seul jour : YYYY-MM-DD' }, kind: { type: 'string', enum: ['car', 'truck'] }
    }
  },
  // its line in gates.ts decides (the booking right, or a mechanic for his own vehicle)
  offered: () => true,
  status: (_a, lang) => (lang === 'en' ? 'Looking for possible times…' : 'Je calcule les places possibles…'),
  async run(ctx, args) {
    const when = daysAsked(args);
    const asks = args.services == null ? [] : serviceAsks(args.services);
    const kind = args.kind == null ? null : (args.kind as VehicleKind);
    const dur = args.duration_min == null ? null : int(args.duration_min);
    if (!when || !asks || !KINDS_ASKED.includes(kind) || (args.duration_min != null && (dur == null || dur < 15 || dur > 720))) {
      return badArgs('Arguments : services [{ service_id | words, qty }], from / day au format YYYY-MM-DD, days de 1 à 14, kind car | truck, duration_min de 15 à 720.');
    }
    const ids = { customer_id: isUuid(args.customer_id) ? String(args.customer_id) : null, job_id: isUuid(args.job_id) ? String(args.job_id) : null,
      area: str(args.area, 60), place_ref: isUuid(args.place_ref) ? String(args.place_ref) : null };
    const got = await pointOf(ctx, ids);
    if ('refusal' in got) return got.refusal;
    const sv = await servicesOf(ctx.me, asks, ctx.lang);
    if (sv.unknown.length) return badArgs(`Service inconnu : ${sv.unknown.join(', ')}. Les services : ${sv.names.join(', ')}.`);
    const a: MomentsArgs = { customer_id: ids.customer_id, job_id: ids.job_id, services: sv.lines, duration: minutesOf(sv.lines, dur),
      need: sv.lines.some((l) => l.needs_machine), kind, point: got.point, ...when, area: areaOf(got.point), prefill: addressWords([ctx.question.text]) };
    const ask: Ask = { point: a.point, duration: a.duration, need: a.need, kind: a.need ? null : kind, from: a.from, days: a.days, day: a.day, exclude: null };
    const offers = await momentsOf(ctx.me, ask, await plannerRows(ctx.me, ask), OFFERS, ctx.lang);
    const def = kindOf('booking');
    if (!def) throw new Error('muse: the booking kind is not defined');
    const done = await propose(ctx, def, a as never, { customer_id: a.customer_id ?? undefined, job_id: a.job_id ?? undefined },
      { status: 'draft', preview: { offers, taken: false } satisfies MomentsPreview });
    const m = done.model as { ok: boolean; proposal_id?: string };
    if (!m.ok) return done;
    const blocks = blocksOf((await settings()).booking);
    return { model: { ok: true, moments_id: m.proposal_id, offers: offers.map((o) => ({ n: o.n, words: own(offerWords(o, blocks, ctx.lang, a.area?.label ?? null)) })),
      ...(offers.length ? {} : { none: ctx.lang === 'en' ? 'No free time in those days.' : 'Aucune place libre ces jours-là.' }) }, card: done.card };
  }
};
