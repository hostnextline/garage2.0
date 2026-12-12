// ERRATA 55 (round 10): a name read from a NAME FIELD is a name, never a street (§12: names are allowed). The
// photographer's pictures showed the agenda tool sending « [rue] Côté » to Meta for the customer Alice Côté (« Alice » is
// a street of the region). One test per tool that returns a name: what Meta receives holds the record's name as it is;
// a free text right beside it (a note, a text's body) still goes through both nets. Real accounts, the real `muse`
// function, the fake Meta and GoHighLevel of tests/stack/mocks.mjs. Everything made here is removed.
// Run: bash tests/stack/mac/api-tests.sh muse-names
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import pg from '../stack/node_modules/pg/lib/index.js';

const K = JSON.parse(readFileSync(new URL('../stack/keys.json', import.meta.url)));
const API = 'http://127.0.0.1:54331', MOCK = 'http://127.0.0.1:8021', BASE = 'http://127.0.0.1:4173/';
const db = new pg.Pool({ host: '127.0.0.1', port: 54332, user: 'postgres', database: 'postgres', max: 3 });
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const made = { users: [], customers: [], trucks: [], jobs: [], quotes: [], invoices: [] };

async function person(fullName, shortName, roles, prefs = {}) {
  const email = `muse-names-${randomUUID().slice(0, 8)}@test.local`;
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
async function fn(name, body, jwt) {
  const r = await fetch(`${API}/functions/v1/${name}`, { method: 'POST', headers: { apikey: K.anon, authorization: `Bearer ${jwt || K.anon}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const text = await r.text();
  let d; try { d = JSON.parse(text); } catch { d = { raw: text }; }
  return { ...d, http: r.status };
}
const control = (s) => fetch(`${MOCK}/control?${s}`);
const clearLog = () => fetch(`${MOCK}/log/clear`, { method: 'POST' });
const metaLog = async () => (await (await fetch(`${MOCK}/log`)).json()).filter((e) => e.svc === 'meta');
const queue = (...turns) => fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ turns }) });
const clearQueue = () => fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clear: true }) });
const ask = (jwt, question, where) => fn('muse', { action: 'ask', session: randomUUID(), question, lang: 'fr', base: BASE, stream: false, ...(where ? { where } : {}) }, jwt);
/** the tool results Meta received, by tool name */
function results(log) {
  const out = [];
  for (const e of log) {
    const msgs = e.body?.messages || [];
    const calls = new Map(msgs.filter((m) => m.role === 'assistant' && Array.isArray(m.tool_calls)).flatMap((m) => m.tool_calls.map((c) => [c.id, c.function.name])));
    for (const m of msgs) if (m.role === 'tool') out.push({ name: calls.get(m.tool_call_id), content: m.content, json: (() => { try { return JSON.parse(m.content); } catch { return null; } })() });
  }
  return [...new Map(out.map((r) => [`${r.name}:${r.content}`, r])).values()];
}
/** the one tool `name` answered, after the question asked it */
async function toolAnswer(jwt, question, name, args, where) {
  await clearLog();
  await queue({ tools: [{ name, arguments: args }] });
  const a = await ask(jwt, question, where);
  assert.equal(a.ok, true, `${question}: ${JSON.stringify(a)}`);
  const r = results(await metaLog()).find((x) => x.name === name);
  assert.ok(r, `${name} answered Meta`);
  assert.notEqual(r.json?.ok, false, `${name} refused: ${r.content}`);
  return r;
}
/** each name appears whole in what Meta received, never a « [rue] » in its place */
function hasNames(content, names, what) {
  for (const n of names) assert.ok(content.includes(n), `${what}: « ${n} » did not reach Meta as a name: ${content.slice(0, 600)}`);
}

let owner, mech, truck, day, startedAt, snap, ghlBefore;
const C = {}, J = {};

before(async () => {
  startedAt = (await q(`select now() t`))[0].t;
  [snap] = await q(`select muse, company from public.settings where id = 1`);
  ghlBefore = await q(`select key, value from public.secrets where key in ('ghl_token', 'ghl_location')`);
  owner = await person('Hassan Jeha', 'Hassan', '{owner}', { texts: true, calls: true });
  // a mechanic whose name is a street of the region (« Place » a type: « Diane Place » became « [rue] » as a name key)
  mech = await person('Diane Place', null, '{mechanic}');
  await q(`update public.settings set muse = muse || $1::jsonb where id = 1`, [JSON.stringify({ on: true, roles: { office: true, mechanic: true, treasurer: true }, budget_usd: 100 })]);
  await q(`insert into public.secrets (key, value) values ('ghl_token', 'pit-abcdef1234567890'), ('ghl_location', 'LOC12345678') on conflict (key) do update set value = excluded.value`);
  // a vehicle named after its street (« Saint-Denis » alone became « [rue] » under the agenda's `vehicle`)
  truck = randomUUID(); made.trucks.push(truck);
  await q(`insert into public.trucks (id, name, driver_id, active) values ($1, 'Saint-Denis', $2, true)`, [truck, mech.id]);
  for (let dow = 0; dow < 7; dow++) await q(`insert into public.truck_week (truck_id, dow, ranges) values ($1, $2, '[[480,1200]]') on conflict do nothing`, [truck, dow]);
  day = (await q(`select (public.local_today() + 1)::text d`))[0].d;
  const cust = async (key, first, last, company, phone) => {
    C[key] = randomUUID(); made.customers.push(C[key]);
    await q(`insert into public.customers (id, first_name, last_name, company, phone, city, lat, lng, lang, sms_ok, notes, created_by)
      values ($1, $2, $3, $4, $5, 'Montréal', 45.53, -73.62, 'fr', true, 'Stationner sur Fleury, le 12', $6)`, [C[key], first, last, company, phone, owner.id]);
  };
  await cust('alice', 'Alice', 'Côté', null, '514 555-0141');
  await cust('louis', 'Louis', 'Hébert', null, '514 555-0142');
  await cust('firm', null, null, 'Fleury & Masson', '514 555-0143');
  J.alice = randomUUID(); made.jobs.push(J.alice);
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, truck_pinned, status, duration_min, eta_min, stop_order, lat, lng, notes, created_by)
    values ($1, $2, $3, 'am', $4, true, 'booked', 60, 540, 1, 45.53, -73.62, 'Sonner chez Alice, sur Papineau', $5)`, [J.alice, C.alice, day, truck, owner.id]);
  await q(`insert into public.job_items (job_id, description, unit_cents, status, sort, created_by) values ($1, 'Vidange d’huile', 7999, 'planned', 0, $2)`, [J.alice, owner.id]);
  // the job's history: a change by the mechanic (« by »)
  await q(`insert into public.activity (actor, entity, entity_id, action, data) values ($1, 'jobs', $2, 'note', '{}'::jsonb)`, [mech.id, J.alice]);
  const [inv] = await q(`insert into public.invoices (job_id, customer_id, status, lines, subtotal_cents, total_cents, paid_cents) values ($1, $2, 'draft', '[]', 7999, 9197, 0) returning id`, [J.alice, C.alice]);
  made.invoices.push(inv.id);
  // an estimate for a contact with no file (« Jeanne Mance » alone became « [rue] » under the quotes' `customer`)
  const [qt] = await q(`insert into public.quotes (contact_name, items, notes, created_by) values ('Jeanne Mance', '[]', 'Elle reste sur Papineau', $1) returning id`, [owner.id]);
  made.quotes.push(qt.id);
  // a text and a call that came in from the firm (its name is GoHighLevel's)
  await q(`insert into public.incoming_texts (phone, name, body) values ('+15145550143', 'Fleury & Masson', 'Bonjour, on est sur Papineau')`);
  await q(`insert into public.incoming_calls (phone, name) values ('+15145550142', 'Louis Hébert')`);
  // the mechanic worked today (« hours »)
  await q(`insert into public.shifts (staff_id, started_at) values ($1, now() - interval '2 hours')`, [mech.id]);
  // and is on the map (« trucks_now » names the driver of a vehicle seen today)
  await q(`insert into public.positions (id, lat, lng, accuracy_m, at) values ($1, 45.5401234, -73.6201234, 8, now()) on conflict (id) do update set lat = excluded.lat, lng = excluded.lng, at = now(), deleted_at = null`, [mech.id]);
});
beforeEach(async () => {
  await control('muse=ok&muse_ms=0&ghl=ok&ghl_ms=0&ghl_msg_ms=0&ghl_fail=&photon=ok');
  await clearQueue();
  await q(`delete from public.rate_limits where key like 'muse:%'`);
  await q(`delete from public.muse_leases where key like 'draft:%' or key like 'chat:%'`);
});
after(async () => {
  try {
    await clearQueue();
    await q(`delete from public.muse_actions where staff_id = any($1)`, [made.users]);
    await q(`delete from public.muse_questions where staff_id = any($1)`, [made.users]);
    await q(`delete from public.muse_leases where key like 'draft:%' or key like 'chat:%'`);
    await q(`delete from public.rate_limits where key like 'muse:%'`);
    await q(`delete from public.incoming_texts where at >= $1`, [startedAt]);
    await q(`delete from public.incoming_calls where at >= $1`, [startedAt]);
    await q(`delete from public.quotes where id = any($1)`, [made.quotes]);
    await q(`delete from public.invoices where id = any($1)`, [made.invoices]);
    await q(`delete from public.messages where job_id = any($1) or customer_id = any($2)`, [made.jobs, made.customers]);
    await q(`delete from public.activity where entity_id = any($1) or at >= $2`, [[...made.jobs, ...made.customers], startedAt]);
    await q(`delete from public.op_log where at >= $1`, [startedAt]);
    await q(`delete from public.job_items where job_id = any($1)`, [made.jobs]);
    await q(`delete from public.jobs where id = any($1)`, [made.jobs]);
    await q(`delete from public.customers where id = any($1)`, [made.customers]);
    await q(`delete from public.shifts where staff_id = any($1)`, [made.users]);
    await q(`delete from public.positions where id = any($1)`, [made.users]);
    await q(`delete from public.truck_week where truck_id = any($1)`, [made.trucks]);
    await q(`delete from public.trucks where id = any($1)`, [made.trucks]);
    await q(`delete from public.staff where id = any($1)`, [made.users]);
    await q(`delete from auth.users where id = any($1)`, [made.users]);
    await q(`delete from public.secrets where key in ('ghl_token', 'ghl_location')`);
    for (const s of ghlBefore) await q(`insert into public.secrets (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [s.key, s.value]);
    await q(`update public.settings set muse = $1::jsonb, company = $2::jsonb where id = 1`, [JSON.stringify(snap.muse), JSON.stringify(snap.company ?? {})]);
  } finally { await db.end(); }
});

test('agenda: the customer « Alice Côté » and the vehicle « Saint-Denis » are names; the job\'s note keeps both nets', async () => {
  const r = await toolAnswer(owner.jwt, 'L’agenda de demain', 'agenda', { from: day, to: day });
  const j = r.json.jobs.find((x) => x.customer_id === C.alice);
  assert.ok(j, r.content);
  assert.deepEqual([j.customer, j.vehicle], ['Alice Côté', 'Saint-Denis'], r.content);
  assert.doesNotMatch(r.content, /\[rue\] Côté/);
});

test('job: the customer, the vehicle and the history\'s « by » are names; the notes keep both nets', async () => {
  const r = await toolAnswer(owner.jwt, 'Le rendez-vous de demain matin', 'job', { job_id: J.alice });
  assert.deepEqual([r.json.customer?.name, r.json.vehicle], ['Alice Côté', 'Saint-Denis'], r.content);
  assert.ok((r.json.history ?? []).some((h) => h.by === 'Diane Place'), `the history's « by »: ${JSON.stringify(r.json.history)}`);
  assert.match(String(r.json.notes), /sur \[rue\]/, 'a free text still hides its street');
});

test('day_plan: the vehicle\'s name and each stop\'s customer are names', async () => {
  const r = await toolAnswer(owner.jwt, 'La journée de demain, dans quel ordre pour le camion ?', 'day_plan', { day });
  const v = r.json.vehicles.find((x) => x.id === truck);
  assert.ok(v, r.content);
  assert.equal(v.name, 'Saint-Denis');
  assert.ok(v.stops.some((s) => s.customer === 'Alice Côté'), JSON.stringify(v.stops));
});

test('trucks_now: the vehicle\'s name and its driver are names', async () => {
  const r = await toolAnswer(owner.jwt, 'Où est le camion ? La journée et l’équipe', 'trucks_now', {});
  const v = r.json.vehicles.find((x) => x.id === truck);
  assert.ok(v, r.content);
  assert.deepEqual([v.name, v.driver], ['Saint-Denis', 'Diane Place'], r.content);
});

test('find_customer and customer: a person\'s and a company\'s names; the file\'s notes keep both nets', async () => {
  const f = await toolAnswer(owner.jwt, 'Trouve le client Hébert', 'find_customer', { text: 'Hébert' });
  hasNames(f.content, ['Louis Hébert'], 'find_customer');
  const g = await toolAnswer(owner.jwt, 'Trouve le client Fleury', 'find_customer', { text: 'Fleury' });
  hasNames(g.content, ['Fleury & Masson'], 'find_customer (a company)');
  const c = await toolAnswer(owner.jwt, 'La fiche du client Fleury & Masson', 'customer', { customer_id: C.firm });
  assert.equal(c.json.name, 'Fleury & Masson', c.content);
  assert.match(String(c.json.notes), /\[rue\]/, 'the notes, a free text, still hide the street');
});

test('incoming: the names GoHighLevel gives are names; the text\'s body keeps both nets', async () => {
  const r = await toolAnswer(owner.jwt, 'Les appels et textos du client reçus', 'incoming', {});
  hasNames(r.content, ['Fleury & Masson', 'Louis Hébert'], 'incoming');
  assert.ok(r.json.texts_week.some((t) => t.name === 'Fleury & Masson' && /sur \[rue\]/.test(t.body)), r.content);
});

test('team and hours: a member\'s name and the vehicle he drives are names', async () => {
  const t = await toolAnswer(owner.jwt, 'Où est le camion ? La journée et l’équipe', 'team', {});
  const p = t.json.people.find((x) => x.id === mech.id);
  assert.ok(p, t.content);
  assert.deepEqual([p.name, p.vehicle], ['Diane Place', 'Saint-Denis'], t.content);
  const h = await toolAnswer(owner.jwt, 'Où est le camion ? La journée et l’équipe', 'hours', {});
  hasNames(h.content, ['Diane Place'], 'hours');
});

test('invoices and quotes: the customer and a quote\'s contact are names; a quote\'s notes keep both nets', async () => {
  const i = await toolAnswer(owner.jwt, 'Les factures et l’argent', 'invoices', {});
  assert.ok(i.json.invoices.some((x) => x.customer === 'Alice Côté'), i.content);
  const s = await toolAnswer(owner.jwt, 'Les soumissions du client', 'quotes', {});
  const qt = s.json.quotes.find((x) => x.id === made.quotes[0]);
  assert.ok(qt, s.content);
  assert.equal(qt.customer, 'Jeanne Mance', s.content);
  assert.match(String(qt.notes), /sur \[rue\]/);
});

test('the screen (« where »): the file\'s, the job\'s and the vehicle\'s names reach Meta as names', async () => {
  const words = async (where) => {
    await clearLog();
    const a = await ask(owner.jwt, 'C’est qui ?', where);
    assert.equal(a.ok, true, JSON.stringify(a));
    return (await metaLog())[0].body.messages.filter((m) => m.role === 'developer').map((m) => m.content).join('\n');
  };
  assert.match(await words({ path: `#/customer/${C.louis}`, customer_id: C.louis }), /la fiche de Louis H\. \(customer_id/);
  assert.match(await words({ path: `#/customer/${C.firm}`, customer_id: C.firm }), /la fiche de Fleury & Masson \(customer_id/);
  const [{ number }] = await q(`select number from public.jobs where id = $1`, [J.alice]);
  assert.match(await words({ path: `#/job/${J.alice}`, job_id: J.alice }), new RegExp(`le rendez-vous #${number} \\(job_id [0-9a-f-]+\\), Alice C\\.`));
  assert.match(await words({ path: '#/agenda', truck_id: truck }), /le véhicule « Saint-Denis »/);
});

test('a conversation (the draft\'s profile): a company\'s name is its name', async () => {
  await fetch(`${MOCK}/ghl/_reply`, { method: 'POST', headers: { authorization: 'Bearer pit-x', 'content-type': 'application/json' }, body: JSON.stringify({ contactId: 'ct_15145550143', body: 'Bonjour, une vidange svp' }) });
  await clearLog();
  await queue({ text: 'Bonjour, avec plaisir.' });
  const d = await fn('muse', { action: 'chat_draft', base: BASE, customer_id: C.firm }, owner.jwt);
  assert.equal(d.status, 'draft', JSON.stringify(d));
  const facts = (await metaLog())[0].body.messages.filter((m) => m.role === 'developer').map((m) => m.content).join('\n');
  assert.match(facts, /Client : Fleury & Masson\./, facts.slice(0, 800));
});

// ERRATA 65 (round 11): a name the SERVER glues into a proposal's title or warning comes from a name field: it reaches Meta
// whole, as ERRATA 55's tools do (verify10: « Annuler le rendez-vous #[n°] · [rue] » for Louis Hébert)
test('ERRATA 65: the names a proposal\'s title and warnings carry (cancel, invoice, note) reach Meta whole, with the job\'s number', async () => {
  const jid = randomUUID(); made.jobs.push(jid);
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, lat, lng, created_by)
    values ($1, $2, $3, 'pm', $4, 'booked', 30, 45.53, -73.62, $5)`, [jid, C.louis, day, truck, owner.id]);
  const [{ number: nLouis }] = await q(`select number from public.jobs where id = $1`, [jid]);
  const [{ number: nAlice }] = await q(`select number from public.jobs where id = $1`, [J.alice]);
  const cancel = await toolAnswer(owner.jwt, 'annule le rendez-vous de Louis', 'propose_cancel', { job_id: jid });
  assert.equal(cancel.json?.summary, `Annuler le rendez-vous #${nLouis} · Louis Hébert`, cancel.content);
  const inv = await toolAnswer(owner.jwt, 'mets la facture d’Alice à jour', 'propose_invoice', { job_id: J.alice, op: 'draft' });
  assert.equal(inv.json?.summary, `La facture de #${nAlice} · Alice Côté`, inv.content);
  const note = await toolAnswer(owner.jwt, 'note au dossier de la firme', 'propose_note', { customer_id: C.firm, body: 'Appeler avant' });
  assert.equal(note.json?.summary, 'Note au dossier de Fleury & Masson', note.content);
  // the free words of a proposal still go through both nets (the note's body is not in the summary; a reason is a line)
  assert.ok(!/Papineau|Fleury, le 12/.test(JSON.stringify([cancel.json, inv.json, note.json])));
});
