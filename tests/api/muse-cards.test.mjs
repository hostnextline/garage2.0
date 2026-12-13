// ERRATA 72 (round 12): ONE live booking card per conversation, never a double booking — and the same class elsewhere
// (two live cards for the same thing). verify11 found it (« still_open » 1 and 2, its tests v11-63 C and G, kept here as
// they were written): the customer changes his mind while a booking card waits, Muse makes a second card, the first one
// stayed live and came back after the second was booked (« Merci » → the OLD Thursday card with « Réserver »).
// (a) a new card of a conversation cancels the others (`replaced`); (b) `lastMoments` never brings back a card older than
// a newer row of the conversation; (c) the server refuses to confirm a card when another card of the same conversation was
// confirmed after it was made (« Ce client vient d'être réservé par une carte plus récente. »), a card made after a booking
// (a second car) still works; (d) a card no longer live says why (`ended`).
// Real accounts, real sign-in, the fake Meta and GoHighLevel of tests/stack/mocks.mjs. Everything made here is removed.
// Owner: E7 (scaffolding: muse-chat.test.mjs, verify11's v11-api.test.mjs).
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
  const email = `muse-cards-${randomUUID().slice(0, 8)}@test.local`;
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
  await q(`insert into public.trucks (id, name, active, driver_id) values ($1, 'Camion chat', true, $2)`, [truck, meca.id]);
  for (let dow = 0; dow < 7; dow++) await q(`insert into public.truck_week (truck_id, dow, ranges) values ($1, $2, '[[480,1200]]') on conflict do nothing`, [truck, dow]);
  // a second vehicle (round 13): this file books many Thursday mornings — one truck holds 8 jobs of 30 min, then
  // « block_full » refused a card for a reason that is not the test's
  const truck2 = randomUUID(); made.trucks.push(truck2);
  await q(`insert into public.trucks (id, name, active) values ($1, 'Camion chat 2', true)`, [truck2]);
  for (let dow = 0; dow < 7; dow++) await q(`insert into public.truck_week (truck_id, dow, ranges) values ($1, $2, '[[480,1200]]') on conflict do nothing`, [truck2, dow]);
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

/* ———————————— verify11 « still_open » 1 and 2, as verify11 wrote them ———————————— */

test('ERRATA 72 (verify11 v11-63 C): the customer changes his mind while the card waits (moments again + propose_booking) — how many cards, how many jobs', async () => {
  const thu = await nextDow(4);
  const fri = (await q(`select ($1::date + 1)::text d`, [thu]))[0].d;
  const c = await customer('Remi', 'Change');
  await q(`insert into public.vehicles (customer_id, year, make, model) values ($1, 2012, 'Ford', 'Focus')`, [c.id]);
  await reply(c.phone, 'Bonjour, une vidange jeudi?');
  await queue({ tools: [{ name: 'moments', arguments: { services: ['s1'], day: thu } }] }, { tools: [{ name: 'propose_booking', arguments: { offer: 1 } }] }, { text: `Bonjour Remi, je vous propose le ${frLong(thu)}.` });
  const d = await draft(owner.jwt, { customer_id: c.id });
  assert.equal(d.card?.type, 'booking');
  // (1) without a new `moments`: the draft names Friday; the Thursday card comes back
  await reply(c.phone, 'Finalement vendredi ce serait mieux');
  await queue({ text: `Pas de problème Remi, ${frLong(fri)} alors.` });
  const e = await draft(owner.jwt, { customer_id: c.id });
  say('63C (1) flags', JSON.stringify(e.flags), 'card', e.card?.id === d.card.id ? 'SAME (Thursday)' : e.card?.id ?? null, e.card?.moment?.day);
  // (2) the model asks Friday's moments and proposes one
  await reply(c.phone, 'Vendredi svp, pas jeudi');
  await clearLog();
  await queue({ tools: [{ name: 'moments', arguments: { services: ['s1'], day: fri } }] }, { tools: [{ name: 'propose_booking', arguments: { offer: 1 } }] }, { text: `C’est noté Remi, je vous propose le ${frLong(fri)}.` });
  const f = await draft(owner.jwt, { customer_id: c.id });
  const ans = (await toolAnswers()).map((x) => JSON.stringify(x).slice(0, 200));
  say('63C (2) tool answers', JSON.stringify(ans));
  say('63C (2) flags', JSON.stringify(f.flags), 'card', f.card?.id === d.card.id ? 'SAME (Thursday)' : f.card?.id ?? null, f.card?.moment?.day);
  const rows = await rowsOf(c.id);
  say('63C rows', JSON.stringify(rows));
  // (3) both waiting cards confirmed one after the other: how many jobs?
  const proposed = rows.filter((r) => r.status === 'proposed');
  const outs = [];
  for (const r of proposed) { const x = await muse({ action: 'confirm', id: r.id, base: BASE }, owner.jwt); outs.push({ id: r.id, day: r.mday, http: x.http, ok: x.ok, code: x.code ?? null, status: x.card?.status ?? null }); }
  const jobs = await jobsOf(c.id);
  say('63C confirms', JSON.stringify(outs), 'jobs', JSON.stringify(jobs.map((j) => j.day)));
  assert.ok(jobs.length <= 1, `two bookings for one customer from one conversation: ${JSON.stringify(jobs)}`);
});

test('ERRATA 72 (verify11 v11-63 G): change of mind → the Friday card booked; the customer says « Merci » → does the OLD Thursday card come back in the window?', async () => {
  const thu = await nextDow(4);
  const fri = (await q(`select ($1::date + 1)::text d`, [thu]))[0].d;
  const c = await customer('Gaston', 'Retour');
  await reply(c.phone, 'Bonjour, une vidange jeudi?');
  await queue({ tools: [{ name: 'moments', arguments: { services: ['s1'], day: thu } }] }, { tools: [{ name: 'propose_booking', arguments: { offer: 1 } }] }, { text: `Bonjour Gaston, je vous propose le ${frLong(thu)}.` });
  const d = await draft(owner.jwt, { customer_id: c.id });
  assert.equal(d.card?.type, 'booking');
  await reply(c.phone, 'Plutôt vendredi svp');
  await queue({ tools: [{ name: 'moments', arguments: { services: ['s1'], day: fri } }] }, { tools: [{ name: 'propose_booking', arguments: { offer: 1 } }] }, { text: `C’est noté Gaston, je vous propose le ${frLong(fri)}.` });
  const f = await draft(owner.jwt, { customer_id: c.id });
  say('63G second card', f.card?.id === d.card.id ? 'SAME' : 'NEW', f.card?.moment?.day);
  const ok = await muse({ action: 'confirm', id: f.card.id, base: BASE }, owner.jwt);
  assert.equal(ok.ok, true, JSON.stringify(ok));
  await reply(c.phone, 'Merci!');
  await queue({ text: 'Avec plaisir Gaston, à vendredi.' });
  const g = await draft(owner.jwt, { customer_id: c.id });
  say('63G after Friday booked, the next draft card', g.card?.id === d.card.id ? 'THE OLD THURSDAY CARD' : g.card?.id ?? null, g.card?.moment?.day ?? '', g.card?.status ?? '', 'flags', JSON.stringify(g.flags));
  const jobs = await jobsOf(c.id);
  say('63G jobs', JSON.stringify(jobs.map((j) => j.day)));
  assert.equal(g.card ?? null, null, 'after a booking, no booking card comes back');
});

/* ———————————— ERRATA 72 (a)–(d): one live booking card per conversation ———————————— */

const cardNow = (id, jwt) => muse({ action: 'card', id }, jwt);
const rowOf = async (id) => (await q(`select status, error, result, question_id from public.muse_actions where id = $1`, [id]))[0];
const jobCount = async (cid) => (await q(`select count(*)::int n from public.jobs where customer_id = $1 and deleted_at is null`, [cid]))[0].n;
/** a customer with one car texts « une vidange jeudi? »; the owner's draft comes with the Thursday card */
async function thursdayCard(first, last, jwt = owner.jwt) {
  const thu = await nextDow(4);
  const fri = (await q(`select ($1::date + 1)::text d`, [thu]))[0].d;
  const c = await customer(first, last);
  await q(`insert into public.vehicles (customer_id, year, make, model) values ($1, 2014, 'Honda', 'Civic')`, [c.id]);
  await reply(c.phone, 'Bonjour, une vidange jeudi?');
  await queue({ tools: [{ name: 'moments', arguments: { services: ['s1'], day: thu } }] }, { tools: [{ name: 'propose_booking', arguments: { offer: 1 } }] }, { text: `Bonjour ${first}, je vous propose le ${frLong(thu)}.` });
  const d = await draft(jwt, { customer_id: c.id });
  assert.equal(d.card?.type, 'booking', JSON.stringify(d));
  assert.equal(d.card.status, 'proposed');
  return { c, thu, fri, d };
}

test('ERRATA 72 (a, d): the Friday card made → in that same step the Thursday card is `cancelled` (`replaced`); the old card read again says so (no « Réserver »), its confirm is refused; Friday books; ONE job', async () => {
  const { c, fri, d } = await thursdayCard('Alain', 'Avis');
  await reply(c.phone, 'Plutôt vendredi svp');
  await queue({ tools: [{ name: 'moments', arguments: { services: ['s1'], day: fri } }] }, { tools: [{ name: 'propose_booking', arguments: { offer: 1 } }] }, { text: `C’est noté Alain, je vous propose le ${frLong(fri)}.` });
  const f = await draft(owner.jwt, { customer_id: c.id });
  assert.equal(f.card?.type, 'booking', JSON.stringify(f));
  assert.notEqual(f.card.id, d.card.id, 'a new card for Friday');
  assert.equal(f.card.moment.day, fri);
  const old = await rowOf(d.card.id);
  assert.deepEqual([old.status, old.error], ['cancelled', 'replaced'], 'the Thursday card is replaced the moment the Friday one is made');
  // (d) the window or the panel holding the old card asks it again: greyed, why, never « Réserver »
  const seen = await cardNow(d.card.id, owner.jwt);
  assert.equal(seen.http, 200, JSON.stringify(seen));
  assert.deepEqual([seen.card.status, seen.card.ended], ['cancelled', 'replaced'], JSON.stringify(seen.card));
  // the old card tapped anyway (a cached window): refused, nothing booked
  const tap = await muse({ action: 'confirm', id: d.card.id, base: BASE }, owner.jwt);
  assert.equal(tap.http, 409, JSON.stringify(tap));
  assert.equal(tap.code, 'cancelled');
  assert.equal(tap.card?.ended, 'replaced');
  assert.equal(await jobCount(c.id), 0);
  const ok = await muse({ action: 'confirm', id: f.card.id, base: BASE }, owner.jwt);
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(await jobCount(c.id), 1);
  assert.equal((await rowsOf(c.id)).filter((r) => r.status === 'proposed' || r.status === 'draft').length, 0, 'no live card left');
});

test('ERRATA 72 (a): a place tapped on the window’s places card (`pick`) makes the booking card — the card that waited is replaced', async () => {
  const { c, fri, d } = await thursdayCard('Berthe', 'Pick');
  await reply(c.phone, 'Vous avez vendredi?');
  await queue({ tools: [{ name: 'moments', arguments: { services: ['s1'], day: fri } }] }, { text: `Oui Berthe, voici vendredi ${frLong(fri)}.` });
  const f = await draft(owner.jwt, { customer_id: c.id });
  assert.equal(f.card?.type, 'moments', JSON.stringify(f.card));
  assert.equal((await rowOf(d.card.id)).status, 'proposed', 'a places card alone replaces nothing (no booking card yet)');
  const p = await muse({ action: 'pick', id: f.card.id, offer: 1 }, owner.jwt);
  assert.equal(p.card?.type, 'booking', JSON.stringify(p));
  const old = await rowOf(d.card.id);
  assert.deepEqual([old.status, old.error], ['cancelled', 'replaced']);
  const tap = await muse({ action: 'confirm', id: d.card.id, base: BASE }, owner.jwt);
  assert.equal(tap.http, 409);
  assert.equal(await jobCount(c.id), 0);
});

test('ERRATA 72 (b): a newer row of the conversation put away (« Ignorer ») — the older waiting card never comes back with a later draft', async () => {
  const { c, fri, d } = await thursdayCard('Carole', 'Neuve');
  await reply(c.phone, 'Vous avez vendredi?');
  await queue({ tools: [{ name: 'moments', arguments: { services: ['s1'], day: fri } }] }, { text: `Oui Carole, voici vendredi ${frLong(fri)}.` });
  const f = await draft(owner.jwt, { customer_id: c.id });
  assert.equal(f.card?.type, 'moments');
  assert.equal((await muse({ action: 'chat_ignore', id: f.id }, owner.jwt)).ok, true);
  await reply(c.phone, 'Allo?');
  await queue({ text: 'Bonjour Carole, oui ?' });
  const g = await draft(owner.jwt, { customer_id: c.id });
  assert.equal(g.card ?? null, null, `an older card under a newer row: ${JSON.stringify(g.card)}`);
  assert.notEqual(g.card?.id, d.card.id);
});

test('ERRATA 72 (b, c, d): another person (office) books the same conversation with HIS card — the owner’s waiting card says `booked`, the owner’s next draft carries no card, his « Réserver » is refused; ONE job', async () => {
  const { c, thu, d } = await thursdayCard('Denise', 'Deux');
  await reply(c.phone, 'Oui jeudi parfait');
  await queue({ tools: [{ name: 'moments', arguments: { services: ['s1'], day: thu } }] }, { tools: [{ name: 'propose_booking', arguments: { offer: 1 } }] }, { text: `Parfait Denise, c’est noté pour le ${frLong(thu)}.` });
  const o = await draft(office.jwt, { customer_id: c.id });
  assert.equal(o.card?.type, 'booking', JSON.stringify(o));
  assert.notEqual(o.card.id, d.card.id);
  assert.equal((await rowOf(d.card.id)).status, 'proposed', 'another person’s card does not replace the owner’s (same person only)');
  const booked = await muse({ action: 'confirm', id: o.card.id, base: BASE }, office.jwt);
  assert.equal(booked.ok, true, JSON.stringify(booked));
  const old = await rowOf(d.card.id);
  assert.deepEqual([old.status, old.error], ['cancelled', 'booked'], 'the owner’s card says the customer was booked by another card');
  assert.equal((await cardNow(d.card.id, owner.jwt)).card?.ended, 'booked');
  await reply(c.phone, 'Merci!');
  await queue({ text: 'Avec plaisir Denise, à jeudi.' });
  const g = await draft(owner.jwt, { customer_id: c.id });
  assert.equal(g.card ?? null, null, JSON.stringify(g.card));
  const tap = await muse({ action: 'confirm', id: d.card.id, base: BASE }, owner.jwt);
  assert.equal(tap.http, 409, JSON.stringify(tap));
  assert.equal(await jobCount(c.id), 1, 'never a second job');
});

test('ERRATA 72 (c): two people’s cards of one conversation confirmed at the SAME instant → one job; the other refused (`superseded`, « … par une carte plus récente. ») or already ended; a card still live when another was booked after it was made is refused by the claim itself', async () => {
  const { c, thu, d } = await thursdayCard('Emile', 'Course');
  await reply(c.phone, 'Oui jeudi');
  await queue({ tools: [{ name: 'moments', arguments: { services: ['s1'], day: thu } }] }, { tools: [{ name: 'propose_booking', arguments: { offer: 1 } }] }, { text: `Parfait Emile, ${frLong(thu)}.` });
  const o = await draft(office.jwt, { customer_id: c.id });
  assert.equal(o.card?.type, 'booking');
  const [a, b] = await Promise.all([muse({ action: 'confirm', id: d.card.id, base: BASE }, owner.jwt), muse({ action: 'confirm', id: o.card.id, base: BASE }, office.jwt)]);
  const won = [a, b].filter((x) => x.ok === true), lost = [a, b].filter((x) => x.ok !== true);
  assert.equal(won.length, 1, JSON.stringify([a, b]));
  assert.ok(['superseded', 'cancelled'].includes(lost[0].code), JSON.stringify(lost[0]));
  if (lost[0].code === 'superseded') assert.equal(lost[0].error, 'Ce client vient d’être réservé par une carte plus récente.');
  assert.equal(await jobCount(c.id), 1, 'one job, whatever the order');
  // the claim itself (no cancel had run yet: a second phone's tap in the same second) — the row put back `proposed`
  const loser = won[0] === a ? o.card.id : d.card.id;
  const jwt = won[0] === a ? office.jwt : owner.jwt;
  await q(`update public.muse_actions set status = 'proposed', error = null, result = null, decided_at = null, expires_at = now() + interval '1 hour' where id = $1`, [loser]);
  const again = await muse({ action: 'confirm', id: loser, base: BASE }, jwt);
  assert.equal(again.http, 409, JSON.stringify(again));
  assert.equal(again.code, 'superseded');
  assert.equal(again.error, 'Ce client vient d’être réservé par une carte plus récente.');
  assert.equal(again.card?.status, 'refused');
  assert.equal(await jobCount(c.id), 1);
});

test('ERRATA 72 (c), 78 (c): a card made AFTER a booking says the appointment — for ANOTHER named car it still books (a second appointment); for the same car or none named it cannot (`has_job`)', async () => {
  const { c, thu, fri, d } = await thursdayCard('Fanny', 'Seconde');
  assert.equal((await muse({ action: 'confirm', id: d.card.id, base: BASE }, owner.jwt)).ok, true);
  const [civic] = await q(`select id from public.vehicles where customer_id = $1`, [c.id]);
  const [rio] = await q(`insert into public.vehicles (customer_id, year, make, model) values ($1, 2018, 'Kia', 'Rio') returning id`, [c.id]);
  await reply(c.phone, 'Et une autre vidange vendredi pour l’auto de ma fille?');
  await queue({ tools: [{ name: 'moments', arguments: { services: ['s1'], day: fri } }] }, { tools: [{ name: 'propose_booking', arguments: { offer: 1 } }] }, { text: `Bien sûr Fanny, ${frLong(fri)}.` });
  const f = await draft(owner.jwt, { customer_id: c.id });
  assert.equal(f.card?.type, 'booking', JSON.stringify(f));
  // two cars, none named: the card asks which one, and says Thursday's appointment (no car named: it blocks)
  assert.equal(f.card.car, null);
  assert.equal(f.card.cars?.length, 2);
  assert.deepEqual([f.card.appointment?.day, f.card.appointment?.blocks, f.card.appointment?.after], [thu, true, false], JSON.stringify(f.card.appointment));
  // the daughter's Kia picked on the card: another named car — said (the Civic's appointment), and it books
  const r = await muse({ action: 'revise', id: f.card.id, patch: { vehicle_id: rio.id } }, owner.jwt);
  assert.equal(r.ok, true, JSON.stringify(r).slice(0, 300));
  assert.deepEqual([r.card.appointment?.day, r.card.appointment?.blocks], [thu, false], JSON.stringify(r.card.appointment));
  assert.deepEqual(r.card.appointment?.car, { year: 2014, make: 'Honda', model: 'Civic' });
  const ok = await muse({ action: 'confirm', id: f.card.id, base: BASE }, owner.jwt);
  assert.equal(ok.ok, true, JSON.stringify(ok).slice(0, 300));
  assert.equal(await jobCount(c.id), 2);
  // a third card for the Civic again (the model names it): it says Thursday's appointment and cannot book
  await reply(c.phone, 'Et la Civic aussi samedi?');
  const sat = (await q(`select ($1::date + 1)::text d`, [fri]))[0].d;
  await queue({ tools: [{ name: 'moments', arguments: { services: ['s1'], day: sat } }] }, { tools: [{ name: 'propose_booking', arguments: { offer: 1, vehicle: 'v1' } }] }, { text: `Bien sûr Fanny, ${frLong(sat)}.` });
  const g = await draft(owner.jwt, { customer_id: c.id });
  assert.equal(g.card?.car?.vehicle_id, civic.id, JSON.stringify(g.card?.car));
  assert.deepEqual([g.card.appointment?.day, g.card.appointment?.blocks], [thu, true]);
  const no = await muse({ action: 'confirm', id: g.card.id, base: BASE }, owner.jwt);
  assert.deepEqual([no.http, no.code], [409, 'has_job'], JSON.stringify(no).slice(0, 300));
  assert.match(no.error, /^Fanny a déjà un rendez-vous jeu\. \d{1,2} [^,]+, \d{1,2} h – \d{1,2} h\.$/);
  assert.equal(no.card?.status, 'refused');
  assert.equal(await jobCount(c.id), 2);
});

test('ERRATA 72 (63 kept): the waiting card still comes back with « Oui parfait », with no false « jour pas offert »', async () => {
  const { c, thu, d } = await thursdayCard('Gina', 'Garde');
  await reply(c.phone, 'Oui parfait!');
  await queue({ text: `Parfait Gina, c’est noté pour le ${frLong(thu)}.` });
  const e = await draft(owner.jwt, { customer_id: c.id });
  assert.deepEqual(e.flags, [], JSON.stringify(e.flags));
  assert.equal(e.card?.id, d.card.id, 'the same card');
  assert.equal(e.card.status, 'proposed');
});

/* ———————————— ERRATA 72, the same class elsewhere: two live cards for the same thing ———————————— */

test('ERRATA 72 hunt: two move cards for one job (two questions) — the first is replaced, confirming it is refused; the second moves; two moves of two jobs in ONE answer both wait', async () => {
  const day = (await q(`select (public.local_today() + 3)::text d`))[0].d;
  const to = (await q(`select (public.local_today() + 4)::text d`))[0].d;
  const c = await customer('Hugo', 'Deplace');
  const id = await job(c, day);
  const r1 = await proposeVia('déplace Hugo demain matin', owner.jwt, 'propose_move', { job_id: id, day: to, block: 'am' });
  const r2 = await proposeVia('non, déplace Hugo plutôt l’après-midi', owner.jwt, 'propose_move', { job_id: id, day: to, block: 'pm' });
  const [m1, m2] = [r1.cards[0], r2.cards[0]];
  assert.ok(m1 && m2, JSON.stringify([r1, r2]));
  assert.deepEqual(Object.values(await rowOf(m1.id)).slice(0, 2), ['cancelled', 'replaced']);
  const tap = await muse({ action: 'confirm', id: m1.id, base: BASE }, owner.jwt);
  assert.equal(tap.http, 409); assert.equal(tap.card?.ended, 'replaced');
  const ok = await muse({ action: 'confirm', id: m2.id, base: BASE }, owner.jwt);
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal((await q(`select block from public.jobs where id = $1`, [id]))[0].block, 'pm');
  // one answer, two jobs: both wait
  const c2 = await customer('Ines', 'Deux'), c3 = await customer('Jules', 'Deux');
  const j2 = await job(c2, day), j3 = await job(c3, day);
  await clearLog();
  await queue({ tools: [{ name: 'propose_move', arguments: { job_id: j2, day: to, block: 'am' } }, { name: 'propose_move', arguments: { job_id: j3, day: to, block: 'am' } }] }, { text: 'Deux cartes.' });
  const two = await ask('déplace Ines et Jules à demain matin', owner.jwt);
  assert.equal(two.cards.length, 2, JSON.stringify(two.cards));
  for (const x of two.cards) assert.equal((await rowOf(x.id)).status, 'proposed');
});

test('ERRATA 72 hunt: two cancel cards for one job, and a move then a cancel of the same job — only the newest waits', async () => {
  const day = (await q(`select (public.local_today() + 3)::text d`))[0].d;
  const to = (await q(`select (public.local_today() + 4)::text d`))[0].d;
  const c = await customer('Karl', 'Annule');
  const id = await job(c, day);
  const a = (await proposeVia('annule Karl', owner.jwt, 'propose_cancel', { job_id: id })).cards[0];
  const b = (await proposeVia('oui annule le rendez-vous de Karl', owner.jwt, 'propose_cancel', { job_id: id, reason: 'le client le demande' })).cards[0];
  assert.deepEqual([(await rowOf(a.id)).status, (await rowOf(a.id)).error], ['cancelled', 'replaced']);
  assert.equal((await rowOf(b.id)).status, 'proposed');
  const m = (await proposeVia('finalement déplace Karl', owner.jwt, 'propose_move', { job_id: id, day: to, block: 'pm' })).cards[0];
  assert.deepEqual([(await rowOf(b.id)).status, (await rowOf(b.id)).error], ['cancelled', 'replaced'], 'the cancel card waits no more once a move of that job is asked');
  assert.equal((await rowOf(m.id)).status, 'proposed');
});

test('ERRATA 72 hunt: Muse’s panel — two booking cards for one customer (« jeudi » then « non, vendredi ») → the first replaced, never two jobs; two cars in ONE answer both book', async () => {
  const thu = await nextDow(4);
  const fri = (await q(`select ($1::date + 1)::text d`, [thu]))[0].d;
  const c = await customer('Lucie', 'Panneau');
  const [v1] = await q(`insert into public.vehicles (customer_id, year, make, model) values ($1, 2016, 'Kia', 'Soul') returning id`, [c.id]);
  const a = (await proposeVia('réserve Lucie jeudi pour une vidange', owner.jwt, 'propose_booking', { customer_id: c.id, services: [{ service_id: service, qty: 1 }], moment: { day: thu, block: 'am' } })).cards[0];
  const b = (await proposeVia('non, réserve Lucie plutôt vendredi', owner.jwt, 'propose_booking', { customer_id: c.id, services: [{ service_id: service, qty: 1 }], moment: { day: fri, block: 'am' } })).cards[0];
  assert.ok(a && b, 'two cards');
  assert.deepEqual([(await rowOf(a.id)).status, (await rowOf(a.id)).error], ['cancelled', 'replaced']);
  const tap = await muse({ action: 'confirm', id: a.id, base: BASE }, owner.jwt);
  assert.equal(tap.http, 409);
  assert.equal((await muse({ action: 'confirm', id: b.id, base: BASE }, owner.jwt)).ok, true);
  assert.equal(await jobCount(c.id), 1);
  // two cars of one customer in ONE answer: both wait and both book
  const m = await customer('Marie', 'Deuxautos');
  const [w1] = await q(`insert into public.vehicles (customer_id, year, make, model) values ($1, 2012, 'Ford', 'Focus') returning id`, [m.id]);
  const [w2] = await q(`insert into public.vehicles (customer_id, year, make, model) values ($1, 2019, 'Toyota', 'Rav4') returning id`, [m.id]);
  await clearLog();
  await queue({ tools: [
    { name: 'propose_booking', arguments: { customer_id: m.id, vehicle_id: w1.id, services: [{ service_id: service, qty: 1 }], moment: { day: thu, block: 'am' } } },
    { name: 'propose_booking', arguments: { customer_id: m.id, vehicle_id: w2.id, services: [{ service_id: service, qty: 1 }], moment: { day: thu, block: 'pm' } } }
  ] }, { text: 'Deux cartes.' });
  const two = await ask('réserve les deux autos de Marie jeudi', owner.jwt);
  assert.equal(two.cards.length, 2, JSON.stringify(two.cards));
  for (const x of two.cards) assert.equal((await muse({ action: 'confirm', id: x.id, base: BASE }, owner.jwt)).ok, true, x.id);
  assert.equal(await jobCount(m.id), 2);
  void v1;
});

test('ERRATA 72 hunt: a conversation’s card and a card of Muse’s panel for the same customer — both may wait, only one books: booked from the panel, the conversation cards (the person’s and another’s) end `booked`, their « Réserver » refused; ONE job', async () => {
  const { c, fri, d } = await thursdayCard('Nina', 'Croise');
  const p = (await proposeVia('réserve Nina vendredi', owner.jwt, 'propose_booking', { customer_id: c.id, services: [{ service_id: service, qty: 1 }], moment: { day: fri, block: 'am' } })).cards[0];
  assert.ok(p, 'the panel card');
  assert.equal((await rowOf(d.card.id)).status, 'proposed', 'a panel card never replaces a conversation’s');
  await reply(c.phone, 'Ou jeudi?');
  const thu = (await q(`select ($1::date - 1)::text d`, [fri]))[0].d;
  await queue({ tools: [{ name: 'moments', arguments: { services: ['s1'], day: thu } }] }, { tools: [{ name: 'propose_booking', arguments: { offer: 1 } }] }, { text: `Oui Nina, ${frLong(thu)}.` });
  const o = await draft(office.jwt, { customer_id: c.id });
  assert.equal(o.card?.type, 'booking');
  assert.equal((await muse({ action: 'confirm', id: p.id, base: BASE }, owner.jwt)).ok, true);
  for (const id of [d.card.id, o.card.id]) assert.deepEqual([(await rowOf(id)).status, (await rowOf(id)).error], ['cancelled', 'booked'], id);
  assert.equal((await muse({ action: 'confirm', id: d.card.id, base: BASE }, owner.jwt)).http, 409);
  assert.equal((await muse({ action: 'confirm', id: o.card.id, base: BASE }, office.jwt)).http, 409);
  assert.equal(await jobCount(c.id), 1);
});

/* ———————————— ERRATA 78–79 (round 13): verify12's V12-7b, V12-10b and V12-14, as verify12 wrote them ————————————
   verify12 found the class of ERRATA 72 still open: Muse's booking cards looked only at other Muse cards, never at the
   appointments themselves. Its three tests are copied below UNCHANGED (their helpers too, the ones this file did not
   have); verify12's own tests only logged what happened (« they log, they do not fail »): the lines after
   « ERRATA 78 / 79 asserted » in each test are the outcome the errata ask, added so the test is red on 4b80e339. */
const jobDays = async (cid) => (await q(`select day::text d, block, status from public.jobs where customer_id = $1 and deleted_at is null order by created_at`, [cid])).map((r) => `${r.d}/${r.block}/${r.status}`);
const V = (...a) => console.log('V12', ...a);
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

test('V12-7b the card waits; ANOTHER person books the customer in the app’s own booking screen (a phone call, not « Modifier ») → the customer says « Oui parfait » / « Merci » → does the card come back live, can it make a second job?', async () => {
  const thu = await nextDow(4);
  const c = await custWithCar('Gil', 'Horsmuse');
  const t = await firstCard(c, 'Gil', thu);
  const bj = await rpc(office.jwt, 'book_job', { p_op: randomUUID(), p_job: { customer_id: c.id, day: thu, block: 'am', duration_min: 30, truck_id: truck }, p_items: [] });
  V('V12-7b booked by the office in the app', bj.ok, JSON.stringify(await jobDays(c.id)), 'card row', JSON.stringify(await rowOf(t.card.id)));
  await reply(c.phone, 'Merci, à jeudi!');
  await queue({ text: 'Avec plaisir Gil, à jeudi.' });
  const m = await draft(owner.jwt, { customer_id: c.id });
  const seen = await cardNow(t.card.id, owner.jwt);
  V('V12-7b « Merci » draft card', m.card ? JSON.stringify({ same: m.card.id === t.card.id, status: m.card.status, ended: m.card.ended ?? null }) : null, 'card read', JSON.stringify({ st: seen.card?.status, ended: seen.card?.ended ?? null }));
  const tap = await confirmOf(t.card.id, owner.jwt);
  V('V12-7b « Réserver » on the card', JSON.stringify(brief(tap)), 'jobs', JSON.stringify(await jobDays(c.id)));
  // ERRATA 78 asserted: (b) the « Merci » draft carries no card, the card's own read says `booked` (greyed, no « Réserver »),
  // with the appointment that ended it; (a) the claim refuses it with the appointment's words; ONE job
  assert.equal(m.card ?? null, null, `the card came back with the « Merci » draft: ${JSON.stringify(m.card)?.slice(0, 300)}`);
  assert.deepEqual([seen.card?.status, seen.card?.ended], ['cancelled', 'booked'], JSON.stringify(seen.card)?.slice(0, 400));
  assert.equal(seen.card?.appointment?.day, thu, JSON.stringify(seen.card?.appointment));
  assert.equal(seen.card?.appointment?.after, true);
  assert.equal(tap.http, 409, JSON.stringify(brief(tap)));
  assert.equal(tap.code, 'booked');
  assert.match(tap.error ?? '', /^Ce client a déjà été réservé \(jeu\. \d{1,2} [^,)]+, \d{1,2} h – \d{1,2} h\) après cette carte\.$/, tap.error);
  assert.equal(await jobCount(c.id), 1, `a second job for one customer: ${JSON.stringify(await jobDays(c.id))}`);
});

test('V12-14 ONE answer of Muse’s panel with two booking cards for the same customer (no car named, or the same car): « jeudi ou vendredi » — can both book?', async () => {
  const thu = await nextDow(4);
  const fri = (await q(`select ($1::date + 1)::text d`, [thu]))[0].d;
  for (const named of [false, true]) {
    const c = await customer(named ? 'Hana' : 'Igor', 'Deuxoptions');
    const [v] = await q(`insert into public.vehicles (customer_id, year, make, model) values ($1, 2015, 'Mazda', '3') returning id`, [c.id]);
    const car = named ? { vehicle_id: v.id } : {};
    await clearLog();
    await queue({ tools: [
      { name: 'propose_booking', arguments: { customer_id: c.id, ...car, services: [{ service_id: service, qty: 1 }], moment: { day: thu, block: 'am' } } },
      { name: 'propose_booking', arguments: { customer_id: c.id, ...car, services: [{ service_id: service, qty: 1 }], moment: { day: fri, block: 'am' } } }
    ] }, { text: 'Deux possibilités : jeudi ou vendredi.' });
    const two = await ask(`réserve ${c.first} jeudi ou vendredi`, owner.jwt);
    const st = await Promise.all(two.cards.map((x) => rowOf(x.id)));
    const outs = [];
    for (const x of two.cards) outs.push(brief(await confirmOf(x.id, owner.jwt)));
    V(`V12-14 ${named ? 'same car named' : 'no car named'}: cards`, two.cards.length, JSON.stringify(st.map((r) => r.status)), 'confirms', JSON.stringify(outs), 'jobs', JSON.stringify(await jobDays(c.id)));
    // ERRATA 79 asserted: two cards of one answer for one customer with the same car or none are alternatives: both
    // wait, the first books, the other greys « Ce client vient d'être réservé par l'autre carte » (`sibling`); ONE job
    assert.equal(two.cards.length, 2);
    assert.deepEqual(st.map((r) => r.status), ['proposed', 'proposed'], 'both wait (alternatives)');
    assert.equal(outs[0].ok, true, JSON.stringify(outs));
    assert.equal(outs[1].http, 409, JSON.stringify(outs));
    assert.equal(outs[1].ended, 'sibling', JSON.stringify(outs));
    assert.equal((await cardNow(two.cards[1].id, owner.jwt)).card?.ended, 'sibling');
    assert.equal(await jobCount(c.id), 1, `${named ? 'same car' : 'no car'}: ${JSON.stringify(await jobDays(c.id))}`);
  }
});

test('V12-10b after the booking the customer says « Merci! »; « Refaire » on that draft and the model (wrongly) proposes the same Thursday again → a NEW card made after the booking: what does it show, can it book a second job?', async () => {
  const thu = await nextDow(4);
  const c = await custWithCar('Cleo', 'Refaire');
  const t = await firstCard(c, 'Cleo', thu);
  assert.equal((await confirmOf(t.card.id, owner.jwt)).ok, true);
  await reply(c.phone, 'Merci!');
  await queue({ text: 'Avec plaisir Cleo, à jeudi.' });
  const m = await draft(owner.jwt, { customer_id: c.id });
  assert.equal(m.card ?? null, null);
  await clearLog();
  await proposeDay(thu, `Bonjour Cleo, je vous propose le ${frLong(thu)}.`);
  const again = await draft(owner.jwt, { customer_id: c.id, again: true });
  const said = (await toolAnswers()).map((x) => JSON.stringify(x).slice(0, 200));
  V('V12-10b « Refaire » on « Merci »: tools said', JSON.stringify(said), 'card', again.card ? JSON.stringify({ type: again.card.type, status: again.card.status, keys: Object.keys(again.card).join(',') }).slice(0, 400) : null);
  let x = null;
  if (again.card?.type === 'booking' && again.card.status === 'proposed') x = await confirmOf(again.card.id, owner.jwt);
  V('V12-10b its « Réserver »', x ? JSON.stringify(brief(x)) : '(no live card)', 'jobs', JSON.stringify(await jobDays(c.id)));
  // ERRATA 78 (c) asserted: the new card says Cleo already has that appointment (the same car: not bookable); the tap is
  // refused by the claim with the same words; ONE job
  assert.equal(again.card?.type, 'booking', JSON.stringify(again).slice(0, 300));
  assert.equal(again.card.appointment?.day, thu, JSON.stringify(again.card.appointment));
  assert.equal(again.card.appointment?.blocks, true);
  assert.equal(again.card.appointment?.after, false);
  assert.notEqual(x?.ok, true, `a second job: ${JSON.stringify(x && brief(x))}`);
  assert.equal(x?.http, 409, JSON.stringify(x && brief(x)));
  assert.equal(x?.code, 'has_job');
  assert.match(x?.error ?? '', /^Cleo a déjà un rendez-vous jeu\. \d{1,2} [^,]+, \d{1,2} h – \d{1,2} h\.$/, x?.error);
  assert.equal(await jobCount(c.id), 1, JSON.stringify(await jobDays(c.id)));
});

/* ———————————— ERRATA 78, the same class elsewhere (round 13's hunt): any other way Muse could make two jobs for one customer ———————————— */

test('ERRATA 78 hunt: « Remettre comme avant » of a Muse cancel while the customer was booked again elsewhere → refused (`has_job`, the appointment\'s words), the old job stays cancelled; with no new booking the undo still puts it back', async () => {
  const day = (await q(`select (public.local_today() + 3)::text d`))[0].d;
  const day2 = (await q(`select (public.local_today() + 4)::text d`))[0].d;
  const c = await customer('Yves', 'Revient');
  const id = await job(c, day);
  const k = (await proposeVia('annule Yves', owner.jwt, 'propose_cancel', { job_id: id, reason: 'le client annule' })).cards[0];
  assert.equal((await confirmOf(k.id, owner.jwt)).ok, true);
  // he phones back: the office books him another day in the app
  await rpc(office.jwt, 'book_job', { p_op: randomUUID(), p_job: { customer_id: c.id, day: day2, block: 'am', duration_min: 30, truck_id: truck }, p_items: [] });
  const u = await muse({ action: 'undo', id: k.id }, owner.jwt);
  assert.equal(u.ok, true, JSON.stringify(u).slice(0, 300));
  assert.ok((u.card.warnings ?? []).some((w) => w.level === 'red' && /^Yves a déjà un rendez-vous \S+ \d{1,2} \S+, 8 h – 12 h\.$/.test(w.words)), JSON.stringify(u.card.warnings));
  const r = await confirmOf(u.card.id, owner.jwt);
  assert.deepEqual([r.http, r.code], [409, 'has_job'], JSON.stringify(r).slice(0, 300));
  assert.match(r.error, /^Yves a déjà un rendez-vous /);
  assert.equal((await q(`select status from public.jobs where id = $1`, [id]))[0].status, 'cancelled', 'the old job never comes back');
  assert.equal((await q(`select count(*)::int n from public.jobs where customer_id = $1 and deleted_at is null and status = 'booked'`, [c.id]))[0].n, 1);
  // nobody booked him again: « Remettre comme avant » puts it back, as before
  const c2 = await customer('Zoe', 'Revient');
  const id2 = await job(c2, day);
  const k2 = (await proposeVia('annule Zoe', owner.jwt, 'propose_cancel', { job_id: id2, reason: 'erreur' })).cards[0];
  assert.equal((await confirmOf(k2.id, owner.jwt)).ok, true);
  const u2 = await muse({ action: 'undo', id: k2.id }, owner.jwt);
  assert.deepEqual(u2.card.warnings, []);
  assert.equal((await confirmOf(u2.card.id, owner.jwt)).ok, true);
  assert.equal((await q(`select status from public.jobs where id = $1`, [id2]))[0].status, 'booked');
});

test('ERRATA 78 hunt: two walk-in cards for one customer in ONE answer (no car named) → the first opens the job, the second is refused (`has_job`); a walk-in for a customer who has an appointment today is said (red) and refused; ONE job today each', async () => {
  const c = await customer('Kim', 'Surplace');
  await clearLog();
  await queue({ tools: [
    { name: 'propose_walk_in', arguments: { customer_id: c.id, services: [{ service_id: service, qty: 1 }] } },
    { name: 'propose_walk_in', arguments: { customer_id: c.id, services: [{ service_id: service, qty: 1 }] } }
  ] }, { text: 'Deux cartes.' });
  const two = await ask('ouvre une job sur place pour Kim', owner.jwt);
  assert.equal(two.cards.length, 2, JSON.stringify(two.cards).slice(0, 300));
  const a = await confirmOf(two.cards[0].id, owner.jwt);
  assert.equal(a.ok, true, JSON.stringify(a).slice(0, 300));
  const b = await confirmOf(two.cards[1].id, owner.jwt);
  assert.deepEqual([b.http, b.code], [409, 'has_job'], JSON.stringify(b).slice(0, 300));
  assert.equal((await q(`select count(*)::int n from public.jobs where customer_id = $1 and deleted_at is null and day = public.local_today()`, [c.id]))[0].n, 1);
  // he has an appointment this afternoon and shows up now: the card says it, « Confirmer » is refused
  const d = await customer('Lou', 'Aujourdhui');
  await job(d, (await q(`select public.local_today()::text d`))[0].d);
  const w = (await proposeVia('ouvre une job sur place pour Lou', owner.jwt, 'propose_walk_in', { customer_id: d.id, services: [{ service_id: service, qty: 1 }] })).cards[0];
  assert.ok((w.warnings ?? []).some((x) => x.level === 'red' && /^Lou a déjà un rendez-vous /.test(x.words)), JSON.stringify(w.warnings));
  const r = await confirmOf(w.id, owner.jwt);
  assert.deepEqual([r.http, r.code], [409, 'has_job'], JSON.stringify(r).slice(0, 300));
  assert.equal((await q(`select count(*)::int n from public.jobs where customer_id = $1 and deleted_at is null`, [d.id]))[0].n, 1);
});

test('ERRATA 78 hunt: a job put in the name of a customer who already has a coming appointment (no car named) → said (red) and refused (`has_job`); the job stays its customer\'s', async () => {
  const day = (await q(`select (public.local_today() + 3)::text d`))[0].d;
  const day2 = (await q(`select (public.local_today() + 5)::text d`))[0].d;
  const jeanne = await customer('Jeanne', 'Mauvaisnom');
  const max = await customer('Max', 'Dejala');
  const j1 = await job(jeanne, day);
  await job(max, day2);
  const card = (await proposeVia('change le client du rendez-vous de Jeanne Mauvaisnom pour Max Dejala', owner.jwt, 'propose_job_change', { job_id: j1, customer_id: max.id })).cards[0];
  assert.ok(card, JSON.stringify(await toolAnswers()).slice(0, 500));
  assert.ok((card.warnings ?? []).some((w) => w.level === 'red' && /^Max a déjà un rendez-vous /.test(w.words)), JSON.stringify(card.warnings));
  const r = await confirmOf(card.id, owner.jwt);
  assert.deepEqual([r.http, r.code], [409, 'has_job'], JSON.stringify(r).slice(0, 300));
  assert.equal((await q(`select customer_id from public.jobs where id = $1`, [j1]))[0].customer_id, jeanne.id);
  assert.equal(await jobCount(max.id), 1);
});

/* ———————————— ERRATA 84 (round 14): verify13's V13-8 and V13-10, as verify13 wrote them ————————————
   verify13 found the two last ways round 13 left open: (a) two reads of one card at the same instant right after a
   booking made elsewhere — one came back live (`proposed` with `appointment.after`), so the app drew « Réserver »; (b) one
   phone number with two customer files — the card on file A never saw the job booked on file B (2 jobs for one number).
   Both tests are copied below UNCHANGED, in a block of their own (verify13's `V` says « V13 »), with the helpers this file
   did not have; verify13's tests only logged: the lines after « ERRATA 84 asserted » are the outcome the errata ask, added
   so each test is red on 11642011. */
{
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
const V = (...a) => console.log('V13', ...a);

test('V13-8 two FILES with the same number (a duplicate): the card is on file A; Nadia books file B in the app → what does the card say, can « Réserver » make a second job for that number?', async () => {
  const thu = await nextDow(4);
  const a = await custWithCar('Hugo', 'Doublon');
  const b = await customer('Hugo', 'Doublon', { phone: a.phone, by: office.id });
  const t = await firstCard(a, 'Hugo', thu);
  await appBook(office.jwt, b, thu);
  const seen = await cardNow(t.card.id, owner.jwt);
  const tap = await confirmOf(t.card.id, owner.jwt);
  const jobs = (await q(`select count(*)::int n from public.jobs where customer_id = any($1) and deleted_at is null and status <> 'cancelled'`, [[a.id, b.id]]))[0].n;
  V('V13-8 duplicate file: card read', JSON.stringify(cb(seen)), 'tap', JSON.stringify(brief(tap)), 'jobs for that number', jobs);
  // ERRATA 84 (b) asserted: `muse_book_seen` sees the jobs of every file with the same number — the card's own read says
  // `booked` (greyed, no « Réserver ») with file B's appointment, the claim refuses it; ONE job for that number
  assert.deepEqual([seen.card?.status, seen.card?.ended], ['cancelled', 'booked'], JSON.stringify(cb(seen)));
  assert.equal(seen.card?.appointment?.day, thu, JSON.stringify(seen.card?.appointment));
  assert.equal(seen.card?.appointment?.after, true);
  assert.deepEqual([tap.http, tap.code], [409, 'booked'], JSON.stringify(brief(tap)));
  assert.equal(jobs, 1, 'two jobs for one phone number');
});

test('V13-10 the read race: after an app booking, TWO reads of the same card at the same instant (two devices / the window and the card sheet), 12 rounds; and a draft reopened + a card read at the same instant, 12 rounds → how often is a read answered `proposed` (live « Réserver » on screen) with the appointment `after: true`?', async () => {
  const out = { twoReads: [], draftAndRead: [] };
  for (let round = 1; round <= 24; round++) {
    const c = await custWithCar(`Remi${round}`, 'Course');
    const day = await dayPlus(2 + (round % 6));
    const t = await firstCard(c, `Remi${round}`, day);
    await appBook(office.jwt, c, day);
    let a, b;
    if (round <= 12) [a, b] = await Promise.all([cardNow(t.card.id, owner.jwt), cardNow(t.card.id, owner.jwt)]);
    else [a, b] = await Promise.all([draft(owner.jwt, { customer_id: c.id }), cardNow(t.card.id, owner.jwt)]);
    const st = (x) => (x.card ? `${x.card.status}${x.card.ended ? '/' + x.card.ended : ''}${x.card.appointment?.after ? ' after' : ''}` : 'no card');
    (round <= 12 ? out.twoReads : out.draftAndRead).push(`${st(a)} | ${st(b)}`);
    const tap = await confirmOf(t.card.id, owner.jwt);
    assert.equal(tap.http, 409); assert.equal(await jobCount(c.id), 1);
  }
  const stale = (l) => l.filter((s) => s.split(' | ').some((x) => x.startsWith('proposed') && x.includes('after'))).length;
  V('V13-10 two reads', JSON.stringify(out.twoReads), 'stale', stale(out.twoReads), '/ 12');
  V('V13-10 draft + read', JSON.stringify(out.draftAndRead), 'stale', stale(out.draftAndRead), '/ 12');
  // ERRATA 84 (a) asserted: a live « Réserver » is never drawn for a card the server would refuse — no read of the 24
  // rounds answers `proposed` with `appointment.after`; every card read says it ended (`booked`), the reopened draft
  // carries no card
  assert.equal(stale(out.twoReads), 0, JSON.stringify(out.twoReads));
  assert.equal(stale(out.draftAndRead), 0, JSON.stringify(out.draftAndRead));
  for (const s of out.twoReads) assert.deepEqual(s.split(' | '), ['cancelled/booked after', 'cancelled/booked after'], s);
  for (const s of out.draftAndRead) assert.deepEqual(s.split(' | '), ['no card', 'cancelled/booked after'], s);
});
}

/* ———————————— ERRATA 92 (round 15): verify14's V14-6, as verify14 wrote it ————————————
   verify14 found the walk-in left outside 84 (b): a Muse walk-in card on file A while file B (the same number) has a job
   today → no warning, « Confirmer » made a second job today for that number (`muse_coming_job` read one file). The test is
   copied below UNCHANGED, in a block of its own (verify14's `V` says « V14 »), with the helpers this file did not have
   there; it only logged: the lines after « ERRATA 92 asserted » are the outcome the errata ask, so it is red on 5fae074e. */
{
const tryRpc = async (jwt, name, body) => {
  const r = await fetch(`${API}/rest/v1/rpc/${name}`, { method: 'POST', headers: headers(jwt), body: JSON.stringify(body) });
  const text = await r.text();
  let d; try { d = JSON.parse(text); } catch { d = { raw: text }; }
  return { ok: r.ok, http: r.status, d };
};
const dayPlus = async (n) => (await q(`select (public.local_today() + $1::int)::text d`, [n]))[0].d;
const numberJobs = async (digits) => (await q(`select count(*)::int n from public.jobs j join public.customers c on c.id = j.customer_id where c.phone_digits = $1 and j.deleted_at is null and j.status <> 'cancelled'`, [digits]))[0].n;
const V = (...a) => console.log('V14', ...a);

test('V14-6 a Muse WALK-IN card on file A while file B (same number) has a job TODAY → ? (muse_coming_job reads one file: fix14 decision 2)', async () => {
  const today = await dayPlus(0);
  const a = await custWithCar('Olga', 'Surplace');
  const b = await customer('Olga', 'Surplace', { phone: a.phone, by: office.id });
  const w = await tryRpc(meca.jwt, 'walk_in', { p_op: randomUUID(), p_job: { customer_id: b.id, truck_id: truck, duration_min: 30 }, p_items: [] });
  assert.equal(w.ok, true, JSON.stringify(w.d));
  const card = (await proposeVia('ouvre une job sur place pour Olga', owner.jwt, 'propose_walk_in', { customer_id: a.id, services: [{ service_id: service, qty: 1 }] })).cards[0];
  const tap = card ? await confirmOf(card.id, owner.jwt) : null;
  V('V14-6 walk-in card on A while B has a job today', JSON.stringify({ today, warnings: card?.warnings ?? card?.preview?.warnings ?? null, keys: card ? Object.keys(card).join(',') : null, tap: tap && brief(tap), jobs: await numberJobs(a.digits) }));
  // ERRATA 92 asserted: `muse_coming_job` sees every file with the same number — the walk-in card on file A says file B's
  // job today (red), its « Confirmer » is refused (`has_job`); ONE job today for that number
  assert.ok(card, 'a walk-in card');
  assert.ok((card.warnings ?? []).some((w) => w.level === 'red' && /^Olga a déjà un rendez-vous /.test(w.words)), JSON.stringify(card.warnings));
  assert.deepEqual([tap.http, tap.code], [409, 'has_job'], JSON.stringify(brief(tap)));
  assert.equal(await numberJobs(a.digits), 1, 'two jobs today for one phone number');
});

test('ERRATA 92: the other ways `muse_coming_job` serves, across two files of one number — a job put in the name of file A while file B has a coming appointment (no car named) is said and refused; « Remettre comme avant » of a cancel on file A while file B was booked meanwhile is refused', async () => {
  const day = await dayPlus(3), day2 = await dayPlus(5);
  // a job put in another customer's name
  const jeanne = await customer('Jeanne', 'Autrenom');
  const max = await customer('Max', 'Doublon');
  const maxB = await customer('Max', 'Doublon', { phone: max.phone, by: office.id });
  const j1 = await job(jeanne, day);
  await job(maxB, day2);
  const card = (await proposeVia('change le client du rendez-vous de Jeanne Autrenom pour Max Doublon', owner.jwt, 'propose_job_change', { job_id: j1, customer_id: max.id })).cards[0];
  assert.ok(card, JSON.stringify(await toolAnswers()).slice(0, 500));
  assert.ok((card.warnings ?? []).some((w) => w.level === 'red' && /^Max a déjà un rendez-vous /.test(w.words)), JSON.stringify(card.warnings));
  const r = await confirmOf(card.id, owner.jwt);
  assert.deepEqual([r.http, r.code], [409, 'has_job'], JSON.stringify(r).slice(0, 300));
  assert.equal((await q(`select customer_id from public.jobs where id = $1`, [j1]))[0].customer_id, jeanne.id);
  // « Remettre comme avant » of a Muse cancel on file A; file B booked meanwhile → refused, the job stays cancelled
  const yves = await customer('Yves', 'Doublon');
  const yvesB = await customer('Yves', 'Doublon', { phone: yves.phone, by: office.id });
  const jy = await job(yves, day);
  const cancel = (await proposeVia('annule le rendez-vous de Yves Doublon', owner.jwt, 'propose_cancel', { job_id: jy })).cards[0];
  assert.ok(cancel, JSON.stringify(await toolAnswers()).slice(0, 500));
  assert.equal((await confirmOf(cancel.id, owner.jwt)).ok, true);
  await job(yvesB, day2);
  const u = await muse({ action: 'undo', id: cancel.id }, owner.jwt);
  assert.equal(u.ok, true, JSON.stringify(u).slice(0, 300));
  assert.ok((u.card.warnings ?? []).some((w) => w.level === 'red' && /^Yves a déjà un rendez-vous /.test(w.words)), JSON.stringify(u.card.warnings));
  const back = await confirmOf(u.card.id, owner.jwt);
  assert.deepEqual([back.http, back.code], [409, 'has_job'], JSON.stringify(back).slice(0, 300));
  assert.equal((await q(`select status from public.jobs where id = $1`, [jy]))[0].status, 'cancelled', 'the old job never comes back');
});
}

/* ———————————— ERRATA 86 (round 14): never « Réserver » and « Réserver quand même » together; a half-day with no hours ————————————
   The fifth shoot's « 14-autre-auto »: « jeudi après-midi » (moment {day, block: 'pm'}, no hours) with « Plages d'arrivée »
   on was judged NOT offered (the planner answers windows, block 'day'; no window is « pm »), so the card showed both
   buttons with no word of why — and its « Réserver » would have sent book_job a block key, which window mode refuses.
   A half-day asked in window mode is the planner's first window that starts in that block's hours; none → the block's
   own hours, not offered, with why (`offered_why`). */
test('ERRATA 86: « Plages d’arrivée » on — « jeudi après-midi » (block pm, no hours) is the first window of that afternoon: offered, « Réserver » only, booked at that window; the afternoon closed → not offered, `offered_why` full, « Réserver quand même » only; blocks mode unchanged', async () => {
  const thu = await nextDow(4);
  const cardFor = async (c, day, block) => {
    await clearLog();
    await queue({ tools: [{ name: 'propose_booking', arguments: { customer_id: c.id, services: [{ service_id: service, qty: 1 }], moment: { day, block } } }] }, { text: 'Voici la carte.' });
    const a = await ask(`réserve ${c.first} ${day} ${block}`, owner.jwt);
    assert.equal(a.cards?.length, 1, JSON.stringify(await toolAnswers()).slice(0, 600));
    return a.cards[0];
  };
  // blocks mode (this file's): the block as it is, offered
  const b0 = await custWithCar('Pia', 'Blocs');
  const c0 = await cardFor(b0, thu, 'pm');
  assert.deepEqual([c0.moment.block, c0.moment.win_start, c0.offered, c0.choices], ['pm', null, true, []], JSON.stringify(c0.moment));
  const trucks = (await q(`select id from public.trucks where active and deleted_at is null`)).map((r) => r.id);
  await rpc(owner.jwt, 'windows_switch', { p_op: randomUUID(), p_on: true });
  try {
    // the afternoon has room: its first window; offered; « Réserver » only (no « quand même »)
    const c = await custWithCar('Paul', 'Apresmidi');
    const card = await cardFor(c, thu, 'pm');
    assert.equal(card.moment.block, 'day', JSON.stringify(card.moment));
    assert.ok(card.moment.win_start >= 720 && card.moment.win_start < 960, `a window of the afternoon: ${JSON.stringify(card.moment)}`);
    assert.equal(card.offered, true);
    assert.deepEqual(card.choices, [], 'never « Réserver quand même » beside « Réserver »');
    assert.equal(card.offered_why ?? null, null);
    const done = await confirmOf(card.id, owner.jwt);
    assert.equal(done.http, 200, JSON.stringify(brief(done)));
    const [j] = await q(`select day::text, block, win_start from public.jobs where customer_id = $1 and deleted_at is null`, [c.id]);
    assert.deepEqual(j, { day: thu, block: 'day', win_start: card.moment.win_start }, 'booked at the window the card showed');
    // the afternoon closed on every vehicle that day: not offered, why « full »; the block's hours shown; only the force
    const fri = (await q(`select ($1::date + 1)::text d`, [thu]))[0].d;
    for (const t of trucks) await q(`insert into public.truck_days (truck_id, day, ranges) values ($1, $2, '[[480,720]]') on conflict (truck_id, day) do update set ranges = excluded.ranges`, [t, fri]);
    try {
      const d = await custWithCar('Paule', 'Fermee');
      const shut = await cardFor(d, fri, 'pm');
      assert.deepEqual([shut.moment.block, shut.moment.win_start, shut.moment.win_end], ['day', 720, 960], JSON.stringify(shut.moment));
      assert.equal(shut.offered, false);
      assert.equal(shut.offered_why, 'full');
      assert.deepEqual(shut.choices.map((x) => x.choice), ['force'], 'owner: « Réserver quand même » only');
    } finally {
      await q(`delete from public.truck_days where day = $1 and truck_id = any($2)`, [fri, trucks]);
    }
  } finally {
    await rpc(owner.jwt, 'windows_switch', { p_op: randomUUID(), p_on: false });
  }
});

/* ———————————— ERRATA 93 (round 15): a « matin » ask resolves only to a morning window ————————————
   verify14 W14o: « vendredi matin » with the vehicles working from 12 h became « 11 h – 15 h », offered. A half-day's
   window starts in the block's hours, at least half of it lies in them, and the planner's arrival in it is before the
   block's end; none → the morning is not offered (its own hours shown, why `full`). */
test('ERRATA 93: « Plages d’arrivée » on — « vendredi matin » with the vehicles working from 12 h → not offered (8 h – 12 h shown, `full`), never « 11 h – 15 h »; from 10 h → a morning window, offered; the owner may force, the mechanic gets no force', async () => {
  // a Friday of the week after (this file's other tests book the days of the coming week: a morning they filled is
  // rightly not offered)
  const thu = await nextDow(4);
  const fri = (await q(`select ($1::date + 8)::text d`, [thu]))[0].d;
  assert.equal((await q(`select count(*)::int n from public.jobs where day = $1 and deleted_at is null and status <> 'cancelled'`, [fri]))[0].n, 0, 'an empty Friday');
  const trucks = (await q(`select id from public.trucks where active and deleted_at is null`)).map((r) => r.id);
  const cardFor = async (c, jwt) => {
    await clearLog();
    await queue({ tools: [{ name: 'propose_booking', arguments: { customer_id: c.id, services: [{ service_id: service, qty: 1 }], moment: { day: fri, block: 'am' } } }] }, { text: 'Voici la carte.' });
    const a = await ask(`réserve ${c.first} vendredi matin`, jwt);
    assert.equal(a.cards?.length, 1, JSON.stringify(await toolAnswers()).slice(0, 600));
    return a.cards[0];
  };
  const hours = (from) => Promise.all(trucks.map((t) => q(`insert into public.truck_days (truck_id, day, ranges) values ($1, $2, $3::jsonb) on conflict (truck_id, day) do update set ranges = excluded.ranges`, [t, fri, JSON.stringify([[from, 1200]])])));
  await rpc(owner.jwt, 'windows_switch', { p_op: randomUUID(), p_on: true });
  try {
    await hours(720);
    const c = await custWithCar('Mia', 'Matin');
    const card = await cardFor(c, owner.jwt);
    assert.deepEqual([card.moment.block, card.moment.win_start, card.moment.win_end], ['day', 480, 720], `never « 11 h – 15 h » for a morning: ${JSON.stringify(card.moment)}`);
    assert.equal(card.offered, false);
    assert.equal(card.offered_why, 'full');
    assert.deepEqual(card.choices.map((x) => x.choice), ['force'], 'the owner: « Réserver quand même » only');
    const m = await cardFor(await custWithCar('Mel', 'Matin'), meca.jwt);
    assert.equal(m.offered, false);
    assert.deepEqual(m.choices, [], 'the mechanic cannot force');
    // from 10 h: the morning has a window that is a morning (it starts before 12 h, half of it at least before 12 h), offered
    await hours(600);
    const ok = await cardFor(await custWithCar('Max', 'Matin'), owner.jwt);
    assert.equal(ok.offered, true, JSON.stringify(ok.moment));
    assert.ok(ok.moment.win_start < 720 && ok.moment.win_start + ok.moment.win_end <= 1440, `a morning window: ${JSON.stringify(ok.moment)}`);
  } finally {
    await q(`delete from public.truck_days where day = $1 and truck_id = any($2)`, [fri, trucks]);
    await rpc(owner.jwt, 'windows_switch', { p_op: randomUUID(), p_on: false });
  }
});

/* ———————————— ERRATA 96 (round 16): verify15's V15-4 and V15-6, as verify15 wrote them ————————————
   verify15 found the last double-booking path: « Remettre comme avant » (job_step reopen) and a job put in another
   customer's name (job_customer) are UPDATEs checked only in the step (`comingJob`, a read before the write), with no
   last-instant check under the customer and number locks — the app booking in the milliseconds between them leaves 2
   live appointments. The two tests are copied below UNCHANGED, in a block of their own (verify15's `V` says « V15 »), with
   the helpers this file did not have there; they only logged: the lines after « ERRATA 96 asserted » are the outcome the
   errata ask, so each is red on 84787ed3. Then job_customer, measured the same way. */
{
const tryRpc = async (jwt, name, body) => {
  const r = await fetch(`${API}/rest/v1/rpc/${name}`, { method: 'POST', headers: headers(jwt), body: JSON.stringify(body) });
  const text = await r.text();
  let d; try { d = JSON.parse(text); } catch { d = { raw: text }; }
  return { ok: r.ok, http: r.status, d };
};
const dayPlus = async (n) => (await q(`select (public.local_today() + $1::int)::text d`, [n]))[0].d;
const numberJobs = async (digits) => (await q(`select count(*)::int n from public.jobs j join public.customers c on c.id = j.customer_id where c.phone_digits = $1 and j.deleted_at is null and j.status <> 'cancelled'`, [digits]))[0].n;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const V = (...a) => console.log('V15', ...a);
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
/** a Muse cancel of a job, confirmed: its card (the undo comes from it) */
async function museCancel(c, jobId) {
  const card = (await proposeVia(`annule le rendez-vous de ${c.first}`, owner.jwt, 'propose_cancel', { job_id: jobId })).cards[0];
  assert.ok(card, JSON.stringify(await toolAnswers()).slice(0, 400));
  const r = await confirmOf(card.id, owner.jwt);
  assert.equal(r.ok, true, JSON.stringify(brief(r)));
  return card;
}
const statusOf = async (id) => (await q(`select status from public.jobs where id = $1`, [id]))[0].status;
/** ERRATA 96: the order of two writes, read from the history (`activity.id` is taken from its sequence when the row is
    written, at the write itself — a job's `created_at` is its transaction's START, `updated_at` its last change) */
const writeOf = async (jobId, how) => (await q(`select min(id)::bigint id from public.activity where entity = 'jobs' and entity_id = $1 and ${how}`, [jobId]))[0].id;
const REOPENED = `action = 'update' and data->'status'->>1 = 'booked'`, MOVED = `action = 'update' and data ? 'customer_id'`, MADE = `action = 'insert'`;

test('V15-4 « Remettre comme avant » at the SAME instant as the app booking the twin file (×10, the app 0–20 ms after) and, as a control, the SAME file (×6) → who made the second job (INFO: the reopen is an update, not an insert: no last-instant guard)', async () => {
  const rounds = [];
  const offs = [0, 2, 5, 10, 20];
  for (let i = 0; i < 16; i++) {
    const twin = i < 10;
    const day = await dayPlus(10 + (i % 5)), day2 = await dayPlus(16 + (i % 5));
    const { a, b } = await twins(`Zed${i}`, 'Course');
    const ja = await jobV(a, day);
    const cancel = await museCancel(a, ja);
    const u = await muse({ action: 'undo', id: cancel.id }, owner.jwt); assert.equal(u.ok, true, JSON.stringify(u).slice(0, 300));
    const other = twin ? b : a;
    const off = offs[i % 5];
    const [back, app] = await Promise.all([confirmOf(u.card.id, owner.jwt), (async () => { await sleep(off); return tryRpc(office.jwt, 'book_job', { p_op: randomUUID(), p_job: { customer_id: other.id, day: day2, block: 'am', duration_min: 30, truck_id: truck }, p_items: [] }); })()]);
    const t = (await q(`select (select updated_at from public.jobs where id = $1) reopened_at, (select min(j.created_at) from public.jobs j join public.customers c on c.id = j.customer_id where c.phone_digits = $2 and j.id <> $1 and j.deleted_at is null) app_at`, [ja, a.digits]))[0];
    const second = back.http === 200 && app.ok ? (t.app_at < t.reopened_at ? 'MUSE reopened after the app' : 'the app after the reopen') : null;
    rounds.push({ twin, off, back: `${back.http}${back.code ? ' ' + back.code : ''}`, app: app.ok ? 'ok' : JSON.stringify(app.d).slice(0, 80), live: await numberJobs(a.digits), second });
    // the round's jobs out of the way (the blocks stay free for the next round)
    await q(`update public.jobs set deleted_at = now() where customer_id in ($1, $2)`, [a.id, b.id]);
  }
  V('V15-4', JSON.stringify(rounds));
  // ERRATA 96 asserted: the reopen is checked once more at its write, under the file's and the number's locks (muse_claim's
  // order) — never a deadlock or an error (200, or 409 `has_job`), the app's booking is never refused (a person), and Muse
  // never makes the second appointment: when both wrote, the reopen's write came BEFORE the app's job. Read from the
  // writes themselves (the history's order): `second` above compares the app's transaction START with the reopen's last
  // change, so an app booking started first but written after the reopen (it waited for the number's lock) reads « MUSE
  // reopened after the app » there although the app's job is the second one (allowed: a person is never refused).
  const files = await q(`select c.first_name, c.id, c.created_by = $2 as by_office from public.customers c where c.id = any($1) and c.first_name ~ '^Zed[0-9]+$' and c.last_name = 'Course'`, [made.customers, office.id]);
  const order = [];
  for (let i = 0; i < 16; i++) {
    const ids = files.filter((f) => f.first_name === `Zed${i}`).map((f) => f.id);
    const js = await q(`select id, created_by = $2 as by_app from public.jobs where customer_id = any($1)`, [ids, office.id]);
    const ja = js.find((j) => !j.by_app)?.id, jp = js.find((j) => j.by_app)?.id;
    const r = { reopen: ja ? await writeOf(ja, REOPENED) : null, app: jp ? await writeOf(jp, MADE) : null };
    order.push(r.reopen && r.app ? (BigInt(r.reopen) < BigInt(r.app) ? 'reopen, then the app' : 'the app, then the REOPEN') : r.reopen ? 'reopen only' : 'app only');
  }
  V('V15-4 asserted: the order of the writes', JSON.stringify(order));
  rounds.forEach((r, i) => {
    assert.ok(r.back === '200' || r.back === '409 has_job', `round ${i}: ${JSON.stringify(r)}`);
    assert.equal(r.app, 'ok', `round ${i}: the app's booking refused: ${JSON.stringify(r)}`);
    if (r.back === '200') assert.equal(order[i], 'reopen, then the app', `round ${i}: Muse made the SECOND appointment: ${JSON.stringify(r)}`);
    else assert.equal(order[i], 'app only', `round ${i}: ${JSON.stringify(r)}`);
  });
});

test('V15-6 « Remettre comme avant », the interleaving made certain: the reopen’s check passes, its write waits (the job row held by a test transaction), the app books the twin file (or the same file) and commits, the row is let go → does the reopen still write? (one file and two files)', async () => {
  const out = [];
  for (const twin of [true, false]) {
    const day = await dayPlus(11), day2 = await dayPlus(13);
    const { a, b } = await twins(twin ? 'Hold' : 'Holda', 'Ligne');
    const ja = await jobV(a, day);
    const cancel = await museCancel(a, ja);
    const u = await muse({ action: 'undo', id: cancel.id }, owner.jwt); assert.equal(u.ok, true, JSON.stringify(u).slice(0, 300));
    const c2 = await db.connect();
    let back, app, waited;
    try {
      await c2.query('begin');
      await c2.query('select id from public.jobs where id = $1 for update', [ja]);
      const pending = confirmOf(u.card.id, owner.jwt);
      // the reopen's write waits on the row (its check, a read, has passed)
      const t0 = Date.now(); waited = false;
      while (Date.now() - t0 < 8000) {
        const w = await q(`select count(*)::int n from pg_stat_activity where wait_event_type = 'Lock' and state = 'active' and pid <> pg_backend_pid()`);
        if (w[0].n > 0) { waited = true; break; }
        await sleep(50);
      }
      app = await tryRpc(office.jwt, 'book_job', { p_op: randomUUID(), p_job: { customer_id: (twin ? b : a).id, day: day2, block: 'am', duration_min: 30, truck_id: truck }, p_items: [] });
      await c2.query('commit');
      back = await pending;
    } finally { c2.release(); }
    out.push({ twin, waited, app: app.ok, back: brief(back), live: await numberJobs(a.digits), reopened: await statusOf(ja) });
    await q(`update public.jobs set deleted_at = now() where customer_id in ($1, $2)`, [a.id, b.id]);
  }
  V('V15-6', JSON.stringify(out));
  // ERRATA 96 asserted: the reopen's write is checked again under the locks — the app's appointment, committed while the
  // reopen waited, refuses it (409 `has_job`, the appointment's words), the job stays cancelled: ONE live appointment for
  // that number, with two files and with one
  for (const o of out) {
    assert.equal(o.waited, true, `the reopen's write did not wait on the row: ${JSON.stringify(o)}`);
    assert.equal(o.app, true, JSON.stringify(o));
    assert.deepEqual([o.back.http, o.back.code], [409, 'has_job'], JSON.stringify(o));
    assert.match(o.back.error ?? '', /^Hold(a)? a déjà un rendez-vous \S+ \d{1,2} \S+, 8 h – 12 h\.$/, JSON.stringify(o));
    assert.equal(o.reopened, 'cancelled', JSON.stringify(o));
    assert.equal(o.live, 1, `two live appointments for one number: ${JSON.stringify(o)}`);
  }
});

/* ERRATA 96: a job put in another customer's name (job_customer), measured the same way — the interleaving made certain
   (its write held on the job's row while the app books the new customer's file or its twin), then the same instant ×10 */
const changeTo = async (jobId, c, from) => {
  const r = await proposeVia(`change le client du rendez-vous de ${from} pour ${c.first} Nom`, owner.jwt, 'propose_job_change', { job_id: jobId, customer_id: c.id });
  assert.ok(r.cards[0], JSON.stringify(await toolAnswers()).slice(0, 700));
  assert.deepEqual((r.cards[0].warnings ?? []).filter((w) => w.level === 'red'), [], 'nothing coming when the card is made');
  return r.cards[0];
};
const ownerOf = async (id) => (await q(`select customer_id from public.jobs where id = $1`, [id]))[0].customer_id;

test('ERRATA 96: a job put in another customer’s name, the interleaving made certain — the step’s check passes, job_customer waits on the job’s row (held by a test transaction), the app books the new customer (its twin file, or the same file) meanwhile, the row is let go → Muse never writes after the app’s booking: the app’s booking waits for Muse’s change (the number’s lock, taken before the row) and comes second (a person is never refused)', async () => {
  const out = [];
  const lockWaiters = async () => (await q(`select count(*)::int n from pg_stat_activity where wait_event_type = 'Lock' and state = 'active' and pid <> pg_backend_pid()`))[0].n;
  for (const twin of [true, false]) {
    const day = await dayPlus(12), day2 = await dayPlus(14);
    const jeanne = await customer('Jeanne', 'Tenue');
    const { a, b } = await twins(twin ? 'Tina' : 'Tino', 'Nom');
    const j1 = await jobV(jeanne, day);
    const card = await changeTo(j1, a, 'Jeanne Tenue');
    const c2 = await db.connect();
    let r, app, waited = false, appWaited = false, committed = false;
    try {
      await c2.query('begin');
      await c2.query('select id from public.jobs where id = $1 for update', [j1]);
      const pending = confirmOf(card.id, owner.jwt);
      // job_customer waits on the row (the step's check, a read, has passed)
      const t0 = Date.now();
      while (Date.now() - t0 < 8000) { if (await lockWaiters() > 0) { waited = true; break; } await sleep(50); }
      // the app books the new customer's number meanwhile (not awaited: it may wait too)
      const appP = tryRpc(office.jwt, 'book_job', { p_op: randomUUID(), p_job: { customer_id: (twin ? b : a).id, day: day2, block: 'am', duration_min: 30, truck_id: truck }, p_items: [] });
      const t1 = Date.now();
      while (Date.now() - t1 < 1500) { if (await lockWaiters() > 1) { appWaited = true; break; } await sleep(50); }
      await c2.query('commit'); committed = true;
      [r, app] = await Promise.all([pending, appP]);
    } finally { if (!committed) await c2.query('rollback').catch(() => {}); c2.release(); }
    const jp = (await q(`select id from public.jobs where customer_id = any($1) and created_by = $2`, [[a.id, b.id], office.id]))[0]?.id;
    const w = { muse: await writeOf(j1, MOVED), app: jp ? await writeOf(jp, MADE) : null };
    const order = w.muse && w.app ? (BigInt(w.muse) < BigInt(w.app) ? 'muse, then the app' : 'the app, then MUSE') : w.muse ? 'muse only' : 'app only';
    out.push({ twin, waited, appWaited, app: app.ok, r: brief(r), live: await numberJobs(a.digits), onA: (await ownerOf(j1)) === a.id, order });
    await q(`update public.jobs set deleted_at = now() where customer_id in ($1, $2, $3)`, [a.id, b.id, jeanne.id]);
  }
  V('ERRATA 96 job_customer held', JSON.stringify(out));
  for (const o of out) {
    assert.equal(o.waited, true, `job_customer did not wait on the row: ${JSON.stringify(o)}`);
    assert.equal(o.app, true, `the app's booking refused: ${JSON.stringify(o)}`);
    // Muse took the new customer's locks before the row: the app's booking of that number waited for it, then came second
    assert.equal(o.appWaited, true, `the app's booking did not wait for Muse's change: ${JSON.stringify(o)}`);
    assert.equal(o.r.http, 200, JSON.stringify(o));
    assert.equal(o.onA, true, JSON.stringify(o));
    assert.equal(o.order, 'muse, then the app', `Muse made the SECOND appointment: ${JSON.stringify(o)}`);
  }
});

test('ERRATA 96: a job put in another customer’s name at the SAME instant as the app booking that customer’s twin file (×6) or the same file (×4), the app 0–20 ms after → never a deadlock or an error; the app never refused; Muse never makes the second appointment (the order of the writes)', async () => {
  const rounds = [];
  const offs = [0, 2, 5, 10, 20];
  for (let i = 0; i < 10; i++) {
    const twin = i < 6;
    const day = await dayPlus(10 + (i % 5)), day2 = await dayPlus(16 + (i % 5));
    const jeanne = await customer('Jeanne', `Course${i}`);
    const { a, b } = await twins(`Ulf${i}`, 'Nom');
    const j1 = await jobV(jeanne, day);
    const card = await changeTo(j1, a, `Jeanne Course${i}`);
    const off = offs[i % 5];
    const [r, app] = await Promise.all([confirmOf(card.id, owner.jwt), (async () => { await sleep(off); return tryRpc(office.jwt, 'book_job', { p_op: randomUUID(), p_job: { customer_id: (twin ? b : a).id, day: day2, block: 'am', duration_min: 30, truck_id: truck }, p_items: [] }); })()]);
    const jp = (await q(`select id from public.jobs where customer_id = any($1) and created_by = $2`, [[a.id, b.id], office.id]))[0]?.id;
    const w = { muse: await writeOf(j1, MOVED), app: jp ? await writeOf(jp, MADE) : null };
    const order = w.muse && w.app ? (BigInt(w.muse) < BigInt(w.app) ? 'muse, then the app' : 'the app, then MUSE') : w.muse ? 'muse only' : 'app only';
    rounds.push({ twin, off, r: `${r.http}${r.code ? ' ' + r.code : ''}`, app: app.ok ? 'ok' : JSON.stringify(app.d).slice(0, 80), live: await numberJobs(a.digits), order });
    await q(`update public.jobs set deleted_at = now() where customer_id in ($1, $2, $3)`, [a.id, b.id, jeanne.id]);
  }
  V('ERRATA 96 job_customer same instant', JSON.stringify(rounds));
  rounds.forEach((x, i) => {
    assert.ok(x.r === '200' || x.r === '409 has_job', `round ${i}: ${JSON.stringify(x)}`);
    assert.equal(x.app, 'ok', `round ${i}: ${JSON.stringify(x)}`);
    assert.equal(x.order, x.r === '200' ? 'muse, then the app' : 'app only', `round ${i}: Muse made the SECOND appointment: ${JSON.stringify(x)}`);
  });
});
}

/* ———————————— ERRATA 97 (round 16): a card ended by « Modifier » reads as such ————————————
   « Modifier » hands a booking card to the app's booking screen (`{action:'proposal'}`: `cancelled`, error `continued`);
   a card drawn again reads its state from the server: it says why it ended (`ended: 'continued'`), so it is drawn
   « Continué dans l'app », never live (verify15 W15f / W15h) */
test('ERRATA 97: « Modifier » (the booking screen asks the proposal) → the card read again is `cancelled` with `ended: continued`; its « Réserver » is refused; no job', async () => {
  const c = await customer('Lino', 'Modifie');
  const thu = await nextDow(4);
  await clearLog();
  await queue({ tools: [{ name: 'propose_booking', arguments: { customer_id: c.id, services: [{ service_id: service, qty: 1 }], moment: { day: thu, block: 'am' } } }] }, { text: 'Voici la carte.' });
  const a = await ask(`réserve ${c.first} jeudi matin`, owner.jwt);
  const id = a.cards[0]?.id;
  assert.ok(id, JSON.stringify(await toolAnswers()).slice(0, 400));
  const m = await muse({ action: 'proposal', id }, owner.jwt);
  assert.equal(m.ok, true, JSON.stringify(m).slice(0, 300));
  const r = await muse({ action: 'card', id }, owner.jwt);
  assert.deepEqual([r.card?.status, r.card?.ended], ['cancelled', 'continued'], JSON.stringify(r.card).slice(0, 300));
  const tap = await muse({ action: 'confirm', id, base: BASE }, owner.jwt);
  assert.notEqual(tap.ok, true);
  assert.equal((await q(`select count(*)::int n from public.jobs where customer_id = $1 and deleted_at is null`, [c.id]))[0].n, 0);
});

/* ———————————— ERRATA 100 (round 17): verify16's V16-6 and V16-8, as verify16 wrote them ————————————
   verify16 found a deadlock new with round 16: job_step (« Annuler », « Client absent », « Remettre à l'agenda ») took the
   appointment's row, then its block; job_customer (round 16) takes the block, the file and the number, then the row — at
   the same instant the person's « Annuler » failed (500, 40P01, V16-6). V16-8 is the same kind between a booking of that
   block and « Annuler » (already there on 84787ed3). The two tests are copied below UNCHANGED, in a block of their own
   (verify16's `V` says « V16 »), with the helpers of verify16's file they use; they only logged: the lines after
   « ERRATA 100 asserted » are the outcome the errata ask (0 deadlocks), so each is red on 3bd92972. Then the other paths
   that touch an appointment, measured the same way: a move into that block (« Déplacer », Muse's `moves`) and Muse's change
   of the appointment's address (an UPDATE: its row first by nature, so the server writes it again once on 40P01). */
{
const V = (...a) => console.log('V16', ...a);
const tryRpc = async (jwt, name, body) => {
  const r = await fetch(`${API}/rest/v1/rpc/${name}`, { method: 'POST', headers: headers(jwt), body: JSON.stringify(body) });
  const text = await r.text();
  let d; try { d = JSON.parse(text); } catch { d = { raw: text }; }
  return { ok: r.ok, http: r.status, d };
};
/** the app's own booking screen (book_job as a person, no Muse header): the first block of the day that is not full */
const dayPlus = async (n) => (await q(`select (public.local_today() + $1::int)::text d`, [n]))[0].d;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
const statusOf = async (id) => (await q(`select status from public.jobs where id = $1`, [id]))[0].status;
const ownerOf = async (id) => (await q(`select customer_id from public.jobs where id = $1`, [id]))[0].customer_id;
const digitsDb = async (c) => (await q(`select phone_digits from public.customers where id = $1`, [c.id]))[0].phone_digits;
const lockWaiters = async () => (await q(`select count(*)::int n from pg_stat_activity where wait_event_type = 'Lock' and state = 'active' and pid <> pg_backend_pid()`))[0].n;
const waitFor = async (pred, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await pred()) return true; await sleep(50); } return false; };
const short2 = (x) => `${x.http}${x.code ? ' ' + x.code : ''}`;
const changeCard = async (jobId, c, from) => {
  const r = await proposeVia(`change le client du rendez-vous de ${from} pour ${c.first} Nom`, owner.jwt, 'propose_job_change', { job_id: jobId, customer_id: c.id });
  assert.ok(r.cards[0], JSON.stringify(await toolAnswers()).slice(0, 700));
  return r.cards[0];
};
const timed = async (p) => { const t0 = Date.now(); const r = await p; return { ...r, ms: Date.now() - t0 }; };

test('V16-6 (new lock order) a job put in another customer’s name vs a person CANCELLING that same job: (a) the interleaving made certain (job_customer holds the block and the file, waits on the number — held by a test transaction —, the cancel takes the row then wants the block) ×2 Muse / ×2 the app’s own change; (b) the same instant ×10 → what each side gets', async () => {
  const out = { held: [], same: [] };
  for (const who of ['muse', 'muse', 'app', 'app']) {
    const day = await dayPlus(9);
    const jeanne = await customer('Jeanne', `Dl${out.held.length}`);
    const { a } = await twins(`Ned${out.held.length}`, 'Nom');
    const j1 = await jobV(jeanne, day);
    const card = who === 'muse' ? await changeCard(j1, a, `Jeanne Dl${out.held.length}`) : null;
    const digits = await digitsDb(a);
    const c2 = await db.connect();
    let r, cancel, committed = false, waited1 = false, waited2 = false;
    try {
      await c2.query('begin');
      await c2.query(`select pg_advisory_xact_lock(hashtextextended('muse:book:n:' || $1, 0))`, [digits]);
      const pChange = timed(who === 'muse' ? confirmOf(card.id, owner.jwt) : tryRpc(owner.jwt, 'job_customer', { p_op: randomUUID(), p_job: j1, p_customer: a.id, p_vehicle: null }));
      waited1 = await waitFor(async () => (await lockWaiters()) > 0);
      const pCancel = timed(tryRpc(office.jwt, 'job_step', { p_op: randomUUID(), p_job: j1, p_action: 'cancel', p_data: { reason: 'test' } }));
      waited2 = await waitFor(async () => (await lockWaiters()) > 1, 3000);
      await c2.query('commit'); committed = true;
      [r, cancel] = await Promise.all([pChange, pCancel]);
    } finally { if (!committed) await c2.query('rollback').catch(() => {}); c2.release(); }
    out.held.push({ who, waited1, waited2, change: who === 'muse' ? { ...brief(r), ms: r.ms } : { ok: r.ok, http: r.http, d: r.ok ? null : JSON.stringify(r.d).slice(0, 160), ms: r.ms },
      cancel: { ok: cancel.ok, http: cancel.http, d: cancel.ok ? null : JSON.stringify(cancel.d).slice(0, 160), ms: cancel.ms }, status: await statusOf(j1), owner: (await ownerOf(j1)) === a.id ? 'A' : 'Jeanne' });
    await q(`update public.jobs set deleted_at = now() where customer_id in ($1, $2)`, [a.id, jeanne.id]);
  }
  V('V16-6 held', JSON.stringify(out.held));
  const offs = [0, 1, 2, 3, 5];
  for (let i = 0; i < 10; i++) {
    const day = await dayPlus(8 + (i % 5));
    const jeanne = await customer('Jeanne', `Sm${i}`);
    const { a } = await twins(`Oda${i}`, 'Nom');
    const j1 = await jobV(jeanne, day);
    const card = await changeCard(j1, a, `Jeanne Sm${i}`);
    const [r, cancel] = await Promise.all([timed(confirmOf(card.id, owner.jwt)), (async () => { await sleep(offs[i % 5]); return timed(tryRpc(office.jwt, 'job_step', { p_op: randomUUID(), p_job: j1, p_action: 'cancel', p_data: {} })); })()]);
    out.same.push({ i, change: `${short2(r)} ${r.ms}ms${r.http >= 500 ? ' ' + JSON.stringify(r).slice(0, 120) : ''}`, cancel: `${cancel.ok ? 'ok' : cancel.http + ' ' + JSON.stringify(cancel.d).slice(0, 120)} ${cancel.ms}ms`, status: await statusOf(j1) });
    await q(`update public.jobs set deleted_at = now() where customer_id in ($1, $2)`, [a.id, jeanne.id]);
  }
  V('V16-6 same instant', JSON.stringify(out.same));
  // ERRATA 100 asserted: ONE order of the locks for every path that touches an appointment (the block, the file, the
  // number, then the row): the person's « Annuler » waits for the change of customer, then cancels — never a deadlock,
  // never an error (the interleaving made certain: both waited)
  for (const h of out.held) {
    assert.equal(h.waited1, true, `the change did not wait on the number: ${JSON.stringify(h)}`);
    assert.equal(h.waited2, true, `the cancel did not wait: ${JSON.stringify(h)}`);
    assert.equal(h.cancel.ok, true, `« Annuler » failed: ${JSON.stringify(h)}`);
    assert.ok(h.change.http === 200 || h.change.ok === true, `the change failed: ${JSON.stringify(h)}`);
    assert.equal(h.status, 'cancelled', JSON.stringify(h));
    assert.equal(h.owner, 'A', JSON.stringify(h));
  }
  // the same instant: the change first then the cancel, or the cancel first and the change refused (`started`)
  for (const x of out.same) {
    assert.match(x.change, /^(200|409 started) /, `round ${x.i}: ${JSON.stringify(x)}`);
    assert.match(x.cancel, /^ok /, `round ${x.i}: « Annuler » failed: ${JSON.stringify(x)}`);
    assert.equal(x.status, 'cancelled', `round ${x.i}: ${JSON.stringify(x)}`);
  }
});

test('V16-8 (control, the code before round 16 too) a person’s booking in the SAME block as appointment J vs a person CANCELLING J (job_step: the row, then the block): the interleaving made certain (book_job holds the block, waits on the booked customer’s number — held by a test transaction —, the cancel takes J’s row then wants the block) → a deadlock already there?', async () => {
  const out = [];
  for (let k = 0; k < 2; k++) {
    const day = await dayPlus(9);
    const jeanne = await customer('Jeanne', `Ctl${k}`);
    const xc = await customer(`Xav${k}`, 'Nom');
    const j1 = await jobV(jeanne, day);
    const digits = await digitsDb(xc);
    const c2 = await db.connect();
    let book, cancel, committed = false, waited1 = false, waited2 = false;
    try {
      await c2.query('begin');
      await c2.query(`select pg_advisory_xact_lock(hashtextextended('muse:book:n:' || $1, 0))`, [digits]);
      const pBook = timed(tryRpc(office.jwt, 'book_job', { p_op: randomUUID(), p_job: { customer_id: xc.id, day, block: 'pm', duration_min: 30, truck_id: truck }, p_items: [] }));
      waited1 = await waitFor(async () => (await lockWaiters()) > 0);
      const pCancel = timed(tryRpc(owner.jwt, 'job_step', { p_op: randomUUID(), p_job: j1, p_action: 'cancel', p_data: { reason: 'test' } }));
      waited2 = await waitFor(async () => (await lockWaiters()) > 1, 3000);
      await c2.query('commit'); committed = true;
      [book, cancel] = await Promise.all([pBook, pCancel]);
    } finally { if (!committed) await c2.query('rollback').catch(() => {}); c2.release(); }
    out.push({ waited1, waited2, book: { ok: book.ok, http: book.http, d: book.ok ? null : JSON.stringify(book.d).slice(0, 140), ms: book.ms }, cancel: { ok: cancel.ok, http: cancel.http, d: cancel.ok ? null : JSON.stringify(cancel.d).slice(0, 140), ms: cancel.ms }, status: await statusOf(j1) });
    await q(`update public.jobs set deleted_at = now() where customer_id in ($1, $2)`, [xc.id, jeanne.id]);
  }
  V('V16-8', JSON.stringify(out));
  // ERRATA 100 asserted: « Annuler » takes the block before the row (book_job's order): it waits for the booking, then
  // cancels — no deadlock, both done
  for (const x of out) {
    assert.equal(x.waited1, true, JSON.stringify(x));
    assert.equal(x.waited2, true, JSON.stringify(x));
    assert.equal(x.book.ok, true, `the booking failed: ${JSON.stringify(x)}`);
    assert.equal(x.cancel.ok, true, `« Annuler » failed: ${JSON.stringify(x)}`);
    assert.equal(x.status, 'cancelled', JSON.stringify(x));
  }
});

test('ERRATA 100: « Déplacer » (move_job, Muse’s `moves`) of appointment M into the block of appointment J vs a person CANCELLING J — the interleaving made certain (move_job holds the two blocks and waits on M’s row, held by a test transaction; the cancel comes meanwhile) ×2 → no deadlock: the move, then the cancel', async () => {
  const out = [];
  for (let k = 0; k < 2; k++) {
    const day = await dayPlus(9);
    const jeanne = await customer('Jeanne', `Mv${k}`);
    const mo = await customer(`Moe${k}`, 'Nom');
    const j1 = await jobV(jeanne, day);
    const m1 = await jobV(mo, day, { block: 'am' });
    const c2 = await db.connect();
    let move, cancel, committed = false, waited1 = false, waited2 = false;
    try {
      await c2.query('begin');
      await c2.query('select id from public.jobs where id = $1 for update', [m1]);
      const pMove = timed(tryRpc(office.jwt, 'move_job', { p_op: randomUUID(), p_job: m1, p_day: day, p_block: 'pm', p_truck: truck }));
      waited1 = await waitFor(async () => (await lockWaiters()) > 0);
      const pCancel = timed(tryRpc(owner.jwt, 'job_step', { p_op: randomUUID(), p_job: j1, p_action: 'cancel', p_data: { reason: 'test' } }));
      waited2 = await waitFor(async () => (await lockWaiters()) > 1, 3000);
      await c2.query('commit'); committed = true;
      [move, cancel] = await Promise.all([pMove, pCancel]);
    } finally { if (!committed) await c2.query('rollback').catch(() => {}); c2.release(); }
    out.push({ waited1, waited2, move: { ok: move.ok, http: move.http, d: move.ok ? null : JSON.stringify(move.d).slice(0, 140), ms: move.ms },
      cancel: { ok: cancel.ok, http: cancel.http, d: cancel.ok ? null : JSON.stringify(cancel.d).slice(0, 140), ms: cancel.ms },
      status: await statusOf(j1), mBlock: (await q(`select block from public.jobs where id = $1`, [m1]))[0].block });
    await q(`update public.jobs set deleted_at = now() where customer_id in ($1, $2)`, [mo.id, jeanne.id]);
  }
  V('ERRATA 100 move vs cancel', JSON.stringify(out));
  for (const x of out) {
    assert.equal(x.waited1 && x.waited2, true, JSON.stringify(x));
    assert.equal(x.move.ok, true, `the move failed: ${JSON.stringify(x)}`);
    assert.equal(x.cancel.ok, true, `« Annuler » failed: ${JSON.stringify(x)}`);
    assert.deepEqual([x.status, x.mBlock], ['cancelled', 'pm'], JSON.stringify(x));
  }
});

test('ERRATA 100: Muse’s change of an appointment’s ADDRESS (an UPDATE of its row: the row first by nature, then the re-plan of its block) vs a person’s booking of that block — the interleaving made certain (book_job holds the block and waits on its customer’s number, held by a test transaction; Muse’s write holds the row and waits on the block; the number let go: the booking’s re-plan wants that row) ×2 → never an error: « Confirmer » 200, the booking done, the new address kept (ERRATA 105: the booking is the side PostgreSQL stops, and the server redoes it)', async () => {
  const out = [];
  for (let k = 0; k < 2; k++) {
    const day = await dayPlus(9);
    const jeanne = await customer('Jeanne', `Ad${k}`);
    const xc = await customer(`Axe${k}`, 'Nom');
    const j1 = await jobV(jeanne, day);
    const r0 = await proposeVia(`change le lieu du rendez-vous de Jeanne Ad${k}`, owner.jwt, 'propose_job_change', { job_id: j1, place: true });
    const card = r0.cards[0];
    assert.ok(card?.place?.required, JSON.stringify(await toolAnswers()).slice(0, 500));
    const place = { address: `${1401 + k} rue Saint-Denis`, unit: null, postal_code: 'H2X 3J4', city: 'Montréal', lat: 45.5155, lng: -73.565 };
    assert.equal((await muse({ action: 'revise', id: card.id, patch: { place } }, owner.jwt)).http, 200);
    const digits = await digitsDb(xc);
    const c2 = await db.connect();
    let book, r, committed = false, waited1 = false, waited2 = false;
    try {
      await c2.query('begin');
      await c2.query(`select pg_advisory_xact_lock(hashtextextended('muse:book:n:' || $1, 0))`, [digits]);
      const pBook = timed(tryRpc(office.jwt, 'book_job', { p_op: randomUUID(), p_job: { customer_id: xc.id, day, block: 'pm', duration_min: 30, truck_id: truck }, p_items: [] }));
      waited1 = await waitFor(async () => (await lockWaiters()) > 0);
      const pMuse = timed(confirmOf(card.id, owner.jwt));
      waited2 = await waitFor(async () => (await lockWaiters()) > 1, 3000);
      await c2.query('commit'); committed = true;
      [book, r] = await Promise.all([pBook, pMuse]);
    } finally { if (!committed) await c2.query('rollback').catch(() => {}); c2.release(); }
    out.push({ waited1, waited2, book: { ok: book.ok, http: book.http, d: book.ok ? null : JSON.stringify(book.d).slice(0, 140), ms: book.ms },
      muse: { ...brief(r), ms: r.ms }, address: (await q(`select address from public.jobs where id = $1`, [j1]))[0].address, status: await statusOf(j1) });
    await q(`update public.jobs set deleted_at = now() where customer_id in ($1, $2)`, [xc.id, jeanne.id]);
  }
  V('ERRATA 100 address vs booking', JSON.stringify(out));
  out.forEach((x, k) => {
    // ERRATA 105: Muse's write asks the block patiently (no lock wait to count while the number is held): the interleaving
    // shows as its answer coming only after the number was let go (3 s)
    assert.equal(x.waited1 && (x.waited2 || x.muse.ms >= 2500), true, JSON.stringify(x));
    assert.equal(x.book.ok, true, `the person's booking failed: ${JSON.stringify(x)}`);
    assert.equal(x.muse.http, 200, `Muse's change failed: ${JSON.stringify(x)}`);
    assert.deepEqual([x.address, x.status], [`${1401 + k} rue Saint-Denis`, 'booked'], JSON.stringify(x));
  });
});
}

/* ———————————— ERRATA 101 (round 17): verify16's V16-7, as verify16 wrote it ————————————
   verify16's hunt found two Muse writes that JOIN existing appointments: (a) a « customer » card giving file B the number
   of file A, each with a coming appointment (only « Déjà au dossier » said: one number, 2 appointments); (b) a
   « job_change » of the car only putting on the 2nd appointment the car of the 1st (no word: one car, 2 appointments).
   Copied below UNCHANGED (verify16's `V` says « V16 »), with the helpers of verify16's file it uses; it only logged: the
   lines after « ERRATA 101 asserted » are the outcome the errata ask (the card says it, with the two dates; a person may
   still confirm), so it is red on 53631d68. */
{
const V = (...a) => console.log('V16', ...a);
const dayPlus = async (n) => (await q(`select (public.local_today() + $1::int)::text d`, [n]))[0].d;
const numberJobs = async (digits) => (await q(`select count(*)::int n from public.jobs j join public.customers c on c.id = j.customer_id where c.phone_digits = $1 and j.deleted_at is null and j.status <> 'cancelled'`, [digits]))[0].n;
const carOf = async (c, year, make, model) => (await q(`insert into public.vehicles (customer_id, year, make, model) values ($1, $2, $3, $4) returning id`, [c.id, year, make, model]))[0].id;
/** a coming appointment of a file, with a car or none, a block */
async function jobV(c, day, o = {}) {
  const id = randomUUID();
  await q(`insert into public.jobs (id, customer_id, vehicle_id, day, block, truck_id, status, duration_min, lat, lng, created_by) values ($1, $2, $3, $4, $5, $6, 'booked', 30, 45.53, -73.62, $7)`,
    [id, c.id, o.vehicle ?? null, day, o.block ?? 'pm', truck, owner.id]);
  await q(`insert into public.job_items (job_id, description, unit_cents, status, sort) values ($1, 'Vidange chat', 7999, 'planned', 0)`, [id]);
  return id;
}

test('V16-7 the hunt, measured: (a) a Muse « customer » card gives file B the number of file A (each with a coming appointment, no car) → ?; (b) a Muse « job_change » of the car only puts on appointment 2 the car of appointment 1 (one customer, two cars) → ?', async () => {
  const day = await dayPlus(6), day2 = await dayPlus(8);
  const out = {};
  { const a = await customer('Pia', 'Numero'); const b = await customer('Rob', 'Autre');
    await jobV(a, day); await jobV(b, day2);
    const r0 = await proposeVia(`pour sa réservation, le cellulaire de Rob Autre est maintenant le ${a.digits}`, owner.jwt, 'propose_customer', { customer_id: b.id, phone: 'from_question' });
    const card = r0.cards[0];
    const r = card ? await confirmOf(card.id, owner.jwt) : null;
    out.a = { card: card ? { warnings: (card.warnings ?? []).map((w) => `${w.level}: ${w.words}`), lines: (card.lines ?? []).map((l) => `${l.label}: ${l.before} → ${l.after}`) } : JSON.stringify(await toolAnswers()).slice(0, 300), r: r ? brief(r) : null,
      bDigits: (await q(`select phone_digits from public.customers where id = $1`, [b.id]))[0].phone_digits === a.digits, live: await numberJobs(a.digits) }; }
  { const c = await customer('Sam', 'Deuxautos'); const v1 = await carOf(c, 2014, 'Honda', 'Civic'); const v2 = await carOf(c, 2019, 'Toyota', 'Rav4');
    await jobV(c, day, { vehicle: v1 }); const j2 = await jobV(c, day2, { vehicle: v2 });
    const r0 = await proposeVia(`change le véhicule du rendez-vous de Sam pour la Civic`, owner.jwt, 'propose_job_change', { job_id: j2, vehicle_id: v1 });
    const card = r0.cards[0];
    const r = card ? await confirmOf(card.id, owner.jwt) : null;
    out.b = { card: card ? { warnings: (card.warnings ?? []).map((w) => `${w.level}: ${w.words}`) } : JSON.stringify(await toolAnswers()).slice(0, 300), r: r ? brief(r) : null,
      sameCar: (await q(`select count(*)::int n from public.jobs where customer_id = $1 and vehicle_id = $2 and deleted_at is null and status = 'booked'`, [c.id, v1]))[0].n }; }
  V('V16-7', JSON.stringify(out));
  // ERRATA 101 asserted: (a) the card says plainly that this number will then have two appointments, with their two days
  // (an amber warning beside « Déjà au dossier »); (b) the car's change says the same of that car; both still confirm (200)
  const twoOf = (ws, head) => ws.filter((w) => w.startsWith(`amber: ${head}`));
  const a2 = twoOf(out.a.card.warnings, 'Ce numéro aura alors deux rendez-vous : ');
  assert.equal(a2.length, 1, JSON.stringify(out.a));
  assert.ok(a2[0].includes(frShort(day)) && a2[0].includes(frShort(day2)), `the two days: ${JSON.stringify(out.a)}`);
  assert.ok(out.a.card.warnings.some((w) => w.startsWith('amber: Déjà au dossier : ')), JSON.stringify(out.a));
  assert.equal(out.a.r.http, 200, JSON.stringify(out.a));
  const b2 = twoOf(out.b.card.warnings, 'Cette auto aura alors deux rendez-vous : ');
  assert.equal(b2.length, 1, JSON.stringify(out.b));
  assert.ok(b2[0].includes(frShort(day)) && b2[0].includes(frShort(day2)), `the two days: ${JSON.stringify(out.b)}`);
  assert.equal(out.b.r.http, 200, JSON.stringify(out.b));
});

test('ERRATA 101: no warning when only one appointment is joined — (a) file B with nothing coming takes the number of file A (one appointment); (b) the car of a past or cancelled appointment, or of none', async () => {
  const day = await dayPlus(6), day2 = await dayPlus(8);
  const a = await customer('Paul', 'Seulrdv'); const b = await customer('Remi', 'Sansrdv');
  await jobV(a, day);
  const r0 = await proposeVia(`pour sa réservation, le cellulaire de Remi Sansrdv est maintenant le ${a.digits}`, owner.jwt, 'propose_customer', { customer_id: b.id, phone: 'from_question' });
  const wa = (r0.cards[0]?.warnings ?? []).map((w) => w.words);
  assert.ok(wa.some((w) => w.startsWith('Déjà au dossier : ')), JSON.stringify(wa));
  assert.ok(!wa.some((w) => w.includes('deux rendez-vous')), JSON.stringify(wa));
  const c = await customer('Sid', 'Uneauto'); const v1 = await carOf(c, 2014, 'Honda', 'Civic'); const v2 = await carOf(c, 2019, 'Toyota', 'Rav4');
  const j1 = await jobV(c, day, { vehicle: v1 }); const j2 = await jobV(c, day2, { vehicle: v2 });
  await q(`update public.jobs set status = 'cancelled' where id = $1`, [j1]);
  const r1 = await proposeVia(`change le véhicule du rendez-vous de Sid pour la Civic`, owner.jwt, 'propose_job_change', { job_id: j2, vehicle_id: v1 });
  const wb = (r1.cards[0]?.warnings ?? []).map((w) => w.words);
  assert.ok(r1.cards[0], JSON.stringify(await toolAnswers()).slice(0, 300));
  assert.ok(!wb.some((w) => w.includes('deux rendez-vous')), JSON.stringify(wb));
});
}

/* ———————————— ERRATA 103 (round 17): « Modifier » of a block card opens the screen with its moment chosen ————————————
   verify16 (Still open 4) and the eighth shoot: a card of « jeudi matin » ({day, block}) shows « Jeu. 17 déc. · 8 h –
   12 h », but « Modifier » opened the booking screen with « Réserver · Choisis le moment » in window mode (the screen read
   the block the model named; book_job takes no block key there); a card naming its hour carried it. `{action:'proposal'}`
   now also answers the moment as « Réserver » books it (bookedMoment: in window mode a half-day is the window the card
   shows); blocks mode: the block as asked. */
test('ERRATA 103: « Modifier » (the proposal) of a block card answers its moment as « Réserver » books it — window mode: the window the card shows (block `day`, its start and end); blocks mode: the block', async () => {
  const thu = await nextDow(4);
  const cardFor = async (c, day, block) => {
    await clearLog();
    await queue({ tools: [{ name: 'propose_booking', arguments: { customer_id: c.id, services: [{ service_id: service, qty: 1 }], moment: { day, block } } }] }, { text: 'Voici la carte.' });
    const a = await ask(`réserve ${c.first} ${day} ${block}`, owner.jwt);
    assert.equal(a.cards?.length, 1, JSON.stringify(await toolAnswers()).slice(0, 600));
    return a.cards[0];
  };
  const b0 = await custWithCar('Bob', 'Modblocs');
  const c0 = await cardFor(b0, thu, 'am');
  const p0 = await muse({ action: 'proposal', id: c0.id }, owner.jwt);
  assert.equal(p0.ok, true, JSON.stringify(p0).slice(0, 300));
  assert.deepEqual([p0.moment?.day, p0.moment?.block, p0.moment?.win_start ?? null], [thu, 'am', null], JSON.stringify(p0.moment));
  assert.equal(p0.args.moment.block, 'am', 'the arguments as stored');
  await rpc(owner.jwt, 'windows_switch', { p_op: randomUUID(), p_on: true });
  try {
    const c = await custWithCar('Mia', 'Modfen');
    const card = await cardFor(c, thu, 'am');
    assert.equal(card.moment.block, 'day', JSON.stringify(card.moment));
    const p = await muse({ action: 'proposal', id: card.id }, owner.jwt);
    assert.equal(p.ok, true, JSON.stringify(p).slice(0, 300));
    assert.deepEqual([p.moment?.day, p.moment?.block, p.moment?.win_start, p.moment?.win_end, p.moment?.flex], [thu, 'day', card.moment.win_start, card.moment.win_end, false], JSON.stringify(p.moment));
    assert.equal(p.args.moment.block, 'am', 'the stored arguments unchanged');
  } finally {
    await rpc(owner.jwt, 'windows_switch', { p_op: randomUUID(), p_on: false });
  }
});

/* ———————————— ERRATA 105 (round 18): verify17's V17-4, V17-5, V17-6 and V17-8, as verify17 wrote them ————————————
   verify17 found that round 17's one order of the locks moved the deadlock instead of ending it: « Annuler » now takes
   the block before the row, while two writes still take the appointment's row first and its block after — an UPDATE of
   its position (the app's « Modifier » of the address, Muse's address card: trigger jobs_replan_on_position) and a work
   line that needs the tire machine (its foreign key holds the job's row, then job_items_machine asks the block). A write
   that locks its row before its trigger asks the block cannot be reordered: round 18 makes a deadlock harmless instead.
   The four tests are copied below UNCHANGED, in a block of their own (verify17's `V` says « V17 »), with the helpers of
   verify17's file (verify11–17, unchanged); they asserted 0 deadlocks and no 500 already: the lines after « ERRATA 105
   asserted » are the outcome the errata ask besides (each side's final answer: success or a real refusal such as
   `changed`, never 500; never a second live appointment), so each is red on 2c8f29a1. */
{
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

test('V17-4 the writes that take the ROW first (an appointment’s address: the app’s « Modifier », Muse’s address card) vs « Annuler » of that appointment (now the block first) and vs a person’s booking of its block — forced so the PERSON waits first, and at the same instant', async () => {
  const rows = [];
  for (let k = 0; k < 4; k++) {
    const day = await dayPlus(9 + (k % 2));
    // (a) the app's address change of J holds J's row and wants the block; « Annuler » J holds the block and wants the row
    { const je = await customer('Jeanne', `Pa${k}`);
      const j1 = await jobV(je, day);
      const r = await forced(holdRow, [j1], () => appPlace(j1, k), () => appCancel(j1));
      rows.push({ pair: 'forced: app address J (first) / cancel J', k, ...r, j: await blockOf(j1) });
      await gone(je); }
    // (b) Muse's address card of J the same way
    { const je = await customer('Jeanne', `Pb${k}`);
      const j1 = await jobV(je, day);
      const card = await placeCard(j1, `Jeanne Pb${k}`, k);
      const r = await forced(holdRow, [j1], () => confirmOf(card.id, owner.jwt), () => appCancel(j1));
      rows.push({ pair: 'forced: Muse address J (first) / cancel J', k, ...r, j: await blockOf(j1) });
      await gone(je); }
    // (c) Muse's address card of J vs a person booking X in J's block, the booking waiting on J's row FIRST (its re-plan)
    { const je = await customer('Jeanne', `Pc${k}`), xc = await customer(`Xpc${k}`, 'Nom');
      const j1 = await jobV(je, day);
      const card = await placeCard(j1, `Jeanne Pc${k}`, k);
      const r = await forced(holdRow, [j1], () => confirmOf(card.id, owner.jwt), () => appBookDay(xc, day, 'pm'));
      rows.push({ pair: 'forced: Muse address J (first) / app books X in J’s block', k, ...r, j: await blockOf(j1), xLive: await numberJobs(xc.digits) });
      await gone(je, xc); }
    // (d) the app's address change of J vs a person booking X in J's block, the same way
    { const je = await customer('Jeanne', `Pd${k}`), xc = await customer(`Xpd${k}`, 'Nom');
      const j1 = await jobV(je, day);
      const r = await forced(holdRow, [j1], () => appPlace(j1, k), () => appBookDay(xc, day, 'pm'));
      rows.push({ pair: 'forced: app address J (first) / app books X in J’s block', k, ...r, j: await blockOf(j1), xLive: await numberJobs(xc.digits) });
      await gone(je, xc); }
  }
  for (let i = 0; i < 10; i++) {
    const day = await dayPlus(8 + (i % 4)), off = OFFS[i];
    await q(`delete from public.rate_limits where key like 'muse:%'`);
    { const je = await customer('Jeanne', `Qa${i}`);
      const j1 = await jobV(je, day);
      const r = await together(() => appPlace(j1, i), () => appCancel(j1), off);
      rows.push({ pair: 'same instant: app address J / cancel J', i, off, ...r, j: await blockOf(j1) });
      await gone(je); }
    { const je = await customer('Jeanne', `Qb${i}`);
      const j1 = await jobV(je, day);
      const card = await placeCard(j1, `Jeanne Qb${i}`, i);
      const r = await together(() => confirmOf(card.id, owner.jwt), () => appCancel(j1), off);
      rows.push({ pair: 'same instant: Muse address J / cancel J', i, off, ...r, j: await blockOf(j1) });
      await gone(je); }
  }
  V('V17-4', JSON.stringify(rows));
  const t = tallyOf(rows, ['a', 'b']);
  t.byPair = {};
  for (const x of rows) { const p = (t.byPair[x.pair] ??= { n: 0, aOk: 0, bOk: 0, aDead: 0, bDead: 0, a500: 0, b500: 0, waited: 0 }); p.n++; if (x.a?.ok) p.aOk++; if (x.b?.ok) p.bOk++; if (x.a?.dead) p.aDead++; if (x.b?.dead) p.bDead++; if (x.a?.http >= 500) p.a500++; if (x.b?.http >= 500) p.b500++; if (x.w1 && x.w2) p.waited++; }
  V('V17-4 tally', JSON.stringify(t));
  assert.equal(t.deadlocks + t.http500, 0, JSON.stringify(t));
  // ERRATA 105 asserted: a deadlock never reaches the caller — each side's final answer is success or a real refusal (Muse's
  // own check `changed`: the appointment moved under its card), never 500; the forced pairs really met (both waited);
  // « Annuler » always done, the booking always done and X ONE live appointment, the app's own address always written
  const real = (x) => x?.ok === true || (x?.http === 409 && x?.code === 'changed');
  for (const x of rows) {
    if (x.pair.startsWith('forced')) assert.ok(x.w1 && x.w2, `the interleaving was not made: ${JSON.stringify(x)}`);
    if (/cancel J$/.test(x.pair)) {
      assert.equal(x.b?.ok, true, `« Annuler » not done: ${JSON.stringify(x)}`);
      assert.equal(x.j.status, 'cancelled', JSON.stringify(x));
    }
    if (/books X/.test(x.pair)) {
      assert.equal(x.b?.ok, true, `the booking not done: ${JSON.stringify(x)}`);
      assert.equal(x.xLive, 1, JSON.stringify(x));
    }
    if (/: app address/.test(x.pair)) assert.equal(x.a?.ok, true, `the app’s address not written: ${JSON.stringify(x)}`);
    else assert.ok(real(x.a), `Muse’s address card: ${JSON.stringify(x)}`);
  }
});

test('V17-5 the tire machine (job_items_machine, changed by round 17: the block before the job’s row): work for the machine added on J (a truck without the machine) vs « Annuler » J — forced (J’s row held, « Annuler » first) ×3 and at the same instant ×10', async () => {
  const rows = [];
  const t2 = randomUUID(); made.trucks.push(t2);
  await q(`insert into public.trucks (id, name, active, driver_id, tire_machine) values ($1, 'Auto v17', true, $2, false)`, [t2, meca.id]);
  for (let dow = 0; dow < 7; dow++) await q(`insert into public.truck_week (truck_id, dow, ranges) values ($1, $2, '[[480,1200]]') on conflict do nothing`, [t2, dow]);
  const itemsOn = (j) => (async () => {
    const r = await fetch(`${API}/rest/v1/job_items`, { method: 'POST', headers: { ...headers(office.jwt), prefer: 'return=representation' },
      body: JSON.stringify({ job_id: j, description: 'Montage de pneus', unit_cents: 4000, status: 'planned', sort: 1 }) });
    const text = await r.text(); let d; try { d = JSON.parse(text); } catch { d = { raw: text }; }
    return { ok: r.ok, http: r.status, d: r.ok ? null : d };
  })();
  const jobT2 = async (c, day) => { const id = await jobV(c, day); await q(`update public.jobs set truck_id = $2 where id = $1`, [id, t2]); return id; };
  for (let k = 0; k < 3; k++) {
    const day = await dayPlus(9 + k);
    const je = await customer('Jeanne', `Ta${k}`);
    const j1 = await jobT2(je, day);
    const r = await forced(holdRow, [j1], () => appCancel(j1), () => itemsOn(j1));
    rows.push({ pair: 'forced: cancel J (first) / tire work on J', k, ...r, j: await statusOf(j1), machine: (await q(`select needs_machine from public.jobs where id = $1`, [j1]))[0].needs_machine });
    await gone(je);
  }
  for (let i = 0; i < 10; i++) {
    const day = await dayPlus(8 + (i % 4)), off = OFFS[i];
    const je = await customer('Jeanne', `Tb${i}`);
    const j1 = await jobT2(je, day);
    const r = await together(() => itemsOn(j1), () => appCancel(j1), off);
    rows.push({ pair: 'same instant: tire work on J / cancel J', i, off, ...r, j: await statusOf(j1) });
    await gone(je);
  }
  V('V17-5', JSON.stringify(rows));
  const t = tallyOf(rows, ['a', 'b']);
  V('V17-5 tally', JSON.stringify(t));
  assert.equal(t.deadlocks + t.http500, 0, JSON.stringify(t));
  // ERRATA 105 asserted: both sides done — the work line added (201), « Annuler » done, the appointment cancelled; the forced
  // pairs really met: « Annuler » waited on the row, and the line (which asks the block patiently: no lock wait to count)
  // could not end before the row was let go (2.5 s)
  for (const x of rows) {
    if (x.pair.startsWith('forced')) assert.ok(x.w1 && x.b?.ms >= 2000, `the interleaving was not made: ${JSON.stringify(x)}`);
    assert.equal(x.a?.ok, true, JSON.stringify(x));
    assert.equal(x.b?.ok, true, JSON.stringify(x));
    assert.equal(x.j, 'cancelled', JSON.stringify(x));
  }
});

test('V17-6 the mix on ONE block ×20: at the same instant « Annuler » J, the app books X, Muse changes K’s customer to Y AND Muse books Y, Muse changes L’s address, Muse moves M into the block, the app moves N out of it → 0 deadlocks, no 500, Y has ONE live appointment', async () => {
  const rows = [];
  for (let i = 0; i < 20; i++) {
    const day = await dayPlus(8 + (i % 5));
    await q(`delete from public.rate_limits where key like 'muse:%'`);
    const je = await customer('Jeanne', `Mx${i}`), ka = await customer('Karl', `Mx${i}`), la = await customer('Lea', `Mx${i}`), mo = await customer('Moe', `Mx${i}`), no = await customer('Noe', `Mx${i}`);
    const xc = await customer(`Xmx${i}`, 'Nom'), y = await customer(`Ymx${i}`, 'Nom');
    const j1 = await jobV(je, day), k1 = await jobV(ka, day), l1 = await jobV(la, day), m1 = await jobV(mo, day, { block: 'am' }), n1 = await jobV(no, day);
    const cChange = await changeCard(k1, y, `Karl Mx${i}`);
    const cBook = await panelCard(y, day, 'pm');
    const cPlace = await placeCard(l1, `Lea Mx${i}`, i);
    const cMove = await moveCard(m1, `Moe Mx${i}`, day, 'pm');
    const jit = () => Math.floor(Math.random() * 6);
    const go = (f) => (async () => { await sleep(jit()); return o1(await timed(f())); })();
    const [cancel, book, change, mbook, place, move, out] = await Promise.all([
      go(() => appCancel(j1)), go(() => appBookDay(xc, day, 'pm')), go(() => confirmOf(cChange.id, owner.jwt)), go(() => confirmOf(cBook.id, owner.jwt)),
      go(() => confirmOf(cPlace.id, owner.jwt)), go(() => confirmOf(cMove.id, owner.jwt)), go(() => appMove(n1, day, 'eve'))]);
    rows.push({ i, cancel, book, change, mbook, place, move, out, j: await statusOf(j1), yLive: await numberJobs(y.digits), xLive: await numberJobs(xc.digits),
      k: (await ownerOf(k1)) === y.id ? 'Y' : 'Karl', l: (await blockOf(l1)).address, m: (await blockOf(m1)).block, n: (await blockOf(n1)).block });
    await gone(je, ka, la, mo, no, xc, y);
  }
  V('V17-6', JSON.stringify(rows));
  const sides = ['cancel', 'book', 'change', 'mbook', 'place', 'move', 'out'];
  const t = tallyOf(rows, sides);
  t.ok = Object.fromEntries(sides.map((s) => [s, rows.filter((x) => x[s]?.ok).length]));
  t.refused = {};
  for (const x of rows) for (const s of sides) if (x[s] && !x[s].ok) t.refused[`${s} ${x[s].http} ${x[s].code ?? ''}`] = (t.refused[`${s} ${x[s].http} ${x[s].code ?? ''}`] ?? 0) + 1;
  t.yOne = rows.filter((x) => x.yLive === 1).length;
  t.yTwo = rows.filter((x) => x.yLive > 1).length;
  V('V17-6 tally', JSON.stringify(t));
  assert.equal(t.deadlocks + t.http500, 0, JSON.stringify(t));
  assert.equal(t.yTwo, 0, JSON.stringify(t));
  // ERRATA 105 asserted: every side done or refused for a real reason, never 500 — « Annuler », the app's booking of X and
  // its move of N out always done; Y gets ONE appointment (Muse's change of K's customer or Muse's booking; the other one
  // refused `has_job` / `booked`); L's address and M's move done or refused `changed` (the block planned again under the
  // card: Muse's own check)
  assert.equal(t.ok.cancel, 20, JSON.stringify(t));
  assert.equal(t.ok.book, 20, JSON.stringify(t));
  assert.equal(t.ok.out, 20, JSON.stringify(t));
  assert.equal(t.yOne, 20, JSON.stringify(t));
  for (const k of Object.keys(t.refused)) assert.match(k, /^(?:(?:change|mbook) 409 (?:has_job|booked)|(?:place|move) 409 changed)$/, JSON.stringify(t));
  for (const x of rows) assert.equal(x.j, 'cancelled', JSON.stringify(x));
});

test('V17-8 the app’s own « Modifier » of an appointment’s ADDRESS vs « Annuler » of it, at the same instant ×40 (offsets −5…+8 ms) — no forcing: how often « Annuler » meets a deadlock', async () => {
  const rows = [];
  for (let i = 0; i < 40; i++) {
    const day = await dayPlus(8 + (i % 5)), off = OFFS[i % OFFS.length];
    const je = await customer('Jeanne', `Sa${i}`), ot = await customer('Otto', `Sa${i}`);
    const j1 = await jobV(je, day); await jobV(ot, day);
    const r = await together(() => appPlace(j1, i), () => appCancel(j1), off);
    rows.push({ i, off, ...r, j: (await blockOf(j1)).status });
    await gone(je, ot);
  }
  V('V17-8', JSON.stringify(rows));
  const t = tallyOf(rows, ['a', 'b']);
  t.cancelDead = rows.filter((x) => x.b?.dead).length; t.addressDead = rows.filter((x) => x.a?.dead).length;
  V('V17-8 tally', JSON.stringify(t));
  assert.equal(t.deadlocks + t.http500, 0, JSON.stringify(t));
  // ERRATA 105 asserted: both done every round — the address written (one row), « Annuler » done, the appointment cancelled
  for (const x of rows) {
    assert.equal(x.a?.ok, true, `the address not written: ${JSON.stringify(x)}`);
    assert.equal(x.b?.ok, true, `« Annuler » not done: ${JSON.stringify(x)}`);
    assert.equal(x.j, 'cancelled', JSON.stringify(x));
  }
});
}
