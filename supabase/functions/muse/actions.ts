// Muse's proposals (contract §7.3, §7.5, §8): a `propose_*` tool previews a change as the person and stores it (a
// `muse_actions` row); « Confirmer » is a separate request that claims it, checks its basis again and runs its steps, each
// with its own op (`opOf(proposal, step)`). Each kind says how, once, with `defineKind`; the tool that proposes it and
// the confirm read that one definition. Owner: E3. The actions `confirm`, `pick`, `revise`, `cancel`, `undo`,
// `proposal` arrive in `run` (from handler.ts).
// The kinds are defined by the modules that propose them (tools/act/*, tools/book/moments.ts, E2's admin, E7's chats);
// this file imports none of them (they import it): whoever loads the function loads them (handler.ts → packs.ts).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';
import { adminDb, caller, type Caller } from '../_shared/db.ts';
import { Fail, json, fail, refusalOf } from '../_shared/http.ts';
import type { ActionRun, Body } from './handler.ts';
import type { MuseLang } from './events.ts';
import type { Ctx, ToolResult } from './tools/registry.ts';
import { asPerson, isAdmin, museSettings, roleOn } from './db.ts';
import { mayPropose } from './taint.ts';
import { opOf } from './ops.ts';
import { againWhenStopped } from './again.ts';
import { marked, said, type Said, type SaidPart } from './scrub.ts';
import { clock } from '../_shared/texts.ts';
export type { Said } from './scrub.ts';
import type {
  Card, CardAppointment, CardChoice, CardFields, CardPlace, CardStep, CardTaint, CardTarget, Choice, ConfirmBody, Ended,
  ProposalBase, ProposalKind, ProposalStatus, ReviseBody
} from './cards.ts';

export { opOf };

/** who made a proposal: a person's question, a chat draft, the pilot (§9) */
export type Actor = 'person' | 'draft' | 'pilot';

/** `muse_actions.target` (§14.1): the card's ids, and the server's own — a conversation's `digits`, a change request,
    the STOP cards' `group` (§21.5), `new_customer` = a chat booking that made the file (taint, errata 9), `taint` = the
    line the card quotes (§10.4: the table has only the boolean `tainted`, the quote is kept here), `base` = the app's
    address the question came from (the links of the texts a step sends, when the confirm does not say it) */
export interface Target extends CardTarget { digits?: string; request_id?: string; group?: string; new_customer?: boolean; taint?: CardTaint; base?: string }

/** a step as it ended, kept in `muse_actions.steps` (§8.2.4) */
export interface StepRecord { step: string; op: string; ok: boolean; code: string | null; at: string }

/** a stored proposal: one `muse_actions` row (§14.1) as the engine reads it; `tainted` = the column, with the line the
    card quotes (§10.4: the row keeps it, since a card is drawn again from the row alone) */
export interface Proposal<A = Record<string, unknown>, P = unknown> {
  id: string; question_id: string | null; staff_id: string; actor: Actor; session: string | null;
  kind: ProposalKind; target: Target; args: A; preview: P; basis: unknown; steps: StepRecord[];
  tainted: CardTaint | null; private: boolean; status: ProposalStatus; result: unknown; error: string | null;
  undo_of: string | null; tries: number;
  created_at: string; expires_at: string; claimed_at: string | null; decided_at: string | null;
}

/** what a preview reads with: the person (their rights decide) and their language (the card's lines) */
export interface PreviewCtx { me: Caller; lang: MuseLang }
/** what « Confirmer » gives a kind (§8.2): the person's client WITH Muse's audit headers for this proposal (§9), and what
    the card sent — a choice the preview offered, a place picked, fields typed; `base` = the app's address (the links of
    a text); `at` = when the request came in (a step that loops keeps to the time left) */
export interface ConfirmCtx extends PreviewCtx {
  db: SupabaseClient; choice: Choice | null; place: CardPlace | null; fields: CardFields; base: string | null; at: number;
}

/** what one step did: done (rows for the phone's copy; `text` = the `notify` / `conversation` answer; `next` = one more
    step to run after it, as `day:<n>` while texts are `left`, §7.3; `ask_text` = the job whose customer the app asks
    « Texter … ? » about, §8.5; `target` = the ids it made, kept on the row: the job booked, the customer made), or
    refused with its code (the proposal ends `refused`; the steps before it stay done) */
export type StepOutcome =
  | { ok: true; rows?: Record<string, Record<string, unknown>[]>; text?: Record<string, unknown>; next?: Step; ask_text?: string; target?: Target }
  | { ok: false; code: string; error: string };
/** one step of « Confirmer » (§7.3 « Steps », §7.5): its name and its work, given its op */
export interface Step { name: string; run(op: string): Promise<StepOutcome> }

/** a kind of proposal, said once (§20.1) */
export interface KindDef<A = Record<string, unknown>, P = unknown> {
  kind: ProposalKind;
  /** the ordered steps of « Confirmer » for this proposal; each runs with op = opOf(proposal, name) */
  steps(p: Proposal<A, P>, x: ConfirmCtx): Step[];
  /** the server's preview as the person, nothing written (§7.3 « Preview »), with its basis (what « Confirmer » re-reads) */
  preview(args: A, x: PreviewCtx): Promise<{ preview: P; basis: unknown }>;
  /** re-read as the person at « Confirmer » (§8.2.3): null = unchanged; else the words of what changed (« Ça a changé
      depuis : {quoi} ») and the proposal goes back to `proposed` with a new preview */
  basis(p: Proposal<A, P>, x: PreviewCtx): Promise<string | null>;
  /** « Remettre comme avant » (§7.3 « Undo »): the NEW proposal that puts it back; null = none for this one; the field
      null = the kind has no undo */
  undo: ((p: Proposal<A, P>) => { kind: ProposalKind; args: Record<string, unknown> } | null) | null;
  /** never proposed after customer words (§10.4): always, or a test on the arguments (a phone or `sms_ok`, a typed price) */
  never_tainted: boolean | ((args: A) => boolean);
  /** the card of a stored proposal (§3.4), drawn again from the row alone */
  card(p: Proposal<A, P>): Card;
  /** may this person confirm it NOW (§8.2.1, the tool's gate); absent = the server's own rules decide */
  may?(me: Caller): boolean;
  /** a moment tapped on a `draft` (§7.5.6): still offered → the arguments of the booking; taken → that day's other places */
  pick?(p: Proposal<A, P>, n: number, x: PreviewCtx): Promise<{ args: A } | { taken: P }>;
  /** « revise » (§5.1): the place picked, the words of a text, a summary, new-customer fields → the new arguments */
  revise?(p: Proposal<A, P>, patch: ReviseBody['patch'], x: PreviewCtx): Promise<A>;
  /** the follow-up card after « Fait » (§8.5): « Envoyer les heures aux clients de ce jour », « Envoyer au client pour
      approbation », « Continuer : N restants » */
  follow?(p: Proposal<A, P>, done: Done): { kind: ProposalKind; args: Record<string, unknown> } | null;
  /** « Modifier » (§8.4): what the app's own screen needs beside the arguments — a booking's moment as « Réserver » books
      it (ERRATA 103: in window mode a half-day is the window the card shows) */
  screen?(p: Proposal<A, P>): Promise<Record<string, unknown> | null>;
}
/** what « Confirmer » did, step by step: the rows, the text's answer, the job to ask « Texter … ? » about */
export interface Done {
  rows: Record<string, Record<string, unknown>[]>; text: Record<string, unknown> | null; ask_text: string | null;
  outcomes: Record<string, unknown>[]; target: Target;
}

/** every kind said, whatever its arguments' and preview's types */
const KINDS = new Map<ProposalKind, KindDef<any, any>>();

/** says a kind once; a second definition of the same kind is a mistake in the code */
export function defineKind<A, P>(def: KindDef<A, P>): KindDef<A, P> {
  if (KINDS.has(def.kind)) throw new Error(`muse: the kind ${def.kind} is defined twice`);
  KINDS.set(def.kind, def);
  return def;
}
/** the definition of a stored proposal's kind; null for a kind nobody defined */
export function kindOf(kind: string): KindDef | null {
  return KINDS.get(kind as ProposalKind) ?? null;
}

/** who a proposal is for and where it comes from (§8.1, §10.4, §22.4) */
export interface Owner {
  staff_id: string; actor: Actor;
  /** the question that made it; null = made by code (the STOP card) */
  question_id: string | null;
  session: string | null;
  /** made after words the person did not write (§10.4), and the text the card quotes; null = not tainted */
  tainted: CardTaint | null;
  /** the admin's own (a private question, a setting, a request): only he reads it */
  private: boolean;
}
/** a proposal to store: `status` draft = moments (30 min), proposed (15 min; say `ttl_s` for a chat's 24 h, the STOP
    card's 7 days), shadow = what the pilot would have done; `id` = a fixed id when a second try must find the same row */
export interface NewProposal<A, P> {
  kind: ProposalKind; args: A; preview: P; basis: unknown; target: Target;
  status?: 'draft' | 'proposed' | 'shadow'; ttl_s?: number; id?: string; undo_of?: string;
}

/* ———————————— the rows ———————————— */

/** a moments draft lives 30 min, a proposal 15 (§8.1) */
const TTL_S: Record<'draft' | 'proposed' | 'shadow', number> = { draft: 1800, proposed: 900, shadow: 900 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const later = (s: number) => new Date(Date.now() + s * 1000).toISOString();

/** a `muse_actions` row as the engine reads it */
export function proposalOf<A = Record<string, unknown>, P = unknown>(row: Record<string, any>): Proposal<A, P> {
  const target = (row.target ?? {}) as Target;
  return {
    id: row.id, question_id: row.question_id ?? null, staff_id: row.staff_id, actor: row.actor, session: row.session ?? null,
    kind: row.kind, target, args: row.args as A, preview: row.preview as P, basis: row.basis ?? null,
    steps: Array.isArray(row.steps) ? row.steps : [],
    tainted: row.tainted ? (target.taint ?? { via: 'read', quote: null }) : null,
    private: !!row.private, status: row.status, result: row.result ?? null, error: row.error ?? null,
    undo_of: row.undo_of ?? null, tries: row.tries ?? 0,
    created_at: row.created_at, expires_at: row.expires_at, claimed_at: row.claimed_at ?? null, decided_at: row.decided_at ?? null
  };
}

/** writes the `muse_actions` row (adminDb: Muse's own table) and answers it; a fixed id already there answers that row */
export async function storeProposal<A, P>(owner: Owner, p: NewProposal<A, P>): Promise<Proposal<A, P>> {
  const status = p.status ?? 'proposed';
  const id = p.id ?? crypto.randomUUID();
  const target: Target = { ...p.target, ...(owner.tainted ? { taint: owner.tainted } : {}) };
  const row = {
    id, question_id: owner.question_id, staff_id: owner.staff_id, actor: owner.actor, session: owner.session, kind: p.kind,
    target, args: p.args, preview: p.preview ?? null, basis: p.basis ?? null, tainted: !!owner.tainted, private: owner.private,
    status, undo_of: p.undo_of ?? null, expires_at: later(p.ttl_s ?? TTL_S[status])
  };
  const db = adminDb();
  const { error } = await db.from('muse_actions').upsert(row, { onConflict: 'id', ignoreDuplicates: true });
  if (error) throw error;
  const got = await loadProposal<A, P>(id);
  if (!got) throw new Error('muse: a proposal just stored cannot be read');
  return got;
}
export async function loadProposal<A = Record<string, unknown>, P = unknown>(id: string): Promise<Proposal<A, P> | null> {
  const { data, error } = await adminDb().from('muse_actions').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? proposalOf<A, P>(data as Record<string, any>) : null;
}
/** a change of the row (Muse's own table) */
async function saveRow(id: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await adminDb().from('muse_actions').update(patch).eq('id', id);
  if (error) throw error;
}
/** past its time and never confirmed: `expired` (draft / proposed only; the others keep their state) */
export const isExpired = (p: Pick<Proposal, 'status' | 'expires_at'>, now = Date.now()): boolean =>
  (p.status === 'draft' || p.status === 'proposed') && Date.parse(p.expires_at) <= now;

/* ———————————— the card every confirmable proposal shares ———————————— */

/** where « Ouvrir » goes after « Fait » (the app's own addresses, src/app/routes.ts) */
export function hrefOf(t: CardTarget): string | null {
  if (t.job_id) return `#/job/${t.job_id}`;
  if (t.invoice_id) return `#/invoice/${t.invoice_id}`;
  if (t.customer_id) return `#/customer/${t.customer_id}`;
  if (t.day) return `#/agenda/${t.day}?view=day`;
  return null;
}
/** the ids of the target the app may see (never the server's own: digits, group, taint, base) */
export function cardTarget(t: Target): CardTarget {
  const out: CardTarget = {};
  for (const k of ['job_id', 'customer_id', 'vehicle_id', 'invoice_id', 'day'] as const) if (t[k]) out[k] = t[k];
  return out;
}
/** what a preview of this engine's kinds may offer besides « Confirmer » (§3.4): its `choices` */
function choicesOf(preview: unknown): CardChoice[] {
  const c = (preview as { choices?: unknown } | null)?.choices;
  return Array.isArray(c) ? (c as CardChoice[]) : [];
}
/** the part of a card every confirmable proposal shares, from its row alone */
export function baseOf(p: Proposal<any, any>): ProposalBase {
  const def = kindOf(p.kind);
  const r = (p.result ?? {}) as { changed?: string; error?: string };
  const status: ProposalStatus = isExpired(p) ? 'expired' : p.status;
  return {
    id: p.id, kind: p.kind, status, expires_at: p.expires_at, target: cardTarget(p.target), tainted: p.tainted,
    choices: choicesOf(p.preview),
    changed: status === 'proposed' && typeof r.changed === 'string' ? r.changed : null,
    refused: status === 'refused' ? { code: p.error ?? 'server', error: typeof r.error === 'string' ? r.error : '' } : null,
    steps: p.steps.map((s): CardStep => ({ step: s.step, ok: s.ok, code: s.code })),
    done: status === 'done' ? { href: hrefOf(p.target), undo: !!def?.undo && !!def.undo(p) } : null,
    // ERRATA 72 (d), 78, 79: why a card no longer waits when a newer card or a booking ended it — « Remplacée par une
    // carte plus récente » (`replaced`), « Ce client vient d’être réservé par une autre carte » or, with the booking card's
    // appointment, « … a déjà été réservé (…) après cette carte » (`booked`), « … par l’autre carte » (`sibling`);
    // ERRATA 97: « Continué dans l'app » (`continued`: « Modifier » gave it to the booking screen), wherever it is drawn again
    ended: status === 'cancelled' && ENDED.includes(p.error as Ended) ? p.error as Ended : null,
    // ERRATA 102: when the card was made (an ended card's map is the day as it was then)
    made_at: p.created_at
  };
}
const ENDED: readonly Ended[] = ['replaced', 'booked', 'sibling', 'continued'];
/** the card of a stored proposal (its kind draws it) */
export function cardOf(p: Proposal<any, any>): Card {
  const def = kindOf(p.kind);
  if (!def) throw new Error(`muse: no kind ${p.kind}`);
  return def.card(p);
}

/* ———————————— the real appointments (ERRATA 78) ———————————— */

/** what `muse_book_check` / `muse_book_seen` (the migration) answer: the customer's appointment that counts for a booking
    card, from the jobs table (any source), the very rule `muse_claim` applies under its lock */
interface Seen {
  job_id: string; day: string; block: string | null; win_start: number | null; win_end: number | null; flex: boolean;
  from: number | null; to: number | null; car: CardAppointment['car']; after: boolean; blocks: boolean; ended?: boolean;
}
/** the appointment of a booking card as the card says it: kept in `result.appointment` (by the claim, by a booking that
    ended the card, or attached by `withJobs` to a card still waiting) */
export function appointmentOf(p: Pick<Proposal, 'result'>): CardAppointment | null {
  const a = ((p.result ?? null) as { appointment?: Seen | null } | null)?.appointment ?? null;
  if (!a || typeof a.day !== 'string') return null;
  const car = a.car && typeof a.car === 'object' ? { year: a.car.year ?? null, make: String(a.car.make ?? ''), model: String(a.car.model ?? '') } : null;
  return { day: a.day.slice(0, 10), from: a.from ?? null, to: a.to ?? null, car, after: a.after === true, blocks: a.blocks === true };
}
/** a booking card read against the real appointments (ERRATA 78 b, c): a card still waiting asks `muse_book_check` — a
    job of its customer made after it (the same car or none named) ENDS it (`cancelled` / `booked`, written once: every
    later read, lastMoments and the claim agree) and the row is read again; otherwise the customer's coming appointment, if
    any, rides along (`result.appointment`, in memory only) so the card says it. Every other card: as it is.
    ERRATA 84 (a): a job made after the card (`after`) always reloads the row, whoever ended it — two reads at the same
    instant: the first one's UPDATE ends the row, the second finds nothing left to update (`ended` false), and its
    in-memory `proposed` row must never go back drawn live */
export async function withJobs<P extends Proposal<any, any>>(p: P): Promise<P> {
  if (!BOOKINGS.includes(p.kind) || !(p.status === 'draft' || p.status === 'proposed') || isExpired(p)) return p;
  const { data, error } = await adminDb().rpc('muse_book_check', { p_id: p.id });
  if (error) throw error;
  const seen = (data ?? null) as Seen | null;
  if (seen?.ended || seen?.after) return ((await loadProposal(p.id)) ?? p) as P;
  const kept = (p.result ?? {}) as Record<string, unknown>;
  return { ...p, result: { ...kept, appointment: seen } } as P;
}
/** « jeu. 17 déc., 8 h – 12 h » (an appointment as the server's words say it) */
export function whenOf(a: CardAppointment, lang: MuseLang): string {
  const day = new Intl.DateTimeFormat(lang === 'en' ? 'en-CA' : 'fr-CA', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(`${a.day}T12:00:00Z`));
  const hours = a.from != null && a.to != null ? `${clock(a.from, lang)} – ${clock(a.to, lang)}` : lang === 'en' ? 'during the day' : 'dans la journée';
  return `${day}, ${hours}`;
}
/** a car's words: « 2012 Ford Focus » */
const carWords = (c: NonNullable<CardAppointment['car']>): string => [c.year, c.make, c.model].filter(Boolean).join(' ');
/** the server's words of a booking card's appointment (ERRATA 78): the refusal of the claim and what the model reads */
export function appointmentWords(a: CardAppointment, first: string, lang: MuseLang): string {
  const when = whenOf(a, lang);
  const who = first.trim();
  if (a.after) return lang === 'en' ? `This customer was already booked (${when}) after this card.` : `Ce client a déjà été réservé (${when}) après cette carte.`;
  const car = !a.blocks && a.car ? ` (${carWords(a.car)})` : '';
  if (lang === 'en') return `${who || 'This customer'} already has an appointment ${when}${car}.`.replace(/\.\.$/, '.');
  return `${who || 'Ce client'} a déjà un rendez-vous ${when}${car}.`;
}
/** ERRATA 78, the same class elsewhere: the coming appointment of a customer that another change would double (a walk-in:
    only today's; the job a cancel's « Remettre comme avant » brings back; a job put in another customer's name), the same
    car or none named (`muse_coming_job`, the migration); null = none */
export async function comingJob(customer: string | null, vehicle: string | null, except: string | null, today = false): Promise<CardAppointment | null> {
  if (!customer) return null;
  const { data, error } = await adminDb().rpc('muse_coming_job', { p_customer: customer, p_vehicle: vehicle, p_except: except, p_today: today });
  if (error) throw error;
  return appointmentOf({ result: { appointment: data ?? null } });
}
/* ———————————— two appointments a change would join (ERRATA 101) ———————————— */

type JobWhen = { id?: string; day: string; block: string | null; win_start: number | null; win_end: number | null; win_flex: boolean | null };
const LIVE = ['booked', 'en_route', 'on_site'];
/** today in Montréal (`YYYY-MM-DD`), the garage's day */
const todayHere = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
/** a job row as a card's appointment, muse_coming_job's words: its window when it is fixed, else its block's hours */
async function asAppointment(j: JobWhen): Promise<CardAppointment> {
  let from: number | null = null, to: number | null = null;
  if (j.win_start != null && j.win_end != null && !j.win_flex) { from = j.win_start; to = j.win_end; } else {
    const { data, error } = await adminDb().rpc('blocks_set');
    if (error) throw error;
    const b = ((data ?? []) as { key: string; start_min: number; end_min: number }[]).find((x) => x.key === j.block);
    if (b) { from = b.start_min; to = b.end_min; }
  }
  return { day: String(j.day).slice(0, 10), from, to, car: null, after: false, blocks: true };
}
/** the first coming appointment of ONE file — not its number's other files —, of one car when given, but one job */
export async function fileComing(customer: string, o: { vehicle?: string | null; except?: string | null } = {}): Promise<CardAppointment | null> {
  let q = adminDb().from('jobs').select('id, day, block, win_start, win_end, win_flex').eq('customer_id', customer).is('deleted_at', null)
    .in('status', LIVE).gte('day', todayHere());
  if (o.vehicle) q = q.eq('vehicle_id', o.vehicle);
  if (o.except) q = q.neq('id', o.except);
  const { data, error } = await q.order('day').order('created_at').limit(1);
  if (error) throw error;
  const j = ((data ?? []) as JobWhen[])[0];
  return j ? asAppointment(j) : null;
}
/** one job's own appointment while it is coming (live, today or later); else null */
export async function jobComing(id: string): Promise<CardAppointment | null> {
  const { data, error } = await adminDb().from('jobs').select('id, day, block, win_start, win_end, win_flex, status')
    .eq('id', id).is('deleted_at', null).maybeSingle();
  if (error) throw error;
  const j = data as (JobWhen & { status: string }) | null;
  return j && LIVE.includes(j.status) && String(j.day).slice(0, 10) >= todayHere() ? asAppointment(j) : null;
}
/** « Ce numéro aura alors deux rendez-vous : jeu. 17 déc., 12 h – 16 h (Rob Autre) et sam. 19 déc., 12 h – 16 h (Pia
    Numero). » — the warning of a change that joins two coming appointments under one number or one car (a person may
    still confirm), the earlier first */
export function twoWords(what: 'number' | 'car', two: { when: CardAppointment; who?: string }[], lang: MuseLang): string {
  const sorted = [...two].sort((x, y) => (x.when.day + String(x.when.from ?? 0).padStart(4, '0')).localeCompare(y.when.day + String(y.when.from ?? 0).padStart(4, '0')));
  const each = sorted.map((x) => `${whenOf(x.when, lang)}${x.who ? ` (${x.who})` : ''}`);
  if (lang === 'en') return `${what === 'number' ? 'This number' : 'This car'} will then have two appointments: ${each[0]} and ${each[1]}.`;
  return `${what === 'number' ? 'Ce numéro' : 'Cette auto'} aura alors deux rendez-vous : ${each[0]} et ${each[1]}.`;
}
/** « Ce client vient d’être réservé par l’autre carte. » (ERRATA 79) */
const SIBLING: Record<MuseLang, string> = { fr: 'Ce client vient d’être réservé par l’autre carte.', en: 'This customer was just booked by the other card.' };
/** the first name a booking card's words name (its preview's) */
const firstOf = (p: Pick<Proposal, 'preview'>): string => String((p.preview as { first_name?: unknown } | null)?.first_name ?? '');

/* ———————————— one live card for one thing (ERRATA 72) ———————————— */

/** the kinds of a conversation's booking (a draft's card, the pilot's): their number in `target.digits` */
export const CHAT_BOOKINGS: readonly ProposalKind[] = ['chat_booking', 'auto_booking'];
/** the kinds that book a customer: a conversation's and a question's (Muse's panel) */
const BOOKINGS: readonly ProposalKind[] = ['booking', 'chat_booking', 'auto_booking'];
/** the kinds a newer card of the same thing replaces (besides the bookings): an appointment's time or its end (a move,
    a cancel of that job), a job's fields, « marqué averti », a customer's walk-in, a day's order; any other kind may
    wait beside another of its kind (two texts, two notes…) */
const SAME_THING: Partial<Record<ProposalKind, readonly ProposalKind[]>> = {
  move: ['move', 'cancel'], cancel: ['move', 'cancel'], job_change: ['job_change'], told: ['told'],
  walk_in: ['walk_in'], moves: ['moves', 'day_order'], day_order: ['moves', 'day_order']
};
type Live = Pick<Proposal<any, any>, 'id' | 'kind' | 'args' | 'target' | 'question_id' | 'staff_id'>;
/** a card's car (`args.vehicle_id`), null when none is named */
const carOf = (p: Pick<Proposal<any, any>, 'args'>): string | null => ((p.args as { vehicle_id?: unknown } | null)?.vehicle_id as string | null) ?? null;
/** two bookings may be for the same car: the same car, or one names none (two named cars are two things) */
const sameCar = (x: Pick<Proposal<any, any>, 'args'>, y: Pick<Proposal<any, any>, 'args'>): boolean => !carOf(x) || !carOf(y) || carOf(x) === carOf(y);
/** the customer a booking or a walk-in is for (a conversation's: its file; none for a number with no file) */
const customerOf = (p: Pick<Proposal<any, any>, 'args' | 'target'>): string | null =>
  p.target.customer_id ?? ((p.args as { customer_id?: unknown } | null)?.customer_id as string | null) ?? null;
const isUuidish = (v: string): boolean => /^[0-9a-f-]{36}$/i.test(v);

/** this person's OTHER live cards (draft, proposed) of the same kind about the same thing as `p` (ERRATA 72). A
    booking: (a) a conversation's — every other card of that customer (a number with no file: of that number), whatever
    draft made it; a question's (Muse's panel) — the cards of that customer from an EARLIER question with the same car (one
    answer may propose two cars on purpose). Another thing: the cards of an earlier question about it. */
async function sameThing(p: Live): Promise<string[]> {
  const book = BOOKINGS.includes(p.kind);
  // a conversation's cards and the panel's are each their own (a card of the panel never replaces a conversation's: both
  // can wait, only one can book — muse_claim — and the other then says `booked`)
  const kinds = book ? [p.kind] : SAME_THING[p.kind];
  if (!kinds) return [];
  const chat = CHAT_BOOKINGS.includes(p.kind);
  let q = adminDb().from('muse_actions').select('id, kind, args, target, question_id, staff_id').eq('staff_id', p.staff_id)
    .in('kind', kinds as string[]).in('status', ['draft', 'proposed']).neq('id', p.id);
  if (book || p.kind === 'walk_in') {
    const who = customerOf(p);
    if (who) {
      if (!isUuidish(who)) return [];
      q = q.or(`target->>customer_id.eq.${who},args->>customer_id.eq.${who}`);
    } else if (chat && p.target.digits) q = q.eq('target->>digits', p.target.digits).is('target->>customer_id', null);
    else return [];
  } else if (p.kind === 'moves' || p.kind === 'day_order') {
    if (!p.target.day) return [];
    q = q.eq('target->>day', p.target.day);
  } else {
    if (!p.target.job_id) return [];
    q = q.eq('target->>job_id', p.target.job_id);
  }
  const { data, error } = await q.limit(100);
  if (error) throw error;
  const rows = ((data ?? []) as Record<string, any>[]).map((r) => proposalOf(r) as Live);
  return rows.filter((r) => {
    // (a) the conversation's own cards: all of them
    if (chat) return true;
    if (p.question_id && r.question_id === p.question_id) return false;
    return book ? sameCar(p, r) : true;
  }).map((r) => r.id);
}
/** (a) a card made for a thing: this person's other live cards about it are set `cancelled` (`replaced`) in the same
    step, so only the newest can be confirmed; the number of cards it replaced */
export async function supersede(p: Live): Promise<number> {
  const ids = await sameThing(p);
  if (!ids.length) return 0;
  const { data, error } = await adminDb().from('muse_actions').update({ status: 'cancelled', error: 'replaced', decided_at: new Date().toISOString() })
    .in('id', ids).in('status', ['draft', 'proposed']).select('id');
  if (error) throw error;
  return ((data ?? []) as unknown[]).length;
}
/** a customer booked by a card (a conversation's or a question's): every live booking card of that customer (a number
    with no file: of that number) made BEFORE it — another person's, the pilot's moments, an old window's, the other card
    of the same answer — is read against the jobs again (`muse_book_check`, ERRATA 78): the job just made ends it
    (`booked`, with that appointment; `sibling` for the other card of the same answer, ERRATA 79) unless it names another
    car; muse_claim would refuse it anyway (ERRATA 72 c) */
async function bookedNow(p: Proposal): Promise<void> {
  if (!BOOKINGS.includes(p.kind)) return;
  const who = customerOf(p);
  const chat = CHAT_BOOKINGS.includes(p.kind);
  let q = adminDb().from('muse_actions').select('id').in('kind', BOOKINGS as string[])
    .in('status', ['draft', 'proposed']).neq('id', p.id).lt('created_at', p.claimed_at ?? new Date().toISOString());
  if (who && isUuidish(who)) q = q.or(`target->>customer_id.eq.${who},args->>customer_id.eq.${who}`);
  else if (chat && p.target.digits) q = q.eq('target->>digits', p.target.digits).is('target->>customer_id', null);
  else return;
  const { data, error } = await q.limit(100);
  if (error) throw error;
  for (const r of (data ?? []) as { id: string }[]) {
    const { error: e2 } = await adminDb().rpc('muse_book_check', { p_id: r.id, p_by: p.id });
    if (e2) throw e2;
  }
}

/* ———————————— a tool proposes (§7.3, §10.4) ———————————— */

/** the owner of what a question proposes: this person, this question; tainted when its results held words the person did
    not write (§10.3) */
export function ownerOf(ctx: Ctx): Owner {
  const t = ctx.taint;
  const tainted: CardTaint | null = t.customer || t.others ? { via: 'read', quote: t.quote } : null;
  return { staff_id: ctx.me.id, actor: 'person', question_id: ctx.question.id, session: ctx.question.session, tainted, private: ctx.question.private };
}
/** folded words (case and accents), to find a name in the person's own question (§10.4) */
export const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** a refusal (ours, or the database's public.fail: its code in the hint) as the model reads it; anything else is thrown */
export function refusalModel(e: unknown): { model: { ok: false; code: string; error: string } } {
  const code = e instanceof Fail ? e.code : refusalOf(e);
  if (!code) throw e;
  return { model: { ok: false, code, error: String((e as { message?: string }).message || code) } };
}
/** the words of a card the model may read: its title and warnings; a booking: who and when, and whether that moment is
    still free (never an address, a number or a position). A name the server glued in from a name field reaches Meta whole
    (ERRATA 65, as ERRATA 55 for the tools): « Annuler le rendez-vous #8373 · Louis Hébert », never « #[n°] · [rue] » */
export function summaryOf(card: Card, s: Said | null = null): { summary: string; warnings: string[] } {
  if (card.type === 'booking') {
    const who = card.customer?.name ?? [card.new_customer?.first_name, card.new_customer?.last_name].filter(Boolean).join(' ');
    const when = card.moment.ask?.when ?? card.moment.day;
    // the moment's words stay free text, as before (only the name changes)
    const parts: SaidPart[] = [{ own: card.kind }, ...(who ? [{ own: ' · ' }, { name: who }] : []), ...(when ? [` · ${when}`] : [])];
    // ERRATA 78 (c): the customer's appointment (its day and hours only: what the conversation's profile already says)
    const a = card.appointment ?? null;
    const appt = !a ? [] : a.after ? ['Ce client a déjà été réservé après cette carte : elle ne réserve plus.']
      : a.blocks ? [`Ce client a déjà un rendez-vous ${whenOf(a, 'fr')} : cette carte ne peut pas le réserver une deuxième fois (« Modifier » ouvre l’écran de réservation).`]
        : [`Ce client a déjà un rendez-vous ${whenOf(a, 'fr')}, pour une autre auto : la carte peut réserver.`];
    return { summary: said(parts), warnings: [...(card.offered === false ? ['Ce moment n’est plus libre.'] : []), ...appt] };
  }
  const c = card as { title?: string; warnings?: { words: string }[] };
  return { summary: c.title ? marked(c.title, s) : card.type, warnings: (c.warnings ?? []).map((w) => marked(w.words, s)) };
}
/** what a proposal's preview says it holds (ERRATA 65) */
const saidOf = (p: { preview?: unknown }): Said | null => ((p.preview as { said?: Said } | null)?.said ?? null);

/** the path of every `propose_*` (§7.3): the taint rules (§10.4), at most 5 a question, the preview AS THE PERSON,
    the row, the card; to the model only `{ proposal_id, summary, warnings }` */
export async function propose<A, P>(ctx: Ctx, def: KindDef<A, P>, args: A, target: Target,
  o: { status?: 'draft' | 'proposed'; preview?: P } = {}): Promise<ToolResult> {
  const never = typeof def.never_tainted === 'function' ? def.never_tainted(args) : def.never_tainted;
  const no = mayPropose(ctx, target, never);
  if (no) return { model: { ok: false, ...no } };
  // a draft (the moments of §7.5) brings its own preview: what the planner offered
  let shown: { preview: P; basis: unknown };
  try { shown = o.preview !== undefined ? { preview: o.preview, basis: null } : await def.preview(args, { me: ctx.me, lang: ctx.lang }); }
  catch (e) { return refusalModel(e); }
  const p = await storeProposal(ownerOf(ctx), { kind: def.kind, args, preview: shown.preview, basis: shown.basis, target: { ...target, base: ctx.base }, status: o.status });
  // one live card for one thing (ERRATA 72): a card of an earlier question about the same thing is replaced
  if (p.status === 'proposed') await supersede(p as Proposal<any, any>);
  if (p.status === 'proposed' && !p.tainted && skips(def.kind, args, (await museSettings()).skip)) return await doneNow(p as Proposal<any, any>, ctx);
  // a booking card says the customer's coming appointment (ERRATA 78 c)
  const card = def.card(await withJobs(p as Proposal<any, any>));
  return { model: { ok: true, proposal_id: p.id, ...summaryOf(card, saidOf(p)) }, card };
}

/** « Sans confirmation » (§8.6, `settings.muse.skip`, the owner's): only a note, or a job change of its notes alone */
export function skips(kind: string, args: unknown, skip: readonly string[]): boolean {
  if (!skip.includes(kind)) return false;
  if (kind === 'note') return true;
  return kind === 'job_change' && !!args && typeof args === 'object' && Object.keys(args).every((k) => k === 'job_id' || k === 'notes');
}
/** a proposal the owner lets go without « Confirmer »: the very same confirm (claim, checks, steps, audit); when it
    cannot go, the card waits for a tap as any other */
async function doneNow(p: Proposal<any, any>, ctx: Ctx): Promise<ToolResult> {
  let d: { ok?: boolean; card?: Card } = {};
  try { d = await (await confirm({ action: 'confirm', id: p.id, base: ctx.base }, ctx.me, Date.now())).json(); }
  catch (e) { if (!(e instanceof Fail) && !refusalOf(e)) throw e; }
  const card = d.card ?? cardOf((await loadProposal(p.id)) ?? p);
  return { model: { ok: true, proposal_id: p.id, done: d.ok === true, ...summaryOf(card, saidOf(p)) }, card };
}

/* ———————————— the cards' buttons (§5.1, §8) ———————————— */

/** what was asked, read once: the id, and the person's own proposal */
async function own(b: Body, c: Caller): Promise<Proposal> {
  const id = String(b.id ?? '');
  if (!UUID.test(id)) fail('not_found', 'Cette proposition n’existe plus.', 404);
  const p = await loadProposal(id.toLowerCase());
  if (!p) fail('not_found', 'Cette proposition n’existe plus.', 404);
  if (p.staff_id !== c.id) fail('not_yours', 'Cette proposition a été faite pour quelqu’un d’autre.', 403);
  return p;
}
const langOf = (c: Caller): MuseLang => (c.access.lang === 'en' ? 'en' : 'fr');
/** a row past its time: written `expired` (once), refused `expired` */
async function expire(p: Proposal): Promise<never> {
  await saveRow(p.id, { status: 'expired', decided_at: new Date().toISOString() });
  fail('expired', 'Cette proposition a expiré : redemande à Muse.', 410, { card: cardOf({ ...p, status: 'expired' }) });
}

/** the kinds of Hassan's back office (§22): re-checked with muse_is_admin() at every confirm */
const ADMIN_KINDS: readonly string[] = ['setting', 'request'];

/** the first checks of « Confirmer » (§8.2.1): a failure cancels the proposal (`error = 'off'`) and says why */
async function confirmChecks(p: Proposal, def: KindDef, c: Caller): Promise<void> {
  const s = await museSettings();
  const why = !s.on ? 'muse_off' : !roleOn(s, c.access) ? 'muse_role_off' : def.may && !def.may(c) ? 'not_allowed'
    : ADMIN_KINDS.includes(p.kind) && !(await isAdmin(c.db)) ? 'not_admin' : null;
  if (why) {
    await saveRow(p.id, { status: 'cancelled', error: 'off', decided_at: new Date().toISOString() });
    if (why === 'muse_off') fail('muse_off', 'Muse est éteint pour l’équipe.', 503);
    if (why === 'muse_role_off') fail('muse_role_off', 'Muse est éteint pour ton rôle.', 403);
    if (why === 'not_admin') fail('not_admin', 'Seul le compte de Hassan change les réglages avec Muse. Ouvre Réglages.', 403);
    fail('not_allowed', 'Tu n’as plus le droit de faire ce changement.', 403);
  }
  // the brake (§13: 60 confirms an hour a person); the proposal stays, to try again later
  const { data: okHit, error } = await adminDb().rpc('rate_hit', { p_key: `muse:act:${c.id}`, p_window_sec: 3600, p_max: 60 });
  if (error) throw error;
  if (okHit !== true) fail('busy', 'Tu as confirmé beaucoup de changements cette heure-ci. Réessaie un peu plus tard.', 429, { retry_after: 600 });
}

/** a confirm that could not take the proposal: why, from the row as it is now (§8.2.2); a refused one answers the
    refused step's own code again */
function notClaimed(p: Proposal, lang: MuseLang): Response {
  if (p.status === 'running') fail('pending', 'Déjà en cours sur ton autre appareil.', 409);
  // ERRATA 78, 79: the customer booked elsewhere after the card, or by the other card of the same answer
  const appt = appointmentOf(p);
  if (p.status === 'cancelled' && p.error === 'booked' && appt) fail('booked', appointmentWords(appt, firstOf(p), lang), 409, { card: cardOf(p) });
  if (p.status === 'cancelled' && p.error === 'sibling') fail('sibling', SIBLING[lang], 409, { card: cardOf(p) });
  if (p.status === 'cancelled') fail('cancelled', 'Cette proposition a été annulée.', 409, { card: cardOf(p) });
  if (p.status === 'refused' && p.error === 'has_job' && appt) return json({ ok: false, code: 'has_job', error: appointmentWords(appt, firstOf(p), lang), card: cardOf(p) }, 409);
  if (p.status === 'refused') return json({ ok: false, code: p.error ?? 'server', error: String((p.result as { error?: string } | null)?.error ?? ''), card: cardOf(p) }, 409);
  if (p.status === 'draft') fail('bad_args', 'Choisis d’abord un moment.', 400);
  fail('expired', 'Cette proposition a expiré : redemande à Muse.', 410, { card: cardOf({ ...p, status: 'expired' }) });
}
/** the stored answer of a proposal already done (a second tap, another device: §8.2.2) */
function doneAnswer(p: Proposal): Response {
  const r = (p.result ?? {}) as { rows?: unknown; text?: unknown; ask_text?: unknown };
  return json({ ok: true, status: 'done', card: cardOf(p), ...(r.rows ? { rows: r.rows } : {}), ...(r.text ? { text: r.text } : {}),
    ...(r.ask_text ? { ask_text: r.ask_text } : {}), again: true });
}

/** the answer of a text step as it may be kept: its status and ids, never its words nor its link (§8.2.5) */
export function keptText(t: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!t) return null;
  const { message: _m, link: _l, phone: _p, ...rest } = t;
  return rest;
}

/** runs the steps in order, each with its op, each recorded as it ends (§8.2.4) */
async function runSteps(p: Proposal, def: KindDef, x: ConfirmCtx):
  Promise<{ records: StepRecord[] } & ({ done: Done } | { refused: { step: string; code: string; error: string } })> {
  // every step runs again on a second claim (a stuck one): its op makes it happen once
  const records = [...p.steps];
  const out: Done = { rows: {}, text: null, ask_text: null, outcomes: [], target: {} };
  const queue = def.steps(p, x);
  while (queue.length) {
    const step = queue.shift()!;
    const op = await opOf(p.id, step.name);
    let r: StepOutcome;
    // ERRATA 105: a write step PostgreSQL stopped (a deadlock with another write on its block) runs again, its op once
    try { r = await againWhenStopped(() => step.run(op)); }
    catch (e) {
      const code = refusalOf(e);
      if (!code) throw e;
      r = { ok: false, code, error: String((e as { message?: string }).message || code) };
    }
    const rec: StepRecord = { step: step.name, op, ok: r.ok, code: r.ok ? null : r.code, at: new Date().toISOString() };
    const i = records.findIndex((s) => s.step === step.name);
    if (i >= 0) records[i] = rec; else records.push(rec);
    await saveRow(p.id, { steps: records });
    if (!r.ok) return { records, refused: { step: step.name, code: r.code, error: r.error } };
    for (const [table, rows] of Object.entries(r.rows ?? {})) out.rows[table] = [...(out.rows[table] ?? []), ...rows];
    if (r.text) { out.text = r.text; out.outcomes.push(r.text); }
    if (r.ask_text) out.ask_text = r.ask_text;
    if (r.target) Object.assign(out.target, r.target);
    if (r.next) queue.unshift(r.next);
  }
  return { records, done: out };
}

/** a follow-up or an undo: a NEW proposal by code, for the same person, previewed as them (never tainted: the person
    asked it by tapping) */
async function proposeAfter(p: Proposal, kind: ProposalKind, args: Record<string, unknown>, x: PreviewCtx, undoOf?: string): Promise<Card | null> {
  const def = kindOf(kind);
  if (!def) return null;
  const shown = await def.preview(args, x);
  const owner: Owner = { staff_id: p.staff_id, actor: p.actor, question_id: p.question_id, session: p.session, tainted: null, private: p.private };
  const q = await storeProposal(owner, { kind, args, preview: shown.preview, basis: shown.basis, target: targetOf(args, p.target), undo_of: undoOf });
  return def.card(q);
}
/** the ids a new proposal is about: its own arguments' ids, else its parent's */
function targetOf(args: Record<string, unknown>, parent: Target): Target {
  const t: Target = {};
  for (const k of ['job_id', 'customer_id', 'invoice_id', 'day'] as const) {
    const v = args[k] ?? parent[k];
    if (typeof v === 'string' && v) t[k] = v;
  }
  return t;
}

/** the follow-up card (§8.5), never in the way of what was done: a refusal or a problem leaves it out */
async function followOf(def: KindDef, p: Proposal, d: Done, x: PreviewCtx): Promise<Card | null> {
  const next = def.follow?.(p, d) ?? null;
  if (!next) return null;
  try { return await proposeAfter(p, next.kind, next.args, x); }
  catch (e) {
    if (!refusalOf(e)) console.error('muse: follow-up', next.kind, String((e as Error)?.message || e).slice(0, 200));
    return null;
  }
}

/** « Confirmer » (§8.2): the checks, the claim, the basis, the steps, the end */
async function confirm(b: Body, c: Caller, at: number): Promise<Response> {
  const p0 = await own(b, c);
  const def = kindOf(p0.kind);
  if (!def) fail('not_found', 'Cette proposition n’existe plus.', 404);
  if (p0.status === 'done') return doneAnswer(p0);
  await confirmChecks(p0, def, c);
  const { data: claimed, error } = await adminDb().rpc('muse_claim', { p_id: p0.id, p_staff: c.id });
  if (error) throw error;
  if (!claimed) {
    const now = (await loadProposal(p0.id))!;
    if (now.status === 'done') return doneAnswer(now);
    if (isExpired(now)) return expire(now);
    return notClaimed(now, langOf(c));
  }
  let p = proposalOf(claimed as Record<string, any>);
  const lang = langOf(c);
  const cb = b as unknown as ConfirmBody & { base?: unknown };
  const choice = (cb.choice ?? null) as Choice | null;
  /** gives the proposal back (`proposed`), for another tap */
  const release = (patch: Record<string, unknown> = {}) => saveRow(p.id, { status: 'proposed', claimed_at: null, ...patch });
  try {
    // an extra choice only as the preview offered it (§8.2.3)
    if (choice && !choicesOf(p.preview).some((x) => x.choice === choice)) {
      await release();
      fail('bad_args', 'Ce choix n’était pas offert sur la carte.', 400);
    }
    // a place picked or fields typed on the card at the last moment: as « revise », then the basis is read again
    const place = (cb.place ?? null) as CardPlace | null;
    const fields = (cb.fields ?? {}) as CardFields;
    if ((place || Object.keys(fields).length) && def.revise) {
      const args = await def.revise(p, { ...(place ? { place } : {}), ...(Object.keys(fields).length ? { fields } : {}) }, { me: c, lang });
      p = { ...p, args };
      await saveRow(p.id, { args });
    }
    const changed = await def.basis(p, { me: c, lang });
    if (changed) {
      const shown = await def.preview(p.args, { me: c, lang });
      const back = { ...p, status: 'proposed' as const, preview: shown.preview, basis: shown.basis, result: { changed }, expires_at: later(TTL_S.proposed) };
      await release({ preview: shown.preview, basis: shown.basis, result: { changed }, expires_at: back.expires_at });
      fail('changed', changed, 409, { card: cardOf(back) });
    }
  } catch (e) {
    // the claim is given back whatever stopped it (a refusal said above, or the server's problem)
    await release().catch(() => undefined);
    throw e;
  }
  const base = typeof cb.base === 'string' ? cb.base : p.target.base ?? null;
  const x: ConfirmCtx = { me: c, lang, db: asPerson(c.jwt, p.id), choice, place: null, fields: {}, base, at };
  let ran: Awaited<ReturnType<typeof runSteps>>;
  try { ran = await runSteps(p, def, x); }
  catch (e) { await release().catch(() => undefined); throw e; }
  const decided = new Date().toISOString();
  if ('refused' in ran) {
    const r = ran.refused;
    await saveRow(p.id, { status: 'refused', error: r.code, result: { error: r.error, step: r.step }, decided_at: decided });
    const card = cardOf({ ...p, status: 'refused', error: r.code, result: { error: r.error }, steps: ran.records });
    return json({ ok: false, code: r.code, error: r.error, card }, 409);
  }
  const d = ran.done;
  const result = { rows: d.rows, text: keptText(d.text), ask_text: d.ask_text };
  const target: Target = { ...p.target, ...d.target };
  await saveRow(p.id, { status: 'done', result, target, decided_at: decided });
  // a conversation booked: the cards of it made before this one was confirmed say so (ERRATA 72 c, d)
  await bookedNow(p);
  const after: Proposal = { ...p, status: 'done', result, target, decided_at: decided, steps: ran.records };
  const follow = await followOf(def, after, d, { me: c, lang });
  return json({ ok: true, status: 'done', card: cardOf(after), ...(Object.keys(d.rows).length ? { rows: d.rows } : {}),
    ...(d.text ? { text: d.text } : {}), ...(d.ask_text ? { ask_text: d.ask_text } : {}), ...(follow ? { follow } : {}) });
}

/** a moment tapped (§7.5.6): the same day asked again at the same point, NO model round */
async function pick(b: Body, c: Caller): Promise<Response> {
  const p = await own(b, c);
  const def = kindOf(p.kind);
  if (!def?.pick || p.status !== 'draft') fail('not_found', 'Ces moments ne sont plus offerts : redemande à Muse.', 404);
  if (isExpired(p)) return expire(p);
  const n = Number(b.offer);
  if (!Number.isInteger(n)) fail('bad_args', 'Choisis un des moments.', 400);
  const x = { me: c, lang: langOf(c) };
  const got = await def.pick(p, n, x);
  if ('taken' in got) {
    await saveRow(p.id, { preview: got.taken });
    return json({ ok: true, card: cardOf({ ...p, preview: got.taken }) });
  }
  const shown = await def.preview(got.args, x);
  const q: Proposal = { ...p, args: got.args, preview: shown.preview, basis: shown.basis, status: 'proposed', expires_at: later(TTL_S.proposed) };
  await saveRow(p.id, { args: q.args, preview: q.preview, basis: q.basis, status: 'proposed', expires_at: q.expires_at });
  // a moment tapped makes a booking card: the other live cards of that booking are replaced (ERRATA 72 a); it says the
  // customer's coming appointment (ERRATA 78 c)
  await supersede(q);
  return json({ ok: true, card: cardOf(await withJobs(q)) });
}

/** the place picked, a text's words, a summary, new-customer fields (§5.1): the same id, a new preview and basis */
async function revise(b: Body, c: Caller): Promise<Response> {
  const p = await own(b, c);
  const def = kindOf(p.kind);
  if (!def?.revise || p.status !== 'proposed') fail('not_found', 'Cette proposition ne se modifie plus.', 404);
  if (isExpired(p)) return expire(p);
  const patch = (b.patch ?? {}) as ReviseBody['patch'];
  if (!patch || typeof patch !== 'object') fail('bad_args', 'Rien à changer.', 400);
  const x = { me: c, lang: langOf(c) };
  const args = await def.revise(p, patch, x);
  const shown = await def.preview(args, x);
  const q: Proposal = { ...p, args, preview: shown.preview, basis: shown.basis, result: null, expires_at: later(TTL_S.proposed) };
  await saveRow(p.id, { args, preview: shown.preview, basis: shown.basis, result: null, expires_at: q.expires_at });
  // a car picked on the card may change what its appointment means (another car: it books again; ERRATA 78 c)
  return json({ ok: true, card: cardOf(await withJobs(q)) });
}

/** « Annuler » (§5.1): a draft or a proposal not confirmed ends `cancelled`; the card as it is now */
async function cancel(b: Body, c: Caller): Promise<Response> {
  const p = await own(b, c);
  if (p.status === 'running') fail('pending', 'Déjà en cours sur ton autre appareil.', 409);
  if (p.status !== 'draft' && p.status !== 'proposed') return json({ ok: true, card: cardOf(p) });
  const decided = new Date().toISOString();
  // only a row still waiting (another device may have confirmed it this instant)
  const { data, error } = await adminDb().from('muse_actions').update({ status: 'cancelled', decided_at: decided })
    .eq('id', p.id).in('status', ['draft', 'proposed']).select('*');
  if (error) throw error;
  const now = (data as Record<string, any>[] | null)?.[0];
  return json({ ok: true, card: cardOf(now ? proposalOf(now) : (await loadProposal(p.id))!) });
}

/** « Remettre comme avant » (§7.3 Undo): a NEW proposal that puts it back, previewed (`undo_of`) */
async function undo(b: Body, c: Caller): Promise<Response> {
  const p = await own(b, c);
  const def = kindOf(p.kind);
  const back = p.status === 'done' && def?.undo ? def.undo(p) : null;
  if (!back) fail('not_found', 'Ce changement ne se remet pas comme avant avec Muse : fais-le dans l’app.', 404);
  try {
    const card = await proposeAfter(p, back.kind, back.args, { me: c, lang: langOf(c) }, p.id);
    if (!card) fail('not_found', 'Ce changement ne se remet pas comme avant avec Muse : fais-le dans l’app.', 404);
    return json({ ok: true, card });
  } catch (e) {
    // the way back refused by the server (the job started meanwhile…): its own code and words
    return json(refusalModel(e).model, 409);
  }
}

/** « Modifier » (§8.4): what the app's own screen is filled with; the card is « Continué dans l'app » (no longer
    confirmable: the screen books or changes it) */
async function proposal(b: Body, c: Caller): Promise<Response> {
  const p = await own(b, c);
  if (p.status === 'draft' || p.status === 'proposed') {
    const { error } = await adminDb().from('muse_actions').update({ status: 'cancelled', error: 'continued', decided_at: new Date().toISOString() })
      .eq('id', p.id).in('status', ['draft', 'proposed']);
    if (error) throw error;
  }
  // ERRATA 103: the moment the card shows (a block card in window mode: its window), so the screen opens with it chosen
  const more = (await kindOf(p.kind)?.screen?.(p)) ?? {};
  return json({ ...more, ok: true, kind: p.kind, args: p.args });
}

/** `{action:'card', id}` (ERRATA 72 d, 78 b): the card of this person's proposal as it is NOW (a card still waiting on a
    screen asks it when the screen comes back, or a newer card was made): a booking card read against the real
    appointments (a job of its customer made after it ends it, `booked`; a coming one is said); nothing else written */
async function card(b: Body, c: Caller): Promise<Response> {
  const p = await own(b, c);
  return json({ ok: true, card: cardOf(await withJobs(p)) });
}

const BUTTONS: Record<string, (b: Body, c: Caller, at: number) => Promise<Response>> = { confirm, pick, revise, cancel, undo, proposal, card };

/** `confirm`, `pick`, `revise`, `cancel`, `undo`, `proposal`, `card` (§5.1, §8, ERRATA 72): the person signed in, their
    own proposal */
export const run: ActionRun = async (b, ctx) => {
  const c = await caller(ctx.req);
  const name = String(b.action);
  if (!Object.hasOwn(BUTTONS, name)) fail('action', 'Action inconnue.');
  const button = BUTTONS[name];
  return await button(b, c, ctx.at);
};
