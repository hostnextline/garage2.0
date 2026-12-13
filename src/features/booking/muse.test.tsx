/* « Modifier » of Muse's booking card (contract §8.4): #/book?muse=ID opens the booking screen filled from the proposal
   ({action:'proposal'}, the function pretended): the customer or the new customer, the car, the work, the problem, the
   notes, the day wished. The calendar and the price list are replaced by stubs (their own tests are theirs). */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import type { BlockPickerProps } from '../../domain/moment/choice';
import type { ServicePickerProps } from '../../shared/moment/ServicePicker';

const muse = vi.hoisted(() => ({ proposalArgs: vi.fn() }));
const ui = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('../../shared/muse/api', async (orig) => ({ ...(await orig<typeof import('../../shared/muse/api')>()), proposalArgs: muse.proposalArgs }));
vi.mock('../../ui', async (orig) => ({ ...(await orig<typeof import('../../ui')>()), toast: ui.toast }));
vi.mock('../../data/api', async (orig) => ({ ...(await orig<typeof import('../../data/api')>()), suggestBlocks: vi.fn().mockResolvedValue([]) }));
vi.mock('../../shared/places/withPosition', () => ({ withPosition: async (p: unknown) => p }));
vi.mock('../../shared/jobs/CarFirst', () => ({ OilHint: () => null }));
vi.mock('../../shared/moment/BlockPicker', () => ({
  BlockPicker: (p: BlockPickerProps) => <span data-testid="stub-moment">{p.value ? `${p.value.day} ${p.value.block}` : 'none'}</span>
}));
vi.mock('../../shared/moment/ServicePicker', () => ({
  ServicePicker: (p: ServicePickerProps) => <div data-testid="stub-services" data-lines={p.value.map((i) => `${i.description}:${i.unit_cents}`).join(',')} />
}));

import { upsertLocal, clearAll } from '../../data/store';
import { access } from '../../data/auth';
import { addDays, today } from '../../lib/dates';
import { lang } from '../../lib/i18n';
import BookScreen from './BookScreen';

const ID = '7b0c6f7e-1d2a-4f3b-9c5e-0a1b2c3d4e5f';
const DAY = addDays(today(), 2);
const box = document.createElement('div');
document.body.appendChild(box);
const q = (id: string) => box.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const wait = async (ms = 30) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const draw = async (query: string) => { await act(() => render(<BookScreen params={{}} query={new URLSearchParams(query)} />, box)); await wait(60); };

beforeEach(() => {
  lang.value = 'fr';
  access.value = { id: 'me', full_name: 'Bureau', short_name: null, email: null, phone: null, roles: ['office'], owner: false, lang: 'fr', prefs: {}, color: null,
    rights: { book: true, agenda: true, clients: true } as never, trucks: [] };
  upsertLocal('settings', [{ id: '1', booking: {}, taxes: { enabled: true, tps: 0.05, tvq: 0.09975 }, messages: { on: { booking: true } } }], { force: true });
  upsertLocal('trucks', [{ id: 'T1', name: 'Camion', active: true, sort: 0 }], { force: true });
  upsertLocal('services', [{ id: 's-oil', name_fr: 'Changement d’huile', name_en: 'Oil change', category: 'entretien', price_cents: 8999, duration_min: 45, taxable: true, active: true, sort: 0, includes: [], is_promo: false, promo_until: null }], { force: true });
  upsertLocal('customers', [{ id: 'c-1', first_name: 'Julie', last_name: 'Tremblay', phone: '514 555-0141', address: '1 rue A', lat: 45.5, lng: -73.6 }], { force: true });
  upsertLocal('vehicles', [{ id: 'v-1', customer_id: 'c-1', year: 2019, make: 'Honda', model: 'Civic' }, { id: 'v-2', customer_id: 'c-1', year: 2012, make: 'Toyota', model: 'Yaris' }], { force: true });
  muse.proposalArgs.mockReset(); ui.toast.mockReset();
});
afterEach(() => { act(() => render(null, box)); clearAll(); access.value = null; });

describe('#/book?muse=ID (« Modifier » of Muse’s booking card)', () => {
  it('a customer on file: the proposal asked once; their car, the work, the problem, the notes and the day wished filled in', async () => {
    muse.proposalArgs.mockResolvedValue({ ok: true, kind: 'booking', args: { customer_id: 'c-1', vehicle_id: 'v-2', services: [{ service_id: 's-oil', qty: 1 }],
      problem: 'bruit en tournant', notes: 'chien dans la cour', moment: { day: DAY, block: 'pm' } } });
    await draw(`muse=${ID}`);
    expect(muse.proposalArgs).toHaveBeenCalledTimes(1);
    expect(muse.proposalArgs).toHaveBeenCalledWith(ID);
    expect(q('stub-services')!.dataset.lines).toBe('Changement d’huile:8999');
    expect(q('stub-moment')!.textContent).toBe(`${DAY} pm`);
    expect(box.textContent).toContain('Julie Tremblay');
    expect([...box.querySelectorAll('textarea')].map((x) => x.value)).toEqual(expect.arrayContaining(['bruit en tournant', 'chien dans la cour']));
    // the car chosen: the Yaris (the customer's second car)
    const chosen = [...box.querySelectorAll('[data-testid="vehicle-chips"] button[aria-pressed="true"]')].map((b) => b.textContent);
    expect(chosen).toEqual([expect.stringContaining('Yaris')]);
  });
  it('a new customer: the « Appel entrant » panels with their name, number and car; the title stays « Réserver »', async () => {
    muse.proposalArgs.mockResolvedValue({ ok: true, kind: 'chat_booking', args: { new_customer: { first_name: 'Marc', last_name: 'Roy', lang: 'fr', phone: '4385550199', car: { year: 2015, make: 'Mazda', model: '3' } },
      services: [{ service_id: 's-oil', qty: 1 }], moment: { day: DAY, block: 'am' } } });
    await draw(`muse=${ID}`);
    expect((q('call-first') as HTMLInputElement).value).toBe('Marc');
    expect((q('call-last') as HTMLInputElement).value).toBe('Roy');
    expect((q('call-who')!.querySelector('input[type=tel]') as HTMLInputElement).value).toMatch(/^438\D*555\D*0199$/);
    expect(q('call-car')).toBeTruthy();
    expect(q('stub-services')!.dataset.lines).toBe('Changement d’huile:8999');
    expect(box.textContent).not.toContain('Appel entrant');
  });
  it('a proposal Muse no longer has (expired, not this person’s): said, the form stays empty to fill', async () => {
    muse.proposalArgs.mockResolvedValue({ ok: false, code: 'expired', error: 'x' });
    await draw(`muse=${ID}`);
    expect(ui.toast).toHaveBeenCalledWith('Muse n’a pas retrouvé ce rendez-vous à réserver\u00a0: remplis la réservation ici.');
    expect(q('stub-services')!.dataset.lines).toBe('');
  });
});

describe('ERRATA 85: the booking screen opened by « Modifier » of a card blocked by a coming appointment says it above « Réserver »', () => {
  const NB = (x: string) => x.replace(/[\u00a0\u202f]/g, ' ').replace(/\u2060/g, '');
  const SOON = addDays(today(), 3);
  const fill = { ok: true, kind: 'chat_booking', args: { customer_id: 'c-1', vehicle_id: 'v-2', services: [{ service_id: 's-oil', qty: 1 }], moment: { day: DAY, block: 'pm' } } };
  const coming = (o: Record<string, unknown> = {}) => upsertLocal('jobs', [{ id: 'j-9', number: 9, customer_id: 'c-1', vehicle_id: 'v-2', day: SOON, block: 'am', status: 'booked', truck_id: 'T1', duration_min: 45, ...o }], { force: true });
  const dayFr = () => { const d = new Date(`${SOON}T12:00:00Z`); return `${['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'][d.getUTCDay()]} ${d.getUTCDate()} ${['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'][d.getUTCMonth()]}`; };
  it('the same car: « Julie a déjà un rendez-vous {jour}, 8 h – 12 h. » in amber, above « Réserver »', async () => {
    coming();
    muse.proposalArgs.mockResolvedValue(fill);
    await draw(`muse=${ID}`);
    const line = q('book-coming');
    expect(line, box.innerHTML.slice(0, 400)).not.toBeNull();
    expect(line!.dataset.blocks).toBe('true');
    expect(NB(line!.textContent!)).toBe(`Julie a déjà un rendez-vous ${dayFr()}, 8 h – 12 h.`);
    // above the red button
    const order = [...box.querySelectorAll('[data-testid="book-coming"], [data-testid="book-confirm"]')].map((e) => (e as HTMLElement).dataset.testid);
    expect(order[0]).toBe('book-coming');
    expect(order).toContain('book-confirm');
  });
  it('no car named on that appointment counts as the same car; a window of « Plages d’arrivée » says its hours', async () => {
    coming({ vehicle_id: null, block: 'day', win_start: 600, win_end: 840, win_flex: false });
    muse.proposalArgs.mockResolvedValue(fill);
    await draw(`muse=${ID}`);
    expect(NB(q('book-coming')!.textContent!)).toBe(`Julie a déjà un rendez-vous ${dayFr()}, 10 h – 14 h.`);
  });
  it('another named car: said with that car, not in amber', async () => {
    coming({ vehicle_id: 'v-1' });
    muse.proposalArgs.mockResolvedValue(fill);
    await draw(`muse=${ID}`);
    expect(q('book-coming')!.dataset.blocks).toBe('false');
    expect(NB(q('book-coming')!.textContent!)).toBe(`Julie a déjà un rendez-vous ${dayFr()}, 8 h – 12 h (2019 Honda Civic).`);
  });
  it('nothing coming (a past one, a cancelled one): no line; the plain booking screen (no Muse card) is unchanged', async () => {
    coming({ status: 'cancelled' });
    muse.proposalArgs.mockResolvedValue(fill);
    await draw(`muse=${ID}`);
    expect(q('book-coming')).toBeNull();
    act(() => render(null, box));
    coming();
    await draw('customer=c-1');
    expect(q('book-coming')).toBeNull();
  });
});

describe('ERRATA 91: one number, two files — the booking screen of a card blocked by the OTHER file\'s appointment says it too (verify14 W14m C)', () => {
  const NB = (x: string) => x.replace(/[\u00a0\u202f]/g, ' ').replace(/\u2060/g, '');
  const SOON = addDays(today(), 3);
  const fill = { ok: true, kind: 'chat_booking', args: { customer_id: 'c-1', vehicle_id: 'v-2', services: [{ service_id: 's-oil', qty: 1 }], moment: { day: DAY, block: 'pm' } } };
  // a duplicate file of Julie: the same number typed another way
  const dup = (o: Record<string, unknown> = {}) => upsertLocal('customers', [{ id: 'c-2', first_name: 'Julie', last_name: 'Tremblay', phone: '+1 (514) 555-0141', address: '1 rue A', lat: 45.5, lng: -73.6, ...o }]);
  const jobOfDup = (o: Record<string, unknown> = {}) => upsertLocal('jobs', [{ id: 'j-8', number: 8, customer_id: 'c-2', vehicle_id: null, day: SOON, block: 'am', status: 'booked', truck_id: 'T1', duration_min: 45, ...o }], { force: true });
  const dayFr = () => { const d = new Date(`${SOON}T12:00:00Z`); return `${['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'][d.getUTCDay()]} ${d.getUTCDate()} ${['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'][d.getUTCMonth()]}`; };
  it('the other file\'s appointment (no car named): in amber, above « Réserver »', async () => {
    dup(); jobOfDup();
    muse.proposalArgs.mockResolvedValue(fill);
    await draw(`muse=${ID}`);
    expect(q('book-coming'), box.innerHTML.slice(0, 300)).not.toBeNull();
    expect(q('book-coming')!.dataset.blocks).toBe('true');
    expect(NB(q('book-coming')!.textContent!)).toBe(`Julie a déjà un rendez-vous ${dayFr()}, 8 h – 12 h.`);
  });
  it('the other file\'s own row of the same car (make, model, year) blocks; another model is said with its car', async () => {
    dup();
    upsertLocal('vehicles', [{ id: 'v-3', customer_id: 'c-2', year: 2012, make: 'toyota', model: 'Yaris ' }, { id: 'v-4', customer_id: 'c-2', year: 2018, make: 'Mazda', model: '3' }]);
    jobOfDup({ vehicle_id: 'v-3' });
    muse.proposalArgs.mockResolvedValue(fill);
    await draw(`muse=${ID}`);
    expect(q('book-coming')!.dataset.blocks).toBe('true');
    act(() => render(null, box));
    jobOfDup({ vehicle_id: 'v-4' });
    await draw(`muse=${ID}`);
    expect(q('book-coming')!.dataset.blocks).toBe('false');
    expect(NB(q('book-coming')!.textContent!)).toBe(`Julie a déjà un rendez-vous ${dayFr()}, 8 h – 12 h (2018 Mazda 3).`);
  });
  it('a file with another number, or a deleted duplicate: no line', async () => {
    dup({ phone: '514 555-0199' }); jobOfDup();
    muse.proposalArgs.mockResolvedValue(fill);
    await draw(`muse=${ID}`);
    expect(q('book-coming')).toBeNull();
    act(() => render(null, box));
    dup({ deleted_at: '2026-12-01T00:00:00Z' });
    await draw(`muse=${ID}`);
    expect(q('book-coming')).toBeNull();
  });
});
