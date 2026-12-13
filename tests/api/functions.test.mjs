// The server functions, end to end on the local copy (real accounts, real sign-in, fake GoHighLevel and Stripe).
// Everything created here is removed at the end (the database is left as it was).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import pg from '../stack/node_modules/pg/lib/index.js';

const K = JSON.parse(readFileSync(new URL('../stack/keys.json', import.meta.url)));
const API = 'http://127.0.0.1:54331', MOCK = 'http://127.0.0.1:8021', BASE = 'http://127.0.0.1:4173/';
const db = new pg.Pool({ host: '127.0.0.1', port: 54332, user: 'postgres', database: 'postgres', max: 3 });
const made = { users: [], customers: [], trucks: [] };
const q = async (sql, p = []) => (await db.query(sql, p)).rows;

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
  return r.json();
}
async function fn(name, body, jwt) {
  const r = await fetch(`${API}/functions/v1/${name}`, { method: 'POST', headers: { apikey: K.anon, authorization: `Bearer ${jwt || K.anon}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
}
async function rpc(name, args, jwt) {
  const r = await fetch(`${API}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: K.anon, authorization: `Bearer ${jwt}`, 'content-type': 'application/json' }, body: JSON.stringify(args) });
  const d = await r.json();
  if (!r.ok) throw Object.assign(new Error(d.message), d);
  return d;
}
const mockLog = async () => (await fetch(`${MOCK}/log`)).json();
const clearLog = () => fetch(`${MOCK}/log/clear`, { method: 'POST' });
const tokenOf = (link) => /[#&](?:t|suivi|invite)=([\w-]+)/.exec(link)[1];

let owner, ownerJwt, day, counter;
before(async () => {
  const email = `owner-${randomUUID().slice(0, 6)}@test.local`;
  owner = await adminUser(email, 'motdepasse-1');
  await q(`insert into public.staff (id, full_name, short_name, roles, email) values ($1, 'Hassan Jeha', 'Hassan', '{owner}', $2)`, [owner, email]);
  ownerJwt = (await signIn(email, 'motdepasse-1')).access_token;
  assert.ok(ownerJwt);
  day = (await q(`select (public.local_today() + 2)::text d`))[0].d;
  counter = (await q(`select next_value from public.counters where name = 'invoice'`))[0].next_value;
  await q(`update public.settings set company = company || '{"name":"Mécanique Mobile H.I.S","phone":"438 901-6606"}'::jsonb where id = 1`);
});
after(async () => {
  // back to how it was: everything these tests made
  await q(`delete from public.payments where invoice_id in (select id from public.invoices where customer_id = any($1)) or job_id in (select id from public.jobs where customer_id = any($1))`, [made.customers]);
  await q(`delete from public.invoices where customer_id = any($1)`, [made.customers]);
  await q(`delete from public.jobs where customer_id = any($1)`, [made.customers]);
  await q(`delete from public.customers where id = any($1)`, [made.customers]);
  await q(`delete from public.trucks where id = any($1)`, [made.trucks]);
  await q(`delete from public.secrets`); await q(`delete from public.invitations`); await q(`delete from public.public_links`); await q(`delete from public.stripe_events`);
  await q(`delete from public.staff where id = any($1)`, [made.users]);
  await q(`delete from auth.users where id = any($1)`, [made.users]);
  await q(`update public.settings set company = '{}'::jsonb where id = 1`);
  await q(`delete from public.op_log`); await q(`delete from public.activity`); await q(`delete from public.messages`); await q(`delete from public.rate_limits`);
  await q(`update public.counters set next_value = $1 where name = 'invoice'`, [counter]);
  await db.end();
});

test('an invitation: the link, the person chooses a password, signs in, gets the roles given', async () => {
  const email = `saleh-${randomUUID().slice(0, 6)}@test.local`;
  const r = await fn('team', { action: 'invite', email, full_name: 'Saleh Mécano', short_name: 'Saleh', roles: ['mechanic'], lang: 'fr', base: BASE, send: 'none' }, ownerJwt);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(r.link.startsWith(BASE + '#invite='));
  const token = tokenOf(r.link);
  const info = await fn('team', { action: 'invite-info', token });
  assert.deepEqual([info.name, info.email, info.roles], ['Saleh', email, ['mechanic']]);
  assert.equal((await fn('team', { action: 'invite-accept', token, password: 'court' })).code, 'weak');
  const ok = await fn('team', { action: 'invite-accept', token, password: 'garage-2026' });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  const s = await signIn(email, 'garage-2026');
  assert.ok(s.access_token, 'he can sign in');
  made.users.push(s.user.id);
  const acc = await rpc('my_access', {}, s.access_token);
  assert.deepEqual(acc.roles, ['mechanic']);
  assert.equal((await fn('team', { action: 'invite-accept', token, password: 'garage-2026' })).code, 'used', 'the link works once');
  // a mechanic cannot invite
  assert.equal((await fn('team', { action: 'invite', email: 'x@y.ca', full_name: 'X', roles: ['owner'], base: BASE }, s.access_token)).code, 'not_allowed');
  // nobody without an account
  assert.equal((await fn('team', { action: 'secrets' })).code, 'signin');
});

test('a link asked from the old address (GitHub Pages) or a stranger site goes to the app\'s home', async () => {
  for (const asked of ['https://hostnextline.github.io/garage2.0/', 'https://pirate.example/', 'pas une adresse', undefined]) {
    const email = `moved-${randomUUID().slice(0, 6)}@test.local`;
    const r = await fn('team', { action: 'invite', email, full_name: 'Ali Mécano', roles: ['mechanic'], lang: 'fr', base: asked, send: 'none' }, ownerJwt);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.ok(r.link.startsWith(BASE + '#invite='), `${asked} -> ${r.link}`);
  }
});

test('texts and card payment: keys saved, appointment text with total, the customer page, a paid card, a notice sent twice', async () => {
  await clearLog();
  // a test key on the real server (one database: a test payment would mark a real invoice PAID): refused, nothing saved
  await q(`delete from public.secrets where key = 'stripe_test_ok'`);
  const refused = await fn('team', { action: 'secrets-set', stripe_key: 'sk_test_abcdefghijklmnop' }, ownerJwt);
  assert.deepEqual([refused.ok, refused.code, /Clé de test refusée/.test(refused.error)], [false, 'stripe_key', true], JSON.stringify(refused));
  assert.equal((await q(`select count(*)::int n from public.secrets where key like 'stripe%'`))[0].n, 0);
  // a test copy of the server says so (never on live): test keys are taken
  await q(`insert into public.secrets (key, value) values ('stripe_test_ok', 'on') on conflict (key) do update set value = 'on'`);
  const sk = await fn('team', { action: 'secrets-set', ghl_token: 'pit-abcdef1234567890', ghl_location: 'LOC12345678', stripe_key: 'sk_test_abcdefghijklmnop' }, ownerJwt);
  assert.equal(sk.ok, true, JSON.stringify(sk));
  const sec = await fn('team', { action: 'secrets' }, ownerJwt);
  assert.equal(sec.ghl.on, true); assert.equal(sec.stripe.on, true); assert.equal(sec.stripe.test, true); assert.equal(sec.stripe.webhook, true);
  assert.equal(sec.ghl.token_end, '7890', 'only the end of a key comes back');
  // a truck, a customer, a booking
  const dow = (await q(`select extract(dow from $1::date)::int d`, [day]))[0].d;
  const truck = randomUUID(); made.trucks.push(truck);
  await q(`insert into public.trucks (id, name, active) values ($1, 'Camion Complet', true)`, [truck]);
  await q(`insert into public.truck_week (truck_id, dow, ranges) values ($1, $2, '[[480,1200]]')`, [truck, dow]);
  const cust = randomUUID(); made.customers.push(cust);
  await q(`insert into public.customers (id, first_name, last_name, phone, lat, lng, lang) values ($1, 'Jean', 'Tremblay', '514 555-1234', 45.52, -73.62, 'fr')`, [cust]);
  const b = await rpc('book_job', { p_op: randomUUID(), p_job: { customer_id: cust, day, block: 'pm', duration_min: 60 },
    p_items: [{ description: 'Vidange d’huile + changement de filtre', unit_cents: 7999 }, { description: 'Pneus non montés · 15 à 17 po', unit_cents: 7999 }] }, ownerJwt);
  const n = await fn('notify', { kind: 'booking', job_id: b.job_id, base: BASE }, ownerJwt);
  assert.equal(n.ok, true, JSON.stringify(n));
  // the block in words, the estimate line by line, the total before taxes « + tx », one button to accept (Part 24 sexies);
  // never « pay now » before the work, even with card payment on
  assert.match(n.message, /^Bonjour Jean, votre rendez-vous avec Mécanique Mobile H\.I\.S est confirmé : .+, l’après-midi \(entre 12 h et 16 h\)\.\n\nEstimation :\n• Vidange d’huile \+ changement de filtre\u00a0: 79,99 \$\n• Pneus non montés · 15 à 17 po\u00a0: 79,99 \$\nTotal : 159,98 \$ \+ tx\n\nPour accepter l’estimation et autoriser les travaux sur votre véhicule \(un seul bouton\) : http/, JSON.stringify(n.message));
  assert.doesNotMatch(n.message, /payer|taxes incluses/);
  const sms = (await mockLog()).filter((x) => x.svc === 'ghl' && x.path === '/conversations/messages');
  assert.equal(sms.length, 1);
  assert.equal(sms[0].body.type, 'SMS');
  assert.equal(sms[0].version, '2021-04-15');
  assert.equal((await fn('notify', { kind: 'booking', job_id: b.job_id, base: BASE }, ownerJwt)).status, 'already', 'never twice unless asked');
  // the customer's page
  const t = tokenOf(n.link);
  const v = await fn('client', { action: 'view', token: t });
  assert.equal(v.kind, 'job');
  assert.equal(v.customer.first, 'Jean');
  assert.equal(v.expected.total, 18394);
  assert.equal(v.pay.available, true);
  assert.equal(v.pay.kind, 'prepay');
  assert.equal((await fn('client', { action: 'view', token: 'x'.repeat(30) })).code, 'bad_link');
  // the estimate, signed with the finger on the page (with the conditions of the work)
  assert.equal(v.estimate.can_sign, true);
  assert.equal(v.estimate.signed_at, null);
  assert.match(v.conditions, /J’autorise Mécanique Mobile H\.I\.S à faire les travaux/);
  const ink = 'iVBORw0KGgo' + 'A'.repeat(600);
  assert.equal((await fn('client', { action: 'sign', token: t, signer: 'Jean Tremblay', png: ink })).code, 'confirm', 'asked to accept first');
  assert.equal((await fn('client', { action: 'sign', token: t, signer: 'Jean Tremblay', png: 'PHN2Zz4=', confirm: true })).code, 'signature', 'only a picture of a signature');
  assert.equal((await fn('client', { action: 'sign', token: t, signer: ' ', png: ink, confirm: true })).code, 'signer');
  const sg = await fn('client', { action: 'sign', token: t, signer: 'Jean Tremblay', png: `data:image/png;base64,${ink}`, width: 300, height: 120, confirm: true });
  assert.equal(sg.ok, true, JSON.stringify(sg));
  assert.ok(sg.estimate.signed_at);
  assert.equal(sg.estimate.signer, 'Jean Tremblay');
  assert.equal(sg.estimate.cents, 18394);
  assert.equal(sg.estimate.can_sign, false);
  assert.equal(sg.job.waiver_signed, true, 'nothing left to sign at the door');
  const jw = (await q(`select waiver_via, waiver_signer, estimate_attachment = waiver_attachment same, (select kind from public.attachments where id = estimate_attachment) kind from public.jobs where id = $1`, [b.job_id]))[0];
  assert.deepEqual([jw.waiver_via, jw.waiver_signer, jw.same, jw.kind], ['online', 'Jean Tremblay', true, 'signature']);
  assert.equal((await fn('client', { action: 'sign', token: t, signer: 'Jean Tremblay', png: ink, confirm: true })).code, 'signed', 'signed once');
  assert.equal((await q(`select count(*)::int n from public.messages where job_id = $1 and kind = 'estimate_signed'`, [b.job_id]))[0].n, 1);
  // extra work proposed, answered on the page (confirmation required)
  const extra = randomUUID();
  await q(`insert into public.job_items (id, job_id, description, unit_cents, status) values ($1, $2, 'Essuie-glaces', 2999, 'proposed')`, [extra, b.job_id]);
  assert.equal((await fn('client', { action: 'answer', token: t, item_id: extra, accept: true })).code, 'confirm');
  const a = await fn('client', { action: 'answer', token: t, item_id: extra, accept: true, confirm: true });
  assert.equal(a.extras.find((x) => x.id === extra).status, 'approved');
  // the work changed since the signature: a new signature is asked (the authorization of work stays)
  assert.equal(a.estimate.changed, true);
  assert.equal(a.estimate.can_sign, true);
  // one tap (« J’accepte et je signe »): signed electronically in the name on the file, no drawing; the proof is kept
  const one = await fn('client', { action: 'sign', token: t, click: true, confirm: true });
  assert.equal(one.ok, true, JSON.stringify(one));
  assert.deepEqual([one.estimate.signer, one.estimate.can_sign, one.estimate.changed], ['Jean Tremblay', false, false]);
  assert.equal((await q(`select estimate_attachment from public.jobs where id = $1`, [b.job_id]))[0].estimate_attachment, null, 'no picture: an electronic signature');
  const proof = (await q(`select data from public.activity where entity_id = $1 and action = 'signed_online'`, [b.job_id]))[0];
  assert.ok(proof && proof.data.signer === 'Jean Tremblay' && proof.data.at && proof.data.cents > 0 && 'device' in proof.data, JSON.stringify(proof));
  assert.equal((await fn('client', { action: 'sign', token: t, click: true, confirm: true })).code, 'signed', 'once');
  assert.equal((await fn('client', { action: 'sign', token: t, click: true })).code, 'confirm', 'the button says « J’accepte »: confirm comes with it');
  // paying ahead by card: the same Stripe page is reused, the notice pays it once even if sent twice
  const p1 = await fn('client', { action: 'pay', token: t, base: BASE });
  assert.ok(p1.url, JSON.stringify(p1));
  const p2 = await fn('client', { action: 'pay', token: t, base: BASE });
  assert.equal(p2.url, p1.url, 'one open payment page, not two');
  const paid = await (await fetch(p1.url + '?twice=1')).json();
  assert.equal(paid.hook, 200);
  const pays = await q(`select amount_cents, method from public.payments where job_id = $1`, [b.job_id]);
  assert.equal(pays.length, 1, 'the second notice did not pay twice');
  assert.equal(pays[0].method, 'card_online');
  assert.equal(pays[0].amount_cents, 18394 + 2999 + 150 + 299, 'what was due, extras included');
  // a forged notice is refused
  const forged = await fetch(`${API}/functions/v1/stripe`, { method: 'POST', headers: { 'stripe-signature': `t=${Math.floor(Date.now() / 1000)},v1=deadbeef`, 'content-type': 'application/json' }, body: '{"id":"evt_x","type":"checkout.session.completed"}' });
  assert.equal(forged.status, 400);
  // the invoice later counts the prepayment
  await q(`update public.jobs set status = 'on_site' where id = $1`, [b.job_id]);
  const inv = await rpc('invoice_for_job', { p_op: randomUUID(), p_job: b.job_id, p_refresh: true }, ownerJwt);
  const fin = await rpc('invoice_finish', { p_op: randomUUID(), p_invoice: inv.rows.invoices[0].id }, ownerJwt);
  assert.equal(fin.rows.invoices[0].status, 'paid', 'paid ahead: the invoice is paid when finished');
  // the invoice text
  await clearLog();
  const ni = await fn('notify', { kind: 'invoice', job_id: b.job_id, base: BASE }, ownerJwt);
  assert.match(ni.message, /voici votre facture F-0001 de Mécanique Mobile H\.I\.S \(218,42 \$\)/);
});

test('« Je pars »: en route, the tracking link texted, the customer follows the truck', async () => {
  await clearLog();
  const dow = (await q(`select extract(dow from public.local_today())::int d`))[0].d;
  const mechEmail = `adam-${randomUUID().slice(0, 6)}@test.local`;
  const mech = await adminUser(mechEmail, 'garage-2026');
  await q(`insert into public.staff (id, full_name, short_name, roles, email) values ($1, 'Adam Mécano', 'Adam', '{mechanic}', $2)`, [mech, mechEmail]);
  const jwt = (await signIn(mechEmail, 'garage-2026')).access_token;
  const truck = randomUUID(); made.trucks.push(truck);
  await q(`insert into public.trucks (id, name, active, driver_id) values ($1, 'Voiture', true, $2)`, [truck, mech]);
  await q(`insert into public.truck_week (truck_id, dow, ranges) values ($1, $2, '[[0,1440]]')`, [truck, dow]);
  const cust = randomUUID(); made.customers.push(cust);
  await q(`insert into public.customers (id, first_name, phone, lat, lng, lang) values ($1, 'Marie', '438 555-0101', 45.53, -73.61, 'en')`, [cust]);
  // a job today on his truck (inserted directly: the blocks of today may already be past)
  const job = randomUUID();
  await q(`insert into public.jobs (id, customer_id, day, block, truck_id, status, duration_min) values ($1, $2, public.local_today(), 'am', $3, 'booked', 60)`, [job, cust, truck]);
  await rpc('shift_start', {}, jwt);
  const r = await fn('enroute', { action: 'start', job_id: job, base: BASE, pos: { lat: 45.50, lng: -73.66 } }, jwt);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.sms, 'sent');
  assert.match(r.message, /^Hello Marie, Adam from Mécanique Mobile H\.I\.S is on the way to you: arriving around .+ \(about \d+ min\)\. Follow the trip live: http.+client\.html#suivi=.+&l=en$/);
  assert.ok(r.minutes > 0 && r.km > 0);
  assert.equal(r.route_source, 'tomtom', 'TomTom first (the server has its key: tt-test, the fake TomTom)');
  assert.equal((await q(`select status from public.jobs where id = $1`, [job]))[0].status, 'en_route');
  // the customer's tracking page (no account)
  const t = await rpc('public_track', { p_token: tokenOf(r.link) }, K.anon);
  // the appointment's own link (#t=) opens the same trip (#suivi=<same secret>); a revoked one doesn't
  await q(`insert into public.public_links (token_hash, job_id, expires_at) values (encode(extensions.digest('lien-du-rendez-vous-00001', 'sha256'), 'hex'), $1, now() + interval '30 days')`, [job]);
  assert.equal((await rpc('public_track', { p_token: 'lien-du-rendez-vous-00001' }, K.anon)).status, 'active');
  await q(`update public.public_links set revoked_at = now() where job_id = $1`, [job]);
  assert.equal((await rpc('public_track', { p_token: 'lien-du-rendez-vous-00001' }, K.anon)).status, 'not_found');
  assert.equal(t.status, 'active');
  assert.equal(t.mechanic, 'Adam');
  assert.ok(t.pos, 'the truck is on the map');
  assert.ok(Array.isArray(t.route) && t.route.length >= 2);
  // the road the customer sees is the real one, by the streets: the planner was asked for it in FULL (TomTom first: its
  // polyline is every point of the road; the stand-in answers 81 points: west along the first street, a corner, north
  // along the second), and the trip keeps the points that shape it: where the truck is, the corner, the customer's door.
  // Never the « simplified » line that cuts the corner.
  assert.deepEqual((await mockLog()).filter((x) => x.kind === 'route').map((x) => [x.svc, x.representation ?? x.overview]), [['tomtom', 'polyline']],
    'the road is asked in full, of TomTom; OSRM not asked');
  assert.deepEqual(t.route, [[45.5, -73.66], [45.5, -73.61], [45.53, -73.61]], 'the corner of the two streets is on the customer’s map: ' + JSON.stringify(t.route));
  // arriving ends the tracking
  await rpc('job_step', { p_op: randomUUID(), p_job: job, p_action: 'arrive', p_data: {} }, jwt);
  assert.equal((await rpc('public_track', { p_token: tokenOf(r.link) }, K.anon)).status, 'arrived');
  // « Retour à la Centrale » (Part 24 ter): the last job done, « Je pars » makes a trip with no job and texts the garage's
  // return number the arrival time and the live map, like a customer
  const [{ booking: bookingBefore }] = await q(`select booking from public.settings where id = 1`);
  await q(`update public.settings set booking = booking || jsonb_build_object('return_phone', '514 771-4243',
    'home', jsonb_build_object('label', 'Centrale', 'address', '1401 rue Legendre O, Montréal', 'lat', 45.5312898, 'lng', -73.6544639)) where id = 1`);
  await clearLog();
  const back = await fn('enroute', { action: 'return', base: BASE, pos: { lat: 45.50, lng: -73.66 } }, jwt);
  assert.equal(back.ok, true, JSON.stringify(back));
  assert.deepEqual([back.sms, back.place, back.phone], ['sent', 'Centrale', '514 771-4243']);
  assert.match(back.message, /^Adam a fini sa journée et revient vers Centrale : arrivée prévue vers .+ \(environ \d+ min\)\. Suivre le camion en direct : http.+client\.html#suivi=[\w-]+$/);
  assert.ok(back.minutes > 0 && back.eta_at, 'an arrival time');
  const ghl = await mockLog();
  assert.ok(ghl.some((x) => x.svc === 'ghl' && x.path === '/contacts/upsert' && /5147714243/.test(String(x.body?.phone))), 'texted to the return number: ' + JSON.stringify(ghl.filter((x) => x.svc === 'ghl').map((x) => x.body)));
  assert.equal(ghl.filter((x) => x.svc === 'ghl' && x.path === '/conversations/messages').pop()?.body?.message, back.message);
  const tr = await rpc('public_track', { p_token: tokenOf(back.link) }, K.anon);
  assert.deepEqual([tr.status, tr.kind, tr.dest_label, tr.mechanic, tr.customer, tr.lang], ['active', 'return', 'Centrale', 'Adam', '', 'fr'], JSON.stringify(tr));
  assert.deepEqual([tr.dest.lat, tr.dest.lng], [45.5312898, -73.6544639]);
  assert.ok(tr.pos && Array.isArray(tr.route) && tr.route.length >= 2, 'the truck and its route on the map');
  assert.equal((await q(`select count(*)::int n from public.messages where kind = 'return_trip' and staff_id = $1 and status = 'sent'`, [mech]))[0].n, 1);
  // pressed again: one trip back at a time (the first link stops)
  const back2 = await fn('enroute', { action: 'return', base: BASE, pos: { lat: 45.51, lng: -73.65 } }, jwt);
  assert.equal(back2.ok, true);
  assert.equal((await rpc('public_track', { p_token: tokenOf(back.link) }, K.anon)).status, 'cancelled');
  assert.equal((await q(`select count(*)::int n from public.trips where staff_id = $1 and kind = 'return' and status = 'active'`, [mech]))[0].n, 1);
  // « Je suis arrivé »
  assert.equal((await fn('enroute', { action: 'return_end', base: BASE }, jwt)).ok, true);
  assert.equal((await rpc('public_track', { p_token: tokenOf(back2.link) }, K.anon)).status, 'arrived');
  // the second road planner (Hassan, 2026-11-21: « add it just in case »: on live, 3 trips of 39 had no road because the
  // first planner had not answered). TomTom and the first one down: the road still comes, by the streets, from the second.
  // All down: no road and no time, the trip and its link still made (« Vraies routes », Hassan's rule of 2026-11-19: a
  // real road time, or none; never a straight line); never an error for the mechanic.
  // the path live runs until Hassan sets the server key TOMTOM_KEY (CUTOVER 5 bis): TomTom down or no key, the FIRST
  // planner's road, asked in full, with its corner on the customer's map (main's first « Je pars » step, which the merge
  // made TomTom's: merge-main F8)
  await clearLog();
  await fetch(`${MOCK}/control?tomtom=fail`);
  try {
    const first = await fn('enroute', { action: 'return', base: BASE, notify: false, pos: { lat: 45.50, lng: -73.66 } }, jwt);
    assert.equal(first.ok, true, JSON.stringify(first));
    assert.equal(first.route_source, 'osrm');
    assert.ok(first.minutes > 0 && first.km > 0 && first.eta_at, 'a road time and an arrival time from the first planner');
    assert.deepEqual((await mockLog()).filter((x) => x.kind === 'route').map((x) => [x.svc, x.representation ?? x.overview]), [['tomtom', 'polyline'], ['osrm', 'full']],
      'TomTom asked first, then the first planner, for the road in full; the second planner not asked');
    assert.deepEqual((await rpc('public_track', { p_token: tokenOf(first.link) }, K.anon)).route, [[45.5, -73.66], [45.5, -73.65446], [45.53129, -73.65446]],
      'the first planner’s road, with its corner, on the map');
  } finally {
    await fetch(`${MOCK}/control?tomtom=ok`);
  }
  assert.equal((await fn('enroute', { action: 'return_end', base: BASE }, jwt)).ok, true);
  await clearLog();
  await fetch(`${MOCK}/control?tomtom=fail&osrm=fail`);
  try {
    const second = await fn('enroute', { action: 'return', base: BASE, notify: false, pos: { lat: 45.50, lng: -73.66 } }, jwt);
    assert.equal(second.ok, true, JSON.stringify(second));
    assert.equal(second.route_source, 'osrm-backup');
    assert.ok(second.minutes > 0 && second.km > 0 && second.eta_at, 'a road time and an arrival time from the second planner');
    assert.deepEqual((await mockLog()).filter((x) => /^osrm/.test(x.svc)).map((x) => [x.svc, x.overview, !!x.failed]),
      [['osrm', 'full', true], ['osrm-backup', 'full', false]], 'the first is asked first, then the second, both for the road in full');
    assert.deepEqual((await mockLog()).filter((x) => x.kind === 'route').map((x) => x.svc), ['tomtom', 'osrm', 'osrm-backup'], 'TomTom first, then the two planners');
    assert.deepEqual((await rpc('public_track', { p_token: tokenOf(second.link) }, K.anon)).route, [[45.5, -73.66], [45.5, -73.65446], [45.53129, -73.65446]],
      'the second planner’s road, with its corner, on the map');
    await fetch(`${MOCK}/control?osrm_backup=fail`);
    await clearLog();
    const none = await fn('enroute', { action: 'return', base: BASE, notify: false, pos: { lat: 45.50, lng: -73.66 } }, jwt);
    assert.equal(none.ok, true, JSON.stringify(none));
    assert.deepEqual([none.route_source, none.minutes, none.km, none.eta_at], [null, null, null, null], 'no road, no time: never a straight-line estimate');
    assert.deepEqual((await mockLog()).filter((x) => /^osrm/.test(x.svc)).map((x) => x.svc), ['osrm', 'osrm-backup'], 'each planner is asked once, no more');
    assert.equal((await rpc('public_track', { p_token: tokenOf(none.link) }, K.anon)).route ?? null, null, 'no line on the map');
  } finally {
    await fetch(`${MOCK}/control?tomtom=ok&osrm=ok&osrm_backup=ok`);
  }
  assert.equal((await fn('enroute', { action: 'return_end', base: BASE }, jwt)).ok, true);
  // ending the day while heading back = arrived (not cancelled)
  const back3 = await fn('enroute', { action: 'return', base: BASE, pos: { lat: 45.51, lng: -73.65 } }, jwt);
  await rpc('shift_end', {}, jwt);
  assert.equal((await rpc('public_track', { p_token: tokenOf(back3.link) }, K.anon)).status, 'arrived');
  await q(`update public.settings set booking = $1 where id = 1`, [bookingBefore]);
  // VIN
  const v = await fn('vin', { vin: '1HGCM82633A004352' }, jwt);
  assert.deepEqual([v.vehicle.year, v.vehicle.make, v.vehicle.model, v.vehicle.displacement, v.vehicle.cylinders, v.vehicle.fuel, v.vehicle.drive], [2003, 'Honda', 'Accord', 3, 6, 'essence', 'fwd']);
  assert.equal((await fn('vin', { vin: 'NOPE' }, jwt)).code, 'vin');
  await q(`delete from public.trips where job_id = $1 or staff_id = $2`, [job, mech]);
  await q(`delete from public.messages where kind = 'return_trip' and staff_id = $1`, [mech]);
  await q(`delete from public.shifts where staff_id = $1`, [mech]);
  await q(`delete from public.positions where id = $1`, [mech]);
  await q(`delete from public.position_log where staff_id = $1`, [mech]);
});

test('« Mot de passe oublié »: same answer for everyone; a link only to the address on file; at most 3 an hour', async () => {
  const email = `adam-${randomUUID().slice(0, 6)}@test.local`;
  const id = await adminUser(email, 'ancien-mdp-1');
  await q(`insert into public.staff (id, full_name, roles, email, phone) values ($1, 'Adam Mécano', '{mechanic}', $2, '514 555-0102')`, [id, email]);
  const before = Number((await q(`select count(*) n from public.invitations where email = $1`, [email]))[0].n);
  const unknown = await fn('team', { action: 'forgot', email: 'personne@nulle.part', base: BASE });
  const known = await fn('team', { action: 'forgot', email, base: BASE });
  assert.deepEqual([unknown.ok, known.ok], [true, true], 'the same answer: nobody learns who has an account');
  assert.equal(Number((await q(`select count(*) n from public.invitations where email = $1 and kind = 'reset'`, [email]))[0].n), before + 1);
  for (let i = 0; i < 4; i++) await fn('team', { action: 'forgot', email, base: BASE });
  assert.equal(Number((await q(`select count(*) n from public.invitations where email = $1 and kind = 'reset'`, [email]))[0].n), 3, 'no more than 3 links an hour');
  // the latest link works: new password, old one refused
  await q(`update public.invitations set token_hash = encode(extensions.digest('lien-de-test-mot-de-passe-0001', 'sha256'), 'hex') where id = (select id from public.invitations where email = $1 and used_at is null order by created_at desc limit 1)`, [email]);
  const ok = await fn('team', { action: 'invite-accept', token: 'lien-de-test-mot-de-passe-0001', password: 'nouveau-mdp-2' });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.ok((await signIn(email, 'nouveau-mdp-2')).access_token);
  assert.ok(!(await signIn(email, 'ancien-mdp-1')).access_token);
  await q(`delete from public.invitations where email = $1`, [email]);
});

test('backups: only with a GitHub ticket of the backup repository; every row, page by page; never the service keys', async () => {
  const ticket = async (o = {}) => (await (await fetch(`${MOCK}/github/token?${new URLSearchParams(o)}`)).json()).value;
  const call = async (body, t) => {
    const r = await fetch(`${API}/functions/v1/backup`, { method: 'POST', headers: { apikey: K.anon, 'x-github-oidc': t || '', 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  // refused: no ticket, another repository, another audience, an expired ticket, a forged signature
  assert.equal((await call({ action: 'tables' })).status, 401);
  assert.equal((await call({ action: 'tables' }, await ticket({ repository: 'quelquun/autre' }))).status, 403);
  assert.equal((await call({ action: 'tables' }, await ticket({ aud: 'autre-chose' }))).status, 401);
  assert.equal((await call({ action: 'tables' }, await ticket({ exp: -120 }))).status, 401);
  const good = await ticket();
  const forged = good.slice(0, good.lastIndexOf('.') + 1) + Buffer.from('faux').toString('base64url');
  assert.equal((await call({ action: 'tables' }, forged)).status, 401);
  // a key of an outside service is set: it must never come out
  await q(`insert into public.secrets (key, value) values ('stripe_key', 'sk_test_ne_doit_pas_sortir') on conflict (key) do update set value = excluded.value`);
  // 1 205 customers: more than one page
  const ids = (await q(`insert into public.customers (first_name, last_name, phone) select 'Client', 'Sauvegarde ' || g, '514555' || lpad(g::text, 4, '0') from generate_series(1, 1205) g returning id`)).map((r) => r.id);
  made.customers.push(...ids);
  const list = await call({ action: 'tables' }, good);
  assert.equal(list.ok, true, JSON.stringify(list));
  const names = list.tables.map((t) => t.name);
  assert.ok(names.includes('customers') && names.includes('invoices') && names.includes('attachments'));
  assert.ok(!names.includes('secrets'), 'the service keys are not in the backup');
  let rows = [], from = 0;
  for (;;) {
    const page = await call({ action: 'rows', table: 'customers', from }, good);
    assert.equal(page.ok, true, JSON.stringify(page).slice(0, 200));
    rows = rows.concat(page.rows);
    if (page.next == null) break;
    from = page.next;
  }
  assert.equal(rows.length, list.tables.find((t) => t.name === 'customers').count);
  assert.ok(rows.length >= 1205);
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length, 'no row twice');
  assert.equal((await call({ action: 'rows', table: 'secrets' }, good)).code, 'table');
  await q(`delete from public.secrets`);
});

test('inviting a mechanic with his truck: once he activates his access, he drives it (« Ma journée » shows his jobs)', async () => {
  const truck = (await q(`insert into public.trucks (name, active) values ('Camion test invitation', true) returning id`))[0].id;
  made.trucks.push(truck);
  const email = `meca-${randomUUID().slice(0, 6)}@test.local`;
  assert.equal((await fn('team', { action: 'invite', email, full_name: 'Nouveau Mécano', roles: ['mechanic'], truck_id: randomUUID(), base: BASE, send: 'none' }, ownerJwt)).code, 'truck');
  const r = await fn('team', { action: 'invite', email, full_name: 'Nouveau Mécano', roles: ['mechanic'], truck_id: truck, base: BASE, send: 'none' }, ownerJwt);
  assert.equal(r.ok, true, JSON.stringify(r));
  const list = await fn('team', { action: 'list' }, ownerJwt);
  assert.equal(list.invitations.find((i) => i.email === email).truck_id, truck);
  const ok = await fn('team', { action: 'invite-accept', token: tokenOf(r.link), password: 'camion-2026' });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  const uid = (await q(`select id from auth.users where email = $1`, [email]))[0].id;
  made.users.push(uid);
  assert.equal((await q(`select driver_id from public.trucks where id = $1`, [truck]))[0].driver_id, uid);
  const jwt = (await signIn(email, 'camion-2026')).access_token;
  assert.deepEqual((await rpc('my_access', {}, jwt)).trucks, [truck]);
  await q(`update public.trucks set driver_id = null where id = $1`, [truck]);
});

test('« Je suis arrivé »: the customer gets the invoice to pay during the work; paid online, the finished invoice is PAID', async () => {
  await clearLog();
  await q(`insert into public.secrets (key, value) values ('stripe_test_ok', 'on') on conflict (key) do update set value = 'on'`);
  const sk = await fn('team', { action: 'secrets-set', ghl_token: 'pit-abcdef1234567890', ghl_location: 'LOC12345678', stripe_key: 'sk_test_abcdefghijklmnop' }, ownerJwt);
  assert.equal(sk.ok, true, JSON.stringify(sk));
  const dow = (await q(`select extract(dow from $1::date)::int d`, [day]))[0].d;
  const truck = randomUUID(); made.trucks.push(truck);
  await q(`insert into public.trucks (id, name, active) values ($1, 'Camion Voiture', true)`, [truck]);
  await q(`insert into public.truck_week (truck_id, dow, ranges) values ($1, $2, '[[480,1200]]')`, [truck, dow]);
  const cust = randomUUID(); made.customers.push(cust);
  await q(`insert into public.customers (id, first_name, last_name, phone, lat, lng, lang) values ($1, 'Karim', 'Haddad', '514 555-7788', 45.53, -73.63, 'fr')`, [cust]);
  const b = await rpc('book_job', { p_op: randomUUID(), p_job: { customer_id: cust, day, block: 'am', duration_min: 60, truck_id: truck },
    p_items: [{ description: 'Promo : pneus non montés + huile + inspection', unit_cents: 19999 }] }, ownerJwt);
  // not there yet: nothing to send
  assert.equal((await fn('notify', { kind: 'arrived', job_id: b.job_id, base: BASE }, ownerJwt)).code, 'not_on_site');
  await rpc('job_step', { p_op: randomUUID(), p_job: b.job_id, p_action: 'leave', p_data: {} }, ownerJwt);
  await rpc('job_step', { p_op: randomUUID(), p_job: b.job_id, p_action: 'arrive', p_data: {} }, ownerJwt);
  const n = await fn('notify', { kind: 'arrived', job_id: b.job_id, base: BASE }, ownerJwt);
  assert.equal(n.ok, true, JSON.stringify(n));
  assert.match(n.message, /^Bonjour Karim, .+ de Mécanique Mobile H\.I\.S est arrivé\. Votre facture : 229,94 \$ taxes incluses\. Vous pouvez la payer en ligne pendant les travaux : http/);
  const sms = (await mockLog()).filter((x) => x.svc === 'ghl' && x.path === '/conversations/messages');
  assert.equal(sms.length, 1);
  assert.equal((await fn('notify', { kind: 'arrived', job_id: b.job_id, base: BASE }, ownerJwt)).status, 'already', 'once, unless asked again');
  // the invoice is being made (a draft, no number yet)
  const inv = (await q(`select id, status, total_cents, number from public.invoices where job_id = $1`, [b.job_id]))[0];
  assert.deepEqual([inv.status, inv.total_cents, inv.number], ['draft', 22994, null]);
  // the customer's page: the invoice of the work, « pay now »
  const t = tokenOf(n.link);
  const v = await fn('client', { action: 'view', token: t });
  assert.equal(v.job.status, 'on_site');
  assert.equal(v.bill.total_cents, 22994);
  assert.equal(v.bill.lines[0].description, 'Promo : pneus non montés + huile + inspection');
  assert.equal(v.pay.available, true);
  assert.equal(v.pay.amount_cents, 22994);
  const p1 = await fn('client', { action: 'pay', token: t, base: BASE });
  assert.ok(p1.url, JSON.stringify(p1));
  const paid = await (await fetch(p1.url)).json();
  assert.equal(paid.hook, 200);
  // the mechanic finishes the invoice: the payment made during the work counts, the invoice is PAID
  const fin = await rpc('invoice_finish', { p_op: randomUUID(), p_invoice: inv.id }, ownerJwt);
  assert.equal(fin.rows.invoices[0].status, 'paid');
  await rpc('job_step', { p_op: randomUUID(), p_job: b.job_id, p_action: 'finish', p_data: {} }, ownerJwt);
  // without card payment: the text says where to see the invoice, not « pay online »
  await q(`delete from public.secrets where key = 'stripe_key'`);
  const cust2 = randomUUID(); made.customers.push(cust2);
  await q(`insert into public.customers (id, first_name, last_name, phone, lat, lng, lang) values ($1, 'Lina', 'Roy', '514 555-9911', 45.51, -73.61, 'en')`, [cust2]);
  const b2 = await rpc('book_job', { p_op: randomUUID(), p_job: { customer_id: cust2, day, block: 'pm', duration_min: 60, truck_id: truck },
    p_items: [{ description: 'Oil change', unit_cents: 8000 }] }, ownerJwt);
  await rpc('job_step', { p_op: randomUUID(), p_job: b2.job_id, p_action: 'leave', p_data: {} }, ownerJwt);
  await rpc('job_step', { p_op: randomUUID(), p_job: b2.job_id, p_action: 'arrive', p_data: {} }, ownerJwt);
  const n2 = await fn('notify', { kind: 'arrived', job_id: b2.job_id, base: BASE }, ownerJwt);
  assert.match(n2.message, /^Hello Lina, .+ from Mécanique Mobile H\.I\.S has arrived\. Your invoice: \$91\.98 taxes included\. Details: http/);
  const v2 = await fn('client', { action: 'view', token: tokenOf(n2.link) });
  assert.equal(v2.pay.available, false, 'no card payment without Stripe');
});

test('the conversation with a customer: the texts both ways from GoHighLevel, an answer sent from the garage’s number; only for who sees the customer', async () => {
  await fn('team', { action: 'secrets-set', ghl_token: 'pit-abcdef1234567890', ghl_location: 'LOC12345678' }, ownerJwt);
  const cust = randomUUID(); made.customers.push(cust);
  const four = String(1000 + Math.floor(Math.random() * 8999));   // a number no other test uses
  await q(`insert into public.customers (id, first_name, last_name, phone, lang) values ($1, 'Rima', 'Haddad', $2, 'fr')`, [cust, `438 555-${four}`]);
  // nothing yet: GoHighLevel does not know this number
  let c = await fn('conversation', { action: 'get', customer_id: cust }, ownerJwt);
  assert.equal(c.status, 'ok', JSON.stringify(c));
  assert.deepEqual(c.messages, []);
  // the garage writes, the customer answers
  const s = await fn('conversation', { action: 'send', customer_id: cust, message: 'Bonjour Rima, on passe demain matin.' }, ownerJwt);
  assert.equal(s.status, 'sent', JSON.stringify(s));
  await fetch(`${MOCK}/ghl/_reply`, { method: 'POST', headers: { authorization: 'Bearer pit-x', 'content-type': 'application/json' }, body: JSON.stringify({ contactId: `ct_1438555${four}`, body: 'Parfait, merci!' }) });
  c = await fn('conversation', { action: 'get', customer_id: cust }, ownerJwt);
  assert.deepEqual(c.messages.map((m) => [m.dir, m.body]), [['out', 'Bonjour Rima, on passe demain matin.'], ['in', 'Parfait, merci!']]);
  assert.deepEqual(c.messages.map((m) => m.files), [[], []]);
  // the customer sends a picture with no words, then a document with some: both are in the conversation, with their addresses
  const reply = (b) => fetch(`${MOCK}/ghl/_reply`, { method: 'POST', headers: { authorization: 'Bearer pit-x', 'content-type': 'application/json' }, body: JSON.stringify({ contactId: `ct_1438555${four}`, ...b }) });
  await reply({ attachments: ['https://storage.test/media/pneu.jpg'] });
  await reply({ body: 'Voici la facture', attachments: ['https://storage.test/media/facture.pdf', 'javascript:alert(1)'] });
  c = await fn('conversation', { action: 'get', customer_id: cust }, ownerJwt);
  assert.deepEqual(c.messages.slice(2).map((m) => [m.dir, m.body, m.files]), [['in', '', ['https://storage.test/media/pneu.jpg']], ['in', 'Voici la facture', ['https://storage.test/media/facture.pdf']]]);
  // kept in the app's own log
  assert.equal((await q(`select count(*)::int n from public.messages where customer_id = $1 and kind = 'chat' and status = 'sent'`, [cust]))[0].n, 1);
  // empty or too long: refused
  assert.equal((await fn('conversation', { action: 'send', customer_id: cust, message: '  ' }, ownerJwt)).code, 'empty');
  // a mechanic without the « Clients » right and no job with this customer does not see the conversation
  const email = `meca-${randomUUID().slice(0, 6)}@test.local`;
  const mech = await adminUser(email, 'motdepasse-2');
  await q(`insert into public.staff (id, full_name, short_name, roles, rights, email) values ($1, 'Adam', 'Adam', '{mechanic}', '{"clients": false}', $2)`, [mech, email]);
  const mechJwt = (await signIn(email, 'motdepasse-2')).access_token;
  assert.equal((await fn('conversation', { action: 'get', customer_id: cust }, mechJwt)).code, 'not_found');
  assert.equal((await fn('conversation', { action: 'send', customer_id: cust, message: 'allo' }, mechJwt)).code, 'not_found');
  // « contact »: the name and the number go to GoHighLevel (made or completed), nothing is texted; not for who does not see the customer
  const before = (await mockLog()).filter((x) => x.svc === 'ghl' && x.path === '/conversations/messages').length;
  const k = await fn('conversation', { action: 'contact', customer_id: cust }, ownerJwt);
  assert.equal(k.status, 'ok', JSON.stringify(k));
  const ups = (await mockLog()).filter((x) => x.svc === 'ghl' && x.path === '/contacts/upsert').pop();
  assert.deepEqual([ups.body.firstName, ups.body.lastName, ups.body.phone], ['Rima', 'Haddad', `+1438555${four}`]);
  assert.equal((await mockLog()).filter((x) => x.svc === 'ghl' && x.path === '/conversations/messages').length, before, 'no text sent');
  assert.equal((await fn('conversation', { action: 'contact', customer_id: cust }, mechJwt)).code, 'not_found');
  // no texts for a customer who said no
  await q(`update public.customers set sms_ok = false where id = $1`, [cust]);
  assert.equal((await fn('conversation', { action: 'send', customer_id: cust, message: 'allo' }, ownerJwt)).code, 'sms_off');
  await q(`delete from public.messages where customer_id = $1`, [cust]);
});

test('« Réserver en ligne »: the services, the best moments near a truck, booked at once with the text; a new customer, then the same phone again', async () => {
  const slice0 = Math.floor(Date.now() / 600_000); // the 10-minute slice of the clock this test starts in (the brake's count)
  const dow = (await q(`select extract(dow from $1::date)::int d`, [day]))[0].d;
  const truck = randomUUID(); made.trucks.push(truck);
  await q(`insert into public.trucks (id, name, active) values ($1, 'Camion web', true)`, [truck]);
  await q(`insert into public.truck_week (truck_id, dow, ranges) values ($1, $2, '[[480,1200]]')`, [truck, dow]);
  const oil = (await q(`insert into public.services (name_fr, name_en, price_cents, duration_min) values ('Huile web', 'Oil web', 8000, 45) returning id`))[0].id;
  const off = (await q(`insert into public.services (name_fr, price_cents, duration_min, active) values ('Hors ligne', 1000, 30, false) returning id`))[0].id;
  const phone = `514 555-${String(Math.floor(1000 + Math.random() * 8999))}`;
  try {
    const info = await fn('book', { action: 'info' });
    assert.equal(info.ok, true, JSON.stringify(info));
    assert.equal(info.on, true, 'open by default (Part 23)');
    assert.ok(info.services.some((s) => s.id === oil), 'an active service is offered');
    assert.ok(!info.services.some((s) => s.id === off), 'an inactive one is not');
    // the best moments: the day the truck works, never the trucks or the minutes
    const sl = await fn('book', { action: 'slots', lat: 45.53, lng: -73.62, services: [oil], days: 14 });
    assert.equal(sl.ok, true, JSON.stringify(sl));
    const mine = sl.slots.find((s) => s.day === day && s.block === 'pm');
    assert.ok(mine, 'the afternoon of the truck’s day is offered: ' + JSON.stringify(sl.slots));
    assert.deepEqual(Object.keys(mine).sort(), ['block', 'day', 'near']);
    assert.equal((await fn('book', { action: 'slots', lat: 46.81, lng: -71.21, services: [oil] })).code, 'far', 'Québec City is out of the area');
    // the checks before anything is kept
    const form = { action: 'book', base: BASE, lang: 'fr', services: [oil], day, block: 'pm', first_name: 'Sophie', last_name: 'Web', phone,
      address: '1250 rue Graham, Mont-Royal', lat: 45.53, lng: -73.62, vehicle: { year: '2021', make: 'Toyota', model: 'RAV4' }, problem: 'Un bruit' };
    assert.equal((await fn('book', { ...form, phone: '555' })).code, 'phone');
    assert.equal((await fn('book', { ...form, services: [off] })).code, 'no_service', 'an inactive service is refused');
    const robot = await fn('book', { ...form, website: 'http://spam' });
    assert.equal(robot.ok, true); assert.equal(robot.link, null, 'a robot is told yes, nothing is kept');
    assert.equal((await q(`select count(*)::int n from public.customers where phone_digits = $1`, [phone.replace(/\D/g, '')]))[0].n, 0);
    // booked
    await clearLog();
    const r = await fn('book', form);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.ok(r.link.startsWith(BASE + 'client.html#t='));
    const [c] = await q(`select * from public.customers where phone_digits = $1`, [phone.replace(/\D/g, '')]);
    made.customers.push(c.id);
    assert.equal(c.first_name, 'Sophie'); assert.equal(c.lang, 'fr');
    const [j] = await q(`select * from public.jobs where customer_id = $1`, [c.id]);
    assert.deepEqual([j.source, j.status, j.day.toISOString?.().slice(0, 10) ?? j.day, j.block, j.truck_id, j.duration_min, j.problem], ['web', 'booked', day, 'pm', truck, 45, 'Un bruit']);
    const [v] = await q(`select * from public.vehicles where id = $1`, [j.vehicle_id]);
    assert.deepEqual([v.year, v.make, v.model], [2021, 'Toyota', 'RAV4']);
    const items = await q(`select description, unit_cents from public.job_items where job_id = $1`, [j.id]);
    assert.deepEqual(items, [{ description: 'Huile web', unit_cents: 8000 }]);
    const view = await fn('client', { action: 'view', token: tokenOf(r.link) });
    assert.equal(view.customer.first, 'Sophie', 'the link opens the customer’s page');
    const [m] = await q(`select * from public.messages where job_id = $1 and kind = 'booking'`, [j.id]);
    assert.ok(m && /Sophie/.test(m.body) && m.body.includes(r.link), 'the confirmation text, with the link');
    assert.match(m.body, /\nEstimation :\n• .+\u00a0: [\d ,]+\$\nTotal : [\d ,]+\$ \+ tx\n/, 'the online booking says the same estimate, line by line');
    assert.equal((await q(`select count(*)::int n from public.public_links where job_id = $1`, [j.id]))[0].n, 1, 'the link is kept with the booking (Part 24)');
    // the page sends the same booking again (a hiccup after the first answer): the same job, one text, a link that works
    const again = await fn('book', form);
    assert.equal(again.ok, true, JSON.stringify(again)); assert.equal(again.again, true, 'said to be the booking already made');
    assert.equal((await q(`select count(*)::int n from public.jobs where customer_id = $1`, [c.id]))[0].n, 1, 'no second job');
    assert.equal((await q(`select count(*)::int n from public.messages where job_id = $1 and kind = 'booking'`, [j.id]))[0].n, 1, 'no second text');
    assert.equal(again.text, 'already');
    assert.ok(again.link.startsWith(BASE + 'client.html#t=') && again.link !== r.link, 'a fresh link');
    assert.equal((await fn('client', { action: 'view', token: tokenOf(again.link) })).customer.first, 'Sophie', 'that opens the same page');
    // the same phone: the same customer (their file is not changed), the car found again; a third coming one is refused
    const r2 = await fn('book', { ...form, first_name: 'Autre', address: '10 rue Autre, Montréal', vehicle: { make: 'toyota', model: 'rav4' } });
    assert.equal(r2.ok, true, JSON.stringify(r2)); assert.equal(r2.again, false, 'another address: another booking');
    assert.equal((await q(`select count(*)::int n from public.customers where phone_digits = $1`, [phone.replace(/\D/g, '')]))[0].n, 1);
    assert.equal((await q(`select first_name from public.customers where id = $1`, [c.id]))[0].first_name, 'Sophie');
    assert.equal((await q(`select count(distinct vehicle_id)::int n from public.jobs where customer_id = $1`, [c.id]))[0].n, 1);
    assert.equal((await fn('book', { ...form, address: '20 rue Trois, Montréal' })).code, 'too_many');
    assert.equal((await fn('book', form)).again, true, 'the first booking sent again is still that booking, not « too_many »');
    // closed in Réglages: the page says to call
    await q(`update public.settings set booking = jsonb_set(booking, '{web,on}', 'false') where id = 1`);
    assert.equal((await fn('book', { action: 'info' })).on, false);
    assert.equal((await fn('book', { action: 'slots', lat: 45.53, lng: -73.62, services: [oil] })).code, 'web_off');
    await q(`update public.settings set booking = jsonb_set(booking, '{web,on}', 'true') where id = 1`);
    // the brake on the public « slots » (Part 24): 20 asks per 10 minutes for one visitor, then « busy ». The server counts
    // per 10-minute slice of the clock (rate_hit: floor(epoch / 600)): a run that crosses xx:x0:00 starts a new count in the
    // middle (seen on 2026-11-22 at 00:40:00: 30 asks, never « busy »), so up to 21 more asks are given, and « the earlier
    // asks count too » is only checked when the whole test stayed in one slice
    let code = null, asks = 0;
    for (; asks < 45 && code !== 'busy'; asks++) code = (await fn('book', { action: 'slots', lat: 45.53, lng: -73.62, services: [oil] })).code;
    assert.equal(code, 'busy', 'too many asks → busy (after ' + asks + ')');
    if (Math.floor(Date.now() / 600_000) === slice0) assert.ok(asks <= 20, 'the earlier asks of this test count too');
    assert.equal((await fn('book', { action: 'slots', lat: 45.53, lng: -73.62, services: [oil] })).status, 429);
    await q(`delete from public.rate_limits`);
    assert.equal((await fn('book', { action: 'slots', lat: 45.53, lng: -73.62, services: [oil] })).ok, true, 'a new window: allowed again');
    // a robot (the hidden field filled) is noted for the office, nothing else
    assert.equal((await q(`select count(*)::int n from public.activity where entity = 'web' and action = 'web_robot'`))[0].n, 1);
  } finally {
    await q(`delete from public.rate_limits`);
    await q(`update public.settings set booking = jsonb_set(booking, '{web,on}', 'true') where id = 1`);
    await q(`delete from public.job_items where service_id = any($1)`, [[oil, off]]);
    await q(`delete from public.services where id = any($1)`, [[oil, off]]);
  }
});

test('« Plages d’arrivée »: the texts and the customer’s page say the window (or « dans la journée »), the text « window », online booking by window', async (t) => {
  // needs Part 25 (jobs.win_start…, windows_switch): skipped on a database without it
  if (!(await q(`select count(*)::int n from information_schema.columns where table_schema = 'public' and table_name = 'jobs' and column_name = 'win_start'`))[0].n) { t.skip('Part 25 (fenêtres) is not in this database'); return; }
  const dow = (await q(`select extract(dow from $1::date)::int d`, [day]))[0].d;
  const truck = randomUUID(); made.trucks.push(truck);
  await q(`insert into public.trucks (id, name, active) values ($1, 'Camion plages', true)`, [truck]);
  await q(`insert into public.truck_week (truck_id, dow, ranges) values ($1, $2, '[[480,1200]]') on conflict do nothing`, [truck, dow]);
  const cust = randomUUID(); made.customers.push(cust);
  await q(`insert into public.customers (id, first_name, last_name, phone, lat, lng, lang) values ($1, 'Jean', 'Plage', '514 555-4321', 45.52, -73.62, 'fr')`, [cust]);
  const en = randomUUID(); made.customers.push(en);
  await q(`insert into public.customers (id, first_name, last_name, phone, lat, lng, lang) values ($1, 'Mary', 'Window', '514 555-4322', 45.521, -73.621, 'en')`, [en]);
  const oil = (await q(`insert into public.services (name_fr, name_en, price_cents, duration_min) values ('Huile plages', 'Oil windows', 8000, 45) returning id`))[0].id;
  const phone = `438 555-${String(Math.floor(1000 + Math.random() * 8999))}`;
  const phone2 = `438 556-${String(Math.floor(1000 + Math.random() * 8999))}`;
  const view = async (link) => fn('client', { action: 'view', token: tokenOf(link) });
  const [{ messages: texts }] = await q(`select messages from public.settings where id = 1`);   // put back as they were at the end
  try {
    // block mode: nothing new in the answers
    assert.notEqual((await fn('book', { action: 'info' })).windows, true, 'off: the page books blocks');
    const sw = await rpc('windows_switch', { p_op: randomUUID(), p_on: true }, ownerJwt);
    assert.equal(sw.ok, true, JSON.stringify(sw));

    // 1. a job with a window: « entre 14 h et 18 h » in the booking text, the moved text and the reminder; never a block's words
    const b = await rpc('book_job', { p_op: randomUUID(), p_job: { customer_id: cust, day, block: 'day', win_start: 840, duration_min: 60 }, p_items: [{ description: 'Vidange d’huile', unit_cents: 7999 }] }, ownerJwt);
    const [jw] = await q(`select block, win_start, win_end, win_flex from public.jobs where id = $1`, [b.job_id]);
    assert.deepEqual([jw.block, jw.win_start, jw.win_end, jw.win_flex], ['day', 840, 1080, false]);
    const n = await fn('notify', { kind: 'booking', job_id: b.job_id, base: BASE }, ownerJwt);
    assert.match(n.message, /^Bonjour Jean, votre rendez-vous avec .+ est confirmé : [^\n]+, entre 14 h et 18 h\.\n\nEstimation :\n• Vidange d’huile : 79,99 \$\nTotal : 79,99 \$ \+ tx\n/, n.message);
    assert.doesNotMatch(n.message, /matin|après-midi|le soir|\(entre/);
    const mv = await fn('notify', { kind: 'moved', job_id: b.job_id, base: BASE, resend: true }, ownerJwt);   // Part 28: just told these hours by the booking text, so asked again
    assert.match(mv.message, /a changé : [^\n]+, entre 14 h et 18 h\. Détails : /, mv.message);
    const rm = await fn('notify', { kind: 'reminder', job_id: b.job_id, base: BASE }, ownerJwt);
    assert.match(rm.message, /vient demain, [^\n]+, entre 14 h et 18 h\. Pour changer/, rm.message);
    // the customer's page: the window as its hours, not flexible
    const v = await view(n.link);
    assert.deepEqual([v.job.block, v.job.start, v.job.end, v.job.flex], ['day', 840, 1080, false], JSON.stringify(v.job));
    // in English
    const be = await rpc('book_job', { p_op: randomUUID(), p_job: { customer_id: en, day, block: 'day', win_start: 840, duration_min: 30 }, p_items: [{ description: 'Oil change', unit_cents: 7999 }] }, ownerJwt);
    const ne = await fn('notify', { kind: 'booking', job_id: be.job_id, base: BASE }, ownerJwt);
    assert.match(ne.message, /is confirmed: [^\n]+, between 2 p\.m\. and 6 p\.m\.\n\nEstimate:/, ne.message);

    // 2. a flexible job: « dans la journée ; … », no window text yet, the page says flexible
    const f = await rpc('book_job', { p_op: randomUUID(), p_job: { customer_id: cust, day, block: 'day', win_flex: true, duration_min: 30 }, p_items: [{ description: 'Inspection', unit_cents: 4000 }] }, ownerJwt);
    const [jf] = await q(`select block, win_start, win_end, win_flex from public.jobs where id = $1`, [f.job_id]);
    assert.deepEqual([jf.block, jf.win_start, jf.win_end, jf.win_flex], ['day', null, null, true], 'two days ahead: no window yet');
    const nf = await fn('notify', { kind: 'booking', job_id: f.job_id, base: BASE }, ownerJwt);
    assert.match(nf.message, /est confirmé : [^\n]+, dans la journée ; nous vous confirmons la veille une plage de 4 heures\.\n\nEstimation :/, nf.message);
    assert.equal((await fn('notify', { kind: 'window', job_id: f.job_id, base: BASE }, ownerJwt)).code, 'no_window');
    const vf = await view(nf.link);
    assert.deepEqual([vf.job.block, vf.job.start, vf.job.end, vf.job.flex], ['day', null, null, true], JSON.stringify(vf.job));

    // 3. its window is fixed (what lock_windows does): the text « window », once for the same window, its own switch
    await q(`update public.jobs set win_start = 600, win_end = 840 where id = $1`, [f.job_id]);
    await q(`update public.settings set messages = messages #- '{fr,window}' #- '{en,window}' #- '{on,window}' where id = 1`);   // no text in the settings: the function's own
    await clearLog();
    const w = await fn('notify', { kind: 'window', job_id: f.job_id, base: BASE }, ownerJwt);
    assert.match(w.message, /^Bonjour Jean, votre plage d’arrivée est confirmée : Mécanique Mobile H\.I\.S vient [^\n]+, entre 10 h et 14 h\. Pour changer : /, JSON.stringify(w));
    assert.equal(w.status, 'sent', JSON.stringify(w));
    assert.equal((await mockLog()).filter((x) => x.svc === 'ghl' && x.path === '/conversations/messages').length, 1);
    assert.equal((await q(`select count(*)::int n from public.messages where job_id = $1 and kind = 'window' and status = 'sent'`, [f.job_id]))[0].n, 1);
    assert.equal((await fn('notify', { kind: 'window', job_id: f.job_id, base: BASE }, ownerJwt)).status, 'already', 'the same window is told once');
    assert.equal((await fn('notify', { kind: 'window', job_id: f.job_id, base: BASE, resend: true }, ownerJwt)).status, 'sent', 'unless asked again');
    await q(`update public.jobs set win_start = 660, win_end = 900 where id = $1`, [f.job_id]);
    assert.match((await fn('notify', { kind: 'window', job_id: f.job_id, base: BASE }, ownerJwt)).message, /entre 11 h et 15 h\. Pour changer : /, 'another window is a new text');
    // the garage's own text and words ({plage}, {jour}); switched off: written, not sent
    await q(`update public.settings set messages = jsonb_set(jsonb_set(messages, '{fr,window}', '"Plage : {jour}, {plage}. {telephone}"'), '{on,window}', 'false') where id = 1`);
    const wq = await fn('notify', { kind: 'window', job_id: f.job_id, base: BASE, resend: true }, ownerJwt);
    assert.equal(wq.status, 'quiet', JSON.stringify(wq));
    assert.match(wq.message, /^Plage : .+, entre 11 h et 15 h\. 438 901-6606$/);
    // a block's job has no window text; a stranger cannot ask
    assert.equal((await fn('notify', { kind: 'window', job_id: randomUUID(), base: BASE }, ownerJwt)).ok, false);
    assert.equal((await fn('notify', { kind: 'window', job_id: f.job_id, base: BASE })).ok, false, 'signed out: refused');

    // 4. online booking by window
    const info = await fn('book', { action: 'info' });
    assert.equal(info.windows, true, JSON.stringify(info));
    const sl = await fn('book', { action: 'slots', lat: 45.53, lng: -73.62, services: [oil], days: 14 });
    assert.equal(sl.ok, true, JSON.stringify(sl));
    const mine = sl.slots.find((s) => s.day === day);
    assert.ok(mine, 'the truck’s day is offered: ' + JSON.stringify(sl.slots));
    assert.deepEqual(Object.keys(mine).sort(), ['block', 'day', 'near', 'win_end', 'win_start'], 'the day and its window; never the trucks or the minutes');
    assert.deepEqual([mine.block, mine.win_end - mine.win_start], ['day', 240]);
    const form = { action: 'book', base: BASE, lang: 'fr', services: [oil], day, block: 'day', win_start: mine.win_start, first_name: 'Sophie', last_name: 'Plage', phone,
      address: '1250 rue Graham, Mont-Royal', lat: 45.53, lng: -73.62, vehicle: { year: '2021', make: 'Toyota', model: 'RAV4' } };
    const r = await fn('book', form);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual([r.block, r.win_start, r.win_end, r.flex], ['day', mine.win_start, mine.win_end, false], JSON.stringify(r));
    const [c1] = await q(`select id from public.customers where phone_digits = $1`, [phone.replace(/\D/g, '')]); made.customers.push(c1.id);
    const [m1] = await q(`select body from public.messages where customer_id = $1 and kind = 'booking' order by created_at desc limit 1`, [c1.id]);
    assert.match(m1.body, /est confirmé : [^\n]+, entre \d+ h(?: \d\d)? et \d+ h(?: \d\d)?\.\n\nEstimation :/, m1.body);
    // free all day
    const rf = await fn('book', { ...form, win_start: undefined, win_flex: true, phone: phone2, first_name: 'Olivier' });
    assert.equal(rf.ok, true, JSON.stringify(rf));
    assert.deepEqual([rf.block, rf.win_start, rf.win_end, rf.flex], ['day', null, null, true], JSON.stringify(rf));
    const [c2] = await q(`select id from public.customers where phone_digits = $1`, [phone2.replace(/\D/g, '')]); made.customers.push(c2.id);
    const [j2] = await q(`select win_flex, win_start from public.jobs where customer_id = $1`, [c2.id]);
    assert.deepEqual([j2.win_flex, j2.win_start], [true, null]);
    const [m2] = await q(`select body from public.messages where customer_id = $1 and kind = 'booking' order by created_at desc limit 1`, [c2.id]);
    assert.match(m2.body, /dans la journée ; nous vous confirmons la veille une plage de 4 heures\./, m2.body);
    // a window that cannot be kept (a start outside every truck's day): `window_full`, nothing booked
    // (the exact refusal is the database's: see tests/db; the function only passes its code on)
  } finally {
    await q(`delete from public.rate_limits`);
    try { await rpc('windows_switch', { p_op: randomUUID(), p_on: false }, ownerJwt); } catch { await q(`update public.settings set booking = booking - 'windows_on' where id = 1`); }
    await q(`update public.settings set messages = $1::jsonb where id = 1`, [JSON.stringify(texts)]);
    await q(`delete from public.messages where customer_id = any($1)`, [made.customers]);
    await q(`delete from public.job_items where service_id = $1`, [oil]);
    await q(`delete from public.services where id = $1`, [oil]);
  }
});

/* ---------- Muse (Part 31) replaces 🤖 Hermes: Hermes is gone; the fakes Muse's tests talk to answer like the real services ---------- */
test('🤖 Hermes is gone (Part 31): its function answers 404, its table is no more; « muse » is there in its place', async () => {
  const r = await fetch(`${API}/functions/v1/hermes`, { method: 'POST', headers: { apikey: K.anon, authorization: `Bearer ${ownerJwt}`, 'content-type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 404);
  assert.equal((await q(`select to_regclass('public.hermes_questions')::text t`))[0].t, null);
  const v = await fetch(`${API}/functions/v1/muse?version`);
  assert.equal(v.status, 200);
  assert.equal((await v.json()).ok, true);
});

const metaAsk = (body, key = 'mk-test', signal) => fetch(`${MOCK}/meta/v1/chat/completions`, { method: 'POST', signal, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
const turns = (t) => fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(t) }).then((r) => r.json());
const control = (qs) => fetch(`${MOCK}/control?${qs}`).then((r) => r.json());
/** an answer read to its end, or until the connection was cut */
async function readAll(r) {
  const reader = r.body.getReader(), dec = new TextDecoder();
  let text = '', broke = false;
  try { for (;;) { const { done, value } = await reader.read(); if (done) break; text += dec.decode(value, { stream: true }); } } catch { broke = true; }
  return { text, broke };
}
/** the « data: » lines of a stream (each event one line, then a blank line) */
const dataOf = (text) => text.split('\n\n').filter(Boolean).map((b) => { assert.match(b, /^data: /, 'one « data: » line an event'); return b.slice(6); });
const ASK = { model: 'muse-spark-1.3', stream: true, stream_options: { include_usage: true }, store: false,
  messages: [{ role: 'developer', content: 'Règles' }, { role: 'user', content: 'Quels sont les rendez-vous de demain ?' }],
  tools: [{ type: 'function', function: { name: 'agenda', parameters: { type: 'object' } } }, { type: 'function', function: { name: 'find_customer', parameters: { type: 'object' } } }] };

test('the fake Meta (Muse) streams like the real answers recorded on 2026-12-10: role first, words in pieces, tool calls by index, usage on the last chunk, [DONE]', async () => {
  await turns({ clear: true });
  try {
    // words first, then two calls at once (muse/fixtures/meta-stream_tools.json)
    const said = 'Je récupère les rendez-vous de demain et le client Tremblay.';
    assert.deepEqual(await turns({ text: said, tools: [{ name: 'agenda', arguments: { from: '2026-12-11', to: '2026-12-11' } }, { name: 'find_customer', arguments: { text: 'Tremblay' } }] }), { queued: 1 });
    await clearLog();
    let r = await metaAsk(ASK);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'text/event-stream');
    assert.equal(r.headers.get('x-ratelimit-limit-requests'), '3000');
    assert.ok(r.headers.get('x-request-id'));
    let lines = dataOf((await readAll(r)).text);
    assert.equal(lines.pop(), '[DONE]', 'the end');
    let chunks = lines.map((l) => JSON.parse(l));
    for (const c of chunks) {
      assert.deepEqual(Object.keys(c).filter((k) => k !== 'usage'), ['id', 'choices', 'created', 'model', 'service_tier', 'object'], 'the keys of a real chunk, in order');
      assert.deepEqual([c.id, c.object, c.model, c.service_tier, c.choices.length], [chunks[0].id, 'chat.completion.chunk', 'muse-spark-1.3', 'default', 1]);
      assert.deepEqual(Object.keys(c.choices[0]), ['delta', 'finish_reason', 'index']);
      assert.equal(c.choices[0].index, 0);
      assert.ok(!('reasoning_content' in c.choices[0].delta), 'Meta streams no reasoning');
    }
    assert.match(chunks[0].id, /^chatcmpl-/);
    assert.equal(chunks[0].choices[0].delta.role, 'assistant', 'the first chunk carries the role, with words');
    assert.ok(chunks[0].choices[0].delta.content);
    assert.ok(chunks.slice(1).every((c) => !('role' in c.choices[0].delta)));
    const words = chunks.map((c) => c.choices[0].delta.content).filter((x) => x != null);
    assert.ok(words.length > 2, 'in pieces');
    assert.equal(words.join(''), said);
    const pieces = chunks.flatMap((c) => c.choices[0].delta.tool_calls || []);
    const heads = pieces.filter((p) => p.id);
    assert.deepEqual(heads.map((p) => [p.index, p.type, p.function.name, p.function.arguments]), [[0, 'function', 'agenda', ''], [1, 'function', 'find_customer', '']]);
    assert.ok(heads.every((p) => /^call_[0-9a-f]{32}$/.test(p.id)));
    for (const p of pieces.filter((x) => !x.id)) assert.deepEqual([Object.keys(p), Object.keys(p.function)], [['index', 'function'], ['arguments']], 'the next pieces: index and a piece of the arguments');
    const args = (i) => pieces.filter((p) => p.index === i).map((p) => p.function.arguments).join('');
    assert.ok(pieces.filter((p) => p.index === 0 && !p.id).length >= 2, 'the arguments in pieces');
    assert.deepEqual(JSON.parse(args(0)), { from: '2026-12-11', to: '2026-12-11' });
    assert.deepEqual(JSON.parse(args(1)), { text: 'Tremblay' });
    const end = chunks.at(-1);
    assert.deepEqual(end.choices[0], { delta: {}, finish_reason: 'tool_calls', index: 0 });
    assert.deepEqual(Object.keys(end.usage), ['completion_tokens', 'prompt_tokens', 'total_tokens', 'completion_tokens_details', 'prompt_tokens_details']);
    assert.equal(end.usage.total_tokens, end.usage.prompt_tokens + end.usage.completion_tokens);
    assert.ok(chunks.slice(0, -1).every((c) => c.choices[0].finish_reason === null && !c.usage), 'usage on the LAST chunk only');
    let sent = (await mockLog()).filter((l) => l.svc === 'meta');
    assert.equal(sent.length, 1);
    assert.deepEqual([sent[0].auth, sent[0].stream, sent[0].body.messages[1].content], ['Bearer mk-test', true, 'Quels sont les rendez-vous de demain ?']);
    assert.deepEqual(sent[0].usage, end.usage, 'the log says what was counted');
    // the results come back (assistant with its calls, one tool message each); nothing queued: « Réponse à : <the question> »
    const calls = heads.map((p) => ({ id: p.id, type: 'function', function: { name: p.function.name, arguments: args(p.index) } }));
    const after = { ...ASK, messages: [...ASK.messages, { role: 'assistant', content: null, tool_calls: calls },
      { role: 'tool', tool_call_id: calls[0].id, content: '{"ok":true,"jobs":[]}' }, { role: 'tool', tool_call_id: calls[1].id, content: '{"ok":true}' }] };
    r = await metaAsk(after);
    chunks = dataOf((await readAll(r)).text).slice(0, -1).map((l) => JSON.parse(l));
    assert.equal(chunks.map((c) => c.choices[0].delta.content ?? '').join(''), 'Réponse à : Quels sont les rendez-vous de demain ?');
    assert.equal(chunks.at(-1).choices[0].finish_reason, 'stop');
    // what Meta refuses (400): a tool message that answers no call; a call left without its tool message
    r = await metaAsk({ ...ASK, messages: [...ASK.messages, { role: 'tool', tool_call_id: 'call_x', content: '{}' }] });
    assert.equal(r.status, 400);
    assert.equal((await r.json()).error.type, 'invalid_request_error');
    r = await metaAsk({ ...ASK, messages: [...ASK.messages, { role: 'assistant', content: null, tool_calls: calls }, { role: 'user', content: 'et ?' }] });
    assert.equal(r.status, 400);
    // a picture counts as a fixed price, never its bytes
    await turns({ text: 'Je vois un pneu.' });
    r = await metaAsk({ ...ASK, stream: false, messages: [{ role: 'user', content: [{ type: 'text', text: 'Quoi ?' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + 'A'.repeat(400000) } }] }] });
    const one = await r.json();
    assert.ok(one.usage.prompt_tokens < 2000, JSON.stringify(one.usage));
    // stream:false: one « chat.completion » (muse/fixtures/meta-maxtok.json)
    assert.deepEqual(Object.keys(one), ['id', 'choices', 'created', 'model', 'service_tier', 'object', 'usage']);
    assert.deepEqual(one.choices[0], { finish_reason: 'stop', index: 0, message: { content: 'Je vois un pneu.', refusal: null, role: 'assistant' }, logprobs: null });
    await turns({ tools: [{ name: 'moments', arguments: '{"services":["huile"]' }] });
    const tc = await (await metaAsk({ ...ASK, stream: false })).json();
    assert.equal(tc.choices[0].finish_reason, 'tool_calls');
    assert.deepEqual([tc.choices[0].message.content, tc.choices[0].message.tool_calls[0].function], [null, { name: 'moments', arguments: '{"services":["huile"]' }], 'arguments given as a string go as they are');
  } finally {
    await turns({ clear: true });
  }
});

test('the fake Meta\'s faults: a wrong key, billing, busy (Retry-After), down, a server error for one request, and the broken streams', async () => {
  await turns({ clear: true });
  const fault = async (r) => ({ status: r.status, retry: r.headers.get('retry-after'), error: (await r.json()).error });
  try {
    let f = await fault(await metaAsk(ASK, 'mk-wrong'));
    assert.deepEqual([f.status, f.error.type], [401, 'authentication_error']);
    await control('muse=billing');
    f = await fault(await metaAsk(ASK));
    assert.deepEqual([f.status, f.error.type, f.error.code], [402, 'billing_error', 'billing_not_configured']);
    await control('muse=busy&muse_retry=3');
    await turns({ text: 'gardé' });
    f = await fault(await metaAsk(ASK));
    assert.deepEqual([f.status, f.retry, f.error.type], [429, '3', 'rate_limit_error']);
    await control('muse=down&muse_retry=1');
    f = await fault(await metaAsk(ASK));
    assert.deepEqual([f.status, f.retry], [503, '1']);
    await control('muse=ok');
    assert.equal((await control('')).muse_queued, 1, 'a refused request takes no turn');
    await turns({ clear: true });
    // one request answered 500, the next one fine (« 500 → one retry »)
    await turns([{ mode: 'server' }, { text: 'Bonjour.' }]);
    assert.equal((await metaAsk(ASK)).status, 500);
    let r = await metaAsk(ASK);
    assert.equal(dataOf((await readAll(r)).text).slice(0, -2).map((l) => JSON.parse(l).choices[0].delta.content).join(''), 'Bonjour.');
    // the streams that end badly
    const streamed = async (mode) => { await control('muse=' + mode); await turns({ text: 'Une réponse assez longue pour plusieurs morceaux.' }); return readAll(await metaAsk(ASK)); };
    let s = await streamed('filter');
    assert.equal(JSON.parse(dataOf(s.text).at(-2)).choices[0].finish_reason, 'content_filter');
    s = await streamed('legacy');
    assert.equal(JSON.parse(dataOf(s.text).at(-2)).choices[0].finish_reason, 'function_call');
    s = await streamed('nofinish');
    let lines = dataOf(s.text);
    assert.equal(lines.pop(), '[DONE]');
    assert.ok(lines.every((l) => JSON.parse(l).choices[0].finish_reason === null && !JSON.parse(l).usage), 'no finish_reason, no usage');
    s = await streamed('error_line');
    lines = dataOf(s.text);
    assert.ok(JSON.parse(lines.at(-1)).error, 'an { error } line last');
    assert.ok(!lines.includes('[DONE]') && lines.length > 1, 'words before it, no [DONE]');
    s = await streamed('midstream');
    assert.ok(s.text.includes('data: '), 'some words came');
    assert.ok(!s.text.includes('[DONE]') && !s.text.includes('finish_reason":"stop'), 'then the connection is cut');
    s = await streamed('refusal');
    lines = dataOf(s.text).slice(0, -2).map((l) => JSON.parse(l).choices[0].delta);
    assert.equal(lines.map((d) => d.refusal).join(''), 'Une réponse assez longue pour plusieurs morceaux.');
    assert.ok(lines.every((d) => !('content' in d)));
    // slow first event: the headers at once, then silence
    await control('muse=slow_first&muse_first_ms=600');
    const t0 = Date.now();
    r = await metaAsk(ASK);
    assert.ok(Date.now() - t0 < 500, 'the headers come at once');
    await readAll(r);
    assert.ok(Date.now() - t0 >= 600, 'the first event after the wait');
    // « Arrêter »: the caller closes the connection; the fake notes it
    await control('muse=ok&muse_ms=150');
    await turns({ text: 'x'.repeat(240) });
    await clearLog();
    const ac = new AbortController();
    r = await metaAsk(ASK, 'mk-test', ac.signal);
    await r.body.getReader().read();
    ac.abort();
    await new Promise((ok) => setTimeout(ok, 500));
    const entry = (await mockLog()).filter((l) => l.svc === 'meta').at(-1);
    assert.equal(entry.aborted, true);
  } finally {
    await control('muse=ok&muse_ms=0&muse_first_ms=8000&muse_retry=1');
    await turns({ clear: true });
  }
});

test('the fake Photon knows Laval, Longueuil, Terrebonne and Sherbrooke, keeps the layers asked, logs the words; the fake GoHighLevel holds who wrote when', async () => {
  try {
    await clearLog();
    let r = await fetch(`${MOCK}/photon/api/?q=${encodeURIComponent('Laval, Québec')}&layer=city&layer=district&layer=locality&lat=45.5&lon=-73.65&limit=1&lang=fr`);
    const laval = await r.json();
    assert.equal(laval.type, 'FeatureCollection');
    assert.deepEqual(laval.features.map((f) => [f.properties.name, f.properties.type, f.properties.state, f.geometry.type, f.geometry.coordinates]),
      [['Laval', 'city', 'Québec', 'Point', [-73.7124, 45.6066]]]);
    assert.deepEqual((await mockLog()).filter((l) => l.svc === 'photon').map((l) => [l.q, l.layer]), [['Laval, Québec', ['city', 'district', 'locality']]]);
    for (const [q2, name] of [['longueuil quebec', 'Longueuil'], ['Terrebonne, Québec', 'Terrebonne'], ['Sherbrooke, Québec', 'Sherbrooke']]) {
      assert.deepEqual((await (await fetch(`${MOCK}/photon/api/?q=${encodeURIComponent(q2)}`)).json()).features.map((f) => f.properties.name), [name]);
    }
    assert.deepEqual((await (await fetch(`${MOCK}/photon/api/?q=Mars`)).json()).features, []);
    assert.deepEqual((await (await fetch(`${MOCK}/photon/api/?q=Laval&layer=street`)).json()).features, [], 'a layer it is not');
    await control('photon=down');
    assert.equal((await fetch(`${MOCK}/photon/api/?q=Laval`)).status, 503);
  } finally { await control('photon=ok'); }
  // GoHighLevel: an answer of a person from GoHighLevel itself, an old text, the newest first, `limit` at most
  const pit = { authorization: 'Bearer pit-x', 'content-type': 'application/json' };
  const cid = 'ct_15145559876';
  const post = (path, b) => fetch(`${MOCK}/ghl/${path}`, { method: 'POST', headers: pit, body: JSON.stringify(b) }).then((x) => x.json());
  try {
    await post('_reply', { contactId: cid, body: 'Bonjour, une huile jeudi ?', at: new Date(Date.now() - 40 * 60000).toISOString() });
    const out = await post('_reply', { contactId: cid, body: 'Oui, à jeudi.', direction: 'outbound', at: new Date(Date.now() - 20 * 60000).toISOString() });
    assert.match(out.id, /^msg_/);
    await post('_reply', { contactId: cid, body: 'Merci' });
    const read = await (await fetch(`${MOCK}/ghl/conversations/cv_${cid}/messages?limit=2`, { headers: pit })).json();
    assert.deepEqual(read.messages.messages.map((m) => [m.direction, m.body]), [['inbound', 'Merci'], ['outbound', 'Oui, à jeudi.']]);
    await post('_clear', { contactId: cid });
    assert.deepEqual((await (await fetch(`${MOCK}/ghl/conversations/cv_${cid}/messages`, { headers: pit })).json()).messages.messages, []);
  } finally { await post('_clear', { contactId: cid }); }
});

test('« Appel entrant » from GoHighLevel: the owner gets the address; a call posted there is noted with the number and the name; only an owner who switched the calls on for their account reads it', async () => {
  const email = `meca-${randomUUID().slice(0, 6)}@test.local`;
  const mech = await adminUser(email, 'motdepasse-2');
  await q(`insert into public.staff (id, full_name, short_name, roles, email) values ($1, 'Saleh', 'Saleh', '{owner,mechanic}', $2)`, [mech, email]);
  const mechJwt = (await signIn(email, 'motdepasse-2')).access_token;
  try {
    // a mechanic does not branch the calls
    const plain = `meca-${randomUUID().slice(0, 6)}@test.local`;
    const plainId = await adminUser(plain, 'motdepasse-3');
    await q(`insert into public.staff (id, full_name, short_name, roles, email) values ($1, 'Adam', 'Adam', '{mechanic}', $2)`, [plainId, plain]);
    assert.equal((await fn('ring', { action: 'link' }, (await signIn(plain, 'motdepasse-3')).access_token)).code, 'not_allowed');
    const a = await fn('ring', { action: 'link' }, ownerJwt);
    assert.match(a.url, /\/functions\/v1\/ring\?k=[\w-]{20,}$/, JSON.stringify(a));
    assert.equal((await fn('ring', { action: 'link' }, ownerJwt)).url, a.url, 'the same address the second time');
    const key = new URL(a.url).searchParams.get('k');
    const post = async (k, body) => { const r = await fetch(`${API}/functions/v1/ring?k=${k}`, { method: 'POST', headers: { apikey: K.anon, 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
    // GoHighLevel's usual body: the contact's fields flat
    assert.equal((await post(key, { contact_id: 'abc', first_name: 'Nadia', last_name: 'Roy', phone: '+14385550162' })).ok, true);
    assert.equal((await post('wrong-key-wrong-key-wrong-key', { phone: '+14385550162' })).code, 'bad_key');
    assert.equal((await post(key, { first_name: 'Sans', last_name: 'Numéro' })).code, 'no_phone');
    const rows = await q(`select phone, name from public.incoming_calls order by at desc`);
    assert.deepEqual(rows.map((r) => [r.phone, r.name]), [['+14385550162', 'Nadia Roy']]);
    // nobody switched the calls on: no owner reads them. The owner switches them on for his account (« Recevoir les appels dans
    // mon compte »): he reads them; the other owner still does not
    const read = async (jwt) => (await fetch(`${API}/rest/v1/incoming_calls?select=phone,name`, { headers: { apikey: K.anon, authorization: `Bearer ${jwt}` } })).json();
    assert.equal((await read(ownerJwt)).length, 0);
    const on = await fetch(`${API}/rest/v1/rpc/update_me`, { method: 'POST', headers: { apikey: K.anon, authorization: `Bearer ${ownerJwt}`, 'content-type': 'application/json' }, body: JSON.stringify({ p_patch: { prefs: { calls: true } } }) });
    assert.ok(on.ok, 'update_me: ' + on.status + ' ' + (await on.clone().text()));
    assert.equal((await read(ownerJwt)).length, 1);
    assert.equal((await read(mechJwt)).length, 0);
    // nobody changes the address from the app: it stays the same
    assert.equal((await fn('ring', { action: 'link', renew: true }, ownerJwt)).code, 'not_allowed');
    assert.equal((await fn('ring', { action: 'link' }, ownerJwt)).url, a.url);
    // « Essayer »: a pretend call
    assert.equal((await fn('ring', { action: 'test' }, ownerJwt)).ok, true);
    assert.equal((await q(`select count(*)::int as n from public.incoming_calls where name = 'Client TEST'`))[0].n, 1);
  } finally {
    await q(`delete from public.incoming_calls`);
    await q(`delete from public.secrets where key = 'call_hook'`);
    await q(`delete from public.rate_limits where key = 'ring'`);
    await q(`update public.staff set prefs = prefs - 'calls' where id = $1`, [owner]);
  }
});

test('« Texto entrant » from GoHighLevel: a text posted at the address with « &t=sms » is noted with the number, the name and the words; only the owner reads it and answers a number with no file', async () => {
  const email = `meca-${randomUUID().slice(0, 6)}@test.local`;
  const mech = await adminUser(email, 'motdepasse-2');
  await q(`insert into public.staff (id, full_name, short_name, roles, email) values ($1, 'Saleh', 'Saleh', '{mechanic}', $2)`, [mech, email]);
  const mechJwt = (await signIn(email, 'motdepasse-2')).access_token;
  try {
    const a = await fn('ring', { action: 'link' }, ownerJwt);
    assert.equal(a.text_url, `${a.url}&t=sms`, JSON.stringify(a));
    const key = new URL(a.url).searchParams.get('k');
    const post = async (k, body, t = '&t=sms') => { const r = await fetch(`${API}/functions/v1/ring?k=${k}${t}`, { method: 'POST', headers: { apikey: K.anon, 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
    // GoHighLevel's « customer replied » body: the contact's fields flat, the words in message.body
    assert.equal((await post(key, { contact_id: 'abc', full_name: 'Nadia Roy', phone: '+14385550162', message: { type: 2, body: 'Avez-vous une place demain ?' } })).ok, true);
    // the words given as custom data, and a text with no words at all (the app reads the conversation itself)
    assert.equal((await post(key, { phone: '+14385550163', customData: { message: 'Bonjour' } })).ok, true);
    assert.equal((await post(key, { phone: '+14385550164' })).ok, true);
    assert.equal((await post('wrong-key-wrong-key-wrong-key', { phone: '+14385550162', message: { body: 'x' } })).code, 'bad_key');
    assert.equal((await post(key, { message: { body: 'sans numéro' } })).code, 'no_phone');
    const rows = await q(`select phone, name, body from public.incoming_texts order by phone`);
    assert.deepEqual(rows.map((r) => [r.phone, r.name, r.body]), [['+14385550162', 'Nadia Roy', 'Avez-vous une place demain ?'], ['+14385550163', null, 'Bonjour'], ['+14385550164', null, '']]);
    assert.equal((await q(`select count(*)::int as n from public.incoming_calls`))[0].n, 0, 'a text is not a call');
    // only an owner who switched the texts on for their own account reads them; a mechanic never does, even with the switch
    const read = async (jwt) => (await fetch(`${API}/rest/v1/incoming_texts?select=phone,body`, { headers: { apikey: K.anon, authorization: `Bearer ${jwt}` } })).json();
    assert.equal((await read(ownerJwt)).length, 0, 'an owner who did not ask for the texts sees none');
    await q(`update public.staff set prefs = prefs || '{"texts": true}' where 'owner' = any(roles) or id = $1`, [mech]);
    assert.equal((await read(ownerJwt)).length, 3);
    assert.equal((await read(mechJwt)).length, 0);
    // the alert while the app is closed: the garage's public key for the owner only; a device gives its address (its own
    // row only, an owner only); a new text is then sent there encrypted and signed; a device that left is forgotten
    assert.equal((await fn('ring', { action: 'push-key' }, mechJwt)).code, 'not_allowed');
    const pk = await fn('ring', { action: 'push-key' }, ownerJwt);
    assert.match(pk.key, /^[\w-]{80,}$/, JSON.stringify(pk));
    assert.equal((await fn('ring', { action: 'push-key' }, ownerJwt)).key, pk.key, 'the same key the second time');
    const dev = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const b64u = (b) => Buffer.from(b).toString('base64url');
    const keys = { p256dh: b64u(await crypto.subtle.exportKey('raw', dev.publicKey)), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) };
    const add = async (jwt, endpoint) => (await fetch(`${API}/rest/v1/push_subs`, { method: 'POST', headers: { apikey: K.anon, authorization: `Bearer ${jwt}`, 'content-type': 'application/json' }, body: JSON.stringify({ endpoint, ...keys }) })).status;
    assert.equal(await add(mechJwt, `${MOCK}/push/meca`), 403, 'only an owner asks for the alert');
    assert.equal(await add(ownerJwt, `${MOCK}/push/phone-1`), 201);
    assert.equal(await add(ownerJwt, `${MOCK}/push/gone`), 201);
    const mine = async (jwt) => (await fetch(`${API}/rest/v1/push_subs?select=endpoint`, { headers: { apikey: K.anon, authorization: `Bearer ${jwt}` } })).json();
    assert.equal((await mine(ownerJwt)).length, 2);
    assert.equal((await mine(mechJwt)).length, 0, 'nobody sees another person’s devices');
    await fetch(`${MOCK}/log/clear`);
    assert.equal((await post(key, { full_name: 'Nadia Roy', phone: '+14385550162', message: { body: 'Finalement, après-midi ?' } })).ok, true);
    const pushes = (await mockLog()).filter((x) => x.svc === 'push');
    assert.deepEqual(pushes.map((x) => x.path).sort(), ['/gone', '/phone-1']);
    assert.ok(pushes.every((x) => /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/.test(x.auth) && x.auth.endsWith(pk.key) && x.encoding === 'aes128gcm' && x.bytes > 100), JSON.stringify(pushes));
    assert.deepEqual((await q(`select endpoint from public.push_subs`)).map((r) => r.endpoint), [`${MOCK}/push/phone-1`], 'the device that left is forgotten');
    // the owner stops taking the texts: no more alert
    await q(`update public.staff set prefs = prefs - 'texts' where 'owner' = any(roles)`);
    await fetch(`${MOCK}/log/clear`);
    assert.equal((await post(key, { phone: '+14385550162', message: { body: 'Allo ?' } })).ok, true);
    assert.equal((await mockLog()).filter((x) => x.svc === 'push').length, 0);
    await q(`update public.staff set prefs = prefs || '{"texts": true}' where 'owner' = any(roles)`);
    await q(`delete from public.incoming_texts where body in ('Finalement, après-midi ?', 'Allo ?')`);
    // « Essayer »: a pretend text
    assert.equal((await fn('ring', { action: 'test', kind: 'text' }, ownerJwt)).ok, true);
    assert.equal((await q(`select count(*)::int as n from public.incoming_texts where name = 'Client TEST' and body <> ''`))[0].n, 1);
    // the conversation with a number that has no file: the owner only (GoHighLevel is the tests' pretend one)
    await fn('team', { action: 'secrets-set', ghl_token: 'pit-abcdef1234567890', ghl_location: 'LOC12345678' }, ownerJwt);
    assert.equal((await fn('conversation', { action: 'get', phone: '+14385550162' }, mechJwt)).code, 'not_allowed');
    assert.equal((await fn('conversation', { action: 'send', phone: '+14385550162', message: 'Oui' }, mechJwt)).code, 'not_allowed');
    assert.equal((await fn('conversation', { action: 'get', phone: '438555' }, ownerJwt)).code, 'no_phone');
    const got = await fn('conversation', { action: 'get', phone: '+14385550162' }, ownerJwt);
    assert.equal(got.status, 'ok', JSON.stringify(got));
    assert.ok(Array.isArray(got.messages));
    assert.equal((await fn('conversation', { action: 'send', phone: '+14385550162', message: '' }, ownerJwt)).code, 'empty');
    assert.equal((await fn('conversation', { action: 'send', phone: '438 555-0162', message: 'Oui, demain matin.' }, ownerJwt)).status, 'sent');
    const log = await mockLog();
    assert.ok(log.some((x) => x.svc === 'ghl' && x.path === '/contacts/upsert' && /4385550162/.test(String(x.body?.phone))), 'the number goes to GoHighLevel');
    assert.equal(log.filter((x) => x.svc === 'ghl' && x.path === '/conversations/messages').pop()?.body?.message, 'Oui, demain matin.');
    const kept = await q(`select to_addr, body, status, customer_id from public.messages where kind = 'chat' and to_addr = '+14385550162'`);
    assert.deepEqual(kept.map((r) => [r.body, r.status, r.customer_id]), [['Oui, demain matin.', 'sent', null]]);
  } finally {
    await q(`update public.staff set prefs = prefs - 'texts'`);
    await q(`delete from public.push_subs`);
    await q(`delete from public.secrets where key like 'vapid%'`);
    await q(`delete from public.messages where kind = 'chat' and to_addr = '+14385550162'`);
    await q(`delete from public.incoming_texts`);
    await q(`delete from public.secrets where key = 'call_hook'`);
    await q(`delete from public.rate_limits where key in ('ring', 'ring:text')`);
  }
});

