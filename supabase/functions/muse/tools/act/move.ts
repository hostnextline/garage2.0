// Moving appointments with Muse (contract §7.3, §8.2, §8.5): one appointment (`propose_move`: move_preview → move_job,
// to a block, a window or the very minute asked), a whole vehicle's stops of a day to another vehicle (`propose_moves`:
// ONE `order` card through day_order_preview → day_order_save), a day put in the app's order (`propose_day_order`).
// No text by itself after a move: the answer names the job when the customer should hear about it and the app asks its
// own « Texter … ? » (§8.5); after a day's reorder, ONE follow-up card « Envoyer les heures aux clients de ce jour ».
// Owner: E3.
import type { Caller } from '../../../_shared/db.ts';
import { settings } from '../../../_shared/db.ts';
import { fail, refusalOf } from '../../../_shared/http.ts';
import { clock, type Lang } from '../../../_shared/texts.ts';
import type { Tool } from '../registry.ts';
import type { CardAsk, CardList, CardRow, CardWarning, OrderCard } from '../../cards.ts';
import { baseOf, defineKind, propose, type KindDef, type Proposal } from '../../actions.ts';
import { blocksOf, hoursOf, shortDay, type Blocks } from '../book/moments.ts';
import { actionCard, amber, gateFor, line, red, rpcStep, type Shown } from './common.ts';
import type { Said } from '../../actions.ts';
import { againWhenStopped, lockBusy, stoppedByDb } from '../../again.ts';
import { badArgs, refuse, isUuid, isDay, int, str, nameOf } from '../read/common.ts';

type Row = Record<string, any>;

/* ———————————— an appointment's moment in words ———————————— */

/** « mar. 15 déc. · 8 h – 12 h »; a flexible one: « dans la journée » */
export function whenWords(j: { day: string; block: string; win_start?: number | null; win_end?: number | null; win_flex?: boolean | null }, blocks: Blocks, lang: Lang): string {
  const flex = j.block === 'day' && (j.win_flex || j.win_start == null);
  const hours = flex ? (lang === 'en' ? 'during the day' : 'dans la journée') : hoursOf({ block: j.block, win_start: j.win_start ?? null, win_end: j.win_end ?? null }, blocks, lang);
  return [shortDay(j.day, lang), hours].filter(Boolean).join(' · ');
}
/** the job as the person sees it (RLS), with its customer's name; gone → refused */
async function jobOf(me: Caller, id: string): Promise<Row> {
  const { data, error } = await me.db.from('jobs')
    .select('id, number, customer_id, day, block, truck_id, status, win_start, win_end, win_flex, lat, lng, eta_min, updated_at, created_by, customers(first_name, last_name, company, lat, lng)')
    .eq('id', id).is('deleted_at', null).maybeSingle();
  if (error) throw error;
  if (!data) fail('not_found', 'Ce rendez-vous n’existe plus (ou tu n’y as pas accès).', 404);
  return data as Row;
}
/** what the customer was told and where the appointment is: a move is « changed » when one of these moved meanwhile */
const placeKey = (j: Row) => JSON.stringify([j.status, j.day, j.block, j.truck_id, j.win_start ?? null, j.win_end ?? null, !!j.win_flex]);

/* ———————————— propose_move ———————————— */

export interface MoveArgs { job_id: string; day: string; block: string | null; at: number | null; truck_id: string | null; win_start: number | null; flex: boolean }
interface MovePreview extends Shown {
  /** the block sent (« Plages d'arrivée »: 'day') */
  block: string;
  before: { day: string; block: string; truck_id: string | null; win_start: number | null; win_end: number | null; win_flex: boolean };
  /** the stops made late, exactly as shown (`late_ok` sends exactly these) */
  late: string[]; over: number; earliest: number | null; refused: string | null;
  ask: CardAsk | null; choices: { choice: string; at?: number }[];
}

/** the stops of the exact move's answer the move makes late, with their words */
function lateOf(answer: Row, names: Map<string, string>, lang: Lang, self: string): { ids: string[]; words: string[]; names: string[] } {
  const stops = Array.isArray(answer.stops) ? (answer.stops as Row[]) : [];
  const late = stops.filter((s) => s.late === true && s.id !== self);
  return {
    ids: late.map((s) => String(s.id)).sort(),
    // the person first, the minutes with a no-break space (ERRATA 70: « Chloé Martin sera en retard de 45 min », never
    // « #8373 Chloé… » nor « 45 » and « min » on two lines); the job's number only for a stop with no name
    words: late.map((s) => {
      const who = names.get(String(s.id)) || `#${s.number ?? ''}`;
      const min = Math.max(0, Number(s.late_min) || 0);
      return lang === 'en' ? `${who} will be ${min}\u00a0min late` : `${who} sera en retard de ${min}\u00a0min`;
    }),
    names: late.map((s) => names.get(String(s.id)) ?? '').filter(Boolean)
  };
}
/** the names of the stops of a day (the late lines say who): the customer's name from his file */
async function stopNames(me: Caller, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const { data, error } = await me.db.from('jobs').select('id, number, customers(first_name, last_name, company)').in('id', ids);
  if (error) throw error;
  return new Map(((data ?? []) as Row[]).map((j) => [String(j.id), nameOf(j.customers)]));
}
/** the exact move's place in its route after the move, as a planner's row (window mode: `block` 'day'): the moved stop's
    vehicle that day, its other stops in their new order and the moved one as « new » (src/domain/moment/serverPlace.ts
    NEW_IN_ROUTE), its rank; null when move_preview did not place it (ERRATA 60: the card's map put it beside the route,
    with no number) */
export function orderRow(stops: readonly Row[], jobId: string, day: string): CardRow | null {
  const moved = stops.find((t) => t.id === jobId);
  const truck = typeof moved?.truck_id === 'string' ? moved.truck_id : null;
  if (!moved || !truck || typeof moved.order_after !== 'number') return null;
  const route = stops.filter((t) => String(t.day).slice(0, 10) === day && t.truck_id === truck && typeof t.order_after === 'number')
    .sort((x, y) => Number(x.order_after) - Number(y.order_after)).map((t) => (t.id === jobId ? 'new' : String(t.id)));
  const rank = route.indexOf('new') + 1;
  return rank > 0 ? { block: 'day', truck, rank, route, stops: route.length - 1 } : null;
}

/** a refusal's details as the move gives them (arrive_late: the earliest minute) */
function earliestOf(e: unknown): number | null {
  const raw = (e as { details?: unknown } | null)?.details;
  try {
    const d = typeof raw === 'string' && raw.trim().startsWith('{') ? JSON.parse(raw) : raw;
    const n = (d as Row | null)?.earliest;
    return typeof n === 'number' && Number.isFinite(n) ? n : null;
  } catch { return null; }
}

async function movePreview(a: MoveArgs, x: { me: Caller; lang: Lang }): Promise<{ preview: MovePreview; basis: unknown }> {
  const j = await jobOf(x.me, a.job_id);
  if (j.status !== 'booked') fail('not_booked', 'Ce rendez-vous n’est plus à venir.');
  const s = await settings();
  const blocks = blocksOf(s.booking);
  const windows = s.booking?.windows_on === true;
  const block = windows ? 'day' : (a.block ?? j.block);
  const before = { day: j.day, block: j.block, truck_id: j.truck_id ?? null, win_start: j.win_start ?? null, win_end: j.win_end ?? null, win_flex: !!j.win_flex };
  const who = nameOf(j.customers);
  const warnings: CardWarning[] = [];
  let late: string[] = [], over = 0, earliest: number | null = null, refused: string | null = null, eta: number | null = null;
  let lateNames: string[] = [];
  // the exact move's order after the move (ERRATA 60): the map draws the moved stop ON its route with its number
  let row: CardRow | null = null, onTruck: string | null = null;
  if (a.at != null) {
    try {
      const { data, error } = await x.me.db.rpc('move_preview', { p_job: a.job_id, p_day: a.day, p_truck: a.truck_id, p_at: a.at });
      if (error) throw error;
      const r = (data ?? {}) as Row;
      const stops = Array.isArray(r.stops) ? (r.stops as Row[]) : [];
      const lw = lateOf(r, await stopNames(x.me, stops.map((t) => String(t.id))), x.lang, a.job_id);
      late = lw.ids; lateNames = lw.names; for (const w of lw.words) warnings.push(amber(w));
      over = Math.max(0, Number(r.over_hours) || 0);
      if (over) warnings.push(amber(x.lang === 'en' ? `The day goes ${over} min past the vehicle’s hours` : `La journée dépasse les heures du véhicule de ${over} min`));
      eta = Number(stops.find((t) => t.id === a.job_id)?.eta_after ?? a.at);
      if (typeof r.refused === 'string') refused = r.refused;
      row = orderRow(stops, a.job_id, a.day);
      onTruck = row?.truck ?? null;
    } catch (e) {
      const code = refusalOf(e);
      if (!code) throw e;
      refused = code;
      if (code === 'arrive_late') earliest = earliestOf(e);
    }
  } else {
    const { data, error } = await x.me.db.rpc('move_preview', { p_truck: a.truck_id ?? j.truck_id, p_day: a.day, p_block: block, p_jobs: [a.job_id] });
    if (error) {
      const code = refusalOf(error);
      if (!code) throw error;
      refused = code;
    } else {
      const r = (data ?? {}) as Row;
      if (Array.isArray(r.refused) && r.refused.includes(a.job_id)) refused = String(r.refused_why?.[a.job_id] ?? 'block_full');
      const at = r.eta?.[a.job_id];
      eta = typeof at === 'number' ? at : null;
    }
  }
  if (refused === 'arrive_late') {
    warnings.push(red(earliest != null
      ? (x.lang === 'en' ? `The vehicle cannot be there before ${clock(earliest, x.lang)}` : `Le véhicule ne peut pas être là avant ${clock(earliest, x.lang)}`)
      : (x.lang === 'en' ? 'The vehicle cannot be there at that time' : 'Le véhicule ne peut pas être là à cette heure')));
  } else if (refused) warnings.push(red(x.lang === 'en' ? `Refused: ${refused}` : `Refusé : ${refused}`));
  const after = a.at != null
    ? `${shortDay(a.day, x.lang)} · ${clock(a.at, x.lang)}`
    : whenWords({ day: a.day, block, win_start: a.win_start, win_end: a.win_start != null ? a.win_start + 240 : null, win_flex: a.flex }, blocks, x.lang);
  const lat = j.lat ?? j.customers?.lat, lng = j.lng ?? j.customers?.lng;
  const preview: MovePreview = {
    title: x.lang === 'en' ? `Move ${who}’s appointment` : `Déplacer le rendez-vous de ${who}`,
    lines: [line(x.lang === 'en' ? `Appointment #${j.number}` : `Rendez-vous #${j.number}`, whenWords(before, blocks, x.lang), after)],
    warnings, block, before, late, over, earliest, refused,
    ask: typeof lat === 'number' && typeof lng === 'number'
      ? { day: a.day, block, truckId: onTruck ?? a.truck_id ?? j.truck_id ?? null, lat, lng, when: after, eta, exact: a.at != null, exclude: a.job_id, ...(row ? { row } : {}) }
      : null,
    choices: [...(late.length ? [{ choice: 'late_ok' }] : []), ...(earliest != null ? [{ choice: 'earliest', at: earliest }] : [])],
    // the names glued into the title and the late lines reach Meta as names (ERRATA 65)
    said: { names: [who, ...lateNames].filter(Boolean), own: [`#${j.number}`] } satisfies Said
  };
  return { preview, basis: { place: placeKey(j), late, over: over > 0 } };
}

export const MOVE: KindDef<MoveArgs, MovePreview> = defineKind<MoveArgs, MovePreview>({
  kind: 'move',
  preview: movePreview,
  async basis(p, x) {
    const j = await jobOf(x.me, p.args.job_id);
    const b = (p.basis ?? {}) as { place?: string; late?: string[]; over?: boolean };
    if (placeKey(j) !== b.place) return x.lang === 'en' ? 'The appointment was changed meanwhile.' : 'Le rendez-vous a été changé entre-temps.';
    if (p.args.at == null) return null;
    const now = (await movePreview(p.args, x)).preview;
    if (JSON.stringify(now.late) !== JSON.stringify(b.late ?? []) || (now.over > 0) !== !!b.over) {
      return x.lang === 'en' ? 'Who would be late changed.' : 'Qui serait en retard a changé.';
    }
    return null;
  },
  steps: (p, x) => [{ name: 'move', run: async (op) => {
    const a = p.args, v = p.preview;
    const at = x.choice === 'earliest' ? v.earliest : a.at;
    const exact = at != null ? { at, late_ok: x.choice === 'late_ok' ? v.late : [] } : null;
    const r = await rpcStep(x.db, 'move_job', {
      p_op: op, p_job: a.job_id, p_day: a.day, p_block: v.block, p_truck: a.truck_id,
      p_win_start: exact ? null : a.win_start, p_win_flex: exact ? false : a.flex, p_exact: exact
    });
    if (!r.ok) return r;
    return { ok: true, rows: (r.data.rows ?? {}) as Record<string, Row[]>, ...(r.data.tell === true ? { ask_text: a.job_id } : {}) };
  } }],
  undo: (p) => {
    const b = p.preview.before;
    return { kind: 'move', args: { job_id: p.args.job_id, day: b.day, block: b.block, at: null, truck_id: b.truck_id, win_start: b.win_flex ? null : b.win_start, flex: b.win_flex } };
  },
  never_tainted: false,
  may: gateFor('propose_move'),
  card: (p) => actionCard(p, { title: p.preview.title, lines: p.preview.lines, warnings: p.preview.warnings, ask: p.preview.ask })
});

export const proposeMove: Tool = {
  name: 'propose_move', pack: ['changer'],
  description: 'Propose de déplacer UN rendez-vous (job_id) à un jour (day), un bloc (block : am, pm, eve) ou une plage (win_start, minutes), ou à une heure exacte (at, minutes du jour), sur un véhicule (truck_id) ou celui que l’app choisit. Montre une carte avec qui serait en retard.',
  params: { type: 'object', required: ['job_id', 'day'], properties: {
    job_id: { type: 'string' }, day: { type: 'string' }, block: { type: 'string' }, at: { type: 'integer' }, win_start: { type: 'integer' },
    flex: { type: 'boolean' }, truck_id: { type: 'string' } } },
  offered: () => true,
  status: (_a, lang) => (lang === 'en' ? 'Preparing the change…' : 'Je prépare le changement…'),
  async run(ctx, args) {
    const at = args.at == null ? null : int(args.at);
    const ws = args.win_start == null ? null : int(args.win_start);
    if (!isUuid(args.job_id) || !isDay(args.day) || (args.at != null && (at == null || at < 0 || at > 1439))
      || (args.win_start != null && (ws == null || ws < 0 || ws > 1439)) || (args.truck_id != null && !isUuid(args.truck_id))) {
      return badArgs('Arguments : job_id, day (YYYY-MM-DD), et block (am | pm | eve) ou win_start / at (minutes du jour), truck_id.');
    }
    const j = await ctx.me.db.from('jobs').select('id, customer_id').eq('id', args.job_id).maybeSingle();
    if (j.error) throw j.error;
    if (!j.data) return refuse('not_found', 'Ce rendez-vous n’existe pas, ou la personne n’y a pas accès.');
    const a: MoveArgs = { job_id: String(args.job_id), day: String(args.day), block: str(args.block, 8), at, truck_id: isUuid(args.truck_id) ? String(args.truck_id) : null, win_start: ws, flex: args.flex === true };
    return propose(ctx, MOVE, a, { job_id: a.job_id, customer_id: j.data.customer_id ?? undefined });
  }
};

/* ———————————— a day's order: propose_moves, propose_day_order ———————————— */

/** p_was of one stop: [truck, block, stop_order, win_start, win_end, arrive_at, status] (src/domain/jobs/dayOrder.ts wasOf) */
type Was = Record<string, unknown[]>;
const LIVE = new Set(['en_route', 'on_site']);
/** the day's stops of those vehicles as the person sees them */
async function dayStops(me: Caller, day: string, trucks: string[] | null): Promise<Row[]> {
  let q = me.db.from('jobs').select('id, number, truck_id, block, stop_order, eta_min, win_start, win_end, arrive_at, status')
    .eq('day', day).is('deleted_at', null).not('truck_id', 'is', null).in('status', ['booked', 'en_route', 'on_site']);
  if (trucks) q = q.in('truck_id', trucks);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Row[];
}
/** the stored order: stop_order, then the planned arrival, then the number */
const byStop = (a: Row, b: Row) => ((a.stop_order ?? 9999) - (b.stop_order ?? 9999)) || ((a.eta_min ?? 9999) - (b.eta_min ?? 9999)) || (a.number - b.number);
export function wasOf(rows: readonly Row[]): Was {
  const out: Was = {};
  for (const j of rows) out[j.id] = [j.truck_id, j.block, j.stop_order ?? null, j.win_start ?? null, j.win_end ?? null, j.arrive_at ?? null, j.status];
  return out;
}
/** `propose_moves`' lists (§7.3): each block of that day, the vehicle that takes them keeps its booked stops in order and
    the moved ones come in by their arrival minute; the other vehicle keeps what is not moved */
export function movesLists(rows: readonly Row[], from: string, to: string, moved: readonly string[]): CardList[] {
  const blocks = [...new Set(rows.filter((r) => r.truck_id === from || r.truck_id === to).map((r) => String(r.block)))].sort();
  const out: CardList[] = [];
  for (const block of blocks) {
    const booked = (t: string) => rows.filter((r) => r.truck_id === t && r.block === block && r.status === 'booked').sort(byStop);
    const going = booked(from).filter((r) => moved.includes(r.id));
    const merged = [...booked(to), ...going].sort((a, b) => ((a.eta_min ?? 9999) - (b.eta_min ?? 9999)) || byStop(a, b));
    out.push({ truck: to, block, jobs: merged.map((r) => r.id) });
    out.push({ truck: from, block, jobs: booked(from).filter((r) => !moved.includes(r.id)).map((r) => r.id) });
  }
  return out;
}

export interface OrderArgs { day: string; lists: CardList[] | null; moved: string[]; was: Was; auto: boolean }
interface OrderPreview { answer: Row; choices: { choice: string }[] }

/** day_order_preview as the person: what « Enregistrer » would do, nothing written */
async function orderPreview(a: OrderArgs, x: { me: Caller }): Promise<{ preview: OrderPreview; basis: unknown }> {
  // ERRATA 107: the preview gives up after 500 ms on a stop's row another write holds (55P03): asked again, as the app does
  const data = await againWhenStopped(async () => {
    const { data, error } = await x.me.db.rpc('day_order_preview', { p_day: a.day, p_lists: a.lists, p_moved: a.moved, p_was: a.was, p_auto: a.auto });
    if (error) throw error;
    return data;
  }, undefined, (e) => stoppedByDb(e) || lockBusy(e));
  const r = (data ?? {}) as Row;
  const acc = (r.accept ?? {}) as Record<string, Record<string, unknown>>;
  // a stop late, early, over the hours, a new window or a pin that goes: « Enregistrer quand même » (the app's needsConfirm:
  // a flexible stop given its window is no warning, nor a « new » window equal to the one it has)
  const stops = (Array.isArray(r.stops) ? r.stops : []) as Row[];
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const newWin = Object.keys(acc.windows ?? {}).some((id) => { const s = stops.find((x) => x.id === id); return !s || !same(s.win, s.new_win); });
  const warn = newWin || ['late', 'early', 'over', 'pins'].some((k) => acc[k] && Object.keys(acc[k]).length > 0);
  return { preview: { answer: r, choices: warn ? [{ choice: 'late_ok' }] : [] }, basis: { basis_ok: r.basis_ok !== false } };
}
function orderKind(kind: 'moves' | 'day_order'): KindDef<OrderArgs, OrderPreview> {
  return {
    kind,
    preview: orderPreview,
    async basis(p, x) {
      const now = (await orderPreview(p.args, x)).preview.answer;
      return now.basis_ok === false ? (x.lang === 'en' ? 'The day was changed meanwhile.' : 'La journée a été changée entre-temps.') : null;
    },
    steps: (p, x) => [{ name: 'order', run: async (op) => {
      const a = p.args, ans = p.preview.answer;
      // the lists the preview answered (with « Laisser l'app choisir »: the planner's); its accept, untouched, only when
      // the preview warned nothing or the person tapped « Enregistrer quand même » (review-server F2): a plain
      // « Enregistrer » on a warned day sends {} and day_order_save refuses the outcome, as the app's sheet never saves
      // such a verdict without the second tap
      const accept = !p.preview.choices.length || x.choice === 'late_ok' ? ans.accept ?? {} : {};
      const r = await rpcStep(x.db, 'day_order_save', { p_op: op, p_day: a.day, p_lists: a.auto ? ans.lists : a.lists, p_moved: a.moved, p_was: a.was, p_auto: a.auto, p_accept: accept });
      if (!r.ok) return r;
      return { ok: true, rows: (r.data.rows ?? {}) as Record<string, Row[]> };
    } }],
    undo: null,
    never_tainted: true,
    may: gateFor(kind === 'moves' ? 'propose_moves' : 'propose_day_order'),
    card: (p): OrderCard => ({ ...baseOf(p), type: 'order', day: p.args.day, was: p.args.was, lists: p.args.lists ?? (p.preview.answer?.lists ?? []),
      moved: p.args.moved, auto: p.args.auto, preview: p.preview.answer }),
    // after « Enregistrer »: ONE card « Envoyer les heures aux clients de ce jour », never sent by itself (§8.5)
    follow: (p) => ({ kind: 'day_texts', args: { day: p.args.day } })
  };
}
export const MOVES = defineKind(orderKind('moves'));
export const DAY_ORDER = defineKind(orderKind('day_order'));

export const proposeMoves: Tool = {
  name: 'propose_moves', pack: ['changer'],
  description: 'Propose de mettre les arrêts d’un véhicule (from_truck) d’un jour (day) dans un autre véhicule (to_truck) : tous ses rendez-vous à venir, ou ceux de job_ids. UNE carte « Avant / Après ».',
  params: { type: 'object', required: ['day', 'from_truck', 'to_truck'], properties: {
    day: { type: 'string' }, from_truck: { type: 'string' }, to_truck: { type: 'string' }, job_ids: { type: 'array', items: { type: 'string' } } } },
  offered: () => true,
  async run(ctx, args) {
    const ids = args.job_ids == null ? null : Array.isArray(args.job_ids) && args.job_ids.every(isUuid) ? (args.job_ids as string[]) : undefined;
    if (!isDay(args.day) || !isUuid(args.from_truck) || !isUuid(args.to_truck) || args.from_truck === args.to_truck || ids === undefined) {
      return badArgs('Arguments : day (YYYY-MM-DD), from_truck et to_truck (deux véhicules différents), job_ids (facultatif).');
    }
    const day = String(args.day), from = String(args.from_truck), to = String(args.to_truck);
    const rows = await dayStops(ctx.me, day, [from, to]);
    const moved = rows.filter((r) => r.truck_id === from && r.status === 'booked' && (!ids || ids.includes(r.id))).map((r) => String(r.id));
    if (!moved.length) return refuse('nothing', 'Ce véhicule n’a aucun rendez-vous à venir à déplacer ce jour-là.');
    const a: OrderArgs = { day, lists: movesLists(rows, from, to, moved), moved, was: wasOf(rows), auto: false };
    return propose(ctx, MOVES, a, { day });
  }
};

export const proposeDayOrder: Tool = {
  name: 'propose_day_order', pack: ['changer'],
  description: 'Propose de remettre un jour (day) dans l’ordre que l’app choisit pour chaque véhicule (« Laisser l’app choisir »). Une carte « Avant / Après ».',
  params: { type: 'object', required: ['day'], properties: { day: { type: 'string' } } },
  offered: () => true,
  async run(ctx, args) {
    if (!isDay(args.day)) return badArgs('Argument : day (YYYY-MM-DD).');
    const day = String(args.day);
    const rows = await dayStops(ctx.me, day, null);
    if (!rows.some((r) => !LIVE.has(r.status))) return refuse('nothing', 'Aucun rendez-vous à venir à remettre en ordre ce jour-là.');
    const a: OrderArgs = { day, lists: null, moved: [], was: wasOf(rows), auto: true };
    return propose(ctx, DAY_ORDER, a, { day });
  }
};
