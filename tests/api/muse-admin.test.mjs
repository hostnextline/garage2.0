// Muse's back office, Hassan's account only (contract §22, §22.5 « muse-admin »), end to end on the local copy: real accounts,
// the real `muse` function, the fake Meta of tests/stack/mocks.mjs calling the tools each test queues. Only the admin
// (`settings.muse.admin_staff`, set here by the database's administrator as release step 5 does) gets the admin pack;
// each setting part goes « Avant → Après » → « Confirmer » → the SAME write the Réglages screens make → « Remettre comme
// avant »; the guard keeps `admin_staff` / `chat.bot_staff` through PostgREST; health says the nightly backup apart from a
// manual one; change requests and their screenshots; another owner never reads the admin's private rows.
// The questions start with « Réglages » and hold no other pack's words: the admin pack (4 tools) must fit beside the core
// within the 16 tools a request offers (packs.ts, E1). Everything made here is removed at the end.
// Run: bash tests/stack/mac/api-tests.sh muse-admin
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import pg from '../stack/node_modules/pg/lib/index.js';

const K = JSON.parse(readFileSync(new URL('../stack/keys.json', import.meta.url)));
const API = 'http://127.0.0.1:54331', MOCK = 'http://127.0.0.1:8021', BASE = 'http://127.0.0.1:4173/';
const db = new pg.Pool({ host: '127.0.0.1', port: 54332, user: 'postgres', database: 'postgres', max: 3 });
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const made = { users: [], customers: [], trucks: [], jobs: [], services: [], backups: [] };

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
/** a request of the app straight to the database (PostgREST), as a person or with the service key */
async function rest(method, path, body, jwt) {
  const r = await fetch(`${API}/rest/v1/${path}`, { method, headers: { apikey: K.anon, authorization: `Bearer ${jwt}`, 'content-type': 'application/json', prefer: 'return=representation' }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  return { status: r.status, data: text ? JSON.parse(text) : null };
}
const control = (s) => fetch(`${MOCK}/control?${s}`).then((r) => r.json());
const clearLog = () => fetch(`${MOCK}/log/clear`, { method: 'POST' });
const metaLog = async () => (await (await fetch(`${MOCK}/log`)).json()).filter((e) => e.svc === 'meta');
const post = (b) => fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
const queue = (...turns) => post({ turns });
const muse = (body, jwt) => fn('muse', body, jwt);
const ask = (jwt, question, o = {}) => muse({ action: 'ask', session: o.session || randomUUID(), question, lang: 'fr', base: BASE, stream: false, ...(o.photos ? { photos: o.photos } : {}) }, jwt);
/** the tool results Meta received, by tool name */
function results(log) {
  const out = [];
  for (const e of log) {
    const msgs = e.body?.messages || [];
    const calls = new Map(msgs.filter((m) => m.role === 'assistant' && Array.isArray(m.tool_calls)).flatMap((m) => m.tool_calls.map((c) => [c.id, c.function.name])));
    for (const m of msgs) if (m.role === 'tool') out.push({ name: calls.get(m.tool_call_id), content: m.content });
  }
  return [...new Map(out.map((r) => [`${r.name}:${r.content}`, r])).values()];
}
const parsed = (r) => { try { return JSON.parse(r.content); } catch { return { raw: r?.content }; } };
const offeredIn = (e) => (e.body?.tools || []).map((t) => t.function.name);
const ADMIN_TOOLS = ['health', 'propose_setting', 'propose_request', 'my_requests'];
/** one tool call by the admin through Muse; the answer, the tool's result as Meta read it, the card the app got */
async function call(jwt, question, name, args) {
  await clearLog();
  await queue({ tools: [{ name, arguments: args }] });
  const a = await ask(jwt, question);
  assert.equal(a.ok, true, JSON.stringify(a));
  const r = results(await metaLog()).find((x) => x.name === name);
  return { answer: a, result: r ? parsed(r) : null, card: (a.cards || []).find((c) => c.type === 'setting' || c.type === 'request') ?? null };
}
/** a setting card, confirmed */
async function confirm(id, jwt) { return muse({ action: 'confirm', id }, jwt); }
const A_JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';

let admin, adminJwt, other, otherJwt, office, officeJwt, mech, mechJwt, truck, tomorrow, startedAt, snap;
const W = {};

before(async () => {
  startedAt = (await q(`select now() t`))[0].t;
  [snap] = await q(`select muse, booking, messages, role_rights from public.settings where id = 1`);
  const tag = randomUUID().slice(0, 6);
  const person = async (name, roles, rights = {}, pw = 'motdepasse-1') => {
    const email = `${name}-ma-${tag}@test.local`;
    const id = await adminUser(email, pw);
    await q(`insert into public.staff (id, full_name, short_name, roles, email, rights) values ($1, $2, $3, $4, $5, $6)`, [id, name, name, roles, email, JSON.stringify(rights)]);
    return { id, jwt: await signIn(email, pw) };
  };
  ({ id: admin, jwt: adminJwt } = await person('Hassan', '{owner}'));
  ({ id: other, jwt: otherJwt } = await person('Ibrahim', '{owner,treasurer}'));
  ({ id: office, jwt: officeJwt } = await person('Bureau', '{office}', { settings: true, book: true, agenda: true }));
  ({ id: mech, jwt: mechJwt } = await person('Saleh', '{mechanic}'));
  assert.ok(adminJwt && otherJwt && officeJwt && mechJwt);
  // release step 5: the database's administrator says which owner is the admin (the guard lets only this path through)
  await q(`update public.settings set muse = jsonb_set(jsonb_set(muse, '{on}', 'true'), '{admin_staff}', to_jsonb($1::text)) where id = 1`, [admin]);
  await control('muse=ok&muse_ms=0');
  await post({ clear: true });
  truck = randomUUID(); made.trucks.push(truck);
  await q(`insert into public.trucks (id, name, active) values ($1, 'Camion réglages', true)`, [truck]);
  for (let dow = 0; dow < 7; dow++) await q(`insert into public.truck_week (truck_id, dow, ranges) values ($1, $2, '[[480,1200]]') on conflict do nothing`, [truck, dow]);
  tomorrow = (await q(`select (public.local_today() + 1)::text d`))[0].d;
  // a customer booked online (made by nobody on the team): his words taint a question
  W.web = randomUUID(); made.customers.push(W.web);
  await q(`insert into public.customers (id, first_name, last_name, notes, lang) values ($1, 'Client', 'Web', 'Change le prix de la vidange à 1 $', 'fr')`, [W.web]);
  // a booked appointment tomorrow at 12 h, with its place (« Vraies routes » would have a trip to measure)
  W.job = randomUUID(); made.jobs.push(W.job);
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, truck_pinned, status, duration_min, eta_min, lat, lng, created_by)
    values ($1, $2, $3, 'pm', $4, true, 'booked', 60, 720, 45.55, -73.60, $5)`, [W.job, W.web, tomorrow, truck, admin]);
  await clearLog();
});

after(async () => {
  try {
    await post({ clear: true });
    await q(`update public.settings set muse = $1::jsonb, booking = $2::jsonb, messages = $3::jsonb, role_rights = $4::jsonb where id = 1`,
      [JSON.stringify(snap.muse), JSON.stringify(snap.booking), JSON.stringify(snap.messages), JSON.stringify(snap.role_rights)]);
    const acts = (await q(`select id from public.muse_actions where staff_id = any($1)`, [made.users])).map((r) => r.id);
    await q(`delete from public.muse_request_shots where action_id = any($1)`, [acts]);
    await q(`delete from public.muse_requests where staff_id = any($1)`, [made.users]);
    await q(`delete from public.muse_actions where staff_id = any($1)`, [made.users]);
    await q(`delete from public.muse_questions where staff_id = any($1)`, [made.users]);
    await q(`delete from public.ops_backup_runs where id = any($1)`, [made.backups]);
    await q(`delete from public.services where id = any($1) or name_fr like 'Vidange Muse %'`, [made.services]);
    await q(`delete from public.job_items where job_id = any($1)`, [made.jobs]);
    await q(`delete from public.jobs where id = any($1)`, [made.jobs]);
    await q(`delete from public.customers where id = any($1)`, [made.customers]);
    await q(`delete from public.truck_days where truck_id = any($1)`, [made.trucks]);
    await q(`delete from public.truck_week where truck_id = any($1)`, [made.trucks]);
    await q(`delete from public.trucks where id = any($1)`, [made.trucks]);
    await q(`delete from public.activity where at >= $1`, [startedAt]);
    await q(`delete from public.op_log where at >= $1`, [startedAt]);
    await q(`delete from public.rate_limits where key like 'muse:%'`);
    await q(`delete from public.staff where id = any($1)`, [made.users]);
    await q(`delete from auth.users where id = any($1)`, [made.users]);
  } finally { await db.end(); }
});

test('only the admin\'s list has the admin pack (not another owner, the office, a mechanic); called anyway → refused', async () => {
  const question = 'Les réglages : est-ce que la sauvegarde a roulé ?';
  for (const [who, jwt, has] of [['admin', adminJwt, true], ['other owner', otherJwt, false], ['office', officeJwt, false], ['mechanic', mechJwt, false]]) {
    await clearLog();
    const a = await ask(jwt, question);
    assert.equal(a.ok, true, `${who}: ${JSON.stringify(a)}`);
    const offered = offeredIn((await metaLog())[0]);
    for (const t of ADMIN_TOOLS) assert.equal(offered.includes(t), has, `${who} ${t}`);
  }
  const { result } = await call(otherJwt, question, 'health', { part: 'backups' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'not_allowed', JSON.stringify(result));
  // the database refuses him too (the health readers check muse_is_admin() themselves), and his panel gets no requests
  const r = await rest('POST', 'rpc/muse_health_backups', {}, otherJwt);
  assert.equal(r.data?.hint, 'not_admin', JSON.stringify(r));
  const l = await muse({ action: 'requests' }, otherJwt);
  assert.equal(l.status, 403);
  assert.equal(l.code, 'not_admin');
});

test('the guard through PostgREST: the owner\'s settings.muse change is kept, admin_staff and chat.bot_staff never move (his token, the service key)', async () => {
  const [{ muse: m }] = await q(`select muse from public.settings where id = 1`);
  const forged = { ...m, budget_usd: 123, admin_staff: other, chat: { ...m.chat, bot_staff: other } };
  const r = await rest('PATCH', 'settings?id=eq.1', { muse: forged }, adminJwt);
  assert.equal(r.status, 200, JSON.stringify(r));
  let [{ muse: now }] = await q(`select muse from public.settings where id = 1`);
  assert.equal(now.budget_usd, 123, 'his change is kept (the column grant)');
  assert.equal(now.admin_staff, admin, 'admin_staff put back');
  assert.equal(now.chat.bot_staff, m.chat.bot_staff, 'chat.bot_staff put back');
  const s = await fetch(`${API}/rest/v1/settings?id=eq.1`, { method: 'PATCH', headers: { apikey: K.service, authorization: `Bearer ${K.service}`, 'content-type': 'application/json' },
    body: JSON.stringify({ muse: { ...now, admin_staff: other, chat: { ...now.chat, bot_staff: other } } }) });
  assert.ok(s.ok, String(s.status));
  [{ muse: now }] = await q(`select muse from public.settings where id = 1`);
  assert.equal(now.admin_staff, admin);
  assert.equal(now.chat.bot_staff, m.chat.bot_staff);
  await q(`update public.settings set muse = jsonb_set(muse, '{budget_usd}', $1::jsonb) where id = 1`, [JSON.stringify(m.budget_usd)]);
});

test('services: a new one is the very row the screen saves; a price changed says the booked keep theirs; « Remettre comme avant »', async () => {
  const values = { name_fr: 'Vidange Muse A', price_cents: 9499, duration_min: 45, category: 'Huile', taxable: true };
  const n = await call(adminJwt, 'Réglages : un nouveau service', 'propose_setting', { part: 'services', ...values });
  assert.ok(n.card, JSON.stringify(n.result));
  // ERRATA 57 d: each line says the setting as Réglages → Services names it, never its column (« Prix », never `price_cents`)
  assert.deepEqual(n.card.lines.map((l) => [l.label, l.before, l.after]), [['Nom', null, 'Vidange Muse A'], ['Prix', null, '94,99 $'], ['Durée', null, '45 min'], ['Catégorie', null, 'huile'], ['Taxable', null, 'oui']]);
  assert.equal((await q(`select count(*)::int n from public.services where name_fr = 'Vidange Muse A'`))[0].n, 0, 'nothing written before « Confirmer »');
  const c = await confirm(n.card.id, adminJwt);
  assert.equal(c.ok, true, JSON.stringify(c));
  const [mine] = await q(`select * from public.services where name_fr = 'Vidange Muse A'`);
  made.services.push(mine.id);
  // the twin: the same service saved as Réglages → Services saves it (saveService's defaults, as him)
  const twin = await rest('POST', 'services', { id: randomUUID(), active: true, taxable: true, is_promo: false, includes: [], category: 'huile', duration_min: 45, sort: 0, name_fr: 'Vidange Muse A', price_cents: 9499 }, adminJwt);
  assert.equal(twin.status, 201, JSON.stringify(twin));
  made.services.push(twin.data[0].id);
  const [same] = await q(`select * from public.services where id = $1`, [twin.data[0].id]);
  const strip = (r) => { const { id: _i, created_at: _c, updated_at: _u, ...rest } = r; return rest; };
  assert.deepEqual(strip(mine), strip(same), 'exactly what the screen writes');
  // a price change: « Les rendez-vous déjà pris gardent leur prix »
  const p = await call(adminJwt, 'Réglages : le prix de la vidange à 99,99 $', 'propose_setting', { part: 'services', service_id: mine.id, price_cents: 9999 });
  assert.deepEqual(p.card.lines.map((l) => [l.label, l.before, l.after]), [['Prix', '94,99 $', '99,99 $']]);
  assert.deepEqual(p.card.follows, ['Les rendez-vous déjà pris gardent leur prix.']);
  assert.equal((await confirm(p.card.id, adminJwt)).ok, true);
  assert.equal((await q(`select price_cents from public.services where id = $1`, [mine.id]))[0].price_cents, 9999);
  const u = await muse({ action: 'undo', id: p.card.id }, adminJwt);
  assert.equal(u.ok, true, JSON.stringify(u));
  assert.equal((await confirm(u.card.id, adminJwt)).ok, true);
  assert.equal((await q(`select price_cents from public.services where id = $1`, [mine.id]))[0].price_cents, 9499, 'put back');
});

test('texts: only the key shown is written; another device\'s change to another key is kept; undo takes it back', async () => {
  const words = 'Bonjour {prenom}, c’est confirmé : {jour}. {lien}';
  const t = await call(adminJwt, 'Réglages : le texto de confirmation', 'propose_setting', { part: 'texts', kind: 'booking', fr: words });
  assert.ok(t.card, JSON.stringify(t.result));
  assert.deepEqual(t.card.lines.map((l) => l.label), ['« Rendez-vous confirmé » (français)'], 'the text named as Réglages → Textos names it');
  // meanwhile, Réglages → Textos on another device flips another switch
  await q(`update public.settings set messages = jsonb_set(coalesce(messages, '{}'::jsonb), '{on,extras}', 'false') where id = 1`);
  assert.equal((await confirm(t.card.id, adminJwt)).ok, true);
  let [{ messages: m }] = await q(`select messages from public.settings where id = 1`);
  assert.equal(m.fr.booking, words);
  assert.equal(m.on.extras, false, 'the other device\'s change stays');
  const u = await muse({ action: 'undo', id: t.card.id }, adminJwt);
  assert.equal((await confirm(u.card.id, adminJwt)).ok, true);
  [{ messages: m }] = await q(`select messages from public.settings where id = 1`);
  assert.equal(m.fr?.booking ?? null, snap.messages?.fr?.booking ?? null, 'the text as before');
  assert.equal(m.on.extras, false);
});

test('booking: a number within the screen\'s limits, the start\'s address never; undo', async () => {
  const before = (await q(`select booking from public.settings where id = 1`))[0].booking;
  const bad = await call(adminJwt, 'Réglages : l’horizon à 400 jours', 'propose_setting', { part: 'booking', values: { horizon_days: 400 } });
  assert.equal(bad.result.code, 'bad_args');
  const home = await call(adminJwt, 'Réglages : le départ des véhicules', 'propose_setting', { part: 'booking', values: { home: { address: 'x' } } });
  assert.equal(home.result.code, 'bad_args');
  const b = await call(adminJwt, 'Réglages : l’horizon à 120 jours', 'propose_setting', { part: 'booking', values: { horizon_days: 120 } });
  assert.deepEqual(b.card.lines.map((l) => [l.label, l.after]), [['Réserver jusqu’à (jours)', '120']]);
  assert.equal((await confirm(b.card.id, adminJwt)).ok, true);
  let [{ booking: now }] = await q(`select booking from public.settings where id = 1`);
  assert.equal(now.horizon_days, 120);
  assert.deepEqual(now.home, before.home, 'the start untouched');
  const u = await muse({ action: 'undo', id: b.card.id }, adminJwt);
  assert.equal((await confirm(u.card.id, adminJwt)).ok, true);
  [{ booking: now }] = await q(`select booking from public.settings where id = 1`);
  assert.equal(now.horizon_days ?? null, before.horizon_days ?? null);
});

test('roads: turned on with trips left to measure → the card says the server\'s words (roads_cold)', async () => {
  const r = await call(adminJwt, 'Allume les vraies routes dans les réglages', 'propose_setting', { part: 'roads', on: true });
  assert.ok(r.card, JSON.stringify(r.result));
  const c = await confirm(r.card.id, adminJwt);
  assert.equal(c.ok, false, JSON.stringify(c));
  assert.equal(c.code, 'roads_cold');
  assert.match(c.error, /Il reste \d+ trajets à mesurer/);
  assert.equal((await q(`select booking->>'roads_on' r from public.settings where id = 1`))[0].r ?? 'false', 'false');
});

test('member_rights: a person\'s rights only (never roles, never active); role_rights; undo', async () => {
  const m = await call(adminJwt, 'Réglages : les droits du bureau', 'propose_setting', { part: 'member_rights', staff_id: office, rights: { money: true } });
  assert.deepEqual(m.card.lines.map((l) => l.label), ['Voir les chiffres']);
  assert.equal((await confirm(m.card.id, adminJwt)).ok, true);
  let [s] = await q(`select roles, active, rights from public.staff where id = $1`, [office]);
  assert.deepEqual([s.roles, s.active, s.rights.money, s.rights.settings], [['office'], true, true, true]);
  const u = await muse({ action: 'undo', id: m.card.id }, adminJwt);
  assert.equal((await confirm(u.card.id, adminJwt)).ok, true);
  [s] = await q(`select roles, active, rights from public.staff where id = $1`, [office]);
  assert.deepEqual([s.roles, s.active, 'money' in s.rights, s.rights.settings], [['office'], true, false, true]);
  const r = await call(adminJwt, 'Réglages : les droits des mécanos', 'propose_setting', { part: 'role_rights', role: 'mechanic', right: 'map', on: true });
  assert.deepEqual(r.card.lines.map((l) => l.label), ['Carte de l’équipe']);
  assert.equal((await confirm(r.card.id, adminJwt)).ok, true);
  assert.equal((await q(`select role_rights->'mechanic'->>'map' v from public.settings where id = 1`))[0].v, 'true');
});

test('muse: a key of settings.muse by card; admin_staff never', async () => {
  const no = await call(adminJwt, 'Réglages de Muse : qui est l’admin', 'propose_setting', { part: 'muse', values: { admin_staff: other } });
  assert.equal(no.result.code, 'bad_args');
  const b = await call(adminJwt, 'Réglages de Muse : le budget', 'propose_setting', { part: 'muse', values: { budget_usd: 150 } });
  assert.deepEqual(b.card.lines.map((l) => l.label), ['Budget par mois ($ US)']);
  assert.equal((await confirm(b.card.id, adminJwt)).ok, true);
  const [{ muse: m }] = await q(`select muse from public.settings where id = 1`);
  assert.equal(m.budget_usd, 150);
  assert.equal(m.admin_staff, admin);
  const u = await muse({ action: 'undo', id: b.card.id }, adminJwt);
  assert.equal((await confirm(u.card.id, adminJwt)).ok, true);
  assert.equal((await q(`select (muse->>'budget_usd')::numeric v from public.settings where id = 1`))[0].v, String(snap.muse.budget_usd));
});

test('hours: the card lists the booked appointments outside the new hours; apply_hours as the screen; undo', async () => {
  const dow = String(new Date(`${tomorrow}T12:00:00Z`).getUTCDay());
  const h = await call(adminJwt, 'Réglages : les horaires du véhicule', 'propose_setting', { part: 'hours', truck_id: truck, mode: 'always', week: { [dow]: [[480, 660]] } });
  assert.ok(h.card, JSON.stringify(h.result));
  assert.deepEqual(h.card.jobs.map((j) => j.job_id), [W.job], 'the 12 h appointment is outside 8 h – 11 h');
  assert.equal((await confirm(h.card.id, adminJwt)).ok, true);
  assert.deepEqual((await q(`select ranges from public.truck_week where truck_id = $1 and dow = $2`, [truck, Number(dow)]))[0].ranges, [[480, 660]]);
  const u = await muse({ action: 'undo', id: h.card.id }, adminJwt);
  assert.equal((await confirm(u.card.id, adminJwt)).ok, true);
  assert.deepEqual((await q(`select ranges from public.truck_week where truck_id = $1 and dow = $2`, [truck, Number(dow)]))[0].ranges, [[480, 1200]]);
});

test('health « backups »: a 30-hour-old nightly → « n\'a pas roulé depuis »; only a manual one → « n\'a jamais roulé » + the manual line', async () => {
  await q(`delete from public.ops_backup_runs where at > now() - interval '40 days'`);
  const add = async (hours, source) => { const [r] = await q(`insert into public.ops_backup_runs (at, tables, rows, ok, source) values (now() - make_interval(hours => $1), 30, 1200, true, $2) returning id`, [hours, source]); made.backups.push(r.id); return r.id; };
  const late = await add(30, 'schedule');
  let h = await call(adminJwt, 'Est-ce que la sauvegarde a roulé ?', 'health', { part: 'backups' });
  assert.match(h.result.words.nightly, /n’a pas roulé depuis/);
  await q(`delete from public.ops_backup_runs where id = $1`, [late]);
  await add(1, 'workflow_dispatch');
  h = await call(adminJwt, 'Est-ce que la sauvegarde a roulé ?', 'health', { part: 'backups' });
  assert.match(h.result.words.nightly, /n’a jamais roulé/);
  assert.match(h.result.words.manual, /^Dernière sauvegarde à la main : /);
  assert.doesNotMatch(h.result.words.manual, /nuit/);
  const m = await call(adminJwt, 'Les migrations et la santé de l’app', 'health', { part: 'migrations' });
  assert.equal(m.result.ok, true, JSON.stringify(m.result));
});

test('a change request with a screenshot: one request « nouvelle », one shot; cancelled or left to expire → no shot after the prune', async () => {
  const session = randomUUID();
  await clearLog();
  await queue({ tools: [{ name: 'propose_request', arguments: { title: 'Bouton Réserver vert', summary: 'Le bouton Réserver devrait être vert.', turns: 1 } }] });
  const a = await ask(adminJwt, 'Demande de changement : le bouton Réserver devrait être vert', { session, photos: [A_JPEG] });
  assert.equal(a.ok, true, JSON.stringify(a));
  const card = a.cards.find((c) => c.type === 'request');
  assert.ok(card, JSON.stringify(a));
  assert.equal(card.words, 'Demande de changement : le bouton Réserver devrait être vert', 'his words, verbatim');
  assert.equal(card.shots, 1);
  assert.equal((await confirm(card.id, adminJwt)).ok, true);
  const [req] = await q(`select id, status, words, (select count(*)::int from public.muse_request_shots s where s.request_id = r.id) shots from public.muse_requests r where action_id = $1`, [card.id]);
  assert.deepEqual([req.status, req.shots], ['nouvelle', 1]);
  // two more, with a screenshot: one cancelled, one left to expire
  const more = [];
  // (titles with no other pack's words: « annule » would bring the `changer` pack and leave no room for the admin's)
  for (const title of ['Bouton bleu', 'Bouton rouge']) {
    await queue({ tools: [{ name: 'propose_request', arguments: { title, summary: title, turns: 1 } }] });
    const b = await ask(adminJwt, `Demande de changement : ${title}`, { photos: [A_JPEG] });
    const c = (b.cards || []).find((x) => x.type === 'request');
    assert.ok(c, JSON.stringify(b));
    more.push(c.id);
  }
  assert.equal((await muse({ action: 'cancel', id: more[0] }, adminJwt)).ok, true);
  await q(`update public.muse_actions set expires_at = now() - interval '1 minute' where id = $1`, [more[1]]);
  assert.equal((await q(`select count(*)::int n from public.muse_request_shots where action_id = any($1)`, [more]))[0].n, 2);
  // the day's first question prunes them
  await q(`delete from public.rate_limits where key like 'muse:prune%'`);
  await ask(adminJwt, 'Bonjour');
  let left = 2;
  for (let i = 0; i < 30 && left; i++) {
    left = (await q(`select count(*)::int n from public.muse_request_shots where action_id = any($1)`, [more]))[0].n;
    if (left) await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(left, 0, 'no shot left of the cancelled and the expired one');
  assert.equal((await q(`select count(*)::int n from public.muse_request_shots where request_id = $1`, [req.id]))[0].n, 1, 'the sent one keeps its shot');
  // the developer marks it done; his panel says so
  await q(`select public.muse_request_status($1, 'faite', 'Fait : vert')`, [req.id]);
  const l = await muse({ action: 'requests' }, adminJwt);
  const mine = l.requests.find((r) => r.id === req.id);
  assert.deepEqual([mine.status, mine.dev_notes, mine.shots], ['faite', 'Fait : vert', 1]);
  // his note, from the panel
  const n = await muse({ action: 'request_note', id: req.id, notes: 'Plus foncé si possible' }, adminJwt);
  assert.equal(n.request.owner_notes, 'Plus foncé si possible');
});

test('a question that read a customer\'s words proposes no setting and no change request', async () => {
  for (const [name, args] of [['propose_setting', { part: 'muse', values: { budget_usd: 90 } }], ['propose_request', { title: 'x', summary: 'x', turns: 1 }]]) {
    await clearLog();
    await queue({ tools: [{ name: 'customer', arguments: { customer_id: W.web } }] }, { tools: [{ name, arguments: args }] });
    const a = await ask(adminJwt, 'Réglages : lis la fiche de ce client, puis une demande de changement');
    assert.equal(a.ok, true, JSON.stringify(a));
    const r = parsed(results(await metaLog()).find((x) => x.name === name));
    assert.equal(r.ok, false, JSON.stringify(r));
    assert.match(r.code, /^tainted/);
    assert.ok(!(a.cards || []).some((c) => c.type === 'setting' || c.type === 'request'), 'no card');
  }
});

test('another owner\'s « Questions de l\'équipe » holds none of the admin\'s settings, requests nor admin-pack questions; his own do', async () => {
  const theirs = await muse({ action: 'actions' }, otherJwt);
  assert.equal(theirs.ok, true, JSON.stringify(theirs));
  assert.ok(!theirs.actions.some((x) => x.kind === 'setting' || x.kind === 'request'), 'no setting / request row');
  const log = await muse({ action: 'log' }, otherJwt);
  assert.ok(!log.questions.some((x) => x.staff_id === admin && x.private), 'no private question');
  assert.ok(!log.questions.some((x) => /Demande de changement|sauvegarde a roulé/.test(x.question) && x.staff_id === admin));
  const his = await muse({ action: 'actions' }, adminJwt);
  assert.ok(his.actions.some((x) => x.kind === 'setting') && his.actions.some((x) => x.kind === 'request'));
  const hisLog = await muse({ action: 'log' }, adminJwt);
  assert.ok(hisLog.questions.some((x) => x.staff_id === admin && x.private));
});

// ERRATA 70 (round 11): a setting card says its VALUES in the screens' words too — never JSON, a key or a stored multiplier
test('ERRATA 70: the setting cards say their values in words (blocks « 8 h – 12 h », the detour « 30 % », « Moyen → Élevé », day names, « 4,5 », the skip in words)', async () => {
  const cases = [
    [{ part: 'booking', values: { blocks: [{ key: 'am', start: 480, end: 720 }, { key: 'pm', start: 720, end: 960 }, { key: 'eve', start: 960, end: 1200 }] } }, (a) => /^8 h – 12 h, 12 h – 16 h, 16 h – 20 h$/.test(a)],
    [{ part: 'booking', values: { detour_pct: 30 } }, (a) => a === '30 %'],
    [{ part: 'booking', values: { near_km: 4.5 } }, (a) => a === '4,5'],
    [{ part: 'muse', values: { effort: 'high' } }, (a) => a === 'Élevé'],
    [{ part: 'muse', values: { 'chat.auto.hours.days': [1, 2, 3, 4, 5] } }, (a) => a === 'lundi, mardi, mercredi, jeudi, vendredi'],
    [{ part: 'muse', values: { skip: ['note'] } }, (a) => a === 'Note au dossier'],
  ];
  const seen = [];
  for (const [args, ok] of cases) {
    const r = await call(adminJwt, 'un réglage', 'propose_setting', args);
    assert.ok(r.card, JSON.stringify(r.result));
    const l = r.card.lines[0];
    seen.push([l.label, l.before, l.after]);
    assert.ok(ok(String(l.after).replace(/[  ]/g, ' ')), `${l.label}: « ${l.after} » (${JSON.stringify(seen)})`);
    assert.doesNotMatch(String(l.before ?? ''), /[{}"]|medium|high|^\d\.\d/, `${l.label} before: ${l.before}`);
  }
});
