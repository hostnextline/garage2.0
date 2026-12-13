// A question to Muse (contract §5.1 `ask` and `stop`, §5.3, §6, §13): the checks in order (who, Muse on for the role,
// the body, the brakes, the month's budget, one question at a time), the row, then the rounds with Meta — words streamed
// to the app as they come, the tools Meta calls run AS THE PERSON (4 at a time), their `model` part scrubbed and clipped
// before it goes back, their cards and screens to the app only — until Meta stops, a limit cuts it (8 rounds, 24 tool
// calls, 120 000 characters of results, 5 proposals, 0.50 $ US, 140 s) or « Arrêter » stops it. Owner: E1.
import { CORS, Fail, env, errorRef, fail, json, refusalOf, withTimeout } from '../_shared/http.ts';
import { adminDb, caller, type Caller } from '../_shared/db.ts';
import type { ActionRun, Body } from './handler.ts';
import type { MuseBudget, MuseEvent, MuseFault, MuseFinish, MuseLang, MuseUsage, MuseWhere } from './events.ts';
import type { Card } from './cards.ts';
import { asPerson, isAdmin, museSettings, roleOn, type MuseSettings } from './db.ts';
import { brake, free, secondsToNextWindow, take } from './lease.ts';
import { MetaFault, metaConfig, museModel, round, safetyId, type ContentPart, type MetaMessage, type MetaTool, type ToolCall } from './meta.ts';
import { RULES, contextMessage, historyMessages, nowWords } from './prompt.ts';
import { monthRows, pastTurns, pruneDaily } from './history.ts';
import { CEILING_MICROS, NO_TOKENS, addTokens, budgetState, costMicros, spendOf, tokensOf, usdOf, type Tokens } from './cost.ts';
import { CORE, PACK_NAMES, PACK_TOOLS, choosePacks, isPack, toolNames, withPack, type PackName } from './packs.ts';
import { clipJson, scrubDeep, scrubText } from './scrub.ts';
import { knowStreets } from './streets.ts';
import { inherit, kept, newTaint, overLimit } from './taint.ts';
import { offeredTo, seen, type Ctx, type Pack, type Tool } from './tools/registry.ts';
import { TOOLS as READ_TOOLS } from './tools/read/index.ts';
import { TOOLS as APP_TOOLS } from './tools/app.ts';
import { TOOLS as ACT_TOOLS } from './tools/act/index.ts';
import { TOOLS as HEALTH_TOOLS } from './tools/admin/health.ts';
import { TOOLS as SETTING_TOOLS } from './tools/admin/settings.ts';
import { TOOLS as REQUEST_TOOLS } from './tools/admin/requests.ts';

// the model is checked when the function loads: a « contributor » id never runs (§2)
museModel();

/** every tool of every owner (§20.2: E2 reading, the app's own, the back office; E3 booking and changing — importing
    them defines their kinds for « Confirmer »); `more_tools` is made per question (it changes that question's packs) */
const ALL_TOOLS: readonly Tool[] = [...READ_TOOLS, ...APP_TOOLS, ...ACT_TOOLS, ...HEALTH_TOOLS, ...SETTING_TOOLS, ...REQUEST_TOOLS];

/** the packs of a tool as packs.ts says them (§7.0: the one list the questions follow) */
function packsOfName(name: string): Pack[] {
  if ((CORE as readonly string[]).includes(name)) return ['core'];
  return PACK_NAMES.filter((p) => PACK_TOOLS[p].includes(name));
}
const TOOL_BY_NAME = new Map<string, Tool>();
for (const t of ALL_TOOLS) {
  if (TOOL_BY_NAME.has(t.name)) throw new Error(`muse: the tool ${t.name} is defined twice`);
  // a tool's own `pack` differing from packs.ts changes nothing (packs.ts decides) but is a mistake to fix: said in the log
  const want = packsOfName(t.name).sort().join(','), said = [...t.pack].sort().join(',');
  if (want !== said) console.error(`muse: the tool ${t.name} says packs [${said}], packs.ts says [${want || 'none: never offered'}]`);
  TOOL_BY_NAME.set(t.name, t);
}

/** every tool as Meta reads it (name, description, parameters) and its packs: what tests/tools/muse-eval.mjs offers Meta,
    so the eval measures the real descriptions (`more_tools` is said per question: here as the admin sees it) */
export function catalog(): { name: string; pack: readonly Pack[]; description: string; params: unknown }[] {
  const admin = { admin: true, question: { private: false, photos: [] } } as unknown as Ctx;
  return [...ALL_TOOLS, moreTools(admin, { packs: [] }, () => [])].map((t) => ({ name: t.name, pack: t.pack, description: t.description, params: t.params }));
}

/** the limits of one question (§5.3.5, §13) */
export const LIMITS = { rounds: 8, calls: 24, resultChars: 120_000, resultCharsEach: 12_000, ms: 140_000, parallel: 4 } as const;
/** the brakes of a person and of the garage (§13) */
const BRAKES = { hour: 30, day: 150, photosHour: 20, garageHour: 200 } as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PHOTO_PREFIX = 'data:image/jpeg;base64,';
const PHOTO_MAX_BYTES = 1.5 * 1024 * 1024;

/** the question as the app sent it, checked (§5.1, §5.3.1) */
interface Asked { session: string; question: string; photos: string[]; where: MuseWhere; lang: MuseLang; base: string; stream: boolean }

/** the ids of « where » that are ids; the path without its query */
function whereOf(v: unknown): MuseWhere {
  const w = v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
  const out: MuseWhere = { path: typeof w.path === 'string' ? w.path.split('?')[0].slice(0, 200) : '' };
  for (const k of ['job_id', 'customer_id', 'vehicle_id', 'invoice_id', 'truck_id', 'text_id', 'call_id'] as const) {
    if (typeof w[k] === 'string' && UUID.test(w[k] as string)) out[k] = (w[k] as string).toLowerCase();
  }
  if (typeof w.day === 'string' && DAY.test(w.day)) out.day = w.day;
  return out;
}

/** the body of `ask`, or its refusal (§3.5 words) */
function readAsk(b: Body, me: Caller): Asked {
  const question = typeof b.question === 'string' ? b.question.trim() : '';
  if (!question) fail('empty', 'Écris ta question.');
  if (question.length > 4000) fail('too_long', 'Ta question est trop longue (4000 caractères au plus).');
  const photos = Array.isArray(b.photos) ? b.photos : [];
  if (photos.length > 3) fail('photos_many', '3 photos au plus par question.');
  for (const p of photos) {
    if (typeof p !== 'string' || !p.startsWith(PHOTO_PREFIX)) fail('photo_type', 'Ce format de photo n’est pas lu. Prends la photo avec l’appareil photo.');
    const b64 = p.length - PHOTO_PREFIX.length;
    if (Math.floor(b64 * 3 / 4) > PHOTO_MAX_BYTES) fail('photo_too_big', 'Cette photo est trop lourde, même réduite. Essaie une autre photo.', 413);
  }
  const session = typeof b.session === 'string' && UUID.test(b.session) ? b.session.toLowerCase() : crypto.randomUUID();
  const lang: MuseLang = b.lang === 'en' || b.lang === 'fr' ? b.lang : me.access.lang === 'en' ? 'en' : 'fr';
  const base = typeof b.base === 'string' && /^https?:\/\/\S{1,300}$/.test(b.base) ? b.base : '';
  return { session, question, photos: photos as string[], where: whereOf(b.where), lang, base, stream: b.stream !== false };
}

/** « vers 15 h 00 » in Montréal, `s` seconds from now */
function clockIn(s: number, lang: MuseLang): string {
  const at = new Date(Date.now() + s * 1000);
  const [h, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format(at).split(':');
  return lang === 'en' ? `${h}:${m}` : `${Number(h)} h ${m}`;
}

/** the brakes (§13): a person's hour and day, their photos, then the whole garage's hour; `busy` 429. The panel words
    `busy` by its `retry_after` (§3.5): ≤ 60 s « Réessaie dans {n} s » (Meta), more « vers {heure} » (the person's own
    brake), none « un peu plus tard » (the garage's) */
async function brakes(me: Caller, photos: number, lang: MuseLang): Promise<void> {
  const person = async (key: string, window: number, max: number) => {
    if (await brake(key, window, max)) return;
    const wait = secondsToNextWindow(window);
    fail('busy', `Tu as posé beaucoup de questions cette heure-ci. Réessaie vers ${clockIn(wait, lang)}.`, 429, { retry_after: wait });
  };
  await person(`muse:q:${me.id}`, 3600, BRAKES.hour);
  await person(`muse:qd:${me.id}`, 86400, BRAKES.day);
  for (let i = 0; i < photos; i++) await person(`muse:photo:${me.id}`, 3600, BRAKES.photosHour);
  if (!(await brake('muse:all', 3600, BRAKES.garageHour))) {
    fail('busy', 'Muse a reçu beaucoup de questions cette heure-ci. Réessaie un peu plus tard.', 429);
  }
}

/** Meta's refusals in the person's words (§3.5): the owner is told what to do */
function faultWords(code: string, owner: boolean, fallback: string): string {
  if (code === 'muse_key') return owner ? 'Meta refuse la clé de Muse : remets la clé MUSE_KEY dans Supabase (Edge Functions → Secrets).' : 'Muse n’est pas branché correctement. Le propriétaire est averti.';
  if (code === 'muse_billing') return owner ? 'Le compte Meta n’a plus de crédit : ajoute du crédit sur dev.meta.ai.' : 'Muse est en pause (compte Meta).';
  return fallback;
}

/* ———————————— « where », read as the person (§5.3.3) ———————————— */

const initial = (s: unknown) => (typeof s === 'string' && s.trim() ? ` ${s.trim()[0].toUpperCase()}.` : '');
const nameOf = (c: Record<string, unknown> | null | undefined): string =>
  c ? (`${String(c.first_name ?? '').trim()}${initial(c.last_name)}`.trim() || String(c.company ?? '').trim()) : '';
const carOf = (v: Record<string, unknown> | null | undefined): string =>
  v ? [v.make, v.model, v.year].map((x) => String(x ?? '').trim()).filter(Boolean).join(' ') : '';
const BLOCK: Record<string, Record<MuseLang, string>> = {
  am: { fr: 'matin', en: 'morning' }, pm: { fr: 'après-midi', en: 'afternoon' }, eve: { fr: 'soir', en: 'evening' }, day: { fr: 'dans la journée', en: 'during the day' }
};
function dayWords(day: string, lang: MuseLang): string {
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-CA' : 'fr-CA', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${day}T12:00:00Z`));
}
const clockOf = (iso: string, lang: MuseLang) => nowWords(new Date(iso), lang).split(', ').pop() ?? '';

async function one(ctx: Ctx, table: string, select: string, id: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await ctx.me.db.from(table).select(select).eq('id', id).maybeSingle();
  if (error) throw error;
  return (data as Record<string, unknown> | null) ?? null;
}
/** the file a number belongs to, as the person may see it (never the number itself in the words) */
async function fileOfPhone(ctx: Ctx, phone: unknown): Promise<Record<string, unknown> | null> {
  const digits = String(phone ?? '').replace(/\D/g, '').slice(-10);
  if (digits.length < 10) return null;
  const { data, error } = await ctx.me.db.from('customers').select('id, first_name, last_name, company, created_by')
    .like('phone_digits', `%${digits}`).is('deleted_at', null).limit(2);
  if (error) throw error;
  return data?.length === 1 ? data[0] as Record<string, unknown> : null;
}

/** a name read from its column (a customer's, a vehicle's): scrubbed as a name, never as a street (ERRATA 55) */
const asName = (s: string): string => scrubText(s, { names: true });

/** each id of « where » read AS THE PERSON into words; an id they may not read is dropped; the ids kept are « named »
    (§10.4); a customer's or a colleague's words read here mark the question (§10.3). Scrubbed piece by piece (ERRATA 55):
    the path (it may hold a search the person typed) and a car's words as free text, a name as a name (« la fiche de
    Louis H. », never « la fiche de [rue] »); the rest is our own words, ids, numbers and days */
async function readWhere(ctx: Ctx, w: MuseWhere): Promise<{ kept: MuseWhere; line: string | null }> {
  const fr = ctx.lang === 'fr';
  const kept: MuseWhere = { path: w.path };
  const parts: string[] = [];
  const keep = (k: keyof MuseWhere, id: string) => { (kept as unknown as Record<string, string>)[k] = id; ctx.named.add(id); };
  if (w.job_id) {
    const j = await one(ctx, 'jobs', 'id, number, day, block, status, customer_id, vehicle_id, created_by', w.job_id);
    if (j) {
      keep('job_id', w.job_id);
      const c = j.customer_id ? await one(ctx, 'customers', 'id, first_name, last_name, company, created_by', j.customer_id as string) : null;
      const v = j.vehicle_id ? await one(ctx, 'vehicles', 'id, make, model, year, created_by', j.vehicle_id as string) : null;
      if (c) { await seen(ctx, 'customers', [c]); ctx.named.add(c.id as string); }
      if (v) await seen(ctx, 'vehicles', [v]);
      const when = j.day ? `${dayWords(j.day as string, ctx.lang)}, ${BLOCK[j.block as string]?.[ctx.lang] ?? ''}` : '';
      parts.push(`${fr ? 'le rendez-vous' : 'appointment'} #${j.number} (job_id ${j.id})${[asName(nameOf(c)), scrubText(carOf(v)), when].filter(Boolean).map((x) => `, ${x}`).join('')}`);
    }
  }
  if (w.customer_id) {
    const c = await one(ctx, 'customers', 'id, first_name, last_name, company, city, created_by', w.customer_id);
    if (c) {
      keep('customer_id', w.customer_id);
      await seen(ctx, 'customers', [c]);
      parts.push(`${fr ? 'la fiche de' : 'the file of'} ${asName(nameOf(c))} (customer_id ${c.id})`);
    }
  }
  if (w.vehicle_id) {
    const v = await one(ctx, 'vehicles', 'id, customer_id, make, model, year, created_by', w.vehicle_id);
    if (v) { keep('vehicle_id', w.vehicle_id); await seen(ctx, 'vehicles', [v]); parts.push(`${fr ? 'l’auto' : 'the car'} ${scrubText(carOf(v))} (vehicle_id ${v.id})`); }
  }
  if (w.invoice_id) {
    const i = await one(ctx, 'invoices', 'id, number, status', w.invoice_id);
    if (i) { keep('invoice_id', w.invoice_id); parts.push(`${fr ? 'la facture' : 'invoice'} ${i.number ?? ''} (invoice_id ${i.id})`.replace('  ', ' ')); }
  }
  if (w.day) { kept.day = w.day; parts.push(`${fr ? 'la journée du' : 'the day of'} ${dayWords(w.day, ctx.lang)} (${w.day})`); }
  if (w.truck_id) {
    const t = await one(ctx, 'trucks', 'id, name', w.truck_id);
    if (t) { keep('truck_id', w.truck_id); parts.push(`${fr ? 'le véhicule' : 'the vehicle'} « ${asName(String(t.name ?? ''))} » (truck_id ${t.id})`); }
  }
  for (const [k, table, wordFr, wordEn] of [['text_id', 'incoming_texts', 'texto de', 'text from'], ['call_id', 'incoming_calls', 'appel de', 'call from']] as const) {
    const id = w[k];
    if (!id) continue;
    const row = await one(ctx, table, 'id, phone, at', id);
    if (!row) continue;
    keep(k, id);
    const file = await fileOfPhone(ctx, row.phone);
    if (file) { await seen(ctx, 'customers', [file]); ctx.named.add(file.id as string); }
    const who = file ? asName(nameOf(file)) : fr ? 'un numéro sans fiche' : 'a number with no file';
    parts.push(`${fr ? wordFr : wordEn} ${who}, ${fr ? 'reçu à' : 'received at'} ${clockOf(row.at as string, ctx.lang)}`);
  }
  const head = w.path ? scrubText(`${w.path}`) : '';
  const line = [head, parts.join(' ; ')].filter(Boolean).join(' — ');
  return { kept, line: line || null };
}

/* ———————————— the stream to the app (§6) ———————————— */

type Emit = (e: MuseEvent<Card>) => void;

/** `text/event-stream`: each event `event:` + `data:` (one JSON line) + a blank line, `: ping` every 10 s; the app
    closing the stream (the hosted platform passes it on, §18) stops the question like « Arrêter » */
function sse(work: (emit: Emit) => Promise<void>, gone: () => void): Response {
  const enc = new TextEncoder();
  let ping: ReturnType<typeof setInterval> | undefined;
  let open = true;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      const write = (s: string) => { if (!open) return; try { c.enqueue(enc.encode(s)); } catch { open = false; } };
      ping = setInterval(() => write(': ping\n\n'), 10_000);
      work((e) => write(`event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`))
        .finally(() => { clearInterval(ping); if (open) { open = false; try { c.close(); } catch { /* already closed */ } } });
    },
    cancel() { open = false; clearInterval(ping); gone(); }
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no', ...CORS } });
}

/** `stream: false`: the same events folded into one answer (§5.1) */
async function folded(work: (emit: Emit) => Promise<void>): Promise<Response> {
  const got: { qid: string; text: string; cards: Card[]; fault: MuseFault | null; end: MuseEvent<Card> | null } = { qid: '', text: '', cards: [], fault: null, end: null };
  await work((e) => {
    if (e.event === 'start') got.qid = e.data.qid;
    else if (e.event === 'delta') got.text += e.data.text;
    else if (e.event === 'card') got.cards.push(e.data.card);
    else if (e.event === 'error') got.fault = e.data;
    else if (e.event === 'done') got.end = e;
  });
  const done = got.end?.event === 'done' ? got.end.data : { finish: 'error' as MuseFinish };
  if (got.fault) {
    const f = got.fault;
    const status = f.code === 'busy' ? 429 : f.code === 'timeout' ? 504 : f.code === 'server' ? 500 : 502;
    return json({ ...f, ok: false, qid: got.qid, text: got.text, finish: done.finish }, status);
  }
  return json({ ok: true, qid: got.qid, text: got.text, cards: got.cards, finish: done.finish,
    ...('usage' in done && done.usage ? { usage: done.usage } : {}), ...('budget' in done && done.budget ? { budget: done.budget } : {}) });
}

/* ———————————— the rounds ———————————— */

/** the status line of a tool (§3.2): its own words, else the kind of work */
function toolWords(tool: Tool | undefined, name: string, args: Record<string, unknown>, lang: MuseLang): string {
  const own = tool?.status?.(args, lang);
  if (own) return own;
  if (name === 'suggest_moments') return lang === 'en' ? 'Working out the possible moments…' : 'Je calcule les places possibles…';
  if (name.startsWith('propose_')) return lang === 'en' ? 'Preparing the change…' : 'Je prépare le changement…';
  return lang === 'en' ? 'Looking in the app…' : 'Je regarde dans l’app…';
}

/** `more_tools {pack}`: that pack is offered from the next round on (§7.0) */
function moreTools(ctx: Ctx, state: { packs: PackName[] }, names: () => string[]): Tool {
  const packs = PACK_NAMES.filter((p) => p !== 'admin' || ctx.admin);
  return {
    name: 'more_tools', pack: ['core'],
    description: 'Ajoute un groupe d’outils pour la suite : jour (journée, véhicules, équipe, heures), client (fiche, auto, textos, appels, estimations), reserver (places libres, réserver, nouveau client), changer (déplacer, annuler, modifier, travail, notes), argent (factures, paiements, chiffres, trésorerie, coffre, dépenses), stock (inventaire, estimation), textos (texter un client, envoyer les heures)' + (ctx.admin ? ', admin (réglages, santé, demandes de changement)' : '') + '.',
    params: { type: 'object', properties: { pack: { type: 'string', enum: packs } }, required: ['pack'] },
    offered: () => true,
    run: (_c, args) => {
      if (!isPack(args.pack)) return Promise.resolve({ model: { ok: false, code: 'bad_args', error: `pack : un de ${packs.join(', ')}` } });
      if (args.pack === 'admin' && !ctx.admin) return Promise.resolve({ model: { ok: false, code: 'not_allowed', error: 'Seul le compte de Hassan a ces outils.' } });
      state.packs = withPack(state.packs, args.pack);
      if (args.pack === 'admin') ctx.question.private = true;
      const now = names();
      return Promise.resolve({ model: { ok: true, added: PACK_TOOLS[args.pack].filter((n) => now.includes(n)) } });
    }
  };
}

/** runs `n` at a time, in order */
async function inPool<T, R>(items: readonly T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await f(items[i]); }
  }));
  return out;
}

interface Question {
  me: Caller; s: MuseSettings; ask: Asked; qid: string; at: number; ctx: Ctx; packs: PackName[]; whereLine: string | null;
  /** stops the running answer (the app closed the stream) */
  stopper?: () => void;
}

/** one tool call of Meta's, run as the person: its `model` part scrubbed and clipped for Meta, its card and screen to the app */
async function runCall(q: Question, tools: Map<string, Tool>, call: ToolCall, emit: Emit): Promise<{ content: string; ok: boolean; ms: number }> {
  const t0 = Date.now();
  const tool = tools.get(call.name);
  let args: Record<string, unknown> = {};
  let model: unknown;
  try { const a = call.arguments.trim() ? JSON.parse(call.arguments) : {}; if (a && typeof a === 'object' && !Array.isArray(a)) args = a; else throw new Error('args'); }
  catch { model = { ok: false, code: 'bad_args', error: 'Les arguments doivent être un objet JSON.' }; }
  if (model === undefined && !tool) model = { ok: false, code: 'not_allowed', error: `L’outil ${call.name.slice(0, 40)} n’est pas offert à cette personne.` };
  if (model === undefined && tool) {
    emit({ event: 'status', data: { step: 'tool', tool: tool.name, words: toolWords(tool, tool.name, args, q.ctx.lang) } });
    try {
      // a tool gets what is left of the question's 140 s (a refusal `timeout` to the model past it)
      const r = await withTimeout(tool.run(q.ctx, args), Math.max(1000, q.at + LIMITS.ms - Date.now()));
      model = r.model;
      if (r.card) emit({ event: 'card', data: { card: r.card } });
      if (r.open) emit({ event: 'open', data: r.open });
    } catch (e) {
      const code = e instanceof Fail ? e.code : refusalOf(e);
      if (code) model = { ok: false, code, error: String((e as Error).message || code).slice(0, 300) };
      else {
        const ref = errorRef();
        console.error(`[${ref}] muse tool ${tool.name}`, String((e as Error)?.message || e).slice(0, 300));
        model = { ok: false, code: 'server', error: `Cet outil a eu un problème (code ${ref}).` };
      }
    }
  }
  const ok = !(model && typeof model === 'object' && (model as { ok?: unknown }).ok === false);
  return { content: clipJson(scrubDeep(model), LIMITS.resultCharsEach), ok, ms: Date.now() - t0 };
}

/** the question from its row to its end; never throws (every end is an event and the row) */
async function answer(q: Question, emit: Emit): Promise<void> {
  const { me, ctx, qid, ask } = q;
  const owner = me.access.owner;
  const ctl = new AbortController();
  let stopped = false;
  const stop = () => { if (!stopped) { stopped = true; ctl.abort(); } };
  q.stopper = stop;
  // « Arrêter » sets the row's stop_at: read every 2 s while Meta answers (§5.3.6)
  const watch = setInterval(() => { stopAsked(qid).then((yes) => { if (yes) stop(); }, () => { /* read again in 2 s */ }); }, 2000);
  let text = '';
  let tokens: Tokens = NO_TOKENS;
  let finish: MuseFinish = 'stop';
  let error: string | null = null;
  const ran: { name: string; ok: boolean; ms: number }[] = [];
  try {
    emit({ event: 'start', data: { qid, session: ask.session } });
    const cfg = metaConfig();
    const safety = await safetyId(me.id, env('MUSE_SALT'));
    const state = { packs: q.packs };
    const offered = (name: string) => { const t = TOOL_BY_NAME.get(name); return name === 'more_tools' || (!!t && offeredTo(t, ctx)); };
    const names = () => toolNames(state.packs, offered);
    const more = moreTools(ctx, state, names);
    const user: string | ContentPart[] = ask.photos.length
      ? [{ type: 'text', text: ask.question }, ...ask.photos.map((url): ContentPart => ({ type: 'image_url', image_url: { url } }))]
      : ask.question;
    const person = { name: me.access.full_name, short: me.access.short_name, roles: me.access.roles, owner, admin: ctx.admin, lang: ctx.lang };
    const past = await pastTurns(me.id, ask.session, qid);
    // the words an earlier turn read come back to Meta through its answer: this question starts as tainted as they were
    // (§10.3, §10.4; review-server F4, review-chats F2)
    inherit(ctx.taint, past.map((t) => t.taint));
    const messages: MetaMessage[] = [
      { role: 'developer', content: RULES },
      { role: 'developer', content: contextMessage(person, new Date(), q.whereLine) },
      ...historyMessages(past),
      { role: 'user', content: user }
    ];
    let calls = 0, chars = 0;
    for (let r = 0; ; r++) {
      if (r >= LIMITS.rounds || Date.now() - q.at >= LIMITS.ms) { finish = 'cut'; break; }
      if (await stopAsked(qid)) { stopped = true; finish = 'stopped'; break; }
      const offeredNames = names();
      const tools = new Map<string, Tool>(offeredNames.map((n) => [n, n === 'more_tools' ? more : TOOL_BY_NAME.get(n)!]));
      const metaTools: MetaTool[] = [...tools.values()].map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.params } }));
      emit({ event: 'status', data: { step: 'thinking', words: ctx.lang === 'en' ? 'Thinking…' : 'Je réfléchis…' } });
      const out = await round(cfg, { messages, tools: metaTools, effort: q.s.effort, cacheKey: 'his-muse-v2', safety, stream: true }, {
        onText: (t) => { text += t; emit({ event: 'delta', data: { text: t } }); },
        signal: ctl.signal, deadline: q.at + LIMITS.ms
      });
      tokens = addTokens(tokens, tokensOf(out.usage));
      if (stopped) { finish = 'stopped'; break; }
      if (out.finish === 'cut') {
        finish = 'cut';
        if (Date.now() - q.at < LIMITS.ms) { error = 'muse_down'; emit({ event: 'error', data: { code: 'muse_down', error: 'Réponse coupée : Muse a été interrompu.' } }); }
        break;
      }
      if (out.finish !== 'tool_calls' || !out.calls.length) {
        finish = out.finish === 'length' ? 'length' : out.finish === 'content_filter' ? 'filter' : 'stop';
        break;
      }
      calls += out.calls.length;
      if (calls > LIMITS.calls) { finish = 'cut'; break; }
      messages.push({ role: 'assistant', content: out.text || null, tool_calls: out.calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments } })) });
      const results = await inPool(out.calls, LIMITS.parallel, (c) => runCall(q, tools, c, emit));
      out.calls.forEach((c, i) => {
        ran.push({ name: c.name.slice(0, 60), ok: results[i].ok, ms: results[i].ms });
        chars += results[i].content.length;
        messages.push({ role: 'tool', tool_call_id: c.id, content: results[i].content });
      });
      if (stopped) { finish = 'stopped'; break; }
      if (chars > LIMITS.resultChars || overLimit(ctx) || costMicros(tokens) > CEILING_MICROS.question) { finish = 'cut'; break; }
      if (text && !/\s$/.test(text)) { text += '\n\n'; emit({ event: 'delta', data: { text: '\n\n' } }); }
    }
  } catch (e) {
    finish = 'error';
    if (e instanceof MetaFault) {
      error = e.code;
      emit({ event: 'error', data: { code: e.code, error: faultWords(e.code, owner, e.message), ...(e.retry_after ? { retry_after: e.retry_after } : {}) } });
    } else {
      const ref = errorRef();
      error = 'server';
      console.error(`[${ref}] muse ask`, String((e as Error)?.message || e).slice(0, 300));
      emit({ event: 'error', data: { code: 'server', error: 'Muse a un problème. Réessaie dans un instant.', ref } });
    }
  } finally {
    clearInterval(watch);
  }
  const micros = costMicros(tokens);
  try {
    const { error: e } = await adminDb().from('muse_questions').update({
      answer: text || null, finish, error, tools: ran, private: ctx.question.private, taint: kept(ctx.taint),
      tokens_in: tokens.in, tokens_cached: tokens.cached, tokens_out: tokens.out, tokens_reasoning: tokens.reasoning, cost_micros: micros,
      ended_at: new Date().toISOString()
    }).eq('id', qid);
    if (e) console.error('muse ask end', e.message);
  } catch (e) { console.error('muse ask end', String((e as Error)?.message || e).slice(0, 200)); }
  let budget: MuseBudget | undefined;
  if (owner) {
    try {
      const spent = spendOf(await monthRows()).all;
      if (budgetState(spent, q.s.budget_usd) !== 'ok') budget = { spent_usd: usdOf(spent), budget_usd: q.s.budget_usd };
    } catch { /* the warning waits for the next question */ }
  }
  const usage: MuseUsage | undefined = owner ? { in: tokens.in, cached: tokens.cached, out: tokens.out, usd: usdOf(micros) } : undefined;
  emit({ event: 'done', data: { qid, finish, ...(usage ? { usage } : {}), ...(budget ? { budget } : {}) } });
  await free(`q:${me.id}`, qid);
}

/** « Arrêter » was asked for this question (between rounds, §5.3.6) */
async function stopAsked(qid: string): Promise<boolean> {
  const { data, error } = await adminDb().from('muse_questions').select('stop_at').eq('id', qid).maybeSingle();
  if (error) throw error;
  return !!(data as { stop_at?: string | null } | null)?.stop_at;
}

/* ———————————— the actions ———————————— */

/** `{action:'ask', session, question, photos?, where?, lang, base, stream?}` (§5.1): checks in the order of §5.3.1, then
    the answer streamed (or folded) */
export const ask: ActionRun = async (b, { req, at }) => {
  const me = await caller(req);
  const s = await museSettings();
  if (!s.on) fail('muse_off', me.access.owner ? 'Muse est éteint pour l’équipe (Réglages → Muse).' : 'Muse est éteint.', 503);
  if (!roleOn(s, me.access)) fail('muse_role_off', 'Muse est éteint pour ton rôle.', 403);
  const asked = readAsk(b, me);
  await brakes(me, asked.photos.length, asked.lang);
  if (budgetState(spendOf(await monthRows()).all, s.budget_usd) === 'over') {
    fail('muse_budget', me.access.owner
      ? `Budget du mois atteint (${s.budget_usd} $ US). Tu peux le monter dans Réglages → Muse.`
      : 'Muse a atteint son budget du mois. Il revient le 1er.', 402, me.access.owner ? { budget_usd: s.budget_usd } : undefined);
  }
  // the streets of our own files, up to date before anything is scrubbed for Meta (§12; after the sign-in and the brakes)
  await knowStreets();
  const qid = crypto.randomUUID();
  if (!(await take(`q:${me.id}`, qid, 150))) fail('busy_other', 'Une autre question est en cours sur ton autre appareil.', 409);
  let q: Question;
  try {
    const admin = await isAdmin(me.db);
    const ctx: Ctx = {
      me, asPerson: (actionId?: string) => asPerson(me.jwt, actionId), admin, lang: asked.lang, base: asked.base,
      question: { id: qid, session: asked.session, text: asked.question, private: false, photos: asked.photos },
      where: { path: asked.where.path }, taint: newTaint(), named: new Set(), proposals: 0
    };
    const { kept, line } = await readWhere(ctx, asked.where);
    ctx.where = kept;
    const packs = choosePacks(kept.path, asked.question, admin);
    ctx.question.private = packs.includes('admin');
    const { error } = await adminDb().from('muse_questions').insert({
      id: qid, staff_id: me.id, actor: 'person', session: asked.session, question: asked.question, photos: asked.photos.length,
      place: kept, model: metaConfig().model, effort: s.effort, private: ctx.question.private
    });
    if (error) throw error;
    q = { me, s, ask: asked, qid, at, ctx, packs, whereLine: line };
  } catch (e) {
    await free(`q:${me.id}`, qid);
    throw e;
  }
  pruneDaily().catch((e) => console.error('muse prune', String((e as Error)?.message || e).slice(0, 200)));
  return asked.stream ? sse((emit) => answer(q, emit), () => q.stopper?.()) : await folded((emit) => answer(q, emit));
};

/** `{action:'stop', qid}` (§5.3.6): « Arrêter » — the row's `stop_at`, which the running question reads; own only */
export const stop: ActionRun = async (b, { req }) => {
  const me = await caller(req);
  const qid = typeof b.qid === 'string' && UUID.test(b.qid) ? b.qid.toLowerCase() : null;
  if (!qid) fail('not_found', 'Cette question n’existe plus.', 404);
  const { data, error } = await adminDb().from('muse_questions').select('staff_id, finish').eq('id', qid).maybeSingle();
  if (error) throw error;
  const row = data as { staff_id: string; finish: string | null } | null;
  if (!row) fail('not_found', 'Cette question n’existe plus.', 404);
  if (row.staff_id !== me.id) fail('not_yours', 'Cette question est celle de quelqu’un d’autre.', 403);
  if (!row.finish) {
    const { error: e } = await adminDb().from('muse_questions').update({ stop_at: new Date().toISOString() }).eq('id', qid).is('stop_at', null);
    if (e) throw e;
  }
  return json({ ok: true });
};
