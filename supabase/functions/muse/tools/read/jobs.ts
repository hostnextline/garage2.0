// Reading the days and the appointments (contract §7.1): `agenda`, `job`, `day_plan`, `trucks_now`. Every read as the
// person (`me.db`: RLS and the RPCs' own checks), the columns of columns.ts, the words a customer or another member wrote
// marked (taint.ts); positions, addresses and numbers never in `model` (§7.0, §12): a trip's road, a stop's place, a
// truck's position are not even read. Owner: E2.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';
import { seen, whoOf, type Ctx, type Tool, type ToolResult } from '../registry.ts';
import type { MuseLang } from '../../events.ts';
import { modelOf } from '../../columns.ts';
import { prices, type Who } from '../gates.ts';
import { longDay } from '../../../_shared/texts.ts';
import { own as serverWords } from '../../scrub.ts';
import {
  NAME, badArgs, capped, carOf, clockWord, cols, daysBetween, int, isDay, isUuid, last4, nameOf, refuse, sector, sentOf, today, whenWords
} from './common.ts';

const STATUSES = ['booked', 'en_route', 'on_site', 'done', 'cancelled', 'no_show'] as const;
const JOB = cols('jobs', ['id', 'number', 'customer_id', 'vehicle_id', 'day', 'block', 'truck_id', 'status', 'eta_min', 'eta_measured',
  'win_start', 'win_end', 'win_flex', 'duration_min', 'card_on_file', 'pay_later', 'forced', 'coffre_id', 'source', 'created_by']);
const CUSTOMER = cols('customers', ['id', 'first_name', 'last_name', 'company', 'city', 'created_by']);
const VEHICLE = cols('vehicles', ['id', 'year', 'make', 'model', 'created_by']);
const ITEM = cols('job_items', ['id', 'job_id', 'kind', 'description', 'qty', 'unit_cents', 'status', 'created_by']);

type Row = Record<string, unknown>;
async function rows(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<Row[]> {
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Row[];
}
const byId = (list: Row[]) => new Map(list.map((r) => [String(r.id), r]));
const ids = (list: Row[], k: string) => [...new Set(list.map((r) => r[k]).filter((x): x is string => typeof x === 'string'))];

/** the files, cars, work lines and vehicles of some jobs (one read each, as the person) */
async function around(db: SupabaseClient, jobs: Row[]) {
  const [customers, vehicles, items, trucks] = await Promise.all([
    ids(jobs, 'customer_id').length ? rows(db.from('customers').select(CUSTOMER).in('id', ids(jobs, 'customer_id'))) : [],
    ids(jobs, 'vehicle_id').length ? rows(db.from('vehicles').select(VEHICLE).in('id', ids(jobs, 'vehicle_id'))) : [],
    jobs.length ? rows(db.from('job_items').select(ITEM).in('job_id', ids(jobs, 'id')).is('deleted_at', null).order('sort')) : [],
    rows(db.from('trucks').select(cols('trucks', ['id', 'name'])).is('deleted_at', null))
  ]);
  return { customers: byId(customers), vehicles: byId(vehicles), items, trucks: byId(trucks) };
}

/** a work line as Meta reads it: what, how many, its state; its price only under the `prices` rule (§7.0) */
const workOf = (it: Row, withPrice: boolean) => ({ what: it.description, qty: it.qty, status: it.status, ...(withPrice ? { unit_cents: it.unit_cents } : {}) });
const customerName = (c: Row | undefined): string | null => (c ? nameOf(c as { first_name?: string; last_name?: string; company?: string }) || null : null);
const carName = (v: Row | undefined): string | null => (v ? carOf(v as { year?: number; make?: string; model?: string }) || null : null);
/** the words of the files, cars and work lines about to be sent, marked (§10.3) */
const seenAround = (ctx: Ctx, x: { customers: Map<string, Row>; vehicles: Map<string, Row>; items: Row[] }, itemTexts: readonly string[] = ['description']) => Promise.all([
  seen(ctx, 'customers', sentOf(x.customers.values(), NAME)), seen(ctx, 'vehicles', sentOf(x.vehicles.values(), ['make', 'model'])),
  seen(ctx, 'job_items', sentOf(x.items, itemTexts))
]);
const flagsOf = (j: Row, lang: MuseLang) => {
  const fr = lang !== 'en';
  return [j.card_on_file && (fr ? 'carte au dossier' : 'card on file'), j.pay_later && (fr ? 'payer plus tard' : 'pay later'),
    j.forced && (fr ? 'réservé quand même (bloc plein)' : 'booked anyway (full block)'), j.coffre_id && (fr ? 'payé par le Coffre' : 'paid by the Coffre'),
    j.source === 'web' && (fr ? 'réservé en ligne' : 'booked online')].filter(Boolean);
};

/** `agenda {from, to, truck_id?, status?[], customer_id?}` (≤ 62 days, 200 rows) */
export async function agenda(ctx: Ctx, a: Row): Promise<ToolResult> {
  const from = a.from == null || a.from === '' ? today() : a.from;
  const to = a.to == null || a.to === '' ? from : a.to;
  if (!isDay(from) || !isDay(to)) return badArgs('from, to: YYYY-MM-DD');
  if (daysBetween(from, to) < 0 || daysBetween(from, to) > 62) return badArgs('to: from the day of `from` to 62 days after');
  if (a.truck_id != null && !isUuid(a.truck_id)) return badArgs('truck_id: a uuid');
  if (a.customer_id != null && !isUuid(a.customer_id)) return badArgs('customer_id: a uuid');
  const status = a.status == null ? null : (Array.isArray(a.status) ? a.status : [a.status]);
  if (status && (!status.length || status.some((s) => !(STATUSES as readonly unknown[]).includes(s)))) return badArgs(`status: ${STATUSES.join(', ')}`);
  const db = ctx.me.db;
  let q = db.from('jobs').select(JOB).gte('day', from).lte('day', to).is('deleted_at', null);
  if (a.truck_id) q = q.eq('truck_id', a.truck_id);
  if (a.customer_id) q = q.eq('customer_id', a.customer_id);
  if (status) q = q.in('status', status as string[]);
  const { rows: jobs, more } = capped(await rows(q.order('day').order('block').order('stop_order', { nullsFirst: false }).limit(201)), 200);
  const x = await around(db, jobs);
  await seenAround(ctx, x);
  const w = whoOf(ctx);
  return {
    model: {
      ok: true, from, to,
      jobs: jobs.map((j) => ({
        id: j.id, number: j.number, day: j.day, day_words: serverWords(longDay(String(j.day), ctx.lang)), when: serverWords(whenWords(j, ctx.lang)), status: j.status,
        vehicle: x.trucks.get(String(j.truck_id))?.name ?? null, customer: customerName(x.customers.get(String(j.customer_id))),
        customer_id: j.customer_id, car: carName(x.vehicles.get(String(j.vehicle_id))), duration_min: j.duration_min,
        work: x.items.filter((it) => it.job_id === j.id).map((it) => workOf(it, prices(w, j as { truck_id: string | null }))),
        flags: flagsOf(j, ctx.lang)
      })),
      ...(more ? { more: true } : {})
    }
  };
}

const JOB_FULL = cols('jobs', ['id', 'number', 'customer_id', 'vehicle_id', 'day', 'block', 'truck_id', 'status', 'eta_min', 'eta_measured',
  'win_start', 'win_end', 'win_flex', 'duration_min', 'problem', 'notes', 'odometer_km', 'card_on_file', 'pay_later', 'pay_later_reason',
  'forced', 'coffre_id', 'source', 'confirm_sent_at', 'waiver_signed_at', 'estimate_signed_at', 'started_at', 'arrived_at', 'finished_at',
  'cancelled_at', 'lost_reason', 'told_day', 'told_start', 'told_end', 'told_at', 'told_how', 'via', 'created_by']);

/** what the customer was last told (Part 28), in words */
function toldWords(j: Row, lang: MuseLang): string | null {
  if (!j.told_at) return null;
  const fr = lang !== 'en';
  const hours = j.told_start != null && j.told_end != null ? `${clockWord(Number(j.told_start), lang)} – ${clockWord(Number(j.told_end), lang)}` : (fr ? 'dans la journée' : 'during the day');
  return `${j.told_day ? longDay(String(j.told_day), lang) : ''} ${hours} (${j.told_how ?? '—'})`.trim();
}

/** `job {job_id | number}` */
export async function job(ctx: Ctx, a: Row): Promise<ToolResult> {
  const n = int(a.number);
  if (!isUuid(a.job_id) && n == null) return badArgs('job_id (uuid) or number');
  const db = ctx.me.db;
  const q = db.from('jobs').select(JOB_FULL).is('deleted_at', null);
  const found = await rows(isUuid(a.job_id) ? q.eq('id', a.job_id).limit(1) : q.eq('number', n!).limit(1));
  const j = found[0];
  if (!j) return refuse('not_found', 'No such appointment, or not readable by this person.');
  const w: Who = whoOf(ctx);
  const money = prices(w, j as { truck_id: string | null });
  const [cust, veh, items, trucks, messages, trips, invoices] = await Promise.all([
    j.customer_id ? rows(db.from('customers').select(cols('customers', ['id', 'first_name', 'last_name', 'company', 'city', 'lang', 'sms_ok', 'created_by'], ['phone_digits', 'postal_code'])).eq('id', j.customer_id)) : [],
    j.vehicle_id ? rows(db.from('vehicles').select(cols('vehicles', ['id', 'year', 'make', 'model', 'vin', 'plate', 'odometer_km', 'created_by'])).eq('id', j.vehicle_id)) : [],
    rows(db.from('job_items').select(cols('job_items', ['id', 'job_id', 'kind', 'description', 'qty', 'unit_cents', 'status', 'note', 'created_by'])).eq('job_id', j.id).is('deleted_at', null).order('sort')),
    j.truck_id ? rows(db.from('trucks').select(cols('trucks', ['id', 'name'])).eq('id', j.truck_id)) : [],
    rows(db.from('messages').select(cols('messages', ['id', 'kind', 'channel', 'status', 'created_at'])).eq('job_id', j.id).order('created_at', { ascending: false }).limit(20)),
    rows(db.from('trips').select(cols('trips', ['id', 'kind', 'status', 'started_at', 'ended_at', 'eta_at', 'km', 'minutes'])).eq('job_id', j.id).order('started_at', { ascending: false }).limit(1)),
    money ? rows(db.from('invoices').select(cols('invoices', ['id', 'number', 'status', 'issued_at', 'due_on', 'subtotal_cents', 'tps_cents', 'tvq_cents', 'total_cents', 'paid_cents', 'voided_at'])).eq('job_id', j.id).is('deleted_at', null)) : []
  ]);
  const payments = money && invoices.length
    ? await rows(db.from('payments').select(cols('payments', ['id', 'invoice_id', 'amount_cents', 'method', 'paid_at'])).in('invoice_id', ids(invoices, 'id')).is('deleted_at', null))
    : [];
  await Promise.all([seen(ctx, 'jobs', sentOf([j], ['problem', 'notes'])), seenAround(ctx, { customers: byId(cust), vehicles: byId(veh), items }, ['description', 'note'])]);
  const c = cust[0];
  const item = (it: Row) => ({ id: it.id, kind: it.kind, what: it.description, qty: it.qty, status: it.status, note: it.note, ...(money ? { unit_cents: it.unit_cents } : {}) });
  const model: Row = {
    ok: true, id: j.id, number: j.number, day: j.day, day_words: serverWords(longDay(String(j.day), ctx.lang)), when: serverWords(whenWords(j, ctx.lang)), status: j.status,
    vehicle: (trucks[0]?.name as string) ?? null, duration_min: j.duration_min, problem: j.problem, notes: j.notes, odometer_km: j.odometer_km,
    flags: flagsOf(j, ctx.lang), pay_later_reason: j.pay_later_reason, lost_reason: j.lost_reason,
    customer: c ? { id: c.id, name: customerName(c), city: c.city, secteur: sector(c.postal_code), last4: last4(c.phone_digits), lang: c.lang, sms_ok: c.sms_ok } : null,
    car: veh[0] ? { id: veh[0].id, name: carName(veh[0]), vin: veh[0].vin, plate: veh[0].plate, odometer_km: veh[0].odometer_km } : null,
    work: items.map(item),
    signed: { waiver: j.waiver_signed_at ?? null, estimate: j.estimate_signed_at ?? null },
    times: { started: j.started_at, arrived: j.arrived_at, finished: j.finished_at, cancelled: j.cancelled_at, confirmation_sent: j.confirm_sent_at },
    texts_sent: messages.map((m) => ({ kind: m.kind, channel: m.channel, status: m.status, at: m.created_at })),
    trip: trips[0] ? { kind: trips[0].kind, status: trips[0].status, started: trips[0].started_at, ended: trips[0].ended_at, eta_at: trips[0].eta_at, km: trips[0].km, minutes: trips[0].minutes } : null,
    told: ((t) => (t ? serverWords(t) : null))(toldWords(j, ctx.lang))
  };
  if (money) {
    model.invoices = invoices.map((i) => ({ ...modelOf('invoices', i), payments: payments.filter((p) => p.invoice_id === i.id).map((p) => modelOf('payments', p)) }));
  }
  if (ctx.me.access.owner) model.history = await history(ctx, j, items, invoices, payments);
  return { model };
}

/** the history's rows; `via` = « avec Muse » (§9) */
const ACTIVITY = cols('activity', ['id', 'at', 'actor', 'entity', 'entity_id', 'action', 'data', 'via']);

/** the owner reads a job's history (§7.1): the activity of the job, its lines, its invoice, its payments; `data` cut to
    each entity's model columns (columns.ts), who did it by name */
async function history(ctx: Ctx, j: Row, items: Row[], invoices: Row[], payments: Row[]): Promise<Row[]> {
  const db = ctx.me.db;
  const of = (entity: string, list: string[]) => (list.length ? `and(entity.eq.${entity},entity_id.in.(${list.join(',')}))` : null);
  const ors = [of('jobs', [String(j.id)]), of('job_items', ids(items, 'id')), of('invoices', ids(invoices, 'id')), of('payments', ids(payments, 'id'))].filter(Boolean);
  const [acts, staff] = await Promise.all([
    rows(db.from('activity').select(ACTIVITY).or(ors.join(',')).order('at', { ascending: false }).limit(40)),
    rows(db.from('staff').select(cols('staff', ['id', 'full_name', 'short_name'])))
  ]);
  const names = byId(staff);
  // `data` cut to each entity's model columns before anything reads it (columns.ts), then the other actors' words marked
  const cut = await seen(ctx, 'activity', acts.map((r) => modelOf('activity', r)));
  return cut.map((m) => {
    const who = names.get(String(m.actor));
    return { at: m.at, by: who ? (who.short_name ?? who.full_name) : null, entity: m.entity, action: m.action, via: m.via ?? null, data: m.data };
  });
}

/** a vehicle's hours on a day: its own day if set, else its usual week */
async function hoursOf(db: SupabaseClient, day: string): Promise<Map<string, [number, number][]>> {
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
  const [week, days] = await Promise.all([
    rows(db.from('truck_week').select('truck_id, ranges').eq('dow', dow).is('deleted_at', null)),
    rows(db.from('truck_days').select('truck_id, ranges').eq('day', day).is('deleted_at', null))
  ]);
  const out = new Map<string, [number, number][]>();
  for (const r of week) out.set(String(r.truck_id), r.ranges as [number, number][]);
  for (const r of days) out.set(String(r.truck_id), r.ranges as [number, number][]);
  return out;
}
const rangesWords = (r: [number, number][] | undefined, lang: MuseLang) =>
  !r ? null : !r.length ? (lang === 'en' ? 'off' : 'fermé') : r.map(([s, e]) => `${clockWord(s, lang)} – ${clockWord(e, lang)}`).join(', ');

interface MapJob { id: string; number: number; truck_id: string | null; order: number | null; eta_min: number | null; status: string; block: string }
interface MapTruck { id: string; name: string; driver_id: string | null }

/** `day_plan {day}`: each vehicle's hours, its stops in order (times only when measured, or the switch off), the room
    left; « À placer » */
export async function dayPlan(ctx: Ctx, a: Row): Promise<ToolResult> {
  const day = a.day == null || a.day === '' ? today() : a.day;
  if (!isDay(day)) return badArgs('day: YYYY-MM-DD');
  const db = ctx.me.db;
  const [map, over, hours] = await Promise.all([
    db.rpc('team_map', { p_day: day }), db.rpc('blocks_overview', { p_from: day, p_to: day }), hoursOf(db, day)
  ]);
  if (map.error) throw map.error;
  if (over.error) throw over.error;
  const m = (map.data ?? {}) as { trucks?: MapTruck[]; jobs?: MapJob[] };
  const stops = m.jobs ?? [];
  // the stops the person may read themself: their window, whether the arrival is measured, the customer's name
  const own = stops.length ? await rows(db.from('jobs').select(JOB).in('id', stops.map((s) => s.id))) : [];
  const ownById = byId(own);
  const x = await around(db, own);
  await seen(ctx, 'customers', sentOf(x.customers.values(), NAME));
  const room = new Map<string, number>();
  const unplaced = new Set<string>();
  for (const b of (over.data ?? []) as { trucks?: { id: string; left?: number }[]; over?: unknown[] }[]) {
    for (const t of b.trucks ?? []) room.set(t.id, (room.get(t.id) ?? 0) + Math.max(0, Number(t.left) || 0));
    for (const o of b.over ?? []) unplaced.add(typeof o === 'string' ? o : String((o as { id?: string }).id ?? ''));
  }
  const stopOf = (s: MapJob) => {
    const r = ownById.get(s.id);
    return {
      job_id: s.id, number: s.number, order: s.order, status: s.status,
      when: serverWords(whenWords({ ...(r ?? { block: s.block }), eta_min: s.eta_min, eta_measured: r ? (r.eta_measured as boolean | null) : null }, ctx.lang)),
      ...(r ? { customer: customerName(x.customers.get(String(r.customer_id))) } : {})
    };
  };
  const trucks = m.trucks ?? [];
  return {
    model: {
      ok: true, day, day_words: serverWords(longDay(day, ctx.lang)),
      vehicles: trucks.map((t) => ({
        id: t.id, name: t.name, hours: rangesWords(hours.get(t.id), ctx.lang), room_left_min: room.get(t.id) ?? null,
        stops: stops.filter((s) => s.truck_id === t.id).sort((p, q) => (p.block === q.block ? (p.order ?? 99) - (q.order ?? 99) : p.block < q.block ? -1 : 1)).map(stopOf)
      })),
      to_place: stops.filter((s) => !s.truck_id || unplaced.has(s.id)).map(stopOf)
    }
  };
}

/** a time in Montréal, in words */
const atWords = (iso: unknown, lang: MuseLang): string | null => {
  if (typeof iso !== 'string') return null;
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(iso));
  return clockWord(Number(p.find((v) => v.type === 'hour')?.value ?? 0) * 60 + Number(p.find((v) => v.type === 'minute')?.value ?? 0), lang);
};

/** `trucks_now`: each vehicle en route / on site / free, its arrival in words; the map goes to the card (the app draws
    it from its own copy): no position, no road is read here */
export async function trucksNow(ctx: Ctx): Promise<ToolResult> {
  const day = today();
  const { data, error } = await ctx.me.db.rpc('team_map', { p_day: day });
  if (error) throw error;
  const m = (data ?? {}) as { trucks?: MapTruck[]; jobs?: MapJob[]; people?: { id: string; name: string; at: string; job_id: string | null }[]; trips?: { job_id: string | null; staff_id: string | null; eta_at: string | null; km: number | null; minutes: number | null }[] };
  const fr = ctx.lang !== 'en';
  const vehicles = (m.trucks ?? []).map((t) => {
    const driver = (m.people ?? []).find((p) => p.id === t.driver_id);
    const trip = (m.trips ?? []).find((r) => r.staff_id && r.staff_id === t.driver_id);
    const onSite = (m.jobs ?? []).find((j) => j.truck_id === t.id && j.status === 'on_site');
    const going = trip ? (m.jobs ?? []).find((j) => j.id === trip.job_id) : null;
    const state = trip ? (fr ? 'en route' : 'on the way') : onSite ? (fr ? 'sur place' : 'on site') : (fr ? 'libre' : 'free');
    return {
      id: t.id, name: t.name, driver: driver?.name ?? null, state,
      ...(trip ? { to_job: going?.number ?? null, arrival: atWords(trip.eta_at, ctx.lang), km: trip.km, minutes: trip.minutes } : {}),
      ...(onSite ? { at_job: onSite.number } : {}),
      ...(driver ? { seen_at: atWords(driver.at, ctx.lang) } : {})
    };
  });
  return { model: { ok: true, day, vehicles }, card: { type: 'day_map', day } };
}

export const TOOLS: Tool[] = [
  {
    name: 'agenda', pack: ['core'],
    description: 'The appointments between two days (≤ 62 days): number, day, block / window / arrival, status, vehicle, customer, car, work lines, flags. Filters: vehicle, statuses, customer.',
    params: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'YYYY-MM-DD (default today)' }, to: { type: 'string', description: 'YYYY-MM-DD (default = from)' },
        truck_id: { type: 'string' }, status: { type: 'array', items: { type: 'string', enum: [...STATUSES] } }, customer_id: { type: 'string' }
      }
    },
    offered: () => true, run: agenda,
    status: (a, lang) => (lang === 'en' ? 'Looking at the agenda…' : isDay(a.from) ? `Je regarde l’agenda de ${longDay(a.from, 'fr').split(' ')[0]}…` : 'Je regarde l’agenda…')
  },
  {
    name: 'job', pack: ['core'],
    description: 'One appointment in full: problem, notes, km, work lines, invoice and payments (when the person may see money), texts sent, the trip, what the customer was told; the owner also gets its history.',
    params: { type: 'object', properties: { job_id: { type: 'string' }, number: { type: 'integer' } } },
    offered: () => true, run: job,
    status: (_a, lang) => (lang === 'en' ? 'Reading the appointment…' : 'Je lis le rendez-vous…')
  },
  {
    name: 'day_plan', pack: ['jour'],
    description: 'A day\'s plan: each vehicle\'s hours, its stops in order with their arrival (or « not measured yet »), the room left, and the appointments still to place.',
    params: { type: 'object', properties: { day: { type: 'string', description: 'YYYY-MM-DD (default today)' } } },
    offered: () => true, run: dayPlan,
    status: (_a, lang) => (lang === 'en' ? 'Looking at the day…' : 'Je regarde la journée…')
  },
  {
    name: 'trucks_now', pack: ['jour'],
    description: 'Where each vehicle is now: on the way (to which appointment, arrival), on site, or free.',
    params: { type: 'object', properties: {} },
    offered: () => true, run: (ctx) => trucksNow(ctx),
    status: (_a, lang) => (lang === 'en' ? 'Looking at the vehicles…' : 'Je regarde les camions…')
  }
];
