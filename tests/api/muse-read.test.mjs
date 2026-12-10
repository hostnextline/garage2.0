// Muse's reading tools (contract §7.1, §7.2, §11.3, §12, §15.3 « muse-read »), end to end on the local copy: real accounts,
// the real `muse` function, the fake Meta of tests/stack/mocks.mjs answering with the tool calls each test queues. What
// Meta receives is read in the fake's log: a mechanic's results hold only his truck's jobs and no money; and NO body Meta
// receives holds a phone number, an e-mail, a street address, a postal code, a link or a position — the customers are
// seeded with them in their names, notes and problems, a real `notify` booking text is sent, a job's address and position
// are changed (so its history holds both), a trip has its road and a truck its position.
// Everything made here is removed at the end. Run: bash tests/stack/mac/api-tests.sh muse-read
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import pg from '../stack/node_modules/pg/lib/index.js';

const K = JSON.parse(readFileSync(new URL('../stack/keys.json', import.meta.url)));
const API = 'http://127.0.0.1:54331', MOCK = 'http://127.0.0.1:8021', BASE = 'http://127.0.0.1:4173/';
const db = new pg.Pool({ host: '127.0.0.1', port: 54332, user: 'postgres', database: 'postgres', max: 3 });
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const made = { users: [], customers: [], trucks: [], jobs: [] };

async function adminUser(email, password) {
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: K.service, authorization: `Bearer ${K.service}`, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true }) });
  const d = await r.json();
  assert.ok(d.id, 'user created: ' + JSON.stringify(d));
  made.users.push(d.id);
  return d.id;
}
async function signIn(email, password) {
  const r = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: K.anon, 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
  return (await r.json()).access_token;
}
async function fn(name, body, jwt) {
  const r = await fetch(`${API}/functions/v1/${name}`, { method: 'POST', headers: { apikey: K.anon, authorization: `Bearer ${jwt || K.anon}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
}
const control = (s) => fetch(`${MOCK}/control?${s}`).then((r) => r.json());
const clearLog = () => fetch(`${MOCK}/log/clear`, { method: 'POST' });
const metaLog = async () => (await (await fetch(`${MOCK}/log`)).json()).filter((e) => e.svc === 'meta');
/** what the fake Meta answers next, in order: a turn of tool calls, then (when nothing is queued) « Réponse à : … » */
const queue = (...turns) => fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ turns }) });
const clearQueue = () => fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clear: true }) });
/** a person's question, the answer folded (stream: false) */
const ask = (jwt, question, o = {}) => fn('muse', { action: 'ask', session: o.session || randomUUID(), question, lang: 'fr', base: BASE, stream: false, ...(o.where ? { where: o.where } : {}) }, jwt);
/** the tool results Meta received, by tool name (the loop's `tool` messages, after the assistant message that called them) */
function results(log) {
  const out = [];
  for (const e of log) {
    const msgs = e.body?.messages || [];
    const calls = new Map(msgs.filter((m) => m.role === 'assistant' && Array.isArray(m.tool_calls)).flatMap((m) => m.tool_calls.map((c) => [c.id, c.function.name])));
    for (const m of msgs) if (m.role === 'tool') out.push({ name: calls.get(m.tool_call_id), content: m.content });
  }
  // each round repeats the earlier ones: one per call id
  return [...new Map(out.map((r) => [`${r.name}:${r.content}`, r])).values()];
}
const parsed = (r) => { try { return JSON.parse(r.content); } catch { return { raw: r.content }; } };
const offeredIn = (e) => (e.body?.tools || []).map((t) => t.function.name);

let owner, ownerJwt, mech, mechJwt, truck1, truck2, day, startedAt, snap;
const C = {}, J = {};
// what the customers' files hold that Meta must never see
const SECRET = {
  phones: ['514 555-1234', '5145551234', '438-555-9876', '(450) 555-7788', '555-1234'],
  emails: ['jean.tremblay@exemple.com', 'marie.c@gmail.com'],
  streets: ['1401 rue Legendre Ouest', '4500, boul. Saint-Laurent', '22 Elm Street'],
  postal: ['H4N 1H4', 'H2T1R2'],
  links: ['https://exemple.com/suivi', 'client.html#t=AbCdEfGhIjKlMnOpQrStUv123']
};

before(async () => {
  startedAt = (await q(`select now() t`))[0].t;
  [snap] = await q(`select muse, booking from public.settings where id = 1`);
  const tag = randomUUID().slice(0, 6);
  owner = await adminUser(`owner-mr-${tag}@test.local`, 'motdepasse-1');
  await q(`insert into public.staff (id, full_name, short_name, roles, email, phone, prefs) values ($1, 'Hassan Jeha', 'Hassan', '{owner}', $2, '514 555-0000', '{"texts": true}')`, [owner, `owner-mr-${tag}@test.local`]);
  mech = await adminUser(`mech-mr-${tag}@test.local`, 'motdepasse-2');
  // a mechanic with no « Agenda » nor money right: RLS gives him his truck's jobs only
  await q(`insert into public.staff (id, full_name, short_name, roles, email, rights) values ($1, 'Saleh Mécano', 'Saleh', '{mechanic}', $2,
    '{"agenda": false, "money": false, "invoices": false, "treasury": false, "map": false, "clients": false}')`, [mech, `mech-mr-${tag}@test.local`]);
  ownerJwt = await signIn(`owner-mr-${tag}@test.local`, 'motdepasse-1');
  mechJwt = await signIn(`mech-mr-${tag}@test.local`, 'motdepasse-2');
  assert.ok(ownerJwt && mechJwt);
  await q(`update public.settings set muse = jsonb_set(jsonb_set(muse, '{on}', 'true'), '{roles,mechanic}', 'true') where id = 1`);
  await q(`insert into public.secrets (key, value) values ('ghl_token', 'pit-abcdef1234567890'), ('ghl_location', 'LOC12345678') on conflict (key) do update set value = excluded.value`);
  await control('ghl=ok&ghl_ms=0&muse=ok&muse_ms=0');
  await clearQueue();
  truck1 = randomUUID(); truck2 = randomUUID(); made.trucks.push(truck1, truck2);
  await q(`insert into public.trucks (id, name, driver_id, active, start) values ($1, 'Camion Complet', $2, true, '{"label":"Chez Saleh","address":"77 rue Fleury Est","lat":45.5571234,"lng":-73.6612345}'), ($3, 'Voiture', null, true, null)`, [truck1, mech, truck2]);
  for (const t of [truck1, truck2]) for (let dow = 0; dow < 7; dow++) await q(`insert into public.truck_week (truck_id, dow, ranges) values ($1, $2, '[[480,1200]]') on conflict do nothing`, [t, dow]);
  day = (await q(`select (public.local_today() + 1)::text d`))[0].d;

  // Jean: made by the owner, every secret in his file
  C.jean = randomUUID(); made.customers.push(C.jean);
  await q(`insert into public.customers (id, first_name, last_name, phone, email, address, unit, postal_code, city, lat, lng, notes, lang, sms_ok, created_by)
    values ($1, 'Jean', 'Tremblay', '514 555-1234', 'jean.tremblay@exemple.com', '1401 rue Legendre Ouest', '3', 'H4N 1H4', 'Montréal', 45.5312898, -73.6544639,
      'Rappeler au 438-555-9876 ou marie.c@gmail.com ; chez sa fille au 4500, boul. Saint-Laurent, H2T1R2 ; voir https://exemple.com/suivi', 'fr', true, $2)`, [C.jean, owner]);
  // Marie: booked online (made by nobody on the team), a phone and a street in her name and notes
  C.marie = randomUUID(); made.customers.push(C.marie);
  await q(`insert into public.customers (id, first_name, last_name, phone, email, address, postal_code, city, lat, lng, notes, lang, sms_ok)
    values ($1, 'Marie (450) 555-7788', 'Côté 22 Elm Street', '450 555-7788', 'marie.c@gmail.com', '22 Elm Street', 'H2T1R2', 'Laval', 45.6066123, -73.7124456,
      'Code de la porte : client.html#t=AbCdEfGhIjKlMnOpQrStUv123', 'fr', true)`, [C.marie]);
  const car = randomUUID();
  await q(`insert into public.vehicles (id, customer_id, year, make, model, vin, plate, created_by) values ($1, $2, 2012, 'Honda', 'Civic', '2HGFB2F50CH123456', 'ABC 123', $3)`, [car, C.jean, owner]);
  // J1: Jean's, on the mechanic's truck; J2: Marie's, on the other vehicle (the mechanic must never see it)
  J.one = randomUUID(); J.two = randomUUID(); made.jobs.push(J.one, J.two);
  await q(`insert into public.jobs (id, customer_id, vehicle_id, day, block, truck_id, truck_pinned, status, duration_min, eta_min, stop_order, address, postal_code, lat, lng, problem, notes, created_by)
    values ($1, $2, $3, $4, 'am', $5, true, 'booked', 60, 540, 1, '1401 rue Legendre Ouest', 'H4N 1H4', 45.5312898, -73.6544639,
      'Bruit au freinage ; sa voisine au 514 555-1234 a la clé', 'Stationner au 4500, boul. Saint-Laurent', $6)`, [J.one, C.jean, car, day, truck1, owner]);
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, truck_pinned, status, duration_min, eta_min, stop_order, address, lat, lng, problem, source)
    values ($1, $2, $3, 'pm', $4, true, 'booked', 60, 780, 1, '22 Elm Street', 45.6066123, -73.7124456, 'Pneus d’hiver, appelez le (450) 555-7788', 'web')`, [J.two, C.marie, day, truck2]);
  await q(`insert into public.job_items (job_id, description, unit_cents, status, sort, created_by) values ($1, 'Vidange d’huile', 7999, 'planned', 0, $2), ($3, 'Pneus d’hiver', 12000, 'planned', 0, null)`, [J.one, owner, J.two]);
  // the job's address and position changed (its history holds both, old and new)
  await q(`update public.jobs set address = '4500, boul. Saint-Laurent', lat = 45.5223456, lng = -73.5891234 where id = $1`, [J.one]);
  // a trip with its road and destination, the mechanic's position
  await q(`insert into public.trips (job_id, staff_id, status, started_at, eta_at, km, minutes, route, dest_lat, dest_lng, expires_at)
    values ($1, $2, 'active', now(), now() + interval '20 minutes', 12.4, 20, '[[-73.6612345,45.5571234],[-73.5891234,45.5223456]]', 45.5223456, -73.5891234, now() + interval '3 hours')`, [J.one, mech]);
  await q(`insert into public.shifts (staff_id, started_at) values ($1, now() - interval '2 hours')`, [mech]);
  await q(`insert into public.positions (id, lat, lng, accuracy_m, at) values ($1, 45.5401234, -73.6201234, 8, now()) on conflict (id) do update set lat = excluded.lat, lng = excluded.lng, at = now(), deleted_at = null`, [mech]);
  // texts that came in, with the number and a street in them
  await q(`insert into public.incoming_texts (phone, name, body) values ('+14385559876', 'Marie Côté', 'Bonjour, je suis au 22 Elm Street, rappelez-moi au 438-555-9876')`);
  await q(`insert into public.incoming_calls (phone, name) values ('+14505557788', 'Marie Côté')`);
  // a real booking text: its link to the customer's page (client.html#t=…) is in `messages`
  const n = await fn('notify', { kind: 'booking', job_id: J.one, base: BASE }, ownerJwt);
  assert.ok(['sent', 'already'].includes(n.status), 'the booking text left: ' + JSON.stringify(n));
  const [m] = await q(`select body from public.messages where job_id = $1 and kind = 'booking'`, [J.one]);
  assert.match(m.body, /client\.html#t=/, 'the text holds the customer\'s link');
  await clearLog();
});

after(async () => {
  try {
    await clearQueue();
    await control('muse=ok&ghl=ok');
    await q(`update public.settings set muse = $1::jsonb, booking = $2::jsonb where id = 1`, [JSON.stringify(snap.muse), JSON.stringify(snap.booking)]);
    await q(`delete from public.muse_actions where staff_id = any($1)`, [made.users]);
    await q(`delete from public.muse_questions where staff_id = any($1)`, [made.users]);
    await q(`delete from public.muse_leases where key like any($1)`, [made.users.map((u) => `%${u}%`)]);
    await q(`delete from public.incoming_texts where at >= $1`, [startedAt]);
    await q(`delete from public.incoming_calls where at >= $1`, [startedAt]);
    await q(`delete from public.messages where job_id = any($1) or customer_id = any($2)`, [made.jobs, made.customers]);
    await q(`delete from public.public_links where job_id = any($1)`, [made.jobs]);
    await q(`delete from public.trips where job_id = any($1)`, [made.jobs]);
    await q(`delete from public.positions where id = any($1)`, [made.users]);
    await q(`delete from public.shifts where staff_id = any($1)`, [made.users]);
    await q(`delete from public.job_items where job_id = any($1)`, [made.jobs]);
    await q(`delete from public.jobs where id = any($1)`, [made.jobs]);
    await q(`delete from public.vehicles where customer_id = any($1)`, [made.customers]);
    await q(`delete from public.customers where id = any($1)`, [made.customers]);
    await q(`delete from public.truck_week where truck_id = any($1)`, [made.trucks]);
    await q(`delete from public.trucks where id = any($1)`, [made.trucks]);
    await q(`delete from public.activity where at >= $1`, [startedAt]);
    await q(`delete from public.op_log where at >= $1`, [startedAt]);
    await q(`delete from public.rate_limits where key like 'muse:%'`);
    await q(`delete from public.secrets where key in ('ghl_token', 'ghl_location')`);
    await q(`delete from public.staff where id = any($1)`, [made.users]);
    await q(`delete from auth.users where id = any($1)`, [made.users]);
  } finally { await db.end(); }
});

test('the mechanic\'s agenda holds only his truck\'s jobs; its work lines carry their prices (his own job: the « prices » rule)', async () => {
  await clearLog();
  await queue({ tools: [{ name: 'agenda', arguments: { from: day, to: day } }] });
  const a = await ask(mechJwt, 'Ma journée de demain ?');
  assert.equal(a.ok, true, JSON.stringify(a));
  const r = results(await metaLog()).find((x) => x.name === 'agenda');
  assert.ok(r, 'the agenda went to Meta');
  const jobs = parsed(r).jobs;
  // by number: an id is the scrub's (E1) to keep whole
  const [{ n1 }] = await q(`select number n1 from public.jobs where id = $1`, [J.one]);
  assert.deepEqual(jobs.map((j) => j.number), [n1], 'his truck\'s job only');
  assert.equal(jobs[0].vehicle, 'Camion Complet');
  assert.deepEqual(jobs[0].work, [{ what: 'Vidange d’huile', qty: 1, status: 'planned', unit_cents: 7999 }], 'his own job\'s lines, at their price');
});

test('the mechanic is never offered money, invoices, the treasury, the Coffre; called anyway → not_allowed', async () => {
  await clearLog();
  await queue({ tools: [{ name: 'money', arguments: { month: day.slice(0, 7) } }] });
  const a = await ask(mechJwt, 'Combien on a fait ce mois-ci en argent, les factures et la TPS ?');
  assert.equal(a.ok, true, JSON.stringify(a));
  const log = await metaLog();
  const offered = offeredIn(log[0]);
  for (const t of ['money', 'invoices', 'invoice', 'treasury', 'coffre']) assert.ok(!offered.includes(t), `${t} is not offered to him`);
  const r = results(log).find((x) => x.name === 'money');
  assert.equal(parsed(r).code, 'not_allowed', r?.content);
  assert.doesNotMatch(JSON.stringify(log), /revenue_cents|collected_cents/, 'no figure of the garage');
});

test('« texts » is refused where the conversation function refuses: another truck\'s customer', async () => {
  await clearLog();
  await queue({ tools: [{ name: 'texts', arguments: { customer_id: C.marie } }] });
  const a = await ask(mechJwt, 'Montre-moi les textos de ce client');
  assert.equal(a.ok, true, JSON.stringify(a));
  const r = results(await metaLog()).find((x) => x.name === 'texts');
  assert.equal(parsed(r).code, 'not_found', r?.content);
  assert.doesNotMatch(r.content, /Marie|Côté/);
});

test('« where » naming a job the person may not read is dropped: nothing of it reaches Meta', async () => {
  await clearLog();
  const [{ number }] = await q(`select number from public.jobs where id = $1`, [J.two]);
  const a = await ask(mechJwt, 'C’est quoi ce rendez-vous ?', { where: { path: `#/job/${J.two}`, job_id: J.two } });
  assert.equal(a.ok, true, JSON.stringify(a));
  const body = JSON.stringify((await metaLog())[0].body.messages.filter((m) => m.role !== 'user'));
  assert.doesNotMatch(body, new RegExp(`#${number}\\b|Marie|Côté|Pneus d’hiver|rendez-vous #`), 'nothing of that job is said');
});

test('day_plan says « pas encore mesuré » for a stop whose trip is not measured (« Vraies routes » on)', async () => {
  await q(`update public.settings set booking = jsonb_set(booking, '{roads_on}', 'true') where id = 1`);
  try {
    await q(`update public.jobs set eta_measured = false, eta_min = 540 where id = $1`, [J.one]);
    await clearLog();
    await queue({ tools: [{ name: 'day_plan', arguments: { day } }] });
    const a = await ask(ownerJwt, 'La journée de demain, dans quel ordre pour le camion ?');
    assert.equal(a.ok, true, JSON.stringify(a));
    const r = results(await metaLog()).find((x) => x.name === 'day_plan');
    const [{ n1 }] = await q(`select number n1 from public.jobs where id = $1`, [J.one]);
    const v = parsed(r).vehicles.find((x) => x.name === 'Camion Complet');
    const stop = v.stops.find((s) => s.number === n1);
    assert.match(stop.when, /pas encore mesuré/, JSON.stringify(stop));
    assert.doesNotMatch(stop.when, /9 h/, 'never a time that counts a trip not measured');
  } finally {
    await q(`update public.settings set booking = $1::jsonb where id = 1`, [JSON.stringify(snap.booking)]);
  }
});

test('privacy: no number, e-mail, street address, postal code, link or position in ANY body Meta receives', async () => {
  await clearLog();
  const [{ number }] = await q(`select number from public.jobs where id = $1`, [J.one]);
  const [{ id: inv }] = await q(`insert into public.invoices (job_id, customer_id, status, lines, subtotal_cents, total_cents, paid_cents, notes)
    values ($1, $2, 'draft', '[{"description":"Vidange d’huile","qty":1,"unit_cents":7999,"taxable":true}]', 7999, 9197, 0, 'Payer par virement à jean.tremblay@exemple.com') returning id`, [J.one, C.jean]);
  const runs = [
    ['Trouve le client Tremblay et sa fiche', [{ name: 'find_customer', arguments: { text: 'Tremblay' } }], [{ name: 'customer', arguments: { customer_id: C.jean } }], [{ name: 'find_customer', arguments: { text: '1234' } }]],
    [`Le rendez-vous #${number} et les textos du client`, [{ name: 'job', arguments: { job_id: J.one } }, { name: 'texts', arguments: { customer_id: C.jean } }], [{ name: 'job', arguments: { number } }]],
    ['Où est le camion ? La journée et l’équipe', [{ name: 'trucks_now', arguments: {} }, { name: 'day_plan', arguments: { day } }], [{ name: 'team', arguments: {} }, { name: 'hours', arguments: {} }]],
    ['L’agenda de demain et la voiture du client', [{ name: 'agenda', arguments: { from: day, to: day } }], [{ name: 'vehicle', arguments: { vin: '2HGFB2F50CH123456' } }]],
    ['Les factures et l’argent', [{ name: 'invoices', arguments: {} }, { name: 'invoice', arguments: { invoice_id: inv } }]],
    ['Les appels et textos du client reçus', [{ name: 'incoming', arguments: {} }, { name: 'customer', arguments: { customer_id: C.marie } }]],
    ['Les réglages de réservation et de la compagnie', [{ name: 'settings', arguments: { part: 'booking' } }, { name: 'settings', arguments: { part: 'company' } }], [{ name: 'settings', arguments: { part: 'hours' } }]]
  ];
  await q(`update public.settings set company = coalesce(company, '{}'::jsonb) || '{"name":"Mécanique Mobile H.I.S","phone":"438 901-6606","email":"info@his.test","address":"8255 av. Mountain Sights, H4P 2B5"}'::jsonb where id = 1`);
  try {
    for (const [question, ...turns] of runs) {
      await queue(...turns.map((tools) => ({ tools })));
      const a = await ask(ownerJwt, question);
      assert.equal(a.ok, true, `${question}: ${JSON.stringify(a)}`);
    }
  } finally {
    await q(`delete from public.invoices where id = $1`, [inv]);
  }
  const log = await metaLog();
  const done = new Set(results(log).map((r) => r.name));
  for (const t of ['find_customer', 'customer', 'job', 'texts', 'trucks_now', 'day_plan', 'team', 'hours', 'agenda', 'vehicle', 'invoices', 'invoice', 'incoming', 'settings']) {
    assert.ok(done.has(t), `${t} answered Meta`);
  }
  // the tools did read the secrets' rows (the answers are not empty): Jean is found by his name AND by his number's digits
  const found = results(log).filter((r) => r.name === 'find_customer').map(parsed);
  assert.ok(found.every((f) => f.customers?.some((c) => c.id === C.jean && c.last4 === '1234')), JSON.stringify(found));
  const all = log.map((e) => JSON.stringify(e.body));
  for (const body of all) {
    for (const s of [...SECRET.phones, ...SECRET.emails, ...SECRET.streets, ...SECRET.postal, ...SECRET.links, '438 901-6606', 'info@his.test', 'Mountain Sights', 'H4P 2B5', 'rue Fleury']) {
      assert.ok(!body.includes(s), `« ${s} » reached Meta`);
    }
    // the ids (uuids, call ids, hashes) and the ISO times out first: their digits are not numbers
    const bare = body.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ' ').replace(/\b(?:call_)?[0-9a-f]{16,}\b/gi, ' ')
      .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g, ' ');
    assert.doesNotMatch(bare, /\d{7,}/, 'a 7-digit run');
    assert.doesNotMatch(bare, /[\w.+-]+@[\w-]+\.[\w.]+/, 'an e-mail');
    assert.doesNotMatch(bare, /\b\d{1,5},? (?:rue|boul\.?|boulevard|avenue|av\.|chemin|ch\.)\s/i, 'a street address');
    assert.doesNotMatch(bare, /\b[A-Z]\d[A-Z] ?\d[A-Z]\d\b/i, 'a postal code');
    assert.doesNotMatch(bare, /https?:|client\.html#|#t=|#suivi=/i, 'a link');
    assert.doesNotMatch(bare, /-?\d{2}\.\d{4,}/, 'a position');
  }
});
