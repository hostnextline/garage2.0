// review-app F2 and F4 (2026-12-10), kept as the rules' tests. Hassan's own words (and the panel's starter « Trouve-moi
// une place jeudi pour un changement d'huile à Laval »): a place in an AREA with no customer named. The moments come (no
// minutes); a tap gives the booking card, which asks « Pour qui ? » (a file of ours, or the « Nouveau client » fields):
// « Réserver » with nobody is refused and the card stays; a file picked brings his only car and his address. And a
// customer with ONE car on file: the booking from a tapped moment carries it, as the booking screen does.
// Run alone: `bash tests/stack/mac/api-tests.sh tests/api/review-app-muse.test.mjs`. Everything made is removed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import pg from '../stack/node_modules/pg/lib/index.js';

const K = JSON.parse(readFileSync(new URL('../stack/keys.json', import.meta.url)));
const API = 'http://127.0.0.1:54331', MOCK = 'http://127.0.0.1:8021', BASE = 'http://127.0.0.1:4173/';
const db = new pg.Pool({ host: '127.0.0.1', port: 54332, user: 'postgres', database: 'postgres', max: 3 });
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const made = { users: [], customers: [], trucks: [], services: [] };
let snap, owner, truck1, service;

async function person(fullName, shortName, roles) {
  const email = `review-app-${randomUUID().slice(0, 8)}@test.local`;
  const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: K.service, authorization: `Bearer ${K.service}`, 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'motdepasse-1', email_confirm: true }) });
  const id = (await r.json()).id;
  made.users.push(id);
  await q(`insert into public.staff (id, full_name, short_name, roles, email) values ($1, $2, $3, $4, $5)`, [id, fullName, shortName, roles, email]);
  const t = await fetch(`${API}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: K.anon, 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'motdepasse-1' }) });
  return { id, jwt: (await t.json()).access_token };
}
const headers = (jwt) => ({ apikey: K.anon, authorization: `Bearer ${jwt}`, 'content-type': 'application/json' });
async function muse(body, jwt) {
  const r = await fetch(`${API}/functions/v1/muse`, { method: 'POST', headers: headers(jwt), body: JSON.stringify(body) });
  const text = await r.text();
  let d; try { d = JSON.parse(text); } catch { d = { raw: text }; }
  return { ...d, http: r.status };
}
async function ask(question, jwt) {
  const r = await fetch(`${API}/functions/v1/muse`, { method: 'POST', headers: headers(jwt),
    body: JSON.stringify({ action: 'ask', base: BASE, lang: 'fr', session: randomUUID(), question }) });
  const text = await r.text();
  const events = text.split('\n\n').filter((b) => b.startsWith('event:')).map((b) => ({ event: /^event: (\w+)$/m.exec(b)[1], data: JSON.parse(/^data: (.*)$/m.exec(b)[1]) }));
  return { cards: events.filter((e) => e.event === 'card').map((e) => e.data.card) };
}
const queue = (turns) => fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ turns }) });

before(async () => {
  [snap] = await q(`select muse, booking from public.settings where id = 1`);
  await q(`delete from public.rate_limits where key like 'muse:%'`);
  owner = await person('Hassan Revue', 'HassanR', '{owner}');
  await q(`update public.settings set muse = muse || $1::jsonb where id = 1`, [JSON.stringify({ on: true, roles: { office: true, mechanic: true, treasurer: true }, budget_usd: 100 })]);
  truck1 = randomUUID(); made.trucks.push(truck1);
  await q(`insert into public.trucks (id, name, active) values ($1, 'Camion Revue', true)`, [truck1]);
  for (let dow = 0; dow < 7; dow++) await q(`insert into public.truck_week (truck_id, dow, ranges) values ($1, $2, '[[480,1200]]') on conflict do nothing`, [truck1, dow]);
  service = randomUUID(); made.services.push(service);
  await q(`insert into public.services (id, name_fr, name_en, category, price_cents, duration_min, taxable, active, sort)
    values ($1, 'Vidange Revue', 'Review oil change', 'entretien', 8999, 30, true, true, 998)`, [service]);
  // three of our customers in Laval: the area's point is their median (no Photon)
  for (const [i, ll] of [[45.60, -73.72], [45.61, -73.70], [45.58, -73.75]].entries()) {
    const id = randomUUID(); made.customers.push(id);
    await q(`insert into public.customers (id, first_name, last_name, phone, lang, city, lat, lng, created_by) values ($1, $2, 'Revue', null, 'fr', 'Laval', $3, $4, $5)`, [id, `Laval${i}`, ll[0], ll[1], owner.id]);
  }
  await fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clear: true }) });
  await q(`delete from public.muse_leases where key like 'q:%'`);
});
after(async () => {
  const jobs = (await q(`select id from public.jobs where created_by = any($1)`, [made.users])).map((r) => r.id);
  for (const [sql, args] of [
    [`delete from public.muse_actions where staff_id = any($1)`, [made.users]],
    [`delete from public.muse_questions where staff_id = any($1)`, [made.users]],
    [`delete from public.muse_leases where key like 'q:%'`, []],
    [`delete from public.rate_limits where key like 'muse:%'`, []],
    [`delete from public.messages where job_id = any($1)`, [jobs]],
    [`delete from public.public_links where job_id = any($1)`, [jobs]],
    [`delete from public.activity where entity_id = any($1) or actor = any($2)`, [[...jobs, ...made.customers], made.users]],
    [`delete from public.job_items where job_id = any($1)`, [jobs]],
    [`delete from public.op_log where op in (select (s->>'op')::uuid from public.muse_actions a, jsonb_array_elements(a.steps) s where a.staff_id = any($1))`, [made.users]],
    [`delete from public.jobs where id = any($1)`, [jobs]],
    [`delete from public.vehicles where customer_id = any($1)`, [made.customers]],
    [`delete from public.customers where id = any($1)`, [made.customers]],
    [`delete from public.services where id = any($1)`, [made.services]],
    [`delete from public.truck_week where truck_id = any($1)`, [made.trucks]],
    [`delete from public.trucks where id = any($1)`, [made.trucks]],
    [`update public.settings set muse = $1::jsonb where id = 1`, [JSON.stringify(snap.muse)]],
    [`delete from public.staff where id = any($1)`, [made.users]],
    [`delete from auth.users where id = any($1)`, [made.users]]
  ]) { try { await q(sql, args); } catch (e) { console.log('cleanup:', e.message); } }
  await db.end();
});

test('« trouve-moi une place à Laval cette semaine » (no customer named): the booking card asks « Pour qui ? »; nobody → « Réserver » refused, the card stays; a file picked → his car, booked', async () => {
  const from = (await q(`select (public.local_today() + 40)::text d`))[0].d;
  await queue([{ tools: [{ name: 'suggest_moments', arguments: { area: 'Laval', services: [{ service_id: service, qty: 1 }], from, days: 7 } }] }, { text: 'Voici des places.' }]);
  const r = await ask('trouve-moi une place à Laval cette semaine', owner.jwt);
  const m = r.cards.find((c) => c.type === 'moments');
  assert.ok(m && m.offers.length, 'the moments card came');
  const p = await muse({ action: 'pick', id: m.id, offer: m.offers[0].n }, owner.jwt);
  assert.equal(p.http, 200, JSON.stringify(p));
  const card = p.card;
  assert.equal(card.choose_customer, true, '« Pour qui ? »');
  assert.ok(card.new_customer && card.new_customer.first_name === '', 'the « Nouveau client » fields, empty');
  // « Réserver » with nobody (an address picked): refused, the proposal stays to be answered
  const place = { address: '22 boul. des Laurentides', unit: null, postal_code: 'H7G 2S9', city: 'Laval', lat: 45.56, lng: -73.71 };
  const rv = await muse({ action: 'revise', id: card.id, patch: { place } }, owner.jwt);
  assert.equal(rv.http, 200, JSON.stringify(rv));
  const x = await muse({ action: 'confirm', id: card.id, base: BASE }, owner.jwt);
  assert.equal(x.code, 'no_customer', JSON.stringify(x));
  assert.equal((await q(`select status from public.muse_actions where id = $1`, [card.id]))[0].status, 'proposed', 'the card stays');
  // « Pour qui ? » → one of our files, with ONE car: the card is his, with his car
  const who = made.customers[0];
  const car = (await q(`insert into public.vehicles (customer_id, year, make, model) values ($1, 2015, 'Toyota', 'Corolla') returning id`, [who]))[0].id;
  const picked = await muse({ action: 'revise', id: card.id, patch: { customer_id: who } }, owner.jwt);
  assert.equal(picked.http, 200, JSON.stringify(picked));
  assert.equal(picked.card.customer?.id, who);
  assert.equal(picked.card.new_customer, null);
  assert.equal(picked.card.car?.vehicle_id, car, 'his only car');
  const done = await muse({ action: 'confirm', id: card.id, base: BASE }, owner.jwt);
  assert.equal(done.http, 200, JSON.stringify(done));
  const job = (await q(`select customer_id, vehicle_id from public.jobs where id = $1`, [done.card.target.job_id]))[0];
  assert.deepEqual(job, { customer_id: who, vehicle_id: car });
});

test('« book Marc Gagnon Thursday for brakes » (Marc has ONE car on file): the tap on a moment → « Réserver » books the job WITH his car, as the booking screen does', async () => {
  const marc = randomUUID(); made.customers.push(marc);
  await q(`insert into public.customers (id, first_name, last_name, phone, lang, sms_ok, city, lat, lng, created_by) values ($1, 'Marc', 'Gagnon-Revue', null, 'fr', true, 'Montréal', 45.52, -73.60, $2)`, [marc, owner.id]);
  const car = (await q(`insert into public.vehicles (customer_id, year, make, model) values ($1, 2016, 'Honda', 'Civic') returning id`, [marc]))[0].id;
  const day = (await q(`select (public.local_today() + 45)::text d`))[0].d;
  await queue([{ tools: [{ name: 'suggest_moments', arguments: { customer_id: marc, services: [{ service_id: service, qty: 1 }], day } }] }, { text: 'Voici les places de jeudi.' }]);
  const r = await ask('book Marc Gagnon Thursday for brakes', owner.jwt);
  const m = r.cards.find((c) => c.type === 'moments');
  assert.ok(m && m.offers.length, 'the moments card came');
  const p = await muse({ action: 'pick', id: m.id, offer: m.offers[0].n }, owner.jwt);
  assert.equal(p.http, 200, JSON.stringify(p));
  console.log('# booking card car:', JSON.stringify(p.card.car));
  const x = await muse({ action: 'confirm', id: p.card.id, base: BASE }, owner.jwt);
  assert.equal(x.http, 200, JSON.stringify(x));
  const job = (await q(`select vehicle_id from public.jobs where id = $1`, [x.card.target.job_id]))[0];
  console.log('# the job booked:', JSON.stringify(job), 'Marc’s only car:', car);
  assert.equal(job.vehicle_id, car, 'the job carries Marc’s only car');
});
