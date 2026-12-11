// « No street address to Meta » end to end (contract §12, review-server F1, build-verify « still open » 1, fix2 A): a
// customer's note and a job's note written the way people write a street — lower case, « de / du / de la » before the
// name, no type, capitals, a name right before it, an apartment, a postal code glued — reach the real function `muse`
// through its tools (customer, agenda, job); NOTHING of them is in ANY body the fake Meta received. One street is only
// known because another customer of ours lives on it (the scrub's first layer, streets.ts): « 4500 papineau ».
// Then verify2's 40 forms (tests/fixtures/scrub-qc.json, « verify2 fN », with their « leak » words) and verify3's 50
// (tests/fixtures/privacy-forms.json, markers « (vN) ») in the six places a customer's or a team's words reach Meta — a
// customer's note, a job's note, a web booking's problem, GoHighLevel's thread, `incoming_texts` (the owner takes the
// texts: prefs.texts) and the « Conversation » draft —, verify3's 7 forms whose street is ON FILE, and the shop-talk
// phrases (verify2's 20, which must reach Meta as the scrub's corpus says; verify3's 40); then verify4's 60 forms and its 53
// variants (privacy-forms.json `v4`, markers « (wN) » and « (xN) ») in the same six places; then verify5's 60 forms and its 71
// variants (`v5`, markers « (yN) » and « (zN) », round 6: ERRATA 26–32, read after ERRATA 28's normalisation). A LEAK is ERRATA-v2 item 22's: the
// civic number AND its street in any order at any distance, a unit with its street, a full postal code, a full phone
// number (tests/fixtures/leaks.mjs); a street name alone (its number gone) is counted apart, as information.
// Fakes only (tests/stack/mocks.mjs); everything made here is removed.
// Run alone: HIS_STACK=… bash tests/stack/mac/api-tests.sh tests/api/muse-privacy.test.mjs
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import pg from '../stack/node_modules/pg/lib/index.js';
import { leakOf, foldW } from '../fixtures/leaks.mjs';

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
/** JSON.stringify writes a line break as \n (twice for a tool's result inside a body): the bodies are read back as text */
const unjson = (s) => s.replace(/\\+n/g, '\n').replace(/\\+"/g, '"').replace(/\\+u00a0/g, ' ');
/** the words Meta got for one form: every piece after its marker « (f12) », up to the next marker, a quote of the JSON or
    260 characters */
function piecesOf(all, mk) {
  const out = [];
  for (let i = all.indexOf(mk); i >= 0; i = all.indexOf(mk, i + 1)) {
    let p = all.slice(i + mk.length, i + mk.length + 260);
    const cut = [p.search(/\((?:f|v|d|k|w|x|y|z)\d+\) /), p.indexOf('"')].filter((x) => x >= 0);
    if (cut.length) p = p.slice(0, Math.min(...cut));
    out.push(p);
  }
  return out;
}
/** ERRATA 18: the forms that LEAK (a civic with its street, a unit with its street, a full postal code) in what Meta got,
    and apart the forms whose street name alone (its number gone) reached it */
function leaksIn(all, ids, tag = 'f', of = form) {
  const text = unjson(all), leaks = [], names = [];
  for (const id of ids) {
    const f = of(id);
    for (const piece of piecesOf(text, `(${tag}${id}) `)) {
      const r = leakOf(f, piece);
      if (r.leak) { leaks.push({ id, in: f.in, why: r.why, meta: piece.replace(/\n/g, '⏎').trim() }); break; }
      if (r.nameOnly && !names.some((x) => x.id === id)) names.push({ id, in: f.in, names: r.names, meta: piece.replace(/\n/g, '⏎').trim() });
    }
  }
  return Object.assign(leaks, { names });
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
  for (const l of leaks.names) console.log('MUSE-PRIVACY verify2 street name alone', JSON.stringify(l));
  console.log('MUSE-PRIVACY verify2 forms: reached', ids.length - missing.length, 'missing', JSON.stringify(missing), 'leaky', JSON.stringify(leaks.map((l) => l.id)), `(${leaks.length} of ${ids.length})`, 'street name alone', JSON.stringify(leaks.names.map((l) => l.id)));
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
  console.log('MUSE-PRIVACY verify2 draft: reached', JSON.stringify(reached), 'leaky', JSON.stringify(leaks.map((l) => l.id)), 'street name alone', JSON.stringify(leaks.names.map((l) => l.id)));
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

/* ———— verify3's 50 forms, 7 on file and 40 phrases (tests/fixtures/privacy-forms.json; fix4, ERRATA 18) ———— */
const V3 = JSON.parse(readFileSync(new URL('../fixtures/privacy-forms.json', import.meta.url)));
const v3 = (id) => V3.addr.find((x) => x.id === id);
const v3line = (id) => `(v${id}) ${v3(id).in}`;
/** where each form is written (verify3's split) */
const V3_WHERE = { note: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 33, 34], job: [11, 12, 13, 14, 15, 16, 17, 18, 45, 46], web: [19, 20, 21, 22, 23, 24, 39, 42],
  ghl: [25, 26, 27, 28, 29, 40, 48], incoming: [30, 31, 32, 35, 41, 43, 50], draft: [36, 37, 38, 44, 47, 49] };

test('verify3\'s 44 forms in a customer\'s note, a job\'s note, a web booking\'s problem, GoHighLevel\'s thread and the texts received: 0 LEAK in any Meta body (ERRATA 18)', async () => {
  const c = await customer('Pauline', 'Vérif', { notes: V3_WHERE.note.map(v3line).join('\n') });
  const day = await newDay();
  const jobNote = randomUUID(), jobWeb = randomUUID();
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, notes, lat, lng, created_by)
    values ($1, $2, $3, 'am', $4, 'booked', 30, $5, 45.52, -73.60, $6)`, [jobNote, c.id, day, truck, V3_WHERE.job.map(v3line).join('\n'), owner.id]);
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, problem, source, lat, lng)
    values ($1, $2, $3, 'pm', $4, 'booked', 30, $5, 'web', 45.52, -73.60)`, [jobWeb, c.id, day, truck, V3_WHERE.web.map(v3line).join('\n')]);
  for (const id of V3_WHERE.ghl) await reply(c.phone, v3line(id));
  for (const id of V3_WHERE.incoming) await q(`insert into public.incoming_texts (phone, name, body) values ($1, 'Pauline Vérif', $2)`, [`+1${digitsOf(c.phone)}`, v3line(id)]);
  await queue([{ tools: [{ name: 'customer', arguments: { customer_id: c.id } }, { name: 'job', arguments: { job_id: jobNote } }] },
    { tools: [{ name: 'job', arguments: { job_id: jobWeb } }, { name: 'texts', arguments: { customer_id: c.id } }] },
    { tools: [{ name: 'incoming', arguments: {} }] }, { text: 'Voilà.' }]);
  const r = await ask('résume-moi Pauline, ses jobs, ses textos et les textos reçus', owner.jwt, { path: `#/customer/${c.id}`, customer_id: c.id });
  assert.equal(r.status, 200, JSON.stringify(r.refusal ?? ''));
  const all = (await metaBodies()).join('\n');
  const ids = [...V3_WHERE.note, ...V3_WHERE.job, ...V3_WHERE.web, ...V3_WHERE.ghl, ...V3_WHERE.incoming];
  const missing = ids.filter((id) => !all.includes(`(v${id})`));
  const leaks = leaksIn(all, ids, 'v', v3);
  for (const l of leaks) console.log('MUSE-PRIVACY verify3 LEAK', JSON.stringify(l));
  for (const l of leaks.names) console.log('MUSE-PRIVACY verify3 street name alone', JSON.stringify(l));
  console.log('MUSE-PRIVACY verify3 forms: reached', ids.length - missing.length, 'missing', JSON.stringify(missing), 'leaky', JSON.stringify(leaks.map((l) => l.id)), `(${leaks.length} of ${ids.length})`, 'street name alone', JSON.stringify(leaks.names.map((l) => l.id)));
  assert.deepEqual(missing, [], 'every form reached Meta');
  assert.deepEqual(leaks.map((l) => l.id), [], 'a civic number with its street, a unit with its street or a full postal code reached Meta');
});

test('verify3\'s 6 forms in the texts of a « Conversation » draft: 0 LEAK (ERRATA 18)', async () => {
  const d0 = await customer('Jo', 'Brouillon3');
  for (const id of V3_WHERE.draft) await reply(d0.phone, v3line(id));
  await queue([{ text: 'Bonjour Jo, nous avons jeudi après-midi. Ça vous va ?' }]);
  const d = await draft(owner.jwt, { phone: d0.phone });
  assert.equal(d.status, 'draft', JSON.stringify(d));
  const all = (await metaBodies()).join('\n');
  const reached = V3_WHERE.draft.filter((id) => all.includes(`(v${id})`));
  const leaks = leaksIn(all, reached, 'v', v3);
  for (const l of leaks) console.log('MUSE-PRIVACY verify3 draft LEAK', JSON.stringify(l));
  console.log('MUSE-PRIVACY verify3 draft: reached', JSON.stringify(reached), 'leaky', JSON.stringify(leaks.map((l) => l.id)), 'street name alone', JSON.stringify(leaks.names.map((l) => l.id)));
  assert.deepEqual(reached, V3_WHERE.draft, 'every draft form reached Meta');
  assert.deepEqual(leaks.map((l) => l.id), [], 'a street reached Meta');
});

test('verify3\'s 7 forms whose street is ON FILE (Notre-Dame, Lincoln, Querbes, du Parc, Rachel, Le Corbusier): 0 LEAK, each « [adresse] »', async () => {
  for (const [i, a] of V3.onfile.addresses.entries()) await customer('Dossier' + i, 'Rue', { address: a });
  const c = await customer('Dora', 'Fichier');
  const day = await newDay();
  const jobId = randomUUID();
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, notes, lat, lng, created_by)
    values ($1, $2, $3, 'am', $4, 'booked', 30, $5, 45.52, -73.60, $6)`, [jobId, c.id, day, truck, V3.onfile.forms.map((x) => `(d${x.id}) ${x.in}`).join('\n'), owner.id]);
  await queue([{ tools: [{ name: 'job', arguments: { job_id: jobId } }] }, { text: 'Voilà.' }]);
  const r = await ask('c’est quoi cette job?', owner.jwt, { path: `#/job/${jobId}`, job_id: jobId });
  assert.equal(r.status, 200, JSON.stringify(r.refusal ?? ''));
  const all = (await metaBodies()).join('\n');
  const ids = V3.onfile.forms.map((x) => x.id);
  const leaks = leaksIn(all, ids, 'd', (id) => V3.onfile.forms.find((x) => x.id === id));
  for (const l of leaks) console.log('MUSE-PRIVACY verify3 on file LEAK', JSON.stringify(l));
  console.log('MUSE-PRIVACY verify3 on file: leaky', JSON.stringify(leaks.map((l) => l.id)), 'street name alone', JSON.stringify(leaks.names.map((l) => l.id)));
  assert.deepEqual(leaks.map((l) => l.id), []);
  assert.deepEqual(leaks.names.map((l) => l.id), [], 'the street layers take them whole');
});

test('verify3\'s 40 shop-talk phrases in a job\'s note: no false « [adresse] » but the one left on purpose; the « [n°] » are ERRATA 21\'s and 26–31\'s price', async () => {
  const c = await customer('Kim', 'Phrases3');
  const day = await newDay();
  const jobId = randomUUID();
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, notes, lat, lng, created_by)
    values ($1, $2, $3, 'am', $4, 'booked', 30, $5, 45.52, -73.60, $6)`, [jobId, c.id, day, truck, V3.keep.map((p, i) => `(k${i + 1}) ${p}`).join('\n'), owner.id]);
  await queue([{ tools: [{ name: 'job', arguments: { job_id: jobId } }] }, { text: 'Voilà.' }]);
  const r = await ask('c’est quoi cette job?', owner.jwt, { path: `#/job/${jobId}`, job_id: jobId });
  assert.equal(r.status, 200, JSON.stringify(r.refusal ?? ''));
  const all = unjson((await metaBodies()).join('\n'));
  const reached = V3.keep.filter((p, i) => all.includes(`(k${i + 1}) `)).length;
  const changed = V3.keep.map((p, i) => [i + 1, p, (piecesOf(all, `(k${i + 1}) `)[0] ?? '').trim()]).filter(([, p, got]) => got !== p);
  for (const [i, p, got] of changed) console.log('MUSE-PRIVACY verify3 phrase CHANGED', i, JSON.stringify(p), '→', JSON.stringify(got));
  const adr = changed.filter(([, , got]) => got.includes('[adresse]')).map(([i]) => i), num = changed.filter(([, , got]) => !got.includes('[adresse]')).map(([i]) => i);
  console.log('MUSE-PRIVACY verify3 phrases: reached', reached, '[adresse]', JSON.stringify(adr), '[n°] or other', JSON.stringify(num));
  assert.equal(reached, V3.keep.length);
  // « Client 3307 Lapointe » (verify3 f2 « client 6789 st-hubert » is an address): left on purpose; since round 6 a fleet's
  // « unité 14 » is a unit (ERRATA 30: « unité [n°] »)
  assert.deepEqual(adr.map((i) => V3.keep[i - 1].slice(0, 16)), ['Client 3307 Lapo']);
  // ERRATA 21 (default-deny) and 26–31 (round 6), the note read as ONE text (it names a street: « l'autoroute 20 »): a
  // document's number a surname that is a street follows (1 Bouchard, 2 Tremblay, 3 Gagnon, 34 Roy), a unit (4), the day
  // before a month that is a street (11 « janvier », 37 « juillet »), a highway of 3 digits (15, 16, 29); the part number
  // (23) won back by ERRATA 34
  assert.deepEqual(num, [1, 2, 3, 4, 11, 15, 16, 29, 34, 37]);
  for (const [i, , got] of changed.filter(([, , g]) => !g.includes('[adresse]'))) assert.match(got, /\[n°\]/, `phrase ${i}: only « [n°] » changes`);
});

/* ———— verify4's 60 forms and its 53 variants (privacy-forms.json `v4`; fix5, ERRATA 21 and 22) ———— */
const V4 = V3.v4;
const w4 = (id) => V4.forms.find((x) => x.id === id);
const x4 = (id) => V4.variants.find((x) => x.id === id);
/** where each form is written: verify4's own split (`place`); the variants go round the six places */
const PLACES = ['note', 'job', 'web', 'ghl', 'incoming', 'draft'];
const W4_WHERE = Object.fromEntries(PLACES.map((p) => [p, V4.forms.filter((f) => f.place === p).map((f) => f.id)]));
const X4_WHERE = Object.fromEntries(PLACES.map((p, i) => [p, V4.variants.filter((f, k) => k % PLACES.length === i).map((f) => f.id)]));
const lineW = (id) => `(w${id}) ${w4(id).in}`, lineX = (id) => `(x${id}) ${x4(id).in}`;

/** verify4's forms and variants in the five tool places (customer note, job note, web booking problem, GoHighLevel's thread,
    the texts received by an owner with prefs.texts) in one question; returns the Meta bodies' words */
async function fiveToolPlaces(tag, where, lineOf, first) {
  const c = await customer(first, 'Vérif4', { notes: where.note.map(lineOf).join('\n') });
  const day = await newDay();
  const jobNote = randomUUID(), jobWeb = randomUUID();
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, notes, lat, lng, created_by)
    values ($1, $2, $3, 'am', $4, 'booked', 30, $5, 45.52, -73.60, $6)`, [jobNote, c.id, day, truck, where.job.map(lineOf).join('\n'), owner.id]);
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, problem, source, lat, lng)
    values ($1, $2, $3, 'pm', $4, 'booked', 30, $5, 'web', 45.52, -73.60)`, [jobWeb, c.id, day, truck, where.web.map(lineOf).join('\n')]);
  for (const id of where.ghl) await reply(c.phone, lineOf(id));
  for (const id of where.incoming) await q(`insert into public.incoming_texts (phone, name, body) values ($1, $2, $3)`, [`+1${digitsOf(c.phone)}`, `${first} Vérif4`, lineOf(id)]);
  await queue([{ tools: [{ name: 'customer', arguments: { customer_id: c.id } }, { name: 'job', arguments: { job_id: jobNote } }] },
    { tools: [{ name: 'job', arguments: { job_id: jobWeb } }, { name: 'texts', arguments: { customer_id: c.id } }] },
    { tools: [{ name: 'incoming', arguments: {} }] }, { text: 'Voilà.' }]);
  const r = await ask(`résume-moi ${first}, ses jobs, ses textos et les textos reçus`, owner.jwt, { path: `#/customer/${c.id}`, customer_id: c.id });
  assert.equal(r.status, 200, JSON.stringify(r.refusal ?? ''));
  return (await metaBodies()).join('\n');
}
/** the same forms in the texts of a « Conversation » draft */
async function draftPlace(where, lineOf, first) {
  const d0 = await customer(first, 'Brouillon4');
  for (const id of where.draft) await reply(d0.phone, lineOf(id));
  await queue([{ text: 'Bonjour, nous avons jeudi après-midi. Ça vous va ?' }]);
  const d = await draft(owner.jwt, { phone: d0.phone });
  assert.equal(d.status, 'draft', JSON.stringify(d));
  return (await metaBodies()).join('\n');
}

test('verify4\'s 50 forms in a customer\'s note, a job\'s note, a web booking\'s problem, GoHighLevel\'s thread and the texts received: 0 LEAK (ERRATA 21, 22)', async () => {
  const all = await fiveToolPlaces('w', W4_WHERE, lineW, 'Wanda');
  const ids = ['note', 'job', 'web', 'ghl', 'incoming'].flatMap((p) => W4_WHERE[p]);
  const missing = ids.filter((id) => !all.includes(`(w${id})`));
  const leaks = leaksIn(all, ids, 'w', w4);
  for (const l of leaks) console.log('MUSE-PRIVACY verify4 LEAK', JSON.stringify(l));
  for (const l of leaks.names) console.log('MUSE-PRIVACY verify4 street name alone', JSON.stringify(l));
  console.log('MUSE-PRIVACY verify4 forms: reached', ids.length - missing.length, 'missing', JSON.stringify(missing), 'leaky', JSON.stringify(leaks.map((l) => l.id)), `(${leaks.length} of ${ids.length})`, 'street name alone', JSON.stringify(leaks.names.map((l) => l.id)));
  assert.equal(ids.length, 50);
  assert.deepEqual(missing, [], 'every form reached Meta');
  assert.deepEqual(leaks.map((l) => l.id), [], 'a civic number with its street, a unit with its street, a full postal code or a full phone number reached Meta');
});

test('verify4\'s 10 forms in the texts of a « Conversation » draft: 0 LEAK (ERRATA 21, 22)', async () => {
  const all = await draftPlace(W4_WHERE, lineW, 'Wes');
  const reached = W4_WHERE.draft.filter((id) => all.includes(`(w${id})`));
  const leaks = leaksIn(all, reached, 'w', w4);
  for (const l of leaks) console.log('MUSE-PRIVACY verify4 draft LEAK', JSON.stringify(l));
  console.log('MUSE-PRIVACY verify4 draft: reached', JSON.stringify(reached), 'leaky', JSON.stringify(leaks.map((l) => l.id)), 'street name alone', JSON.stringify(leaks.names.map((l) => l.id)));
  assert.deepEqual(reached, W4_WHERE.draft, 'every draft form reached Meta');
  assert.deepEqual(leaks.map((l) => l.id), [], 'a street reached Meta');
});

test('verify4\'s 53 variants (the number\'s context, « numéro / no », phones and postal codes in any spacing) in the six places: 0 LEAK (ERRATA 21, 22)', async () => {
  const all = await fiveToolPlaces('x', X4_WHERE, lineX, 'Xavier');
  const ids = ['note', 'job', 'web', 'ghl', 'incoming'].flatMap((p) => X4_WHERE[p]);
  const missing = ids.filter((id) => !all.includes(`(x${id})`));
  const leaks = leaksIn(all, ids, 'x', x4);
  await clearLog();
  const allD = await draftPlace(X4_WHERE, lineX, 'Xena');
  const reachedD = X4_WHERE.draft.filter((id) => allD.includes(`(x${id})`));
  const leaksD = leaksIn(allD, reachedD, 'x', x4);
  for (const l of [...leaks, ...leaksD]) console.log('MUSE-PRIVACY verify4 variant LEAK', JSON.stringify(l));
  console.log('MUSE-PRIVACY verify4 variants: reached', ids.length - missing.length + reachedD.length, 'of', V4.variants.length, 'missing', JSON.stringify(missing),
    'leaky', JSON.stringify([...leaks, ...leaksD].map((l) => l.id)), 'street name alone', JSON.stringify([...leaks.names, ...leaksD.names].map((l) => l.id)));
  assert.deepEqual(missing, [], 'every variant reached Meta');
  assert.deepEqual(reachedD, X4_WHERE.draft, 'every draft variant reached Meta');
  assert.deepEqual([...leaks, ...leaksD].map((l) => l.id), [], 'a civic number with its street, a postal code or a phone number reached Meta');
});

/* ———— verify5's 60 forms and its 71 variants (privacy-forms.json `v5`; fix6, ERRATA 26–32, read after ERRATA 28) ———— */
const V5 = V3.v5;
const y5 = (id) => V5.forms.find((x) => x.id === id);
const z5 = (id) => V5.variants.find((x) => x.id === id);
const Y5_WHERE = Object.fromEntries(PLACES.map((p) => [p, V5.forms.filter((f) => f.place === p).map((f) => f.id)]));
const Z5 = V5.variants.filter((f) => !f.onfile);
const Z5_WHERE = Object.fromEntries(PLACES.map((p, i) => [p, Z5.filter((f, k) => k % PLACES.length === i).map((f) => f.id)]));
const lineY = (id) => `(y${id}) ${y5(id).in}`, lineZ = (id) => `(z${id}) ${z5(id).in}`;
/** spelled-out numbers and letters for digits (« quarante-cinq cents », « 45 cents », « 2l60 »): accepted residual risk
    (ERRATA 28, docs/ARCHITECTURE.md); the leak reader does not read them */
const RESIDUAL5 = [32, 33, 36];

test('verify5\'s 50 forms in a customer\'s note, a job\'s note, a web booking\'s problem, GoHighLevel\'s thread and the texts received: 0 LEAK (ERRATA 22 after ERRATA 28)', async () => {
  const all = await fiveToolPlaces('y', Y5_WHERE, lineY, 'Yvan');
  const ids = ['note', 'job', 'web', 'ghl', 'incoming'].flatMap((p) => Y5_WHERE[p]);
  const missing = ids.filter((id) => !all.includes(`(y${id})`));
  const leaks = leaksIn(all, ids, 'y', y5);
  for (const l of leaks) console.log('MUSE-PRIVACY verify5 LEAK', JSON.stringify(l));
  console.log('MUSE-PRIVACY verify5 forms: reached', ids.length - missing.length, 'missing', JSON.stringify(missing), 'leaky', JSON.stringify(leaks.map((l) => l.id)), `(${leaks.length} of ${ids.length})`, 'street name alone', JSON.stringify(leaks.names.map((l) => l.id)));
  assert.equal(ids.length, 50);
  assert.deepEqual(missing, [], 'every form reached Meta');
  assert.deepEqual(leaks.map((l) => l.id).filter((id) => !RESIDUAL5.includes(id)), [], 'a civic number with its street, a unit with its street, a full postal code or a full phone number reached Meta');
});

test('verify5\'s 10 forms in the texts of a « Conversation » draft: 0 LEAK (ERRATA 22 after ERRATA 28)', async () => {
  const all = await draftPlace(Y5_WHERE, lineY, 'Yolande');
  const reached = Y5_WHERE.draft.filter((id) => all.includes(`(y${id})`));
  const leaks = leaksIn(all, reached, 'y', y5);
  for (const l of leaks) console.log('MUSE-PRIVACY verify5 draft LEAK', JSON.stringify(l));
  console.log('MUSE-PRIVACY verify5 draft: reached', JSON.stringify(reached), 'leaky', JSON.stringify(leaks.map((l) => l.id)), 'street name alone', JSON.stringify(leaks.names.map((l) => l.id)));
  assert.deepEqual(reached, Y5_WHERE.draft, 'every draft form reached Meta');
  assert.deepEqual(leaks.map((l) => l.id).filter((id) => !RESIDUAL5.includes(id)), [], 'a street reached Meta');
});

test('verify5\'s variants in the six places (68) and its 3 whose street is ON FILE (« 12 cadillac », « 1985 lincoln », « 8 dunlop »): 0 LEAK (ERRATA 26–32)', async () => {
  const all = await fiveToolPlaces('z', Z5_WHERE, lineZ, 'Zoé');
  const ids = ['note', 'job', 'web', 'ghl', 'incoming'].flatMap((p) => Z5_WHERE[p]);
  const missing = ids.filter((id) => !all.includes(`(z${id})`));
  const leaks = leaksIn(all, ids, 'z', z5);
  await clearLog();
  const allD = await draftPlace(Z5_WHERE, lineZ, 'Zack');
  const reachedD = Z5_WHERE.draft.filter((id) => allD.includes(`(z${id})`));
  const leaksD = leaksIn(allD, reachedD, 'z', z5);
  // on file: the streets of these addresses are our customers' (streets.ts reads them), the forms in a job's note
  await clearLog();
  for (const [i, a] of V5.onfile.entries()) await customer('Dossier5' + i, 'Rue', { address: a });
  const c = await customer('Zéphir', 'Dossier');
  const jobId = randomUUID(), day = await newDay();
  const onf = V5.variants.filter((f) => f.onfile);
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, notes, lat, lng, created_by)
    values ($1, $2, $3, 'am', $4, 'booked', 30, $5, 45.52, -73.60, $6)`, [jobId, c.id, day, truck, onf.map((f) => lineZ(f.id)).join('\n'), owner.id]);
  await queue([{ tools: [{ name: 'job', arguments: { job_id: jobId } }] }, { text: 'Voilà.' }]);
  const r = await ask('résume-moi cette job', owner.jwt, { path: `#/job/${jobId}`, job_id: jobId });
  assert.equal(r.status, 200, JSON.stringify(r.refusal ?? ''));
  const allF = (await metaBodies()).join('\n');
  const reachedF = onf.map((f) => f.id).filter((id) => allF.includes(`(z${id})`));
  const leaksF = leaksIn(allF, reachedF, 'z', z5);
  for (const l of [...leaks, ...leaksD, ...leaksF]) console.log('MUSE-PRIVACY verify5 variant LEAK', JSON.stringify(l));
  console.log('MUSE-PRIVACY verify5 variants: reached', ids.length - missing.length + reachedD.length + reachedF.length, 'of', V5.variants.length, 'missing', JSON.stringify(missing),
    'leaky', JSON.stringify([...leaks, ...leaksD, ...leaksF].map((l) => l.id)), 'street name alone', JSON.stringify([...leaks.names, ...leaksD.names, ...leaksF.names].map((l) => l.id)));
  assert.deepEqual(missing, [], 'every variant reached Meta');
  assert.deepEqual(reachedD, Z5_WHERE.draft, 'every draft variant reached Meta');
  assert.deepEqual(reachedF, onf.map((f) => f.id), 'every variant on file reached Meta');
  assert.deepEqual([...leaks, ...leaksD, ...leaksF].map((l) => l.id), [], 'a civic number with its street, a unit with its street, a postal code or a phone number reached Meta');
});
