// A booking through Muse (contract §7.5, §8.2, §8.5): ONE card for a customer on file or a new one (file + car +
// booking), the moment asked again at the point it will be at (the place picked in the card's « Adresse du rendez-vous »
// first), and on « Réserver » the steps of the booking screen: `customer`, `contact`, `vehicle` (a new customer only),
// `book` (book_job), then `text` — the booking confirmation AT ONCE (notify booking), as BookScreen does. The same kind
// holds the moments of `suggest_moments` (status `draft`) until one is tapped (`pick`, no model round).
// `bookingKind(kind)` is exported so the chats (E7) define `chat_booking` / `auto_booking` with the very same steps.
// Owner: E3.
import type { Caller } from '../../../_shared/db.ts';
import { adminDb, settings } from '../../../_shared/db.ts';
import { fail } from '../../../_shared/http.ts';
import type { Lang } from '../../../_shared/texts.ts';
import type { Ctx, Tool } from '../registry.ts';
import type {
  BookingCard, CardCar, CardMoment, CardNewCustomer, CardPlace, CardPlaceField, CardService, MomentsCard, ProposalKind, VehicleKind
} from '../../cards.ts';
import { appointmentOf, appointmentWords, baseOf, defineKind, loadProposal, opOf, propose, type KindDef, type PreviewCtx, type Proposal, type Step } from '../../actions.ts';
import { callFn, refusedBy } from '../../callfn.ts';
import { onePhone, addressWords } from '../../words.ts';
import {
  OFFERS, areaOf, blocksOf, isFar, minutesOf, momentsOf, plannerRows, pointOf, serviceAsks, servicesOf, stillOffered,
  type Ask, type MomentsArgs, type MomentsPreview, type Point, type ServiceLine
} from '../book/moments.ts';
import { gateFor, insertOnce, office, ownCar, rpcStep } from './common.ts';
import { badArgs, refuse, isUuid, isDay, str, int, can, hasRole, nameOf } from '../read/common.ts';

/* ———————————— what is kept ———————————— */

/** the moment chosen: a block, a window, or « flexible » (a window day with no window yet) */
export interface Moment { day: string; block: string; win_start: number | null; win_end: number | null; flex: boolean; kind: VehicleKind | null; truck: string | null }
/** a new customer (§7.5): the names, the language, the number the SERVER holds (the person's own words, the text's or
    the call's number; never the model's), `to_check` = the name came from GoHighLevel (« à vérifier ») */
export interface NewCustomer { first_name: string; last_name: string | null; company: string | null; lang: 'fr' | 'en'; phone: string | null; to_check: boolean }
/** a car to put on the file at « Réserver » */
export interface NewCar { year: number | null; make: string; model: string; vin: string | null }
/** a booking's arguments: the moments' (who, where, the work) and the booking's own */
export interface BookingArgs extends Omit<MomentsArgs, 'point'> {
  /** where the planner is asked (null: a new customer, until an address is picked) */
  point: Point | null;
  new_customer: NewCustomer | null; vehicle_id: string | null; car: NewCar | null;
  problem: string | null; notes: string | null;
  moment: Moment | null;
  /** the place picked in the card (« Adresse du rendez-vous »): this appointment's address, and a new customer's file's */
  place: CardPlace | null;
  /** the card asks an address: an area, a new customer, a customer without a position, « for this appointment only » */
  place_needed: boolean;
  /** the moments the draft offered (two of them as chips) */
  offers: CardMoment[];
  /** no customer was named (an area): the card asks « Pour qui ? » (review-app F2); a chat's never does */
  choose_customer?: boolean;
}
/** a booking's preview (the card's facts, read as the person) */
export interface BookingPreview {
  customer: { id: string; name: string } | null; first_name: string; off: string | null; dupes: { id: string; name: string }[];
  car: CardCar | null; services: CardService[]; total_cents: number | null; moment: CardMoment | null; others: CardMoment[];
  /** the customer's cars to choose from (several, none chosen) */
  cars: CardCar[];
  /** the moment still offered at that point (null: not asked yet, no point until an address is picked) */
  offered: boolean | null; choices: { choice: 'force' }[]; place: CardPlaceField | null;
  /** why it is not offered (ERRATA 86): the card says it in one sentence */
  offered_why?: NotOffered | null;
}

/* ———————————— the facts of the card ———————————— */

type Row = Record<string, any>;
const one = <T>(xs: T[] | null | undefined): T | null => (xs && xs.length ? xs[0] : null);

/** the customer as the person sees them (RLS); gone → refused */
async function customerOf(me: Caller, id: string): Promise<Row> {
  const { data, error } = await me.db.from('customers').select('id, first_name, last_name, company, phone, sms_ok, lat, lng, lang, updated_at')
    .eq('id', id).is('deleted_at', null).maybeSingle();
  if (error) throw error;
  if (!data) fail('not_found', 'Ce client n’existe plus (ou tu n’y as pas accès).', 404);
  return data as Row;
}
/** the customer's cars as the person sees them, oldest first */
async function carsOf(me: Caller, customerId: string): Promise<CardCar[]> {
  const { data, error } = await me.db.from('vehicles').select('id, year, make, model, vin').eq('customer_id', customerId)
    .is('deleted_at', null).order('created_at').limit(20);
  if (error) throw error;
  return ((data ?? []) as Row[]).map((v) => ({ vehicle_id: v.id, year: v.year ?? null, make: v.make ?? '', model: v.model ?? '', vin: v.vin ?? null }));
}
/** the customer's ONLY car, as the booking screen picks it by itself (src/features/booking/draft.ts), else null */
export async function onlyCar(me: Caller, customerId: string): Promise<string | null> {
  const cars = await carsOf(me, customerId);
  return cars.length === 1 ? cars[0].vehicle_id : null;
}
/** files already holding this number or this name (« Déjà au dossier : {nom} » + « Utiliser ce client ») */
async function dupesOf(me: Caller, c: NewCustomer): Promise<{ id: string; name: string }[]> {
  const out = new Map<string, string>();
  if (c.phone) {
    const { data, error } = await me.db.from('customers').select('id, first_name, last_name, company').eq('phone_digits', c.phone).is('deleted_at', null).limit(3);
    if (error) throw error;
    for (const r of (data ?? []) as Row[]) out.set(r.id, nameOf(r));
  }
  if (c.first_name && c.last_name) {
    const { data, error } = await me.db.from('customers').select('id, first_name, last_name, company')
      .ilike('first_name', c.first_name).ilike('last_name', c.last_name).is('deleted_at', null).limit(3);
    if (error) throw error;
    for (const r of (data ?? []) as Row[]) out.set(r.id, nameOf(r));
  }
  return [...out].map(([id, name]) => ({ id, name }));
}
/** why no booking text will go (« Pas de texto : {raison} »), or null */
function textOff(s: Row, sms_ok: boolean, phone: string | null): string | null {
  if (s.messages?.on?.booking === false) return 'kind_off';
  if (!sms_ok) return 'sms_off';
  if (!phone) return 'no_phone';
  return null;
}
/** the point the moment is asked at: the place picked (exact, minutes shown), else the customer's / job's / area's */
function exactPoint(a: BookingArgs): Point | null {
  if (a.place) return { source: 'place', lat: a.place.lat, lng: a.place.lng, label: a.place.city };
  return a.point ?? null;
}
/** why a moment is not offered (ERRATA 86), said on the card in one sentence: `full` = no place left at that moment (or
    the vehicles do not work then), `far` = it adds too much driving to that day (« Garde-route »: a far moment is never
    offered), `kind` = not with the vehicle asked */
export type NotOffered = 'full' | 'far' | 'kind';
/** ERRATA 86: a half-day with no hours (« jeudi après-midi »: a block key) while the garage books by windows (« Plages
    d'arrivée »): the block's hours, its windows are the ones that START in them; null = not a half-day in window mode */
export function halfDay(m: Pick<Moment, 'block' | 'win_start' | 'flex'>, booking: Record<string, any> | null | undefined): { start: number; end: number } | null {
  if (booking?.windows_on !== true || m.flex || m.win_start != null || m.block === 'day') return null;
  const b = blocksOf(booking).find((x) => x.key === m.block);
  return b ? { start: b.start, end: b.end } : null;
}
/** ERRATA 93 (round 15): a window that answers a half-day ask (« vendredi matin »): it starts in the block's hours, at least
    half of it lies in them, and the planner's arrival in it (when known) is before the block's end — a morning is never
    « 11 h – 15 h », nor a window the vehicles can only reach in the afternoon (the morning is then not offered) */
export function inHalfDay(x: { win_start?: number | null; win_end?: number | null; eta?: number | null }, half: { start: number; end: number }): boolean {
  const ws = x.win_start;
  if (ws == null || ws < half.start || ws >= half.end) return false;
  if ((ws + (x.win_end ?? ws)) / 2 > half.end) return false;
  return x.eta == null || x.eta < half.end;
}
/** the planner's moment for the one chosen: still offered (the same day, block or window, vehicle kind; a flexible one:
    anything that day; a half-day in window mode: its first window, ERRATA 86), what it adds, the map's ask; not offered:
    why (`why`) */
export async function momentNow(me: Caller, a: BookingArgs, lang: Lang): Promise<{ offered: boolean | null; moment: CardMoment | null; why: NotOffered | null }> {
  const m = a.moment;
  if (!m) return { offered: null, moment: null, why: null };
  const half = halfDay(m, (await settings()).booking);
  const point = exactPoint(a);
  // a half-day in window mode is shown (and booked, if nothing better) as the block's own hours: never a block key
  const fallback: CardMoment = half
    ? { n: 0, day: m.day, block: 'day', win_start: half.start, win_end: half.end, flex: false, kind: m.kind, add_min: null, unmeasured: false, best: false, ask: null }
    : { n: 0, day: m.day, block: m.block, win_start: m.win_start, win_end: m.win_end, flex: m.flex, kind: m.kind, add_min: null, unmeasured: false, best: false, ask: null };
  if (!point) return { offered: null, moment: fallback, why: null };
  const ask: Ask = { point, duration: a.duration, need: a.need, kind: a.need ? null : a.kind, from: m.day, days: 1, day: m.day, exclude: null };
  const rows = await plannerRows(me, ask);
  const now = await momentsOf(me, ask, rows, 60, lang);
  const inHalf = (x: { day: string; block: string | null; win_start?: number | null; win_end?: number | null }, eta: number | null | undefined) =>
    !!half && x.day === m.day && x.block === 'day' && inHalfDay({ win_start: x.win_start, win_end: x.win_end, eta }, half);
  const found = m.flex ? now.find((x) => x.day === m.day) ?? null
    : half ? now.find((x) => inHalf(x, x.ask?.eta) && (!m.kind || x.kind === m.kind)) ?? null
    : stillOffered({ ...m, kind: m.kind }, now);
  if (found) return { offered: true, moment: { ...found, n: 0, flex: m.flex, ...(m.flex ? { win_start: null, win_end: null } : {}) }, why: null };
  // why not: the planner's rows of that very moment — none (full, or no vehicle working then), all far, or another vehicle
  const same = rows.filter((r) => (m.flex ? r.day === m.day : half ? inHalf(r, r.eta) : r.day === m.day && r.block === m.block && (r.win_start ?? null) === (m.win_start ?? null)));
  const why: NotOffered = !same.length ? 'full' : same.every(isFar) ? 'far' : 'kind';
  return { offered: false, moment: fallback, why };
}
/** the moment « Réserver » books: the one asked; a half-day in window mode (ERRATA 86): the window the card shows (the
    planner's, else the block's own hours) — book_job refuses a block key in window mode */
export function bookedMoment(m: Moment, shown: CardMoment | null | undefined, booking: Record<string, any> | null | undefined): Moment {
  const half = halfDay(m, booking);
  if (!half) return m;
  const w = shown && shown.block === 'day' && shown.win_start != null ? shown : null;
  return { ...m, block: 'day', win_start: w ? w.win_start : half.start, win_end: w ? w.win_end : half.end, flex: false,
    kind: (w?.kind ?? m.kind) as VehicleKind | null, truck: w?.ask?.truckId ?? m.truck };
}

/** the card's facts, as the person (§7.5 « Preview »); `force`: « Réserver quand même » may be offered (a chat's
    booking never: §21.2, review-server F7) */
async function previewOf(a: BookingArgs, x: PreviewCtx, force: boolean): Promise<{ preview: BookingPreview; basis: unknown }> {
  const s = await settings();
  const cu = a.customer_id ? await customerOf(x.me, a.customer_id) : null;
  const nc = cu ? null : a.new_customer;
  let car: CardCar | null = null;
  if (a.vehicle_id) {
    const v = await ownCar(x.me, a.vehicle_id, a.customer_id);
    car = { vehicle_id: v.id, year: v.year ?? null, make: v.make ?? '', model: v.model ?? '', vin: v.vin ?? null };
  } else if (a.car) car = { vehicle_id: null, ...a.car };
  const cars = cu && !car ? await carsOf(x.me, cu.id) : [];
  const services = a.services.map((l): CardService => ({ service_id: l.service_id, name: l.name, qty: l.qty, unit_cents: l.unit_cents }));
  const priced = a.services.every((l) => l.unit_cents != null);
  const now = await momentNow(x.me, a, x.lang);
  const needed = a.place_needed || !!nc || !cu || cu.lat == null || cu.lng == null;
  const preview: BookingPreview = {
    customer: cu ? { id: cu.id, name: nameOf(cu) } : null,
    first_name: String((cu ? cu.first_name : nc?.first_name) ?? '').trim().split(/\s+/)[0] ?? '',
    off: textOff(s, cu ? cu.sms_ok !== false : true, cu ? (cu.phone || null) : (nc?.phone ?? null)),
    dupes: nc ? await dupesOf(x.me, nc) : [],
    car, cars: cars.length > 1 ? cars : [], services, total_cents: priced ? a.services.reduce((t, l) => t + Math.round(l.qty * (l.unit_cents ?? 0)), 0) : null,
    moment: now.moment,
    others: a.offers.filter((o) => !a.moment || !(o.day === a.moment.day && o.block === a.moment.block && o.win_start === a.moment.win_start)).slice(0, 2),
    offered: now.offered,
    offered_why: now.offered === false ? now.why : null,
    // « Réserver quand même » (a full moment): owner and office, as book_job allows (§7.5); never in a chat. The card then
    // shows it ALONE, with why (ERRATA 86): never beside « Réserver »
    choices: force && now.offered === false && office(x.me.access) ? [{ choice: 'force' }] : [],
    place: needed ? { required: true, prefill: a.prefill, picked: a.place } : null
  };
  return { preview, basis: { offered: now.offered, customer: cu?.updated_at ?? null } };
}

/* ———————————— the card ———————————— */

const MOMENT_GONE: Record<Lang, string> = { fr: 'Ce moment n’est plus libre.', en: 'This time is no longer free.' };

/** the row still holds the moments of a draft (no moment tapped yet) */
const isMoments = (v: unknown): v is MomentsPreview => !!v && typeof v === 'object' && 'taken' in (v as object);
/** the moments of a draft (§3.4 `moments`) */
function momentsCard(p: Proposal<BookingArgs, MomentsPreview>): MomentsCard {
  const b = baseOf(p);
  return { type: 'moments', id: p.id, status: b.status, expires_at: p.expires_at, offers: p.preview?.offers ?? [], area: p.args.area ?? null,
    taken: !!p.preview?.taken, tainted: p.tainted, ended: b.ended ?? null };
}
/** the booking card (§3.4 `booking`) */
function bookingCard(p: Proposal<BookingArgs, BookingPreview>): BookingCard {
  const a = p.args, v = p.preview;
  const nc: CardNewCustomer | null = !v.customer && a.new_customer
    ? { first_name: a.new_customer.first_name, last_name: a.new_customer.last_name, company: a.new_customer.company, lang: a.new_customer.lang, phone: a.new_customer.phone, to_check: a.new_customer.to_check }
    : null;
  const moment = v.moment ?? { n: 0, day: '', block: null, win_start: null, win_end: null, flex: false, kind: null, add_min: null, unmeasured: false, best: false, ask: null };
  return {
    ...baseOf(p), type: 'booking', customer: v.customer, new_customer: nc, dupes: v.dupes,
    ...(a.choose_customer && !v.customer ? { choose_customer: true } : {}), car: v.car, ...(v.cars?.length ? { cars: v.cars } : {}), services: v.services,
    total_cents: v.total_cents, moment, offered: v.offered, ...(v.offered === false ? { offered_why: v.offered_why ?? null } : {}), others: v.others, place: v.place, area: a.area ?? null,
    text: { first_name: v.first_name, off: v.off }, problem: a.problem, notes: a.notes,
    // the customer's appointment that counts for it (ERRATA 78): the jobs table, read by `withJobs` or kept by the claim
    appointment: appointmentOf(p)
  };
}

/* ———————————— the steps (§7.5 « Steps ») ———————————— */

/** the number as the app writes it: « 514 555-1234 » */
const phoneWords = (d: string): string => `${d.slice(0, 3)} ${d.slice(3, 6)}-${d.slice(6)}`;
/** the appointment's address fields: the place picked (this appointment only), else the file's (book_job reads it) */
function placeFields(pl: CardPlace | null): Row {
  return pl ? { address: pl.address, unit: pl.unit, postal_code: pl.postal_code, lat: pl.lat, lng: pl.lng } : {};
}
/** the lines as book_job takes them (the app's toItemInputs: a price by the hour is 0 until set) */
export const itemsOf = (lines: readonly ServiceLine[]): Row[] => lines.map((l) => ({
  kind: 'service', service_id: l.service_id, item_id: null, description: l.name, qty: l.qty, unit_cents: l.unit_cents ?? 0,
  taxable: l.taxable, duration_min: l.duration_min, note: null, status: 'planned'
}));

function steps(p: Proposal<BookingArgs, BookingPreview>, x: Parameters<KindDef['steps']>[1]): Step[] {
  const a = p.args;
  const nc = a.customer_id ? null : a.new_customer;
  const out: Step[] = [];
  const customerId = async () => a.customer_id ?? await opOf(p.id, 'customer');
  if (nc) {
    out.push({ name: 'customer', run: async (op) => {
      if (!a.place) return { ok: false, code: 'no_position', error: 'Choisis l’adresse du rendez-vous avant de réserver.' };
      const r = await insertOnce(x.db, 'customers', {
        id: op, first_name: nc.first_name, last_name: nc.last_name, company: nc.company, lang: nc.lang,
        phone: nc.phone ? phoneWords(nc.phone) : null, email: null, sms_ok: true, card_on_file: false, notes: null,
        ...placeFields(a.place), city: a.place.city
      });
      return r.ok ? { ok: true, rows: { customers: [r.row] }, target: { customer_id: op, new_customer: true } } : r;
    } });
    // its GoHighLevel contact, as the app does once a file is made (nothing is sent to the customer); never in the way
    out.push({ name: 'contact', run: async () => {
      try { await callFn(x.me.jwt, 'conversation', { action: 'contact', customer_id: await customerId() }, 20000); }
      catch { /* the booking goes on: the contact is made again at the next change of the file */ }
      return { ok: true };
    } });
  }
  if (a.car && !a.vehicle_id) {
    out.push({ name: 'vehicle', run: async (op) => {
      const r = await insertOnce(x.db, 'vehicles', { id: op, customer_id: await customerId(), year: a.car!.year, make: a.car!.make, model: a.car!.model, vin: a.car!.vin });
      // kept in the row's target: a chat booking's new car stays « customer words » for the taint (errata 9)
      return r.ok ? { ok: true, rows: { vehicles: [r.row] }, target: { vehicle_id: String(r.row.id) } } : r;
    } });
  }
  out.push({ name: 'book', run: async (op) => {
    if (!a.moment) return { ok: false, code: 'bad_block', error: 'Choisis le moment avant de réserver.' };
    // a half-day in window mode: the window the card showed (ERRATA 86)
    const m = bookedMoment(a.moment, p.preview?.moment, (await settings()).booking);
    const jobId = await opOf(p.id, 'job');
    // a mechanic without « Réserver » books for his own vehicle only (book_job's own rule)
    const truck = !can(x.me.access, 'book') && hasRole(x.me.access, 'mechanic') && m.truck && (x.me.access.trucks ?? []).includes(m.truck) ? m.truck : null;
    const r = await rpcStep(x.db, 'book_job', { p_op: op, p_items: itemsOf(a.services), p_job: {
      id: jobId, customer_id: await customerId(), vehicle_id: a.vehicle_id ?? (a.car ? await opOf(p.id, 'vehicle') : null),
      day: m.day, block: m.block, ...(m.win_start != null && !m.flex ? { win_start: m.win_start } : {}), win_flex: m.flex,
      ...placeFields(a.place), source: 'phone', duration_min: a.duration, problem: a.problem, notes: a.notes,
      vehicle_kind: a.need ? null : a.kind, truck_id: truck, ...(x.choice === 'force' ? { force: true } : {})
    } });
    // ERRATA 78 (a), the last instant: a job of this customer made since the claim (the database refused this one) — said
    // with that appointment's day and hours
    if (!r.ok && r.code === 'booked') {
      const { data: seen } = await adminDb().rpc('muse_book_seen', { p_id: p.id });
      const appt = appointmentOf({ result: { appointment: seen ?? null } });
      return appt ? { ok: false, code: 'booked', error: appointmentWords({ ...appt, after: true }, p.preview?.first_name ?? '', x.lang) } : r;
    }
    if (!r.ok) return r;
    return { ok: true, rows: (r.data.rows ?? {}) as Record<string, Row[]>, target: { job_id: String(r.data.job_id ?? jobId), customer_id: await customerId() } };
  } });
  // the booking confirmation AT ONCE (§8.5): its answer is the card's text line; a text that cannot go never makes the
  // booking « Refusé » (the job is booked): its answer says why, as the app's own outcome sheets do
  // The job is read again after it (ERRATA 64): `notify` wrote what the customer was told (jobs.told_*, Part 28), and the
  // phone's copy must hold it as the booking screen's own refetch does — else the home screen says « 1 client n'a pas sa
  // nouvelle heure » beside the card's « Texto de confirmation envoyé ✓ »
  out.push({ name: 'text', run: async (op) => {
    const jobId = await opOf(p.id, 'job');
    const ans = await callFn(x.me.jwt, 'notify', { kind: 'booking', job_id: jobId, op, ...(x.base ? { base: x.base } : {}) });
    const { data: now } = await x.db.from('jobs').select('*').eq('id', jobId).maybeSingle();
    return { ok: true, text: refusedBy(ans) ? { ...ans, status: 'refused' } : ans, ...(now ? { rows: { jobs: [now as Row] } } : {}) };
  } });
  return out;
}

/* ———————————— the kind ———————————— */

/** the moment of a moments draft, tapped: the same day asked again at the same point (§7.5.6) */
async function pick(p: Proposal<BookingArgs, any>, n: number, x: PreviewCtx): Promise<{ args: BookingArgs } | { taken: MomentsPreview }> {
  const offers = (p.preview as MomentsPreview | null)?.offers ?? [];
  const o = offers.find((m) => m.n === n);
  if (!o) fail('bad_args', 'Ce moment n’est pas sur la carte.', 400);
  const a = p.args;
  if (!a.point) fail('not_found', 'Ces moments ne sont plus offerts : redemande à Muse.', 404);
  const ask: Ask = { point: a.point, duration: a.duration, need: a.need, kind: a.need ? null : a.kind, from: o.day, days: 1, day: o.day, exclude: null };
  const now = await momentsOf(x.me, ask, await plannerRows(x.me, ask), OFFERS, x.lang);
  const still = stillOffered(o, now);
  if (!still) return { taken: { offers: now, taken: true } };
  const moment: Moment = { day: still.day, block: still.block ?? 'day', win_start: still.win_start, win_end: still.win_end, flex: false, kind: still.kind, truck: still.ask?.truckId ?? null };
  // a moments draft holds who, where and the work; the booking's own fields start empty
  const blank = { new_customer: null, vehicle_id: null, car: null, problem: null, notes: null, place: null, place_needed: false };
  const args: BookingArgs = { ...blank, ...a, moment, offers, place_needed: a.place_needed || a.point.source === 'area' };
  // the customer's only car, as the booking screen takes it (review-app F4)
  if (args.customer_id && !args.vehicle_id) args.vehicle_id = await onlyCar(x.me, args.customer_id);
  // nobody named (« une place à Laval »): the card asks « Pour qui ? », a file or the « Nouveau client » fields
  // (review-app F2); a chat's booking is for its conversation's customer, set by the chat
  if (!args.customer_id && !args.new_customer && p.kind === 'booking') {
    args.new_customer = { first_name: '', last_name: null, company: null, lang: x.lang === 'en' ? 'en' : 'fr', phone: null, to_check: false };
    args.choose_customer = true;
  }
  return { args };
}
/** a place picked, new-customer fields typed, a file of « Déjà au dossier » used (§5.1 revise) */
async function revise(p: Proposal<BookingArgs, any>, patch: Record<string, unknown>, x: PreviewCtx): Promise<BookingArgs> {
  const a = { ...p.args };
  if (patch.place !== undefined) a.place = placeOf(patch.place);
  const f = patch.fields as Record<string, unknown> | undefined;
  if (f && a.new_customer) {
    const nc = { ...a.new_customer };
    if (f.first_name !== undefined) nc.first_name = str(f.first_name, 80) ?? nc.first_name;
    if (f.last_name !== undefined) nc.last_name = str(f.last_name, 80);
    if (f.company !== undefined) nc.company = str(f.company, 120);
    if (f.lang === 'fr' || f.lang === 'en') nc.lang = f.lang;
    // a number TYPED by the person on the card (§7.3): 10 digits
    if (f.phone !== undefined) {
      const d = phoneOf(f.phone);
      if (f.phone && !d) fail('phone', 'Ce numéro n’est pas complet.', 400);
      nc.phone = d;
    }
    nc.to_check = false;
    a.new_customer = nc;
  }
  if (f?.car) a.car = carOf(f.car);
  // « Utiliser ce client » (one of the dupes shown) or « Pour qui ? » (a file picked): read again as the person; his only
  // car; his own address when the moments were for an area and none was picked
  if (isUuid(patch.customer_id)) {
    if (p.kind !== 'booking' && !a.new_customer) fail('bad_args', 'Le client de cette réservation ne change pas ici.', 400);
    const cu = await customerOf(x.me, String(patch.customer_id));
    const area = !a.point || a.point.source === 'area';
    a.customer_id = cu.id; a.new_customer = null; a.choose_customer = false; a.car = null;
    a.vehicle_id = await onlyCar(x.me, cu.id);
    if (!a.place && typeof cu.lat === 'number' && typeof cu.lng === 'number') {
      a.point = { source: 'customer', lat: cu.lat, lng: cu.lng, label: null };
      if (area) a.place_needed = false;
    }
  }
  // a car of his picked on the card
  if (isUuid(patch.vehicle_id)) a.vehicle_id = (await ownCar(x.me, String(patch.vehicle_id), a.customer_id)).id;
  return a;
}
/** a place picked in the card: an address and its position (the app's AddressField) */
function placeOf(v: unknown): CardPlace {
  const o = v as Record<string, unknown> | null;
  const address = str(o?.address, 200);
  if (!o || !address || typeof o.lat !== 'number' || typeof o.lng !== 'number' || !Number.isFinite(o.lat) || !Number.isFinite(o.lng)) {
    fail('no_position', 'Choisis une adresse de la liste : elle doit être sur la carte.', 400);
  }
  return { address, unit: str(o.unit, 20), postal_code: str(o.postal_code, 10), city: str(o.city, 80), lat: o.lat as number, lng: o.lng as number };
}
/** 10 digits of a North-American number, or null (the app's phoneDigits) */
function phoneOf(v: unknown): string | null {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? d : null;
}
/** a car as typed or said: make and model needed */
function carOf(v: unknown): NewCar | null {
  const o = v as Record<string, unknown> | null;
  const make = str(o?.make, 40), model = str(o?.model, 40);
  if (!make || !model) return null;
  const year = int(o?.year);
  const vin = str(o?.vin, 17);
  return { year: year && year > 1900 && year < 2100 ? year : null, make, model, vin: vin && /^[A-HJ-NPR-Z0-9]{17}$/i.test(vin) ? vin.toUpperCase() : null };
}

/** the booking kind for a proposal kind (`booking`; E7: `chat_booking`, `auto_booking`) */
export function bookingKind(kind: ProposalKind): KindDef<BookingArgs, any> {
  return {
    kind,
    preview: (a, x) => previewOf(a, x, kind === 'booking'),
    async basis(p, x) {
      const a = p.args;
      if (p.preview?.place?.required && !a.place) fail('no_position', 'Choisis l’adresse du rendez-vous avant de réserver.', 400);
      // nobody to book for (« Pour qui ? » not answered): the card stays, « Réserver » waits (review-app F2)
      if (!a.customer_id && !(a.new_customer?.first_name ?? '').trim()) fail('no_customer', 'Choisis le client (ou écris son nom) avant de réserver.', 400);
      const b = (p.basis ?? {}) as { offered?: boolean | null; customer?: string | null };
      if (a.customer_id) await customerOf(x.me, a.customer_id);
      // the car is still his (review-server F3)
      if (a.vehicle_id) await ownCar(x.me, a.vehicle_id, a.customer_id);
      // a new customer's name or number typed on the card that a file already holds: shown before anything is made
      if (a.new_customer && !(p.preview?.dupes ?? []).length) {
        const d = await dupesOf(x.me, a.new_customer);
        if (d.length) return (x.lang === 'en' ? 'Already on file: ' : 'Déjà au dossier : ') + d.map((r) => r.name).join(', ');
      }
      const now = await momentNow(x.me, a, x.lang);
      return b.offered === true && now.offered === false ? MOMENT_GONE[x.lang] : null;
    },
    steps: steps as KindDef<BookingArgs, any>['steps'],
    undo: (p) => (p.target.job_id ? { kind: 'cancel', args: { job_id: p.target.job_id, reason: 'Remis comme avant avec Muse' } } : null),
    never_tainted: false,
    card: (p) => (isMoments(p.preview) ? momentsCard(p as Proposal<BookingArgs, MomentsPreview>) : bookingCard(p as Proposal<BookingArgs, BookingPreview>)),
    may: gateFor('propose_booking'),
    pick, revise,
    // ERRATA 103: « Modifier » opens the booking screen with the moment « Réserver » would book (the card's)
    async screen(p) {
      const m = p.args.moment;
      return m ? { moment: bookedMoment(m, isMoments(p.preview) ? null : (p.preview as BookingPreview | null)?.moment, (await settings()).booking) } : null;
    }
  };
}
export const BOOKING = defineKind(bookingKind('booking'));

/* ———————————— the tool ———————————— */

/** the moment the model names: a day and a block, a window's start, or « flexible » */
function momentAsked(v: unknown): Moment | null | undefined {
  if (v == null) return null;
  const o = v as Record<string, unknown>;
  if (!isDay(o.day)) return undefined;
  const flex = o.flex === true;
  const ws = o.win_start == null ? null : int(o.win_start);
  const block = str(o.block, 8) ?? (ws != null || flex ? 'day' : null);
  if (!block || (ws != null && (ws < 0 || ws > 1439))) return undefined;
  return { day: String(o.day), block, win_start: flex ? null : ws, win_end: null, flex, kind: null, truck: null };
}
/** the number the SERVER holds for a new customer: the ONE number of the person's own raw question, or the number of
    the text / the call the person is looking at (read as them) — never a number the model writes (§7.3) */
async function phoneFrom(ctx: Ctx, from: unknown): Promise<string | null> {
  if (from === 'from_question') return onePhone(ctx.question.text);
  const table = from === 'from_text' ? 'incoming_texts' : from === 'from_call' ? 'incoming_calls' : null;
  const id = from === 'from_text' ? ctx.where.text_id : ctx.where.call_id;
  if (!table || !isUuid(id)) return null;
  const { data, error } = await ctx.me.db.from(table).select('phone').eq('id', id).maybeSingle();
  if (error) throw error;
  return phoneOf((data as Row | null)?.phone);
}

/** `propose_booking` (§7.5): a customer on file or a new one, the work, a moment (or a moment of a moments card) */
export const proposeBooking: Tool = {
  name: 'propose_booking', pack: ['reserver'],
  description: 'Propose un rendez-vous (une carte « Réserver ») : un client au dossier (customer_id) ou un nouveau client (new_customer, son numéro : phone « from_question » = celui que la personne a écrit), les services, et un moment (moment {day, block | win_start | flex}) ou un moment d’une carte de moments (moments_id + offer). Le texto de confirmation part avec la réservation.',
  params: {
    type: 'object',
    properties: {
      customer_id: { type: 'string' },
      new_customer: { type: 'object', properties: {
        first_name: { type: 'string' }, last_name: { type: 'string' }, company: { type: 'string' }, lang: { type: 'string', enum: ['fr', 'en'] },
        phone: { type: 'string', enum: ['from_question', 'from_text', 'from_call'] },
        car: { type: 'object', properties: { year: { type: 'integer' }, make: { type: 'string' }, model: { type: 'string' }, vin: { type: 'string' } } } } },
      vehicle_id: { type: 'string' },
      services: { type: 'array', items: { type: 'object', properties: { service_id: { type: 'string' }, words: { type: 'string' }, qty: { type: 'number' } } } },
      problem: { type: 'string' }, notes: { type: 'string' },
      moment: { type: 'object', properties: { day: { type: 'string' }, block: { type: 'string' }, win_start: { type: 'integer' }, flex: { type: 'boolean' } } },
      moments_id: { type: 'string' }, offer: { type: 'integer' }, kind: { type: 'string', enum: ['car', 'truck'] },
      here: { type: 'boolean', description: 'une adresse pour ce rendez-vous seulement (choisie sur la carte)' }
    }
  },
  offered: () => true,
  status: (_a, lang) => (lang === 'en' ? 'Preparing the booking…' : 'Je prépare le changement…'),
  async run(ctx, args) {
    const bad = () => badArgs('Arguments : customer_id OU new_customer {first_name, lang, phone: from_question | from_text | from_call, car}, services [{ service_id | words, qty }], moment {day, block | win_start | flex} OU moments_id + offer.');
    const asks = args.services == null ? [] : serviceAsks(args.services);
    let moment = momentAsked(args.moment);
    if (!asks || moment === undefined) return bad();
    // a moment of a moments card: its point, its work, its offers
    let draft: Proposal<BookingArgs, MomentsPreview> | null = null;
    if (isUuid(args.moments_id)) {
      draft = await loadProposal<BookingArgs, MomentsPreview>(String(args.moments_id));
      const o = draft && draft.staff_id === ctx.me.id && draft.status === 'draft' ? draft.preview?.offers?.find((m) => m.n === int(args.offer)) : null;
      if (!o) return refuse('not_found', 'Ces moments ne sont plus offerts : redemande les moments.');
      moment = { day: o.day, block: o.block ?? 'day', win_start: o.win_start, win_end: o.win_end, flex: false, kind: o.kind, truck: o.ask?.truckId ?? null };
    }
    if (!moment) return bad();
    const ncRaw = args.new_customer as Record<string, unknown> | undefined;
    const customer_id = isUuid(args.customer_id) ? String(args.customer_id) : draft?.args.customer_id ?? null;
    let nc: NewCustomer | null = null;
    if (!customer_id) {
      const first = str(ncRaw?.first_name, 80);
      if (!ncRaw || !first) return bad();
      nc = { first_name: first, last_name: str(ncRaw.last_name, 80), company: str(ncRaw.company, 120), lang: ncRaw.lang === 'en' ? 'en' : 'fr',
        phone: await phoneFrom(ctx, ncRaw.phone), to_check: false };
    }
    const sv = asks.length ? await servicesOf(ctx.me, asks, ctx.lang) : { lines: draft?.args.services ?? [], unknown: [], names: [] };
    if (sv.unknown.length) return badArgs(`Service inconnu : ${sv.unknown.join(', ')}. Les services : ${sv.names.join(', ')}.`);
    if (!sv.lines.length) return badArgs('Dis quels services réserver (services).');
    // the point: the moments card's, else the customer's position (a new customer: none until an address is picked)
    let point: Point | null = draft?.args.point ?? null;
    if (!point && customer_id) {
      const got = await pointOf(ctx, { customer_id });
      if ('point' in got) point = got.point;
      else if ((got.refusal.model as { code?: string }).code !== 'no_position') return got.refusal;
    }
    const kind = (args.kind === 'car' || args.kind === 'truck' ? args.kind : draft?.args.kind ?? null) as VehicleKind | null;
    // the car named (the preview refuses another customer's: review-server F3), else the customer's only one
    const vehicle_id = isUuid(args.vehicle_id) ? String(args.vehicle_id) : customer_id ? await onlyCar(ctx.me, customer_id) : null;
    const a: BookingArgs = {
      customer_id, job_id: null, services: sv.lines, duration: minutesOf(sv.lines, null), need: sv.lines.some((l) => l.needs_machine), kind,
      point, from: moment.day, days: 1, day: moment.day,
      area: draft?.args.area ?? (point ? areaOf(point) : null),
      new_customer: nc, vehicle_id, car: nc ? carOf(ncRaw?.car) : null,
      problem: str(args.problem, 500), notes: str(args.notes, 500), moment,
      place: null, place_needed: args.here === true || !point || point.source === 'area', prefill: addressWords([ctx.question.text]),
      offers: draft?.preview?.offers ?? []
    };
    return propose(ctx, BOOKING, a, { customer_id: customer_id ?? undefined, day: moment.day });
  }
};
