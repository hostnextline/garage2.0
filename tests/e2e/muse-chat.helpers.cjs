// Muse in the conversations, in a real browser (contract §15.4 step 10, §21.1–§21.2): what E6's tests/e2e/muse.test.cjs
// runs for its step 10, written by E7 (the strip is E7's). A customer texts (the fake GoHighLevel holds the text, its
// webhook reaches `ring`): the owner's « Texto entrant » window opens on a computer, « Muse prépare une réponse… », the
// words go INTO the window's box with a booking card; the window's own « Envoyer » sends exactly one message; « Réserver »
// on the card books it with one confirmation text. A shared number: « C'est qui ? » first. The window stays beside the
// open Muse panel. Every request to Meta is the fake's; nothing live.
const assert = require('node:assert/strict');

const MOCK = 'http://127.0.0.1:8021';
const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const until = async (get, ok, ms = 30000) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await get(); if (ok(v)) return v; await new Promise((r) => setTimeout(r, 250)); } return v; };
const digitsOf = (p) => String(p).replace(/\D/g, '').slice(-10);

/** the customer writes: GoHighLevel holds the text, then its automation posts the webhook to `ring` */
async function texts(h, hook, phone, body, name) {
  const g = await fetch(`${MOCK}/ghl/_reply`, { method: 'POST', headers: { authorization: 'Bearer pit-x', 'content-type': 'application/json' }, body: JSON.stringify({ contactId: `ct_1${digitsOf(phone)}`, body }) });
  assert.ok(g.ok, 'the fake GoHighLevel holds the text');
  const r = await fetch(`${h.API}/functions/v1/ring?k=${hook}&t=sms`, { method: 'POST', headers: { apikey: h.K.anon, 'content-type': 'application/json' },
    body: JSON.stringify({ full_name: name, phone: `+1${digitsOf(phone)}`, message: { body } }) });
  const d = await r.json();
  assert.equal(d.ok, true, JSON.stringify(d));
  return d.id;
}
/** the reference Muse is given for a service (« s1 », « s2 »…: the price list in its order, chat/profile.ts) */
const refOf = (h, serviceId) => `s${h.sql(`select n from (select id, row_number() over (order by sort, name_fr) n from public.services
  where active and deleted_at is null and (not is_promo or promo_until is null or promo_until >= public.local_today())) s where id = '${serviceId}'`)}`;

async function customerTexts({ M, x, h, who, C, PW, THURSDAY }) {
  // Hassan takes the texts in his account; the address GoHighLevel posts to
  h.sql(`update public.staff set prefs = prefs || '{"texts": true}' where id = '${who.owner.id}'`);
  const hook = h.sql(`insert into public.secrets (key, value) values ('call_hook', 'hook-e2e-muse-chat') on conflict (key) do update set value = excluded.value returning value`);
  const oil = h.sql(`select id from public.services where active and deleted_at is null and price_cents is not null order by sort, name_fr limit 1`);
  const marc = h.sql(`select phone from public.customers where id = '${C.Marc}'`);
  const o = await M.openM(M.COMPUTER);
  await h.signIn(o.page, who.owner.email, PW);
  await o.page.getByTestId('app').waitFor({ timeout: 20000 });
  await x.clearMock();

  // 1. Marc texts: the window opens, Muse drafts as Hassan (the moments for THIS customer, then his booking card)
  await M.turns({ tools: [{ name: 'moments', arguments: { services: [refOf(h, oil)], day: THURSDAY } }] }, { tools: [{ name: 'propose_booking', arguments: { offer: 1 } }] },
    { text: 'Bonjour Marc, nous avons de la place jeudi avec le camion.' });
  await texts(h, hook, marc, 'Bonjour, j’aimerais un changement d’huile jeudi', 'Marc Roy');
  const win = o.page.getByTestId('text-window');
  await win.waitFor({ timeout: 30000 });
  const strip = win.getByTestId('muse-reply');
  await strip.waitFor({ timeout: 20000 });
  const box = win.getByTestId('text-window-input');
  const words = await until(() => box.inputValue(), (v) => /^Bonjour Marc/.test(v), 30000);
  assert.equal(words, 'Bonjour Marc, nous avons de la place jeudi avec le camion.');
  assert.equal(flat(await win.getByTestId('muse-reply-written').innerText()), 'Écrit par Muse : relis avant d’envoyer');
  // the booking card opens in a sheet from « Voir la carte de réservation » (ERRATA 67: as on the phone)
  const openCard = win.getByTestId('muse-reply-open-card');
  await openCard.waitFor({ timeout: 20000 });
  await h.shot(o.page, 'muse-10-chat');
  assert.deepEqual((await M.ghlTexts()).filter((m) => /Bonjour Marc/.test(m)), [], 'nothing at GoHighLevel before the window’s « Envoyer »');

  // 2. the window's own « Envoyer »: exactly one message, the box empty
  await win.getByTestId('text-window-send').click();
  await until(() => M.ghlTexts(), (l) => l.filter((m) => m === words).length === 1, 20000);
  assert.equal((await M.ghlTexts()).filter((m) => m === words).length, 1, 'exactly one message');
  await until(() => box.inputValue(), (v) => v === '', 10000);

  // 3. « Réserver » on the card (in its sheet, left of where the panel docks): one job and one booking confirmation text, at once
  await openCard.click();
  const sheet = o.page.getByTestId('muse-reply-card-sheet');
  const card = sheet.locator('[data-testid="muse-cv"][data-card="booking"]');
  await card.waitFor({ timeout: 20000 });
  assert.ok(await card.getByTestId('muse-map').count() + await card.getByTestId('muse-map-none').count() >= 1, 'the card has its map (or says why not)');
  await h.shot(o.page, 'muse-10-chat-card');
  await card.getByTestId('muse-booking-book').click();
  await until(() => M.stateOf(card), (v) => v === 'Fait ✓', 30000);
  assert.equal(h.sql(`select count(*) from public.jobs where customer_id = '${C.Marc}' and day = '${THURSDAY}' and via = 'muse'`), '1');
  const booked = (l) => l.filter((m) => m !== words && /confirmé/.test(m) && /Marc/.test(m));
  const confirmations = await until(() => M.ghlTexts(), (l) => booked(l).length >= 1, 20000);
  assert.equal(booked(confirmations).length, 1, 'one confirmation text: ' + JSON.stringify(confirmations));
  await o.page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden', timeout: 10000 });

  // 4. the window stays beside the open Muse panel (a computer: left of it, never under it). The host sets `muse-docked`
  //    before the browser paints (a layout effect); the measure is polled anyway, so a slow frame never reads as a fault
  //    (build-verify: one frame between the panel and the class made this step red 2 of 2)
  await M.openPanel(o.page);
  const at = await until(async () => ({ w: await win.boundingBox(), panel: await o.page.locator('.muse-panel').boundingBox() }),
    (v) => !!v.w && !!v.panel && v.w.x + v.w.width <= v.panel.x + 1, 5000);
  assert.ok(at.w && at.panel && at.w.x + at.w.width <= at.panel.x + 1, `the window left of the panel: ${JSON.stringify(at)}`);

  // 5. a number on two files: « C’est qui ? » first, then the draft for the one picked
  const shared = '514 555-0899';
  const a = h.sql(`insert into public.customers (first_name, last_name, phone, city, lat, lng, lang) values ('Paul', 'Partage', '${shared}', 'Montréal', 45.53, -73.61, 'fr') returning id`);
  const b = h.sql(`insert into public.customers (first_name, last_name, phone, city, lat, lng, lang) values ('Lise', 'Partage', '${shared}', 'Montréal', 45.53, -73.61, 'fr') returning id`);
  await M.turns({ text: 'Bonjour Lise, quel jour vous conviendrait ?' });
  await texts(h, hook, shared, 'Bonjour, une place cette semaine ?', 'Partage');
  // a window is open (one at a time): the new number comes as a round head; a tap opens its window
  const head = o.page.locator('[data-testid="text-peek"]').filter({ hasText: 'Partage' }).or(o.page.locator('[data-testid="text-head"][title*="Partage"]')).first();
  await head.waitFor({ timeout: 30000 });
  await head.click();
  await o.page.getByTestId('text-window-who').filter({ hasText: 'Partage' }).waitFor({ timeout: 15000 });
  const who2 = o.page.locator('[data-testid="text-window"] [data-testid="muse-cv"][data-card="who"]');
  await who2.waitFor({ timeout: 30000 });
  assert.deepEqual((await who2.getByTestId('muse-who-pick').allInnerTexts()).map(flat).sort(), ['Lise Partage', 'Paul Partage']);
  await who2.getByTestId('muse-who-pick').filter({ hasText: 'Lise' }).click();
  await until(() => o.page.getByTestId('text-window-input').inputValue(), (v) => v === 'Bonjour Lise, quel jour vous conviendrait ?', 30000);
  h.sql(`delete from public.customers where id in ('${a}', '${b}')`);
  x.noErrors(o.page);
}

module.exports = { customerTexts };
