// « No street address to Meta » end to end (contract §12, review-server F1, build-verify « still open » 1, fix2 A): a
// customer's note and a job's note written the way people write a street — lower case, « de / du / de la » before the
// name, no type, capitals, a name right before it, an apartment, a postal code glued — reach the real function `muse`
// through its tools (customer, agenda, job); NOTHING of them is in ANY body the fake Meta received. One street is only
// known because another customer of ours lives on it (the scrub's first layer, streets.ts): « 4500 papineau ».
// Fakes only (tests/stack/mocks.mjs); everything made here is removed.
// Run alone: HIS_STACK=… bash tests/stack/mac/api-tests.sh tests/api/muse-privacy.test.mjs
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import pg from '../stack/node_modules/pg/lib/index.js';

const K = JSON.parse(readFileSync(new URL('../stack/keys.json', import.meta.url)));
const API = 'http://127.0.0.1:54331', MOCK = 'http://127.0.0.1:8021', BASE = 'http://127.0.0.1:4173/';
const db = new pg.Pool({ host: '127.0.0.1', port: 54332, user: 'postgres', database: 'postgres', max: 3 });
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const made = { users: [], customers: [], trucks: [] };
let snap, owner, meca, truck, dayN = 140;

async function person(fullName, shortName, roles, rights = {}) {
  const email = `muse-privacy-${randomUUID().slice(0, 8)}@test.local`;
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: K.service, authorization: `Bearer ${K.service}`, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'motdepasse-1', email_confirm: true }) });
  const id = (await r.json()).id;
  assert.ok(id);
  made.users.push(id);
  await q(`insert into public.staff (id, full_name, short_name, roles, email, rights) values ($1, $2, $3, $4, $5, $6)`, [id, fullName, shortName, roles, email, JSON.stringify(rights)]);
  const t = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: K.anon, 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'motdepasse-1' }) });
  const jwt = (await t.json()).access_token;
  assert.ok(jwt);
  return { id, jwt };
}
const newDay = async () => (await q(`select (public.local_today() + $1::int)::text d`, [dayN++]))[0].d;
async function customer(first, last, o = {}) {
  const id = randomUUID(); made.customers.push(id);
  await q(`insert into public.customers (id, first_name, last_name, phone, lang, sms_ok, city, address, lat, lng, notes, created_by)
    values ($1, $2, $3, $4, 'fr', true, 'Montréal', $5, 45.52, -73.60, $6, $7)`,
  [id, first, last, `514 7${String(10 + (process.pid % 80)).padStart(2, '0')}-${String(2000 + made.customers.length * 13).slice(-4)}`, o.address ?? null, o.notes ?? null, owner.id]);
  return { id };
}
const headers = (jwt) => ({ apikey: K.anon, authorization: `Bearer ${jwt || K.anon}`, 'content-type': 'application/json' });
async function ask(question, jwt, where) {
  const r = await fetch(`${API}/functions/v1/muse`, { method: 'POST', headers: headers(jwt),
    body: JSON.stringify({ action: 'ask', base: BASE, lang: 'fr', session: randomUUID(), question, ...(where ? { where } : {}) }) });
  if (!(r.headers.get('content-type') || '').startsWith('text/event-stream')) return { status: r.status, refusal: await r.json() };
  await r.text();
  return { status: r.status };
}
const queue = (turns) => fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ turns }) });
const control = (qs) => fetch(`${MOCK}/control?${qs}`);
const log = async () => (await fetch(`${MOCK}/log`)).json();
const clearLog = () => fetch(`${MOCK}/log/clear`, { method: 'POST' });
const metaBodies = async () => (await log()).filter((l) => l.svc === 'meta').map((l) => JSON.stringify(l.body));

/** the forms the verifier proved leaking (build-verify.md), and more of the same kind */
const NOTE = 'je suis au 4500 de lorimier app 3. adresse: 4500 papineau. sinon au 5555 du Parc, ou 1234 de Maisonneuve O. ' +
  'Son frère Marc 4500 Papineau, sa mère 4500 PAPINEAU APP 12 (H2H1V6), le bureau 10 Place Ville Marie, le chalet 1234 sherbrooke est.';
const JOB_NOTE = 'laisser l’auto au 1234 de la Montagne, ou chez Luc 4500 papineau, ou 55 elm st, ou 6500 de Normanville';
/** every street of these notes, as a pattern: none may be in what Meta received */
const LEAKS = [/4500 de lorimier/i, /4500,? papineau/i, /5555 du parc/i, /1234 de maisonneuve/i, /1234 de la montagne/i, /10 place ville/i,
  /1234 sherbrooke/i, /55 elm/i, /6500 de normanville/i, /h2h ?1v6/i, /app 3\b/i, /app 12\b/i];

before(async () => {
  [snap] = await q(`select muse, booking from public.settings where id = 1`);
  await q(`delete from public.rate_limits where key like 'muse:%'`);
  owner = await person('Hassan Privé', 'HassanP', '{owner}');
  meca = await person('Marc Privé', 'MarcP', '{mechanic}');
  await q(`update public.settings set muse = muse || $1::jsonb where id = 1`,
    [JSON.stringify({ on: true, roles: { office: true, mechanic: true, treasurer: true }, budget_usd: 100 })]);
  truck = randomUUID(); made.trucks.push(truck);
  await q(`insert into public.trucks (id, name, active, driver_id) values ($1, 'Camion Privé', true, $2)`, [truck, meca.id]);
});
beforeEach(async () => {
  await control('muse=ok&muse_ms=0&ghl=ok&ghl_ms=0&ghl_msg_ms=0&ghl_fail=&photon=ok');
  await fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clear: true }) });
  await q(`delete from public.rate_limits where key like 'muse:%'`);
  await q(`delete from public.muse_leases where key like 'q:%'`);
  await clearLog();
});
after(async () => {
  try {
    const jobs = (await q(`select id from public.jobs where customer_id = any($1)`, [made.customers])).map((r) => r.id);
    for (const [sql, p] of [
      [`delete from public.muse_actions where staff_id = any($1)`, [made.users]],
      [`delete from public.muse_questions where staff_id = any($1)`, [made.users]],
      [`delete from public.muse_leases where key like 'q:%' or holder = any($1)`, [made.users]],
      [`delete from public.rate_limits where key like 'muse:%'`, []],
      [`delete from public.activity where entity_id = any($1) or actor = any($2)`, [[...jobs, ...made.customers], made.users]],
      [`delete from public.job_items where job_id = any($1)`, [jobs]],
      [`delete from public.jobs where id = any($1)`, [jobs]],
      [`delete from public.customers where id = any($1)`, [made.customers]],
      [`delete from public.truck_week where truck_id = any($1)`, [made.trucks]],
      [`delete from public.trucks where id = any($1)`, [made.trucks]],
      [`update public.settings set muse = $1::jsonb where id = 1`, [JSON.stringify(snap.muse)]],
      [`delete from public.staff where id = any($1)`, [made.users]]
    ]) { try { await q(sql, p); } catch (e) { console.error('cleanup', sql.slice(0, 60), e.message); } }
    for (const id of made.users) await fetch(`${API}/auth/v1/admin/users/${id}`, { method: 'DELETE', headers: { apikey: K.service, authorization: `Bearer ${K.service}` } });
  } finally { await db.end(); }
});

test('no street of a customer\'s note nor of a job\'s note, written the way people write it, in ANY body the fake Meta received (the owner)', async () => {
  // another customer of ours lives on Papineau: « 4500 papineau » (no type, no lead, lower case) is a street of our files
  await customer('Voisin', 'Papineau', { address: '1200, avenue Papineau, Montréal, QC H2K 4J1' });
  const c = await customer('Paula', 'Privée', { notes: NOTE });
  const day = await newDay();
  const jobId = randomUUID();
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, notes, lat, lng, created_by)
    values ($1, $2, $3, 'am', $4, 'booked', 30, $5, 45.52, -73.60, $6)`, [jobId, c.id, day, truck, JOB_NOTE, owner.id]);
  await queue([{ tools: [{ name: 'customer', arguments: { customer_id: c.id } }, { name: 'agenda', arguments: { from: day, to: day, customer_id: c.id } }] },
    { tools: [{ name: 'job', arguments: { job_id: jobId } }] }, { text: 'Voilà.' }]);
  const r = await ask('résume-moi Paula et sa job', owner.jwt, { path: `#/customer/${c.id}`, customer_id: c.id });
  assert.equal(r.status, 200, JSON.stringify(r.refusal ?? ''));
  const bodies = await metaBodies();
  assert.ok(bodies.length >= 3, `three rounds of Meta, got ${bodies.length}`);
  const all = bodies.join('\n');
  // the tools did read the notes (their words other than the streets are there)
  assert.match(all, /je suis au /, 'the customer\'s note reached Meta');
  assert.match(all, /laisser l’auto au /, 'the job\'s note reached Meta');
  const leaks = LEAKS.filter((re) => re.test(all)).map(String);
  console.log('MUSE-PRIVACY leaks in Meta bodies:', JSON.stringify(leaks));
  assert.deepEqual(leaks, [], 'a customer\'s street reached Meta');
});

test('the same for a mechanic who may not read the other customer: the street is still known (the server reads the files, not the person)', async () => {
  const c = await customer('Pierre', 'Privé', { notes: 'Pierre habite au 4500 papineau, son garage 4500 PAPINEAU ave' });
  const day = await newDay();
  const jobId = randomUUID();
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, notes, lat, lng, created_by)
    values ($1, $2, $3, 'am', $4, 'booked', 30, $5, 45.52, -73.60, $6)`, [jobId, c.id, day, truck, 'Marc 4500 papineau, sonner', owner.id]);
  await queue([{ tools: [{ name: 'job', arguments: { job_id: jobId } }] }, { text: 'Voilà.' }]);
  const r = await ask('c’est quoi ma job?', meca.jwt, { path: `#/job/${jobId}`, job_id: jobId });
  assert.equal(r.status, 200, JSON.stringify(r.refusal ?? ''));
  const all = (await metaBodies()).join('\n');
  assert.match(all, /sonner/, 'the job\'s note reached Meta');
  const leaks = [/4500,? papineau/i].filter((re) => re.test(all)).map(String);
  console.log('MUSE-PRIVACY (mechanic) leaks:', JSON.stringify(leaks));
  assert.deepEqual(leaks, []);
});
