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
// variants (`v5`, markers « (yN) » and « (zN) », round 6: ERRATA 26–32, read after ERRATA 28's normalisation); then verify6's 60 forms
// (`v6`, markers « (uN) », round 7: the two nets, ERRATA 36–40). Since round 7 (ERRATA 40.5) EACH form is in its OWN record (a
// customer's note each, a job each, a web booking each, a conversation each, a sender each, a draft each): a note that joins
// forms is one text, where one form's words could change another's fate. A LEAK is ERRATA-v2 item 22's: the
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
    const cut = [p.search(/\((?:f|v|d|k|w|x|y|z|u)\d+\) /), p.indexOf('"'), p.indexOf('\n[')].filter((x) => x >= 0);
    if (cut.length) p = p.slice(0, Math.min(...cut));
    out.push(p);
  }
  return out;
}

/* ———— ERRATA 40.5 (round 7): EACH form in its OWN record — one note, one job, one web booking, one conversation, one
   sender, one draft per form: a note that joins forms is ONE text, where one form's street could hide (or make) another's
   fate (verify6 `joined-note.out`) ———— */
/** a form's texts: several texts of one conversation (`msgs`), a job's notes and problem (`fields`), or its words */
const textsOf = (f) => f.msgs ?? (f.fields ? Object.values(f.fields) : [f.in]);
/** the six places, each form in its own record, read through the tools (questions of at most 20 calls, 4 a turn) and the
    « Conversation » draft; returns every Meta body's words */
async function sixPlaces(tag, forms, placeOf, first) {
  const bodies = [], calls = [];
  const mark = (f, t) => `(${tag}${f.id}) ${t}`;
  const of = (p) => forms.filter((f) => placeOf(f) === p);
  const host = await customer(first, 'Hôte');
  const day = await newDay();
  for (const f of of('note')) {
    const c = await customer(`${first}${f.id}`, 'Note', { notes: textsOf(f).map((t) => mark(f, t)).join('\n') });
    calls.push({ name: 'customer', arguments: { customer_id: c.id } });
  }
  for (const place of ['job', 'web']) {
    for (const f of of(place)) {
      const id = randomUUID();
      const notes = place === 'job' ? (f.fields ? mark(f, f.fields.notes) : textsOf(f).map((t) => mark(f, t)).join('\n')) : null;
      const problem = place === 'web' ? textsOf(f).map((t) => mark(f, t)).join('\n') : f.fields ? mark(f, f.fields.problem) : null;
      await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, notes, problem, source, lat, lng, created_by)
        values ($1, $2, $3, 'am', $4, 'booked', 30, $5, $6, $7, 45.52, -73.60, $8)`, [id, host.id, day, truck, notes, problem, place === 'web' ? 'web' : 'phone', owner.id]);
      calls.push({ name: 'job', arguments: { job_id: id } });
    }
  }
  for (const f of of('ghl')) {
    const c = await customer(`${first}${f.id}`, 'Fil');
    for (const t of textsOf(f)) await reply(c.phone, mark(f, t));
    calls.push({ name: 'texts', arguments: { customer_id: c.id } });
  }
  for (const f of of('incoming')) {
    const c = await customer(`${first}${f.id}`, 'Reçu');
    for (const t of textsOf(f)) await q(`insert into public.incoming_texts (phone, name, body) values ($1, $2, $3)`, [`+1${digitsOf(c.phone)}`, `${first}${f.id} Reçu`, mark(f, t)]);
  }
  if (of('incoming').length) calls.push({ name: 'incoming', arguments: {} });
  for (let i = 0; i < calls.length; i += 20) {
    const part = calls.slice(i, i + 20), turns = [];
    for (let j = 0; j < part.length; j += 4) turns.push({ tools: part.slice(j, j + 4) });
    await clearLog();
    await queue([...turns, { text: 'Voilà.' }]);
    const r = await ask('résume-moi tout ça', owner.jwt, { path: `#/customer/${host.id}`, customer_id: host.id });
    assert.equal(r.status, 200, JSON.stringify(r.refusal ?? ''));
    bodies.push(...await metaBodies());
  }
  for (const f of of('draft')) {
    const c = await customer(`${first}${f.id}`, 'Brouillon');
    for (const t of textsOf(f)) await reply(c.phone, mark(f, t));
    await clearLog();
    await queue([{ text: 'Bonjour, nous avons jeudi après-midi. Ça vous va ?' }]);
    const d = await draft(owner.jwt, { phone: c.phone });
    assert.equal(d.status, 'draft', JSON.stringify(d));
    bodies.push(...await metaBodies());
  }
  return bodies.join('\n');
}
/** each form: ALL its pieces in all the bodies, joined (its texts together, as Meta holds them), read by leaks.mjs */
function verdicts(all, tag, forms) {
  const text = unjson(all);
  return forms.map((f) => {
    const pieces = [...new Set(piecesOf(text, `(${tag}${f.id}) `).map((p) => p.trim()))];
    const r = leakOf(f, pieces.join('\n'));
    return { id: f.id, reached: pieces.length >= textsOf(f).length, leak: r.leak, why: r.why, nameOnly: r.nameOnly, meta: pieces.map((p) => p.replace(/\n/g, '⏎')) };
  });
}
/** the six places for a set of forms: every form reached Meta, the leaky ones (but `accepted`), logged */
async function sixPlacesCheck(name, tag, forms, placeOf, first, accepted = []) {
  const v = verdicts(await sixPlaces(tag, forms, placeOf, first), tag, forms);
  for (const r of v.filter((x) => x.leak)) console.log(`MUSE-PRIVACY ${name} LEAK`, JSON.stringify(r));
  const missing = v.filter((r) => !r.reached).map((r) => r.id), leaky = v.filter((r) => r.leak).map((r) => r.id);
  console.log(`MUSE-PRIVACY ${name}: forms ${forms.length}, reached ${forms.length - missing.length}, missing ${JSON.stringify(missing)}, leaky ${JSON.stringify(leaky)}, street name alone ${JSON.stringify(v.filter((r) => r.nameOnly).map((r) => r.id))} (each form in its own record)`);
  assert.deepEqual(missing, [], 'every form reached Meta');
  assert.deepEqual(leaky.filter((id) => !accepted.includes(id)), [], 'a civic with its street, a unit with its street, a full postal code or a full phone number reached Meta');
  return v;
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

test('verify2\'s 40 forms in the six places, EACH form in its own record: none of their words in ANY Meta body (fix3 A6, ERRATA 40.5)', async () => {
  // one street of the forms is on our files (the first layer must know it too): Coteau-Rouge (form 30)
  await customer('Voisine', 'Coteau', { address: '3400 chemin du Coteau-Rouge, Longueuil' });
  await sixPlacesCheck('verify2', 'f', FORMS, (f) => Object.keys(WHERE).find((p) => WHERE[p].includes(f.id)), 'Paulette');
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
/** where each form is written (verify3's split) */
const V3_WHERE = { note: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 33, 34], job: [11, 12, 13, 14, 15, 16, 17, 18, 45, 46], web: [19, 20, 21, 22, 23, 24, 39, 42],
  ghl: [25, 26, 27, 28, 29, 40, 48], incoming: [30, 31, 32, 35, 41, 43, 50], draft: [36, 37, 38, 44, 47, 49] };

test('verify3\'s 50 forms in the six places, EACH form in its own record: 0 LEAK in any Meta body (ERRATA 18, 40.5)', async () => {
  await sixPlacesCheck('verify3', 'v', V3.addr, (f) => Object.keys(V3_WHERE).find((p) => V3_WHERE[p].includes(f.id)), 'Pauline');
});

test('verify3\'s 7 forms whose street is ON FILE (Notre-Dame, Lincoln, Querbes, du Parc, Rachel, Le Corbusier), each its own job: 0 LEAK, each « [adresse] »', async () => {
  for (const [i, a] of V3.onfile.addresses.entries()) await customer('Dossier' + i, 'Rue', { address: a });
  const v = await sixPlacesCheck('verify3 on file', 'd', V3.onfile.forms, () => 'job', 'Dora');
  assert.deepEqual(v.filter((r) => r.nameOnly).map((r) => r.id), [], 'the street layers take them whole');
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
  // ERRATA 21 (default-deny) and 26–30 (round 6): a document's number a surname that is a street follows (1 Bouchard, 2
  // Tremblay, 3 Gagnon, 34 Roy), a unit (4), a highway of 3 digits (15, 16, 29); the part number (23) won back by ERRATA 34;
  // the day before a month that is a street (11 « janvier », 37 « juillet ») won back by ERRATA 40.1 (round 7)
  assert.deepEqual(num, [1, 2, 3, 4, 15, 16, 29, 34]);
  for (const [i, , got] of changed.filter(([, , g]) => !g.includes('[adresse]'))) assert.match(got, /\[n°\]/, `phrase ${i}: only « [n°] » changes`);
});

/* ———— verify4's 60 forms and its 53 variants (privacy-forms.json `v4`; fix5, ERRATA 21 and 22) ———— */
const V4 = V3.v4;
/** the six places (each form at its `place`; the variants go round them) */
const PLACES = ['note', 'job', 'web', 'ghl', 'incoming', 'draft'];
test('verify4\'s 60 forms in the six places, EACH form in its own record: 0 LEAK (ERRATA 21, 22, 40.5)', async () => {
  await sixPlacesCheck('verify4 forms', 'w', V4.forms, (f) => f.place, 'Wanda');
});

test('verify4\'s 53 variants (the number\'s context, « numéro / no », phones and postal codes in any spacing) in the six places, each its own record: 0 LEAK (ERRATA 21, 22, 40.5)', async () => {
  await sixPlacesCheck('verify4 variants', 'x', V4.variants, (f) => PLACES[V4.variants.indexOf(f) % PLACES.length], 'Xavier');
});

/* ———— verify5's 60 forms and its 71 variants (privacy-forms.json `v5`; fix6, ERRATA 26–32, read after ERRATA 28) ———— */
const V5 = V3.v5;
const Z5 = V5.variants.filter((f) => !f.onfile);
/** spelled-out numbers and letters for digits (« quarante-cinq cents », « 45 cents », « 2l60 »): accepted residual risk
    (ERRATA 28, docs/ARCHITECTURE.md); the leak reader does not read them */
const RESIDUAL5 = [32, 33, 36];

test('verify5\'s 60 forms in the six places, EACH form in its own record: 0 LEAK but the accepted residual (ERRATA 22 after ERRATA 28, 40.5)', async () => {
  await sixPlacesCheck('verify5 forms', 'y', V5.forms, (f) => f.place, 'Yvan', RESIDUAL5);
});

test('verify5\'s variants in the six places (68) and its 3 whose street is ON FILE (« 12 cadillac », « 1985 lincoln », « 8 dunlop »), each its own record: 0 LEAK (ERRATA 26–32, 40.5)', async () => {
  await sixPlacesCheck('verify5 variants', 'z', Z5, (f) => PLACES[Z5.indexOf(f) % PLACES.length], 'Zoé');
  // on file: the streets of these addresses are our customers' (streets.ts reads them), each form in its own job
  for (const [i, a] of V5.onfile.entries()) await customer('Dossier5' + i, 'Rue', { address: a });
  await sixPlacesCheck('verify5 variants on file', 'z', V5.variants.filter((f) => f.onfile), () => 'job', 'Zéphir');
});

/* ———— verify6's 60 forms (privacy-forms.json `v6`; fix7, round 7: two nets, ERRATA 36–40) ———— */
const V6 = V3.v6;
/** accepted (ERRATA 35, 41): #36 « 2015 ford ranger » keeps its year by ERRATA 26 (b) as ruled (rare); #49 « Ⅻ wagner » a Roman
    numeral (a letter, residual; the reader does not read it either) */
const ACCEPTED6 = [36, 49];

test('verify6\'s 60 forms in the six places, EACH form in its own record (a form of two texts: two messages of ONE conversation; two fields: one job\'s notes and problem): 0 LEAK but the accepted (ERRATA 36–40)', async () => {
  const v = await sixPlacesCheck('verify6 forms', 'u', V6.forms, (f) => f.place, 'Ulysse', ACCEPTED6);
  // the plausible ones, whole: none leaks
  assert.deepEqual(v.filter((r) => r.leak && V6.forms.find((f) => f.id === r.id).real === 'plausible').map((r) => r.id), []);
});


/* ———— verify7's 40 white-box forms (privacy-forms.json `v7`; fix8, round 8: ERRATA 42, 43) ————
   A rule of round 8 reads a WHOLE text (ERRATA 42 P2: a text that is ONLY « le 12 »; ERRATA 36 g: a text that is only a
   name): a marker « (tN) » written into the words would change what they are. So each form goes in its own record and its
   own place WITHOUT any marker, ONE ask per form and place (verify7's way), and the form's words are found by place: the
   tool's result, or the conversation's lines. ghl = GoHighLevel's thread, the same texts as `incoming_texts` of one sender
   (removed after), and the « Conversation » draft; note = a customer's notes; job = a job's notes; web = a web job's
   problem. */
const V7 = V3.v7;
/** what still leaks at unit level and is accepted (ERRATA 35, 41, 46 d, 50: rare / contrived, listed in docs/ARCHITECTURE.md):
    w04 « Client Garnier le 6 ou le 8 » (round 9: ERRATA 47's person word makes Garnier a person), w27 a deny-list street in
    lower case, w30 an English type in lower case, w34 an abbreviation (« ste-cath »), w36 a name glued to its civic
    (« Fleury12 »), w38 a street in Arabic letters, w39 « ma civic 2012 grise » (ERRATA 26 a as ruled); w21 and w26 are
    closed by round 9 (ERRATA 47 R1, R2) */
const ACCEPTED7 = ['w04', 'w27', 'w30', 'w34', 'w36', 'w38', 'w39'];
/** verify8's 30 (`v8`) and fix8's 24 (`x8`) white-box forms (round 9, ERRATA 47–48): what still leaks at unit level — v13
    « Wagner. White house. 7. » (rare, telegraphic); v23 « Fleury en haut » / « le 12 avant midi svp » (plausible) is closed
    by round 9b's floor rule (ERRATA 51: a text that is only a name and a floor hides the name) */
const ACCEPTED8 = ['v13'];
const KNOWN_PLAUSIBLE8 = [];
/** the person's brakes (30 questions an hour) and the leases, reset before each ask: one ask per form and place */
async function unbrake() {
  await q(`delete from public.rate_limits where key like 'muse:%'`);
  await q(`delete from public.muse_leases where key like 'q:%' or key like 'draft:%' or key like 'chat:%'`);
}
/** the words of the bodies Meta got that hold a form's words: each tool's result, each conversation line of a customer;
    `sender`: `incoming` lists the week's texts of EVERY sender (the other tests' too): only this form's */
async function bodyPieces(sender) {
  const out = [];
  for (const l of (await log()).filter((x) => x.svc === 'meta')) {
    for (const m of l.body.messages ?? []) {
      if (m.role === 'tool' && sender) {
        let r = null;
        try { r = JSON.parse(String(m.content)); } catch { /* not this tool */ }
        if (r && Array.isArray(r.texts_week)) { out.push(...r.texts_week.filter((t) => t.name === sender).map((t) => String(t.body))); continue; }
      }
      // (the server's own moments and ids are no customer's words: « 2026-12-12T01:59:08Z » holds a « 12 » that is no civic)
      if (m.role === 'tool') out.push(unjson(String(m.content)).replace(/\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}(?::?\d{2})?)?)?/g, '‹date›').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '‹id›'));
      if (m.role === 'user') for (const x of unjson(String(m.content)).matchAll(/\] (?:Client|Customer) : ([^\n]*)/g)) out.push(x[1]);
    }
  }
  return out;
}
async function askBare(tools, where, sender) {
  await unbrake();
  await clearLog();
  await queue([{ tools }, { text: 'Voilà.' }]);
  const r = await ask('résume-moi tout ça', owner.jwt, where);
  assert.equal(r.status, 200, JSON.stringify(r.refusal ?? ''));
  return bodyPieces(sender);
}
/** the form reached Meta: one of its words that no layer hides, or a word of the scrub, is in the pieces */
function reached(f, pieces) {
  const all = foldW(pieces.join('\n'));
  const words = foldW(textsOf(f).join(' ')).split(/[^\p{L}]+/u).filter((w) => w.length >= 3 && w !== foldW(f.street));
  return words.some((w) => all.includes(w)) || /\[(?:rue|n°|adresse)\]/.test(all);
}

/** each form in its own record and place, NO marker, one ask per form and place; the leaks it finds, by place */
async function bareForms(label, word, forms) {
  const host = await customer('Hôte', word);
  const day = await newDay();
  const results = [];
  for (const f of forms) {
    const places = {};
    if (f.place === 'note') {
      const c = await customer('Note', `${word}${f.id.slice(1)}`, { notes: textsOf(f).join('\n') });
      places.note = await askBare([{ name: 'customer', arguments: { customer_id: c.id } }], { path: `#/customer/${c.id}`, customer_id: c.id });
    } else if (f.place === 'job' || f.place === 'web') {
      const id = randomUUID(), web = f.place === 'web';
      await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, notes, problem, source, lat, lng, created_by)
        values ($1, $2, $3, 'am', $4, 'booked', 30, $5, $6, $7, 45.52, -73.60, $8)`, [id, host.id, day, truck, web ? null : textsOf(f).join('\n'), web ? textsOf(f).join('\n') : null, web ? 'web' : 'phone', owner.id]);
      places[f.place] = await askBare([{ name: 'job', arguments: { job_id: id } }], { path: `#/job/${id}`, job_id: id });
    } else {
      const c = await customer('Texte', `${word}${f.id.slice(1)}`);
      for (const t of textsOf(f)) await reply(c.phone, t);
      places.ghl = await askBare([{ name: 'texts', arguments: { customer_id: c.id } }], { path: `#/customer/${c.id}`, customer_id: c.id });
      const t0 = Date.now(), ids = [];
      for (const [i, t] of textsOf(f).entries()) {
        ids.push((await q(`insert into public.incoming_texts (phone, name, body, at) values ($1, $2, $3, $4) returning id`, [`+1${digitsOf(c.phone)}`, `Texte ${word}${f.id.slice(1)}`, t, new Date(t0 - (textsOf(f).length - i) * 1000).toISOString()]))[0].id);
      }
      places.incoming = await askBare([{ name: 'incoming', arguments: {} }], { path: `#/customer/${c.id}`, customer_id: c.id }, `Texte ${word}${f.id.slice(1)}`);
      await q(`delete from public.incoming_texts where id = any($1)`, [ids]);
      await unbrake();
      await clearLog();
      await queue([{ text: 'Bonjour, nous avons jeudi après-midi. Ça vous va ?' }]);
      const d = await draft(owner.jwt, { phone: c.phone });
      assert.equal(d.status, 'draft', JSON.stringify(d));
      places.draft = await bodyPieces();
    }
    for (const [place, pieces] of Object.entries(places)) {
      const r = leakOf(f, pieces.join('\n'));
      results.push({ id: f.id, real: f.real, place, reached: reached(f, pieces), leak: r.leak, why: r.why, ...(r.leak ? { meta: pieces.join('⏎').replace(/\n/g, '⏎').slice(0, 700) } : {}) });
    }
  }
  const leaky = [...new Set(results.filter((r) => r.leak).map((r) => r.id))];
  for (const r of results.filter((x) => x.leak)) console.log(`MUSE-PRIVACY ${label} LEAK`, JSON.stringify(r));
  console.log(`MUSE-PRIVACY ${label} forms: ${forms.length} forms, ${results.length} places, missing ${JSON.stringify(results.filter((r) => !r.reached).map((r) => `${r.id}:${r.place}`))}, leaky ${JSON.stringify(leaky)} (no marker, one ask each)`);
  assert.deepEqual(results.filter((r) => !r.reached).map((r) => `${r.id}:${r.place}`), [], 'every form reached Meta in every place');
  return { results, leaky };
}

test('verify7\'s 40 white-box forms, each in its own record and place, NO marker, one ask each: 0 plausible LEAK, the rest but the accepted closed (ERRATA 42, 43, 46, 47)', async () => {
  const { results, leaky } = await bareForms('verify7', 'Sept', V7.forms);
  assert.deepEqual(results.filter((r) => r.leak && r.real === 'plausible').map((r) => `${r.id}:${r.place}`), [], 'a plausible form leaked');
  assert.deepEqual(leaky.filter((id) => !ACCEPTED7.includes(id)), [], 'a civic with its street, a unit with its street, a full postal code or a full phone number reached Meta');
});

test('verify8\'s 30 and fix8\'s 24 white-box forms (round 9, ERRATA 47–48), each in its own record and place, NO marker, one ask each: only the listed one leaks (v13 rare; v23 closed by ERRATA 51)', async () => {
  const a = await bareForms('verify8', 'Huit', V3.v8.forms), b = await bareForms('fix8', 'Fixhuit', V3.x8.forms);
  const results = [...a.results, ...b.results], leaky = [...a.leaky, ...b.leaky];
  assert.deepEqual(results.filter((r) => r.leak && r.real === 'plausible' && !KNOWN_PLAUSIBLE8.includes(r.id)).map((r) => `${r.id}:${r.place}`), [], 'a plausible form leaked');
  assert.deepEqual(leaky.filter((id) => !ACCEPTED8.includes(id)), [], 'a civic with its street, a unit with its street, a full postal code or a full phone number reached Meta');
});
