// « No street address to Meta » end to end (contract §12, review-server F1, build-verify « still open » 1, fix2 A): a
// customer's note and a job's note written the way people write a street — lower case, « de / du / de la » before the
// name, no type, capitals, a name right before it, an apartment, a postal code glued — reach the real function `muse`
// through its tools (customer, agenda, job); NOTHING of them is in ANY body the fake Meta received. One street is only
// known because another customer of ours lives on it (the scrub's first layer, streets.ts): « 4500 papineau ».
// Then verify2's 40 forms (tests/fixtures/scrub-qc.json, « verify2 fN », with their « leak » words) in the six places a
// customer's or a team's words reach Meta — a customer's note, a job's note, a web booking's problem, GoHighLevel's thread,
// `incoming_texts` (the owner takes the texts: prefs.texts) and the « Conversation » draft —, and its 20 shop-talk phrases
// (« verify2 kN »), which must reach Meta as the scrub's corpus says (fix3 A6).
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
let snap, owner, meca, truck, ghlBefore, startedAt, dayN = 140;

async function person(fullName, shortName, roles, rights = {}, prefs = {}) {
  const email = `muse-privacy-${randomUUID().slice(0, 8)}@test.local`;
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: K.service, authorization: `Bearer ${K.service}`, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'motdepasse-1', email_confirm: true }) });
  const id = (await r.json()).id;
  assert.ok(id);
  made.users.push(id);
  await q(`insert into public.staff (id, full_name, short_name, roles, email, rights, prefs) values ($1, $2, $3, $4, $5, $6, $7)`, [id, fullName, shortName, roles, email, JSON.stringify(rights), JSON.stringify(prefs)]);
  const t = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: K.anon, 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'motdepasse-1' }) });
  const jwt = (await t.json()).access_token;
  assert.ok(jwt);
  return { id, jwt };
}
const newDay = async () => (await q(`select (public.local_today() + $1::int)::text d`, [dayN++]))[0].d;
async function customer(first, last, o = {}) {
  const id = randomUUID(); made.customers.push(id);
  const phone = `514 7${String(10 + (process.pid % 80)).padStart(2, '0')}-${String(2000 + made.customers.length * 13).slice(-4)}`;
  await q(`insert into public.customers (id, first_name, last_name, phone, lang, sms_ok, city, address, lat, lng, notes, created_by)
    values ($1, $2, $3, $4, 'fr', true, 'Montréal', $5, 45.52, -73.60, $6, $7)`,
  [id, first, last, phone, o.address ?? null, o.notes ?? null, owner.id]);
  return { id, phone };
}
const digitsOf = (p) => p.replace(/\D/g, '').slice(-10);
async function draft(jwt, body) {
  const r = await fetch(`${API}/functions/v1/muse`, { method: 'POST', headers: headers(jwt), body: JSON.stringify({ action: 'chat_draft', base: BASE, ...body }) });
  return { http: r.status, ...(await r.json()) };
}
/** a customer's text in GoHighLevel's thread (the fake's own inbound) */
const reply = (phone, body) => fetch(`${MOCK}/ghl/_reply`, { method: 'POST', headers: { authorization: 'Bearer pit-x', 'content-type': 'application/json' }, body: JSON.stringify({ contactId: `ct_1${digitsOf(phone)}`, body }) });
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

/* ———— verify2's forms and phrases (the scrub's corpus) ———— */
const QC = JSON.parse(readFileSync(new URL('../fixtures/scrub-qc.json', import.meta.url))).cases;
const FORMS = QC.filter((c) => /^verify2 f\d+ /.test(c.why)).map((c) => ({ ...c, id: Number(/^verify2 f(\d+)/.exec(c.why)[1]) }));
const PHRASES = QC.filter((c) => /verify2 k\d+/.test(c.why)).map((c) => ({ ...c, id: Number(/verify2 k(\d+)/.exec(c.why)[1]) }));
const form = (id) => FORMS.find((x) => x.id === id);
const line = (id) => `(f${id}) ${form(id).in}`;
/** where each form is written (verify2's split) */
const WHERE = { note: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 31, 35, 38], job: [11, 12, 13, 14, 15, 16, 17, 18, 32, 34], web: [19, 20, 21, 22, 23],
  ghl: [24, 25, 26, 27], incoming: [28, 29, 30, 33], draft: [36, 37, 39, 40] };
const foldW = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** JSON.stringify writes a line break as \n: the bodies are read back as text */
const unjson = (s) => s.replace(/\\n/g, '\n').replace(/\\"/g, '"');
/** the forms whose words reached Meta: a bare civic number can sit inside an id or a hash, so the street's name, the unit
    and the postal code are searched (verify2's rule) */
function leaksIn(all, ids) {
  const f = foldW(unjson(all));
  const out = [];
  for (const id of ids) {
    const left = form(id).leak.filter((l) => !/^\d+$/.test(l)).filter((l) => f.includes(foldW(l)));
    if (left.length) out.push({ id, in: form(id).in, left, around: left.map((l) => { const i = f.indexOf(foldW(l)); return f.slice(Math.max(0, i - 50), i + l.length + 30).replace(/\n/g, '⏎'); }) });
  }
  return out;
}

before(async () => {
  [snap] = await q(`select muse, booking from public.settings where id = 1`);
  startedAt = (await q(`select now() t`))[0].t;
  ghlBefore = await q(`select key, value from public.secrets where key in ('ghl_token', 'ghl_location')`);
  await q(`delete from public.rate_limits where key like 'muse:%'`);
  // the owner who takes the texts (gates.ts: `incoming` needs prefs.texts)
  owner = await person('Hassan Privé', 'HassanP', '{owner}', {}, { texts: true });
  meca = await person('Marc Privé', 'MarcP', '{mechanic}');
  await q(`update public.settings set muse = muse || $1::jsonb where id = 1`,
    [JSON.stringify({ on: true, roles: { office: true, mechanic: true, treasurer: true }, budget_usd: 100 })]);
  await q(`insert into public.secrets (key, value) values ('ghl_token', 'pit-abcdef1234567890'), ('ghl_location', 'LOC12345678') on conflict (key) do update set value = excluded.value`);
  truck = randomUUID(); made.trucks.push(truck);
  await q(`insert into public.trucks (id, name, active, driver_id) values ($1, 'Camion Privé', true, $2)`, [truck, meca.id]);
});
beforeEach(async () => {
  await control('muse=ok&muse_ms=0&ghl=ok&ghl_ms=0&ghl_msg_ms=0&ghl_fail=&photon=ok');
  await fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clear: true }) });
  await q(`delete from public.rate_limits where key like 'muse:%'`);
  await q(`delete from public.muse_leases where key like 'q:%' or key like 'draft:%' or key like 'chat:%'`);
  await clearLog();
});
after(async () => {
  try {
    const jobs = (await q(`select id from public.jobs where customer_id = any($1)`, [made.customers])).map((r) => r.id);
    for (const [sql, p] of [
      [`delete from public.muse_actions where staff_id = any($1)`, [made.users]],
      [`delete from public.muse_questions where staff_id = any($1)`, [made.users]],
      [`delete from public.muse_leases where key like 'q:%' or key like 'draft:%' or key like 'chat:%' or holder = any($1)`, [made.users]],
      [`delete from public.rate_limits where key like 'muse:%'`, []],
      [`delete from public.incoming_texts where at >= $1`, [startedAt]],
      [`delete from public.activity where entity_id = any($1) or actor = any($2)`, [[...jobs, ...made.customers], made.users]],
      [`delete from public.messages where job_id = any($1) or customer_id = any($2)`, [jobs, made.customers]],
      [`delete from public.job_items where job_id = any($1)`, [jobs]],
      [`delete from public.jobs where id = any($1)`, [jobs]],
      [`delete from public.vehicles where customer_id = any($1)`, [made.customers]],
      [`delete from public.customers where id = any($1)`, [made.customers]],
      [`delete from public.truck_week where truck_id = any($1)`, [made.trucks]],
      [`delete from public.trucks where id = any($1)`, [made.trucks]],
      [`update public.settings set muse = $1::jsonb where id = 1`, [JSON.stringify(snap.muse)]],
      [`delete from public.secrets where key in ('ghl_token', 'ghl_location')`, []],
      [`delete from public.staff where id = any($1)`, [made.users]]
    ]) { try { await q(sql, p); } catch (e) { console.error('cleanup', sql.slice(0, 60), e.message); } }
    for (const r of ghlBefore) await q(`insert into public.secrets (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [r.key, r.value]);
    await fetch(`${MOCK}/ghl/_clear`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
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

test('verify2\'s 36 forms in a customer\'s note, a job\'s note, a web booking\'s problem, GoHighLevel\'s thread and the texts received: none of their words in ANY Meta body (fix3 A6)', async () => {
  // one street of the forms is on our files (the first layer must know it too): Coteau-Rouge (form 30)
  await customer('Voisine', 'Coteau', { address: '3400 chemin du Coteau-Rouge, Longueuil' });
  const c = await customer('Paulette', 'Formes', { notes: WHERE.note.map(line).join('\n') });
  const day = await newDay();
  const jobNote = randomUUID(), jobWeb = randomUUID();
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, notes, lat, lng, created_by)
    values ($1, $2, $3, 'am', $4, 'booked', 30, $5, 45.52, -73.60, $6)`, [jobNote, c.id, day, truck, WHERE.job.map(line).join('\n'), owner.id]);
  // a web booking: what `web_book` stores of the form's « problem »
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, problem, source, lat, lng)
    values ($1, $2, $3, 'pm', $4, 'booked', 30, $5, 'web', 45.52, -73.60)`, [jobWeb, c.id, day, truck, WHERE.web.map(line).join('\n')]);
  for (const id of WHERE.ghl) await reply(c.phone, line(id));
  for (const id of WHERE.incoming) await q(`insert into public.incoming_texts (phone, name, body) values ($1, 'Paulette Formes', $2)`, [`+1${digitsOf(c.phone)}`, line(id)]);
  await queue([{ tools: [{ name: 'customer', arguments: { customer_id: c.id } }, { name: 'job', arguments: { job_id: jobNote } }] },
    { tools: [{ name: 'job', arguments: { job_id: jobWeb } }, { name: 'texts', arguments: { customer_id: c.id } }] },
    { tools: [{ name: 'incoming', arguments: {} }] }, { text: 'Voilà.' }]);
  const r = await ask('résume-moi Paulette, ses jobs, ses textos et les textos reçus', owner.jwt, { path: `#/customer/${c.id}`, customer_id: c.id });
  assert.equal(r.status, 200, JSON.stringify(r.refusal ?? ''));
  const bodies = await metaBodies();
  assert.ok(bodies.length >= 4, `four rounds of Meta, got ${bodies.length}`);
  const all = bodies.join('\n');
  const ids = [...WHERE.note, ...WHERE.job, ...WHERE.web, ...WHERE.ghl, ...WHERE.incoming];
  const missing = ids.filter((id) => !all.includes(`(f${id})`));
  const leaks = leaksIn(all, ids);
  for (const l of leaks) console.log('MUSE-PRIVACY verify2 LEAK', JSON.stringify(l));
  console.log('MUSE-PRIVACY verify2 forms: reached', ids.length - missing.length, 'missing', JSON.stringify(missing), 'leaky', JSON.stringify(leaks.map((l) => l.id)), `(${leaks.length} of ${ids.length})`);
  assert.deepEqual(missing, [], 'every form reached Meta');
  assert.deepEqual(leaks.map((l) => l.id), [], 'a street reached Meta');
});

test('verify2\'s 4 forms in the texts of a « Conversation » draft: none of their words in ANY Meta body (fix3 A6)', async () => {
  const d0 = await customer('Jo', 'Brouillon');
  for (const id of WHERE.draft) await reply(d0.phone, line(id));
  await queue([{ text: 'Bonjour Jo, nous avons jeudi après-midi. Ça vous va ?' }]);
  const d = await draft(owner.jwt, { phone: d0.phone });
  assert.equal(d.status, 'draft', JSON.stringify(d));
  const all = (await metaBodies()).join('\n');
  const reached = WHERE.draft.filter((id) => all.includes(`(f${id})`));
  const leaks = leaksIn(all, reached);
  for (const l of leaks) console.log('MUSE-PRIVACY verify2 draft LEAK', JSON.stringify(l));
  console.log('MUSE-PRIVACY verify2 draft: reached', JSON.stringify(reached), 'leaky', JSON.stringify(leaks.map((l) => l.id)));
  assert.ok(reached.length >= 1, 'the conversation reached Meta');
  assert.deepEqual(leaks.map((l) => l.id), [], 'a street reached Meta');
});

test('verify2\'s 20 shop-talk phrases in a job\'s note reach Meta as the corpus says: no false « [adresse] » (fix3 A6)', async () => {
  const c = await customer('Kim', 'Phrases');
  const day = await newDay();
  const jobId = randomUUID();
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, notes, lat, lng, created_by)
    values ($1, $2, $3, 'am', $4, 'booked', 30, $5, 45.52, -73.60, $6)`, [jobId, c.id, day, truck, PHRASES.map((p) => `(k${p.id}) ${p.in}`).join('\n'), owner.id]);
  await queue([{ tools: [{ name: 'job', arguments: { job_id: jobId } }] }, { text: 'Voilà.' }]);
  const r = await ask('c’est quoi cette job?', owner.jwt, { path: `#/job/${jobId}`, job_id: jobId });
  assert.equal(r.status, 200, JSON.stringify(r.refusal ?? ''));
  const all = unjson((await metaBodies()).join('\n'));
  const changed = PHRASES.filter((p) => !all.includes(`(k${p.id}) ${p.out}`));
  for (const p of changed) {
    const at = all.indexOf(`(k${p.id}) `);
    console.log('MUSE-PRIVACY verify2 CHANGED', p.id, JSON.stringify(p.in), '→', JSON.stringify(at >= 0 ? all.slice(at, at + p.in.length + 30).split('\n')[0] : '(not found)'));
  }
  console.log('MUSE-PRIVACY verify2 phrases changed:', JSON.stringify(changed.map((p) => p.id)), `(${changed.length} of ${PHRASES.length})`);
  assert.deepEqual(changed.map((p) => p.id), []);
});
