// (B) The pilot « Muse (auto) » (contract §21.5, errata 1 and 3): built and tested, OFF at release, owner-switched, and
// « Essai » first (it writes what it WOULD send, sends nothing).
//   {action:'auto', text_id} + header `x-muse-auto` = hex HMAC-SHA256(MUSE_AUTO_SECRET, text_id), from `ring` only:
//     checked in constant time, the text noted < 10 min ago, ONE run per text (its id = opOf(text_id, 'pilot')); answered
//     202, the run goes on in the background (`EdgeRuntime.waitUntil`), ≤ 140 s from the wake.
//   {action:'pilot', before?} (an owner): « Pilote automatique », every run and the STOP cards waiting for him.
// It never trusts the webhook: only the number is taken from the `incoming_texts` row; it acts only on GoHighLevel's own
// latest inbound, read AS THE PILOT. Before the model it checks, in this order: one run per number, the wait, its account,
// the files of the number, `sms_ok`, hours, caps, budget, a pause, a person who answered, the inbound itself, the words
// that hand a text to a person, the conversation held by a person. Right before sending (or booking) it checks again the
// mode, its account, the conversation's holder, GoHighLevel (an outbound or a newer inbound since: it does not send) and
// the time. Any lint flag: nothing sent. Owner: E7.
import { json, fail, env, errorRef } from '../../_shared/http.ts';
import { adminDb, caller, settings, type Caller } from '../../_shared/db.ts';
import { hmacHex, safeEqual } from '../../_shared/tokens.ts';
import type { ChatMessage } from '../../_shared/ghl.ts';
import type { ActionRun, Body } from '../handler.ts';
import type { StopCard } from '../cards.ts';
import { opOf, proposalOf, storeProposal, run as buttons, type Proposal } from '../actions.ts';
import type { MuseSettings } from '../db.ts';
import { brake, take, free } from '../lease.ts';
import { metaConfig, safetyId } from '../meta.ts';
import { CEILING_MICROS, monthOf } from '../cost.ts';
import { scrubLine } from '../scrub.ts';
import { knowStreets } from '../streets.ts';
import { callFn } from '../callfn.ts';
import { offerWords, type ServiceLine } from '../tools/book/moments.ts';
import { isUuid, str, int, today, dayStartIso } from '../tools/read/common.ts';
import { lint } from '../chat/lint.ts';
import { readProfile, lintFacts, fillRdv, langOf, PILOT_TOOLS, type Profile } from '../chat/profile.ts';
import { digitsOf, filesOf, nameOf, type ChatFile } from '../chat/who.ts';
import {
  chatSettings, offFor, converse, momentsTool, bookingOf, lastMoments, offersOf, offeredLines, stopCards, stopCard, readChat, spent,
  endQuestion, inboundWords, toldByHand, CHAT_TTL_S, type ChatState
} from '../chat/draft.ts';
import { handOffOfAll, inHours, repliesCapped, mayBookMore, modelMs, maySend, latestInbound, RUN_MS, SEND_MS, type ChatCfg, type Done, type HandOff } from './caps.ts';
import { botCaller } from './bot.ts';
import { pushOwners, textOwners, HANDOFF_WORDS, SECOND_READ_WORDS } from './push.ts';
import { secondRead, type Check } from './check.ts';
import { addTokens } from '../cost.ts';

/** how a run ended (`muse_questions.outcome`, §21.5) */
export type Outcome =
  | 'replied' | 'booked' | 'handoff' | 'shadow' | 'quiet' | 'capped' | 'budget' | 'unverified' | 'human' | 'off' | 'bot_off'
  | 'unknown_number' | 'sms_off' | 'busy' | 'error' | 'second_read';
interface End { outcome: Outcome; reason?: string | null; answer?: string | null; error?: string | null }

/** one run: its row, the number, its wake, what it learned on the way */
interface Run {
  id: string; digits: string; at: number;
  row: Record<string, unknown>;
  bot: Caller | null; file: ChatFile | null; inbound: ChatMessage | null;
  /** the leases it holds (freed at the end) */
  holds: Set<string>;
}

/** one run per number at a time; the conversation held while it works (errata 1) */
const LEASE_S = 150;
/** a person's text in the last 12 h keeps the pilot out (§21.5) */
const HUMAN_MS = 12 * 3600_000;
/** the wake of a text noted more than 10 min ago is refused */
const WAKE_MS = 10 * 60_000;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms)));
const phoneOf = (digits: string) => `+1${digits}`;

/* ———————————— the wake (`ring` only) ———————————— */

/** the background of the platform (`EdgeRuntime.waitUntil`, the stack's shim in tests/stack/functions.ts); without one
    the promise simply runs */
function background(p: Promise<void>): void {
  const er = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
  if (er) er.waitUntil(p); else p.catch(() => undefined);
}

async function wake(b: Body, req: Request, at: number): Promise<Response> {
  const textId = isUuid(b.text_id) ? String(b.text_id).toLowerCase() : '';
  const secret = env('MUSE_AUTO_SECRET');
  const sig = (req.headers.get('x-muse-auto') ?? '').toLowerCase();
  if (!textId || !secret || !safeEqual(sig, await hmacHex(secret, textId))) fail('bad_sig', 'Signature refusée.', 403);
  // only the number of the row: its words and its name are the webhook's, never used
  const { data, error } = await adminDb().from('incoming_texts').select('phone, at').eq('id', textId).maybeSingle();
  if (error) throw error;
  const t = data as { phone: string; at: string } | null;
  if (!t || Date.now() - Date.parse(t.at) > WAKE_MS) fail('not_found', 'Ce texto n’est plus là.', 404);
  const digits = digitsOf(t.phone);
  const { muse, chat } = await chatSettings();
  if (!digits || !muse.on || chat.auto.mode === 'off' || !chat.bot_staff) return json({ ok: true, off: true }, 202);
  const id = await opOf(textId, 'pilot');
  const { data: made, error: e2 } = await adminDb().from('muse_questions')
    .upsert({ id, staff_id: chat.bot_staff, actor: 'pilot', question: '[texto reçu]', model: metaConfig().model, effort: muse.effort }, { onConflict: 'id', ignoreDuplicates: true })
    .select('id');
  if (e2) throw e2;
  if (!((made ?? []) as unknown[]).length) return json({ ok: true, run: id, again: true }, 202);
  background(pilot({ id, digits, at, row: {}, bot: null, file: null, inbound: null, holds: new Set() }));
  return json({ ok: true, run: id }, 202);
}

/** the run, whatever happens: its outcome written, its leases given back */
async function pilot(r: Run): Promise<void> {
  let end: End;
  try { end = await decide(r); }
  catch (e) {
    const ref = errorRef();
    console.error(`[${ref}] muse pilot`, String((e as Error)?.message || e).slice(0, 300));
    end = { outcome: 'error', reason: 'server', error: ref };
  }
  for (const key of r.holds) await free(key, key.startsWith('chat:') ? r.bot!.id : r.id);
  // moments this run found but never sent (a hand-off, « Essai », a person, an error…): never offered, never booked later
  // (review-chats F5)
  if (end.outcome !== 'replied') {
    try {
      await adminDb().from('muse_actions').update({ status: 'cancelled', error: 'not_sent', decided_at: new Date().toISOString() })
        .eq('question_id', r.id).eq('kind', 'auto_booking').eq('status', 'draft');
    } catch (e) { console.error('muse pilot moments', String((e as Error)?.message || e).slice(0, 200)); }
  }
  try {
    await endQuestion(r.id, { ...r.row, outcome: end.outcome, reason: end.reason ?? null, answer: end.answer ?? null, error: end.error ?? null, finish: end.outcome === 'error' ? 'error' : 'stop' });
  } catch (e) { console.error('muse pilot end', String((e as Error)?.message || e).slice(0, 200)); }
}

/* ———————————— what it may do, in order ———————————— */

async function decide(r: Run): Promise<End> {
  if (!(await take(`auto:${r.digits}`, r.id, LEASE_S))) return { outcome: 'busy' };
  r.holds.add(`auto:${r.digits}`);
  const { muse, chat } = await chatSettings();
  if (!muse.on || chat.auto.mode === 'off') return { outcome: 'off', reason: 'mode' };
  // somebody may answer first (`wait_s`), never past what the run still needs
  await sleep(Math.min(chat.auto.wait_s * 1000, RUN_MS - (Date.now() - r.at) - 60_000));
  const bot = await botCaller(chat.bot_staff);
  if (!bot || offFor(muse, bot.access)) return { outcome: 'bot_off' };
  r.bot = bot;
  const files = await filesOf(bot.db, r.digits);
  if (!files.length) return { outcome: 'unknown_number' };
  if (files.length > 1) return handOff(r, chat, 'shared', null);
  const file = r.file = files[0];
  r.row.customer_id = file.id;
  if (file.sms_ok === false) return { outcome: 'sms_off' };
  if (!inHours(new Date(), chat.auto.hours)) return { outcome: 'quiet' };
  const done = await doneSoFar(r.digits, file.id, chat);
  if (repliesCapped(done, chat.auto.caps)) return { outcome: 'capped' };
  if (await overBudget(muse, chat)) return { outcome: 'budget' };
  if (await paused(r.digits)) return { outcome: 'off', reason: 'pause' };

  const conv = await readChat(bot.jwt, file, r.digits);
  if (conv.status !== 'ok') return { outcome: 'error', reason: 'texts' };
  if (await personAnswered(bot, file.id, conv.messages)) return { outcome: 'human' };
  const inbound = r.inbound = latestInbound(conv.messages);
  if (!inbound) return { outcome: 'unverified' };
  await setQuestion(r.id, inboundWords(inbound));

  // the words that hand a text to a person, in code (never the model's call), in EVERY text he sent since our last one
  // (« Je dois annuler » then « Merci »: review-chats F3)
  const why = handOffOfAll(conv.messages) ?? (file.lat == null || file.lng == null ? 'no_position' : null);
  if (why === 'stop') await stopCards({ file, owners: await textOwners(true), group: await opOf(r.id, 'stop'), actor: 'pilot', question_id: r.id, previewer: bot });
  if (why) return handOff(r, chat, why, null);
  // a person holds the conversation (its window or its sheet is open): it stays out
  if (!(await take(`chat:${r.digits}`, bot.id, LEASE_S))) return { outcome: 'human', reason: 'open' };
  r.holds.add(`chat:${r.digits}`);
  const ms = modelMs(Date.now() - r.at);
  if (!ms) return { outcome: 'error', reason: 'time' };

  const lang = langOf(file, inbound.body ?? '');
  // the streets of our own files, before the conversation is scrubbed into the profile (§12)
  await knowStreets();
  const profile = await readProfile(bot.db, { file, others: files, messages: conv.messages, bot: bot.id, lang });
  const s: ChatState = {
    me: bot, kind: 'auto_booking', profile, digits: r.digits, contact: null, booked: false,
    owner: { staff_id: bot.id, actor: 'pilot', question_id: r.id, session: null, tainted: { via: 'chat', quote: scrubLine(inbound.body ?? '', 140) || null }, private: false },
    inbound: conv.messages.filter((m) => m.dir === 'in').slice(-5).map((m) => m.body ?? ''),
    moments: await lastMoments(bot.id, 'auto_booking', r.digits, file.id)
  };
  const asked: { book?: number; handoff?: string } = {};
  const tools = PILOT_TOOLS.filter((t) => t.function.name !== 'book' || mayBookAlone(chat, done, profile));
  const safety = await safetyId(`cust:${file.id}`, env('MUSE_SALT'));
  const talk = await converse({
    profile, mode: 'pilot', tools, extra: offeredLines(s),
    run: {
      moments: (a) => momentsTool(s, a),
      book: (a) => { asked.book = int(a.offer) ?? -1; return Promise.resolve({ model: { ok: true }, end: true }); },
      hand_off: (a) => { asked.handoff = str(a.reason, 200) ?? ''; return Promise.resolve({ model: { ok: true }, end: true }); }
    },
    safety, effort: muse.effort,
    deadline: Date.now() + ms, rounds: 4, ceiling: CEILING_MICROS.pilot
  });
  r.row = { ...r.row, tokens_in: talk.tokens.in, tokens_cached: talk.tokens.cached, tokens_out: talk.tokens.out, tokens_reasoning: talk.tokens.reasoning, cost_micros: talk.cost, tools: talk.tools };
  if (talk.error) return { outcome: 'error', reason: talk.error };
  if (asked.handoff !== undefined) return handOff(r, chat, 'asked', asked.handoff ? scrubLine(asked.handoff, 200) : null);
  if (asked.book !== undefined) return booked(r, s, chat, done, asked.book);
  if (!talk.words) return handOff(r, chat, 'model', null);
  // the lint on the model's words (before `{rdv}` and the signature): any flag, nothing is sent
  const flags = lint(talk.words, lintFacts(profile, offersOf(s.moments)));
  if (flags.length) return handOff(r, chat, 'lint', talk.words, flags.map((f) => f.flag).join(','));
  const filled = fillRdv(talk.words, profile);
  const words = `${filled.words}\n${chat.auto.sign}`;
  // the SECOND READ (errata 15): a separate short call reads the words against the rules before anything goes (« Essai »
  // too); not ok, a fault, 8 s or an answer that is not its JSON → nothing is sent. Its cost is the run's (the budget)
  const check = await secondRead({
    words: filled.words, inbound: inbound.body ?? '',
    prices: profile.garage.services.filter((x) => x.cents != null).map((x) => `${x.name} : ${moneyOf(x.cents!, profile.lang)} + taxes`),
    offers: offersOf(s.moments).map((o) => offerWords(o, profile.garage.blocks, profile.lang, null)),
    // ERRATA 25: the customer's first name on file (never the company's), or null
    first: file.first_name?.trim() || null
  }, { safety, deadline: r.at + RUN_MS - SEND_MS });
  const tokens = addTokens(talk.tokens, check.tokens);
  r.row = { ...r.row, tokens_in: tokens.in, tokens_cached: tokens.cached, tokens_out: tokens.out, tokens_reasoning: tokens.reasoning, cost_micros: talk.cost + check.cost };
  if (!check.ok) return stopped(r, chat, check, words);
  return reply(r, s, words, filled.job?.id ?? null);
}

/** the second read said no (or could not say yes): nothing sent, the owners told in « En vrai », the words kept in the log */
async function stopped(r: Run, chat: ChatCfg, check: Check, words: string): Promise<End> {
  if (chat.auto.mode === 'on') {
    const who = r.file ? nameOf(r.file) : `${r.digits.slice(0, 3)} ${r.digits.slice(3, 6)}-${r.digits.slice(6)}`;
    await pushOwners(who, `Muse te laisse ce texto : ${SECOND_READ_WORDS}`, phoneOf(r.digits));
  }
  const reason = check.why === 'no' ? `check_no:${check.reasons.join(' | ')}` : `check_${check.why}`;
  return { outcome: 'second_read', reason: reason.slice(0, 300), answer: words };
}
const moneyOf = (c: number, lang: 'fr' | 'en') => (lang === 'en' ? `$${(c / 100).toFixed(2)}` : `${(c / 100).toFixed(2).replace('.', ',')} $`);

/** no reply: the owners are told on their phone (never in « Essai »), the words it had are kept in the log */
async function handOff(r: Run, chat: ChatCfg, why: HandOff, words: string | null, detail?: string): Promise<End> {
  if (chat.auto.mode === 'on') {
    const who = r.file ? nameOf(r.file) : `${r.digits.slice(0, 3)} ${r.digits.slice(3, 6)}-${r.digits.slice(6)}`;
    await pushOwners(who, `Muse te laisse ce texto : ${HANDOFF_WORDS[why]}`, phoneOf(r.digits));
  }
  return { outcome: 'handoff', reason: detail ? `${why}:${detail}` : why, answer: words };
}

/** the replies and bookings the pilot already made (« Essai » counts as it would have: the caps act the same) */
async function doneSoFar(digits: string, customer: string, chat: ChatCfg): Promise<Done> {
  const now = Date.now();
  const day0 = Date.parse(dayStartIso(today()));
  const since = Math.min(now - 24 * 3600_000, day0, now - chat.auto.caps.booking_per_customer_days * 24 * 3600_000);
  const { data, error } = await adminDb().from('muse_actions').select('kind, target, created_at').eq('actor', 'pilot')
    .in('kind', ['auto_reply', 'auto_booking']).in('status', ['done', 'shadow']).gte('created_at', new Date(since).toISOString()).limit(5000);
  if (error) throw error;
  const rows = (data ?? []) as { kind: string; target: { digits?: string; customer_id?: string } | null; created_at: string }[];
  const at = (x: { created_at: string }) => Date.parse(x.created_at);
  return {
    number_day: rows.filter((x) => x.target?.digits === digits && at(x) >= now - 24 * 3600_000).length,
    day: rows.filter((x) => at(x) >= day0).length,
    bookings_day: rows.filter((x) => x.kind === 'auto_booking' && at(x) >= day0).length,
    customer_booked: rows.some((x) => x.kind === 'auto_booking' && x.target?.customer_id === customer && at(x) >= now - chat.auto.caps.booking_per_customer_days * 24 * 3600_000)
  };
}
/** the pilot's share of the month spent, or the garage's ceiling reached (one push a month when its share is reached) */
async function overBudget(muse: MuseSettings, chat: ChatCfg): Promise<boolean> {
  if (await spent() >= muse.budget_usd * 1_000_000) return true;
  if (await spent('pilot') < chat.auto.budget_usd * 1_000_000) return false;
  if (chat.auto.mode === 'on' && await brake(`muse:pilot:budget:${monthOf()}`, 40 * 24 * 3600, 1)) {
    await pushOwners('Muse (auto)', `Le pilote automatique a atteint son budget du mois (${chat.auto.budget_usd} $ US) : il se repose jusqu’au 1er.`, 'pilote');
  }
  return true;
}
/** « Pause Muse pour ce client » (12 h, `pilot_pause`) */
async function paused(digits: string): Promise<boolean> {
  const { data, error } = await adminDb().from('muse_leases').select('until').eq('key', `pause:${digits}`).maybeSingle();
  if (error) throw error;
  return !!data && Date.parse((data as { until: string }).until) > Date.now();
}
/** a person answered in the last 12 h: a person's text kept here (`messages`, their staff id), or a text in GoHighLevel
    that none of the garage's automatic sends made (typed in GoHighLevel's own app) — as the pilot reads them */
async function personAnswered(bot: Caller, customer: string, messages: readonly ChatMessage[]): Promise<boolean> {
  const since = Date.now() - HUMAN_MS;
  const { data, error } = await bot.db.from('messages').select('staff_id, provider_ref').eq('customer_id', customer).gte('created_at', new Date(since).toISOString()).limit(500);
  if (error) throw error;
  const rows = (data ?? []) as { staff_id: string | null; provider_ref: string | null }[];
  if (rows.some((m) => m.staff_id && m.staff_id !== bot.id)) return true;
  const ours = new Set(rows.map((m) => m.provider_ref).filter(Boolean));
  return messages.some((m) => m.dir === 'out' && m.at && Date.parse(m.at) >= since && !ours.has(m.id));
}
/** the run's question: GoHighLevel's words once read (« [photo] » when it has none) */
async function setQuestion(id: string, words: string): Promise<void> {
  const { error } = await adminDb().from('muse_questions').update({ question: words }).eq('id', id);
  if (error) throw error;
}

/* ———————————— right before sending (errata 1) ———————————— */

/** the mode now (« Essai » or « En vrai »); null = switched off meanwhile */
async function modeNow(): Promise<'shadow' | 'on' | null> {
  const { muse, chat } = await chatSettings();
  return muse.on && chat.auto.mode !== 'off' ? chat.auto.mode : null;
}
/** its account, the conversation's holder, GoHighLevel and the time, again: null = it may go */
async function stillMine(r: Run, chat: ChatCfg): Promise<End | null> {
  const bot = await botCaller(chat.bot_staff);
  if (!bot) return { outcome: 'bot_off' };
  if (!(await take(`chat:${r.digits}`, bot.id, LEASE_S))) return { outcome: 'human', reason: 'open' };
  const conv = await readChat(bot.jwt, r.file, r.digits);
  if (conv.status !== 'ok') return { outcome: 'error', reason: 'texts' };
  const since = Date.parse(r.inbound!.at ?? '');
  if (conv.messages.some((m) => m.id !== r.inbound!.id && m.at && Date.parse(m.at) > since)) return { outcome: 'human', reason: 'answered' };
  if (!maySend(Date.now() - r.at)) return { outcome: 'error', reason: 'time' };
  return null;
}

/** the reply: « Essai » keeps the exact words; « En vrai » sends them as the pilot, with the run's op */
async function reply(r: Run, s: ChatState, words: string, rdvJob: string | null): Promise<End> {
  const { chat } = await chatSettings();
  const mode = await modeNow();
  if (!mode) return { outcome: 'off', reason: 'mode', answer: words };
  const stop = await stillMine(r, chat);
  if (stop) return { ...stop, answer: words };
  const target = { customer_id: r.file!.id, digits: r.digits };
  const args = { words, basis: r.inbound!.id };
  if (mode === 'shadow') {
    await storeProposal(s.owner, { kind: 'auto_reply', args, preview: null, basis: { message: r.inbound!.id }, target, status: 'shadow', ttl_s: CHAT_TTL_S });
    return { outcome: 'shadow', reason: 'reply', answer: words };
  }
  const p = await storeProposal(s.owner, { id: await opOf(r.id, 'reply-row'), kind: 'auto_reply', args, preview: null, basis: { message: r.inbound!.id }, target, ttl_s: CHAT_TTL_S });
  const a = await callFn(s.me.jwt, 'conversation', { action: 'send', customer_id: r.file!.id, message: words, op: await opOf(r.id, 'reply') }, 25_000);
  const went = a.status === 'sent';
  await adminDb().from('muse_actions').update({ status: went ? 'done' : 'refused', error: went ? null : String(a.code ?? a.status ?? 'error'), result: { status: a.status ?? null }, decided_at: new Date().toISOString() }).eq('id', p.id);
  if (!went) return { outcome: 'error', reason: 'send', answer: words };
  // the moments this reply carried are now offered to him: the next run may book one (review-chats F5)
  if (s.moments?.status === 'draft') {
    const { error } = await adminDb().from('muse_actions').update({ target: { ...s.moments.target, sent: true } }).eq('id', s.moments.id);
    if (error) throw error;
  }
  if (rdvJob) await toldByHand(s.me, p.id, rdvJob);
  return { outcome: 'replied', answer: words };
}

/* ———————————— « Réserver seul » (§21.5) ———————————— */

/** may it book this customer alone: « Réserver seul » on, the caps, exactly one car, no coming appointment */
function mayBookAlone(chat: ChatCfg, done: Done, p: Profile): boolean {
  const c = p.customer;
  return chat.auto.book && mayBookMore(done, chat.auto.caps) && !!c && c.cars.length === 1 && c.coming.length === 0;
}

/** the moment the customer accepted, booked by the pilot: an offer of this run or of its previous one (24 h), still
    offered, measured when « Vraies routes » is on, its services in the pilot's list (default: a fixed price), list prices,
    never `force` — then the booking kind's own « Confirmer » as the pilot: `book_job` (its row `running` meanwhile, so the
    job says « Réservé par Muse (auto) ») and the booking confirmation at once, which IS the reply */
async function booked(r: Run, s: ChatState, chat: ChatCfg, done: Done, n: number): Promise<End> {
  if (!mayBookAlone(chat, done, s.profile)) return handOff(r, chat, 'book', null);
  const offer = offersOf(s.moments).find((o) => o.n === n);
  const roads = (await settings()).booking?.roads_on === true;
  const lines = ((s.moments?.args as { services?: ServiceLine[] } | undefined)?.services ?? []);
  const allowed = chat.auto.services;
  if (!offer || (roads && offer.unmeasured) || !lines.length || lines.some((l) => (allowed ? !allowed.includes(l.service_id) : l.unit_cents == null))) {
    return handOff(r, chat, 'book', null);
  }
  const got = await bookingOf(s, n);
  if (!got.ok) return handOff(r, chat, 'book', null);
  const words = `Réservation : ${offerWords(offer, s.profile.garage.blocks, s.profile.lang, null)} — ${lines.map((l) => l.name).join(', ')}`;
  const mode = await modeNow();
  if (!mode) return { outcome: 'off', reason: 'mode', answer: words };
  const stop = await stillMine(r, chat);
  if (stop) return { ...stop, answer: words };
  if (mode === 'shadow') {
    await adminDb().from('muse_actions').update({ status: 'shadow' }).eq('id', got.p.id);
    return { outcome: 'shadow', reason: 'book', answer: words };
  }
  const res = await buttons({ action: 'confirm', id: got.p.id }, { req: new Request('http://muse.local/', { method: 'POST', headers: { authorization: `Bearer ${s.me.jwt}` } }), at: Date.now() });
  const a = await res.json() as { ok?: boolean; text?: { status?: string; message?: string } };
  if (!a.ok) return handOff(r, chat, 'book', words);
  const sent = a.text?.status === 'sent';
  await pushOwners(nameOf(r.file!), `Muse a réservé ${nameOf(r.file!)} : ${words.replace(/^Réservation : /, '')}${sent ? '' : ' (le texto de confirmation n’est pas parti)'}`, phoneOf(r.digits));
  return sent ? { outcome: 'booked', answer: a.text?.message ?? words } : { outcome: 'handoff', reason: 'book_text', answer: words };
}

/* ———————————— « Pilote automatique » (the owner's list) ———————————— */

/** one run as the list shows it */
export interface PilotRun {
  id: string; at: string; customer_id: string | null; name: string | null; words: string; outcome: Outcome | null; reason: string | null;
  sent: string | null; job_id: string | null; running: boolean;
}
export interface PilotList { ok: true; mode: string; shadow_since: string | null; runs: PilotRun[]; stops: StopCard[]; more: boolean }
const PAGE = 100;
/** a row with no end after 3 min was cut by the platform (§5.3.7) */
const CUT_MS = 3 * 60_000;

async function list(b: Body, req: Request): Promise<Response> {
  const me = await caller(req);
  if (!me.access.owner) fail('not_allowed', 'Seul le propriétaire voit le pilote automatique.', 403);
  const { chat } = await chatSettings();
  let q = adminDb().from('muse_questions').select('id, created_at, customer_id, question, outcome, reason, answer, ended_at')
    .eq('actor', 'pilot').order('created_at', { ascending: false }).limit(PAGE);
  if (typeof b.before === 'string' && !Number.isNaN(Date.parse(b.before))) q = q.lt('created_at', b.before);
  const { data, error } = await q;
  if (error) throw error;
  const rows = (data ?? []) as Record<string, any>[];
  const ids = rows.map((x) => x.id);
  const { data: acts, error: e2 } = ids.length
    ? await adminDb().from('muse_actions').select('question_id, kind, target').in('question_id', ids).eq('kind', 'auto_booking')
    : { data: [], error: null };
  if (e2) throw e2;
  const jobOf = new Map(((acts ?? []) as { question_id: string; target: { job_id?: string } }[]).filter((x) => x.target?.job_id).map((x) => [x.question_id, x.target.job_id!]));
  const stops = await stopsFor(me);
  const names = await namesOf(me, [...rows.map((x) => x.customer_id), ...stops.map((p) => p.target.customer_id)].filter(Boolean));
  const runs: PilotRun[] = rows.map((x) => {
    const late = !x.ended_at && Date.now() - Date.parse(x.created_at) > CUT_MS;
    return {
      id: x.id, at: x.created_at, customer_id: x.customer_id ?? null, name: names.get(x.customer_id)?.name ?? null, words: x.question,
      outcome: late ? 'error' : x.outcome ?? null, reason: late ? 'cut' : x.reason ?? null, sent: x.answer ?? null,
      job_id: jobOf.get(x.id) ?? null, running: !x.ended_at && !late
    };
  });
  const cards = stops.flatMap((p) => { const f = names.get(p.target.customer_id!); return f ? [stopCard(p, f)] : []; });
  return json({ ok: true, mode: chat.auto.mode, shadow_since: chat.auto.shadow_since, runs, stops: cards, more: rows.length === PAGE } satisfies PilotList);
}
/** the STOP cards waiting for this owner (« Pilote automatique » shows them at the top) */
async function stopsFor(me: Caller): Promise<Proposal<any, any>[]> {
  const { data, error } = await adminDb().from('muse_actions').select('*').eq('staff_id', me.id).eq('kind', 'customer')
    .not('target->>group', 'is', null).eq('status', 'proposed').gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(20);
  if (error) throw error;
  return ((data ?? []) as Record<string, any>[]).map((x) => proposalOf<any, any>(x));
}
/** the customers' names, as the owner reads them */
async function namesOf(me: Caller, ids: string[]): Promise<Map<string, ChatFile & { name: string }>> {
  if (!ids.length) return new Map();
  const { data, error } = await me.db.from('customers').select('id, first_name, last_name, company').in('id', [...new Set(ids)]);
  if (error) throw error;
  return new Map(((data ?? []) as ChatFile[]).map((c) => [c.id, { ...c, name: nameOf(c) }]));
}

export const run: ActionRun = async (b, ctx) => {
  if (b.action === 'auto') return wake(b, ctx.req, ctx.at);
  if (b.action === 'pilot') return list(b, ctx.req);
  fail('action', 'Action inconnue.');
};
