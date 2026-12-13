// Muse (Part 31, 20261210000100_muse.sql, then 20261210000200_sans_hermes.sql): the database side, as CONTRACT v2 §15.2
// says (+ errata 6). Run: node --test tests/db/muse.test.mjs (on a Mac: bash tests/stack/mac/db-tests.sh muse).
// Each test is rolled back, except the « two at the same instant » one, which needs two real connections: it commits what
// it makes and removes it at the end. This harness connects as « postgres » and becomes a person with « set local role
// authenticated »: session_user stays « postgres », so the guard's API part (admin_staff kept against the API) is tested
// through PostgREST in tests/api/muse-admin.test.mjs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tx, pool, futureDay, uuid } from './helpers.mjs';

after(() => pool.end());
const DAY = [[480, 1200]];
const HERE = [45.515, -73.64];
const TABLES = ['muse_questions', 'muse_actions', 'muse_leases', 'muse_areas', 'muse_requests', 'muse_request_shots'];
const code = (e) => e?.hint ?? e?.code ?? (e ? e.message : null);
const muse = async (h) => (await h.one(`select muse from public.settings where id = 1`)).muse;

/** a proposal of this person, written by the server (the function `muse` does it with the service key) */
async function action(h, staff, status = 'running', extra = {}) {
  const id = uuid();
  await h.as(null);
  await h.c.query(`insert into public.muse_actions (id, staff_id, kind, args, status, question_id, claimed_at, expires_at)
    values ($1, $2, $3, '{}', $4, $5, $6, coalesce($7, now() + interval '15 minutes'))`,
    [id, staff, extra.kind ?? 'booking', status, extra.question ?? null, extra.claimed_at ?? null, extra.expires_at ?? null]);
  return id;
}
/** the request's headers, as PostgREST v12 gives them (lower case), for the rest of the transaction */
const headers = (h, hd) => h.c.query(`select set_config('request.headers', $1, true)`, [JSON.stringify(hd)]);
/** a person becomes the signed-in caller, with these headers on the request */
async function asWith(h, who, hd) { await h.as(who); await headers(h, hd ?? {}); }

test('the six tables: row level security on, no policy, closed to the app and to the public key, open to the server', () => tx(async (h) => {
  for (const t of TABLES) {
    const r = await h.one(`select c.relrowsecurity rls, (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) policies
      from pg_class c where c.oid = ('public.' || $1)::regclass`, [t]);
    assert.deepEqual([t, r.rls, r.policies], [t, true, 0]);
    for (const role of ['anon', 'authenticated']) {
      for (const p of ['select', 'insert', 'update', 'delete']) {
        assert.equal(await h.val(`select has_table_privilege($1, $2, $3)`, [role, 'public.' + t, p]), false, `${role} ${p} ${t}`);
      }
    }
    for (const p of ['select', 'insert', 'update', 'delete']) assert.equal(await h.val(`select has_table_privilege('service_role', $1, $2)`, ['public.' + t, p]), true, `service_role ${p} ${t}`);
  }
  // a person really cannot read nor write them
  const owner = await h.person('Hassan Jeha', ['owner']);
  await h.as(owner);
  assert.equal(code(await h.fails(() => h.q(`select * from public.muse_questions`))), '42501');
  assert.equal(code(await h.fails(() => h.q(`insert into public.muse_leases (key, holder, until) values ('q:x', $1, now())`, [owner]))), '42501');
}));

test('« done with Muse »: activity.via / via_ref and jobs.via only with the headers, as a signed-in person, for HIS proposal that is running', () => tx(async (h) => {
  const owner = await h.person('Hassan Jeha', ['owner']);
  const other = await h.person('Ibrahim Proprio', ['owner']);
  const mech = await h.person('Saleh Mécano', ['mechanic']);
  const day = await futureDay(h);
  const dow = await h.val(`select extract(dow from $1::date)::int`, [day]);
  await h.truck('Camion de Saleh', mech, { [dow]: DAY });
  const customer = await h.customer('Jean', ...HERE, { last: 'Tremblay', phone: '5145551234' });
  const mine = await action(h, owner), his = await action(h, other), waiting = await action(h, owner, 'proposed');
  let n = 0;
  const book = async (hd) => {
    await asWith(h, owner, hd);
    const block = ['am', 'pm', 'eve'][n++ % 3];
    const r = await h.rpc('book_job', { p_op: uuid(), p_job: { customer_id: customer, day, block, duration_min: 15 }, p_items: [] });
    await h.as(null);
    const job = await h.one(`select via from public.jobs where id = $1`, [r.job_id]);
    const act = await h.one(`select via, via_ref from public.activity where entity = 'jobs' and entity_id = $1 and action = 'insert'`, [r.job_id]);
    return [job.via, act.via, act.via_ref];
  };
  assert.deepEqual(await book({ 'x-his-via': 'muse', 'x-his-muse-action': mine }), ['muse', 'muse', mine], 'his running proposal: the job and its history say « avec Muse »');
  assert.deepEqual(await book({ 'x-his-via': 'muse', 'x-his-muse-action': his }), [null, null, null], 'another person\'s proposal: nothing');
  assert.deepEqual(await book({ 'x-his-via': 'muse', 'x-his-muse-action': waiting }), [null, null, null], 'a proposal not running (not confirmed): nothing');
  assert.deepEqual(await book({ 'x-his-muse-action': mine }), [null, null, null], 'without x-his-via');
  assert.deepEqual(await book({ 'x-his-via': 'hermes', 'x-his-muse-action': mine }), [null, null, null], 'another word than muse');
  assert.deepEqual(await book({ 'x-his-via': 'muse', 'x-his-muse-action': 'pas-un-id' }), [null, null, null], 'not an id');
  assert.deepEqual(await book({}), [null, null, null], 'the app itself');
  // a change of the job's notes (a direct write of the person): its activity row too
  const job = await h.val(`select id from public.jobs where via = 'muse' limit 1`);
  await asWith(h, owner, { 'x-his-via': 'muse', 'x-his-muse-action': mine });
  await h.q(`update public.jobs set notes = 'Code de la porte 1234' where id = $1`, [job]);
  await h.as(null);
  assert.deepEqual(await h.one(`select via, via_ref from public.activity where entity = 'jobs' and entity_id = $1 and action = 'update' order by id desc limit 1`, [job]),
    { via: 'muse', via_ref: mine });
  // the server itself (no signed-in person) with the headers: nothing is « avec Muse »
  await headers(h, { 'x-his-via': 'muse', 'x-his-muse-action': mine });
  await h.q(`update public.jobs set notes = 'par le serveur' where id = $1`, [job]);
  assert.deepEqual(await h.one(`select via, via_ref from public.activity where entity = 'jobs' and entity_id = $1 and action = 'update' order by id desc limit 1`, [job]),
    { via: null, via_ref: null });
  // a person can never write them himself: the server's value wins (a forged via on the row he could insert)
  await asWith(h, owner, {});
  await h.q(`update public.jobs set notes = 'encore' where id = $1`, [job]);
  await h.as(null);
  assert.equal(await h.val(`select count(*)::int from public.activity where via = 'muse' and via_ref is distinct from $1`, [mine]), 0);
  // the database's administrator (a restore puts back what the backup holds) keeps what it writes
  await h.q(`insert into public.activity (entity, entity_id, action, via, via_ref) values ('jobs', $1, 'update', 'muse', $2)`, [job, mine]);
  assert.equal(await h.val(`select count(*)::int from public.activity where entity_id = $1 and via = 'muse' and actor is null`, [job]), 1);
  assert.equal(code(await h.fails(() => h.q(`update public.jobs set via = 'autre' where id = $1`, [job]))), '23514', 'via is « muse » or nothing');
}));

test('settings.muse: the owner changes it, nobody else on the team; admin_staff and bot_staff by the database\'s administrator; the pilot\'s first switch-on is « Essai »', () => tx(async (h) => {
  const owner = await h.person('Hassan Jeha', ['owner']);
  const office = await h.person('Julie Bureau', ['office'], { rights: { settings: true } });
  const both = await h.person('Marc Bureau', ['office', 'mechanic'], { rights: { settings: true } });
  const mech = await h.person('Saleh Mécano', ['mechanic']);
  const start = await muse(h);
  // the default: Muse off, everything as the contract's §14.1
  assert.equal(start.on, false);
  assert.equal(start.admin_staff, null);
  assert.equal(start.chat.bot_staff, null);
  assert.equal(start.chat.auto.mode, 'off');
  assert.equal(start.budget_usd, 100);
  assert.equal(start.chat.auto.sign, '— Muse, l’assistant de H.I.S. Écrivez HUMAIN pour parler à quelqu’un.');
  // the owner: kept (the column's grant)
  await h.as(owner);
  assert.equal((await h.q(`update public.settings set muse = jsonb_set(muse, '{on}', 'true') where id = 1 returning id`)).length, 1);
  await h.as(null);
  assert.equal((await muse(h)).on, true);
  // the office with « Réglages », and a person who is office and mechanic: refused in words
  for (const who of [office, both]) {
    await h.as(who);
    assert.equal(code(await h.fails(() => h.q(`update public.settings set muse = jsonb_set(muse, '{on}', 'false') where id = 1`))), 'owner_only');
  }
  // a mechanic: the row is not even his to change (settings_write); nothing changes
  await h.as(mech);
  assert.equal((await h.q(`update public.settings set muse = jsonb_set(muse, '{on}', 'false') where id = 1 returning id`)).length, 0);
  // the office still saves the rest of Réglages
  await h.as(office);
  assert.equal((await h.q(`update public.settings set messages = coalesce(messages, '{}'::jsonb) where id = 1 returning id`)).length, 1);
  await h.as(null);
  assert.equal((await muse(h)).on, true, 'unchanged by them');
  // the database's administrator (SQL console, release step 5 / 6) sets the admin and the pilot's account
  await h.q(`update public.settings set muse = jsonb_set(jsonb_set(muse, '{admin_staff}', to_jsonb($1::text)), '{chat,bot_staff}', to_jsonb($2::text)) where id = 1`, [owner, mech]);
  const set = await muse(h);
  assert.deepEqual([set.admin_staff, set.chat.bot_staff], [owner, mech]);
  // muse is an object, always
  assert.equal(code(await h.fails(() => h.q(`update public.settings set muse = '"oui"' where id = 1`))), '23514');
}));

test('settings.muse: the pilot\'s mode « off » → « on » is stored « shadow » with the day it started; « shadow » → « on » stays on', () => tx(async (h) => {
  const owner = await h.person('Hassan Jeha', ['owner']);
  const mode = (m) => h.q(`update public.settings set muse = jsonb_set(muse, '{chat,auto,mode}', to_jsonb($1::text)) where id = 1`, [m]);
  await h.as(owner);
  await mode('on');
  await h.as(null);
  let m = await muse(h);
  assert.equal(m.chat.auto.mode, 'shadow', 'the first switch-on is always « Essai »');
  assert.ok(m.chat.auto.shadow_since && Math.abs(Date.parse(m.chat.auto.shadow_since) - Date.now()) < 120000, 'shadow_since: now');
  // a week later (written by hand here), « En vrai »: kept, and the start of the trial is kept
  await h.q(`update public.settings set muse = jsonb_set(muse, '{chat,auto,shadow_since}', '"2026-12-01T12:00:00+00:00"') where id = 1`);
  await h.as(owner);
  await mode('on');
  await h.as(null);
  m = await muse(h);
  assert.deepEqual([m.chat.auto.mode, m.chat.auto.shadow_since], ['on', '2026-12-01T12:00:00+00:00']);
  // off again, then on again: « Essai » again
  await h.as(owner);
  await mode('off');
  await mode('on');
  await h.as(null);
  assert.equal((await muse(h)).chat.auto.mode, 'shadow');
  // « Essai » chosen straight away: the day it started is written too
  await h.q(`update public.settings set muse = jsonb_set(jsonb_set(muse, '{chat,auto,mode}', '"off"'), '{chat,auto,shadow_since}', 'null') where id = 1`);
  await h.as(owner);
  await mode('shadow');
  await h.as(null);
  assert.ok((await muse(h)).chat.auto.shadow_since);
}));

test('ops_backup_runs.source: there, nullable, at most 40 characters', () => tx(async (h) => {
  const col = await h.one(`select is_nullable, data_type from information_schema.columns where table_schema = 'public' and table_name = 'ops_backup_runs' and column_name = 'source'`);
  assert.deepEqual(col, { is_nullable: 'YES', data_type: 'text' });
  await h.q(`insert into public.ops_backup_runs (tables, rows, source) values (1, 1, 'schedule'), (1, 1, null)`);
  assert.equal(code(await h.fails(() => h.q(`insert into public.ops_backup_runs (tables, rows, source) values (1, 1, $1)`, ['x'.repeat(41)]))), '23514');
}));

test('muse_claim: two « Confirmer » at the same instant → one takes the proposal (two real connections)', async () => {
  const staff = uuid(), id = uuid();
  const setup = await pool.connect();
  try {
    await setup.query(`insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
      values ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, '', now(), now(), now(), '{}', '{}')`, [staff, `${staff.slice(0, 8)}@test.local`]);
    await setup.query(`insert into public.staff (id, full_name, short_name, roles, rights, email) values ($1, 'Deux Tapes', 'Deux', '{owner}', '{}', $2)`, [staff, `${staff.slice(0, 8)}@test.local`]);
    await setup.query(`insert into public.muse_actions (id, staff_id, kind, args) values ($1, $2, 'move', '{}')`, [id, staff]);
    const a = await pool.connect(), b = await pool.connect();
    try {
      await a.query('begin'); await b.query('begin');
      const first = (await a.query(`select public.muse_claim($1, $2) r`, [id, staff])).rows[0].r;
      const pending = b.query(`select public.muse_claim($1, $2) r`, [id, staff]);   // waits on the row a holds
      await a.query('commit');
      const second = (await pending).rows[0].r;
      await b.query('commit');
      assert.equal(first.status, 'running');
      assert.equal(first.tries, 1);
      assert.equal(second, null, 'the second tap gets nothing: the function then answers « pending »');
    } finally { a.release(); b.release(); }
  } finally {
    await setup.query(`delete from public.muse_actions where id = $1`, [id]);
    await setup.query(`delete from public.staff where id = $1`, [staff]);
    await setup.query(`delete from auth.users where id = $1`, [staff]);
    setup.release();
  }
});

test('muse_claim: only that person\'s proposal, proposed and not expired; a claim left running 3 minutes is taken again; done / refused never', () => tx(async (h) => {
  const owner = await h.person('Hassan Jeha', ['owner']);
  const other = await h.person('Ibrahim Proprio', ['owner']);
  const claim = (id, who) => h.val(`select public.muse_claim($1, $2)`, [id, who]);
  const p = await action(h, owner, 'proposed');
  assert.equal(await claim(p, other), null, 'not his');
  assert.equal((await claim(p, owner)).status, 'running');
  assert.equal(await claim(p, owner), null, 'running since now: « pending »');
  const stuck = await action(h, owner, 'running', { claimed_at: new Date(Date.now() - 3 * 60000).toISOString() });
  const again = await claim(stuck, owner);
  assert.equal(again.status, 'running');
  assert.ok(Date.parse(again.claimed_at) > Date.now() - 60000, 'claimed again now');
  const old = await action(h, owner, 'proposed', { expires_at: new Date(Date.now() - 1000).toISOString() });
  assert.equal(await claim(old, owner), null, 'expired');
  for (const s of ['done', 'refused', 'cancelled', 'expired', 'draft', 'shadow']) assert.equal(await claim(await action(h, owner, s), owner), null, s);
  assert.equal(await claim(uuid(), owner), null, 'no such proposal');
}));

test('ERRATA 72 (c), 79: two booking cards of one conversation claimed at the same instant (two real connections) → one taken, the other `refused` (`superseded`); a card made after a booking, another named car and another customer are taken; the same answer\'s card only for another named car', async () => {
  const staff = uuid(), other = uuid(), cust = uuid();
  const setup = await pool.connect();
  const ids = [];
  const card = async (o) => {
    const id = uuid(); ids.push(id);
    await setup.query(`insert into public.muse_actions (id, staff_id, kind, args, target, status, question_id, created_at, expires_at) values ($1, $2, $3, $4, $5, 'proposed', $6, coalesce($7, now()), now() + interval '1 hour')`,
      [id, o.staff ?? staff, o.kind ?? 'chat_booking', JSON.stringify(o.args ?? { customer_id: o.customer ?? cust }), JSON.stringify(o.target ?? { customer_id: o.customer ?? cust, digits: '5145550172' }), o.question ?? null, o.at ?? null]);
    return id;
  };
  try {
    for (const [id, name] of [[staff, 'Tape Un'], [other, 'Tape Deux']]) {
      await setup.query(`insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
        values ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, '', now(), now(), now(), '{}', '{}')`, [id, `${id.slice(0, 8)}@test.local`]);
      await setup.query(`insert into public.staff (id, full_name, short_name, roles, rights, email) values ($1, $2, $2, '{owner}', '{}', $3)`, [id, name, `${id.slice(0, 8)}@test.local`]);
    }
    await setup.query(`insert into public.customers (id, first_name, last_name, phone) values ($1, 'Course', 'Muse', '514 555-0172')`, [cust]);
    // the owner's card and the office's card of the same conversation, both waiting
    const mine = await card({}), his = await card({ staff: other });
    const a = await pool.connect(), b = await pool.connect();
    try {
      await a.query('begin'); await b.query('begin');
      const first = (await a.query(`select public.muse_claim($1, $2) r`, [mine, staff])).rows[0].r;
      const pending = b.query(`select public.muse_claim($1, $2) r`, [his, other]);   // waits on the conversation's lock
      await new Promise((r) => setTimeout(r, 150));
      await a.query('commit');
      const second = (await pending).rows[0].r;
      await b.query('commit');
      assert.equal(first.status, 'running');
      assert.equal(second, null, 'the second card is not taken');
    } finally { a.release(); b.release(); }
    const row = (await setup.query(`select status, error, result from public.muse_actions where id = $1`, [his])).rows[0];
    assert.deepEqual([row.status, row.error, row.result.error], ['refused', 'superseded', 'Ce client vient d’être réservé par une carte plus récente.']);
    await setup.query(`update public.muse_actions set status = 'done', decided_at = now() where id = $1`, [mine]);
    const claim = async (id, who = staff) => (await setup.query(`select public.muse_claim($1, $2) r`, [id, who])).rows[0].r;
    // each card taken below is then put away (it would count as a booking for the next ones)
    const putAway = (r) => setup.query(`update public.muse_actions set status = 'cancelled' where id = $1`, [r.id]).then(() => r);
    // made AFTER the booking (a second car, a second visit): taken
    assert.equal((await putAway(await claim(await card({})))).status, 'running', 'a card made after the booking');
    // made before, but for another named car of his: taken
    const car1 = await card({ args: { customer_id: cust, vehicle_id: uuid() }, at: new Date(Date.now() - 60000).toISOString() });
    await setup.query(`update public.muse_actions set args = args || '{"vehicle_id":"${uuid()}"}'::jsonb where id = $1`, [mine]);
    assert.equal((await putAway(await claim(car1))).status, 'running', 'another named car');
    // made before, the same car / no car: refused (the panel's own `booking` kind too)
    const panel = await card({ kind: 'booking', target: { customer_id: cust }, at: new Date(Date.now() - 60000).toISOString() });
    assert.equal(await claim(panel), null);
    assert.equal((await setup.query(`select error from public.muse_actions where id = $1`, [panel])).rows[0].error, 'superseded');
    // made before, by the same answer as the one booked, the same car or none named: refused — two cards of one answer
    // are alternatives (« jeudi ou vendredi », ERRATA 79): `cancelled` / `sibling` (« … par l’autre carte »)
    const q = uuid();
    await setup.query(`insert into public.muse_questions (id, staff_id, question) values ($1, $2, 'deux')`, [q, staff]);
    await setup.query(`update public.muse_actions set question_id = $2 where id = $1`, [mine, q]);
    const twin = await card({ kind: 'booking', target: { customer_id: cust }, question: q, at: new Date(Date.now() - 60000).toISOString() });
    assert.equal(await claim(twin), null, 'the same answer, no car named');
    assert.deepEqual(Object.values((await setup.query(`select status, error from public.muse_actions where id = $1`, [twin])).rows[0]), ['cancelled', 'sibling']);
    // … but for another named car of his, the same answer's card books (two cars, ERRATA 79)
    const twinCar = await card({ kind: 'booking', args: { customer_id: cust, vehicle_id: uuid() }, target: { customer_id: cust }, question: q, at: new Date(Date.now() - 60000).toISOString() });
    assert.equal((await putAway(await claim(twinCar))).status, 'running', 'the same answer, another named car');
    // another customer, and a move: as before
    const cust2 = uuid();
    await setup.query(`insert into public.customers (id, first_name, last_name, phone) values ($1, 'Autre', 'Muse', '514 555-0173')`, [cust2]);
    assert.equal((await claim(await card({ customer: cust2, at: new Date(Date.now() - 60000).toISOString() }))).status, 'running', 'another customer');
    assert.equal((await claim(await card({ kind: 'move', target: { job_id: uuid() }, args: {}, at: new Date(Date.now() - 60000).toISOString() }))).status, 'running', 'a move');
  } finally {
    await setup.query(`delete from public.muse_actions where staff_id = any($1)`, [[staff, other]]);
    await setup.query(`delete from public.muse_questions where staff_id = any($1)`, [[staff, other]]);
    await setup.query(`delete from public.customers where first_name in ('Course', 'Autre') and last_name = 'Muse'`);
    await setup.query(`delete from public.staff where id = any($1)`, [[staff, other]]);
    await setup.query(`delete from auth.users where id = any($1)`, [[staff, other]]);
    setup.release();
  }
});

// ERRATA 78 (round 13): a booking card checks the REAL appointments (the jobs table, any source), not only other cards
test('ERRATA 78: muse_book_seen / muse_book_check / muse_claim read the jobs table — a job made after the card ends it (`booked`); a coming one of the same car (or none named) refuses it (`has_job`); another named car is said and books; a cancelled job, another customer: nothing', () => tx(async (h) => {
  const owner = await h.person('Hassan Jeha', ['owner']);
  const mech = await h.person('Saleh Mécano', ['mechanic']);
  const day = await futureDay(h);
  const dow = await h.val(`select extract(dow from $1::date)::int`, [day]);
  await h.truck('Camion de Saleh', mech, { [dow]: DAY });
  const jean = await h.customer('Jean', ...HERE, { last: 'Tremblay', phone: '5145550178' });
  const [civic, rio] = [uuid(), uuid()];
  await h.q(`insert into public.vehicles (id, customer_id, year, make, model) values ($1, $3, 2014, 'Honda', 'Civic'), ($2, $3, 2018, 'Kia', 'Rio')`, [civic, rio, jean]);
  /** a booking card of this person made `ago` minutes ago (the transaction's now() is the jobs' time) */
  const card = async (o = {}) => {
    const id = uuid();
    await h.as(null);
    await h.q(`insert into public.muse_actions (id, staff_id, kind, args, target, status, created_at, expires_at)
      values ($1, $2, $3, $4, $5, 'proposed', now() - make_interval(mins => $6), now() + interval '1 hour')`,
      [id, owner, o.kind ?? 'chat_booking', JSON.stringify(o.args ?? { customer_id: jean, ...(o.car ? { vehicle_id: o.car } : {}) }),
        JSON.stringify(o.target ?? { customer_id: jean, digits: '5145550178' }), o.ago ?? 10]);
    return id;
  };
  const seen = (id) => h.val(`select public.muse_book_seen($1)`, [id]);
  const row = (id) => h.one(`select status, error, result from public.muse_actions where id = $1`, [id]);
  const claim = (id) => h.val(`select public.muse_claim($1, $2)`, [id, owner]);
  const civicCard = await card({ car: civic }), rioCard = await card({ car: rio }), noCar = await card();
  for (const id of [civicCard, rioCard, noCar]) assert.equal(await seen(id), null, 'no appointment yet');
  // the office (here the owner, in the app's own booking screen: no Muse headers) books Jean's Civic that morning
  await asWith(h, owner, {});
  const job = (await h.rpc('book_job', { p_op: uuid(), p_job: { customer_id: jean, vehicle_id: civic, day, block: 'am', duration_min: 30 }, p_items: [] })).job_id;
  await h.as(null);
  assert.equal(await h.val(`select via from public.jobs where id = $1`, [job]), null, 'the app’s own booking: not « avec Muse », not refused');
  // made after the Civic card and the no-car card: they can no longer book (the appointment's day and hours said)
  const s1 = await seen(civicCard);
  assert.deepEqual({ ...s1, job_id: undefined, car: s1.car }, { job_id: undefined, day, block: 'am', win_start: null, win_end: null, flex: false, from: 480, to: 720, after: true, blocks: true, car: null });
  assert.deepEqual([(await seen(noCar)).after, (await seen(noCar)).blocks], [true, true], 'no car named: the same thing');
  // the Kia's card: another named car — said (with the Civic's words), never ended, the claim takes it
  const s2 = await seen(rioCard);
  assert.deepEqual([s2.after, s2.blocks, s2.car], [false, false, { year: 2014, make: 'Honda', model: 'Civic' }]);
  // the card's own read: ended, written once (`cancelled` / `booked`, the appointment kept)
  const c1 = await h.val(`select public.muse_book_check($1)`, [civicCard]);
  assert.equal(c1.ended, true);
  const r1 = await row(civicCard);
  assert.deepEqual([r1.status, r1.error, r1.result.appointment.day, r1.result.appointment.after], ['cancelled', 'booked', day, true]);
  assert.equal((await h.val(`select public.muse_book_check($1)`, [civicCard])).ended, false, 'once');
  // the claim (the authority): the no-car card made before the job → `cancelled` / `booked`, nothing taken
  assert.equal(await claim(noCar), null);
  const r2 = await row(noCar);
  assert.deepEqual([r2.status, r2.error, r2.result.appointment.blocks], ['cancelled', 'booked', true]);
  assert.equal((await claim(rioCard)).status, 'running', 'another named car books');
  // a card made AFTER the appointment (the model proposed the same day again), the same car: refused `has_job`
  const later = await card({ car: civic, ago: -1 });
  const s3 = await seen(later);
  assert.deepEqual([s3.after, s3.blocks], [false, true], 'a coming appointment made before the card');
  assert.equal(await claim(later), null);
  const r3 = await row(later);
  assert.deepEqual([r3.status, r3.error, r3.result.appointment.day, r3.result.appointment.after], ['refused', 'has_job', day, false]);
  // the job cancelled: it counts no more; a card of another customer never sees it
  await h.q(`update public.jobs set status = 'cancelled' where id = $1`, [job]);
  assert.equal(await seen(await card({ car: civic, ago: -1 })), null, 'a cancelled appointment');
  await h.q(`update public.jobs set status = 'booked' where id = $1`, [job]);
  const marc = await h.customer('Marc', ...HERE, { last: 'Roy', phone: '5145550179' });
  assert.equal(await seen(await card({ args: { customer_id: marc }, target: { customer_id: marc, digits: '5145550179' } })), null, 'another customer');
  // a number with no file (a chat's « Nouveau client »): the files of that number — Jean's
  const unknown = await card({ args: {}, target: { digits: '5145550178' } });
  assert.deepEqual([(await seen(unknown)).after, (await seen(unknown)).blocks], [true, true], 'the same number');
  // a question's « Nouveau client » with that number (the panel's `booking`)
  const panelNew = await card({ kind: 'booking', args: { new_customer: { first_name: 'Jean', phone: '5145550178' } }, target: {} });
  assert.equal((await seen(panelNew)).blocks, true);
  // a card is never read against the job it made itself (its target's job)
  await h.q(`update public.muse_actions set status = 'done', target = target || jsonb_build_object('job_id', $2::text) where id = $1`, [rioCard, job]);
  assert.equal(await seen(rioCard), null, 'its own job');
}));

test('ERRATA 78 (a), the last instant: the app books the customer WHILE a Muse booking is between its claim and its job (two real connections) → the Muse job is refused (`booked`), ONE job; the app’s own booking never waits on nothing else', async () => {
  const staff = uuid(), cust = uuid(), truck = uuid(), card = uuid();
  const setup = await pool.connect();
  const day = (await setup.query(`select d::date::text d from generate_series(public.local_today() + 2, public.local_today() + 14, interval '1 day') d where extract(dow from d) = 4 limit 1`)).rows[0].d;
  const asOwner = async (c, hd) => {
    await c.query(`select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true), set_config('request.headers', $3, true)`,
      [JSON.stringify({ sub: staff, role: 'authenticated' }), staff, JSON.stringify(hd)]);
    await c.query('set local role authenticated');
  };
  try {
    await setup.query(`insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
      values ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, '', now(), now(), now(), '{}', '{}')`, [staff, `${staff.slice(0, 8)}@test.local`]);
    await setup.query(`insert into public.staff (id, full_name, short_name, roles, rights, email) values ($1, 'Instant Muse', 'Instant', '{owner}', '{}', $2)`, [staff, `${staff.slice(0, 8)}@test.local`]);
    await setup.query(`insert into public.trucks (id, name, active, sort) values ($1, 'Camion instant', true, 0)`, [truck]);
    await setup.query(`insert into public.truck_week (truck_id, dow, ranges) values ($1, 4, '[[480,1200]]')`, [truck]);
    await setup.query(`insert into public.customers (id, first_name, last_name, phone, lat, lng, address) values ($1, 'Instant', 'Muse', '514 555-0177', 45.515, -73.64, '1 rue Test')`, [cust]);
    // the card claimed a moment ago (running), its « Réserver » now on its way to book_job
    await setup.query(`insert into public.muse_actions (id, staff_id, kind, args, target, status, created_at, claimed_at, expires_at)
      values ($1, $2, 'chat_booking', $3, $4, 'running', now() - interval '10 minutes', now(), now() + interval '1 hour')`,
      [card, staff, JSON.stringify({ customer_id: cust }), JSON.stringify({ customer_id: cust, digits: '5145550177' })]);
    const a = await pool.connect(), b = await pool.connect();
    try {
      await a.query('begin'); await b.query('begin');
      await asOwner(a, {});
      const appJob = (await a.query(`select public.book_job(p_op => $1, p_job => $2, p_items => '[]') r`, [uuid(), JSON.stringify({ customer_id: cust, day, block: 'am', duration_min: 30 })])).rows[0].r.job_id;
      await asOwner(b, { 'x-his-via': 'muse', 'x-his-muse-action': card });
      const muse = b.query(`select public.book_job(p_op => $1, p_job => $2, p_items => '[]') r`, [uuid(), JSON.stringify({ customer_id: cust, day, block: 'pm', duration_min: 30 })])
        .then((r) => ({ ok: r.rows[0].r }), (e) => ({ e }));
      await new Promise((r) => setTimeout(r, 200));
      await a.query('commit');
      const got = await muse;
      await b.query(got.e ? 'rollback' : 'commit');
      assert.ok(got.e, `the Muse job was made: ${JSON.stringify(got.ok)}`);
      assert.equal(code(got.e), 'booked', got.e.message);
      assert.ok(appJob);
    } finally { a.release(); b.release(); }
    assert.equal((await setup.query(`select count(*)::int n from public.jobs where customer_id = $1 and deleted_at is null`, [cust])).rows[0].n, 1, 'one job');
    // the same Muse booking with no other job of the customer: made (the guard only refuses a second one)
    const cust2 = uuid(), card2 = uuid();
    await setup.query(`insert into public.customers (id, first_name, last_name, phone, lat, lng, address) values ($1, 'Seul', 'Muse', '514 555-0176', 45.515, -73.64, '1 rue Test')`, [cust2]);
    await setup.query(`insert into public.muse_actions (id, staff_id, kind, args, target, status, created_at, claimed_at, expires_at)
      values ($1, $2, 'chat_booking', $3, $4, 'running', now() - interval '10 minutes', now(), now() + interval '1 hour')`,
      [card2, staff, JSON.stringify({ customer_id: cust2 }), JSON.stringify({ customer_id: cust2, digits: '5145550176' })]);
    const c = await pool.connect();
    try {
      await c.query('begin'); await asOwner(c, { 'x-his-via': 'muse', 'x-his-muse-action': card2 });
      const r = (await c.query(`select public.book_job(p_op => $1, p_job => $2, p_items => '[]') r`, [uuid(), JSON.stringify({ customer_id: cust2, day, block: 'pm', duration_min: 30 })])).rows[0].r;
      await c.query('commit');
      assert.ok(r.job_id);
      assert.equal((await setup.query(`select via from public.jobs where id = $1`, [r.job_id])).rows[0].via, 'muse');
    } finally { c.release(); }
  } finally {
    const jobs = (await setup.query(`select id from public.jobs where customer_id in (select id from public.customers where last_name = 'Muse' and first_name in ('Instant', 'Seul'))`)).rows.map((r) => r.id);
    await setup.query(`delete from public.activity where entity_id = any($1)`, [jobs]);
    await setup.query(`delete from public.job_items where job_id = any($1)`, [jobs]);
    await setup.query(`delete from public.jobs where id = any($1)`, [jobs]);
    await setup.query(`delete from public.op_log where by = $1`, [staff]);
    await setup.query(`delete from public.muse_actions where staff_id = $1`, [staff]);
    await setup.query(`delete from public.customers where last_name = 'Muse' and first_name in ('Instant', 'Seul')`);
    await setup.query(`delete from public.truck_week where truck_id = $1`, [truck]);
    await setup.query(`delete from public.trucks where id = $1`, [truck]);
    await setup.query(`delete from public.staff where id = $1`, [staff]);
    await setup.query(`delete from auth.users where id = $1`, [staff]);
    setup.release();
  }
});

test('ERRATA 84 (b): one phone number, two customer files (a duplicate) — muse_book_seen sees the jobs of every file of that number (normalized as `phone_digits`): a job of file B made after file A\'s card ends it; the same car on the other file (its own row, the same make / model / year) counts as the same car; another number, a deleted file, a different car: as before', () => tx(async (h) => {
  const owner = await h.person('Hassan Jeha', ['owner']);
  const mech = await h.person('Saleh Mécano', ['mechanic']);
  const day = await futureDay(h);
  const dow = await h.val(`select extract(dow from $1::date)::int`, [day]);
  await h.truck('Camion de Saleh', mech, { [dow]: DAY });
  // the same person twice: « 514 555-0181 » and « +1 (514) 555-0181 » (the app keeps the last 10 digits)
  const a = await h.customer('Hugo', ...HERE, { last: 'Doublon', phone: '514 555-0181' });
  const b = await h.customer('Hugo', ...HERE, { last: 'Doublon', phone: '+1 (514) 555-0181' });
  const other = await h.customer('Hugo', ...HERE, { last: 'Autre', phone: '514 555-0182' });
  const [civicA, civicB, kiaB, civicO] = [uuid(), uuid(), uuid(), uuid()];
  await h.q(`insert into public.vehicles (id, customer_id, year, make, model) values ($1, $5, 2014, 'Honda', 'Civic'), ($2, $6, 2014, 'honda', 'Civic '), ($3, $6, 2018, 'Kia', 'Rio'), ($4, $7, 2014, 'Honda', 'Civic')`,
    [civicA, civicB, kiaB, civicO, a, b, other]);
  const card = async (o = {}) => {
    const id = uuid();
    await h.as(null);
    await h.q(`insert into public.muse_actions (id, staff_id, kind, args, target, status, created_at, expires_at)
      values ($1, $2, 'chat_booking', $3, $4, 'proposed', now() - interval '10 minutes', now() + interval '1 hour')`,
      [id, owner, JSON.stringify({ customer_id: a, ...(o.car ? { vehicle_id: o.car } : {}) }), JSON.stringify({ customer_id: a, digits: '5145550181' })]);
    return id;
  };
  const seen = (id) => h.val(`select public.muse_book_seen($1)`, [id]);
  const noCar = await card(), civicCard = await card({ car: civicA });
  // the office books the OTHER number's file (same name): nothing for Hugo's cards
  await asWith(h, owner, {});
  const jo = (await h.rpc('book_job', { p_op: uuid(), p_job: { customer_id: other, vehicle_id: civicO, day, block: 'pm', duration_min: 30 }, p_items: [] })).job_id;
  await h.as(null);
  assert.equal(await seen(noCar), null, 'another number');
  // the office books file B's Civic (its own row of the same car) in the app: Hugo's cards on file A see it
  await asWith(h, owner, {});
  const jb = (await h.rpc('book_job', { p_op: uuid(), p_job: { customer_id: b, vehicle_id: civicB, day, block: 'am', duration_min: 30 }, p_items: [] })).job_id;
  await h.as(null);
  const s1 = await seen(noCar);
  assert.deepEqual([s1?.job_id, s1?.day, s1?.after, s1?.blocks], [jb, day, true, true], JSON.stringify(s1));
  const s2 = await seen(civicCard);
  assert.deepEqual([s2?.job_id, s2?.after, s2?.blocks, s2?.car], [jb, true, true, null], 'the same car on the other file is the same car');
  // the card's own read ends it, the claim refuses it
  assert.equal((await h.val(`select public.muse_book_check($1)`, [noCar])).ended, true);
  assert.deepEqual(Object.values(await h.one(`select status, error from public.muse_actions where id = $1`, [noCar])), ['cancelled', 'booked']);
  assert.equal(await h.val(`select public.muse_claim($1, $2)`, [civicCard, owner]), null);
  assert.deepEqual(Object.values(await h.one(`select status, error from public.muse_actions where id = $1`, [civicCard])), ['cancelled', 'booked']);
  // file B's job is for its Kia: another named car — said, still books
  await h.q(`update public.jobs set vehicle_id = $2 where id = $1`, [jb, kiaB]);
  const kiaSeen = await seen(await card({ car: civicA }));
  assert.deepEqual([kiaSeen?.after, kiaSeen?.blocks, kiaSeen?.car], [false, false, { year: 2018, make: 'Kia', model: 'Rio' }]);
  // a deleted duplicate file: its jobs no longer count
  await h.q(`update public.jobs set vehicle_id = $2 where id = $1`, [jb, civicB]);
  await h.q(`update public.customers set deleted_at = now() where id = $1`, [b]);
  assert.equal(await seen(await card()), null, 'a deleted file');
  assert.ok(jo);
}));

test('ERRATA 84 (b), the last instant: the app books file B WHILE a Muse booking of file A (the same number) is between its claim and its job (two real connections) → one waits for the other (the number\'s lock), the Muse job is refused (`booked`); ONE job for that number', async () => {
  const staff = uuid(), custA = uuid(), custB = uuid(), truck = uuid(), card = uuid();
  const setup = await pool.connect();
  const day = (await setup.query(`select d::date::text d from generate_series(public.local_today() + 2, public.local_today() + 14, interval '1 day') d where extract(dow from d) = 4 limit 1`)).rows[0].d;
  const asOwner = async (c, hd) => {
    await c.query(`select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true), set_config('request.headers', $3, true)`,
      [JSON.stringify({ sub: staff, role: 'authenticated' }), staff, JSON.stringify(hd)]);
    await c.query('set local role authenticated');
  };
  try {
    await setup.query(`insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
      values ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, '', now(), now(), now(), '{}', '{}')`, [staff, `${staff.slice(0, 8)}@test.local`]);
    await setup.query(`insert into public.staff (id, full_name, short_name, roles, rights, email) values ($1, 'Doublon Muse', 'Doublon', '{owner}', '{}', $2)`, [staff, `${staff.slice(0, 8)}@test.local`]);
    await setup.query(`insert into public.trucks (id, name, active, sort) values ($1, 'Camion doublon', true, 0)`, [truck]);
    await setup.query(`insert into public.truck_week (truck_id, dow, ranges) values ($1, 4, '[[480,1200]]')`, [truck]);
    await setup.query(`insert into public.customers (id, first_name, last_name, phone, lat, lng, address) values ($1, 'Doublon', 'Muse', '514 555-0175', 45.515, -73.64, '1 rue Test'), ($2, 'Doublon', 'Muse', '(514) 555-0175', 45.515, -73.64, '1 rue Test')`, [custA, custB]);
    // file A's card claimed a moment ago (running), its « Réserver » now on its way to book_job
    await setup.query(`insert into public.muse_actions (id, staff_id, kind, args, target, status, created_at, claimed_at, expires_at)
      values ($1, $2, 'chat_booking', $3, $4, 'running', now() - interval '10 minutes', now(), now() + interval '1 hour')`,
      [card, staff, JSON.stringify({ customer_id: custA }), JSON.stringify({ customer_id: custA, digits: '5145550175' })]);
    const a = await pool.connect(), b = await pool.connect();
    try {
      await a.query('begin'); await b.query('begin');
      await asOwner(a, {});
      const appJob = (await a.query(`select public.book_job(p_op => $1, p_job => $2, p_items => '[]') r`, [uuid(), JSON.stringify({ customer_id: custB, day, block: 'am', duration_min: 30 })])).rows[0].r.job_id;
      await asOwner(b, { 'x-his-via': 'muse', 'x-his-muse-action': card });
      const muse = b.query(`select public.book_job(p_op => $1, p_job => $2, p_items => '[]') r`, [uuid(), JSON.stringify({ customer_id: custA, day, block: 'pm', duration_min: 30 })])
        .then((r) => ({ ok: r.rows[0].r }), (e) => ({ e }));
      await new Promise((r) => setTimeout(r, 200));
      await a.query('commit');
      const got = await muse;
      await b.query(got.e ? 'rollback' : 'commit');
      assert.ok(got.e, `the Muse job was made: ${JSON.stringify(got.ok)}`);
      assert.equal(code(got.e), 'booked', got.e.message);
      assert.ok(appJob);
    } finally { a.release(); b.release(); }
    assert.equal((await setup.query(`select count(*)::int n from public.jobs where customer_id = any($1) and deleted_at is null`, [[custA, custB]])).rows[0].n, 1, 'one job for that number');
  } finally {
    const jobs = (await setup.query(`select id from public.jobs where customer_id = any($1)`, [[custA, custB]])).rows.map((r) => r.id);
    await setup.query(`delete from public.activity where entity_id = any($1)`, [jobs]);
    await setup.query(`delete from public.job_items where job_id = any($1)`, [jobs]);
    await setup.query(`delete from public.jobs where id = any($1)`, [jobs]);
    await setup.query(`delete from public.op_log where by = $1`, [staff]);
    await setup.query(`delete from public.muse_actions where staff_id = $1`, [staff]);
    await setup.query(`delete from public.customers where id = any($1)`, [[custA, custB]]);
    await setup.query(`delete from public.truck_week where truck_id = $1`, [truck]);
    await setup.query(`delete from public.trucks where id = $1`, [truck]);
    await setup.query(`delete from public.staff where id = $1`, [staff]);
    await setup.query(`delete from auth.users where id = $1`, [staff]);
    setup.release();
  }
});

test('ERRATA 92: muse_coming_job (walk-in, « Remettre comme avant », a job put in another customer\'s name) sees every file of the number — the same car on the other file (its own row, the same make / model / year) counts; another named car, another number, a deleted file: nothing', () => tx(async (h) => {
  const owner = await h.person('Hassan Jeha', ['owner']);
  const mech = await h.person('Saleh Mécano', ['mechanic']);
  const day = await futureDay(h);
  const dow = await h.val(`select extract(dow from $1::date)::int`, [day]);
  await h.truck('Camion de Saleh', mech, { [dow]: DAY });
  const a = await h.customer('Olga', ...HERE, { last: 'Doublon', phone: '514 555-0191' });
  const b = await h.customer('Olga', ...HERE, { last: 'Doublon', phone: '+1 (514) 555-0191' });
  const other = await h.customer('Olga', ...HERE, { last: 'Autre', phone: '514 555-0192' });
  const [civicA, civicB, kiaB] = [uuid(), uuid(), uuid()];
  await h.q(`insert into public.vehicles (id, customer_id, year, make, model) values ($1, $4, 2014, 'Honda', 'Civic'), ($2, $5, 2014, 'honda', 'Civic '), ($3, $5, 2018, 'Kia', 'Rio')`, [civicA, civicB, kiaB, a, b]);
  const coming = (car) => h.val(`select public.muse_coming_job($1, $2, null, false)`, [a, car]);
  await asWith(h, owner, {});
  await h.rpc('book_job', { p_op: uuid(), p_job: { customer_id: other, day, block: 'pm', duration_min: 30 }, p_items: [] });
  await h.as(null);
  assert.equal(await coming(null), null, 'another number');
  await asWith(h, owner, {});
  const jb = (await h.rpc('book_job', { p_op: uuid(), p_job: { customer_id: b, vehicle_id: civicB, day, block: 'am', duration_min: 30 }, p_items: [] })).job_id;
  await h.as(null);
  const s1 = await coming(null);
  assert.deepEqual([s1?.job_id, s1?.day, s1?.blocks], [jb, day, true], JSON.stringify(s1));
  assert.equal((await coming(civicA))?.job_id, jb, 'the same car on the other file is the same car');
  await h.q(`update public.jobs set vehicle_id = $2 where id = $1`, [jb, kiaB]);
  assert.equal(await coming(civicA), null, 'another named car');
  assert.equal((await coming(null))?.job_id, jb, 'no car named: any car');
  await h.q(`update public.customers set deleted_at = now() where id = $1`, [b]);
  assert.equal(await coming(null), null, 'a deleted file');
}));

test('ERRATA 92, the last instant: the app opens a walk-in on file B WHILE a Muse walk-in of file A (the same number) is being written (two real connections) → the Muse one waits for the number\'s lock (muse_claim\'s order: the file, then the number) and is refused (`has_job`); ONE job today for that number', async () => {
  const staff = uuid(), custA = uuid(), custB = uuid(), truck = uuid(), card = uuid();
  const setup = await pool.connect();
  const asOwner = async (c, hd) => {
    await c.query(`select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true), set_config('request.headers', $3, true)`,
      [JSON.stringify({ sub: staff, role: 'authenticated' }), staff, JSON.stringify(hd)]);
    await c.query('set local role authenticated');
  };
  try {
    await setup.query(`insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
      values ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, '', now(), now(), now(), '{}', '{}')`, [staff, `${staff.slice(0, 8)}@test.local`]);
    await setup.query(`insert into public.staff (id, full_name, short_name, roles, rights, email) values ($1, 'Surplace Muse', 'Surplace', '{owner}', '{}', $2)`, [staff, `${staff.slice(0, 8)}@test.local`]);
    await setup.query(`insert into public.trucks (id, name, active, sort) values ($1, 'Camion surplace', true, 0)`, [truck]);
    await setup.query(`insert into public.customers (id, first_name, last_name, phone, lat, lng, address) values ($1, 'Surplace', 'Muse', '514 555-0176', 45.515, -73.64, '1 rue Test'), ($2, 'Surplace', 'Muse', '(514) 555-0176', 45.515, -73.64, '1 rue Test')`, [custA, custB]);
    // file A's walk-in card claimed a moment ago (running), its « Confirmer » on its way to walk_in
    await setup.query(`insert into public.muse_actions (id, staff_id, kind, args, target, status, created_at, claimed_at, expires_at)
      values ($1, $2, 'walk_in', $3, '{}', 'running', now() - interval '1 minute', now(), now() + interval '1 hour')`, [card, staff, JSON.stringify({ customer_id: custA })]);
    const a = await pool.connect(), b = await pool.connect();
    try {
      await a.query('begin'); await b.query('begin');
      await asOwner(a, {});
      const appJob = (await a.query(`select public.walk_in(p_op => $1, p_job => $2, p_items => '[]') r`, [uuid(), JSON.stringify({ customer_id: custB, truck_id: truck, duration_min: 30 })])).rows[0].r;
      await asOwner(b, { 'x-his-via': 'muse', 'x-his-muse-action': card });
      const muse = b.query(`select public.walk_in(p_op => $1, p_job => $2, p_items => '[]') r`, [uuid(), JSON.stringify({ customer_id: custA, truck_id: truck, duration_min: 30 })])
        .then((r) => ({ ok: r.rows[0].r }), (e) => ({ e }));
      await new Promise((r) => setTimeout(r, 200));
      await a.query('commit');
      const got = await muse;
      await b.query(got.e ? 'rollback' : 'commit');
      assert.ok(got.e, `the Muse walk-in was made: ${JSON.stringify(got.ok)}`);
      assert.equal(code(got.e), 'has_job', got.e.message);
      assert.ok(appJob);
    } finally { a.release(); b.release(); }
    assert.equal((await setup.query(`select count(*)::int n from public.jobs where customer_id = any($1) and deleted_at is null and day = public.local_today()`, [[custA, custB]])).rows[0].n, 1, 'one job today for that number');
  } finally {
    const jobs = (await setup.query(`select id from public.jobs where customer_id = any($1)`, [[custA, custB]])).rows.map((r) => r.id);
    await setup.query(`delete from public.activity where entity_id = any($1)`, [jobs]);
    await setup.query(`delete from public.job_items where job_id = any($1)`, [jobs]);
    await setup.query(`delete from public.jobs where id = any($1)`, [jobs]);
    await setup.query(`delete from public.op_log where by = $1`, [staff]);
    await setup.query(`delete from public.muse_actions where staff_id = $1`, [staff]);
    await setup.query(`delete from public.customers where id = any($1)`, [[custA, custB]]);
    await setup.query(`delete from public.trucks where id = $1`, [truck]);
    await setup.query(`delete from public.staff where id = $1`, [staff]);
    await setup.query(`delete from auth.users where id = $1`, [staff]);
    setup.release();
  }
});

test('ERRATA 96, the last instant (two real connections): « Remettre comme avant » (job_step reopen) and a job put in another customer\'s name (job_customer) are checked once more at their write, under the block\'s, the file\'s and the number\'s locks — Muse\'s waits for the app\'s booking of the twin file and is refused (`has_job`); the app\'s own reopen / change of customer takes the same locks, so a Muse booking card of that number waits for it and is refused (`booked`); ONE live appointment each time', async () => {
  const staff = uuid(), custA = uuid(), custB = uuid(), custJ = uuid(), truck = uuid();
  const setup = await pool.connect();
  const day = (await setup.query(`select d::date::text d from generate_series(public.local_today() + 2, public.local_today() + 14, interval '1 day') d where extract(dow from d) = 4 limit 1`)).rows[0].d;
  const asOwner = async (c, hd) => {
    await c.query(`select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true), set_config('request.headers', $3, true)`,
      [JSON.stringify({ sub: staff, role: 'authenticated' }), staff, JSON.stringify(hd)]);
    await c.query('set local role authenticated');
  };
  const card = async (kind, args, target) => {
    const id = uuid();
    await setup.query(`insert into public.muse_actions (id, staff_id, kind, args, target, status, created_at, claimed_at, expires_at)
      values ($1, $2, $3, $4, $5, 'running', now() - interval '10 minutes', now(), now() + interval '1 hour')`, [id, staff, kind, JSON.stringify(args), JSON.stringify(target)]);
    return id;
  };
  const job = async (cust, status) => {
    const id = uuid();
    await setup.query(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min, lat, lng) values ($1, $2, $3, 'pm', $4, $5, 30, 45.515, -73.64)`, [id, cust, day, truck, status]);
    return id;
  };
  const live = async () => (await setup.query(`select count(*)::int n from public.jobs where customer_id = any($1) and deleted_at is null and status <> 'cancelled'`, [[custA, custB]])).rows[0].n;
  const clear = async () => {
    const jobs = (await setup.query(`select id from public.jobs where customer_id = any($1)`, [[custA, custB, custJ]])).rows.map((r) => r.id);
    await setup.query(`delete from public.activity where entity_id = any($1)`, [jobs]);
    await setup.query(`delete from public.job_items where job_id = any($1)`, [jobs]);
    await setup.query(`delete from public.jobs where id = any($1)`, [jobs]);
  };
  /** first (connection a) holds its write, uncommitted; second (connection b) is sent; a commits 200 ms later */
  const race = async (first, second) => {
    const a = await pool.connect(), b = await pool.connect();
    try {
      await a.query('begin'); await b.query('begin');
      const r1 = await first(a);
      const pending = second(b).then((r) => ({ ok: r }), (e) => ({ e }));
      await new Promise((r) => setTimeout(r, 200));
      const waited = (await setup.query(`select count(*)::int n from pg_stat_activity where wait_event_type = 'Lock' and state = 'active' and pid <> pg_backend_pid()`)).rows[0].n > 0;
      await a.query('commit');
      const got = await pending;
      await b.query(got.e ? 'rollback' : 'commit');
      return { r1, got, waited };
    } finally { a.release(); b.release(); }
  };
  const appBook = (cust, block = 'am') => async (c) => { await asOwner(c, {}); return (await c.query(`select public.book_job(p_op => $1, p_job => $2, p_items => '[]') r`, [uuid(), JSON.stringify({ customer_id: cust, day, block, duration_min: 30 })])).rows[0].r.job_id; };
  const reopen = (j, hd) => async (c) => { await asOwner(c, hd); return (await c.query(`select public.job_step($1, $2, 'reopen', '{}') r`, [uuid(), j])).rows[0].r; };
  const moveTo = (j, cust, hd) => async (c) => { await asOwner(c, hd); return (await c.query(`select public.job_customer($1, $2, $3, null) r`, [uuid(), j, cust])).rows[0].r; };
  const via = (id) => ({ 'x-his-via': 'muse', 'x-his-muse-action': id });
  try {
    await setup.query(`insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
      values ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, '', now(), now(), now(), '{}', '{}')`, [staff, `${staff.slice(0, 8)}@test.local`]);
    await setup.query(`insert into public.staff (id, full_name, short_name, roles, rights, email) values ($1, 'Remis Muse', 'Remis', '{owner}', '{}', $2)`, [staff, `${staff.slice(0, 8)}@test.local`]);
    await setup.query(`insert into public.trucks (id, name, active, sort) values ($1, 'Camion remis', true, 0)`, [truck]);
    await setup.query(`insert into public.truck_week (truck_id, dow, ranges) values ($1, 4, '[[480,1200]]')`, [truck]);
    await setup.query(`insert into public.customers (id, first_name, last_name, phone, lat, lng, address) values ($1, 'Remis', 'Muse', '514 555-0177', 45.515, -73.64, '1 rue Test'), ($2, 'Remis', 'Muse', '(514) 555-0177', 45.515, -73.64, '1 rue Test'), ($3, 'Jeanne', 'Autre', '514 555-0178', 45.515, -73.64, '2 rue Test')`, [custA, custB, custJ]);

    // every case is played, then judged (a red run says each one)
    const out = {};
    const said = (x, extra = {}) => ({ written: !x.got.e, code: x.got.e ? code(x.got.e) : null, waited: x.waited, live: null, ...extra });
    // (1) Muse's « Remettre comme avant » of file A's job while the app books file B (the same number)
    let j = await job(custA, 'cancelled');
    let x = await race(appBook(custB), reopen(j, via(await card('cancel', { job_id: j, reason: null, no_show: false, reopen: true }, { job_id: j, customer_id: custA }))));
    out.museReopen = { ...said(x), live: await live() };
    await clear();
    // (2) Muse puts Jeanne's job in file A's name while the app books file B
    j = await job(custJ, 'booked');
    x = await race(appBook(custB), moveTo(j, custA, via(await card('job_change', { job_id: j, customer_id: custA }, { job_id: j, customer_id: custJ }))));
    out.museMove = { ...said(x), live: await live(), jeanne: (await setup.query(`select customer_id from public.jobs where id = $1`, [j])).rows[0].customer_id === custJ };
    await clear();
    // (3) the app's own « Remettre à l'agenda » of file A's job while a Muse booking card of file A writes its job
    j = await job(custA, 'cancelled');
    let k = await card('chat_booking', { customer_id: custA }, { customer_id: custA, digits: '5145550177' });
    x = await race(reopen(j, {}), async (c) => { await asOwner(c, via(k)); return (await c.query(`select public.book_job(p_op => $1, p_job => $2, p_items => '[]') r`, [uuid(), JSON.stringify({ customer_id: custA, day, block: 'am', duration_min: 30 })])).rows[0].r; });
    out.appReopen = { ...said(x), live: await live() };
    await clear();
    // (4) the app puts Jeanne's job in file B's name while a Muse booking card of file A (the same number) writes its job
    j = await job(custJ, 'booked');
    k = await card('chat_booking', { customer_id: custA }, { customer_id: custA, digits: '5145550177' });
    x = await race(moveTo(j, custB, {}), async (c) => { await asOwner(c, via(k)); return (await c.query(`select public.book_job(p_op => $1, p_job => $2, p_items => '[]') r`, [uuid(), JSON.stringify({ customer_id: custA, day, block: 'am', duration_min: 30 })])).rows[0].r; });
    out.appMove = { ...said(x), live: await live() };
    await clear();
    // (5) nothing else coming: Muse's reopen and Muse's change of customer are written, as before
    j = await job(custA, 'cancelled');
    const a = await pool.connect();
    try {
      await a.query('begin');
      await reopen(j, via(await card('cancel', { job_id: j, reason: null, no_show: false, reopen: true }, { job_id: j, customer_id: custA })))(a);
      await a.query('commit');
    } finally { a.release(); }
    out.aloneReopen = (await setup.query(`select status from public.jobs where id = $1`, [j])).rows[0].status;
    await clear();
    j = await job(custJ, 'booked');
    const b = await pool.connect();
    try {
      await b.query('begin');
      await moveTo(j, custA, via(await card('job_change', { job_id: j, customer_id: custA }, { job_id: j, customer_id: custJ })))(b);
      await b.query('commit');
    } finally { b.release(); }
    out.aloneMove = (await setup.query(`select customer_id from public.jobs where id = $1`, [j])).rows[0].customer_id === custA;
    console.log('ERRATA 96 last instant', JSON.stringify(out));
    // Muse's write waited for the app's booking and was refused; the job as it was
    assert.deepEqual(out.museReopen, { written: false, code: 'has_job', waited: true, live: 1 }, '(1) Muse\'s reopen');
    assert.deepEqual(out.museMove, { written: false, code: 'has_job', waited: true, live: 1, jeanne: true }, '(2) Muse\'s change of customer');
    // the app's own write took the locks: the Muse booking card waited for it and was refused
    assert.deepEqual(out.appReopen, { written: false, code: 'booked', waited: true, live: 1 }, '(3) the app\'s reopen, then the Muse card');
    assert.deepEqual(out.appMove, { written: false, code: 'booked', waited: true, live: 1 }, '(4) the app\'s change of customer, then the Muse card');
    assert.equal(out.aloneReopen, 'booked', '(5) a reopen with nothing else coming');
    assert.equal(out.aloneMove, true, '(5) a change of customer with nothing else coming');
  } finally {
    await clear();
    await setup.query(`delete from public.op_log where by = $1`, [staff]);
    await setup.query(`delete from public.muse_actions where staff_id = $1`, [staff]);
    await setup.query(`delete from public.customers where id = any($1)`, [[custA, custB, custJ]]);
    await setup.query(`delete from public.truck_week where truck_id = $1`, [truck]);
    await setup.query(`delete from public.trucks where id = $1`, [truck]);
    await setup.query(`delete from public.staff where id = $1`, [staff]);
    await setup.query(`delete from auth.users where id = $1`, [staff]);
    setup.release();
  }
});

test('muse_take / muse_free: one at a time; the holder renews and frees; another holder can neither take nor free it before its time', () => tx(async (h) => {
  const a = uuid(), b = uuid();
  const take = (k, who, s = 150) => h.val(`select public.muse_take($1, $2, $3)`, [k, who, s]);
  const free = (k, who) => h.val(`select public.muse_free($1, $2)`, [k, who]);
  assert.equal(await take('q:x', a), true);
  assert.equal(await take('q:x', b), false, 'a second take within the time');
  assert.equal(await take('q:x', a), true, 'the same holder renews');
  assert.equal(await free('q:x', b), false, 'another holder cannot free it');
  assert.equal(await take('q:x', b), false);
  assert.equal(await free('q:x', a), true);
  assert.equal(await take('q:x', b), true, 'after free');
  assert.equal(await free('q:x', a), false, 'no longer his');
  // its time over: anybody takes it
  await h.q(`update public.muse_leases set until = now() - interval '1 second' where key = 'q:x'`);
  assert.equal(await take('q:x', a), true);
  // keys are apart; nothing for an empty key or holder
  assert.equal(await take('draft:5145551234', b, 60), true);
  assert.equal(await take('', a), false);
  assert.equal(await take('q:y', null), false);
  // the time asked is kept between 1 s and a day
  await take('pause:5145550000', a, 43200);
  const sec = await h.val(`select round(extract(epoch from until - now()))::int from public.muse_leases where key = 'pause:5145550000'`);
  assert.equal(sec, 43200);
  await take('long', a, 10 ** 7);
  assert.equal(await h.val(`select round(extract(epoch from until - now()))::int from public.muse_leases where key = 'long'`), 86400);
}));

test('errata 6: muse_claim, muse_take, muse_free, muse_request_status are the server\'s only: the app and the public key are refused', () => tx(async (h) => {
  const forms = ['public.muse_claim(uuid, uuid)', 'public.muse_take(text, uuid, integer)', 'public.muse_free(text, uuid)', 'public.muse_request_status(uuid, text, text)',
    // ERRATA 78: the real appointments' rule, the server's own too
    'public.muse_book_key(text, jsonb, jsonb)', 'public.muse_book_seen(uuid)', 'public.muse_book_check(uuid, uuid)', 'public.muse_coming_job(uuid, uuid, uuid, boolean)',
    // ERRATA 84 (b): the lock of a file's number
    'public.muse_number_lock(text)'];
  for (const f of forms) {
    for (const role of ['anon', 'authenticated']) assert.equal(await h.val(`select has_function_privilege($1, $2, 'execute')`, [role, f]), false, `${role} ${f}`);
    assert.equal(await h.val(`select has_function_privilege('service_role', $1, 'execute')`, [f]), true, `service_role ${f}`);
  }
  const owner = await h.person('Hassan Jeha', ['owner']);
  await h.as(owner);
  assert.equal(code(await h.fails(() => h.q(`select public.muse_take('q:x', $1, 60)`, [owner]))), '42501');
  assert.equal(code(await h.fails(() => h.q(`select public.muse_claim($1, $1)`, [owner]))), '42501');
  assert.equal(code(await h.fails(() => h.q(`select public.muse_free('q:x', $1)`, [owner]))), '42501');
  assert.equal(code(await h.fails(() => h.q(`select public.muse_request_status($1, 'faite', 'x')`, [uuid()]))), '42501');
  assert.equal(code(await h.fails(() => h.q(`select public.muse_book_check($1)`, [uuid()]))), '42501');
  assert.equal(code(await h.fails(() => h.q(`select public.muse_book_guard($1, null)`, [uuid()]))), '42501', 'the guard: only through the trigger');
  await h.c.query('reset role');
  await h.c.query('set local role anon');
  assert.equal(code(await h.fails(() => h.q(`select public.muse_take('q:x', $1, 60)`, [owner]))), '42501');
  assert.equal(code(await h.fails(() => h.q(`select public.muse_request_status($1, 'faite', 'x')`, [uuid()]))), '42501');
}));

test('muse_request_status: the developer sets « en cours », « faite » (with its day and a note) or « refusee »; nothing else', () => tx(async (h) => {
  const owner = await h.person('Hassan Jeha', ['owner']);
  const act = await action(h, owner, 'done', { kind: 'request' });
  const id = uuid();
  await h.q(`insert into public.muse_requests (id, staff_id, action_id, title, words) values ($1, $2, $3, 'Bouton Réserver vert', 'le bouton Réserver devrait être vert')`, [id, owner, act]);
  let r = await h.val(`select public.muse_request_status($1, 'en_cours', null)`, [id]);
  assert.deepEqual([r.status, r.done_at, r.dev_notes], ['en_cours', null, null]);
  r = await h.val(`select public.muse_request_status($1, 'faite', 'Fait dans la Partie 32')`, [id]);
  assert.equal(r.status, 'faite');
  assert.equal(r.dev_notes, 'Fait dans la Partie 32');
  assert.ok(r.done_at);
  assert.equal(code(await h.fails(() => h.q(`select public.muse_request_status($1, 'finie', null)`, [id]))), 'bad_args');
  assert.equal(code(await h.fails(() => h.q(`select public.muse_request_status($1, 'faite', null)`, [uuid()]))), 'not_found');
}));

test('muse_is_admin: true for the admin only — not another owner, not a person who is not an owner holding the id, nobody while it is empty', () => tx(async (h) => {
  const hassan = await h.person('Hassan Jeha', ['owner']);
  const ibrahim = await h.person('Ibrahim Proprio', ['owner', 'treasurer']);
  const office = await h.person('Julie Bureau', ['office'], { rights: { settings: true } });
  const asked = async (who) => { await h.as(who); const v = await h.val(`select public.muse_is_admin()`); await h.as(null); return v; };
  assert.equal(await asked(hassan), false, 'nobody is the admin before the release sets it');
  await h.q(`update public.settings set muse = jsonb_set(muse, '{admin_staff}', to_jsonb($1::text)) where id = 1`, [hassan]);
  assert.equal(await asked(hassan), true);
  assert.equal(await asked(ibrahim), false, 'another owner');
  await h.q(`update public.settings set muse = jsonb_set(muse, '{admin_staff}', to_jsonb($1::text)) where id = 1`, [office]);
  assert.equal(await asked(office), false, 'not an owner, even holding the id');
  await h.q(`update public.settings set muse = jsonb_set(muse, '{admin_staff}', to_jsonb($1::text)) where id = 1`, [hassan]);
  await h.q(`update public.staff set active = false where id = $1`, [hassan]);
  assert.equal(await asked(hassan), false, 'blocked: no longer');
  assert.equal(await h.val(`select public.muse_is_admin()`), false, 'the server itself (no person)');
}));

test('health: the admin only; backups with their source; cron and migrations « available: false » where they are absent (this stack)', () => tx(async (h) => {
  const hassan = await h.person('Hassan Jeha', ['owner']);
  const ibrahim = await h.person('Ibrahim Proprio', ['owner']);
  const mech = await h.person('Saleh Mécano', ['mechanic']);
  await h.q(`update public.settings set muse = jsonb_set(muse, '{admin_staff}', to_jsonb($1::text)) where id = 1`, [hassan]);
  await h.q(`insert into public.ops_backup_runs (at, tables, rows, commit, ok, source) values
    (now() - interval '30 hours', 40, 1000, 'abc1234', true, 'schedule'), (now() - interval '1 hour', 40, 1010, 'def5678', true, 'workflow_dispatch')`);
  const fns = ['muse_health_backups', 'muse_health_cron', 'muse_health_recon', 'muse_health_migrations'];
  for (const who of [ibrahim, mech]) {
    await h.as(who);
    for (const f of fns) assert.equal(code(await h.fails(() => h.q(`select public.${f}()`))), 'not_admin', f);
  }
  await h.as(hassan);
  const b = await h.val(`select public.muse_health_backups()`);
  assert.equal(b.available, true);
  assert.deepEqual(b.runs.slice(0, 2).map((r) => [r.source, r.commit, r.tables, Number(r.rows)]), [['workflow_dispatch', 'def5678', 40, 1010], ['schedule', 'abc1234', 40, 1000]]);
  assert.ok(b.runs.length <= 14);
  const hasCron = await h.val(`select to_regclass('cron.job') is not null`);
  const cron = await h.val(`select public.muse_health_cron()`);
  if (!hasCron) assert.deepEqual(cron, { available: false });
  const hasMig = await h.val(`select to_regclass('supabase_migrations.schema_migrations') is not null`);
  const mig = await h.val(`select public.muse_health_migrations()`);
  if (!hasMig) assert.deepEqual(mig, { available: false });
  else assert.ok(mig.migrations.length <= 30);
  const recon = await h.val(`select public.muse_health_recon()`);
  assert.equal(recon.available, true);
  assert.ok(Array.isArray(recon.runs) && Array.isArray(recon.findings));
}));

test('muse_area_point: the median of OUR customers of that city (case, accents, dashes folded) or postal area; under 3 → null; a mechanic counts only the ones he sees', () => tx(async (h) => {
  const owner = await h.person('Hassan Jeha', ['owner']);
  const mech = await h.person('Saleh Mécano', ['mechanic'], { rights: { clients: false } });
  const add = (first, city, postal, lat, lng, by = null) => h.q(`insert into public.customers (first_name, last_name, phone, city, postal_code, lat, lng, created_by)
    values ($1, 'Test', '5145550000', $2, $3, $4, $5, $6)`, [first, city, postal, lat, lng, by]);
  await add('A', 'Laval', 'H7N 1A1', 45.55, -73.75);
  await add('B', 'LAVAL', 'H7N 2B2', 45.60, -73.70);
  await add('C', 'laval ', 'H7P 3C3', 45.58, -73.80, mech);
  await add('D', 'Saint-Léonard', 'H1R 1A1', 45.58, -73.60);
  await add('E', 'St Leonard', 'H1R 2A2', 45.59, -73.59);
  await add('F', 'Laval', null, null, null);                                  // no position: not counted
  await h.q(`update public.customers set deleted_at = now() where first_name = 'B' and city = 'LAVAL'`);
  await add('G', 'Lavál', 'H7N 9Z9', 45.62, -73.72);                         // accents folded
  await add('H', 'Montréal', 'h1r3b3', 45.57, -73.61);
  await h.as(owner);
  assert.deepEqual(await h.val(`select public.muse_area_point('Laval', null)`), { lat: 45.58, lng: -73.75, n: 3 }, 'A, C, G (B deleted, F without a position)');
  assert.equal(await h.val(`select public.muse_area_point(null, 'h7n')`), null, 'H7N: A and G only (B deleted) → under 3');
  assert.equal(await h.val(`select public.muse_area_point('saint-léonard', null)`), null, 'D only (« St Leonard » is another word)');
  assert.deepEqual(await h.val(`select public.muse_area_point('Saint Léonard', 'H1R')`), { lat: 45.58, lng: -73.6, n: 3 }, 'the city OR the postal area: D, E, H');
  assert.equal(await h.val(`select public.muse_area_point(null, 'H7')`), null, 'not a postal area');
  assert.equal(await h.val(`select public.muse_area_point(null, null)`), null);
  // a mechanic without « Clients » sees only the customer he made: under 3 → null
  await h.as(mech);
  assert.equal(await h.val(`select public.muse_area_point('Laval', null)`), null);
}));

test('muse_in_area: the garage\'s area (max_km from « Départ des camions »)', () => tx(async (h) => {
  const owner = await h.person('Hassan Jeha', ['owner']);
  await h.as(owner);
  assert.equal(await h.val(`select public.muse_in_area(45.6066, -73.7124)`), true, 'Laval');
  assert.equal(await h.val(`select public.muse_in_area(45.4042, -71.8929)`), false, 'Sherbrooke');
  assert.equal(await h.val(`select public.muse_in_area(null, null)`), false);
}));

test('an old question pruned: its proposal stays (question_id empty); a request\'s screenshots go with their proposal', () => tx(async (h) => {
  const owner = await h.person('Hassan Jeha', ['owner']);
  const qid = await h.val(`insert into public.muse_questions (staff_id, question, created_at) values ($1, 'déplace Jean à demain', now() - interval '13 months') returning id`, [owner]);
  const act = await action(h, owner, 'done', { question: qid });
  await h.q(`delete from public.muse_questions where created_at < now() - interval '12 months'`);
  assert.deepEqual(await h.one(`select question_id, status from public.muse_actions where id = $1`, [act]), { question_id: null, status: 'done' });
  const shot = await h.val(`insert into public.muse_request_shots (action_id, mime, data) values ($1, 'image/jpeg', 'AAAA') returning id`, [act]);
  assert.equal(code(await h.fails(() => h.q(`insert into public.muse_request_shots (action_id, mime, data) values ($1, 'image/png', 'AAAA')`, [act]))), '23514', 'JPEG only');
  await h.q(`delete from public.muse_actions where id = $1`, [act]);
  assert.equal(await h.val(`select count(*)::int from public.muse_request_shots where id = $1`, [shot]), 0);
}));

// the owner's rule S120 (like vraies-routes.test.mjs): Part 31 goes to live: it sends no DROP, DELETE or TRUNCATE (its foreign
// keys' « on delete » clauses aside), makes its triggers with « create or replace », and applied again (twice) it keeps one of each
test('Part 31 sends no DROP, DELETE or TRUNCATE, and applied again (twice) keeps its three triggers and its functions, one of each (S120)', () => tx(async (h) => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261210000100_muse.sql', import.meta.url), 'utf8');
  assert.match(sql.split('\n')[0], /^-- Part 31 — Muse/);
  const sent = sql.replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ')
    .replace(/'(?:[^']|'')*'/g, "''").replace(/\bon\s+delete\s+(set\s+null|cascade)\b/gi, ' ');
  assert.doesNotMatch(sent, /\b(drop|truncate|delete)\b/i, 'no statement that removes something');
  assert.doesNotMatch(sent, /\bcreate\s+trigger\b/i, 'triggers with « create or replace »');
  assert.equal(sent.match(/\bcreate\s+or\s+replace\s+trigger\b/gi)?.length, 3);
  await h.as(null); await h.c.query('reset role');
  const triggers = () => h.q(`select c.relname as tbl, t.tgname as name, t.tgenabled as on, pg_get_triggerdef(t.oid) as def from pg_trigger t join pg_class c on c.oid = t.tgrelid
    where not t.tgisinternal and c.relnamespace = 'public'::regnamespace and t.tgname in ('activity_via', 'jobs_via', 'settings_muse_guard') order by 1, 2`);
  const forms = () => h.q(`select p.oid::regprocedure::text as sig, coalesce(p.proacl::text, '') acl from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'muse\\_%' order by 1`);
  const cols = () => h.q(`select table_name, column_name from information_schema.columns where table_schema = 'public'
    and ((table_name in ('activity', 'jobs') and column_name in ('via', 'via_ref')) or (table_name = 'settings' and column_name = 'muse') or (table_name = 'ops_backup_runs' and column_name = 'source')) order by 1, 2`);
  const built = await triggers(), sigs = await forms(), c0 = await cols();
  assert.equal(built.length, 3);
  assert.deepEqual(c0.map((c) => `${c.table_name}.${c.column_name}`), ['activity.via', 'activity.via_ref', 'jobs.via', 'ops_backup_runs.source', 'settings.muse']);
  const m0 = await muse(h);
  await h.c.query(sql);
  await h.c.query(sql);
  assert.deepEqual(await triggers(), built, 'the same three triggers');
  assert.deepEqual(await forms(), sigs, 'the same functions, the same rights');
  assert.deepEqual(await cols(), c0);
  assert.deepEqual(await muse(h), m0, 'settings.muse untouched');
}));

test('ERRATA 105: the person\'s job writes and the online booking try their whole work again when PostgreSQL stops them (40P01 / 40001, twice, a short wait); the three row-first triggers ask the block patiently; their rights unchanged; applied again: the same', () => tx(async (h) => {
  const PERSON = ['book_job(uuid,jsonb,jsonb)', 'day_order_save(uuid,date,jsonb,uuid[],jsonb,boolean,jsonb)', 'job_customer(uuid,uuid,uuid,uuid)', 'job_step(uuid,uuid,text,jsonb)',
    'lock_windows(uuid,date)', 'move_job(uuid,uuid,date,text,uuid,integer,boolean)', 'move_job(uuid,uuid,date,text,uuid,integer,boolean,jsonb)', 'set_job_duration(uuid,uuid,integer)',
    'set_stop_order(uuid,uuid,date,text,uuid[])', 'web_book(jsonb)'];
  const ROWFIRST = ['customers_replan_on_position()', 'job_items_machine()', 'jobs_replan_on_position()'];
  await h.as(null); await h.c.query('reset role');
  const state = () => h.q(`select p.oid::regprocedure::text sig, md5(p.prosrc) body, coalesce(p.proacl::text, '') acl, coalesce(array_to_string(p.proconfig, ','), '') conf,
      p.prosrc like '%v_tries_105%' wrapped, p.prosrc ~ 'when deadlock_detected or serialization_failure then' both, p.prosrc ~ 'perform pg_sleep[(]0[.]02 [+] random[(][)] [*] 0[.]08[)]' waits,
      p.prosrc ~ 'if v_tries_105 > 2 then raise; end if' twice
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc like '%v_tries_105%' order by 1`);
  const s0 = await state();
  assert.deepEqual(s0.map((r) => r.sig).sort(), [...PERSON, ...ROWFIRST].sort(), 'exactly these');
  for (const r of s0) {
    assert.equal(r.wrapped && r.twice, true, r.sig);
    if (PERSON.includes(r.sig)) assert.deepEqual([r.both, r.waits, r.conf], [true, true, 'search_path=public'], r.sig);
    else assert.deepEqual([r.both, r.waits, r.conf], [false, false, 'search_path=public'], r.sig);   // ERRATA 108: no stored setting
  }
  // the app may still call what it called, nothing more: the online booking stays the server's
  for (const f of PERSON) assert.equal(await h.val(`select has_function_privilege('authenticated', $1::regprocedure, 'execute')`, ['public.' + f]), f !== 'web_book(jsonb)', f);
  // their own text runs inside, untouched (round 17's « Annuler »: job_locks before the row)
  const step = await h.val(`select prosrc from pg_proc where oid = 'public.job_step(uuid,uuid,text,jsonb)'::regprocedure`);
  assert.ok(step.indexOf('v_tries_105') < step.indexOf('perform public.job_locks(p_job, p_action)'), 'the retry around the function as it was');
  // lock_block: the usual wait, except where garage.patient is on (a write that already holds a row)
  const lb = await h.val(`select prosrc from pg_proc where oid = 'public.lock_block(date,text)'::regprocedure`);
  assert.match(lb, /current_setting\('garage.patient', true\)/);
  // ERRATA 108: each row-first trigger sets it at its start, before its loop; lock_block counts it only inside one of them
  for (const f of ROWFIRST) {
    const b = await h.val(`select prosrc from pg_proc where oid = $1::regprocedure`, ['public.' + f]);
    const on = b.indexOf("perform set_config('garage.patient', 'on', true)");
    assert.ok(on > 0 && on < b.indexOf('  loop\n'), f + ': patient from its start');
  }
  assert.match(lb, /get diagnostics v_ctx = pg_context/);
  assert.match(lb, /jobs_replan_on_position\|customers_replan_on_position\|job_items_machine/);
  // the file never stores a custom setting on a function (live refuses it: 42501)
  const code = readFileSync(new URL('../../supabase/migrations/20261210000100_muse.sql', import.meta.url), 'utf8').replace(/--[^\n]*/g, '');
  assert.doesNotMatch(code, /alter function[^;]*\bset\s+[a-z_]+\.[a-z_]+/i);
  await h.q(`select public.lock_block(current_date, 'am')`);
  await h.q(`select set_config('garage.patient', 'on', true)`);
  await h.q(`select public.lock_block(current_date, 'pm')`);
  const held = await h.val(`select count(*)::int from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted
    and objid in ((hashtext('block:' || current_date::text || ':am'))::bigint & 4294967295, (hashtext('block:' || current_date::text || ':pm'))::bigint & 4294967295)`);
  assert.equal(held, 2, 'both ways take the same block lock');
  // applied again: the same bodies, rights and settings (never wrapped twice)
  const sql = readFileSync(new URL('../../supabase/migrations/20261210000100_muse.sql', import.meta.url), 'utf8');
  await h.c.query(sql);
  assert.deepEqual(await state(), s0, 'applied again: the same');
}));

test('ERRATA 106: the runbook\'s live check of the locks (ops/live/PARTIE31.md, 2 c), read as written, run on this copy: true, true, true, 13 with Part 31; a job_step that takes its row first says false', () => tx(async (h) => {
  const rb = readFileSync(new URL('../../ops/live/PARTIE31.md', import.meta.url), 'utf8');
  const s2 = rb.slice(rb.indexOf('## 2. '), rb.indexOf('## 3. '));
  const blocks = [...s2.matchAll(/```sql\n([\s\S]*?)```/g)].map((m) => m[1]).filter((b) => b.includes('job_step_bloc_d_abord'));
  assert.equal(blocks.length, 1, 'one check');
  const sql = blocks[0].replace(/^\s+/gm, ' ');
  assert.doesNotMatch(sql.replace(/'(?:[^']|'')*'/g, "''"), /\b(insert|update|delete|truncate|drop|alter|create|grant|revoke|do)\b\s/i, 'it only reads');
  await h.as(null); await h.c.query('reset role');
  const now = (await h.q(sql))[0];
  assert.deepEqual([now.job_step_bloc_d_abord, now.job_customer_bloc_d_abord, now.machine_bloc_d_abord, Number(now.refaits_si_interblocage)], [true, true, true, 13]);
  // a job_step that takes the appointment's row before the block (live before Part 31) is said false
  const d = await h.val(`select pg_get_functiondef('public.job_step(uuid,uuid,text,jsonb)'::regprocedure)`);
  await h.q(d.replace("if p_action in ('cancel', 'no_show', 'reopen') then perform public.job_locks(p_job, p_action); end if;", ''));
  assert.equal((await h.q(sql))[0].job_step_bloc_d_abord, false);
}));

test('Part 31 bis (20261210000200_sans_hermes.sql): nothing of Hermes is left — its table, its keys, its brakes', () => tx(async (h) => {
  const sql = readFileSync(new URL('../../supabase/migrations/20261210000200_sans_hermes.sql', import.meta.url), 'utf8');
  assert.match(sql.split('\n')[0], /^-- Part 31 bis — Hermes is gone/);
  assert.equal(await h.val(`select to_regclass('public.hermes_questions')::text`), null);
  // what a live database still holds today, then the migration again
  await h.q(`insert into public.secrets (key, value) values ('hermes_url', 'https://x'), ('hermes_key', 'k'), ('hermes_pair', 'p'), ('ghl_token', 'garde')
    on conflict (key) do update set value = excluded.value`);
  await h.q(`insert into public.rate_limits (key, bucket, n) values ('hermes:abc', 1, 1), ('hermes:pair', 1, 1), ('slots:x', 1, 1)`);
  await h.c.query(sql);
  assert.equal(await h.val(`select count(*)::int from public.secrets where key like 'hermes%'`), 0);
  assert.equal(await h.val(`select count(*)::int from public.secrets where key = 'ghl_token'`), 1, 'the other keys stay');
  assert.equal(await h.val(`select count(*)::int from public.rate_limits where key like 'hermes:%'`), 0);
  assert.equal(await h.val(`select count(*)::int from public.rate_limits where key = 'slots:x'`), 1);
  assert.equal(await h.val(`select to_regclass('public.hermes_questions')::text`), null);
}));

/** Part 31 taken off this copy (inside the test's transaction, always rolled back): the database as live has it today */
const UNDO_31 = `
  drop trigger if exists activity_via on public.activity; drop trigger if exists jobs_via on public.jobs;
  drop trigger if exists settings_muse_guard on public.settings;
  drop table if exists public.muse_request_shots, public.muse_requests, public.muse_actions, public.muse_questions, public.muse_leases, public.muse_areas;
  alter table public.activity drop column if exists via, drop column if exists via_ref;
  alter table public.jobs drop column if exists via;
  alter table public.settings drop column if exists muse;
  alter table public.ops_backup_runs drop column if exists source;
  drop function if exists public.muse_via_ref(), public.activity_via(), public.jobs_via(), public.settings_muse_guard(), public.muse_claim(uuid, uuid),
    public.muse_take(text, uuid, integer), public.muse_free(text, uuid), public.muse_request_status(uuid, text, text), public.muse_is_admin(),
    public.muse_health_backups(), public.muse_health_cron(), public.muse_health_recon(), public.muse_health_migrations(),
    public.muse_area_point(text, text), public.muse_in_area(double precision, double precision), public.muse_book_key(text, jsonb, jsonb),
    public.muse_book_seen(uuid), public.muse_book_check(uuid, uuid), public.muse_book_guard(uuid, uuid), public.muse_coming_job(uuid, uuid, uuid, boolean),
    public.muse_number_lock(text), public.muse_job_guard(uuid, uuid, uuid), public.job_locks(uuid, text);`;

test('the try (ops/live/partie31/essai-partie31.sql) on this copy, Part 31 taken off first and the download replaced by the file: « ESSAI OK : muse », nothing kept; its refusals', () => tx(async (h) => {
  const OPS = new URL('../../ops/live/partie31/', import.meta.url);
  const FILE = new URL('../../supabase/migrations/20261210000100_muse.sql', import.meta.url);
  await h.as(null); await h.c.query('reset role');
  // live's bookkeeping of migrations (absent from this copy): Part 29 there, Part 31 not
  await h.c.query(`create schema if not exists supabase_migrations`);
  await h.c.query(`create table if not exists supabase_migrations.schema_migrations (version text primary key, name text, statements text[])`);
  await h.c.query(`insert into supabase_migrations.schema_migrations (version, name) values ('20261122000200', 'garder_ordre') on conflict do nothing`);
  await h.c.query(`delete from supabase_migrations.schema_migrations where version like '20261210%'`);
  await h.c.query(UNDO_31);
  const tmpl = readFileSync(new URL('essai-partie31.sql', OPS), 'utf8');
  assert.match(tmpl, /set_config\('lock_timeout', '5s', true\)/);
  const local = tmpl.replace(/  select \* into r from extensions\.http_get[\s\S]*?raise exception 'sha différent : %', sha; end if;\n/, "  body := current_setting('essai.body');\n");
  assert.ok(local !== tmpl && !local.includes('http_get'), 'the download replaced');
  await h.c.query(`select set_config('essai.body', $1, true)`, [readFileSync(FILE, 'utf8')]);
  const run = async (name) => {
    await h.c.query(`savepoint ${name}`);
    let msg = null;
    try { await h.c.query(local); } catch (e) { msg = e.message; }
    await h.c.query(`rollback to savepoint ${name}`);
    return msg;
  };
  const msg = await run('e1');
  assert.match(msg ?? '', /^ESSAI OK : muse \(rien n'est gardé\) ; 6 tables fermées à l'app, 3 déclencheurs, Muse éteinte sans admin ni pilote, le pilote passe par « Essai » ; nombres inchangés : \{/, msg);
  assert.equal(await h.val(`select to_regclass('public.muse_actions')::text`), null, 'nothing kept');
  assert.equal(await h.val(`select count(*)::int from information_schema.columns where table_schema = 'public' and table_name = 'settings' and column_name = 'muse'`), 0);
  // its refusals: Part 31 already there; Part 29 missing
  await h.c.query(`insert into supabase_migrations.schema_migrations (version, name) values ('20261210000100', 'muse')`);
  assert.match(await run('e2') ?? '', /^ARRÊT : la Partie 31 \(20261210000100\) est déjà en ligne/);
  await h.c.query(`delete from supabase_migrations.schema_migrations where version in ('20261210000100', '20261122000200')`);
  assert.match(await run('e3') ?? '', /^ARRÊT : la Partie 29 \(20261122000200\) n'est pas en ligne/);
}));

test('the read-only questions before Part 31 (ops/live/partie31/avant.sql): one JSON answer, nothing written', () => tx(async (h) => {
  await h.as(null); await h.c.query('reset role');
  await h.c.query(`create schema if not exists supabase_migrations`);
  await h.c.query(`create table if not exists supabase_migrations.schema_migrations (version text primary key, name text, statements text[])`);
  await h.c.query(`insert into supabase_migrations.schema_migrations (version, name) values ('20261122000200', 'garder_ordre') on conflict do nothing`);
  await h.c.query(`delete from supabase_migrations.schema_migrations where version like '20261210%'`);
  await h.c.query(UNDO_31);
  await h.c.query(`create table public.hermes_questions (id uuid primary key default gen_random_uuid(), question text)`);
  await h.q(`insert into public.hermes_questions (question) values ('Bonjour'), ('Et demain ?')`);
  await h.q(`insert into public.secrets (key, value) values ('hermes_url', 'https://x'), ('hermes_key', 'secret-jamais-montre') on conflict (key) do update set value = excluded.value`);
  const sql = readFileSync(new URL('../../ops/live/partie31/avant.sql', import.meta.url), 'utf8');
  const rows = (await h.c.query(sql)).rows;
  assert.equal(rows.length, 1);
  const a = rows[0].avant;
  assert.equal(a.migrations[0], '20261122000200');
  assert.deepEqual([a.partie29_la, a.partie31_la, a.partie31bis_la], [true, false, false]);
  assert.deepEqual([a.tables_muse, a.colonnes], [[], []]);
  assert.equal(a.questions_hermes, 2);
  assert.deepEqual(a.cles_hermes, ['hermes_key', 'hermes_url']);
  assert.ok(!JSON.stringify(a).includes('secret-jamais-montre'), 'never a key\'s value');
  // after Part 31 and 31 bis: it still reads
  await h.c.query(readFileSync(new URL('../../supabase/migrations/20261210000100_muse.sql', import.meta.url), 'utf8'));
  await h.c.query(readFileSync(new URL('../../supabase/migrations/20261210000200_sans_hermes.sql', import.meta.url), 'utf8'));
  const b = (await h.c.query(sql)).rows[0].avant;
  assert.equal(b.tables_muse.length, 6);
  assert.deepEqual([b.questions_hermes, b.cles_hermes], [null, []]);
}));

test('ERRATA 100: job_locks (the block before the row) is the server\'s own — the app and the public key are refused; job_step asks it before its row for « Annuler », « Client absent », « Remettre à l\'agenda »; job_customer before its guard', () => tx(async (h) => {
  for (const role of ['anon', 'authenticated']) assert.equal(await h.val(`select has_function_privilege($1, 'public.job_locks(uuid, text)', 'execute')`, [role]), false, role);
  const step = await h.val(`select pg_get_functiondef('public.job_step(uuid, uuid, text, jsonb)'::regprocedure)`);
  const at = step.indexOf('perform public.job_locks(p_job, p_action)'), row = step.indexOf('select * into j from public.jobs where id = p_job and deleted_at is null for update');
  assert.ok(at > 0 && row > at, 'job_locks before the row');
  assert.equal(step.split('public.job_locks(').length, 2, 'once');
  const cust = await h.val(`select pg_get_functiondef('public.job_customer(uuid, uuid, uuid, uuid)'::regprocedure)`);
  assert.ok(cust.indexOf(`public.job_locks(p_job, 'customer')`) > 0 && cust.indexOf(`public.job_locks(p_job, 'customer')`) < cust.indexOf('public.muse_job_guard('));
  const owner = await h.person('Hassan Jeha', ['owner']);
  await h.as(owner);
  assert.equal(code(await h.fails(() => h.q(`select public.job_locks($1, 'cancel')`, [uuid()]))), '42501');
}));
