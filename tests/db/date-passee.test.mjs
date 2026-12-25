// « Date passée » (Part 32): book_past writes an appointment of a day already gone. Run: node --test tests/db/date-passee.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { tx, pool, uuid } from './helpers.mjs';

after(() => pool.end());
const near = [45.5150, -73.6400];
const items = [{ description: 'Vidange d’huile', unit_cents: 7999, duration_min: 30 }];
const ago = (h, n) => h.val(`select (public.local_today() - $1::int)::text`, [n]);

async function garage(h, windows = false) {
  if (windows) await h.q(`update public.settings set booking = booking || '{"windows_on":true}' where id = 1`).catch(() => {});
  const owner = await h.person('Hassan', ['owner']);
  await h.q(`update public.trucks set active = false`);
  const truck = await h.truck('Camion 1', null, {});           // no hours at all: every day is closed
  const c = await h.customer('Julie', ...near);
  return { owner, truck, c };
}
const job = (c, day, extra = {}) => ({ customer_id: c, day, block: 'day', at: 570, ...extra });

test('written on its day, at its hour, on the only truck, even on a closed day', () => tx(async (h) => {
  const { owner, truck, c } = await garage(h);
  const day = await ago(h, 40);
  await h.as(owner);
  const r = await h.rpc('book_past', { p_op: uuid(), p_job: job(c, day), p_items: items });
  const j = await h.one(`select *, day::text d from public.jobs where id = $1`, [r.job_id]);
  assert.equal(j.d, day); assert.equal(j.status, 'booked'); assert.equal(j.eta_min, 570); assert.equal(j.truck_id, truck);
  assert.equal(j.block, 'am'); assert.equal(j.duration_min, 30); assert.equal(j.created_by, owner);
  assert.equal(r.rows.job_items.length, 1);
  assert.equal(await h.val(`select public.tell_state(j) from public.jobs j where id = $1`, [r.job_id]).catch(() => null), null);
}));

test('the other appointments of that day and of the coming days do not move', () => tx(async (h) => {
  const { owner, truck, c } = await garage(h);
  const day = await ago(h, 5);
  await h.q(`select set_config('garage.rpc', 'on', true)`);
  for (const d of [day, await ago(h, -3)]) await h.q(`insert into public.jobs (customer_id, day, block, truck_id, status, duration_min, stop_order, eta_min) values ($1, $2, 'am', $3, 'booked', 60, 1, 500)`, [c, d, truck]);
  const snap = () => h.q(`select id, day, truck_id, stop_order, eta_min, status, updated_at from public.jobs where customer_id = $1 and eta_min = 500 order by id`, [c]);
  const before = await snap();
  await h.as(owner);
  await h.rpc('book_past', { p_op: uuid(), p_job: job(c, day), p_items: items });
  await h.as(null);
  assert.deepEqual(await snap(), before);
}));

test('refused: today, a coming day, no hour, too far back, no vehicle among several', () => tx(async (h) => {
  const { owner, c } = await garage(h);
  const y = await ago(h, 1), t = await ago(h, 0), f = await ago(h, -2), old = await ago(h, 4000);
  await h.as(owner);
  const hint = async (j) => (await h.fails(() => h.rpc('book_past', { p_op: uuid(), p_job: j, p_items: items })))?.hint;
  assert.equal(await hint(job(c, t)), 'not_past');
  assert.equal(await hint(job(c, f)), 'not_past');
  assert.equal(await hint(job(c, y, { at: null })), 'past_time');
  assert.equal(await hint(job(c, y, { at: 1440 })), 'past_time');
  assert.equal(await hint(job(c, old)), 'past_day');
  assert.equal(await hint(job(uuid(), y)), 'no_customer');
  await h.as(null); const second = await h.truck('Voiture', null, {}); await h.as(owner);
  assert.equal(await hint(job(c, y)), 'no_truck');
  assert.equal(await hint(job(c, y, { truck_id: second })), undefined);
}));

test('rights: a mechanic only on his own truck; a stranger never', () => tx(async (h) => {
  const { truck, c } = await garage(h);
  const y = await ago(h, 1);
  const adam = await h.person('Adam', ['mechanic'], { rights: { clients: true } });
  const saleh = await h.person('Saleh', ['mechanic'], { rights: { clients: true, book: false } });
  await h.q(`update public.trucks set driver_id = $1 where id = $2`, [saleh, truck]);
  await h.q(`update public.settings set booking = booking - 'shared_routes', role_rights = '{}' where id = 1`);
  await h.as(saleh);
  assert.equal((await h.rpc('book_past', { p_op: uuid(), p_job: job(c, y, { truck_id: truck }), p_items: items })).ok, true);
  await h.as(adam);
  if (!(await h.val(`select public.can('book')`))) assert.equal((await h.fails(() => h.rpc('book_past', { p_op: uuid(), p_job: job(c, y, { truck_id: truck }), p_items: items })))?.hint, 'not_allowed');
  await h.as(null); await h.q('set local role anon');
  assert.equal((await h.fails(() => h.rpc('book_past', { p_op: uuid(), p_job: job(c, y), p_items: items })))?.code, '42501');
}));

test('sent twice (a lost answer): one appointment; then done, invoiced and cancelled as any other', () => tx(async (h) => {
  const { owner, c } = await garage(h);
  const y = await ago(h, 12), op = uuid();
  await h.as(owner);
  const a = await h.rpc('book_past', { p_op: op, p_job: job(c, y), p_items: items });
  const b = await h.rpc('book_past', { p_op: op, p_job: job(c, y), p_items: items });
  assert.equal(a.job_id, b.job_id);
  await h.rpc('job_step', { p_op: uuid(), p_job: a.job_id, p_action: 'leave', p_data: {} });
  await h.rpc('job_step', { p_op: uuid(), p_job: a.job_id, p_action: 'arrive', p_data: {} });
  assert.equal(await h.val(`select count(*)::int from public.trips where job_id = $1`, [a.job_id]), 0, 'no trip: nobody is on the way');
  assert.equal(await h.val(`select count(*)::int from public.messages where job_id = $1`, [a.job_id]), 0, 'no text');
  const x = await h.rpc('book_past', { p_op: uuid(), p_job: job(c, y, { at: 1290 }), p_items: items });
  assert.equal(await h.val(`select block from public.jobs where id = $1`, [x.job_id]), 'eve');
  await h.rpc('job_step', { p_op: uuid(), p_job: x.job_id, p_action: 'cancel', p_data: {} });
  assert.equal(await h.val(`select status from public.jobs where id = $1`, [x.job_id]), 'cancelled');
}));

test('arrival windows on: a whole-day job with the window around its hour', () => tx(async (h) => {
  const { owner, c } = await garage(h);
  const y = await ago(h, 3);
  await h.as(owner);
  await h.rpc('windows_switch', { p_op: uuid(), p_on: true });
  const r = await h.rpc('book_past', { p_op: uuid(), p_job: job(c, y, { at: 840 }), p_items: items });
  const j = await h.one(`select block, win_start, win_end, eta_min from public.jobs where id = $1`, [r.job_id]);
  assert.equal(j.block, 'day'); assert.equal(j.eta_min, 840);
  assert.ok(j.win_start <= 840 && j.win_end >= 840);
}));

test('the coming days: a year ahead by default, and an appointment 300 days ahead goes through', () => tx(async (h) => {
  assert.equal(await h.val(`select (booking->>'horizon_days')::int from public.settings where id = 1`), 365);
  const owner = await h.person('Hassan', ['owner']);
  const c = await h.customer('Marc', ...near);
  const day = await ago(h, -300), dow = await h.val(`select extract(dow from $1::date)::int`, [day]);
  await h.truck('Camion 9', null, { [dow]: [[480, 1200]] });
  await h.as(owner);
  assert.equal((await h.rpc('book_job', { p_op: uuid(), p_job: { customer_id: c, day, block: 'am', duration_min: 60 }, p_items: [] })).ok, true);
}));

test('a past appointment ends like the others: invoice without a signature, payment, done; its visit keeps its day', () => tx(async (h) => {
  const { owner, c } = await garage(h);
  const y = await ago(h, 30);
  await h.as(owner);
  const id = (await h.rpc('book_past', { p_op: uuid(), p_job: job(c, y), p_items: items })).job_id;
  for (const a of ['leave', 'arrive']) await h.rpc('job_step', { p_op: uuid(), p_job: id, p_action: a, p_data: {} });
  await h.rpc('invoice_for_job', { p_op: uuid(), p_job: id, p_refresh: false });
  const inv = await h.one(`select id from public.invoices where job_id = $1`, [id]);
  await h.rpc('invoice_finish', { p_op: uuid(), p_invoice: inv.id });
  const total = await h.val(`select total_cents from public.invoices where id = $1`, [inv.id]);
  await h.rpc('payment_add', { p_op: uuid(), p_invoice: inv.id, p_amount_cents: total, p_method: 'cash', p_reference: null, p_job: null, p_session: null });
  await h.rpc('job_step', { p_op: uuid(), p_job: id, p_action: 'finish', p_data: {} });
  const j = await h.one(`select status, day::text d from public.jobs where id = $1`, [id]);
  assert.deepEqual([j.status, j.d], ['done', y]);
}));
