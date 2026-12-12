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

test('ERRATA 72 (c): a card made AFTER a booking (a second appointment) still books', async () => {
  const { c, fri, d } = await thursdayCard('Fanny', 'Seconde');
  assert.equal((await muse({ action: 'confirm', id: d.card.id, base: BASE }, owner.jwt)).ok, true);
  await reply(c.phone, 'Et une autre vidange vendredi pour l’auto de ma fille?');
  await queue({ tools: [{ name: 'moments', arguments: { services: ['s1'], day: fri } }] }, { tools: [{ name: 'propose_booking', arguments: { offer: 1 } }] }, { text: `Bien sûr Fanny, ${frLong(fri)}.` });
  const f = await draft(owner.jwt, { customer_id: c.id });
  assert.equal(f.card?.type, 'booking', JSON.stringify(f));
  const ok = await muse({ action: 'confirm', id: f.card.id, base: BASE }, owner.jwt);
  assert.equal(ok.ok, true, JSON.stringify(ok));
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
