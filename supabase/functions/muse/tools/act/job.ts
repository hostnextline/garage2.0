// An appointment changed with Muse (contract §7.3): cancelled (`propose_cancel`: job_step, the customer NOT texted),
// fixed (`propose_job_change`: its words and options, its length, its customer, an address for this appointment only),
// its work (`propose_work`: lines added at their list price — an extra the customer must accept when a mechanic adds it
// on site —, taken off, priced as the person typed it, the day made longer), and a walk-in (`propose_walk_in`).
// Owner: E3.
import type { Caller } from '../../../_shared/db.ts';
import { fail } from '../../../_shared/http.ts';
import type { Tool } from '../registry.ts';
import type { CardLine, CardPlace, CardWarning } from '../../cards.ts';
import { appointmentWords, comingJob, defineKind, fileComing, jobComing, twoWords, opOf, propose, type KindDef, type Proposal, type Step, type StepOutcome } from '../../actions.ts';
import { minutesOf, serviceAsks, servicesOf, type ServiceLine } from '../book/moments.ts';
import { itemsOf } from './booking.ts';
import { actionCard, actor, againOnDeadlock, amber, editsItems, gateFor, insertOnce, line, mine, money, office, ownCar, red, rpcStep, saidNames, saidOfJob, typedPrice, updateOnce, type Shown } from './common.ts';
import { badArgs, refuse, isUuid, str, int, can, seesPrices, nameOf, carOf } from '../read/common.ts';

type Row = Record<string, any>;
const JOB_COLS = 'id, number, customer_id, vehicle_id, day, block, truck_id, status, problem, notes, card_on_file, duration_min, address, unit, postal_code, lat, lng, created_by, updated_at, customers(first_name, last_name, company)';

/** the job as the person sees it (RLS); gone → refused */
export async function jobOf(me: Caller, id: string): Promise<Row> {
  const { data, error } = await me.db.from('jobs').select(JOB_COLS).eq('id', id).is('deleted_at', null).maybeSingle();
  if (error) throw error;
  if (!data) fail('not_found', 'Ce rendez-vous n’existe plus (ou tu n’y as pas accès).', 404);
  return data as Row;
}
const jobTitle = (j: Row) => `#${j.number} · ${nameOf(j.customers)}`;
/** the first name an appointment's words name (its customer's) */
const firstOfJob = (j: Row): string => String(j.customers?.first_name || j.customers?.company || '').trim();
/** the job named by the tool (its customer for the target), or the model's refusal */
async function named(me: Caller, id: unknown): Promise<Row | null> {
  if (!isUuid(id)) return null;
  const { data, error } = await me.db.from('jobs').select('id, customer_id, status, truck_id, created_by').eq('id', id).is('deleted_at', null).maybeSingle();
  if (error) throw error;
  return (data as Row | null) ?? null;
}
const NOT_FOUND = refuse('not_found', 'Ce rendez-vous n’existe pas, ou la personne n’y a pas accès.');

/* ———————————— propose_cancel ———————————— */

export interface CancelArgs { job_id: string; reason: string | null; no_show: boolean; reopen: boolean }
export const CANCEL = defineKind<CancelArgs, Shown & { status: string }>({
  kind: 'cancel',
  async preview(a, x) {
    const j = await jobOf(x.me, a.job_id);
    const fr = x.lang !== 'en';
    const after = a.reopen ? (fr ? 'Remis à venir' : 'Back to booked') : a.no_show ? (fr ? 'Absent' : 'No-show') : (fr ? 'Annulé' : 'Cancelled');
    // « Remettre comme avant » of a cancel: the customer booked again meanwhile → the job never comes back (ERRATA 78, the
    // same class: two appointments for one customer)
    const again = a.reopen ? await comingJob(j.customer_id ?? null, j.vehicle_id ?? null, j.id) : null;
    return { preview: {
      title: a.reopen ? (fr ? `Remettre le rendez-vous ${jobTitle(j)}` : `Put back appointment ${jobTitle(j)}`)
        : (fr ? `Annuler le rendez-vous ${jobTitle(j)}` : `Cancel appointment ${jobTitle(j)}`),
      lines: [line(fr ? 'Rendez-vous' : 'Appointment', j.status, after), ...(a.reason ? [line(fr ? 'Raison' : 'Reason', null, a.reason)] : [])],
      warnings: a.reopen ? (again ? [red(appointmentWords(again, firstOfJob(j), x.lang === 'en' ? 'en' : 'fr'))] : []) : [amber(fr ? 'Le client ne sera pas texté.' : 'The customer will not be texted.')],
      status: j.status, said: saidOfJob(j)
    }, basis: { status: j.status } };
  },
  async basis(p, x) {
    const j = await jobOf(x.me, p.args.job_id);
    return j.status !== (p.basis as Row)?.status ? (x.lang === 'en' ? 'The appointment changed meanwhile.' : 'Le rendez-vous a changé entre-temps.') : null;
  },
  steps: (p, x) => [{ name: p.args.reopen ? 'reopen' : 'cancel', run: async (op) => {
    const a = p.args;
    const said = async (): Promise<StepOutcome | null> => {
      const j = await jobOf(x.me, a.job_id);
      const again = await comingJob(j.customer_id ?? null, j.vehicle_id ?? null, j.id);
      return again ? { ok: false, code: 'has_job', error: appointmentWords(again, firstOfJob(j), x.lang === 'en' ? 'en' : 'fr') } : null;
    };
    if (a.reopen) {
      const again = await said();
      if (again) return again;
    }
    // ERRATA 96: the database checks the reopen once more at its write (muse_job_guard): a booking made meanwhile refuses
    // it (`has_job`), said with the appointment's words
    const r = await rpcStep(x.db, 'job_step', { p_op: op, p_job: a.job_id, p_action: a.reopen ? 'reopen' : a.no_show ? 'no_show' : 'cancel', p_data: a.reason ? { reason: a.reason } : {} });
    if (!r.ok && a.reopen && r.code === 'has_job') return (await said()) ?? r;
    return r.ok ? { ok: true, rows: (r.data.rows ?? {}) as Record<string, Row[]> } : r;
  } }],
  undo: (p) => (p.args.reopen ? null : { kind: 'cancel', args: { job_id: p.args.job_id, reason: null, no_show: false, reopen: true } }),
  never_tainted: true,
  may: gateFor('propose_cancel'),
  card: (p) => actionCard(p, p.preview)
});
export const proposeCancel: Tool = {
  name: 'propose_cancel', pack: ['changer'],
  description: 'Propose d’annuler un rendez-vous (job_id) avec la raison (reason), ou de le marquer absent (no_show). Le client n’est pas texté.',
  params: { type: 'object', required: ['job_id', 'reason'], properties: { job_id: { type: 'string' }, reason: { type: 'string' }, no_show: { type: 'boolean' } } },
  offered: () => true,
  async run(ctx, args) {
    if (!isUuid(args.job_id)) return badArgs('Arguments : job_id, reason, no_show (facultatif).');
    const j = await named(ctx.me, args.job_id);
    if (!j) return NOT_FOUND;
    if (!actor(ctx.me.access, j, ctx.me.id)) return refuse('not_allowed', 'La personne ne peut pas annuler ce rendez-vous.');
    return propose(ctx, CANCEL, { job_id: j.id, reason: str(args.reason, 300), no_show: args.no_show === true, reopen: false }, { job_id: j.id, customer_id: j.customer_id ?? undefined });
  }
};

/* ———————————— propose_job_change ———————————— */

/** the columns of `jobs` a person may change here (jobs_upd), as the screen « Modifier le rendez-vous » does */
const FIELDS = ['problem', 'notes', 'card_on_file'] as const;
export interface JobChangeArgs {
  job_id: string; problem?: string | null; notes?: string | null; card_on_file?: boolean; duration_min?: number;
  customer_id?: string; vehicle_id?: string | null; place?: CardPlace | null;
}
interface JobChangePreview extends Shown { before: Row }
const placeCols = (pl: CardPlace) => ({ address: pl.address, unit: pl.unit, postal_code: pl.postal_code, lat: pl.lat, lng: pl.lng });
/** the update of the shown columns only: what is asked, and the values they had on the card */
function fieldsPatch(a: JobChangeArgs): Row {
  const out: Row = {};
  for (const k of FIELDS) if (a[k] !== undefined) out[k] = a[k];
  if (a.place) Object.assign(out, placeCols(a.place));
  if (a.vehicle_id !== undefined && a.customer_id === undefined) out.vehicle_id = a.vehicle_id;
  return out;
}
export const JOB_CHANGE = defineKind<JobChangeArgs, JobChangePreview>({
  kind: 'job_change',
  async preview(a, x) {
    const j = await jobOf(x.me, a.job_id);
    const fr = x.lang !== 'en';
    const lines: CardLine[] = [];
    const warnings: CardWarning[] = [];
    const yes = (b: boolean) => (b ? (fr ? 'oui' : 'yes') : (fr ? 'non' : 'no'));
    if (a.problem !== undefined) lines.push(line(fr ? 'Problème' : 'Problem', j.problem, a.problem ?? null));
    if (a.notes !== undefined) lines.push(line('Notes', j.notes, a.notes ?? null));
    if (a.card_on_file !== undefined) lines.push(line(fr ? 'Carte au dossier' : 'Card on file', yes(!!j.card_on_file), yes(a.card_on_file)));
    if (a.duration_min !== undefined) lines.push(line(fr ? 'Durée' : 'Length', `${j.duration_min} min`, `${a.duration_min} min`));
    if (a.place !== undefined) lines.push(line(fr ? 'Adresse (ce rendez-vous)' : 'Address (this appointment)', j.address ? (fr ? 'celle du dossier' : 'the file’s') : null, a.place ? a.place.address : null));
    if (a.customer_id) {
      const { data: cu, error } = await x.me.db.from('customers').select('id, first_name, last_name, company').eq('id', a.customer_id).is('deleted_at', null).maybeSingle();
      if (error) throw error;
      if (!cu) fail('not_found', 'Ce client n’existe plus (ou tu n’y as pas accès).', 404);
      lines.push(line(fr ? 'Client' : 'Customer', nameOf(j.customers), nameOf(cu)));
      warnings.push(amber(fr ? 'Le texto de réservation sera à renvoyer, les signatures sont effacées.' : 'The booking text will have to be sent again; the signatures are erased.'));
      // the other customer already has an appointment of that car (or none named): it would be his second (ERRATA 78)
      const has = await comingJob(cu.id, a.vehicle_id ?? null, j.id);
      if (has) warnings.push(red(appointmentWords(has, String(cu.first_name || cu.company || ''), fr ? 'fr' : 'en')));
    } else if (a.vehicle_id !== undefined) {
      // a car of THIS appointment's customer only (review-server F3; job_customer checks its own)
      const v = a.vehicle_id ? await ownCar(x.me, a.vehicle_id, j.customer_id ?? null) : null;
      lines.push(line(fr ? 'Auto' : 'Car', j.vehicle_id ? '…' : null, v ? carOf(v) : null));
      // ERRATA 101 (b): that car already has another coming appointment of this customer: the car will then have two (said
      // with their days; a person may still confirm)
      if (v && j.customer_id && v.id !== j.vehicle_id) {
        const other = await fileComing(j.customer_id, { vehicle: v.id, except: j.id });
        const mine = other ? await jobComing(j.id) : null;
        if (other && mine) warnings.push(amber(twoWords('car', [{ when: mine }, { when: other }], fr ? 'fr' : 'en')));
      }
    }
    if (!lines.length) fail('bad_args', 'Rien à changer.');
    const before: Row = { customer_id: j.customer_id, vehicle_id: j.vehicle_id, duration_min: j.duration_min, place: null };
    for (const k of FIELDS) before[k] = j[k];
    return { preview: { title: fr ? `Modifier le rendez-vous ${jobTitle(j)}` : `Change appointment ${jobTitle(j)}`, lines, warnings, before, said: saidOfJob(j) }, basis: before };
  },
  async basis(p, x) {
    if (p.args.place === null) fail('no_position', 'Choisis l’adresse de ce rendez-vous avant de confirmer.', 400);
    const j = await jobOf(x.me, p.args.job_id);
    const b = p.basis as Row;
    const same = [...FIELDS, 'customer_id', 'vehicle_id', 'duration_min'].every((k) => JSON.stringify(j[k] ?? null) === JSON.stringify(b?.[k] ?? null));
    return same ? null : (x.lang === 'en' ? 'Someone changed this appointment meanwhile.' : 'Quelqu’un a changé ce rendez-vous entre-temps.');
  },
  steps(p, x) {
    const a = p.args;
    const out: Step[] = [];
    const patch = fieldsPatch(a);
    if (Object.keys(patch).length) {
      // ERRATA 100: a new address re-plans the block after the appointment's row: written again once on a deadlock, its
      // basis read again (a booking of that block may have re-planned it meanwhile)
      out.push({ name: 'fields', run: () => againOnDeadlock(async () => {
        // the columns shown, with the basis read just now: a note typed by someone else meanwhile is never overwritten
        const j = await jobOf(x.me, a.job_id);
        const b = p.basis as Row;
        if (FIELDS.some((k) => k in patch && JSON.stringify(j[k] ?? null) !== JSON.stringify(b?.[k] ?? null) && JSON.stringify(j[k] ?? null) !== JSON.stringify(patch[k] ?? null))) {
          return { ok: false, code: 'changed', error: 'Quelqu’un a changé ce rendez-vous entre-temps : redemande à Muse.' };
        }
        const r = await updateOnce(x.db, 'jobs', a.job_id, patch, j.updated_at);
        return r.ok ? { ok: true, rows: { jobs: [r.row] } } : r;
      }) });
    }
    if (a.duration_min !== undefined) {
      out.push({ name: 'duration', run: async (op) => {
        const r = await rpcStep(x.db, 'set_job_duration', { p_op: op, p_job: a.job_id, p_duration: a.duration_min });
        return r.ok ? { ok: true, rows: (r.data.rows ?? {}) as Record<string, Row[]> } : r;
      } });
    }
    if (a.customer_id) {
      out.push({ name: 'customer', run: async (op) => {
        const said = async (): Promise<StepOutcome | null> => {
          const has = await comingJob(a.customer_id!, a.vehicle_id ?? null, a.job_id);
          if (!has) return null;
          const { data: cu } = await x.me.db.from('customers').select('first_name, company').eq('id', a.customer_id!).maybeSingle();
          return { ok: false, code: 'has_job', error: appointmentWords(has, String((cu as Row | null)?.first_name || (cu as Row | null)?.company || ''), x.lang === 'en' ? 'en' : 'fr') };
        };
        const has = await said();
        if (has) return has;
        // ERRATA 96: job_customer checks it once more under the locks (muse_job_guard) before it takes the appointment
        const r = await rpcStep(x.db, 'job_customer', { p_op: op, p_job: a.job_id, p_customer: a.customer_id, p_vehicle: a.vehicle_id ?? null });
        if (!r.ok && r.code === 'has_job') return (await said()) ?? r;
        return r.ok ? { ok: true, rows: (r.data.rows ?? {}) as Record<string, Row[]> } : r;
      } });
    }
    return out;
  },
  undo: (p) => {
    const b = p.preview.before, a = p.args;
    const back: Row = { job_id: a.job_id };
    for (const k of FIELDS) if (a[k] !== undefined) back[k] = b[k];
    if (a.duration_min !== undefined) back.duration_min = b.duration_min;
    if (a.customer_id) { back.customer_id = b.customer_id; back.vehicle_id = b.vehicle_id; }
    else if (a.vehicle_id !== undefined) back.vehicle_id = b.vehicle_id;
    return Object.keys(back).length > 1 ? { kind: 'job_change', args: back } : null;
  },
  never_tainted: false,
  may: gateFor('propose_job_change'),
  // « for this appointment only »: the card's AddressField, « Confirmer » off until an address is picked
  card: (p) => actionCard(p, { ...p.preview, place: p.args.place !== undefined ? { required: true, prefill: null, picked: p.args.place ?? null } : null }),
  async revise(p, patch) {
    if (patch.place === undefined) return p.args;
    const pl = patch.place as CardPlace | null;
    if (pl && (typeof pl.lat !== 'number' || typeof pl.lng !== 'number' || !str(pl.address, 200))) fail('no_position', 'Choisis une adresse de la liste : elle doit être sur la carte.', 400);
    return { ...p.args, place: pl };
  }
});
export const proposeJobChange: Tool = {
  name: 'propose_job_change', pack: ['changer'],
  description: 'Propose de changer un rendez-vous (job_id) : problem, notes, card_on_file, duration_min, le client (customer_id + vehicle_id), l’auto (vehicle_id), ou une adresse pour ce rendez-vous seulement (place: true, choisie sur la carte).',
  params: { type: 'object', required: ['job_id'], properties: {
    job_id: { type: 'string' }, problem: { type: 'string' }, notes: { type: 'string' }, card_on_file: { type: 'boolean' },
    duration_min: { type: 'integer' }, customer_id: { type: 'string' }, vehicle_id: { type: 'string' }, place: { type: 'boolean' } } },
  offered: () => true,
  async run(ctx, args) {
    const dur = args.duration_min == null ? undefined : int(args.duration_min);
    if (!isUuid(args.job_id) || dur === null || (dur != null && (dur < 15 || dur > 720)) || (args.customer_id != null && !isUuid(args.customer_id))
      || (args.vehicle_id != null && !isUuid(args.vehicle_id))) {
      return badArgs('Arguments : job_id, et problem, notes, card_on_file, duration_min (15 à 720), customer_id (+ vehicle_id), vehicle_id, place: true.');
    }
    const j = await named(ctx.me, args.job_id);
    if (!j) return NOT_FOUND;
    const a: JobChangeArgs = { job_id: j.id };
    if (args.problem !== undefined) a.problem = str(args.problem, 1000);
    if (args.notes !== undefined) a.notes = str(args.notes, 2000);
    if (typeof args.card_on_file === 'boolean') a.card_on_file = args.card_on_file;
    if (dur != null) a.duration_min = Math.round(dur / 5) * 5;
    if (isUuid(args.customer_id)) a.customer_id = String(args.customer_id);
    if (isUuid(args.vehicle_id)) a.vehicle_id = String(args.vehicle_id);
    // an address for this appointment only: picked in the card's AddressField (revise), never written by the model
    if (args.place === true) a.place = null;
    return propose(ctx, JOB_CHANGE, a, { job_id: j.id, customer_id: (a.customer_id ?? j.customer_id) ?? undefined });
  }
};

/* ———————————— propose_work ———————————— */

export interface WorkArgs {
  job_id: string; add: ServiceLine[]; remove: string[]; restore: string[]; price: { item_id: string; unit_cents: number }[]; longer: boolean;
}
interface WorkPreview extends Shown {
  /** the lines added are an extra the customer must accept (added on site by someone who is not the office) */
  extra: boolean;
  /** each line taken off: deleted (before the visit, or a proposal) or « Pas fait » (on site) */
  removal: Record<string, 'removed' | 'deleted'>;
  /** the lines as they were (undo) */
  items: Row[];
  /** the length after (« Allonger de {n} min »), or null */
  duration: number | null;
}
/** how a line is taken off (the app's removal(): on site the work stays as « Pas fait »; before, or a proposal, it goes) */
const removalOf = (jobStatus: string, i: Row): 'removed' | 'deleted' => (jobStatus === 'on_site' && i.status !== 'proposed' ? 'removed' : 'deleted');
export const WORK = defineKind<WorkArgs, WorkPreview>({
  kind: 'work',
  async preview(a, x) {
    const j = await jobOf(x.me, a.job_id);
    const { data, error } = await x.me.db.from('job_items').select('id, description, qty, unit_cents, status, duration_min, deleted_at, sort, service_id')
      .eq('job_id', a.job_id).order('sort');
    if (error) throw error;
    const items = (data ?? []) as Row[];
    const live = items.filter((i) => !i.deleted_at);
    const fr = x.lang !== 'en';
    const prices = seesPrices(x.me.access);
    const cents = (c: number | null) => (prices && c != null ? money(c, x.lang) : null);
    const extra = !office(x.me.access) && j.status === 'on_site';
    const lines: CardLine[] = [];
    const warnings: CardWarning[] = [];
    const removal: Record<string, 'removed' | 'deleted'> = {};
    for (const l of a.add) lines.push(line(l.name, null, [`× ${l.qty}`, cents(l.unit_cents)].filter(Boolean).join(' · ')));
    for (const id of a.remove) {
      const i = live.find((r) => r.id === id);
      if (!i) fail('not_found', 'Cette ligne n’est plus sur le rendez-vous.', 404);
      removal[id] = removalOf(j.status, i);
      lines.push(line(i.description, i.description, removal[id] === 'removed' ? (fr ? 'Pas fait' : 'Not done') : null));
    }
    for (const id of a.restore) {
      const i = items.find((r) => r.id === id);
      if (i) lines.push(line(i.description, null, i.description));
    }
    for (const pr of a.price) {
      const i = live.find((r) => r.id === pr.item_id);
      if (!i) fail('not_found', 'Cette ligne n’est plus sur le rendez-vous.', 404);
      lines.push(line(i.description, cents(i.unit_cents), cents(pr.unit_cents)));
    }
    if (extra && a.add.length) warnings.push(amber(fr ? 'Travail en plus : le client doit l’accepter' : 'Extra work: the customer must accept it'));
    // « Allonger » (booked, the person may change the length: owner / office with the booking right or the job's truck)
    const addMin = a.add.reduce((n, l) => n + (l.duration_min ?? 45) * Math.max(1, l.qty), 0);
    const canLonger = j.status === 'booked' && office(x.me.access) && (can(x.me.access, 'book') || mine(x.me.access, j));
    const duration = a.longer && addMin > 0 && canLonger ? Math.min(720, Math.round((j.duration_min + addMin) / 5) * 5) : null;
    if (duration) warnings.push(amber(fr ? `Allonger de ${duration - j.duration_min} min` : `Longer by ${duration - j.duration_min} min`));
    if (!lines.length) fail('bad_args', 'Rien à changer.');
    return { preview: { title: fr ? `Le travail de ${jobTitle(j)}` : `The work of ${jobTitle(j)}`, lines, warnings, extra, removal, items, duration, said: saidOfJob(j) },
      basis: { status: j.status } };
  },
  async basis(p, x) {
    const j = await jobOf(x.me, p.args.job_id);
    return j.status !== (p.basis as Row)?.status ? (x.lang === 'en' ? 'The appointment changed meanwhile.' : 'Le rendez-vous a changé entre-temps.') : null;
  },
  steps(p, x) {
    const a = p.args, v = p.preview;
    const out: Step[] = [];
    const sort0 = v.items.reduce((m, i) => Math.max(m, Number(i.sort) || 0), 0);
    a.add.forEach((l, n) => out.push({ name: `item:${n + 1}`, run: async (op) => {
      const [row] = itemsOf([l]);
      const r = await insertOnce(x.db, 'job_items', { ...row, id: op, job_id: a.job_id, status: v.extra ? 'proposed' : 'planned', sort: sort0 + n + 1 });
      return r.ok ? { ok: true, rows: { job_items: [r.row] } } : r;
    } }));
    for (const id of a.remove) out.push({ name: `remove:${id}`, run: async () => {
      // never a delete: « Pas fait » on site, else the soft delete of the app (errata 4)
      const patch = v.removal[id] === 'removed' ? { status: 'removed' } : { deleted_at: new Date().toISOString() };
      // a second claim finds it already off; a line the database kept (no right to edit it) is refused
      const r = await updateOnce(x.db, 'job_items', id, patch, null, (row) => row.deleted_at != null || row.status === 'removed');
      return r.ok ? { ok: true, rows: { job_items: [r.row] } } : r;
    } });
    for (const id of a.restore) out.push({ name: `restore:${id}`, run: async () => {
      const was = v.items.find((i) => i.id === id);
      const r = await updateOnce(x.db, 'job_items', id, was?.deleted_at ? { deleted_at: null } : { status: 'planned' }, null);
      return r.ok ? { ok: true, rows: { job_items: [r.row] } } : r;
    } });
    for (const pr of a.price) out.push({ name: `price:${pr.item_id}`, run: async (op) => {
      const r = await rpcStep(x.db, 'job_item_price', { p_op: op, p_item: pr.item_id, p_unit_cents: pr.unit_cents });
      return r.ok ? { ok: true, rows: (r.data.rows ?? {}) as Record<string, Row[]> } : r;
    } });
    if (v.duration) out.push({ name: 'longer', run: async (op) => {
      const r = await rpcStep(x.db, 'set_job_duration', { p_op: op, p_job: a.job_id, p_duration: v.duration });
      return r.ok ? { ok: true, rows: (r.data.rows ?? {}) as Record<string, Row[]> } : r;
    } });
    return out;
  },
  undo: (p) => {
    // the lines added: the rows the steps answered that are none of the lines taken off, put back or priced
    const known = new Set([...p.args.remove, ...p.args.restore, ...p.args.price.map((x) => x.item_id)]);
    const rows = ((p.result as Row | null)?.rows?.job_items ?? []) as Row[];
    const added = [...new Set(rows.map((i) => String(i.id)).filter((id) => !known.has(id)))];
    const price = p.args.price.map((pr) => ({ item_id: pr.item_id, unit_cents: Number(p.preview.items.find((i) => i.id === pr.item_id)?.unit_cents ?? 0) }));
    const back: WorkArgs = { job_id: p.args.job_id, add: [], remove: added, restore: p.args.remove, price, longer: false };
    return back.remove.length || back.restore.length || back.price.length ? { kind: 'work', args: back as unknown as Row } : null;
  },
  // a price typed only from the person's own question, never after reading someone else's words (§7.3)
  never_tainted: (a) => a.price.length > 0,
  may: gateFor('propose_work'),
  card: (p) => actionCard(p, p.preview),
  // work added as an extra: « Envoyer au client pour approbation » (§8.5), never sent by itself
  follow: (p) => (p.preview.extra && p.args.add.length ? { kind: 'text', args: { job_id: p.args.job_id, kind: 'extras', message: null } } : null)
});
export const proposeWork: Tool = {
  name: 'propose_work', pack: ['changer'],
  description: 'Propose de changer le travail d’un rendez-vous (job_id) : ajouter des services (add [{ service_id | words, qty }], au prix de la liste), en enlever (remove [item ids]), changer un prix (price [{ item_id, unit_cents }] : seulement un prix que la personne a écrit), longer (allonger la journée, oui par défaut).',
  params: { type: 'object', required: ['job_id'], properties: {
    job_id: { type: 'string' }, add: { type: 'array', items: { type: 'object' } }, remove: { type: 'array', items: { type: 'string' } },
    price: { type: 'array', items: { type: 'object', properties: { item_id: { type: 'string' }, unit_cents: { type: 'integer' } } } }, longer: { type: 'boolean' } } },
  offered: () => true,
  async run(ctx, args) {
    const asks = args.add == null ? [] : serviceAsks(args.add);
    const remove = args.remove == null ? [] : Array.isArray(args.remove) && args.remove.every(isUuid) ? (args.remove as string[]) : null;
    const price = args.price == null ? [] : Array.isArray(args.price) ? (args.price as Row[]).map((x) => ({ item_id: String(x?.item_id ?? ''), unit_cents: int(x?.unit_cents) })) : null;
    if (!isUuid(args.job_id) || !asks || !remove || !price || price.some((x) => !isUuid(x.item_id) || x.unit_cents == null || Math.abs(x.unit_cents!) > 10_000_000)) {
      return badArgs('Arguments : job_id, add [{ service_id | words, qty }], remove [ids des lignes], price [{ item_id, unit_cents }], longer.');
    }
    // a price only as the person typed it in their own question
    const untyped = price.find((x) => !typedPrice(Math.abs(x.unit_cents!), ctx.question.text));
    if (untyped) return refuse('bad_args', 'Ce prix n’a pas été écrit par la personne : demande-lui le prix, ou elle le change dans l’app.');
    const j = await named(ctx.me, args.job_id);
    if (!j) return NOT_FOUND;
    if (!editsItems(ctx.me.access, j, ctx.me.id)) return refuse('not_allowed', 'La personne ne peut pas changer le travail de ce rendez-vous : elle le fait dans l’app, ou quelqu’un qui réserve.');
    const sv = await servicesOf(ctx.me, asks, ctx.lang);
    if (sv.unknown.length) return badArgs(`Service inconnu : ${sv.unknown.join(', ')}. Les services : ${sv.names.join(', ')}.`);
    const a: WorkArgs = { job_id: j.id, add: sv.lines, remove, restore: [], price: price as { item_id: string; unit_cents: number }[], longer: args.longer !== false };
    return propose(ctx, WORK, a, { job_id: j.id, customer_id: j.customer_id ?? undefined });
  }
};

/* ———————————— propose_walk_in ———————————— */

export interface WalkInArgs { customer_id: string; vehicle_id: string | null; services: ServiceLine[]; problem: string | null; notes: string | null }
export const WALK_IN = defineKind<WalkInArgs, Shown>({
  kind: 'walk_in',
  async preview(a, x) {
    const { data: cu, error } = await x.me.db.from('customers').select('id, first_name, last_name, company').eq('id', a.customer_id).is('deleted_at', null).maybeSingle();
    if (error) throw error;
    if (!cu) fail('not_found', 'Ce client n’existe plus (ou tu n’y as pas accès).', 404);
    // a car of THIS customer only (review-server F3: walk_in takes any vehicle_id)
    const car = a.vehicle_id ? carOf(await ownCar(x.me, a.vehicle_id, a.customer_id)) : '';
    const fr = x.lang !== 'en';
    const prices = seesPrices(x.me.access);
    const lines = [
      line(fr ? 'Client' : 'Customer', null, nameOf(cu)), ...(car ? [line(fr ? 'Auto' : 'Car', null, car)] : []),
      ...a.services.map((l) => line(l.name, null, [`× ${l.qty}`, prices && l.unit_cents != null ? money(l.unit_cents, x.lang) : null].filter(Boolean).join(' · ')))
    ];
    // he already has a job today (the same car or none named): a walk-in would be his second (ERRATA 78, the same class)
    const today = await comingJob(cu.id, a.vehicle_id, null, true);
    const warnings = today ? [red(appointmentWords(today, String(cu.first_name || cu.company || ''), fr ? 'fr' : 'en'))] : [];
    return { preview: { title: fr ? `Ouvrir une job sur place pour ${nameOf(cu)}` : `Open a walk-in job for ${nameOf(cu)}`, lines, warnings, said: saidNames(nameOf(cu)) }, basis: null };
  },
  // the car is still this customer's, right before walk_in (which takes any vehicle_id)
  async basis(p, x) { if (p.args.vehicle_id) await ownCar(x.me, p.args.vehicle_id, p.args.customer_id); return null; },
  steps: (p, x) => [{ name: 'job', run: async (op): Promise<StepOutcome> => {
    const a = p.args;
    const id = await opOf(p.id, 'job');
    // never a second job of his today (another card of the same answer, the agenda meanwhile…): the database checks it
    // again right before writing (muse_book_guard)
    const today = await comingJob(a.customer_id, a.vehicle_id, id, true);
    if (today) return { ok: false, code: 'has_job', error: appointmentWords(today, '', x.lang === 'en' ? 'en' : 'fr') };
    const r = await rpcStep(x.db, 'walk_in', { p_op: op, p_items: itemsOf(a.services),
      p_job: { id, customer_id: a.customer_id, vehicle_id: a.vehicle_id, problem: a.problem, notes: a.notes, duration_min: minutesOf(a.services, null) } });
    return r.ok ? { ok: true, rows: (r.data.rows ?? {}) as Record<string, Row[]>, target: { job_id: id } } : r;
  } }],
  undo: (p) => (p.target.job_id ? { kind: 'cancel', args: { job_id: p.target.job_id, reason: 'Remis comme avant avec Muse', no_show: false, reopen: false } } : null),
  never_tainted: false,
  may: gateFor('propose_walk_in'),
  card: (p) => actionCard(p, p.preview)
});
export const proposeWalkIn: Tool = {
  name: 'propose_walk_in', pack: ['reserver'],
  description: 'Propose d’ouvrir une job sur place, maintenant, pour un client au dossier (customer_id), son auto (vehicle_id), les services (services [{ service_id | words, qty }]).',
  params: { type: 'object', required: ['customer_id'], properties: {
    customer_id: { type: 'string' }, vehicle_id: { type: 'string' }, services: { type: 'array', items: { type: 'object' } }, problem: { type: 'string' }, notes: { type: 'string' } } },
  offered: () => true,
  async run(ctx, args) {
    const asks = args.services == null ? [] : serviceAsks(args.services);
    if (!isUuid(args.customer_id) || !asks || (args.vehicle_id != null && !isUuid(args.vehicle_id))) {
      return badArgs('Arguments : customer_id, vehicle_id, services [{ service_id | words, qty }], problem, notes.');
    }
    const sv = await servicesOf(ctx.me, asks, ctx.lang);
    if (sv.unknown.length) return badArgs(`Service inconnu : ${sv.unknown.join(', ')}. Les services : ${sv.names.join(', ')}.`);
    const a: WalkInArgs = { customer_id: String(args.customer_id), vehicle_id: isUuid(args.vehicle_id) ? String(args.vehicle_id) : null, services: sv.lines,
      problem: str(args.problem, 1000), notes: str(args.notes, 2000) };
    return propose(ctx, WALK_IN, a, { customer_id: a.customer_id });
  }
};
