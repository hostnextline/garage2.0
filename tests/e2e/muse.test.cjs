// Muse (Part 31, contract v2 §15.4; Hassan: « i want an assistant to the application, access to everything, can do
// everything, can help, can book, can edit appointements, can suggest places ») end to end: the real app (production
// build, real sign-in) in a real browser against the real local server and its function `muse`, the fake Muse of
// tests/stack/mocks.mjs answering in the shape of the real Meta streams recorded on 2026-12-10. French; a phone (iPhone
// 13, 390 × 844, touch) and a computer (1280 × 800). « Plages d'arrivée » on (as live), « Vraies routes » off.
// The world: Hassan (owner, Muse's admin), Ibrahim (owner + treasurer, not the admin), Nadia (office), Saleh (mechanic,
// Camion Complet); Camion Complet and Voiture work 8 h – 20 h from today to 14 days ahead; Jean (a 90-minute appointment
// on day D2 = today + 2), Marc (a car on file, no appointment), Alice, Benoit and Chloé (three stops of the Camion
// tomorrow; Chloé told 12 h – 16 h, arriving 15 h 30: Jean put at 15 h before her makes her late). Each step
// starts from that world and leaves it as it found it (a snapshot put back after every step); the database is saved
// before the file and put back exactly as it was after (harness.cjs). The oracle: what the fake Muse was asked (its
// log), the rows, the fake GoHighLevel's log. Every request of a browser to a host that is not 127.0.0.1 and not faked
// fails the step (routes.helpers.cjs fakeWorld).
//   bash tests/stack/mac/e2e-file.sh muse   (a Mac; in all.sh, not in CI)   ·   node --test tests/e2e/muse.test.cjs   (Linux stack)
// then FRESH=1 bash tests/stack/mac/db-tests.sh. Pictures in tests/out/muse-*.png.
const { test, before, after } = require('node:test');
const M = require('./muse.helpers.cjs');
const { x, h, assert, PHONE, COMPUTER } = M;
const { PW, randomUUID, flat, until } = x;

const T = { complet: '7c1a0000-0000-4000-8000-000000000001', voiture: '7c1a0000-0000-4000-8000-000000000002' };
const SVC_OIL = '5e7a0000-0000-4000-8000-000000000001';
const who = {};
const C = {};          // customers: first name → id
const J = {};          // appointments: first name → job id
let TODAY, TOMORROW, D2, THURSDAY, TUESDAY;
let originalCounts;

const step = (name, fn) => test(name, async () => {
  try { await fn(); } catch (e) { await M.onFail(name); throw e; } finally { await M.endStep(); }
});
/** the next day of the week (1 Monday … 7 Sunday) after today */
const nextDow = (isodow) => h.sql(`select (public.local_today() + ((${isodow} - extract(isodow from public.local_today())::int + 7) % 7 + case when extract(isodow from public.local_today())::int = ${isodow} then 7 else 0 end))::text`);
const customer = (first, last, phone, address, lat, lng) => {
  C[first] = h.sql(`insert into public.customers (first_name, last_name, phone, address, city, lat, lng, lang, sms_ok)
    values ('${first}', '${last}', '${phone}', '${address}', 'Montréal', ${lat}, ${lng}, 'fr', true) returning id`);
  return C[first];
};
const stop = (first, truck, day, order, eta, ws) => {
  J[first] = h.sql(`insert into public.jobs (customer_id, day, block, status, truck_id, duration_min, stop_order, eta_min, travel_min, win_start, win_end, win_flex, address, lat, lng,
      confirm_sent_at, told_day, told_start, told_end, told_at, told_how)
    select id, '${day}', 'day', 'booked', '${truck}', 45, ${order}, ${eta}, 10, ${ws}, ${ws + 240}, false, address, lat, lng, now(), '${day}', ${ws}, ${ws + 240}, now(), 'install'
    from public.customers where id = '${C[first]}' returning id`);
  return J[first];
};
/** signs a person in on a fresh page of that kind */
async function as(person, o = PHONE) {
  const r = await M.openM(o);
  await h.signIn(r.page, who[person].email, PW);
  return r;
}

before(async () => {
  originalCounts = h.rowCounts();
  h.saveDb();
  h.seed();
  const n = Date.now().toString(36);
  const person = async (key, name, short, roles, truck = null) => {
    const email = `${key}-mu-${n}@test.local`;
    who[key] = { email, id: await h.makePerson({ email, password: PW, name, short, roles, truck }) };
    who[key].jwt = await x.jwtOf(email);
  };
  await person('owner', 'Hassan Jeha', 'Hassan', ['owner']);
  await person('ibrahim', 'Ibrahim Jeha', 'Ibrahim', ['owner', 'treasurer']);
  await person('nadia', 'Nadia Bureau', 'Nadia', ['office']);
  await person('saleh', 'Saleh Ismail', 'Saleh', ['mechanic'], 'Camion Complet');
  // the texts go out through GoHighLevel (the fake one keeps them); « Vraies routes » off; « Plages d'arrivée » on (live)
  h.sql(`insert into public.secrets (key, value) values ('ghl_token', 'pit-abcdef1234567890'), ('ghl_location', 'LOC12345678') on conflict (key) do update set value = excluded.value`);
  if (x.roadsOn()) x.forceRoads(false);
  await x.calm();
  await M.calmMuse();
  const sw = await x.rpcAs(who.owner.jwt, 'windows_switch', { p_op: randomUUID(), p_on: true });
  assert.equal(sw.on, true, JSON.stringify(sw));
  h.sql(`delete from public.truck_days where truck_id in ('${T.complet}', '${T.voiture}') and day between public.local_today() and public.local_today() + 14`);
  h.sql(`insert into public.truck_days (truck_id, day, ranges)
    select t::uuid, d::date, '[[480,1200]]'::jsonb from generate_series(public.local_today(), public.local_today() + 14, interval '1 day') d, unnest(array['${T.complet}', '${T.voiture}']) t`);
  TODAY = h.sql(`select public.local_today()::text`);
  TOMORROW = h.sql(`select (public.local_today() + 1)::text`);
  D2 = h.sql(`select (public.local_today() + 2)::text`);
  THURSDAY = nextDow(4);
  TUESDAY = nextDow(2);
  customer('Jean', 'Tremblay', '514 555-0801', '1250 rue Graham, Mont-Royal, QC', 45.5205, -73.6489);
  customer('Marc', 'Roy', '514 555-0802', '400 rue Jarry Est, Montréal, QC', 45.5450, -73.6260);
  customer('Alice', 'Côté', '514 555-0803', '10 rue Saint-Denis, Montréal, QC', 45.5120, -73.5640);
  customer('Benoit', 'Gagnon', '514 555-0804', '80 av. Laurier, Montréal, QC', 45.5230, -73.5900);
  customer('Chloé', 'Martin', '514 555-0805', '200 rue Fleury Ouest, Montréal, QC', 45.5560, -73.6600);
  h.sql(`insert into public.vehicles (customer_id, year, make, model) values ('${C.Marc}', 2015, 'Mazda', '3')`);
  stop('Jean', T.complet, D2, 1, 540, 480);
  stop('Alice', T.complet, TOMORROW, 1, 540, 480);
  stop('Benoit', T.complet, TOMORROW, 2, 660, 600);
  stop('Chloé', T.complet, TOMORROW, 3, 930, 720);
  h.sql(`update public.jobs set duration_min = 90 where id = '${J.Jean}'`);
  // Muse on for the team, Hassan the admin (as at release: SQL by the database's administrator, §16 step 5)
  M.museOn();
  M.museSet({ admin_staff: who.owner.id });
  x.snapshot('muse');
  h.buildApp();
  await h.startApp();
});
after(async () => {
  await h.closeAll();
  h.stopApp();
  h.restoreDb();
  const now = h.rowCounts();
  const diff = Object.keys(originalCounts).filter((k) => originalCounts[k] !== now[k]);
  assert.deepEqual(diff, [], 'the database is back exactly as it was');
});

step('1. The button: a mechanic and the owner have it (a phone: at the right end of the top bar, ERRATA 62; a computer: bottom right); never while « Voir l’app comme… »; Muse off: gone', async () => {
  const s = await as('saleh', PHONE);
  const bubble = s.page.getByTestId('muse-bubble');
  await bubble.waitFor({ timeout: 15000 });
  const vp = s.page.viewportSize(), bb = await bubble.boundingBox(), top = await s.page.locator('.topbar').boundingBox();
  assert.ok(bb.x + bb.width > vp.width - 40, 'at the right');
  assert.ok(bb.y >= top.y && bb.y + bb.height <= top.y + top.height + 1, `in the top bar: ${JSON.stringify([bb, top])}`);
  assert.equal(await s.page.locator('.topbar [data-testid="muse-bubble"]').count(), 1);
  await h.shot(s.page, 'muse-1-phone');
  const o = await as('owner', COMPUTER);
  await o.page.getByTestId('muse-bubble').waitFor({ timeout: 15000 });
  // « Voir l'app comme… » Saleh: no Muse (the owner's preview)
  await o.page.goto(h.APP + '#/team');
  await o.page.getByTestId(`person-${who.saleh.id}`).click({ timeout: 15000 });
  await o.page.getByTestId('person-preview').click();
  await o.page.getByTestId('preview-banner').waitFor({ timeout: 10000 });
  await o.page.waitForTimeout(800);
  assert.equal(await o.page.getByTestId('muse-bubble').count(), 0, 'never while « Voir l’app comme… »');
  // Muse off for the mechanics: his button goes
  M.museSet({ roles: { office: true, mechanic: false, treasurer: true } });
  await s.page.reload();
  await s.page.getByTestId('app').waitFor({ timeout: 15000 });
  await s.page.waitForTimeout(1500);
  assert.equal(await s.page.getByTestId('muse-bubble').count(), 0, 'the mechanics’ switch off');
  x.nothingLeft(s);
  x.noErrors(s.page);
});

step('2. A mechanic asks: the words grow while they come; « Arrêter » keeps them and the question ends « stopped »', async () => {
  const s = await as('saleh', PHONE);
  await x.clearMock();
  const long = 'Pour un bruit de frein à l’avant, vérifie d’abord les plaquettes, puis les disques, puis les étriers. ' .repeat(6);
  await M.turns({ text: long });
  await x.control('muse_ms=250');
  await M.ask(s.page, 'Le frein avant gauche fait du bruit : par où commencer ?', { wait: false });
  const first = await until(() => M.lastAnswer(s.page), (v) => v.length > 10, 20000);
  const second = await until(() => M.lastAnswer(s.page), (v) => v.length > first.length + 10, 20000);
  assert.ok(second.length > first.length, `the words grow (${first.length} → ${second.length})`);
  await s.page.getByTestId('muse-stop').click();
  await s.page.getByTestId('muse-send').waitFor({ timeout: 10000 });
  const kept = await M.lastAnswer(s.page);
  assert.ok(kept.startsWith(second.slice(0, 20)), 'the words so far stay');
  assert.ok(kept.length < long.length, 'stopped before the end');
  // the stop is asked first, then the request aborted; the row says « stopped »
  assert.ok(s.page.muse.some((b) => b.action === 'stop'), '{action:"stop"} sent');
  const row = await until(() => M.museQuestion(who.saleh.id), (r) => r && r.finish === 'stopped', 15000);
  assert.equal(row?.finish, 'stopped');
  await h.shot(s.page, 'muse-2-stop');
  x.noErrors(s.page);
});

step('3. A 3000 × 2000 photo leaves as a JPEG of 1600 px at most', async () => {
  const s = await as('saleh', PHONE);
  await x.clearMock();
  await M.openPanel(s.page);
  await s.page.getByTestId('muse-photo-input').setInputFiles({ name: 'moteur.png', mimeType: 'image/png', buffer: M.bigPng(3000, 2000) });
  await s.page.getByTestId('muse-pics').waitFor({ timeout: 15000 });
  await M.ask(s.page, 'C’est quoi cette pièce ?');
  const sent = (await M.metaLog()).at(-1);
  const pics = M.picturesOf(sent);
  assert.equal(pics.length, 1, 'one picture');
  assert.equal(pics[0].mime, 'image/jpeg');
  const size = M.jpegSize(pics[0].bytes);
  assert.ok(size && Math.max(size.w, size.h) <= 1600, `≤ 1600 px (${JSON.stringify(size)})`);
  assert.ok(pics[0].bytes.length <= 1.5 * 1024 * 1024, '≤ 1.5 MB');
  x.noErrors(s.page);
});

step('4. Dictation and read-aloud (the browser’s speech pretended)', async () => {
  const s = await M.openM({ ...PHONE, speech: true });
  await h.signIn(s.page, who.saleh.email, PW);
  await M.openPanel(s.page);
  // « Lire les réponses à voix haute » on (⋯)
  await s.page.getByTestId('muse-more').click();
  await s.page.getByTestId('muse-menu-voice').click();
  await s.page.getByTestId('muse-mic').click();
  assert.ok(await s.page.evaluate(() => window.museSpeech.hear('Quelle huile pour une Civic 2012')), 'the microphone listens');
  // a phone sends by itself after « Envoi dans 3 s » (open question 11), unless « Annuler »
  await s.page.getByTestId('muse-countdown').waitFor({ timeout: 5000 });
  await s.page.getByTestId('muse-send').waitFor({ timeout: 30000 });
  await until(() => M.lastAnswer(s.page), (v) => /Réponse à : Quelle huile pour une Civic 2012/.test(v), 20000);
  const said = await until(() => s.page.evaluate(() => window.museSpeech.said.join(' ')), (v) => /Quelle huile/.test(v), 10000);
  assert.match(said, /Réponse à : Quelle huile pour une Civic 2012/, 'read aloud');
  x.noErrors(s.page);
});

step('5. The owner « montre-moi mardi »: a computer narrower than 1 680 px (here 1 280) folds the panel with « Muse a ouvert : … · Revenir à Muse », as the phone folds its sheet; the panel open, « Réserver » is never under it', async () => {
  const o = await as('owner', COMPUTER);
  // the panel open beside the booking screen: its « Réserver » is reachable, nothing of the screen under the panel (fix2 B)
  await o.page.goto(h.APP + `#/book?customer=${C.Marc}`);
  await o.page.getByTestId('book-screen').waitFor({ timeout: 20000 });
  await M.openPanel(o.page);
  const book = o.page.getByTestId('book-confirm');
  await book.scrollIntoViewIfNeeded();
  const hit = await book.evaluate((el) => { const b = el.getBoundingClientRect(); const at = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return !!at && (at === el || el.contains(at)); });
  const panel = await o.page.getByTestId('muse-panel').boundingBox(), bb = await book.boundingBox();
  assert.ok(hit && bb.x + bb.width <= panel.x, `« Réserver » beside the panel, not under it: ${JSON.stringify({ bb, panel })}`);
  await M.turns({ tools: [{ name: 'open_screen', arguments: { screen: 'agenda_day', day: TUESDAY } }] }, { text: 'Voilà mardi.' });
  await M.ask(o.page, 'montre-moi mardi', { wait: false });
  await until(() => o.page.url(), (u) => u.includes(`#/agenda/${TUESDAY}?view=day`), 15000);
  assert.ok(o.page.url().includes(`#/agenda/${TUESDAY}?view=day`), o.page.url());
  await o.page.getByTestId('muse-opened').waitFor({ timeout: 20000 });
  assert.match(flat(await o.page.getByTestId('muse-opened').innerText()), /Muse a ouvert : .*Revenir à Muse/);
  assert.equal(await o.page.getByTestId('muse-panel').isVisible().catch(() => false), false, 'the panel folded into ✨');
  await h.shot(o.page, 'muse-5-banner-computer');
  await o.page.getByTestId('muse-reopen').click();
  await o.page.getByTestId('muse-panel').waitFor();
  await o.page.getByTestId('muse-send').waitFor({ timeout: 20000 });
  const p = await as('owner', PHONE);
  await M.turns({ tools: [{ name: 'open_screen', arguments: { screen: 'agenda_day', day: TUESDAY } }] }, { text: 'Voilà mardi.' });
  await M.ask(p.page, 'montre-moi mardi', { wait: false });
  await p.page.getByTestId('muse-opened').waitFor({ timeout: 20000 });
  assert.ok(p.page.url().includes(`#/agenda/${TUESDAY}`), p.page.url());
  assert.equal(await p.page.getByTestId('muse-panel').isVisible().catch(() => false), false, 'the sheet folded');
  await h.shot(p.page, 'muse-5-banner');
  await p.page.getByTestId('muse-reopen').click();
  await p.page.getByTestId('muse-panel').waitFor();
  x.noErrors(o.page);
});

/** the visible controls of the whole document whose box meets the element `sel`, its own controls apart (fix4 D: what verify3
    swept by hand — buttons, links, inputs, selects, summaries, tabs, switches, [tabindex]) */
const controlsUnder = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) return ['(no ' + s + ')'];
  const b = el.getBoundingClientRect(), out = [];
  for (const c of document.querySelectorAll('button, a[href], input, select, textarea, summary, [role=button], [role=tab], [role=switch], [tabindex]:not([tabindex="-1"])')) {
    if (c.closest(s)) continue;
    const r = c.getBoundingClientRect(), st = getComputedStyle(c);
    if (!r.width || !r.height || st.visibility === 'hidden' || st.display === 'none') continue;
    if (r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom) continue;
    out.push(`${c.getAttribute('data-testid') || c.tagName} « ${(c.textContent || '').trim().slice(0, 30)} »`);
  }
  return out;
}, sel);
/** the CSS position of an element and of each of its ancestors (none fixed or sticky: in the page's flow) */
const positions = (page, sel) => page.evaluate((s) => { const out = []; for (let e = document.querySelector(s); e && e !== document.documentElement; e = e.parentElement) out.push(getComputedStyle(e).position); return out; }, sel);
const mainBox = (page) => page.evaluate(() => { const r = document.querySelector('#main').getBoundingClientRect(); return { x: Math.round(r.x), w: Math.round(r.width), y: Math.round(r.y + window.scrollY) }; });

step('5b. ERRATA 14 at 1 024 × 768: Muse opens OVER the page as a sheet (a scrim, never docked), the page does not move, one tap folds it; « Muse a ouvert … » is in the page’s flow with no control under it, at 1 024 and at 1 280', async () => {
  const o = await as('owner', { kind: 'desktop', viewport: { width: 1024, height: 768 } });
  await o.page.goto(h.APP + `#/book?customer=${C.Marc}`);
  await o.page.getByTestId('book-screen').waitFor({ timeout: 20000 });
  const before = await mainBox(o.page), url = o.page.url();
  await M.openPanel(o.page);
  const cls = await o.page.evaluate(() => document.documentElement.className);
  assert.ok(/\bmuse-over\b/.test(cls) && !/\bmuse-docked\b/.test(cls), `over the page, not docked: ${cls}`);
  await o.page.getByTestId('muse-scrim').waitFor({ timeout: 5000 });
  const panel = await o.page.getByTestId('muse-panel').boundingBox();
  assert.ok(panel.x < before.x + before.w, `the panel lies over the page: ${JSON.stringify({ panel, before })}`);
  assert.deepEqual(await mainBox(o.page), before, 'the page did not move nor narrow under the sheet');
  await h.shot(o.page, 'muse-5b-1024-over');
  // one tap on the dimmed page folds it; nothing moved, the address is the same
  await o.page.getByTestId('muse-scrim').click({ position: { x: 40, y: 300 } });
  await until(() => o.page.getByTestId('muse-panel').isVisible().catch(() => false), (v) => v === false, 5000);
  assert.equal(await o.page.getByTestId('muse-panel').isVisible().catch(() => false), false, 'one tap folded it');
  assert.ok(!/\bmuse-over\b/.test(await o.page.evaluate(() => document.documentElement.className)), 'no sheet left');
  assert.equal(o.page.url(), url);
  assert.deepEqual(await mainBox(o.page), before);
  // « montre-moi mardi » at 1 024: the sheet folds, the line « Muse a ouvert … » is in the page's flow, nothing under it
  for (const [w, hgt] of [[1024, 768], [1280, 800]]) {
    await o.page.setViewportSize({ width: w, height: hgt });
    await M.turns({ tools: [{ name: 'open_screen', arguments: { screen: 'agenda_day', day: TUESDAY } }] }, { text: 'Voilà mardi.' });
    await M.ask(o.page, 'montre-moi mardi', { wait: false });
    await o.page.getByTestId('muse-opened').waitFor({ timeout: 20000 });
    await until(() => o.page.url(), (u) => u.includes(`#/agenda/${TUESDAY}?view=day`), 15000);
    const pos = await positions(o.page, '[data-testid="muse-opened"]');
    assert.ok(!pos.some((p) => p === 'fixed' || p === 'sticky'), `in the page's flow at ${w} px: ${pos.join(' < ')}`);
    assert.deepEqual(await controlsUnder(o.page, '[data-testid="muse-opened"]'), [], `no control under the line at ${w} px`);
    await h.shot(o.page, `muse-5b-${w}-opened`);
    // « Revenir à Muse » is reachable and gives the panel back
    await o.page.getByTestId('muse-reopen').click();
    await o.page.getByTestId('muse-panel').waitFor();
    await o.page.getByTestId('muse-send').waitFor({ timeout: 20000 });
  }
  x.noErrors(o.page);
});

step('6. « déplace Jean à demain 15 h »: the card (map, who gets late) → « Confirmer » → the agenda; « Texter … ? »: « Pas maintenant » sends nothing, then « Texter » sends one', async () => {
  const o = await as('owner', COMPUTER);
  await x.clearMock();
  await M.turns({ tools: [{ name: 'propose_move', arguments: { job_id: J.Jean, day: TOMORROW, at: 900 } }] }, { text: 'Je te propose de déplacer Jean demain à 15 h : confirme sur la carte.' });
  await M.ask(o.page, 'déplace Jean à demain 15 h');
  const card = M.cardOf(o.page, 'action');
  await card.waitFor({ timeout: 20000 });
  assert.equal(await card.getByTestId('muse-map').count(), 1, 'the real map on the card');
  // who gets late: the server's own preview (move_preview), worded on the card; « Déplacer quand même » offered
  assert.match(flat(await card.getByTestId('muse-card-warnings').innerText()), /Chloé.*retard/);
  assert.equal(await M.stateOf(card), 'En attente de ta confirmation');
  // nothing moved before « Confirmer »
  assert.equal(h.sql(`select day::text from public.jobs where id = '${J.Jean}'`), D2);
  await h.shot(o.page, 'muse-6-card');
  await card.getByTestId('muse-card-choice-late_ok').click();
  await until(() => M.stateOf(card), (v) => v === 'Fait ✓', 20000);
  assert.equal(h.sql(`select day::text from public.jobs where id = '${J.Jean}'`), TOMORROW);
  assert.equal(h.sql(`select count(*) from public.activity where via = 'muse' and entity_id = '${J.Jean}'`) !== '0', true, 'the history says « avec Muse »');
  // the app's ONE « Texter … ? »: « Pas maintenant » → no text
  await h.textAsk(o.page, { send: false });
  assert.deepEqual((await M.ghlTexts()).filter((m) => /Jean/.test(m)), [], 'no text before « Texter »');
  // the agenda shows it
  await o.page.goto(h.APP + `#/agenda/${TOMORROW}?view=day`);
  await o.page.getByTestId(`grid-job-${J.Jean}`).waitFor({ timeout: 20000 });
  // again, to a time he was NOT told (back to 9 h would be his 8 h – 12 h of before: nothing to tell, notify sends
  // nothing): D2 at 15 h → « Texter » → one text
  await M.turns({ tools: [{ name: 'propose_move', arguments: { job_id: J.Jean, day: D2, at: 900 } }] }, { text: 'Je te propose de le mettre à 15 h : confirme.' });
  await M.ask(o.page, 'remets Jean à après-demain 15 h');
  const back = M.cardOf(o.page, 'action');
  await back.getByTestId('muse-card-confirm').click();
  await h.textAsk(o.page, { send: true });
  const sent = await until(() => M.ghlTexts(), (l) => l.filter((m) => /Jean/.test(m)).length >= 1, 20000);
  assert.equal(sent.filter((m) => /Jean/.test(m)).length, 1, 'one text');
  x.noErrors(o.page);
});

step('7. « trouve une place jeudi à Laval pour Marc »: places without minutes → a tap → the booking card, « Réserver » off → the address → minutes → « Réserver »: the job, « Réservé par … avec Muse », ONE confirmation text', async () => {
  const p = await as('owner', PHONE);
  // the address field asks Photon (no TomTom key in this build): one door in Laval
  await p.ctx.route('https://photon.komoot.io/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [-73.7400, 45.5600] },
      properties: { osm_id: 1, osm_type: 'N', housenumber: '1200', street: 'Boulevard Chomedey', city: 'Laval', postcode: 'H7V 2X1', state: 'Québec', country: 'Canada', countrycode: 'CA', type: 'house' } }] }) }));
  await x.clearMock();
  await M.turns({ tools: [{ name: 'suggest_moments', arguments: { customer_id: C.Marc, area: 'Laval', services: [{ service_id: SVC_OIL, qty: 1 }], from: THURSDAY, days: 1, day: THURSDAY } }] },
    { text: 'Voici les places de jeudi près de Laval.' });
  await M.ask(p.page, 'trouve une place jeudi à Laval pour Marc');
  const moments = M.cardOf(p.page, 'moments');
  await moments.waitFor({ timeout: 20000 });
  assert.match(flat(await moments.getByTestId('muse-moments-area').innerText()), /près de Laval/);
  assert.equal(await moments.getByTestId('muse-moment-road').count(), 0, 'no minutes for an area');
  assert.doesNotMatch(flat(await moments.innerText()), /Saleh|Camion Complet/, 'never a mechanic’s or a vehicle’s name');
  const metaBefore = (await M.metaLog()).length;
  await moments.locator('.muse-moment-pick').first().click();
  const card = M.cardOf(p.page, 'booking');
  await card.waitFor({ timeout: 20000 });
  assert.equal((await M.metaLog()).length, metaBefore, 'a tap: no model round');
  assert.equal(await card.getByTestId('muse-booking-book').isDisabled(), true, '« Réserver » off until the address');
  // the address of this appointment
  const field = card.getByTestId('muse-booking-address').locator('input').first();
  await field.fill('1200 boul. Chomedey, Laval');
  await p.page.locator('[role=option]').first().click({ timeout: 15000 });
  await until(() => card.getByTestId('muse-booking-book').isDisabled(), (v) => v === false, 20000);
  // the moment asked again at that door: its minutes said now (« + N min de route », or « pas encore mesurée »)
  await card.getByTestId('muse-booking-road').waitFor({ timeout: 15000 });
  assert.match(flat(await card.getByTestId('muse-booking-text').innerText()), /Marc recevra le texto de confirmation/);
  await h.shot(p.page, 'muse-7-booking');
  await card.getByTestId('muse-booking-book').click();
  await until(() => M.stateOf(card), (v) => v === 'Fait ✓', 30000);
  const job = x.json(`select json_build_object('id', id, 'via', via, 'day', day::text, 'address', address) from public.jobs where customer_id = '${C.Marc}' and deleted_at is null`);
  assert.equal(job.via, 'muse');
  assert.equal(job.day, THURSDAY);
  assert.match(job.address, /Chomedey/);
  const texts = await until(() => M.ghlTexts(), (l) => l.filter((m) => /Marc/.test(m)).length >= 1, 20000);
  assert.equal(texts.filter((m) => /Marc/.test(m)).length, 1, 'ONE booking text');
  assert.equal(flat(await card.getByTestId('muse-card-sms').innerText()), 'Texto de confirmation envoyé ✓');
  // « Réservé par Hassan avec Muse »
  await p.page.goto(h.APP + `#/job/${job.id}`);
  await p.page.getByText(/Hassan avec Muse, le /).first().waitFor({ timeout: 15000 });
  x.noErrors(p.page);
});

step('8. « mets tout le camion de demain dans la voiture »: ONE card, « Avant » / « Après » maps → « Enregistrer » → « Envoyer les heures aux clients de ce jour », nothing sent before its tap', async () => {
  const o = await as('owner', COMPUTER);
  await x.clearMock();
  await M.turns({ tools: [{ name: 'propose_moves', arguments: { day: TOMORROW, from_truck: T.complet, to_truck: T.voiture } }] }, { text: 'Je te propose ce nouvel ordre : confirme sur la carte.' });
  await M.ask(o.page, 'mets tout le camion de demain dans la voiture');
  const card = M.cardOf(o.page, 'order');
  await card.waitFor({ timeout: 20000 });
  assert.equal(await o.page.locator('[data-testid="muse-cv"][data-card="order"]').count(), 1, 'ONE card');
  assert.equal(await card.getByTestId('muse-order-before').count(), 1);
  assert.equal(await card.getByTestId('muse-order-after').count(), 1);
  await h.shot(o.page, 'muse-8-order');
  // ONE save button: « Enregistrer quand même » only when the card says why (a stop late, early, a new window…), else
  // « Enregistrer » (review-app F1)
  const anyway = await card.getByTestId('muse-card-choice-late_ok').count();
  assert.equal(anyway + await card.getByTestId('muse-card-confirm').count(), 1, 'one save button');
  if (anyway) assert.ok(await card.getByTestId('muse-order-warn').count() >= 1, '« quand même » with its reason on the card');
  await card.getByTestId(anyway ? 'muse-card-choice-late_ok' : 'muse-card-confirm').click();
  await until(() => M.stateOf(card), (v) => v === 'Fait ✓', 20000);
  assert.equal(h.sql(`select string_agg(distinct truck_id::text, ',') from public.jobs where id in ('${J.Alice}', '${J.Benoit}', '${J['Chloé']}')`), T.voiture);
  const follow = M.cardOf(o.page, 'action');
  await follow.waitFor({ timeout: 15000 });
  assert.match(flat(await follow.innerText()), /Envoyer les heures aux clients de ce jour/);
  assert.deepEqual((await M.ghlTexts()).filter((m) => /Alice|Benoit|Chloé/.test(m)), [], 'nothing sent before its tap');
  x.noErrors(o.page);
});

step('9. The mechanic’s « combien on a fait ce mois »: no figures (no money tool offered; called anyway: refused)', async () => {
  const s = await as('saleh', PHONE);
  await x.clearMock();
  await M.turns({ tools: [{ name: 'money', arguments: { month: TODAY.slice(0, 7) } }] }, { text: 'Je n’ai pas accès aux chiffres de l’argent.' });
  await M.ask(s.page, 'combien on a fait ce mois');
  const log = await M.metaLog();
  assert.ok(log.length >= 1);
  for (const e of log) assert.ok(!M.toolsOf(e).some((n) => ['money', 'invoices', 'treasury', 'coffre'].includes(n)), 'no money tool offered');
  const answer = await M.lastAnswer(s.page);
  assert.doesNotMatch(answer, /\d+[,.]\d{2}\s?\$/, 'no figures');
  // the tool called anyway was refused (its result to the model)
  assert.match(JSON.stringify(log.at(-1).body.messages.filter((m) => m.role === 'tool')), /not_allowed/);
  x.noErrors(s.page);
});

step('10. A customer texts: the owner’s window opens, Muse prepares the reply and a booking card; the window’s « Envoyer » sends one message; « Réserver » books with one confirmation', async () => {
  // the conversations' strip is E7's (§21): its browser helpers drive the window
  const chat = require('./muse-chat.helpers.cjs');
  await chat.customerTexts({ M, x, h, who, C, PW, THURSDAY });
});

step('11. The admin « mets le changement d’huile à 94,99 $ »: the `setting` card → « Confirmer » → Réglages → Services shows it → « Remettre comme avant »; another owner: « Seul le compte de Hassan… »', async () => {
  const o = await as('owner', COMPUTER);
  await M.turns({ tools: [{ name: 'propose_setting', arguments: { part: 'services', service_id: SVC_OIL, price_cents: 9499 } }] }, { text: 'Je te propose ce prix : confirme sur la carte.' });
  await M.ask(o.page, 'mets le changement d’huile à 94,99 $');
  const card = M.cardOf(o.page, 'setting');
  await card.waitFor({ timeout: 20000 });
  assert.match(flat(await card.getByTestId('muse-card-lines').innerText()), /80,00.*94,99/);
  await card.getByTestId('muse-card-confirm').click();
  await until(() => M.stateOf(card), (v) => v === 'Fait ✓', 20000);
  assert.equal(h.sql(`select price_cents from public.services where id = '${SVC_OIL}'`), '9499');
  await o.page.goto(h.APP + '#/settings/services');
  await o.page.getByText(/94,99/).first().waitFor({ timeout: 15000 });
  await M.openPanel(o.page);
  await card.getByTestId('muse-card-undo').click();
  const undo = M.cardOf(o.page, 'setting');
  await undo.getByTestId('muse-card-confirm').click();
  await until(() => h.sql(`select price_cents from public.services where id = '${SVC_OIL}'`), (v) => v === '8000', 20000);
  // another owner (Ibrahim): Muse refuses the settings
  const i = await as('ibrahim', PHONE);
  await M.turns({ tools: [{ name: 'propose_setting', arguments: { part: 'services', service_id: SVC_OIL, price_cents: 9499 } }] }, { text: 'Seul le compte de Hassan change les réglages avec Muse. Ouvre Réglages.' });
  await M.ask(i.page, 'mets le changement d’huile à 94,99 $');
  assert.match(await M.lastAnswer(i.page), /Seul le compte de Hassan/);
  assert.equal(await i.page.locator('[data-testid="muse-cv"][data-card="setting"]').count(), 0, 'no card for another owner');
  x.noErrors(o.page);
});

step('12. The admin « est-ce que la sauvegarde a roulé ? » (a manual run today, never the nightly one); a change request with a screenshot → « Envoyer » → « Demandes de changement », « nouvelle »', async () => {
  h.sql(`insert into public.ops_backup_runs (at, ok, source) values (now() - interval '1 hour', true, 'workflow_dispatch')`);
  const o = await as('owner', COMPUTER);
  await M.turns({ tools: [{ name: 'health', arguments: { part: 'backups' } }] }, { text: 'La sauvegarde de nuit (automatique) n’a jamais roulé. Dernière sauvegarde à la main : aujourd’hui.' });
  await M.ask(o.page, 'est-ce que la sauvegarde a roulé ?');
  const sent = (await M.metaLog()).at(-1);
  assert.match(JSON.stringify(sent.body.messages.filter((m) => m.role === 'tool')), /n.a jamais roulé/, 'the health words of §22.3 reached the model');
  await M.openPanel(o.page);
  await o.page.getByTestId('muse-photo-input').setInputFiles({ name: 'ecran.png', mimeType: 'image/png', buffer: M.bigPng(800, 600, [40, 160, 60]) });
  await M.turns({ tools: [{ name: 'propose_request', arguments: { title: 'Le bouton Réserver en vert', summary: 'Mettre le bouton « Réserver » en vert.', turns: 1 } }] }, { text: 'Voici la demande : envoie-la.' });
  await M.ask(o.page, 'Demande de changement : le bouton Réserver devrait être vert');
  const card = M.cardOf(o.page, 'request');
  await card.waitFor({ timeout: 20000 });
  assert.match(flat(await card.innerText()), /Demande de changement : Le bouton Réserver en vert/);
  assert.equal(flat(await card.getByTestId('muse-request-shots').innerText()), '1 capture d’écran');
  await card.getByTestId('muse-card-confirm').click();
  await until(() => M.stateOf(card), (v) => v === 'Fait ✓', 20000);
  assert.equal(h.sql(`select status from public.muse_requests where title = 'Le bouton Réserver en vert'`), 'nouvelle');
  await o.page.getByTestId('muse-more').click();
  await o.page.getByTestId('muse-menu-requests').click();
  await o.page.getByText('Le bouton Réserver en vert').first().waitFor({ timeout: 15000 });
  x.noErrors(o.page);
});

step('13. « Questions de l’équipe »: the mechanic’s question, the move and the booking in « Actions »; no menu for the mechanic; the other owner sees none of the admin’s private rows', async () => {
  // the team's rows, as Muse writes them (the steps before put their world back)
  const qid = randomUUID();
  h.sql(`insert into public.muse_questions (id, staff_id, question, answer, finish) values ('${qid}', '${who.saleh.id}', 'Quoi apporter aujourd’hui ?', 'Des plaquettes.', 'stop')`);
  h.sql(`insert into public.muse_actions (id, staff_id, kind, args, status) values ('${randomUUID()}', '${who.owner.id}', 'move', '{}'::jsonb, 'done'), ('${randomUUID()}', '${who.owner.id}', 'booking', '{}'::jsonb, 'done')`);
  h.sql(`insert into public.muse_questions (id, staff_id, question, answer, finish, private) values ('${randomUUID()}', '${who.owner.id}', 'est-ce que la sauvegarde a roulé ?', 'Non.', 'stop', true)`);
  h.sql(`insert into public.muse_actions (id, staff_id, kind, args, status, private) values ('${randomUUID()}', '${who.owner.id}', 'request', '{"title":"Bouton vert"}'::jsonb, 'done', true)`);
  const o = await as('owner', COMPUTER);
  await M.openPanel(o.page);
  await o.page.getByTestId('muse-more').click();
  await o.page.getByTestId('muse-menu-team').click();
  await o.page.getByTestId('muse-log-row').filter({ hasText: 'Quoi apporter aujourd’hui ?' }).waitFor({ timeout: 15000 });
  const s = await as('saleh', PHONE);
  await M.openPanel(s.page);
  await s.page.getByTestId('muse-more').click();
  assert.equal(await s.page.getByTestId('muse-menu-team').count(), 0, 'no « Questions de l’équipe » for the mechanic');
  await s.page.keyboard.press('Escape');
  const i = await as('ibrahim', COMPUTER);
  await M.openPanel(i.page);
  await i.page.getByTestId('muse-more').click();
  await i.page.getByTestId('muse-menu-team').click();
  await i.page.getByTestId('muse-log-row').filter({ hasText: 'Quoi apporter' }).waitFor({ timeout: 15000 });
  assert.equal(await i.page.getByTestId('muse-log-row').filter({ hasText: 'sauvegarde' }).count(), 0, 'not the admin’s private question');
  assert.doesNotMatch(flat(await i.page.getByTestId('muse-team').innerText()), /Bouton vert/, 'not the admin’s request');
  x.noErrors(o.page);
});

step('14. Offline: the banner, « Envoyer » off; Meta’s billing refused (402): the owner’s words', async () => {
  const o = await as('owner', PHONE);
  await M.openPanel(o.page);
  await o.ctx.setOffline(true);
  await o.page.getByTestId('muse-offline').waitFor({ timeout: 10000 });
  assert.match(flat(await o.page.getByTestId('muse-offline').innerText()), /Pas de réseau : Muse répond seulement en ligne\./);
  await o.page.getByTestId('muse-ask').fill('Qu’est-ce qui est important aujourd’hui ?');
  assert.equal(await o.page.getByTestId('muse-send').isDisabled(), true);
  await o.ctx.setOffline(false);
  await x.control('muse=billing');
  await M.ask(o.page, 'Qu’est-ce qui est important aujourd’hui ?');
  await o.page.getByText('Le compte Meta n’a plus de crédit : ajoute du crédit sur dev.meta.ai.').first().waitFor({ timeout: 20000 });
  await h.shot(o.page, 'muse-14-billing');
  x.noErrors(o.page);
});

/* ERRATA 62 (round 11): ✨ never covers anything. verify10's scan (verify10-proofs/tests/v10.test.cjs « V2 »), as a step:
   18 screens × 5 scroll positions; a control or a pill counts when its box meets ✨'s box AND it is the topmost thing there
   once ✨ is out of the way (a control under a bar stuck on top of the screen does not count). A phone (390 × 844), the
   e2e's computer (1 280 × 800) and the photographer's (1 440 × 900). */
const underBubble = (page) => page.evaluate(() => {
  const b = document.querySelector('[data-testid="muse-bubble"]');
  if (!b) return { bubble: null };
  const br = b.getBoundingClientRect();
  if (br.width === 0) return { bubble: 'hidden' };
  const keep = b.style.visibility; b.style.visibility = 'hidden';
  const pe = b.style.pointerEvents; b.style.pointerEvents = 'none';
  const hits = [];
  const sel = 'button, a[href], input, select, textarea, [role="switch"], [role="button"], [role="tab"], [role="checkbox"], [role="radio"], .pill, .chip, [class*="pill"], [class*="chip"], label';
  for (const el of document.querySelectorAll(sel)) {
    if (b.contains(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    const ix = Math.min(r.right, br.right) - Math.max(r.left, br.left), iy = Math.min(r.bottom, br.bottom) - Math.max(r.top, br.top);
    if (ix <= 2 || iy <= 2) continue;
    const cx = (Math.max(r.left, br.left) + Math.min(r.right, br.right)) / 2, cy = (Math.max(r.top, br.top) + Math.min(r.bottom, br.bottom)) / 2;
    const top = document.elementFromPoint(cx, cy);
    if (!top || !(el === top || el.contains(top) || top.contains(el))) continue;
    hits.push(`${el.tagName.toLowerCase()}${el.getAttribute('data-testid') ? '#' + el.getAttribute('data-testid') : ''} « ${(el.innerText || el.value || el.getAttribute('aria-label') || '').trim().slice(0, 30)} » ${Math.round(ix)}×${Math.round(iy)}`);
  }
  b.style.visibility = keep; b.style.pointerEvents = pe;
  return { bubble: [Math.round(br.x), Math.round(br.y), Math.round(br.width), Math.round(br.height)], inTopBar: !!b.closest('.topbar'), hits: [...new Set(hits)] };
});
const scrollTo = (page, f) => page.evaluate((f) => {
  const els = [document.scrollingElement, ...document.querySelectorAll('*')].filter((e) => e && e.scrollHeight > e.clientHeight + 40 && (e === document.scrollingElement || /(auto|scroll)/.test(getComputedStyle(e).overflowY)) && e.clientHeight > 200);
  const big = els.sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)[0];
  if (!big) return null;
  big.scrollTop = Math.round((big.scrollHeight - big.clientHeight) * f);
  return { max: big.scrollHeight - big.clientHeight };
}, f);

step('15. ERRATA 62: ✨ never covers a control or a pill — 18 screens × 5 scroll positions, a phone (✨ in the top bar, same icon and label) and two computers', async () => {
  const BIG = { kind: 'desktop', viewport: { width: 1440, height: 900 } };
  const screens = [['#/', 'aujourdhui'], [`#/agenda/${TOMORROW}?view=day`, 'agenda-jour'], [`#/agenda/${TOMORROW}?view=week`, 'agenda-semaine'], ['#/settings/muse', 'reglages-muse'], ['#/settings', 'reglages'],
    ['#/customers', 'clients'], [`#/customer/${C.Marc}`, 'fiche-marc'], [`#/job/${J.Alice}`, 'job-alice'], ['#/book', 'reserver'], ['#/hours', 'horaires'], ['#/overview', 'vue-ensemble'], ['#/treasury', 'tresorerie'],
    ['#/invoices', 'factures'], ['#/quotes', 'estimations'], ['#/map', 'carte'], ['#/timesheet', 'heures-travaillees'], ['#/team', 'equipe'], ['#/inventory', 'inventaire']];
  const found = [], outside = new Set();
  for (const dev of [PHONE, COMPUTER, BIG]) {
    const o = await as('owner', dev);
    const name = dev === PHONE ? 'phone' : `computer-${dev.viewport.width}`;
    for (const [hash, id] of screens) {
      await o.page.goto(h.APP + hash);
      await o.page.getByTestId('app').waitFor({ timeout: 20000 });
      await o.page.getByTestId('muse-bubble').waitFor({ timeout: 10000 });
      await o.page.waitForTimeout(900);
      for (const f of [0, 0.25, 0.5, 0.75, 1]) {
        const s = await scrollTo(o.page, f);
        await o.page.waitForTimeout(200);
        const u = await underBubble(o.page);
        assert.ok(Array.isArray(u.bubble), `${name} ${id}: ✨ on screen (${JSON.stringify(u.bubble)})`);
        if (dev === PHONE && !u.inTopBar) outside.add(id);
        if (u.hits.length) { found.push(`${name} ${id} @${f}: ${u.hits.join(' | ')}`); await h.shot(o.page, `muse-15-${name}-${id}-${Math.round(f * 100)}`); }
        if (!s) break;
      }
    }
    if (dev === PHONE) {
      // the same button for a screen reader: its label, the icon, the top bar's right end, reachable with the thumb (44 px at least)
      const b = o.page.getByTestId('muse-bubble');
      assert.match(await b.getAttribute('aria-label'), /Muse/);
      const bb = await b.boundingBox(), vp = o.page.viewportSize();
      assert.ok(bb.width >= 44 && bb.height >= 44, JSON.stringify(bb));
      if (!outside.size) assert.ok(bb.x + bb.width > vp.width - 40 && bb.y < 80, `at the right of the top bar: ${JSON.stringify(bb)}`);
      await h.shot(o.page, 'muse-15-phone-topbar');
      await b.click();
      await o.page.getByTestId('muse-panel').waitFor({ timeout: 10000 });
    }
    x.noErrors(o.page);
    await h.closeAll();
  }
  assert.deepEqual(found, [], `controls under ✨:\n${found.join('\n')}`);
  assert.deepEqual([...outside], [], 'on a phone ✨ is in the top bar on every screen');
});

step('16. ERRATA 76, 82: French typography on every Muse screen (verify11\'s W6 reader) — the panel, the move, places, booking and setting cards, the ⋯ menu, the whole Réglages → Muse page with « Pilote automatique », « Demandes de changement », the conversation window and its card sheet; a phone and a computer', async () => {
  const seen = [];
  const check = async (page, sel, what, min = 1) => {
    const r = await M.typo(page, sel);
    assert.ok(r.texts.length >= min, `${what}: the screen is there (${sel}): ${JSON.stringify(r.texts.slice(0, 5))}`);
    seen.push(`${what}: ${r.texts.length} texts`);
    assert.deepEqual(r.faults, [], `${what}:\n${r.faults.join('\n')}`);
  };
  h.sql(`update public.staff set prefs = prefs || '{"texts": true}' where id = '${who.owner.id}'`);
  const hook = h.sql(`insert into public.secrets (key, value) values ('call_hook', 'hook-e2e-muse-typo') on conflict (key) do update set value = excluded.value returning value`);
  for (const dev of [PHONE, COMPUTER]) {
    const name = dev === PHONE ? 'phone' : 'computer';
    const o = await as('owner', dev);
    await M.openPanel(o.page);
    await check(o.page, '[data-testid="muse-panel"]', `${name} panel (empty)`);
    // a move that makes Chloé late
    await M.turns({ tools: [{ name: 'propose_move', arguments: { job_id: J.Jean, day: TOMORROW, at: 900 } }] }, { text: 'Voici.' });
    await M.ask(o.page, 'déplace Jean à demain 15 h');
    await M.cardOf(o.page, 'action').waitFor({ timeout: 20000 });
    await check(o.page, '[data-testid="muse-cv"][data-card="action"]', `${name} move card`, 5);
    // places, then a tap: the booking card
    await M.turns({ tools: [{ name: 'suggest_moments', arguments: { customer_id: C.Marc, services: [{ service_id: SVC_OIL, qty: 1 }], from: THURSDAY, days: 1, day: THURSDAY } }] }, { text: 'Voici les places.' });
    await M.ask(o.page, 'trouve une place jeudi pour Marc');
    const places = M.cardOf(o.page, 'moments');
    await places.waitFor({ timeout: 20000 });
    await check(o.page, '[data-testid="muse-cv"][data-card="moments"]', `${name} places card`, 3);
    await places.locator('.muse-moment-pick').first().click();
    await M.cardOf(o.page, 'booking').waitFor({ timeout: 20000 });
    await check(o.page, '[data-testid="muse-cv"][data-card="booking"]', `${name} booking card`, 8);
    // a setting card (Hassan is the admin)
    await M.turns({ tools: [{ name: 'propose_setting', arguments: { part: 'services', service_id: SVC_OIL, price_cents: 9499 } }] }, { text: 'Voici.' });
    await M.ask(o.page, 'mets le changement d’huile à 94,99 $');
    await M.cardOf(o.page, 'setting').waitFor({ timeout: 20000 });
    await check(o.page, '[data-testid="muse-cv"][data-card="setting"]', `${name} setting card`, 3);
    // the ⋯ menu, then « Demandes de changement » (none yet: its empty words)
    await o.page.getByTestId('muse-more').click();
    await o.page.getByTestId('muse-menu-requests').waitFor({ timeout: 10000 });
    await check(o.page, '[role="menu"]', `${name} ⋯ menu`, 3);
    await o.page.getByTestId('muse-menu-requests').click();
    await o.page.getByText('Ce que tu as demandé au développeur avec Muse.', { exact: false }).first().waitFor({ timeout: 15000 });
    await check(o.page, '[data-testid="muse-panel"]', `${name} « Demandes de changement » (empty)`, 2);
    // Réglages → Muse: « Pilote automatique » (the admin)
    await o.page.goto(h.APP + '#/settings/muse');
    await o.page.getByTestId('muse-pilot-settings').waitFor({ timeout: 20000 });
    await check(o.page, '[data-testid="muse-pilot-settings"]', `${name} « Pilote automatique »`, 10);
    // ERRATA 82: the WHOLE Réglages → Muse page (« l’assistant de l’app : », « Éteint : », « Dépensé ce mois : »…)
    await check(o.page, '[data-testid="settings-muse"]', `${name} Réglages → Muse (the whole page)`, 25);
    const options = await o.page.getByTestId('muse-pilot-from').locator('option').allInnerTexts();
    assert.ok(options.length >= 96 && options.every((v) => !/ /.test(v)), `the hour lists never break: ${JSON.stringify(options.slice(0, 6))}`);
    x.noErrors(o.page);
    await h.closeAll();
  }
  // a customer texts: the window, Muse's draft, its booking card in the sheet (a phone and a computer)
  const oil = h.sql(`select id from public.services where active and deleted_at is null and price_cents is not null order by sort, name_fr limit 1`);
  const ref = `s${h.sql(`select n from (select id, row_number() over (order by sort, name_fr) n from public.services where active and deleted_at is null and (not is_promo or promo_until is null or promo_until >= public.local_today())) s where id = '${oil}'`)}`;
  const marc = h.sql(`select phone from public.customers where id = '${C.Marc}'`);
  for (const dev of [PHONE, COMPUTER]) {
    const name = dev === PHONE ? 'phone' : 'computer';
    const o = await as('owner', dev);
    await o.page.getByTestId('app').waitFor({ timeout: 20000 });
    await x.clearMock();
    await M.turns({ tools: [{ name: 'moments', arguments: { services: [ref], day: THURSDAY } }] }, { tools: [{ name: 'propose_booking', arguments: { offer: 1 } }] },
      { text: 'Bonjour Marc, nous avons de la place jeudi avec le camion.' });
    const digits = marc.replace(/\D/g, '').slice(-10);
    await fetch('http://127.0.0.1:8021/ghl/_reply', { method: 'POST', headers: { authorization: 'Bearer pit-x', 'content-type': 'application/json' }, body: JSON.stringify({ contactId: `ct_1${digits}`, body: `Bonjour, une vidange jeudi ? (${name})` }) });
    await fetch(`${h.API}/functions/v1/ring?k=${hook}&t=sms`, { method: 'POST', headers: { apikey: h.K.anon, 'content-type': 'application/json' }, body: JSON.stringify({ full_name: 'Marc Roy', phone: `+1${digits}`, message: { body: `Bonjour, une vidange jeudi ? (${name})` } }) });
    const peek = o.page.locator('[data-testid="text-peek"], [data-testid="text-head"]').first();
    const win = o.page.getByTestId('text-window');
    await Promise.race([win.waitFor({ timeout: 30000 }), peek.waitFor({ timeout: 30000 })]);
    if (!(await win.isVisible().catch(() => false))) await peek.click();
    await win.getByTestId('muse-reply-open-card').waitFor({ timeout: 30000 });
    await check(o.page, '[data-testid="text-window"]', `${name} conversation window`, 4);
    await win.getByTestId('muse-reply-open-card').click();
    const sheet = o.page.getByTestId('muse-reply-card-sheet');
    await sheet.locator('[data-testid="muse-cv"][data-card="booking"]').waitFor({ timeout: 20000 });
    await check(o.page, '[data-testid="muse-reply-card-sheet"]', `${name} « La carte de Muse »`, 8);
    // the moment line never starts a line with « · » (ERRATA 76: the phone's sheet broke « … avec le camion / · + 26 min »)
    const starts = await sheet.getByTestId('muse-booking-when').evaluate((p) => {
      const r = document.createRange(); const bad = [];
      const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); let n;
      while ((n = w.nextNode())) {
        const i = n.textContent.indexOf('·'); if (i < 0) continue;
        r.setStart(n, i); r.setEnd(n, i + 1); const dot = r.getBoundingClientRect();
        r.setStart(p, 0); r.setEnd(n, i); const before = [...r.getClientRects()].filter((x) => x.width > 0).pop();
        if (before && dot.top > before.top + before.height / 2) bad.push(n.textContent);
      }
      return bad;
    });
    assert.deepEqual(starts, [], `« · » starts a line on the ${name}`);
    x.noErrors(o.page);
    await h.closeAll();
  }
  console.log('MUSE-16', seen.join(' | '));
});

step('17. ERRATA 77, 83: a 320 px phone — the top bar\'s title fits (« H.I.S »), every tab label inside its tab, the « ? » on the « Agenda » line, the red count on ✨ inside the screen; no grey square on the × after a tap nor on the computer\'s ⋯ after its menu closes (the keyboard\'s ring stays)', async () => {
  const o = await as('owner', { ...PHONE, viewport: { width: 320, height: 568 } });
  await o.page.goto(h.APP + `#/agenda/${TOMORROW}?view=day`);
  await o.page.getByTestId('muse-bubble').waitFor({ timeout: 20000 });
  await o.page.waitForTimeout(600);
  const bar = await o.page.evaluate(() => {
    const shown = [...document.querySelectorAll('.topbar .brand-name')].find((e) => e.getClientRects().length && getComputedStyle(e).display !== 'none');
    const tabs = [...document.querySelectorAll('.tabbar .tab:not(.tab-add)')].map((tab) => {
      const span = tab.querySelector('span'); const tb = tab.getBoundingClientRect();
      const r = document.createRange(); r.selectNodeContents(span); const ink = r.getBoundingClientRect();
      return { label: span.textContent, tab: [Math.round(tb.left), Math.round(tb.right)], ink: [Math.round(ink.left), Math.round(ink.right)] };
    });
    return { title: shown && shown.textContent, cut: shown ? shown.scrollWidth > shown.clientWidth + 1 : true, tabs };
  });
  assert.equal(bar.title, 'H.I.S', JSON.stringify(bar));
  assert.equal(bar.cut, false, 'the title is whole');
  // ERRATA 83: the « ? » of « Agenda » stays on the title's line (it dropped under it at 320 px)
  const help = await o.page.evaluate(() => {
    const h1 = [...document.querySelectorAll('.page-head h1')].find((e) => e.getClientRects().length);
    const q = h1 && h1.querySelector('.help');
    if (!h1 || !q) return null;
    const w = document.createTreeWalker(h1, NodeFilter.SHOW_TEXT); const t = w.nextNode();
    const r = document.createRange(); r.setStart(t, 0); r.setEnd(t, Math.min(1, t.textContent.length));
    const line = r.getBoundingClientRect(), b = q.getBoundingClientRect(), head = h1.getBoundingClientRect();
    return { title: h1.textContent.trim(), lineTop: line.top, lineBottom: line.bottom, helpMid: (b.top + b.bottom) / 2, helpRight: b.right, headRight: head.right };
  });
  assert.ok(help, 'the Agenda title and its « ? »');
  assert.ok(help.helpMid > help.lineTop && help.helpMid < help.lineBottom, `the « ? » on the title's line: ${JSON.stringify(help)}`);
  // ERRATA 83: no grey square on the × when Muse opens under the finger (a tap leaves no hover look on a phone)
  await o.page.getByTestId('muse-bubble').tap();
  const close = o.page.getByTestId('muse-close');
  await close.waitFor({ timeout: 10000 });
  await o.page.waitForTimeout(400);
  const xLook = await close.evaluate((e) => ({ bg: getComputedStyle(e).backgroundColor, outline: getComputedStyle(e).outlineStyle }));
  assert.ok(/rgba\(0, 0, 0, 0\)|transparent/.test(xLook.bg) && xLook.outline === 'none', `the × after a tap: ${JSON.stringify(xLook)}`);
  await close.tap();
  for (const t of bar.tabs) assert.ok(t.ink[0] >= t.tab[0] - 1 && t.ink[1] <= t.tab[1] + 1, `« ${t.label} » spills out of its tab: ${JSON.stringify(t)}`);
  // a card waits (the panel closed): the red count stays inside the screen
  await M.turns({ tools: [{ name: 'propose_move', arguments: { job_id: J.Jean, day: TOMORROW, at: 900 } }] }, { text: 'Voici.' });
  await M.ask(o.page, 'déplace Jean à demain 15 h');
  await M.cardOf(o.page, 'action').waitFor({ timeout: 20000 });
  await o.page.getByTestId('muse-close').click().catch(async () => { await o.page.getByTestId('muse-more').click(); await o.page.getByTestId('muse-menu-close').click(); });
  const count = o.page.getByTestId('muse-count');
  await count.waitFor({ timeout: 10000 });
  const b = await count.boundingBox();
  assert.ok(b && b.y >= 0 && b.x + b.width <= 320, `the count inside the screen: ${JSON.stringify(b)}`);
  await h.shot(o.page, 'muse-17-phone320');
  x.noErrors(o.page);
  // ERRATA 83 on a computer: the ⋯ after its menu closes (the mouse still on it) shows no square; the keyboard's
  // ring still shows (Tab to it)
  const c = await as('owner', COMPUTER);
  await M.openPanel(c.page);
  const more = c.page.getByTestId('muse-more');
  await more.click();
  await c.page.getByTestId('muse-menu-close').waitFor({ timeout: 5000 });
  // a click outside the menu closes it — here on the ⋯ itself (the layer under the menu takes it): the mouse stays there
  const mb = await more.boundingBox();
  await c.page.mouse.click(mb.x + mb.width / 2, mb.y + mb.height / 2);
  await c.page.getByTestId('muse-menu-close').waitFor({ state: 'detached', timeout: 5000 });
  await c.page.waitForTimeout(300);
  const dots = await more.evaluate((e) => ({ bg: getComputedStyle(e).backgroundColor, outline: getComputedStyle(e).outlineStyle, focused: document.activeElement === e }));
  assert.ok(/rgba\(0, 0, 0, 0\)|transparent/.test(dots.bg) && dots.outline === 'none', `the ⋯ after its menu closed: ${JSON.stringify(dots)}`);
  await c.page.mouse.move(5, 5);
  await more.focus();
  await c.page.keyboard.press('Shift+Tab'); await c.page.keyboard.press('Tab');
  const ring = await c.page.evaluate(() => { const e = document.activeElement; return e ? { id: e.getAttribute('data-testid'), outline: getComputedStyle(e).outlineStyle } : null; });
  assert.equal(ring?.outline, 'solid', `the keyboard still sees where it is: ${JSON.stringify(ring)}`);
  x.noErrors(c.page);
});

step('18. ERRATA 78 (verify12\'s W12b): Marc\'s booking card waits in the owner\'s window; Nadia books Marc in the app (a phone call); Marc texts « Merci, à jeudi! » → the new draft carries NO card; the old card, read again, is greyed « Ce client a déjà été réservé (…) après cette carte. », no « Réserver »; ONE job', async () => {
  h.sql(`update public.staff set prefs = prefs || '{"texts": true}' where id = '${who.owner.id}'`);
  const hook = h.sql(`insert into public.secrets (key, value) values ('call_hook', 'hook-e2e-muse-w12b') on conflict (key) do update set value = excluded.value returning value`);
  const oil = h.sql(`select id from public.services where active and deleted_at is null and price_cents is not null order by sort, name_fr limit 1`);
  const ref = `s${h.sql(`select n from (select id, row_number() over (order by sort, name_fr) n from public.services where active and deleted_at is null and (not is_promo or promo_until is null or promo_until >= public.local_today())) s where id = '${oil}'`)}`;
  const digits = h.sql(`select phone from public.customers where id = '${C.Marc}'`).replace(/\D/g, '').slice(-10);
  const texts = async (body) => {
    await fetch('http://127.0.0.1:8021/ghl/_reply', { method: 'POST', headers: { authorization: 'Bearer pit-x', 'content-type': 'application/json' }, body: JSON.stringify({ contactId: `ct_1${digits}`, body }) });
    const r = await fetch(`${h.API}/functions/v1/ring?k=${hook}&t=sms`, { method: 'POST', headers: { apikey: h.K.anon, 'content-type': 'application/json' }, body: JSON.stringify({ full_name: 'Marc Roy', phone: `+1${digits}`, message: { body } }) });
    assert.equal((await r.json()).ok, true);
  };
  const marcJobs = () => Number(h.sql(`select count(*) from public.jobs where customer_id = '${C.Marc}' and deleted_at is null and day >= public.local_today()`));
  const o = await as('owner', PHONE);
  await o.page.getByTestId('app').waitFor({ timeout: 20000 });
  await x.clearMock();
  // 1. Marc texts: the window, Muse's draft and its Thursday card, « Réserver » live
  await M.turns({ tools: [{ name: 'moments', arguments: { services: [ref], day: THURSDAY } }] }, { tools: [{ name: 'propose_booking', arguments: { offer: 1 } }] },
    { text: 'Bonjour Marc, nous avons de la place jeudi avec le camion.' });
  await texts('Bonjour, j’aimerais un changement d’huile jeudi');
  const peek = o.page.locator('[data-testid="text-peek"], [data-testid="text-head"]').first();
  const win = o.page.getByTestId('text-window');
  await Promise.race([win.waitFor({ timeout: 30000 }), peek.waitFor({ timeout: 30000 })]);
  if (!(await win.isVisible().catch(() => false))) await peek.click();
  const box = win.getByTestId('text-window-input');
  await until(() => box.inputValue(), (v) => /^Bonjour Marc/.test(v), 30000);
  await win.getByTestId('muse-reply-open-card').click();
  const sheet = o.page.getByTestId('muse-reply-card-sheet');
  const card = sheet.locator('[data-testid="muse-cv"][data-card="booking"]');
  await card.waitFor({ timeout: 20000 });
  assert.ok(await card.getByTestId('muse-booking-book').isEnabled(), '« Réserver » live while nobody booked Marc');
  const cardId = await card.getAttribute('data-id');
  await sheet.locator('.sheet-x').click();
  await sheet.waitFor({ state: 'hidden', timeout: 10000 });
  // 2. Nadia books Marc herself in the app's booking screen (he phoned): book_job, no Muse
  const bj = await x.rpcAs(await x.jwtOf(who.nadia.email), 'book_job', { p_op: randomUUID(), p_job: { customer_id: C.Marc, day: THURSDAY, block: 'day', win_start: 480, duration_min: 45, truck_id: T.complet }, p_items: [] });
  assert.ok(bj.job_id, JSON.stringify(bj).slice(0, 300));
  assert.equal(marcJobs(), 1);
  // 3. Marc texts « Merci, à jeudi! »: the window's new draft comes WITHOUT the card
  await M.turns({ text: 'Avec plaisir Marc, à jeudi.' });
  await texts('Merci, à jeudi!');
  const t0 = Date.now();
  while (Date.now() - t0 < 40000) {
    if (/^Avec plaisir/.test(await box.inputValue().catch(() => ''))) break;
    const again = win.getByTestId('muse-reply-propose');
    if (await again.isVisible().catch(() => false)) await again.click().catch(() => {});
    await o.page.waitForTimeout(500);
  }
  assert.match(await box.inputValue(), /^Avec plaisir Marc/);
  await o.page.waitForTimeout(1000);
  assert.equal(await win.getByTestId('muse-reply-open-card').count(), 0, 'the « Merci » draft carries no booking card');
  await h.shot(o.page, 'muse-18-merci-sans-carte');
  // 4. the old card read again (its own read, as the window and the panel do): greyed, why, no « Réserver »
  const read = await (await fetch(`${h.API}/functions/v1/muse`, { method: 'POST', headers: { apikey: h.K.anon, authorization: `Bearer ${who.owner.jwt}`, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'card', id: cardId }) })).json();
  assert.deepEqual([read.card?.status, read.card?.ended, read.card?.appointment?.after], ['cancelled', 'booked', true], JSON.stringify(read).slice(0, 400));
  // its « Réserver » tapped anyway (a cached window): refused with the appointment's words, nothing booked
  const tap = await (await fetch(`${h.API}/functions/v1/muse`, { method: 'POST', headers: { apikey: h.K.anon, authorization: `Bearer ${who.owner.jwt}`, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'confirm', id: cardId, base: h.APP }) })).json();
  assert.equal(tap.code, 'booked', JSON.stringify(tap).slice(0, 300));
  assert.match(tap.error, /^Ce client a déjà été réservé \(jeu\. \d{1,2} [^,]+, 8 h – 12 h\) après cette carte\.$/);
  assert.equal(marcJobs(), 1, 'never a second job for Marc');
  x.noErrors(o.page);
});

/* ERRATA 90 (round 15, verify14 W14n): « Modifier » of a card blocked by a coming appointment opens the booking screen with
   « Marc a déjà un rendez-vous … » above « Réserver » (85). Nothing may cover that line or « Réserver »: the conversation
   window folds while that screen is on (and comes back as it was when the person goes back). Measured where the eye is:
   what is on top (elementFromPoint) at the left, the centre and the right of the line and of « Réserver ». */
const onTop = (page, sel) => page.evaluate((sel) => {
  const el = [...document.querySelectorAll(sel)].filter((e) => e.getBoundingClientRect().width > 0).pop();
  if (!el) return ['none', 'none', 'none'];
  const r = el.getBoundingClientRect(), y = r.top + r.height / 2;
  return [r.left + 8, r.left + r.width / 2, r.right - 8].map((px) => {
    const e = document.elementFromPoint(px, y);
    if (e && el.contains(e)) return 'ok';
    return e ? (e.closest('[data-testid]')?.getAttribute('data-testid') || e.className || e.tagName) : 'outside';
  });
}, sel);
const PHONE_DEV = { name: 'phone', o: PHONE };
const COMPUTER_DEV = { name: 'computer', o: { kind: 'desktop', viewport: { width: 1440, height: 900 } } };
step('19. ERRATA 90 (verify14 W14n): « Modifier » of a blocked card → the booking screen; the line « Marc a déjà un rendez-vous … » and « Réserver » are on top (left, centre, right), phone and computer, light and dark, from the conversation AND from Muse\'s panel; back: the conversation as it was', async () => {
  const FRIDAY = h.sql(`select ('${THURSDAY}'::date + 1)::text`);
  const oil = h.sql(`select id from public.services where active and deleted_at is null and price_cents is not null order by sort, name_fr limit 1`);
  const ref = `s${h.sql(`select n from (select id, row_number() over (order by sort, name_fr) n from public.services where active and deleted_at is null and (not is_promo or promo_until is null or promo_until >= public.local_today())) s where id = '${oil}'`)}`;
  const digits = h.sql(`select phone from public.customers where id = '${C.Marc}'`).replace(/\D/g, '').slice(-10);
  const faults = [];
  const scene = async (dev, scheme, path) => {
    const tag = `${path}-${dev.name}-${scheme}`;
    // the world of the step, then Marc's coming appointment (Friday, made by Nadia BEFORE the card: the card is born blocked)
    h.sql(`update public.staff set prefs = prefs || '{"texts": true}' where id = '${who.owner.id}'`);
    const hook = h.sql(`insert into public.secrets (key, value) values ('call_hook', 'hook-e2e-muse-90') on conflict (key) do update set value = excluded.value returning value`);
    await fetch('http://127.0.0.1:8021/ghl/_clear', { method: 'POST', headers: { authorization: 'Bearer pit-x', 'content-type': 'application/json' }, body: '{}' });
    const bj = await x.rpcAs(await x.jwtOf(who.nadia.email), 'book_job', { p_op: randomUUID(), p_job: { customer_id: C.Marc, day: FRIDAY, block: 'am', duration_min: 45, truck_id: T.complet }, p_items: [] });
    assert.ok(bj.job_id, JSON.stringify(bj).slice(0, 300));
    const o = await M.openM({ ...dev.o, scheme });
    await h.signIn(o.page, who.owner.email, PW);
    await o.page.getByTestId('app').waitFor({ timeout: 20000 });
    const page = o.page;
    await x.clearMock();
    // Marc texts: the window opens (a phone: from its head), Muse's draft in its box (and, from the conversation, its card)
    if (path === 'conversation') await M.turns({ tools: [{ name: 'moments', arguments: { services: [ref], day: THURSDAY } }] }, { tools: [{ name: 'propose_booking', arguments: { offer: 1 } }] }, { text: 'Bonjour Marc, nous avons de la place jeudi avec le camion.' });
    else await M.turns({ text: 'Bonjour Marc, nous avons de la place jeudi avec le camion.' });
    await fetch('http://127.0.0.1:8021/ghl/_reply', { method: 'POST', headers: { authorization: 'Bearer pit-x', 'content-type': 'application/json' }, body: JSON.stringify({ contactId: `ct_1${digits}`, body: 'Bonjour, j’aimerais un changement d’huile jeudi' }) });
    const rr = await fetch(`${h.API}/functions/v1/ring?k=${hook}&t=sms`, { method: 'POST', headers: { apikey: h.K.anon, 'content-type': 'application/json' }, body: JSON.stringify({ full_name: 'Marc Roy', phone: `+1${digits}`, message: { body: 'Bonjour, j’aimerais un changement d’huile jeudi' } }) });
    assert.equal((await rr.json()).ok, true);
    const win = page.getByTestId('text-window');
    const t0 = Date.now();
    while (Date.now() - t0 < 40000 && !(await win.isVisible().catch(() => false))) {
      const peek = page.locator('[data-testid="text-peek"], [data-testid="text-head"]').first();
      if (await peek.isVisible().catch(() => false)) await peek.click().catch(() => {});
      await page.waitForTimeout(400);
    }
    const box = win.getByTestId('text-window-input');
    const words = await until(() => box.inputValue(), (v) => /^Bonjour Marc/.test(v), 30000);
    let card;
    if (path === 'conversation') {
      await win.getByTestId('muse-reply-open-card').click();
      card = page.getByTestId('muse-reply-card-sheet').locator('[data-testid="muse-cv"][data-card="booking"]');
      await card.waitFor({ timeout: 20000 });
    } else {
      // Muse's panel over the conversation (a phone: its sheet; the window waits as a head), a booking card for Marc
      await M.turns({ tools: [{ name: 'propose_booking', arguments: { customer_id: C.Marc, services: [{ service_id: SVC_OIL, qty: 1 }], moment: { day: THURSDAY, block: 'am' } } }] }, { text: 'Voici la carte.' });
      await M.ask(page, 'Réserve Marc jeudi matin');
      card = M.cardOf(page, 'booking');
      await card.waitFor({ timeout: 20000 });
    }
    await card.getByTestId('muse-card-modify').waitFor({ timeout: 15000 });
    assert.equal(await card.getByTestId('muse-booking-book').count(), 0, `${tag}: the card is blocked (no « Réserver » on it)`);
    await card.getByTestId('muse-card-modify').click();
    const line = page.getByTestId('book-coming');
    await line.waitFor({ timeout: 20000 });
    // ERRATA 107 follow-up (fix18b suites, panel-phone-dark read '' once in 4 full runs): wait for the line's words to be
    // drawn (a redraw of the bottom bar can replace the node between waitFor and the read), then read them as before
    await page.waitForFunction(() => (document.querySelector('[data-testid="book-coming"]')?.innerText || '').trim().length > 0, null, { timeout: 10000 });
    // the screen's typography (no-break spaces, word joiners around « – ») read as plain words
    assert.match(flat((await line.innerText()).replace(/[\u00a0\u202f]/g, ' ').replace(/\u2060/g, '')), /^Marc a déjà un rendez-vous ven\. \d{1,2} [^,]+, 8 h – 12 h\.$/);
    // long enough for anything that opens by itself over the screen (a window coming back, the calendar's big map under
    // a mouse that rested where « Modifier » was) to be there
    await page.waitForTimeout(2500);
    const seen = { line: await onTop(page, '[data-testid="book-coming"]'), book: await onTop(page, '[data-testid="book-confirm"]') };
    await h.shot(page, `muse-19-${tag}`);
    // and again as the picture shows it (the calendar's big map under a still mouse came between two looks)
    const again = { line: await onTop(page, '[data-testid="book-coming"]'), book: await onTop(page, '[data-testid="book-confirm"]') };
    for (const look of [seen, again]) for (const [what, pts] of Object.entries(look)) if (pts.some((v) => v !== 'ok')) faults.push(`${tag}: ${what} covered ${JSON.stringify(pts)}`);
    if (await page.locator('[data-testid="route-hover"], [data-testid="pick-label"]').first().isVisible().catch(() => false)) faults.push(`${tag}: a time's words or its map opened by themselves (the mouse did not move)`);
    // back: the conversation as it was (its words, its card button), on top again — a phone through Muse's panel may come
    // back under Muse's sheet, the window waiting as a head as before « Modifier »
    await page.goBack();
    await page.waitForFunction(() => !/^#\/book/.test(location.hash), null, { timeout: 10000 });
    await page.waitForTimeout(600);
    const sheetOpen = await page.getByTestId('muse-panel').isVisible().catch(() => false);
    if (!(path === 'panel' && dev.name === 'phone' && sheetOpen)) {
      if (!(await win.isVisible().catch(() => false))) faults.push(`${tag}: back — the conversation window did not come back`);
      else {
        if ((await box.inputValue()) !== words) faults.push(`${tag}: back — the box lost its words`);
        const top = await onTop(page, '[data-testid="text-window-input"]');
        if (top.some((v) => v !== 'ok')) faults.push(`${tag}: back — the window's box not on top ${JSON.stringify(top)}`);
        if (path === 'conversation' && !(await win.getByTestId('muse-reply-open-card').isVisible().catch(() => false))) faults.push(`${tag}: back — « Voir la carte de réservation » gone`);
      }
    }
    x.noErrors(page);
  };
  for (const path of ['conversation', 'panel']) {
    for (const dev of [PHONE_DEV, COMPUTER_DEV]) {
      for (const scheme of ['light', 'dark']) {
        try { await scene(dev, scheme, path); } catch (e) { faults.push(`${path}-${dev.name}-${scheme}: ${String(e && e.message || e).slice(0, 300)}`); await M.onFail(`19-${path}-${dev.name}-${scheme}`); }
        await M.endStep();
      }
    }
  }
  assert.deepEqual(faults, [], faults.join('\n'));
});

step('20. ERRATA 105: « Annuler » in the app (Nadia, a phone) and another person’s change of the ADDRESS of that same appointment (Hassan, the app’s « Modifier »: a PATCH of its row) at the same instant ×10 (offsets −5…+8 ms) → no error shown, « Job annulée », the new address kept, never an answer 500 to the app', async () => {
  // verify17's V17-8 in a real browser: « Annuler » takes the block then the row, the address the row then the block
  // (its trigger re-plans the block); PostgreSQL may still stop one of them (40P01), the server tries it again
  const OFFS = [0, 1, 2, 3, 5, 8, -1, -2, -3, -5];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const s = await as('nadia', PHONE);
  const { page } = s;
  const answers = [];
  page.on('response', (r) => { if (/\/rest\/v1\/rpc\/job_step/.test(r.url())) answers.push(r.status()); });
  const place = async (jid, k) => {
    const r = await fetch(`${h.API}/rest/v1/jobs?id=eq.${jid}`, { method: 'PATCH',
      headers: { apikey: h.K.anon, authorization: `Bearer ${who.owner.jwt}`, 'content-type': 'application/json', prefer: 'return=representation' },
      body: JSON.stringify({ address: `${2200 + k} rue Rachel Est, Montréal, QC`, postal_code: 'H2J 2J2', lat: 45.5301 + k / 10000, lng: -73.5702 }) });
    const text = await r.text();
    return { http: r.status, rows: r.ok ? JSON.parse(text).length : null, body: r.ok ? null : text.slice(0, 200) };
  };
  const rounds = [];
  for (let k = 0; k < 10; k++) {
    const off = OFFS[k];
    customer(`Ana${k}`, 'Verrou', `514 555-09${10 + k}`, `${300 + k} rue Rachel Est, Montréal, QC`, 45.5240, -73.5750);
    customer(`Bob${k}`, 'Verrou', `514 555-09${30 + k}`, `${500 + k} av. Mont-Royal Est, Montréal, QC`, 45.5260, -73.5800);
    const jid = stop(`Ana${k}`, T.complet, THURSDAY, 1, 540, 480);
    stop(`Bob${k}`, T.complet, THURSDAY, 2, 600, 480);
    let addr = null;
    await page.unroute('**/rest/v1/rpc/job_step').catch(() => undefined);
    await page.route('**/rest/v1/rpc/job_step', async (route) => {
      // the address leaves `off` ms after « Annuler » (before it when negative), both on their way at the same instant
      if (!addr) addr = (async () => { if (off > 0) await sleep(off); return place(jid, k); })();
      if (off < 0) await sleep(-off);
      await route.continue();
    });
    await page.goto(h.APP + `#/job/${jid}`);
    await page.getByTestId('job-menu').click({ timeout: 15000 });
    await page.getByTestId('menu-cancel').click();
    // the sheet clears its box once it is drawn: the reason typed until « Annuler la job » can be pressed
    const box = page.locator('label.field textarea').last();
    await box.waitFor({ timeout: 10000 });
    await until(async () => { await box.fill('Le client a rappelé'); await page.waitForTimeout(250); return page.getByTestId('ask-ok').isEnabled(); }, (v) => v === true, 8000);
    const t0 = Date.now();
    await page.getByTestId('ask-ok').click();
    const toasts = () => page.locator('[data-testid^="toast-"]').evaluateAll((els) => els.map((e) => ({ kind: e.getAttribute('data-testid'), text: e.innerText.replace(/\s+/g, ' ').trim() })));
    const all = await until(toasts, (l) => l.some((t) => /Job annulée|Gardé sur le téléphone/.test(t.text) || t.kind === 'toast-bad'), 15000);
    const ms = Date.now() - t0;
    const shown = all.find((t) => /Job annulée|Gardé sur le téléphone/.test(t.text)) ?? null;
    const bad = all.filter((t) => t.kind === 'toast-bad').map((t) => t.text);
    const a = addr ? await addr : null;
    const row = h.sql(`select status || '|' || coalesce(address, '') from public.jobs where id = '${jid}'`).split('|');
    rounds.push({ k, off, ms, shown, bad, address: a, status: row[0], kept: row[1] });
    for (const b of await page.locator('.toast-x').all()) await b.click().catch(() => undefined);
  }
  console.log('ERRATA 105 browser', JSON.stringify({ rounds, answers }));
  for (const r of rounds) {
    assert.deepEqual(r.bad, [], `round ${r.k}: an error shown: ${JSON.stringify(r)}`);
    assert.ok(r.shown && /Job annulée/.test(r.shown.text), `round ${r.k}: « Job annulée » not said: ${JSON.stringify(r)}`);
    assert.equal(r.status, 'cancelled', JSON.stringify(r));
    assert.deepEqual([r.address?.http, r.address?.rows], [200, 1], `round ${r.k}: the address: ${JSON.stringify(r)}`);
    assert.match(r.kept, new RegExp(`^${2200 + r.k} rue Rachel Est`), JSON.stringify(r));
  }
  assert.deepEqual(answers.filter((st) => st >= 500), [], `an answer 500 reached the app: ${JSON.stringify(answers)}`);
  x.noErrors(page);
});
