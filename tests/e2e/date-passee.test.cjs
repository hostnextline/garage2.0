// « Choisir une date » (Part 32; Hassan, 2026-12-25: « make it able to take an apt any date (including past dates) »), end to
// end on a phone: the real app, the real local server, « Plages d'arrivée » on (as live), then the blocks.
//   node --test tests/e2e/date-passee.test.cjs   (Linux stack)
const { test, before, after } = require('node:test');
const d = require('./deplacer.helpers.cjs');
const { x, h, assert } = d;
const { PW, flat, until } = x;
const OIL = '5e7a0000-0000-4000-8000-000000000001', TRUCK = '7c1a0000-0000-4000-8000-000000000001';
const EMAIL = `nadia.passe.${Date.now()}@test.local`;   // its own at each run (the copy keeps the old sign-ins)
const who = {}; let counts0, julie, other;
const day = (n) => h.sql(`select (public.local_today() + (${n}))::text`);
const jobsOf = (c) => x.json(`select coalesce(json_agg(row_to_json(j) order by j.created_at), '[]') from public.jobs j where customer_id = '${c}'`);
const step = (name, fn) => test(name, async (t) => { try { await fn(t); } catch (e) { await d.onFail(name); throw e; } finally { await d.endStep(); } });

before(async () => {
  h.saveDb(); counts0 = h.rowCounts(); h.seed();
  who.id = await h.makePerson({ email: EMAIL, password: PW, name: 'Nadia Bureau', short: 'Nadia', roles: ['owner', 'office'] });
  h.sql(`select set_config('request.jwt.claims', json_build_object('sub', '${who.id}', 'role', 'authenticated')::text, false), set_config('request.jwt.claim.sub', '${who.id}', false);
    select public.windows_switch(gen_random_uuid(), true)`);
  h.sql(`update public.settings set messages = coalesce(messages, '{}') || '{"on":{"booking":true,"arrived":true,"en_route":true}}' where id = 1`);
  const c = (n) => h.sql(`insert into public.customers (first_name, last_name, phone, address, lat, lng, lang, sms_ok) values ('${n}', 'Passé', '514 555-09${n.length}1', '${n} e2e, Montréal, QC', 45.51, -73.64, 'fr', true) returning id`);
  julie = c('Julie'); other = c('Olivier');
  h.sql(`insert into public.jobs (customer_id, day, block, status, truck_id, duration_min, stop_order, eta_min, win_start, win_end) values ('${other}', '${day(-20)}', 'day', 'done', '${TRUCK}', 45, 1, 600, 540, 780)`);
  h.buildApp(); await h.startApp();
  d.snapshot('world');
});
after(async () => {
  await h.closeAll(); h.stopApp(); h.restoreDb();
  const now = h.rowCounts();
  assert.deepEqual(Object.keys(counts0).filter((k) => counts0[k] !== now[k]), [], 'the database is back exactly as it was');
});
async function start(page, query = '') {
  await page.goto(`${h.APP}#/book?customer=${julie}${query}`);
  await page.getByTestId('book-screen').waitFor({ timeout: 15000 });
  await page.getByTestId(`svc-${OIL}`).click();
}
const dateField = (page) => page.getByTestId('book-date').locator('input[type=date]');
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

step('1. a past date on a phone: date, hour, vehicle, « Réserver »; noted, no text, nobody else moved; then the work, the invoice', async () => {
  const D = day(-20), before = JSON.stringify(jobsOf(other));
  const { page } = await d.openD({ kind: 'phone' });
  await h.signIn(page, EMAIL, PW);
  await h.clearMock();
  await start(page);
  await dateField(page).fill(D);
  await page.getByTestId('past-moment').waitFor();
  assert.equal(await page.getByTestId('block-picker').count(), 0, 'the calendar gives way');
  assert.equal(await page.getByTestId('book-confirm').isDisabled(), true, 'an hour is asked first');
  await page.getByTestId('past-time').fill('09:30');
  assert.equal(await page.getByTestId('book-confirm').isDisabled(), true, 'the vehicle is asked: there are two');
  await page.getByTestId('past-moment').getByText('Camion Complet').click();
  await page.getByTestId('book-date').scrollIntoViewIfNeeded();
  await h.shot(page, 'passe-1-moment');
  assert.ok((await wide(page)) <= 0, 'nothing past the edge of the phone');
  await page.getByTestId('book-confirm').click();
  await until(() => jobsOf(julie).length, (n) => n === 1, 15000);
  const j = jobsOf(julie)[0];
  assert.deepEqual([j.day, j.eta_min, j.block, j.truck_id, j.status], [D, 570, 'day', TRUCK, 'booked']);
  await page.getByTestId('step-note').waitFor({ timeout: 15000 });
  await h.shot(page, 'passe-2-job');
  assert.match(flat(await page.getByTestId('job-moment').innerText()), /9 h 30/);
  await page.getByTestId('step-note').click();
  await page.getByTestId('step-invoice').waitFor({ timeout: 20000 });
  assert.equal(jobsOf(julie)[0].status, 'on_site');
  await h.shot(page, 'passe-3-facture');
  await page.waitForTimeout(1500);
  assert.deepEqual(page.notified, [], 'the server was asked for no text');
  assert.equal((await h.mockLog()).filter((l) => /message/i.test(JSON.stringify(l))).length, 0, 'nothing left for the customer');
  assert.equal(h.sql(`select count(*) from public.trips`), '0');
  assert.equal(JSON.stringify(jobsOf(other)), before, 'the other appointment of that day did not move');
  assert.deepEqual(page.errors, []);
});

step('2. from the agenda of a past day: « Ajouter un rendez-vous à cette date » opens that date; « Revenir aux prochains jours » gives the calendar back', async () => {
  const D = day(-20);
  const { page } = await d.openD({ kind: 'phone' });
  await h.signIn(page, EMAIL, PW);
  await page.goto(`${h.APP}#/agenda/${D}?view=day`);
  await page.getByTestId('agenda-add-past').click();
  await page.getByTestId('past-moment').waitFor();
  assert.equal(await dateField(page).inputValue(), D);
  await page.getByTestId('past-leave').click();
  await page.getByTestId('block-picker').waitFor();
  assert.equal(await dateField(page).inputValue(), '');
  assert.deepEqual(page.errors, []);
});

step('3. a date 200 days ahead: the calendar opens there, a time is taken, the usual booking and its text', async () => {
  // a day the truck works
  const D = h.sql(`select d::date::text from generate_series(public.local_today() + 200, public.local_today() + 214, interval '1 day') d where extract(dow from d) = 3 limit 1`);
  const { page } = await d.openD({ kind: 'phone' });
  await h.signIn(page, EMAIL, PW);
  await start(page);
  await dateField(page).fill(D);
  await page.getByTestId(`pick-daychip-${D}`).waitFor({ timeout: 15000 });
  await page.locator('[data-testid^="pick-time-"]').first().waitFor({ timeout: 20000 });
  await page.locator('[data-testid^="pick-time-"]').first().click();
  assert.equal(await dateField(page).inputValue(), D);
  await page.getByTestId('book-date').scrollIntoViewIfNeeded();
  await h.shot(page, 'passe-4-loin');
  await page.getByTestId('book-confirm').click();
  await until(() => jobsOf(julie).length, (n) => n === 1, 15000);
  assert.equal(jobsOf(julie)[0].day, D);
  await until(() => page.notified.length, (n) => n === 1, 10000);
  assert.equal(page.notified[0].kind, 'booking', 'an ordinary booking still texts its confirmation');
});

step('4. the blocks (« Plages d’arrivée » off), a computer: a past date too; a date ahead opens the calendar at its page', async () => {
  h.sql(`select set_config('request.jwt.claims', json_build_object('sub', '${who.id}', 'role', 'authenticated')::text, false), set_config('request.jwt.claim.sub', '${who.id}', false);
    select public.windows_switch(gen_random_uuid(), false)`);
  const { page } = await d.openD({ kind: 'desktop' });
  await h.signIn(page, EMAIL, PW);
  await start(page);
  const ahead = day(100);
  await dateField(page).fill(ahead);
  await page.getByTestId(`bp-cell-${ahead}-am`).waitFor({ timeout: 15000 });
  await dateField(page).fill(day(-1));
  await page.getByTestId('past-time').fill('14:15');
  await page.getByTestId('past-moment').getByText('Voiture').click();
  await h.shot(page, 'passe-5-ordi');
  await page.getByTestId('book-confirm').click();
  await until(() => jobsOf(julie).length, (n) => n === 1, 15000);
  const j = jobsOf(julie)[0];
  assert.deepEqual([j.day, j.block, j.eta_min], [day(-1), 'pm', 855]);
  assert.deepEqual(page.errors, []);
});
