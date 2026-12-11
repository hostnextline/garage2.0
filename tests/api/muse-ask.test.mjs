// Muse's questions end to end on the local copy (contract §15.3 `muse-ask`, §5, §6, §13): real accounts, real sign-in, the
// function `muse` streaming against the FAKE Meta of tests/stack/mocks.mjs (key mk-test; it answers in the shape recorded on
// live on 2026-12-10). Never the real Meta. Everything made here is removed at the end.
// Run alone: `bash tests/stack/mac/api-tests.sh muse-ask` (Linux: node --test tests/api/muse-ask.test.mjs). Owner: E1.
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
let museBefore;

async function adminUser(email, password) {
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: K.service, authorization: `Bearer ${K.service}`, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true }) });
  const d = await r.json();
  assert.ok(d.id, 'user created: ' + JSON.stringify(d));
  made.users.push(d.id);
  return d.id;
}
async function person(fullName, shortName, roles) {
  const email = `muse-${randomUUID().slice(0, 8)}@test.local`;
  const id = await adminUser(email, 'motdepasse-1');
  await q(`insert into public.staff (id, full_name, short_name, roles, email) values ($1, $2, $3, $4, $5)`, [id, fullName, shortName, roles, email]);
  const r = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: K.anon, 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'motdepasse-1' }) });
  const jwt = (await r.json()).access_token;
  assert.ok(jwt);
  return { id, jwt };
}
const headers = (jwt) => ({ apikey: K.anon, authorization: `Bearer ${jwt || K.anon}`, 'content-type': 'application/json' });
/** a plain JSON action */
async function muse(body, jwt) {
  const r = await fetch(`${API}/functions/v1/muse`, { method: 'POST', headers: headers(jwt), body: JSON.stringify(body) });
  const text = await r.text();
  let d; try { d = JSON.parse(text); } catch { d = { raw: text }; }
  return { status: r.status, ...d };
}
/** the SSE events of a question; `onEvent(e)` sees each one as it comes (it may act: « Arrêter ») */
async function ask(body, jwt, onEvent = () => {}) {
  const r = await fetch(`${API}/functions/v1/muse`, { method: 'POST', headers: headers(jwt), body: JSON.stringify({ action: 'ask', base: BASE, lang: 'fr', session: randomUUID(), ...body }) });
  if (!(r.headers.get('content-type') || '').startsWith('text/event-stream')) return { status: r.status, refusal: await r.json(), events: [] };
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const events = [], dec = new TextDecoder(), reader = r.body.getReader();
  let buf = '', pings = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      if (block.startsWith(':')) { pings++; continue; }
      const ev = /^event: (\w+)$/m.exec(block)?.[1], data = /^data: (.*)$/m.exec(block)?.[1];
      const e = { event: ev, data: JSON.parse(data) };
      events.push(e);
      await onEvent(e);
    }
  }
  const text = events.filter((e) => e.event === 'delta').map((e) => e.data.text).join('');
  const done = events.find((e) => e.event === 'done')?.data;
  return { status: r.status, events, text, done, error: events.find((e) => e.event === 'error')?.data, pings };
}
const metaLog = async () => (await (await fetch(`${MOCK}/log`)).json()).filter((l) => l.svc === 'meta');
const clearLog = () => fetch(`${MOCK}/log/clear`, { method: 'POST' });
const control = (qs) => fetch(`${MOCK}/control?${qs}`);
const queue = (turns) => fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ turns }) });
const setMuse = (patch) => q(`update public.settings set muse = muse || $1::jsonb where id = 1`, [JSON.stringify(patch)]);
const row = async (qid) => (await q(`select * from public.muse_questions where id = $1`, [qid]))[0];
const toolNamesOf = (body) => (body.tools || []).map((t) => t.function.name);
/** the cost of a round as cost.ts counts it (micro-dollars) */
const microsOf = (u) => Math.ceil((u.prompt_tokens - u.prompt_tokens_details.cached_tokens) * 1.25 + u.prompt_tokens_details.cached_tokens * 0.15 + u.completion_tokens * 4.25);

let owner, office, meca;
before(async () => {
  museBefore = (await q(`select muse from public.settings where id = 1`))[0].muse;
  await q(`delete from public.rate_limits where key like 'muse:%'`);
  owner = await person('Hassan Jeha', 'Hassan', '{owner}');
  office = await person('Nadia Bureau', 'Nadia', '{office}');
  meca = await person('Adam Méca', 'Adam', '{mechanic}');
  await setMuse({ on: true, roles: { office: true, mechanic: true, treasurer: true }, budget_usd: 100, admin_staff: null });
});
beforeEach(async () => {
  await control('muse=ok&muse_ms=0&muse_retry=1');
  await fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clear: true }) });
  await clearLog();
});
after(async () => {
  await control('muse=ok&muse_ms=0');
  await q(`delete from public.muse_actions where staff_id = any($1)`, [made.users]);
  await q(`delete from public.muse_questions where staff_id = any($1)`, [made.users]);
  await q(`delete from public.muse_leases where key like 'q:%'`);
  await q(`delete from public.rate_limits where key like 'muse:%'`);
  await q(`update public.settings set muse = $1::jsonb where id = 1`, [JSON.stringify(museBefore)]);
  await q(`delete from public.incoming_texts where id in (select id from public.incoming_texts where phone like '+1514555%')`);
  await q(`delete from public.jobs where customer_id = any($1)`, [made.customers]);
  await q(`delete from public.vehicles where customer_id = any($1)`, [made.customers]);
  await q(`delete from public.customers where id = any($1)`, [made.customers]);
  await q(`delete from public.trucks where id = any($1)`, [made.trucks]);
  await q(`delete from public.activity where actor = any($1)`, [made.users]);
  await q(`delete from public.staff where id = any($1)`, [made.users]);
  await q(`delete from auth.users where id = any($1)`, [made.users]);
  await db.end();
});

test('signed out: 401 and nothing at Meta; Muse off: muse_off; a role switched off: muse_role_off (the owner still asks)', async () => {
  let r = await ask({ question: 'Bonjour' }, null);
  assert.equal(r.status, 401); assert.equal(r.refusal.code, 'signin');
  await setMuse({ on: false });
  r = await ask({ question: 'Bonjour' }, owner.jwt);
  assert.equal(r.status, 503); assert.equal(r.refusal.code, 'muse_off');
  await setMuse({ on: true, roles: { office: true, mechanic: false, treasurer: true } });
  r = await ask({ question: 'Bonjour' }, meca.jwt);
  assert.equal(r.status, 403); assert.equal(r.refusal.code, 'muse_role_off');
  r = await ask({ question: 'Bonjour' }, owner.jwt);
  assert.equal(r.status, 200);
  await setMuse({ roles: { office: true, mechanic: true, treasurer: true } });
  assert.equal((await metaLog()).length, 1, 'only the owner’s question reached Meta');
});

test('the body: an empty question, a question too long, 4 photos, a photo of the wrong type, a photo too heavy — refused before Meta', async () => {
  const code = async (b) => { const r = await ask(b, owner.jwt); return [r.status, r.refusal?.code]; };
  assert.deepEqual(await code({ question: '   ' }), [400, 'empty']);
  assert.deepEqual(await code({ question: 'x'.repeat(4001) }), [400, 'too_long']);
  const jpeg = 'data:image/jpeg;base64,' + Buffer.from('jpeg').toString('base64');
  assert.deepEqual(await code({ question: 'q', photos: [jpeg, jpeg, jpeg, jpeg] }), [400, 'photos_many']);
  assert.deepEqual(await code({ question: 'q', photos: ['data:image/png;base64,AAAA'] }), [400, 'photo_type']);
  assert.deepEqual(await code({ question: 'q', photos: ['data:image/jpeg;base64,' + 'A'.repeat(2_200_000)] }), [413, 'photo_too_big']);
  assert.equal((await metaLog()).length, 0);
});

test('a question streams: start, the status line, the words in order, done with the usage (owner); the row keeps tokens and cost', async () => {
  const words = 'Voici trois conseils pour les freins : vérifie les plaquettes, le liquide, et écoute les bruits.';
  await queue([{ text: words, usage: { prompt: 1200, cached: 400, completion: 300, reasoning: 120 } }]);
  const r = await ask({ question: 'Des conseils pour les freins ?' }, owner.jwt);
  assert.equal(r.status, 200);
  assert.deepEqual(r.events.slice(0, 2).map((e) => e.event), ['start', 'status']);
  assert.equal(r.events.at(-1).event, 'done');
  assert.ok(r.events.filter((e) => e.event === 'delta').length > 3, 'the words come in pieces');
  assert.equal(r.text, words);
  const qid = r.events[0].data.qid;
  assert.equal(r.done.qid, qid); assert.equal(r.done.finish, 'stop');
  const micros = microsOf({ prompt_tokens: 1200, completion_tokens: 300, prompt_tokens_details: { cached_tokens: 400 } });
  assert.deepEqual(r.done.usage, { in: 1200, cached: 400, out: 300, usd: Math.round(micros / 100) / 10000 });
  const kept = await row(qid);
  assert.equal(kept.answer, words); assert.equal(kept.finish, 'stop'); assert.equal(kept.question, 'Des conseils pour les freins ?');
  assert.deepEqual([kept.tokens_in, kept.tokens_cached, kept.tokens_out, kept.tokens_reasoning, kept.cost_micros], [1200, 400, 300, 120, micros]);
  assert.equal(kept.model, 'muse-spark-1.3'); assert.ok(kept.ended_at);
  // a mechanic gets the same answer, never the usage
  const m = await ask({ question: 'Et pour l’huile ?' }, meca.jwt);
  assert.equal(m.done.finish, 'stop'); assert.equal(m.done.usage, undefined);
});

test('what Meta receives: the model, store false, the rules first, then the date and the person, the question last; never temperature nor tool_choice; the person hashed', async () => {
  await ask({ question: 'Quels rendez-vous demain ?' }, office.jwt);
  const [sent] = await metaLog();
  const b = sent.body;
  assert.equal(sent.auth, 'Bearer mk-test');
  assert.equal(b.model, 'muse-spark-1.3'); assert.equal(b.store, false); assert.equal(b.stream, true);
  assert.deepEqual(b.stream_options, { include_usage: true });
  assert.equal(b.reasoning_effort, 'medium'); assert.equal(b.max_completion_tokens, 8000); assert.equal(b.prompt_cache_key, 'his-muse-v2');
  for (const k of ['temperature', 'top_p', 'tool_choice', 'n', 'stop', 'logprobs']) assert.ok(!(k in b), k);
  assert.match(b.safety_identifier, /^[0-9a-f]{32}$/);
  assert.ok(!b.safety_identifier.includes(office.id.replace(/-/g, '').slice(0, 12)));
  assert.deepEqual(b.messages.map((m) => m.role), ['developer', 'developer', 'user']);
  assert.match(b.messages[0].content, /^You are Muse/);
  assert.ok(!/20\d\d-\d\d-\d\d/.test(b.messages[0].content), 'the rules hold no date (the cached prefix)');
  assert.match(b.messages[1].content, /Now: .*\d{4}-\d\d-\d\d/);
  assert.match(b.messages[1].content, /Person: Nadia Bureau \(« Nadia »\); role: bureau/);
  assert.equal(b.messages[2].content, 'Quels rendez-vous demain ?');
  assert.ok(b.tools.length <= 16);
  for (const n of ['agenda', 'job', 'open_screen', 'more_tools']) assert.ok(toolNamesOf(b).includes(n), n);
  // « Réfléchir plus »
  await setMuse({ effort: 'high' });
  await clearLog();
  await ask({ question: 'Et après-demain ?' }, office.jwt);
  assert.equal((await metaLog())[0].body.reasoning_effort, 'high');
  await setMuse({ effort: 'medium' });
});

test('a photo goes as an image part after the words; the row counts it', async () => {
  const jpeg = 'data:image/jpeg;base64,' + Buffer.from('a small jpeg').toString('base64');
  const r = await ask({ question: 'C’est quoi cette fuite ?', photos: [jpeg] }, meca.jwt);
  assert.equal(r.done.finish, 'stop');
  const user = (await metaLog())[0].body.messages.at(-1);
  assert.deepEqual(user.content, [{ type: 'text', text: 'C’est quoi cette fuite ?' }, { type: 'image_url', image_url: { url: jpeg } }]);
  assert.equal((await row(r.done.qid)).photos, 1);
});

test('Meta’s refusals in the person’s words: the key (the owner is told what to do), billing, 429 / 503 after one wait, 500 after one retry', async () => {
  await control('muse=key');
  let r = await ask({ question: 'a' }, meca.jwt);
  assert.equal(r.error.code, 'muse_key'); assert.match(r.error.error, /Le propriétaire est averti/); assert.equal(r.done.finish, 'error');
  r = await ask({ question: 'a' }, owner.jwt);
  assert.match(r.error.error, /MUSE_KEY/);
  assert.equal((await row(r.done.qid)).error, 'muse_key');
  await control('muse=billing');
  r = await ask({ question: 'a' }, owner.jwt);
  assert.equal(r.error.code, 'muse_billing'); assert.match(r.error.error, /dev\.meta\.ai/);
  await control('muse=ok');
  // one 429 with Retry-After 1: waited, then answered
  await clearLog();
  await queue([{ mode: 'busy', retry_after: 1 }, { text: 'Me voilà.' }]);
  r = await ask({ question: 'a' }, owner.jwt);
  assert.equal(r.text, 'Me voilà.'); assert.equal((await metaLog()).length, 2);
  // one 503 with Retry-After 1: the same
  await clearLog();
  await queue([{ mode: 'down', retry_after: 1 }, { text: 'Revenu.' }]);
  r = await ask({ question: 'a' }, owner.jwt);
  assert.equal(r.text, 'Revenu.'); assert.equal((await metaLog()).length, 2);
  // busy all along: `busy` with the wait
  await control('muse=busy&muse_retry=1');
  r = await ask({ question: 'a' }, owner.jwt);
  assert.equal(r.error.code, 'busy'); assert.ok(r.error.retry_after >= 1);
  // a 500: tried once more after 1 s
  await control('muse=ok');
  await clearLog();
  await queue([{ mode: 'server' }, { text: 'Rebonjour.' }]);
  r = await ask({ question: 'a' }, owner.jwt);
  assert.equal(r.text, 'Rebonjour.'); assert.equal((await metaLog()).length, 2);
  await control('muse=server');
  await clearLog();
  r = await ask({ question: 'a' }, owner.jwt);
  assert.equal(r.error.code, 'muse_down'); assert.equal((await metaLog()).length, 2, 'once more, never more');
});

test('ERRATA 24: Meta\'s burst limit (a 429 WITHOUT Retry-After, « Your traffic to this model increased too quickly »): waited once 2–4 s, then the answer; twice → busy', async () => {
  await control('muse=ok');
  await clearLog();
  await queue([{ mode: 'burst' }, { text: 'Après la pause.' }]);
  let r = await ask({ question: 'a' }, owner.jwt);
  assert.equal(r.text, 'Après la pause.');
  const m = await metaLog();
  assert.equal(m.length, 2);
  const waited = m[1].at - m[0].at;
  console.log('MUSE-ASK ERRATA24 burst waited', waited, 'ms');
  assert.ok(waited >= 2000 && waited <= 4600, `waited ${waited} ms (2 to 4 s, and the way there)`);
  // the burst all along: one wait, then `busy` (never a third request)
  await clearLog();
  await control('muse=burst');
  r = await ask({ question: 'a' }, owner.jwt);
  assert.equal(r.error.code, 'busy');
  assert.equal((await metaLog()).length, 2);
  await control('muse=ok');
});

test('a stream cut in its middle, an error line, no finish, a legacy finish: `cut`, the words that came are kept', async () => {
  for (const mode of ['midstream', 'error_line', 'nofinish', 'legacy']) {
    await control(`muse=${mode}`);
    await queue([{ text: 'Une réponse assez longue pour être coupée en deux morceaux au moins, voilà.' }]);
    const r = await ask({ question: 'a' }, owner.jwt);
    assert.equal(r.done.finish, 'cut', mode);
    if (mode !== 'legacy' && mode !== 'nofinish') assert.ok(r.text.length > 0, mode + ': words kept');
    assert.equal((await row(r.done.qid)).finish, 'cut');
  }
  await control('muse=filter');
  const f = await ask({ question: 'a' }, owner.jwt);
  assert.equal(f.done.finish, 'filter');
});

test('« Arrêter »: {action:"stop"} mid-answer → the fake sees its request aborted, the row `stopped` with the words so far', async () => {
  await control('muse_ms=250');
  await queue([{ text: 'Mot '.repeat(60) }]);
  let qid = null, stopped = null;
  const r = await ask({ question: 'Une longue réponse' }, meca.jwt, async (e) => {
    if (e.event === 'start') qid = e.data.qid;
    if (e.event === 'delta' && !stopped) {
      stopped = await muse({ action: 'stop', qid }, meca.jwt);
      assert.equal((await muse({ action: 'stop', qid }, owner.jwt)).code, 'not_yours', 'only the person stops their own question');
    }
  });
  assert.equal(stopped.ok, true);
  assert.equal(r.done.finish, 'stopped');
  const kept = await row(qid);
  assert.equal(kept.finish, 'stopped'); assert.ok(kept.stop_at);
  assert.ok(kept.answer && kept.answer.length < 'Mot '.repeat(60).length, 'the words so far');
  await new Promise((ok) => setTimeout(ok, 300));
  assert.equal((await metaLog())[0].aborted, true, 'the request to Meta was closed');
  assert.equal((await muse({ action: 'stop', qid: randomUUID() }, meca.jwt)).code, 'not_found');
});

test('the stream says it is alive: `: ping` every 10 s while Meta is silent (it thinks before its first word)', async () => {
  await control('muse=slow_first&muse_first_ms=10500');
  const r = await ask({ question: 'Une question longue à réfléchir' }, owner.jwt);
  await control('muse=ok&muse_first_ms=8000');
  assert.ok(r.pings >= 1, 'a ping came');
  assert.equal(r.done.finish, 'stop');
});

test('one question at a time per person: a second ask meanwhile → busy_other; once the first ends, ok; another person is not held', async () => {
  await control('muse_ms=150');
  const first = ask({ question: 'Première' }, office.jwt);
  await new Promise((ok) => setTimeout(ok, 400));
  const second = await ask({ question: 'Deuxième' }, office.jwt);
  assert.equal(second.status, 409); assert.equal(second.refusal.code, 'busy_other');
  const other = await ask({ question: 'Moi aussi' }, meca.jwt);
  assert.equal(other.done.finish, 'stop', 'another person is not held');
  assert.equal((await first).done.finish, 'stop');
  await control('muse_ms=0');
  assert.equal((await ask({ question: 'Troisième' }, office.jwt)).done.finish, 'stop');
});

test('the brakes: a person’s 30 an hour (the owner still asks), the garage’s 200 an hour', async () => {
  const bucket = (await q(`select floor(extract(epoch from now()) / 3600)::bigint b`))[0].b;
  await q(`insert into public.rate_limits (key, bucket, n) values ($1, $2, 30) on conflict (key, bucket) do update set n = 30`, [`muse:q:${meca.id}`, bucket]);
  let r = await ask({ question: 'a' }, meca.jwt);
  assert.equal(r.status, 429); assert.equal(r.refusal.code, 'busy'); assert.match(r.refusal.error, /Réessaie vers \d+ h \d\d/); assert.ok(r.refusal.retry_after > 0);
  assert.equal((await ask({ question: 'a' }, owner.jwt)).done.finish, 'stop', 'the owner still can');
  await q(`insert into public.rate_limits (key, bucket, n) values ('muse:all', $1, 200) on conflict (key, bucket) do update set n = 200`, [bucket]);
  r = await ask({ question: 'a' }, owner.jwt);
  assert.equal(r.refusal.code, 'busy'); assert.match(r.refusal.error, /Muse a reçu beaucoup de questions/);
  assert.equal(r.refusal.retry_after, undefined, 'the garage’s brake has no wait: the panel says « un peu plus tard »');
  await q(`delete from public.rate_limits where key like 'muse:%'`);
});

test('the month’s budget: reached → muse_budget 402 (the owner’s words say where to raise it); over 80 % → the owner is warned at the end', async () => {
  const fill = randomUUID();
  await q(`insert into public.muse_questions (id, staff_id, question, finish, cost_micros) values ($1, $2, 'budget', 'stop', 850000)`, [fill, owner.id]);
  await setMuse({ budget_usd: 1 });
  let r = await ask({ question: 'a' }, owner.jwt);
  assert.equal(r.done.finish, 'stop');
  assert.ok(r.done.budget && r.done.budget.budget_usd === 1 && r.done.budget.spent_usd >= 0.85, 'warned past 80 %');
  await q(`update public.muse_questions set cost_micros = 1000000 where id = $1`, [fill]);
  r = await ask({ question: 'a' }, meca.jwt);
  assert.equal(r.status, 402); assert.equal(r.refusal.code, 'muse_budget'); assert.match(r.refusal.error, /Il revient le 1er/);
  r = await ask({ question: 'a' }, owner.jwt);
  assert.match(r.refusal.error, /Réglages → Muse/);
  await setMuse({ budget_usd: 100 });
  await q(`delete from public.muse_questions where id = $1`, [fill]);
});

test('the history: the same conversation’s questions and answers go again, never a tool result; another conversation’s never', async () => {
  const session = randomUUID();
  await queue([{ text: 'Je regarde.', tools: [{ name: 'open_screen', arguments: { screen: 'today' } }] }, { text: 'C’est ouvert.' }]);
  const one = await ask({ session, question: 'Ouvre aujourd’hui' }, owner.jwt);
  assert.ok(one.events.some((e) => e.event === 'open' && e.data.href === '#/'), 'the screen opened');
  await clearLog();
  await ask({ session, question: 'Merci, et ensuite ?' }, owner.jwt);
  const m = (await metaLog())[0].body.messages;
  assert.deepEqual(m.slice(2).map((x) => x.role), ['user', 'assistant', 'user']);
  assert.equal(m[2].content, 'Ouvre aujourd’hui');
  assert.match(m[3].content, /C’est ouvert\./);
  assert.ok(!m.some((x) => x.role === 'tool'), 'no tool result replayed');
  await clearLog();
  await ask({ question: 'Autre conversation' }, owner.jwt);
  assert.equal((await metaLog())[0].body.messages.length, 3);
});

test('the tool loop: a call runs as the person, its result goes back as a `tool` message; a tool not offered → not_allowed; bad arguments → bad_args', async () => {
  await queue([
    { tools: [{ name: 'open_screen', arguments: { screen: 'dashboard' } }, { name: 'money', arguments: { month: '2026-12' } }, { name: 'open_screen', arguments: '{oops' }] },
    { text: 'Fini.' }
  ]);
  const r = await ask({ question: 'combien on a fait ce mois' }, meca.jwt);
  assert.equal(r.text, 'Fini.');
  assert.ok(r.events.some((e) => e.event === 'status' && e.data.step === 'tool' && e.data.tool === 'open_screen'));
  const [first, second] = await metaLog();
  assert.ok(!toolNamesOf(first.body).includes('money'), 'a mechanic is never offered the money');
  const results = second.body.messages.filter((x) => x.role === 'tool').map((x) => JSON.parse(x.content));
  assert.equal(results.length, 3);
  assert.equal(results[0].code, 'not_allowed', 'the dashboard screen is not his');
  assert.equal(results[1].code, 'not_allowed', 'a tool not offered, called anyway');
  assert.equal(results[2].code, 'bad_args');
  const kept = await row(r.done.qid);
  assert.deepEqual(kept.tools.map((t) => [t.name, t.ok]), [['open_screen', false], ['money', false], ['open_screen', false]]);
  assert.ok(kept.tools.every((t) => Object.keys(t).sort().join() === 'ms,name,ok'), 'never the data');
});

test('the packs: the screen and the words bring theirs (≤ 16 tools); `more_tools` adds one for the next round; the admin pack is the admin’s alone', async () => {
  await ask({ question: 'Ma journée', where: { path: '#/agenda/2026-12-15' } }, owner.jwt);
  let [sent] = await metaLog();
  assert.ok(toolNamesOf(sent.body).includes('day_plan'), 'the agenda brings the day');
  assert.ok(sent.body.tools.length <= 16);
  // a money question brings `argent`; a job's screen brings `changer`; a mechanic never gets the garage's money
  await clearLog();
  await ask({ question: 'Qui me doit de l’argent ?' }, owner.jwt);
  assert.ok(toolNamesOf((await metaLog())[0].body).includes('invoices'), 'argent');
  await clearLog();
  await ask({ question: 'Déplace-le à vendredi', where: { path: '#/job/' + randomUUID() } }, owner.jwt);
  [sent] = await metaLog();
  assert.ok(toolNamesOf(sent.body).includes('propose_move'), 'changer');
  assert.ok(sent.body.tools.length <= 16);
  // the words before the screen: from the agenda (the day's pack) a move still gets the moves
  await clearLog();
  await ask({ question: 'Déplace Jean à demain 15 h', where: { path: '#/agenda/2026-12-15' } }, owner.jwt);
  [sent] = await metaLog();
  assert.ok(toolNamesOf(sent.body).includes('propose_move'), 'changer from the agenda');
  assert.ok(sent.body.tools.length <= 16);
  await clearLog();
  await ask({ question: 'Qui me doit de l’argent ?' }, meca.jwt);
  for (const n of ['invoices', 'money', 'treasury', 'coffre']) assert.ok(!toolNamesOf((await metaLog())[0].body).includes(n), n);
  await clearLog();
  await queue([{ tools: [{ name: 'more_tools', arguments: { pack: 'jour' } }] }, { text: 'ok' }]);
  await ask({ question: 'Bonjour' }, owner.jwt);
  const [a, b] = await metaLog();
  assert.ok(!toolNamesOf(a.body).includes('day_plan'));
  assert.ok(toolNamesOf(b.body).includes('day_plan'), 'offered from the next round');
  assert.deepEqual(JSON.parse(b.body.messages.at(-1).content).added.includes('day_plan'), true);
  // the admin: settings.muse.admin_staff, set only by SQL (§16 step 5)
  await clearLog();
  await ask({ question: 'est-ce que la sauvegarde a roulé ?' }, owner.jwt);
  assert.ok(!toolNamesOf((await metaLog())[0].body).includes('health'), 'not the admin yet');
  await q(`update public.settings set muse = jsonb_set(muse, '{admin_staff}', to_jsonb($1::text)) where id = 1`, [owner.id]);
  await clearLog();
  const adm = await ask({ question: 'est-ce que la sauvegarde a roulé ?' }, owner.jwt);
  assert.ok(toolNamesOf((await metaLog())[0].body).includes('health'), 'the admin pack');
  assert.equal((await row(adm.done.qid)).private, true, 'his back-office question is private');
  await setMuse({ admin_staff: null });
});

test('« where » is read as the person: names only (never a number or a street), an id they may not read dropped, a text « numéro sans fiche »', async () => {
  const [c] = await q(`insert into public.customers (first_name, last_name, phone, address, city, postal_code) values ('Julie', 'Tremblay', '514 555-0177', '1234 rue Sherbrooke Est', 'Montréal', 'H2L 1M2') returning id`);
  made.customers.push(c.id);
  const [t] = await q(`insert into public.incoming_texts (phone, name, body) values ('+15145550188', 'Inconnu', 'Bonjour') returning id`);
  await q(`update public.staff set prefs = coalesce(prefs, '{}'::jsonb) || '{"texts": true}' where id = $1`, [owner.id]);
  await ask({ question: 'C’est qui ?', where: { path: '#/customer/' + c.id, customer_id: c.id, text_id: t.id } }, owner.jwt);
  const ctxLine = (await metaLog())[0].body.messages[1].content;
  assert.match(ctxLine, /Julie T\. \(customer_id /);
  assert.match(ctxLine, /texto de un numéro sans fiche, reçu à/);
  assert.ok(!/555|Sherbrooke|H2L|0177|0188/.test(ctxLine), 'no number, street or postal code: ' + ctxLine);
  // a file a colleague made from a chat booking with a new file (errata 9): read through the « who wrote it » look-up
  const [c2] = await q(`insert into public.customers (first_name, last_name, created_by) values ('Paul', 'Lavoie', $1) returning id`, [office.id]);
  made.customers.push(c2.id);
  await q(`insert into public.muse_actions (id, staff_id, kind, args, target, status) values ($1, $2, 'chat_booking', '{}', $3, 'done')`,
    [randomUUID(), office.id, JSON.stringify({ customer_id: c2.id, new_customer: true })]);
  await clearLog();
  const chat = await ask({ question: 'C’est qui ?', where: { path: '#/customer/' + c2.id, customer_id: c2.id } }, owner.jwt);
  assert.equal(chat.done.finish, 'stop');
  assert.match((await metaLog())[0].body.messages[1].content, /Paul L\. \(customer_id /);
  // a mechanic without « Clients » may not read that customer (no job of his): dropped, and the text too
  const samir = await person('Samir Méca', 'Samir', '{mechanic}');
  await q(`update public.staff set rights = '{"clients": false}'::jsonb where id = $1`, [samir.id]);
  await clearLog();
  await ask({ question: 'C’est qui ?', where: { path: '#/customer/x', customer_id: c.id, text_id: t.id } }, samir.jwt);
  const mLine = (await metaLog())[0].body.messages[1].content;
  assert.ok(!mLine.includes('Julie') && !mLine.includes('customer_id') && !mLine.includes('texto'), mLine);
});

test('stream:false answers the same in one JSON', async () => {
  await queue([{ text: 'Tout d’un coup.' }]);
  const r = await muse({ action: 'ask', stream: false, question: 'a', session: randomUUID(), base: BASE, lang: 'fr' }, owner.jwt);
  assert.equal(r.status, 200);
  assert.deepEqual([r.ok, r.text, r.finish, Array.isArray(r.cards)], [true, 'Tout d’un coup.', 'stop', true]);
  assert.match(r.qid, /^[0-9a-f-]{36}$/); assert.ok(r.usage);
  await control('muse=key');
  const k = await muse({ action: 'ask', stream: false, question: 'a', session: randomUUID(), base: BASE, lang: 'fr' }, meca.jwt);
  assert.equal(k.status, 502); assert.equal(k.code, 'muse_key');
});

test('thread: the person’s own conversation (a running row left over 3 minutes reads `cut`); log, actions, usage: the owner only, the admin’s private rows his alone', async () => {
  const session = randomUUID();
  await ask({ session, question: 'Un' }, office.jwt);
  await ask({ session, question: 'Deux' }, office.jwt);
  const left = randomUUID();
  await q(`insert into public.muse_questions (id, staff_id, session, question, created_at) values ($1, $2, $3, 'Trois', now() - interval '4 minutes')`, [left, office.id, session]);
  let r = await muse({ action: 'thread', session }, office.jwt);
  assert.deepEqual(r.turns.map((t) => [t.question, t.finish]), [['Trois', 'cut'], ['Un', 'stop'], ['Deux', 'stop']], 'oldest first');
  assert.equal(r.turns.find((t) => t.question === 'Un').answer, 'Réponse à : Un');
  assert.equal((await muse({ action: 'thread', session }, meca.jwt)).turns.length, 0, 'never another person’s');
  // the owner's reads
  for (const action of ['log', 'actions', 'usage']) assert.equal((await muse({ action }, office.jwt)).code, 'owner_only', action);
  r = await muse({ action: 'log', staff_id: office.id }, owner.jwt);
  assert.ok(r.questions.length >= 3 && r.questions.every((x) => x.staff_id === office.id && x.staff_name === 'Nadia'));
  assert.equal(r.questions.find((x) => x.question === 'Trois').finish, 'cut');
  // a private question (the admin's back office) is shown to him alone
  const priv = randomUUID();
  await q(`insert into public.muse_questions (id, staff_id, question, finish, private) values ($1, $2, 'réglages privés', 'stop', true)`, [priv, owner.id]);
  const other = await person('Ibrahim Proprio', 'Ibrahim', '{owner,treasurer}');
  assert.ok(!(await muse({ action: 'log' }, other.jwt)).questions.some((x) => x.id === priv), 'another owner never sees it');
  await q(`update public.settings set muse = jsonb_set(muse, '{admin_staff}', to_jsonb($1::text)) where id = 1`, [owner.id]);
  assert.ok((await muse({ action: 'log' }, owner.jwt)).questions.some((x) => x.id === priv), 'the admin does');
  await setMuse({ admin_staff: null });
  r = await muse({ action: 'usage' }, owner.jwt);
  assert.equal(r.ok, true); assert.equal(r.budget_usd, 100); assert.match(r.month, /^\d{4}-\d\d$/);
  assert.ok(r.spent_usd > 0 && r.by_person.some((p) => p.staff_id === office.id && p.name === 'Nadia' && p.usd > 0));
  r = await muse({ action: 'actions' }, owner.jwt);
  assert.equal(r.ok, true); assert.ok(Array.isArray(r.actions));
});

test('the daily prune: questions over 12 months go, their actions stay (question_id null)', async () => {
  const old = randomUUID(), act = randomUUID();
  await q(`insert into public.muse_questions (id, staff_id, question, finish, created_at) values ($1, $2, 'vieille', 'stop', now() - interval '13 months')`, [old, owner.id]);
  await q(`insert into public.muse_actions (id, question_id, staff_id, kind, args, status) values ($1, $2, $3, 'note', '{}', 'cancelled')`, [act, old, owner.id]);
  await q(`delete from public.rate_limits where key = 'muse:prune'`);
  await ask({ question: 'a' }, owner.jwt);
  await new Promise((ok) => setTimeout(ok, 500));
  assert.equal((await q(`select count(*)::int n from public.muse_questions where id = $1`, [old]))[0].n, 0);
  assert.equal((await q(`select question_id from public.muse_actions where id = $1`, [act]))[0].question_id, null);
});
