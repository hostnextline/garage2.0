// (A) Muse drafts the answer to a customer's text, inside the conversation, as the person who opened it (contract §21.2,
// §21.4): `chat_draft` (and its `hold`, errata 1), `chat_sent`, `chat_ignore`, `pilot_pause`. Also what the pilot (B,
// pilot/run.ts) shares with the drafts: the talk with the model on the customer's profile (`converse`), the moments of
// this customer, the STOP card, the kinds `chat_booking` / `auto_booking` (the booking's own kind, with the chats' life).
// Every read is made AS THE PERSON (their token: RLS and the conversation function's own rules); `adminDb()` only for
// Muse's own rows (through actions.ts, lease.ts). Nothing is sent from here: the window's OWN send sends the words
// (`conversation`, with the op of errata 10), then `chat_sent` records them. Owner: E7.
import { json, fail, env, Fail, refusalOf, errorRef } from '../../_shared/http.ts';
import { adminDb, caller, type Caller } from '../../_shared/db.ts';
import { sha256hex } from '../../_shared/tokens.ts';
import type { ChatMessage } from '../../_shared/ghl.ts';
import type { ActionRun, Body } from '../handler.ts';
import type { Card, CardMoment, CardTaint, StopCard, WhoCard } from '../cards.ts';
import { defineKind, kindOf, storeProposal, loadProposal, proposalOf, baseOf, cardOf, opOf, supersede, withJobs, appointmentOf, whenOf, CHAT_BOOKINGS, type Owner, type Proposal, type Actor } from '../actions.ts';
import { bookingKind, type BookingArgs } from '../tools/act/booking.ts';
import { museSettings, roleOn, type MuseSettings } from '../db.ts';
import { gate } from '../tools/gates.ts';
import { brake, take, free, secondsToNextWindow } from '../lease.ts';
import { round, metaConfig, safetyId, MetaFault, type MetaMessage, type Effort } from '../meta.ts';
import { tokensOf, addTokens, costMicros, NO_TOKENS, CEILING_MICROS, monthStart, budgetState, type Tokens } from '../cost.ts';
import { scrubLine, scrubDeep, own } from '../scrub.ts';
import { knowStreets } from '../streets.ts';
import { callFn } from '../callfn.ts';
import { addressWords } from '../words.ts';
import { pointOf, servicesOf, minutesOf, plannerRows, momentsOf, offerWords, areaOf, daysAsked, type Ask, type MomentsArgs } from '../tools/book/moments.ts';
import { isUuid, str, int } from '../tools/read/common.ts';
import { optOut, handOffOf, chatCfg, type ChatCfg } from '../pilot/caps.ts';
import { lint, type Flag } from './lint.ts';
import {
  readProfile, rulesOf, factsOf, conversationOf, lintFacts, fillRdv, langOf, DRAFT_TOOLS,
  type Profile, type ChatToolDef, type ChatJob
} from './profile.ts';
import { digitsOf, filesOf, fileOf, whoCard, nameOf, type ChatFile } from './who.ts';

/* ———————————— the kinds of a chat's booking ———————————— */

// the booking's own kind (tools/act/booking.ts): the same steps, preview, basis, card, moments and buttons; a chat's only
// differs by its life (24 h, the conversation's number in `target.digits`, errata 9's `new_customer`)
const BOOKINGS = { chat_booking: defineKind(bookingKind('chat_booking')), auto_booking: defineKind(bookingKind('auto_booking')) };

/* ———————————— what the answers say (the app's copy: src/shared/muse/chat/api.ts) ———————————— */

/** a move or a cancel the customer asks: the strip opens the app's own screen (§21.2) */
export interface ChatAsks { kind: 'move' | 'cancel'; job_id: string; day: string }
export type DraftAnswer =
  | { ok: true; status: 'draft'; id: string; words: string; flags: Flag[]; card: Card | null; asks: ChatAsks | null; replaced: boolean; basis: string }
  | { ok: true; status: 'who'; card: WhoCard }
  | { ok: true; status: 'stop'; card: StopCard | null }
  | { ok: true; status: 'pilot' }
  | { ok: true; status: 'none'; why: 'ours' | 'empty' | 'off' | 'no_phone' | 'error' };

/** a chat reply's stored arguments (`muse_actions.args` of a `chat_reply`) */
interface ReplyArgs {
  words: string; draft: string; basis: string; flags: Flag[]; asks: ChatAsks | null;
  /** the appointment `{rdv}` became, and its words (`tell_mark` once they went, §21.3) */
  rdv: { job_id: string; words: string } | null;
  /** the moments / booking card of this draft */
  card_id: string | null;
}

/* ———————————— small things shared with the pilot ———————————— */

/** a draft lives until a newer inbound or 24 h (§21.2); a chat booking too */
export const CHAT_TTL_S = 24 * 3600;
/** the strip holds the conversation while it is open, renewed every 30 s (errata 1) */
export const HOLD_S = 45;
/** a draft's time (§13, §21.4): 25 s, 3 rounds, 0.10 $ */
const DRAFT_MS = 25_000, DRAFT_ROUNDS = 3;

/** Muse is on for this person (`settings.muse.on` and one of their roles, §11): null, or the refusal's code */
export function offFor(muse: MuseSettings, a: Caller['access']): 'muse_off' | 'muse_role_off' | null {
  return !muse.on ? 'muse_off' : roleOn(muse, a) ? null : 'muse_role_off';
}
/** may this person book (the booking card of a chat, §21.2: `may.book()`, or a mechanic for his own vehicle) */
export const maysBook = (a: Caller['access']): boolean => gate('propose_booking', { owner: a.owner, roles: a.roles, rights: a.rights, trucks: a.trucks, admin: false });

/** the chats' settings and Muse's own, read once per request */
export async function chatSettings(): Promise<{ muse: MuseSettings; chat: ChatCfg }> {
  const muse = await museSettings();
  return { muse, chat: chatCfg(muse.chat) };
}
/** the op a chat's words leave with (errata 10): another text = another op, the same words tried again = the same op */
export async function sendOp(proposal: string, words: string): Promise<string> {
  return opOf(proposal, `send:${await sha256hex(words.trim())}`);
}
/** the pilot holds this conversation now (its lease `chat:<digits>`, errata 1): the strip says « Muse (auto) répond… » */
export async function pilotHolds(digits: string, chat: ChatCfg): Promise<boolean> {
  if (!chat.bot_staff) return false;
  const { data, error } = await adminDb().from('muse_leases').select('holder, until').eq('key', `chat:${digits}`).maybeSingle();
  if (error) throw error;
  const l = data as { holder: string; until: string } | null;
  return !!l && l.holder === chat.bot_staff && Date.parse(l.until) > Date.now();
}
/** the month's spend so far (every actor, or one), micro-dollars (§13) */
export async function spent(actor?: Actor): Promise<number> {
  let q = adminDb().from('muse_questions').select('cost_micros').gte('created_at', monthStart());
  if (actor) q = q.eq('actor', actor);
  const { data, error } = await q.limit(20000);
  if (error) throw error;
  return ((data ?? []) as { cost_micros: number | null }[]).reduce((n, r) => n + (Number(r.cost_micros) || 0), 0);
}
/** GoHighLevel's conversation of this number, as `jwt`'s person (the conversation function's rules: a number with no file
    is the owner's only; a customer must be one they see) */
export async function readChat(jwt: string, file: ChatFile | null, digits: string): Promise<{ status: string; messages: ChatMessage[] }> {
  const a = await callFn(jwt, 'conversation', file ? { action: 'get', customer_id: file.id } : { action: 'get', phone: `+1${digits}` }, 20000);
  if (a.ok === false && typeof a.code === 'string') {
    if (a.code === 'not_found') fail('not_found', 'Ce client n’existe plus (ou tu n’y as pas accès).', 404);
    fail('chat_off', 'Tu ne peux pas répondre à cette conversation.', 403);
  }
  return { status: String(a.status ?? 'error'), messages: Array.isArray(a.messages) ? (a.messages as ChatMessage[]) : [] };
}
/** a row of Muse's own table changed */
async function saveRow(id: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await adminDb().from('muse_actions').update(patch).eq('id', id);
  if (error) throw error;
}
/** this person's question row of a draft or a pilot run, updated as it ends */
export async function endQuestion(id: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await adminDb().from('muse_questions').update({ ...patch, ended_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}
/** the words of the newest inbound as a question row keeps them (« [photo] » when it has none) */
export const inboundWords = (m: ChatMessage): string => (m.body ?? '').trim().slice(0, 4000) || '[photo]';

/* ———————————— the talk with the model (drafts and pilot) ———————————— */

/** a chat tool's work: its answer for the model; `end` = the talk ends here (the pilot's `book` / `hand_off`) */
export type ToolRun = (args: Record<string, unknown>) => Promise<{ model: unknown; end?: boolean }>;
export interface Talk {
  words: string;
  finish: 'stop' | 'length' | 'cut' | 'filter' | 'error';
  tokens: Tokens; cost: number;
  tools: { name: string; ok: boolean; ms: number }[];
  /** our code when Meta refused (muse_key, muse_billing, busy, muse_down, timeout) */
  error: string | null;
}
/** the request, the tool rounds, the last words; never thrown for Meta's refusals (`error`) */
export async function converse(o: {
  profile: Profile; mode: 'draft' | 'pilot'; tools: ChatToolDef[]; run: Record<string, ToolRun>; extra: string[];
  safety: string; effort: Effort; deadline: number; rounds: number; ceiling: number;
}): Promise<Talk> {
  const cfg = metaConfig();
  const messages: MetaMessage[] = [
    { role: 'developer', content: rulesOf(o.mode) },
    { role: 'developer', content: [factsOf(o.profile), ...o.extra].join('\n') },
    { role: 'user', content: conversationOf(o.profile) }
  ];
  const talk: Talk = { words: '', finish: 'cut', tokens: NO_TOKENS, cost: 0, tools: [], error: null };
  for (let r = 0; r < o.rounds; r++) {
    let out;
    try {
      out = await round(cfg, { messages, tools: o.tools.length ? o.tools : undefined, effort: o.effort, cacheKey: o.mode === 'draft' ? 'his-muse-chat-v2' : 'his-muse-pilot-v2', safety: o.safety, stream: false }, { deadline: o.deadline });
    } catch (e) {
      if (e instanceof MetaFault) return { ...talk, finish: 'error', error: e.code };
      throw e;
    }
    talk.tokens = addTokens(talk.tokens, tokensOf(out.usage));
    talk.cost = costMicros(talk.tokens);
    if (out.finish === 'content_filter') return { ...talk, words: '', finish: 'filter' };
    if (out.finish !== 'tool_calls' || !out.calls.length) {
      return { ...talk, words: out.text.trim(), finish: out.finish === 'stop' ? 'stop' : out.finish === 'length' ? 'length' : 'cut' };
    }
    messages.push({ role: 'assistant', content: out.text || null, tool_calls: out.calls.map((c) => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: c.arguments } })) });
    let end = false;
    for (const c of out.calls) {
      const t0 = Date.now();
      const res = await runTool(o.run[c.name], c.arguments);
      talk.tools.push({ name: c.name, ok: (res.model as { ok?: unknown })?.ok !== false, ms: Date.now() - t0 });
      messages.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(scrubDeep(res.model)) });
      if (res.end) end = true;
    }
    if (end) return { ...talk, words: out.text.trim(), finish: 'stop' };
    if (talk.cost >= o.ceiling) return { ...talk, words: out.text.trim(), finish: 'cut' };
  }
  return talk;
}
/** one tool call: its arguments read, our refusals and the database's as the model reads them; a crash is logged with
    a reference and said as `server` (the draft goes on) */
async function runTool(fn: ToolRun | undefined, raw: string): Promise<{ model: unknown; end?: boolean }> {
  if (!fn) return { model: { ok: false, code: 'not_allowed', error: 'Cet outil n’existe pas dans une conversation.' } };
  let args: Record<string, unknown>;
  try { args = JSON.parse(raw || '{}'); } catch { return { model: { ok: false, code: 'bad_args', error: 'Les arguments ne sont pas du JSON.' } }; }
  if (!args || typeof args !== 'object' || Array.isArray(args)) return { model: { ok: false, code: 'bad_args', error: 'Les arguments doivent être un objet.' } };
  try { return await fn(args); }
  catch (e) {
    if (e instanceof Fail) return { model: { ok: false, code: e.code, error: e.message } };
    const code = refusalOf(e);
    if (code) return { model: { ok: false, code, error: String((e as { message?: string }).message || code) } };
    const ref = errorRef();
    console.error(`[${ref}] muse chat tool`, String((e as Error)?.message || e).slice(0, 300));
    return { model: { ok: false, code: 'server', error: `Un problème du serveur (code ${ref}).` } };
  }
}

/* ———————————— the moments and the booking of THIS customer (§21.3) ———————————— */

/** what a chat's tools work on: who, this run's moments row (kind chat_booking / auto_booking, `draft` 24 h) */
export interface ChatState {
  me: Caller; owner: Owner; kind: 'chat_booking' | 'auto_booking';
  profile: Profile; digits: string;
  /** the newest inbound texts, raw (address words for the card only, never to Meta) */
  inbound: string[];
  /** GoHighLevel's contact name of a number with no file (« à vérifier ») */
  contact: string | null;
  moments: Proposal<any, any> | null;
  booked: boolean;
}
/** the live moments row of this number AND this customer for this person (a previous draft's or run's, 24 h): its offers
    are still good. A number shared by two files has one per file (review-chats F1); the pilot's only once the reply that
    carried them went (`target.sent`, review-chats F5). A drafts' row that became the booking card and still WAITS for the
    person (`proposed`) is read too (ERRATA 63): the next draft — the customer's « Oui parfait » — knows the days that were
    offered (no false « jour pas offert ») and comes back with that very card (the window never drops it); `takeable`
    gives it nothing to book a second time.
    ERRATA 72 (b): only this person's NEWEST row of the conversation can come back, and only while nothing of the
    conversation was booked after it was made (a card of it done or running: this person's, another's, the pilot's). A
    newer row of his — booked, put away, replaced, expired — means the older ones never come back: once the newest card is
    booked, the « Merci » draft carries no card.
    ERRATA 78 (b): the real appointments too — a job of this customer made after the row (the booking screen, the agenda,
    a phone call, the pilot, another card; the same car or none named) ends it (`muse_book_check`: `booked`, written) and it
    never comes back; a coming appointment rides along on the row (the card says it). */
export async function lastMoments(staff: string, kind: ChatState['kind'], digits: string, customer: string | null): Promise<Proposal<any, any> | null> {
  let q = adminDb().from('muse_actions').select('*').in('kind', CHAT_BOOKINGS as string[]).eq('target->>digits', digits);
  q = customer ? q.eq('target->>customer_id', customer) : q.is('target->>customer_id', null);
  const { data, error } = await q.order('created_at', { ascending: false }).limit(100);
  if (error) throw error;
  const rows = ((data ?? []) as Record<string, any>[]).map((r) => proposalOf(r));
  // the pilot's own: only a row whose moments went to the customer (review-chats F5)
  const mine = rows.find((r) => r.staff_id === staff && r.kind === kind && (kind !== 'auto_booking' || (r.target as { sent?: unknown }).sent === true));
  if (!mine) return null;
  const live = (kind === 'chat_booking' ? ['draft', 'proposed'] : ['draft']).includes(mine.status) && Date.parse(mine.expires_at) > Date.now();
  if (!live) return null;
  const made = Date.parse(mine.created_at);
  const bookedSince = rows.some((r) => r.id !== mine.id && (r.status === 'done' || r.status === 'running') && Date.parse(r.claimed_at ?? r.decided_at ?? r.created_at) > made);
  if (bookedSince) return null;
  const now = await withJobs(mine);
  return now.status === mine.status ? now : null;
}
/** the moments a row still offers to TAKE (numbered): a moments row's own, `preview.offers` */
const takeable = (p: Proposal<any, any> | null): CardMoment[] => ((p?.preview as { offers?: CardMoment[] } | null)?.offers ?? []);
/** the moments a row offered (numbered): a moments row's `preview.offers`; once one of them became the booking card
    (`propose_booking`), the same moments as the booking kind's `pick` keeps them, `args.offers`, with the card's moment
    (ERRATA 54: the drafts' lint, the pilot's lint and its second read still know the days that were offered) */
export function offersOf(p: Proposal<any, any> | null): CardMoment[] {
  const own = (p?.preview as { offers?: CardMoment[] } | null)?.offers;
  if (own) return own;
  const kept = (p?.args as { offers?: CardMoment[] } | null)?.offers ?? [];
  const card = (p?.preview as { moment?: CardMoment | null } | null)?.moment ?? null;
  return card && !kept.some((o) => o.day === card.day && o.block === card.block && o.win_start === card.win_start) ? [...kept, card] : kept;
}
/** the words of the moments already offered (the model keeps their numbers) */
export function offeredLines(s: ChatState): string[] {
  const offers = offersOf(s.moments);
  if (!offers.length) return [];
  const area = (s.moments?.args as { area?: { label?: string } | null } | undefined)?.area?.label ?? null;
  return ['Moments déjà offerts (numéro, mots) :', ...offers.map((o) => `${o.n}. ${offerWords(o, s.profile.garage.blocks, s.profile.lang, area)}`)];
}

/** `moments(services[], day?, from?, days?, area?)`: the planner's places for THIS customer (his file's position) or an
    area named in his texts (a number with no file), at most 3, kept as this run's moments row */
export async function momentsTool(s: ChatState, a: Record<string, unknown>): Promise<{ model: unknown }> {
  const list = s.profile.garage.services;
  const refs = Array.isArray(a.services) ? a.services.map((r) => list.find((x) => x.ref === r)) : [];
  if (!refs.length || refs.some((x) => !x)) return { model: { ok: false, code: 'bad_args', error: `Services : des références de la liste (${list.map((x) => x.ref).join(', ')}).` } };
  const when = daysAsked({ day: a.day ?? null, from: a.from ?? null, days: a.days ?? 7 });
  if (!when) return { model: { ok: false, code: 'bad_args', error: 'day / from au format AAAA-MM-JJ, days de 1 à 14.' } };
  const customer = s.profile.customer?.id ?? null;
  const area = customer ? null : str(a.area, 60);
  if (!customer && !area) return { model: { ok: false, code: 'no_place', error: 'Pas encore d’adresse : demande au client sa ville ou son quartier.' } };
  const got = await pointOf({ me: s.me }, customer ? { customer_id: customer } : { area });
  if ('refusal' in got) return got.refusal;
  const sv = await servicesOf(s.me, refs.map((x) => ({ id: x!.id, words: null, qty: 1 })), s.profile.lang);
  const args: MomentsArgs = {
    customer_id: customer, job_id: null, services: sv.lines, duration: minutesOf(sv.lines, null), need: sv.lines.some((l) => l.needs_machine),
    kind: null, point: got.point, ...when, area: areaOf(got.point),
    // the address words the customer texted: the booking card's « Adresse du rendez-vous » prefilled (never to Meta)
    prefill: addressWords(s.inbound)
  };
  const ask: Ask = { point: got.point, duration: args.duration, need: args.need, kind: null, from: when.from, days: when.days, day: when.day, exclude: null };
  const offers = await momentsOf(s.me, ask, await plannerRows(s.me, ask), 3, s.profile.lang);
  if (s.moments?.status === 'draft' && s.moments.question_id === s.owner.question_id) await saveRow(s.moments.id, { status: 'cancelled', decided_at: new Date().toISOString() });
  s.moments = await storeProposal(s.owner, {
    kind: s.kind, args, preview: { offers, taken: false }, basis: null, status: 'draft', ttl_s: CHAT_TTL_S,
    target: { ...(customer ? { customer_id: customer } : {}), digits: s.digits, ...(customer ? {} : { new_customer: true }) }
  });
  return { model: { ok: true, offers: offers.map((o) => ({ n: o.n, words: own(offerWords(o, s.profile.garage.blocks, s.profile.lang, args.area?.label ?? null)) })),
    ...(offers.length ? {} : { none: s.profile.lang === 'en' ? 'No free time in those days.' : 'Aucune place libre ces jours-là.' }) } };
}

/** one moment of this run's row turned into the booking (the booking kind's own `pick`: the same day asked again at the
    same point; `taken` = no longer free), with the customer's car, or a number with no file's « Nouveau client »: the
    conversation's number (the server's, never words), the name GoHighLevel gives (« à vérifier »), the car he named */
export async function bookingOf(s: ChatState, n: number, o: { vehicle?: string | null; car?: { year: number | null; make: string; model: string } | null } = {}):
  Promise<{ ok: true; p: Proposal<BookingArgs, unknown> } | { ok: false; code: 'taken' | 'bad_args'; error: string }> {
  const p = s.moments;
  if (!p || !takeable(p).some((x) => x.n === n)) return { ok: false, code: 'bad_args', error: 'Ce moment n’a pas été offert : appelle d’abord `moments`.' };
  const def = BOOKINGS[s.kind];
  const x = { me: s.me, lang: s.profile.lang };
  const got = await def.pick!(p, n, x);
  if ('taken' in got) {
    await saveRow(p.id, { preview: got.taken });
    s.moments = { ...p, preview: got.taken };
    return { ok: false, code: 'taken', error: 'Ce moment n’est plus libre : offre un autre moment.' };
  }
  const args: BookingArgs = { ...got.args };
  const cars = s.profile.customer?.cars ?? [];
  const car = cars.find((v) => v.ref === o.vehicle) ?? (cars.length === 1 ? cars[0] : null);
  if (car) args.vehicle_id = car.id;
  if (!s.profile.customer) {
    const [first, ...rest] = (s.contact ?? '').trim().split(/\s+/);
    args.new_customer = { first_name: first ?? '', last_name: rest.join(' ') || null, company: null, lang: s.profile.lang, phone: s.digits, to_check: true };
    if (o.car?.make && o.car.model) args.car = { year: o.car.year, make: o.car.make, model: o.car.model, vin: null };
  }
  const shown = await def.preview(args, x);
  const expires = new Date(Date.now() + CHAT_TTL_S * 1000).toISOString();
  // the booking belongs to the draft or run that proposed it (its moments may be a previous one's)
  const question_id = s.owner.question_id;
  await saveRow(p.id, { args, preview: shown.preview, basis: shown.basis, status: 'proposed', expires_at: expires, question_id });
  const q: Proposal<BookingArgs, unknown> = { ...p, args, preview: shown.preview, basis: shown.basis, status: 'proposed', expires_at: expires, question_id };
  // ONE live booking card per conversation (ERRATA 72 a): this person's other cards of this number and customer (the
  // Thursday card when the customer asked Friday instead) are cancelled in the same step: only this one can be booked
  await supersede(q);
  s.moments = q;
  s.booked = true;
  return { ok: true, p: q };
}

/** (A) `propose_booking(offer, vehicle?, car?)`: the booking card of THIS customer, ONE per draft, for the person to confirm */
async function proposeTool(s: ChatState, a: Record<string, unknown>): Promise<{ model: unknown }> {
  if (s.booked) return { model: { ok: false, code: 'one_booking', error: 'Une seule carte de réservation par réponse.' } };
  // the booking card of an earlier draft still waits for the person (ERRATA 63): it comes back with this draft, never a second
  if (s.moments?.status === 'proposed') return { model: { ok: false, code: 'one_booking', error: s.profile.lang === 'en' ? 'The booking card already waits for the person: it goes with this reply.' : 'La carte de réservation attend déjà la personne : elle part avec cette réponse.' } };
  const n = int(a.offer);
  if (n == null) return { model: { ok: false, code: 'bad_args', error: 'offer : le numéro d’un moment.' } };
  const c = a.car && typeof a.car === 'object' ? a.car as Record<string, unknown> : null;
  const r = await bookingOf(s, n, { vehicle: str(a.vehicle, 8), car: c ? { year: int(c.year), make: str(c.make, 40) ?? '', model: str(c.model, 40) ?? '' } : null });
  if (!r.ok) return { model: { ok: false, code: r.code, error: r.error } };
  // ERRATA 78 (c): the customer already has an appointment (the same car or none named): the card says it and cannot book
  const appt = appointmentOf(await withJobs(r.p));
  const en = s.profile.lang === 'en';
  const note = appt?.blocks ? { warning: en ? `This customer already has an appointment ${whenOf(appt, 'en')}: the card cannot book a second one.` : `Ce client a déjà un rendez-vous ${whenOf(appt, 'fr')} : la carte ne peut pas en réserver un deuxième.` } : {};
  return { model: { ok: true, summary: en ? 'The booking card is ready: the person confirms it, and the confirmation text goes with the booking.' : 'La carte de réservation est prête : la personne la confirme, et le texto de confirmation part avec la réservation.', ...note } };
}

/* ———————————— the STOP card (§21.5, §10.4: made by code, never by the model) ———————————— */

/** « {prénom} a écrit STOP. Mettre ce client sans textos ? »: one `customer {sms_ok: false}` proposal per owner given, in
    one group (the first « Confirmer » cancels the others), 7 days, fixed ids (a second wake finds the same rows) */
export async function stopCards(o: { file: ChatFile; owners: string[]; group: string; actor: Actor; question_id: string | null; previewer: Caller }): Promise<Proposal[]> {
  const def = kindOf('customer');
  if (!def || !o.owners.length) return [];
  const args = { customer_id: o.file.id, sms_ok: false };
  const lang = o.previewer.access.lang === 'en' ? 'en' : 'fr';
  const shown = await def.preview(args, { me: o.previewer, lang });
  const tainted: CardTaint = { via: 'chat', quote: 'STOP' };
  return Promise.all(o.owners.map(async (staff) => storeProposal(
    { staff_id: staff, actor: o.actor, question_id: o.question_id, session: null, tainted, private: false },
    { id: await opOf(o.group, `stop:${staff}`), kind: 'customer', args, preview: shown.preview, basis: shown.basis,
      target: { customer_id: o.file.id, group: o.group }, ttl_s: 7 * 24 * 3600 }
  )));
}
/** the STOP card of a stored proposal */
export function stopCard(p: Proposal<any, any>, file: Pick<ChatFile, 'first_name' | 'last_name' | 'company'>): StopCard {
  return { ...baseOf(p), type: 'stop', first_name: String(file.first_name || nameOf(file)).trim() };
}
/** the STOP card waiting for this person about this customer, if any */
async function stopWaiting(staff: string, customer: string): Promise<Proposal | null> {
  const { data, error } = await adminDb().from('muse_actions').select('*').eq('staff_id', staff).eq('kind', 'customer')
    .eq('target->>customer_id', customer).not('target->>group', 'is', null).eq('status', 'proposed')
    .gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(1);
  if (error) throw error;
  const row = (data ?? [])[0] as Record<string, any> | undefined;
  return row ? proposalOf(row) : null;
}

/* ———————————— the actions ———————————— */

/** the person, Muse on for their role */
async function who(req: Request): Promise<{ me: Caller; muse: MuseSettings; chat: ChatCfg }> {
  const me = await caller(req);
  const { muse, chat } = await chatSettings();
  const off = offFor(muse, me.access);
  if (off === 'muse_off') fail('muse_off', 'Muse est éteint pour l’équipe.', 503);
  if (off === 'muse_role_off') fail('muse_role_off', 'Muse est éteint pour ton rôle.', 403);
  return { me, muse, chat };
}
/** the conversation asked: a customer (read as the person) or a number; the files of that number */
async function targetOf(me: Caller, b: Body): Promise<{ digits: string; file: ChatFile | null; files: ChatFile[] }> {
  if (isUuid(b.customer_id)) {
    const file = await fileOf(me.db, String(b.customer_id).toLowerCase());
    if (!file) fail('not_found', 'Ce client n’existe plus (ou tu n’y as pas accès).', 404);
    const digits = digitsOf(file.phone);
    if (!digits) fail('no_phone', 'Ce client n’a pas de numéro de cellulaire.');
    if (b.phone != null && digitsOf(String(b.phone)) !== digits) fail('not_found', 'Ce client n’a pas ce numéro.', 404);
    return { digits, file, files: await filesOf(me.db, digits) };
  }
  const digits = digitsOf(String(b.phone ?? ''));
  if (!digits) fail('no_phone', 'Ce numéro n’est pas complet.');
  const files = await filesOf(me.db, digits);
  return { digits, file: files.length === 1 ? files[0] : null, files };
}

/** this person's draft for this newest inbound and THIS customer (key: person, GoHighLevel's message id, the file: a
    number shared by two files gets one draft per file, review-chats F1), still waiting */
async function draftFor(staff: string, digits: string, customer: string | null, basis: string): Promise<Proposal<ReplyArgs, null> | null> {
  let q = adminDb().from('muse_actions').select('*').eq('staff_id', staff).eq('kind', 'chat_reply')
    .eq('target->>digits', digits).eq('basis->>message', basis).eq('status', 'proposed').gt('expires_at', new Date().toISOString());
  q = customer ? q.eq('target->>customer_id', customer) : q.is('target->>customer_id', null);
  const { data, error } = await q.order('created_at', { ascending: false }).limit(1);
  if (error) throw error;
  const row = (data ?? [])[0] as Record<string, any> | undefined;
  return row ? proposalOf<ReplyArgs, null>(row) : null;
}
/** a newer inbound replaces this person's older drafts of the number: « Réponse remplacée : le client a écrit depuis » */
async function replaceOlder(staff: string, digits: string, basis: string): Promise<boolean> {
  const { data, error } = await adminDb().from('muse_actions').update({ status: 'cancelled', error: 'replaced', decided_at: new Date().toISOString() })
    .eq('staff_id', staff).eq('kind', 'chat_reply').eq('target->>digits', digits).neq('basis->>message', basis).eq('status', 'proposed').select('id');
  if (error) throw error;
  return ((data ?? []) as unknown[]).length > 0;
}
/** the card that goes with a stored draft: its moments or booking, while it still waits (ERRATA 78 b: read against the
    real appointments first — a job of the customer made after it ends it) */
async function cardOfDraft(id: string | null): Promise<Card | null> {
  if (!id) return null;
  const p0 = await loadProposal(id);
  if (!p0 || (p0.status !== 'draft' && p0.status !== 'proposed') || Date.parse(p0.expires_at) <= Date.now()) return null;
  const p = await withJobs(p0);
  if (p.status !== p0.status) return null;
  return cardOf(p);
}
const answerOf = (p: Proposal<ReplyArgs, null>, card: Card | null, replaced: boolean): DraftAnswer =>
  ({ ok: true, status: 'draft', id: p.id, words: p.args.words, flags: p.args.flags, card, asks: p.args.asks, replaced, basis: p.args.basis });

/** the move or cancel the customer asks (in code, §21.2): the strip opens the app's own screen for his next visit */
function asksOf(words: string, files: number, coming: readonly ChatJob[]): ChatAsks | null {
  const h = handOffOf(words, files);
  const j = coming[0];
  return (h === 'move' || h === 'cancel') && j ? { kind: h, job_id: j.id, day: j.day } : null;
}

/** the brakes and the month's ceiling of one more draft (§13) */
async function mayDraft(me: Caller, digits: string, muse: MuseSettings): Promise<void> {
  const busy = (why: string) => fail('busy', why, 429, { retry_after: secondsToNextWindow(3600) });
  if (!(await brake(`muse:draft:${me.id}`, 3600, 30))) busy('Tu as demandé beaucoup de réponses cette heure-ci. Réessaie un peu plus tard.');
  if (!(await brake('muse:drafts', 3600, 120))) busy('Muse a préparé beaucoup de réponses cette heure-ci. Réessaie un peu plus tard.');
  if (!(await brake(`muse:draft:${digits}`, 3600, 6))) busy('Beaucoup de réponses pour ce numéro cette heure-ci. Réessaie un peu plus tard.');
  if (budgetState(await spent(), muse.budget_usd) === 'over') fail('muse_budget', 'Muse a atteint son budget du mois. Il revient le 1er.', 402);
}

/** `{action:'chat_draft', phone?, customer_id?, again?}`: the draft of the newest inbound (§21.2); `hold` = the lease only */
async function draft(b: Body, at: number, req: Request): Promise<Response> {
  const { me, muse, chat } = await who(req);
  const t = await targetOf(me, b);
  if (!t.file && t.files.length > 1) return json({ ok: true, status: 'who', card: whoCard(t.files) } satisfies DraftAnswer);
  if (!t.file && !me.access.owner) fail('chat_off', 'Seul le propriétaire répond à un numéro sans fiche.', 403);
  if (await pilotHolds(t.digits, chat)) return json({ ok: true, status: 'pilot' } satisfies DraftAnswer);
  const conv = await readChat(me.jwt, t.file, t.digits);
  if (conv.status !== 'ok') return json({ ok: true, status: 'none', why: conv.status === 'off' || conv.status === 'no_phone' ? conv.status : 'error' } satisfies DraftAnswer);
  const newest = conv.messages[conv.messages.length - 1];
  if (!newest) return json({ ok: true, status: 'none', why: 'empty' } satisfies DraftAnswer);
  if (newest.dir !== 'in') return json({ ok: true, status: 'none', why: 'ours' } satisfies DraftAnswer);
  const replaced = await replaceOlder(me.id, t.digits, newest.id);

  // STOP alone, or the texts refused in other words: no words, no model call, the STOP card (one for this person when
  // none waits for him)
  if (optOut(newest.body)) {
    if (!t.file) return json({ ok: true, status: 'stop', card: null } satisfies DraftAnswer);
    const waiting = await stopWaiting(me.id, t.file.id)
      ?? (await stopCards({ file: t.file, owners: [me.id], group: await opOf(t.file.id, `stop:${newest.id}`), actor: 'draft', question_id: null, previewer: me }))[0] ?? null;
    return json({ ok: true, status: 'stop', card: waiting ? stopCard(waiting, t.file) : null } satisfies DraftAnswer);
  }

  const had = await draftFor(me.id, t.digits, t.file?.id ?? null, newest.id);
  if (had && b.again !== true) return json(answerOf(had, await cardOfDraft(had.args.card_id), replaced));
  await mayDraft(me, t.digits, muse);
  const qid = crypto.randomUUID();
  if (!(await take(`draft:${t.digits}`, qid, 60))) fail('busy_other', 'Muse prépare déjà une réponse à ce texto.', 409);
  try {
    if (had) await saveRow(had.id, { status: 'cancelled', error: 'again', decided_at: new Date().toISOString() });
    return json(await drafted(me, muse, chat, t, conv.messages, newest, qid, at, replaced));
  } finally { await free(`draft:${t.digits}`, qid); }
}

/** the draft itself: the question row, the profile, the talk, the lint, the stored reply */
async function drafted(me: Caller, muse: MuseSettings, chat: ChatCfg, t: { digits: string; file: ChatFile | null; files: ChatFile[] },
  messages: ChatMessage[], newest: ChatMessage, qid: string, at: number, replaced: boolean): Promise<DraftAnswer> {
  const { error } = await adminDb().from('muse_questions').insert({ id: qid, staff_id: me.id, actor: 'draft', customer_id: t.file?.id ?? null, question: inboundWords(newest), model: metaConfig().model, effort: muse.effort });
  if (error) throw error;
  const lang = langOf(t.file, newest.body ?? '');
  // the streets of our own files, before the conversation is scrubbed into the profile (§12)
  await knowStreets();
  const profile = await readProfile(me.db, { file: t.file, others: t.files, messages, bot: chat.bot_staff, lang });
  const inbound = messages.filter((m) => m.dir === 'in').slice(-5).map((m) => m.body ?? '');
  const tainted: CardTaint = { via: 'chat', quote: scrubLine(newest.body ?? '', 140) || null };
  const s: ChatState = {
    me, owner: { staff_id: me.id, actor: 'draft', question_id: qid, session: null, tainted, private: false }, kind: 'chat_booking',
    profile, digits: t.digits, inbound, contact: t.file ? null : await contactName(me, t.digits),
    moments: await lastMoments(me.id, 'chat_booking', t.digits, t.file?.id ?? null), booked: false
  };
  const books = maysBook(me.access);
  const talk = await converse({
    profile, mode: 'draft', tools: books ? DRAFT_TOOLS : [], extra: offeredLines(s),
    run: books ? { moments: (a) => momentsTool(s, a), propose_booking: (a) => proposeTool(s, a) } : {},
    safety: await safetyId(`cust:${t.file?.id ?? t.digits}`, env('MUSE_SALT')), effort: muse.effort,
    deadline: Math.min(at + DRAFT_MS, Date.now() + DRAFT_MS), rounds: DRAFT_ROUNDS, ceiling: CEILING_MICROS.draft
  });
  const usage = { tokens_in: talk.tokens.in, tokens_cached: talk.tokens.cached, tokens_out: talk.tokens.out, tokens_reasoning: talk.tokens.reasoning, cost_micros: talk.cost, tools: talk.tools };
  if (!talk.words) {
    await endQuestion(qid, { ...usage, finish: talk.finish === 'stop' ? 'cut' : talk.finish, outcome: 'none', error: talk.error });
    metaRefused(talk.error);
  }
  const filled = fillRdv(talk.words, profile);
  const flags = lint(talk.words, lintFacts(profile, offersOf(s.moments)));
  const args: ReplyArgs = {
    words: filled.words, draft: talk.words, basis: newest.id, flags, asks: asksOf(newest.body ?? '', (newest.files ?? []).length, profile.customer?.coming ?? []),
    rdv: filled.job && filled.said ? { job_id: filled.job.id, words: filled.said } : null,
    card_id: s.moments?.id ?? null
  };
  const p = await storeProposal<ReplyArgs, null>(s.owner, {
    kind: 'chat_reply', args, preview: null, basis: { message: newest.id }, ttl_s: CHAT_TTL_S,
    target: { ...(t.file ? { customer_id: t.file.id } : {}), digits: t.digits }
  });
  await endQuestion(qid, { ...usage, answer: filled.words, finish: talk.finish, outcome: 'draft' });
  // the card read against the real appointments as it goes (ERRATA 78 c: the booking card says a coming appointment)
  const moments = s.moments ? await withJobs(s.moments) : null;
  return answerOf(p, moments && (moments.status === 'draft' || moments.status === 'proposed') ? cardOf(moments) : null, replaced);
}

/** no words came back: Meta's refusal in our codes (§5.1, §3.5), else « no reply found » */
function metaRefused(code: string | null): never {
  if (code === 'muse_key') fail('muse_key', 'Muse n’est pas branché correctement. Le propriétaire est averti.', 502);
  if (code === 'muse_billing') fail('muse_billing', 'Muse est en pause (compte Meta).', 502);
  if (code === 'busy') fail('busy', 'Muse est occupé. Réessaie dans un instant.', 429, { retry_after: 10 });
  if (code === 'timeout') fail('timeout', 'Muse a pris trop de temps.', 504);
  fail('muse_down', code ? 'Muse ne répond pas pour l’instant.' : 'Muse n’a pas trouvé de réponse à ce texto.', 502);
}

/** GoHighLevel's contact name of a number with no file (the webhook noted it), read as the owner */
async function contactName(me: Caller, digits: string): Promise<string | null> {
  const { data, error } = await me.db.from('incoming_texts').select('name').eq('phone', `+1${digits}`).not('name', 'is', null)
    .order('at', { ascending: false }).limit(1);
  if (error) return null;
  const n = String(((data ?? [])[0] as { name?: string } | undefined)?.name ?? '').trim();
  return n || null;
}

/** `{action:'chat_draft', …, hold: true | false}` (errata 1): the strip holds the conversation while it is open (renewed
    every 30 s, freed on close), so the pilot stays out; `pilot` = the pilot holds it now (« Muse (auto) répond… ») */
async function hold(b: Body, req: Request): Promise<Response> {
  const { me, chat } = await who(req);
  // only a conversation the person may answer (the conversation function's rule: a file they read; a number with no
  // file, the owner): nobody else keeps the pilot out of a number, nor learns whether it texts it (review F6 / F8)
  let digits: string | null;
  if (isUuid(b.customer_id)) {
    const file = await fileOf(me.db, String(b.customer_id).toLowerCase());
    if (!file) fail('not_found', 'Ce client n’existe plus (ou tu n’y as pas accès).', 404);
    digits = digitsOf(file.phone);
  } else {
    digits = digitsOf(String(b.phone ?? ''));
    if (digits && !me.access.owner && !(await filesOf(me.db, digits)).length) fail('chat_off', 'Seul le propriétaire répond à un numéro sans fiche.', 403);
  }
  if (!digits) fail('no_phone', 'Ce numéro n’est pas complet.');
  if (b.hold === false) { await free(`chat:${digits}`, me.id); return json({ ok: true, held: false, pilot: false }); }
  const held = await take(`chat:${digits}`, me.id, HOLD_S);
  return json({ ok: true, held, pilot: !held && await pilotHolds(digits, chat) });
}

/** this person's own chat reply */
async function ownReply(b: Body, me: Caller): Promise<Proposal<ReplyArgs, null>> {
  const id = isUuid(b.id) ? String(b.id).toLowerCase() : '';
  const p = id ? await loadProposal<ReplyArgs, null>(id) : null;
  if (!p || p.kind !== 'chat_reply') fail('not_found', 'Cette réponse n’existe plus.', 404);
  if (p.staff_id !== me.id) fail('not_yours', 'Cette réponse a été préparée pour quelqu’un d’autre.', 403);
  return p;
}

/** `{action:'chat_sent', id, words}`: the words the window sent (edited or not) are recorded; the text of errata 10's op
    is the proof; when they carried the appointment of `{rdv}`, that job is marked told by hand (`tell_mark`, §21.3) */
async function sent(b: Body, req: Request): Promise<Response> {
  const me = await caller(req);
  const p = await ownReply(b, me);
  const words = String(b.words ?? '').trim();
  if (!words || words.length > 1000) fail('bad_args', 'Les mots envoyés manquent.');
  if (p.status === 'done') return json({ ok: true, again: true });
  const { data: msg, error } = await adminDb().from('messages').select('id, status, staff_id').eq('id', await sendOp(p.id, words)).maybeSingle();
  if (error) throw error;
  const m = msg as { id: string; status: string; staff_id: string | null } | null;
  const went = !!m && m.status === 'sent' && m.staff_id === me.id;
  await saveRow(p.id, { status: 'done', decided_at: new Date().toISOString(), result: { words, edited: words !== p.args.words, message_id: m?.id ?? null, sent: went } });
  const told = went && p.args.rdv && words.includes(p.args.rdv.words) ? await toldByHand(me, p.id, p.args.rdv.job_id) : false;
  return json({ ok: true, told });
}
/** the appointment's hours went in a person's text: marked told (so tonight's « Envoyer les heures » does not text him
    again) when it is due — as the person (`tell_list` / `tell_mark` decide who may) */
export async function toldByHand(me: Caller, proposal: string, jobId: string): Promise<boolean> {
  const { data: job } = await me.db.from('jobs').select('id, day').eq('id', jobId).maybeSingle();
  if (!job) return false;
  const { data: list, error } = await me.db.rpc('tell_list', { p_day: String((job as { day: string }).day).slice(0, 10) });
  if (error || !Array.isArray(list)) return false;
  const due = (list as { id: string; kind: string | null; now: { day: string; start: number | null; end: number | null } }[]).find((x) => x.id === jobId);
  if (!due?.kind) return false;
  const { error: e2 } = await me.db.rpc('tell_mark', { p_op: await opOf(proposal, 'tell'), p_marks: [{ id: jobId, how: 'hand', kind: due.kind, day: due.now.day, start: due.now.start, end: due.now.end }] });
  return !e2;
}

/** `{action:'chat_ignore', id}`: the draft and its card put away */
async function ignore(b: Body, req: Request): Promise<Response> {
  const me = await caller(req);
  const p = await ownReply(b, me);
  if (p.status !== 'proposed') return json({ ok: true });
  const at = new Date().toISOString();
  await saveRow(p.id, { status: 'cancelled', error: 'ignored', decided_at: at });
  if (p.args.card_id) {
    const { error } = await adminDb().from('muse_actions').update({ status: 'cancelled', decided_at: at }).eq('id', p.args.card_id).eq('staff_id', me.id).in('status', ['draft', 'proposed']);
    if (error) throw error;
  }
  return json({ ok: true });
}

/** `{action:'pilot_pause', phone | customer_id}` (owner): the pilot leaves that number 12 h (« Pause Muse pour ce client ») */
async function pause(b: Body, req: Request): Promise<Response> {
  const me = await caller(req);
  if (!me.access.owner) fail('not_allowed', 'Seul le propriétaire met le pilote en pause.', 403);
  const digits = isUuid(b.customer_id) ? digitsOf((await fileOf(me.db, String(b.customer_id).toLowerCase()))?.phone) : digitsOf(String(b.phone ?? ''));
  if (!digits) fail('no_phone', 'Ce numéro n’est pas complet.');
  await take(`pause:${digits}`, me.id, 12 * 3600);
  return json({ ok: true, until: new Date(Date.now() + 12 * 3600 * 1000).toISOString() });
}

export const run: ActionRun = async (b, ctx) => {
  if (b.action === 'chat_draft') return b.hold === true || b.hold === false ? hold(b, ctx.req) : draft(b, ctx.at, ctx.req);
  if (b.action === 'chat_sent') return sent(b, ctx.req);
  if (b.action === 'chat_ignore') return ignore(b, ctx.req);
  if (b.action === 'pilot_pause') return pause(b, ctx.req);
  fail('action', 'Action inconnue.');
};
