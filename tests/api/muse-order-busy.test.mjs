// ERRATA 107 (round 18, lead): verify18's V18-6 (Muse's day-order card vs a row-first write of a stop that day, ×20), copied
// from verify18-proofs/tests/v18-api.test.mjs with its helpers unchanged (lines 1–571, 706–726); V18-1…5 and V18-6b left there.
// verify17 (round 17, ERRATA 100): MY OWN API scenarios. Scaffolding: verify16's v16-api.test.mjs (verify11–16), helpers unchanged.
// real sign-in, the fake Meta and GoHighLevel of tests/stack/mocks.mjs. Everything made here is removed.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import pg from '../stack/node_modules/pg/lib/index.js';

const K = JSON.parse(readFileSync(new URL('../stack/keys.json', import.meta.url)));
const API = 'http://127.0.0.1:54331', MOCK = 'http://127.0.0.1:8021', BASE = 'http://127.0.0.1:4173/';
const db = new pg.Pool({ host: '127.0.0.1', port: 54332, user: 'postgres', database: 'postgres', max: 3 });
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const made = { users: [], customers: [], trucks: [], services: [] };
let snap, ghlBefore, startedAt, owner, owner2, office, meca, truck, service;

/* ———————————— people, places ———————————— */

async function person(fullName, shortName, roles, prefs = {}) {
  const email = `v17-${randomUUID().slice(0, 8)}@test.local`;
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: K.service, authorization: `Bearer ${K.service}`, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'motdepasse-1', email_confirm: true }) });
  const id = (await r.json()).id;
  assert.ok(id);
  made.users.push(id);
  await q(`insert into public.staff (id, full_name, short_name, roles, email, prefs) values ($1, $2, $3, $4, $5, $6)`, [id, fullName, shortName, roles, email, JSON.stringify(prefs)]);
  const t = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: K.anon, 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'motdepasse-1' }) });
  const jwt = (await t.json()).access_token;
  assert.ok(jwt);
  return { id, jwt };
}
let phoneN = 0;
const phoneOf = () => `438 7${String(10 + (process.pid % 80)).padStart(2, '0')}-${String(1000 + (++phoneN) * 17 + Math.floor(Math.random() * 9)).slice(-4)}`;
const digitsOf = (p) => p.replace(/\D/g, '').slice(-10);
async function customer(first, last, o = {}) {
  const id = randomUUID(); made.customers.push(id);
  const phone = o.phone ?? phoneOf();
  await q(`insert into public.customers (id, first_name, last_name, phone, lang, sms_ok, city, lat, lng, created_by) values ($1, $2, $3, $4, $5, true, 'Montréal', 45.53, -73.62, $6)`,
    [id, first, last, phone, o.lang ?? 'fr', o.by === undefined ? owner.id : o.by]);
  return { id, phone, digits: digitsOf(phone), first };
}
/** a coming appointment of a customer, never told (its hours are owed: `tell_list` lists it) */
async function job(c, day, o = {}) {
  const id = randomUUID();
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, lat, lng, created_by) values ($1, $2, $3, 'pm', $4, 'booked', 30, 45.53, -73.62, $5)`,
    [id, c.id, day, o.truck ?? truck, owner.id]);
  await q(`insert into public.job_items (job_id, description, unit_cents, status, sort) values ($1, 'Vidange chat', 7999, 'planned', 0)`, [id]);
  return id;
}
/** the next day of the week asked (1 = Monday … 4 = Thursday), at least 2 days ahead */
const nextDow = async (dow) => (await q(`select (d)::text d from generate_series(public.local_today() + 2, public.local_today() + 9, interval '1 day') d where extract(dow from d) = $1 limit 1`, [dow]))[0].d.slice(0, 10);

const headers = (jwt) => ({ apikey: K.anon, authorization: `Bearer ${jwt || K.anon}`, 'content-type': 'application/json' });
async function fn(name, body, jwt) {
  const r = await fetch(`${API}/functions/v1/${name}`, { method: 'POST', headers: headers(jwt), body: JSON.stringify(body) });
  const text = await r.text();
  let d; try { d = JSON.parse(text); } catch { d = { raw: text }; }
  return { ...d, http: r.status };
}
const muse = (body, jwt) => fn('muse', body, jwt);
const draft = (jwt, body) => muse({ action: 'chat_draft', base: BASE, ...body }, jwt);
/** a question to Muse as the person (its stream read whole): its cards */
async function ask(question, jwt, where) {
  const r = await fetch(`${API}/functions/v1/muse`, { method: 'POST', headers: headers(jwt),
    body: JSON.stringify({ action: 'ask', base: BASE, lang: 'fr', session: randomUUID(), question, ...(where ? { where } : {}) }) });
  if (!(r.headers.get('content-type') || '').startsWith('text/event-stream')) return { status: r.status, refusal: await r.json(), cards: [] };
  const events = (await r.text()).split('\n\n').filter((b) => b.startsWith('event:')).map((b) => ({ event: /^event: (\w+)$/m.exec(b)[1], data: JSON.parse(/^data: (.*)$/m.exec(b)[1]) }));
  return { status: r.status, cards: events.filter((e) => e.event === 'card').map((e) => e.data.card) };
}
const queue = (...turns) => fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ turns }) });
const control = (qs) => fetch(`${MOCK}/control?${qs}`);
const log = async () => (await fetch(`${MOCK}/log`)).json();
const clearLog = () => fetch(`${MOCK}/log/clear`, { method: 'POST' });
const metaLog = async () => (await log()).filter((l) => l.svc === 'meta');
/** the customer texts the garage (the fake GoHighLevel's conversation of that number) */
const reply = (phone, body, o = {}) => fetch(`${MOCK}/ghl/_reply`, { method: 'POST', headers: { authorization: 'Bearer pit-x', 'content-type': 'application/json' }, body: JSON.stringify({ contactId: `ct_1${digitsOf(phone)}`, body, ...o }) });
const textsTo = async (digits) => (await log()).filter((x) => x.svc === 'ghl' && x.path === '/conversations/messages' && !x.aborted && x.body?.contactId === `ct_1${digits}`);
/** what Meta was given in words: the developer, user and tool messages (never an id of Meta's own) */
const toMeta = (l) => l.flatMap((x) => (x.body?.messages || []).filter((m) => m.role !== 'assistant').map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)))).join('\n');

/* UUID v5 (RFC 4122, SHA-1) in Muse's namespace: the op of a draft's words (errata 10), as the window computes it */
const NS = 'b1d5a0c2-7f3e-5c4b-9a61-6d7573650031';
function uuid5(name) {
  const h = createHash('sha1').update(Buffer.concat([Buffer.from(NS.replace(/-/g, ''), 'hex'), Buffer.from(name, 'utf8')])).digest();
  h[6] = (h[6] & 0x0f) | 0x50; h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
const sendOp = (id, words) => uuid5(`${id.toLowerCase()}:send:${createHash('sha256').update(words.trim()).digest('hex')}`);

before(async () => {
  startedAt = (await q(`select now() t`))[0].t;
  [snap] = await q(`select muse, booking, company from public.settings where id = 1`);
  ghlBefore = await q(`select key, value from public.secrets where key in ('ghl_token', 'ghl_location')`);
  owner = await person('Hassan Jeha', 'Hassan', '{owner}', { texts: true });
  owner2 = await person('Ibrahim Owner', 'Ibrahim', '{owner,treasurer}');
  office = await person('Nadia Bureau', 'Nadia', '{office}');
  meca = await person('Saleh Haddad', 'Saleh', '{mechanic}');
  await q(`update public.settings set muse = muse || $1::jsonb, company = coalesce(company, '{}'::jsonb) || '{"name":"Mécanique Mobile H.I.S","phone":"438 901-6606"}'::jsonb where id = 1`,
    [JSON.stringify({ on: true, roles: { office: true, mechanic: true, treasurer: true }, budget_usd: 100 })]);
  await q(`insert into public.secrets (key, value) values ('ghl_token', 'pit-abcdef1234567890'), ('ghl_location', 'LOC12345678') on conflict (key) do update set value = excluded.value`);
  if (snap.booking?.windows_on === true) {
    const r = await fetch(`${API}/rest/v1/rpc/windows_switch`, { method: 'POST', headers: headers(owner.jwt), body: JSON.stringify({ p_op: randomUUID(), p_on: false }) });
    assert.ok(r.ok, await r.text());
  }
  truck = randomUUID(); made.trucks.push(truck);
  await q(`insert into public.trucks (id, name, active, driver_id) values ($1, 'Camion v17', true, $2)`, [truck, meca.id]);
  for (let dow = 0; dow < 7; dow++) await q(`insert into public.truck_week (truck_id, dow, ranges) values ($1, $2, '[[480,1200]]') on conflict do nothing`, [truck, dow]);
  // the first of the price list (its reference « s1 » in the profile Muse is given)
  service = randomUUID(); made.services.push(service);
  await q(`insert into public.services (id, name_fr, name_en, category, price_cents, duration_min, taxable, active, sort) values ($1, 'Vidange chat', 'Chat oil change', 'entretien', 7999, 30, true, true, -1000)`, [service]);
});
beforeEach(async () => {
  await control('muse=ok&muse_ms=0&ghl=ok&ghl_ms=0&ghl_msg_ms=0&ghl_fail=&photon=ok');
  await fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clear: true }) });
  await q(`delete from public.rate_limits where key like 'muse:%'`);
  await q(`delete from public.muse_leases where key like 'draft:%' or key like 'chat:%'`);
  await clearLog();
});
after(async () => {
  await control('muse=ok&muse_ms=0&ghl=ok&photon=ok');
  try {
    const jobs = (await q(`select id from public.jobs where customer_id = any($1) or created_by = any($2)`, [made.customers, made.users])).map((r) => r.id);
    const custs = [...made.customers, ...(await q(`select id from public.customers where created_by = any($1)`, [made.users])).map((r) => r.id)];
    await q(`delete from public.muse_actions where staff_id = any($1)`, [made.users]);
    await q(`delete from public.muse_questions where staff_id = any($1)`, [made.users]);
    await q(`delete from public.muse_leases where key like 'draft:%' or key like 'chat:%' or key like 'pause:%'`);
    await q(`delete from public.rate_limits where key like 'muse:%' or key like 'tell:%' or key like 'book:%'`);
    await q(`delete from public.messages where job_id = any($1) or customer_id = any($2) or staff_id = any($3)`, [jobs, custs, made.users]);
    await q(`delete from public.public_links where job_id = any($1)`, [jobs]);
    await q(`delete from public.activity where entity_id = any($1) or at >= $2`, [[...jobs, ...custs], startedAt]);
    await q(`delete from public.op_log where at >= $1`, [startedAt]);
    await q(`delete from public.job_items where job_id = any($1)`, [jobs]);
    await q(`delete from public.trips where job_id = any($1)`, [jobs]);
    await q(`delete from public.jobs where id = any($1)`, [jobs]);
    await q(`delete from public.vehicles where customer_id = any($1)`, [custs]);
    await q(`delete from public.customers where id = any($1)`, [custs]);
    await q(`delete from public.incoming_texts where at >= $1`, [startedAt]);
    await q(`delete from public.services where id = any($1)`, [made.services]);
    await q(`delete from public.trucks where id = any($1)`, [made.trucks]);
    await q(`delete from public.staff where id = any($1)`, [made.users]);
    await q(`delete from auth.users where id = any($1)`, [made.users]);
    await q(`delete from public.secrets where key in ('ghl_token', 'ghl_location')`);
    for (const s of ghlBefore) await q(`insert into public.secrets (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [s.key, s.value]);
    await q(`update public.settings set muse = $1::jsonb, company = $2::jsonb where id = 1`, [JSON.stringify(snap.muse), JSON.stringify(snap.company ?? {})]);
    if (snap.booking?.windows_on === true) await fetch(`${API}/rest/v1/rpc/windows_switch`, { method: 'POST', headers: headers(owner.jwt), body: JSON.stringify({ p_op: randomUUID(), p_on: true }) });
  } finally { await db.end(); }
});

/* ———————————— verify11: helpers ———————————— */
const frLong = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const frShort = (day) => { const d = new Date(`${day}T12:00:00Z`); return `${['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'][d.getUTCDay()]} ${d.getUTCDate()} ${['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'][d.getUTCMonth()]}`; };
const enLong = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const dom = (day) => Number(day.slice(8, 10));
const say = (...a) => console.log('V11', ...a);
const rowsOf = async (cid) => q(`select id, status, args->>'offer' offer, preview->'moment'->>'day' as mday, expires_at > now() as live from public.muse_actions where kind = 'chat_booking' and target->>'customer_id' = $1 order by created_at`, [cid]);
const jobsOf = async (cid) => q(`select id, day::text, block, status, told_day::text, told_start, told_end, told_at is not null told, told_how, confirm_sent_at is not null confirmed, win_start, win_end from public.jobs where customer_id = $1 and deleted_at is null order by created_at`, [cid]);
async function toolAnswers() {
  const out = [];
  for (const l of await metaLog()) for (const m of l.body?.messages || []) if (m.role === 'tool') { try { out.push(JSON.parse(m.content)); } catch { out.push({ raw: m.content }); } }
  return out;
}
async function proposeVia(question, jwt, name, args) {
  await clearLog();
  await queue({ tools: [{ name, arguments: args }] }, { text: 'Je te propose ça : confirme sur la carte.' });
  const a = await ask(question, jwt);
  const said = (await toolAnswers()).filter((x) => 'proposal_id' in x || 'summary' in x);
  return { ...a, said };
}
const rpc = async (jwt, name, body) => {
  const r = await fetch(`${API}/rest/v1/rpc/${name}`, { method: 'POST', headers: headers(jwt), body: JSON.stringify(body) });
  const text = await r.text();
  assert.ok(r.ok, `${name}: ${text}`);
  return JSON.parse(text);
};

/* ============ verify12: my own scenarios for ERRATA 72 (not the fixer's, not verify11's C and G) ============ */
const cardNow = (id, jwt) => muse({ action: 'card', id }, jwt);
const rowOf = async (id) => (await q(`select status, error, result, question_id, expires_at > now() live from public.muse_actions where id = $1`, [id]))[0];
const jobCount = async (cid) => (await q(`select count(*)::int n from public.jobs where customer_id = $1 and deleted_at is null`, [cid]))[0].n;
const jobDays = async (cid) => (await q(`select day::text d, block, status from public.jobs where customer_id = $1 and deleted_at is null order by created_at`, [cid])).map((r) => `${r.d}/${r.block}/${r.status}`);
const V = (...a) => console.log('V17', ...a);
const confirmOf = (id, jwt, extra = {}) => muse({ action: 'confirm', id, base: BASE, ...extra }, jwt);
const brief = (x) => ({ http: x.http, ok: x.ok ?? null, code: x.code ?? null, error: x.error ?? null, status: x.card?.status ?? x.status ?? null, ended: x.card?.ended ?? null });
const proposeDay = (day, words) => queue({ tools: [{ name: 'moments', arguments: { services: ['s1'], day } }] }, { tools: [{ name: 'propose_booking', arguments: { offer: 1 } }] }, { text: words });
async function custWithCar(first, last) {
  const c = await customer(first, last);
  await q(`insert into public.vehicles (customer_id, year, make, model) values ($1, 2014, 'Honda', 'Civic')`, [c.id]);
  return c;
}
async function firstCard(c, first, day, jwt = owner.jwt) {
  await reply(c.phone, 'Bonjour, une vidange jeudi?');
  await proposeDay(day, `Bonjour ${first}, je vous propose le ${frLong(day)}.`);
  const d = await draft(jwt, { customer_id: c.id });
  assert.equal(d.card?.type, 'booking', JSON.stringify(d).slice(0, 600));
  return d;
}


/* ============ verify13: MY OWN scenarios for ERRATA 78 / 79 (not the fixer's, not verify12's) ============ */
const tryRpc = async (jwt, name, body) => {
  const r = await fetch(`${API}/rest/v1/rpc/${name}`, { method: 'POST', headers: headers(jwt), body: JSON.stringify(body) });
  const text = await r.text();
  let d; try { d = JSON.parse(text); } catch { d = { raw: text }; }
  return { ok: r.ok, http: r.status, d };
};
/** the app's own booking screen (book_job as a person, no Muse header): the first block of the day that is not full */
async function appBook(jwt, c, day, o = {}) {
  for (const block of o.blocks ?? ['am', 'pm', 'eve']) {
    const r = await tryRpc(jwt, 'book_job', { p_op: randomUUID(), p_job: { customer_id: c.id, vehicle_id: o.vehicle ?? null, day, block, duration_min: 30, truck_id: truck }, p_items: [] });
    if (r.ok) return { ...r.d, block };
    if (!/block_full|complet/.test(JSON.stringify(r.d))) throw new Error(`book_job ${JSON.stringify(r.d)}`);
  }
  throw new Error(`every block of ${day} full`);
}
const cb = (x) => (x.card ? { http: x.http, status: x.card.status, ended: x.card.ended ?? null, appt: x.card.appointment ?? null, refused: x.card.refused ?? null } : { http: x.http, code: x.code ?? null });
const dayPlus = async (n) => (await q(`select (public.local_today() + $1::int)::text d`, [n]))[0].d;
const allJobs = async (cid) => (await q(`select day::text d, block, status, vehicle_id from public.jobs where customer_id = $1 and deleted_at is null order by created_at`, [cid])).map((r) => `${r.d}/${r.block}/${r.status}`);
const liveJobs = async (cid) => (await q(`select count(*)::int n from public.jobs where customer_id = $1 and deleted_at is null and status not in ('cancelled')`, [cid]))[0].n;


/* ============ verify14: MY OWN scenarios for ERRATA 84 (and 86 at the API) — not the fixer's, not verify13's ============ */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** live jobs of every file of a number (deleted files too: what the garage would see on the agenda) */
const numberJobs = async (digits) => (await q(`select count(*)::int n from public.jobs j join public.customers c on c.id = j.customer_id where c.phone_digits = $1 and j.deleted_at is null and j.status <> 'cancelled'`, [digits]))[0].n;
/** a panel card of the owner (one answer each) for a file, a day, a block, a car or none */
async function panelCard(c, day, block, o = {}) {
  await clearLog();
  await fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clear: true }) });
  await queue({ tools: [{ name: 'propose_booking', arguments: { customer_id: c.id, ...(o.vehicle ? { vehicle_id: o.vehicle } : {}), services: [{ service_id: service, qty: 1 }], moment: { day, block } } }] }, { text: 'Voici la carte.' });
  const a = await ask(`réserve ${c.first} ${day} ${block}`, o.jwt ?? owner.jwt);
  assert.equal(a.cards?.length, 1, JSON.stringify(await toolAnswers()).slice(0, 600));
  return a.cards[0];
}
const short = (x) => `${x.http}${x.code ? ' ' + x.code : ''}${x.card?.status ? ' ' + x.card.status : ''}${x.card?.ended ? '/' + x.card.ended : ''}`;


/* ============ verify15: MY OWN scenarios for ERRATA 92 (not the fixer's V14-6 / « ERRATA 92 » tests) ============ */
const carOf = async (c, year, make, model) => (await q(`insert into public.vehicles (customer_id, year, make, model) values ($1, $2, $3, $4) returning id`, [c.id, year, make, model]))[0].id;
/** a coming appointment of a file, with a car or none, a block */
async function jobV(c, day, o = {}) {
  const id = randomUUID();
  await q(`insert into public.jobs (id, customer_id, vehicle_id, day, block, truck_id, status, duration_min, lat, lng, created_by) values ($1, $2, $3, $4, $5, $6, 'booked', 30, 45.53, -73.62, $7)`,
    [id, c.id, o.vehicle ?? null, day, o.block ?? 'pm', truck, owner.id]);
  await q(`insert into public.job_items (job_id, description, unit_cents, status, sort) values ($1, 'Vidange chat', 7999, 'planned', 0)`, [id]);
  return id;
}
/** two files of one number: A (the older, with a 2014 Honda Civic), B (typed by the office) */
async function twins(first, last) {
  const a = await customer(first, last);
  const aCar = await carOf(a, 2014, 'Honda', 'Civic');
  const b = await customer(first, last, { phone: a.phone, by: office.id });
  return { a, aCar, b };
}
const todayJobs = async (digits) => (await q(`select count(*)::int n from public.jobs j join public.customers c on c.id = j.customer_id where c.phone_digits = $1 and j.deleted_at is null and j.status <> 'cancelled' and j.day = public.local_today()`, [digits]))[0].n;
const reds = (card) => (card?.warnings ?? []).filter((w) => w.level === 'red').map((w) => w.words);
const appWalkIn = (c, vehicle = null) => tryRpc(meca.jwt, 'walk_in', { p_op: randomUUID(), p_job: { customer_id: c.id, vehicle_id: vehicle, truck_id: truck, duration_min: 30 }, p_items: [] });
const walkInCard = async (c, vehicle) => (await proposeVia(`ouvre une job sur place pour ${c.first}`, owner.jwt, 'propose_walk_in', { customer_id: c.id, ...(vehicle ? { vehicle_id: vehicle } : {}), services: [{ service_id: service, qty: 1 }] })).cards[0];


/* ======================= verify16: MY OWN scenarios for ERRATA 96 (not the fixer's « ERRATA 96 » tests) ======================= */
/** a Muse cancel of a job, confirmed: its card (the undo comes from it) — verify15's helper */
async function museCancel(c, jobId) {
  const card = (await proposeVia(`annule le rendez-vous de ${c.first}`, owner.jwt, 'propose_cancel', { job_id: jobId })).cards[0];
  assert.ok(card, JSON.stringify(await toolAnswers()).slice(0, 400));
  const r = await confirmOf(card.id, owner.jwt);
  assert.equal(r.ok, true, JSON.stringify(brief(r)));
  return card;
}
const statusOf = async (id) => (await q(`select status from public.jobs where id = $1`, [id]))[0].status;
const ownerOf = async (id) => (await q(`select customer_id from public.jobs where id = $1`, [id]))[0].customer_id;
const digitsDb = async (c) => (await q(`select phone_digits from public.customers where id = $1`, [c.id]))[0].phone_digits;
/** my oracle of the order of two writes: the history row each write leaves (log_activity, an AFTER trigger in the same
    transaction, its id from a sequence at the write, under the number's lock both hold until they commit) */
const actId = async (jobId, kind) => (await q(`select min(id)::bigint id from public.activity where entity_id = $1 and ${kind === 'insert' ? `action = 'insert'` : kind === 'reopen' ? `action = 'update' and data->'status'->>1 = 'booked'` : `action = 'update' and data ? 'customer_id'`}`, [jobId]))[0].id;
const orderOf = (museId, appId) => (museId && appId ? (BigInt(museId) < BigInt(appId) ? 'muse, then the app' : 'the app, then MUSE') : museId ? 'muse only' : appId ? 'app only' : 'none');
const lockWaiters = async () => (await q(`select count(*)::int n from pg_stat_activity where wait_event_type = 'Lock' and state = 'active' and pid <> pg_backend_pid()`))[0].n;
const waitFor = async (pred, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await pred()) return true; await sleep(50); } return false; };
const appBookDay = (c, day, block = 'am') => tryRpc(office.jwt, 'book_job', { p_op: randomUUID(), p_job: { customer_id: c.id, day, block, duration_min: 30, truck_id: truck }, p_items: [] });
const short2 = (x) => `${x.http}${x.code ? ' ' + x.code : ''}`;
const changeCard = async (jobId, c, from) => {
  const r = await proposeVia(`change le client du rendez-vous de ${from} pour ${c.first} Nom`, owner.jwt, 'propose_job_change', { job_id: jobId, customer_id: c.id });
  assert.ok(r.cards[0], JSON.stringify(await toolAnswers()).slice(0, 700));
  return r.cards[0];
};
const timed = async (p) => { const t0 = Date.now(); const r = await p; return { ...r, ms: Date.now() - t0 }; };



/* ======================= verify17: MY OWN scenarios for ERRATA 100 (not the fixer's « ERRATA 100 » tests) ======================= */
const dead = (x) => JSON.stringify(x ?? null).includes('40P01');
/** one side's outcome, short: ok / http / code / 40P01 / ms */
const o1 = (x) => {
  if (!x) return null;
  const ok = x.ok ?? (x.http === 200);
  const code = x.code ?? x.d?.code ?? null;
  return { ok: !!ok, http: x.http, code, dead: dead(x), ms: x.ms, d: ok ? null : JSON.stringify(x.d ?? { code: x.code, error: x.error }).slice(0, 150) };
};
const bad = (r) => r && (r.http >= 500 || r.dead);
const appCancel = (j, jwt = office.jwt) => tryRpc(jwt, 'job_step', { p_op: randomUUID(), p_job: j, p_action: 'cancel', p_data: { reason: 'test' } });
const appReopen = (j, jwt = office.jwt) => tryRpc(jwt, 'job_step', { p_op: randomUUID(), p_job: j, p_action: 'reopen', p_data: {} });
const appMove = (j, day, block) => tryRpc(office.jwt, 'move_job', { p_op: randomUUID(), p_job: j, p_day: day, p_block: block, p_truck: truck });
const appChange = (j, c) => tryRpc(owner.jwt, 'job_customer', { p_op: randomUUID(), p_job: j, p_customer: c.id, p_vehicle: null });
/** the app's own « Modifier » of an appointment's address: a PATCH of its row (lat / lng → its block is planned again) */
async function appPlace(j, k) {
  const r = await fetch(`${API}/rest/v1/jobs?id=eq.${j}`, { method: 'PATCH', headers: { ...headers(office.jwt), prefer: 'return=representation' },
    body: JSON.stringify({ address: `${2200 + k} rue Rachel Est`, postal_code: 'H2J 2J2', lat: 45.5301 + k / 10000, lng: -73.5702 }) });
  const text = await r.text();
  let d; try { d = JSON.parse(text); } catch { d = { raw: text }; }
  return { ok: r.ok && Array.isArray(d) && d.length === 1, http: r.status, d: r.ok ? (Array.isArray(d) ? { rows: d.length } : d) : d };
}
/** Muse's address card of an appointment, revised with its new place (not confirmed) */
async function placeCard(j, who, k) {
  const r0 = await proposeVia(`change le lieu du rendez-vous de ${who}`, owner.jwt, 'propose_job_change', { job_id: j, place: true });
  const card = r0.cards[0];
  assert.ok(card?.place?.required, JSON.stringify(await toolAnswers()).slice(0, 500));
  const place = { address: `${1601 + k} rue Saint-Denis`, unit: null, postal_code: 'H2X 3J4', city: 'Montréal', lat: 45.5155 + k / 10000, lng: -73.565 };
  assert.equal((await muse({ action: 'revise', id: card.id, patch: { place } }, owner.jwt)).http, 200);
  return card;
}
const moveCard = async (j, who, day, block) => {
  const r = await proposeVia(`déplace ${who} à ${block}`, owner.jwt, 'propose_move', { job_id: j, day, block });
  assert.ok(r.cards[0], JSON.stringify(await toolAnswers()).slice(0, 500));
  return r.cards[0];
};
/** a test transaction holds `sql`, `first` starts and waits, `second` starts (and waits, or not), the hold let go */
async function forced(sql, params, first, second) {
  const c2 = await db.connect();
  let a, b, committed = false, w1 = false, w2 = false;
  try {
    await c2.query('begin');
    await c2.query(sql, params);
    const pA = timed(first());
    w1 = await waitFor(async () => (await lockWaiters()) > 0);
    const pB = timed(second());
    w2 = await waitFor(async () => (await lockWaiters()) > 1, 2500);
    await c2.query('commit'); committed = true;
    [a, b] = await Promise.all([pA, pB]);
  } finally { if (!committed) await c2.query('rollback').catch(() => {}); c2.release(); }
  return { w1, w2, a: o1(a), b: o1(b) };
}
/** both at the same instant, the second `off` ms after the first (negative: before) */
async function together(first, second, off) {
  const later = (f, ms) => (async () => { if (ms > 0) await sleep(ms); return timed(f()); })();
  const [a, b] = await Promise.all([later(first, off < 0 ? -off : 0), later(second, off > 0 ? off : 0)]);
  return { a: o1(a), b: o1(b) };
}
const holdRow = `select id from public.jobs where id = $1 for no key update`;
const holdNumber = `select pg_advisory_xact_lock(hashtextextended('muse:book:n:' || $1, 0))`;
const tallyOf = (rows, sides) => {
  const t = { rounds: rows.length, deadlocks: 0, http500: 0 };
  for (const r of rows) for (const s of sides) { if (r[s]?.dead) t.deadlocks++; if (r[s]?.http >= 500) t.http500++; }
  return t;
};
const gone = async (...cs) => q(`update public.jobs set deleted_at = now() where customer_id = any($1) and deleted_at is null`, [cs.map((c) => c.id)]);
const blockOf = async (id) => (await q(`select day::text d, block, status, address from public.jobs where id = $1`, [id]))[0];
const OFFS = [0, 1, 2, 3, 5, 8, -1, -2, -3, -5];



/* ======================= verify18: MY OWN scenarios for ERRATA 105 (not the fixer's « ERRATA 105 » tests, not verify17's) =======================
   Every pair at the SAME instant ×10 (offsets −5…+8 ms), on ONE appointment or on ONE block. The app's sides are sent as the
   app sends them (the same request again on 40P01 / 40001, at most twice, 100–300 ms: src/data/client.ts `ask`); Muse's
   sides are « Confirmer » of a card (the app's `callFn`: no retry of its own). Judged on the FINAL answer of each caller
   (never 500, never 40P01), the first raw answer counted apart; never a second live appointment; one job per booking op,
   one line per work-line id. */
const W = (...a) => console.log('V18', ...a);
const STOPPED = /^(40P01|40001)$/;
const sqlstate = (x) => x?.d?.code ?? (STOPPED.test(String(x?.code ?? '')) ? x.code : null);
const why = (x) => x?.code ?? x?.d?.hint ?? x?.d?.code ?? null;
/** the app's `ask` (ERRATA 105): the SAME request (its op, its row id) again on 40P01 / 40001, at most twice, 100–300 ms */
async function appAsk(f) {
  const t0 = Date.now(), raw = [];
  let r;
  for (let n = 0; ; n++) {
    r = await f();
    raw.push(`${r.http}${why(r) ? ' ' + why(r) : ''}`);
    if (n >= 2 || !STOPPED.test(String(sqlstate(r) ?? ''))) break;
    await sleep(100 + Math.random() * 200);
  }
  return { ...r, ms: Date.now() - t0, tries: raw.length, raw };
}
const museAsk = async (f) => { const t0 = Date.now(); const r = await f(); return { ...r, ms: Date.now() - t0, tries: 1, raw: [`${r.http}${r.code ? ' ' + r.code : ''}`] }; };
/** one side, short: the final answer; `raw` = every answer the caller got */
const o2 = (x) => {
  const ok = x.ok ?? (x.http === 200);
  const finalDead = STOPPED.test(String(sqlstate(x) ?? '')) || /40P01|deadlock/.test(JSON.stringify(x.d ?? x.error ?? ''));
  return { ok: !!ok, http: x.http, code: why(x), dead: finalDead, ms: x.ms, tries: x.tries, raw: x.raw, d: ok ? null : JSON.stringify(x.d ?? { code: x.code, error: x.error }).slice(0, 160) };
};
let t2, tireSvc;
async function v18Setup() {
  if (t2) return;
  t2 = randomUUID(); made.trucks.push(t2);
  await q(`insert into public.trucks (id, name, active, driver_id, tire_machine) values ($1, 'Auto v18', true, $2, false)`, [t2, meca.id]);
  for (let dow = 0; dow < 7; dow++) await q(`insert into public.truck_week (truck_id, dow, ranges) values ($1, $2, '[[480,1200]]') on conflict do nothing`, [t2, dow]);
  tireSvc = randomUUID(); made.services.push(tireSvc);
  await q(`insert into public.services (id, name_fr, name_en, category, price_cents, duration_min, taxable, active, sort, needs_machine) values ($1, 'Montage de pneus v18', 'Tire mounting v18', 'pneus', 4000, 30, true, true, -999, true)`, [tireSvc]);
}
/** an appointment of mine: on the car without the tire machine, its position = its customer's (lat null: a new address of
    the appointment or of the customer re-plans the block) */
async function jobW(c, day, block = 'pm', status = 'booked') {
  const id = randomUUID();
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, created_by) values ($1, $2, $3, $4, $5, $6, 30, $7)`, [id, c.id, day, block, t2, status, owner.id]);
  await q(`insert into public.job_items (job_id, description, unit_cents, status, sort) values ($1, 'Vidange chat', 7999, 'planned', 0)`, [id]);
  return id;
}
/* the app's requests, each a thunk that sends the SAME request every time it is called (as `ask` sends it again) */
const rpcF = (jwt, name, body) => () => tryRpc(jwt, name, body);
const stepF = (t, action) => rpcF(office.jwt, 'job_step', { p_op: randomUUID(), p_job: t, p_action: action, p_data: action === 'reopen' ? {} : { reason: 'v18' } });
const moveF = (t, day, block) => rpcF(office.jwt, 'move_job', { p_op: randomUUID(), p_job: t, p_day: day, p_block: block, p_truck: t2 });
const bookF = (c, day, block) => rpcF(office.jwt, 'book_job', { p_op: randomUUID(), p_job: { id: randomUUID(), customer_id: c.id, day, block, duration_min: 30, truck_id: t2 }, p_items: [] });
const changeF = (t, c) => rpcF(owner.jwt, 'job_customer', { p_op: randomUUID(), p_job: t, p_customer: c.id, p_vehicle: null });
const patchF = (table, id, body) => async () => {
  const r = await fetch(`${API}/rest/v1/${table}?id=eq.${id}`, { method: 'PATCH', headers: { ...headers(office.jwt), prefer: 'return=representation' }, body: JSON.stringify(body) });
  const text = await r.text(); let d; try { d = JSON.parse(text); } catch { d = { raw: text }; }
  return { ok: r.ok && Array.isArray(d) && d.length === 1, http: r.status, d: r.ok ? (Array.isArray(d) ? { rows: d.length } : d) : d };
};
/** the app's « Modifier » of an appointment's address (updateJob: a PATCH of its row through the outbox) */
const addrF = (t, k) => patchF('jobs', t, { address: `${2200 + k} rue Rachel Est`, postal_code: 'H2J 2J2', lat: 45.5301 + k / 10000, lng: -73.5702 });
/** a customer's new address in the app (saveCustomer: a PATCH of the file) */
const custAddrF = (cid, k) => patchF('customers', cid, { address: `${3300 + k} rue Ontario Est`, postal_code: 'H1W 1R5', lat: 45.5401 + k / 10000, lng: -73.5502 });
/** a work line for the tire machine added in the app (insertRow: « add if not there yet » by its id, as send.ts) */
const tireF = (t) => {
  const id = randomUUID();
  const f = async () => {
    const r = await fetch(`${API}/rest/v1/job_items?on_conflict=id&select=*`, { method: 'POST', headers: { ...headers(office.jwt), prefer: 'resolution=ignore-duplicates,return=representation' },
      body: JSON.stringify({ id, job_id: t, kind: 'service', description: 'Montage de pneus', qty: 1, unit_cents: 4000, taxable: true, status: 'planned', sort: 5 }) });
    const text = await r.text(); let d; try { d = JSON.parse(text); } catch { d = { raw: text }; }
    return { ok: r.ok, http: r.status, d: r.ok ? null : d };
  };
  f.lineId = id;
  return f;
};
/* Muse's cards, made BEFORE the instant; the thunk is « Confirmer » */
const ok1 = async (r, what) => { const card = r.cards?.[0]; assert.ok(card, `${what}: ${JSON.stringify(await toolAnswers()).slice(0, 500)}`); return card; };
const confirmF = (card) => () => confirmOf(card.id, owner.jwt);

/** a world on ONE block (day `d`, « pm », the car without the machine): J and K booked; the rest made when an action asks */
async function worldOf(i, tag) {
  const day = await dayPlus(8 + (i % 5));
  const w = { day, i, k: i, cs: [], tag };
  const cust = async (first) => { const c = await customer(first, `${tag}${i}`); w.cs.push(c); return c; };
  w.cust = cust;
  w.jc = await cust('Jeanne'); w.J = await jobW(w.jc, day);
  w.kc = await cust('Karl'); w.K = await jobW(w.kc, day);
  return w;
}
const firstOf = (w, slot) => (slot === 'K' ? `Karl ${w.tag}${w.i}` : `Jeanne ${w.tag}${w.i}`);
/** the appointment of a slot: J / K, or R / R2 (cancelled: for « Remettre à l'agenda ») */
async function target(w, slot) {
  if (slot === 'J' || slot === 'K') return { id: w[slot], c: slot === 'J' ? w.jc : w.kc, who: firstOf(w, slot) };
  const key = slot;
  if (!w[key]) { const c = await w.cust(slot === 'R' ? 'Rosa' : 'Remi'); w[key] = await jobW(c, w.day, 'pm', 'cancelled'); w[key + 'c'] = c; }
  return { id: w[key], c: w[key + 'c'], who: `${slot === 'R' ? 'Rosa' : 'Remi'} ${w.tag}${w.i}` };
}
/** each action: prepared on a world and a slot (what it touches), it returns { fire, kind, check } */
const ACT = {
  // ---- the app ----
  cancel: async (w, s) => { const t = await target(w, s); return { app: true, fire: stepF(t.id, 'cancel'), on: t.id }; },
  noshow: async (w, s) => { const t = await target(w, s); return { app: true, fire: stepF(t.id, 'no_show'), on: t.id }; },
  reopen: async (w, s) => { const t = await target(w, s === 'K' ? 'R2' : 'R'); return { app: true, fire: stepF(t.id, 'reopen'), on: t.id }; },
  book: async (w, s) => { const c = await w.cust(s === 'K' ? 'Xavi' : 'Xena'); (w.booked ??= []).push(c); return { app: true, fire: bookF(c, w.day, 'pm'), booking: c }; },
  moveIn: async (w, s) => { const c = await w.cust(s === 'K' ? 'Mona' : 'Milo'); const m = await jobW(c, w.day, 'am'); return { app: true, fire: moveF(m, w.day, 'pm'), on: m }; },
  moveOut: async (w, s) => { const t = await target(w, s); return { app: true, fire: moveF(t.id, w.day, 'eve'), on: t.id }; },
  address: async (w, s) => { const t = await target(w, s); return { app: true, fire: addrF(t.id, w.k + (s === 'K' ? 50 : 0)), on: t.id }; },
  custAddress: async (w, s) => { const t = await target(w, s); return { app: true, fire: custAddrF(t.c.id, w.k + (s === 'K' ? 50 : 0)), on: t.id }; },
  tire: async (w, s) => { const t = await target(w, s); const f = tireF(t.id); return { app: true, fire: f, line: { id: f.lineId, job: t.id }, on: t.id }; },
  change: async (w, s) => { const t = await target(w, s); const y = await w.cust(s === 'K' ? 'Yves' : 'Yara'); (w.booked ??= []).push(y); return { app: true, fire: changeF(t.id, y), on: t.id, newOwner: y }; },
  // ---- Muse (« Confirmer » of a card made before) ----
  mCancel: async (w, s) => { const t = await target(w, s); const card = await ok1(await proposeVia(`annule le rendez-vous de ${t.who}`, owner.jwt, 'propose_cancel', { job_id: t.id, reason: 'v18' }), 'mCancel'); return { fire: confirmF(card), on: t.id }; },
  mNoShow: async (w, s) => { const t = await target(w, s); const card = await ok1(await proposeVia(`annule le rendez-vous de ${t.who} : client absent`, owner.jwt, 'propose_cancel', { job_id: t.id, reason: 'absent', no_show: true }), 'mNoShow'); return { fire: confirmF(card), on: t.id }; },
  mReopen: async (w, s) => {
    // a cancel by Muse, then its « Remettre comme avant » card (the reopen step)
    const t = await target(w, s);
    const c = await museCancel({ first: t.who }, t.id);
    const u = await muse({ action: 'undo', id: c.id }, owner.jwt);
    assert.equal(u.ok, true, JSON.stringify(u).slice(0, 300));
    return { fire: confirmF(u.card), on: t.id };
  },
  mAddress: async (w, s) => { const t = await target(w, s); const card = await placeCard(t.id, t.who, w.k + (s === 'K' ? 60 : 30)); return { fire: confirmF(card), on: t.id }; },
  mDuration: async (w, s) => { const t = await target(w, s); const card = await ok1(await proposeVia(`allonge le rendez-vous de ${t.who} à une heure`, owner.jwt, 'propose_job_change', { job_id: t.id, duration_min: 60 }), 'mDuration'); return { fire: confirmF(card), on: t.id }; },
  mChange: async (w, s) => { const t = await target(w, s); const y = await w.cust(s === 'K' ? 'Yvon' : 'Yuki'); (w.booked ??= []).push(y); const card = await changeCard(t.id, y, t.who); return { fire: confirmF(card), on: t.id, newOwner: y }; },
  mTire: async (w, s) => {
    const t = await target(w, s);
    const card = await ok1(await proposeVia(`change le travail du rendez-vous de ${t.who} : ajoute un montage de pneus`, owner.jwt, 'propose_work', { job_id: t.id, add: [{ service_id: tireSvc, qty: 1 }], longer: false }), 'mTire');
    return { fire: confirmF(card), mline: { job: t.id }, on: t.id };
  },
  mBook: async (w, s) => { const c = await w.cust(s === 'K' ? 'Zola' : 'Zeno'); (w.booked ??= []).push(c); const card = await panelCard(c, w.day, 'pm'); return { fire: confirmF(card), booking: c }; },
  mMoveOut: async (w, s) => { const t = await target(w, s); const card = await moveCard(t.id, t.who, w.day, 'eve'); return { fire: confirmF(card), on: t.id }; },
  mMoveIn: async (w, s) => { const c = await w.cust(s === 'K' ? 'Mael' : 'Mira'); const m = await jobW(c, w.day, 'am'); const card = await moveCard(m, `${s === 'K' ? 'Mael' : 'Mira'} ${w.tag}${w.i}`, w.day, 'pm'); return { fire: confirmF(card), on: m }; },
  mDayOrder: async (w) => { const card = await ok1(await proposeVia(`remets la journée du ${w.day} en ordre`, owner.jwt, 'propose_day_order', { day: w.day }), 'mDayOrder'); return { fire: confirmF(card) }; },
  mCustAddress: async (w, s) => {
    const t = await target(w, s);
    const r = await proposeVia(`pour sa réservation, change l'adresse de ${t.who}`, owner.jwt, 'propose_customer', { customer_id: t.c.id, place: true });
    const card = await ok1(r, 'mCustAddress');
    const k = w.k + (s === 'K' ? 70 : 40);
    const place = { address: `${4400 + k} rue Sherbrooke Est`, unit: null, postal_code: 'H1N 1C3', city: 'Montréal', lat: 45.5601 + k / 10000, lng: -73.5402 };
    assert.equal((await muse({ action: 'revise', id: card.id, patch: { place } }, owner.jwt)).http, 200);
    return { fire: confirmF(card), on: t.id };
  }
};
/** what each round must hold: no second live appointment of any number booked or given; one job per booking op; one line
    per work-line id (the app's) and one tire line per Muse « Confirmer » */
async function checkRound(w, sides) {
  const bad = [];
  for (const c of w.booked ?? []) { const n = await numberJobs(c.digits); if (n > 1) bad.push(`${c.first}: ${n} live`); }
  for (const s of sides) {
    if (s.prep.booking) {
      const n = (await q(`select count(*)::int n from public.jobs where customer_id = $1 and deleted_at is null`, [s.prep.booking.id]))[0].n;
      if (n !== (s.out.ok ? 1 : 0)) bad.push(`booking ${s.prep.booking.first}: ${n} jobs for ok=${s.out.ok}`);
    }
    if (s.prep.line) {
      const n = (await q(`select count(*)::int n from public.job_items where id = $1`, [s.prep.line.id]))[0].n;
      if (n !== (s.out.ok ? 1 : 0)) bad.push(`work line ${s.prep.line.id.slice(0, 8)}: ${n} rows for ok=${s.out.ok}`);
    }
  }
  // the tire lines on each appointment = the app's lines that were answered ok + the Muse cards confirmed ok
  const byJob = {};
  for (const s of sides) {
    if (s.prep.line && s.out.ok) byJob[s.prep.line.job] = (byJob[s.prep.line.job] ?? 0) + 1;
    if (s.prep.mline && s.out.ok) byJob[s.prep.mline.job] = (byJob[s.prep.mline.job] ?? 0) + 1;
  }
  for (const s of sides) for (const jid of [s.prep.line?.job, s.prep.mline?.job].filter(Boolean)) {
    const n = (await q(`select count(*)::int n from public.job_items where job_id = $1 and deleted_at is null and description ilike 'Montage de pneus%'`, [jid]))[0].n;
    if (n !== (byJob[jid] ?? 0)) bad.push(`tire lines on ${jid.slice(0, 8)}: ${n} for ${byJob[jid] ?? 0} ok`);
  }
  return [...new Set(bad)];
}
/** one pair ×10 at the same instant: `a` on slot sa, `b` on slot sb, each round its own world */
const ROUNDS = Number(process.env.V18_ROUNDS || 10);
async function pairs(list, tag, rounds = ROUNDS, offs = OFFS) {
  const rows = [];
  for (const [a, sa, b, sb] of list) {
    for (let i = 0; i < rounds; i++) {
      const off = offs[i % offs.length];
      await q(`delete from public.rate_limits where key like 'muse:%'`);
      const w = await worldOf(i, tag);
      const pa = await ACT[a](w, sa), pb = await ACT[b](w, sb);
      const run = (p) => (p.app ? appAsk(p.fire) : museAsk(p.fire));
      const later = (p, ms) => (async () => { if (ms > 0) await sleep(ms); return o2(await run(p)); })();
      const [ra, rb] = await Promise.all([later(pa, off < 0 ? -off : 0), later(pb, off > 0 ? off : 0)]);
      const bad = await checkRound(w, [{ prep: pa, out: ra }, { prep: pb, out: rb }]);
      rows.push({ pair: `${a}(${sa}) × ${b}(${sb})`, i, off, a: ra, b: rb, bad });
      await gone(...w.cs);
    }
  }
  return rows;
}
function tallyPairs(rows) {
  const t = { rounds: rows.length, final500: 0, finalDead: 0, rawDead: 0, retriedByApp: 0, slowOver900: 0, bad: 0, byPair: {} };
  for (const r of rows) {
    const p = (t.byPair[r.pair] ??= { n: 0, aOk: 0, bOk: 0, codes: {}, slow: 0, appRetry: 0 });
    p.n++;
    if (r.bad.length) t.bad++;
    for (const s of ['a', 'b']) {
      const x = r[s];
      if (x.ok) p[`${s}Ok`]++;
      else p.codes[`${s}:${x.http} ${x.code ?? ''}`] = (p.codes[`${s}:${x.http} ${x.code ?? ''}`] ?? 0) + 1;
      if (x.http >= 500) t.final500++;
      if (x.dead) t.finalDead++;
      if ((x.raw ?? []).some((y) => /40P01|40001|^5/.test(y))) t.rawDead++;
      if (x.tries > 1) { t.retriedByApp++; p.appRetry++; }
      if (x.ms > 900) { t.slowOver900++; p.slow++; }
    }
  }
  return t;
}
const assertPairs = (t, rows) => {
  assert.equal(t.final500 + t.finalDead, 0, `a caller's final answer 500 / 40P01: ${JSON.stringify(rows.filter((r) => r.a.http >= 500 || r.b.http >= 500 || r.a.dead || r.b.dead)).slice(0, 1500)}`);
  assert.equal(t.bad, 0, `a second live appointment / a job or a line made twice: ${JSON.stringify(rows.filter((r) => r.bad.length)).slice(0, 1500)}`);
};

const wasOfDay = async (day) => (await q(`select coalesce(jsonb_object_agg(j.id::text, jsonb_build_array(j.truck_id, j.block, j.stop_order, j.win_start, j.win_end, j.arrive_at, j.status)), '{}'::jsonb) w
  from public.jobs j where j.day = $1 and j.deleted_at is null and j.status in ('booked', 'en_route', 'on_site')`, [day]))[0].w;
/** the app's « Réorganiser » → « Laisser l'app choisir » → « Enregistrer » (DayOrderSheet: the preview, then the save with its lists and accept) */
ACT.dayOrder = async (w) => {
  const was = await wasOfDay(w.day);
  const pv = await tryRpc(office.jwt, 'day_order_preview', { p_day: w.day, p_lists: null, p_moved: [], p_was: was, p_auto: true });
  assert.ok(pv.ok, JSON.stringify(pv.d).slice(0, 300));
  return { app: true, fire: rpcF(office.jwt, 'day_order_save', { p_op: randomUUID(), p_day: w.day, p_lists: pv.d.lists, p_moved: [], p_was: was, p_auto: true, p_accept: pv.d.accept ?? {} }) };
};
test('V18-6 the day’s order (the app’s « Réorganiser » save, Muse’s day-order card) vs a row-first write of a stop of that day (its address, its customer’s address, a tire line) and vs « Annuler » (block first), at the same instant ×20', async () => {
  await v18Setup();
  const list = [['mDayOrder', 'J', 'address', 'K'], ['dayOrder', 'J', 'address', 'K'], ['mDayOrder', 'J', 'custAddress', 'K'], ['dayOrder', 'J', 'custAddress', 'K'],
    ['mDayOrder', 'J', 'tire', 'K'], ['dayOrder', 'J', 'tire', 'K'], ['dayOrder', 'J', 'cancel', 'K']];
  const rows = await pairs(list, 'F', 20);
  W('V18-6', JSON.stringify(rows));
  const t = tallyPairs(rows);
  t.lockGivenUp = rows.filter((r) => [r.a, r.b].some((x) => /55P03|lock timeout/.test(JSON.stringify(x)))).length;
  W('V18-6 tally', JSON.stringify(t));
  assertPairs(t, rows);
  assert.equal(t.lockGivenUp, 0, 'a day order given up (55P03): ' + JSON.stringify(rows.filter((r) => /55P03|lock timeout/.test(JSON.stringify(r)))).slice(0, 1200));
});
