/* Round 13 (ERRATA-v2 78, 79, 81): a booking card says the customer's appointment read from the jobs table (any source):
   the same car or none named → « Marc a déjà un rendez-vous jeu. 17 déc., 8 h – 12 h. » above the buttons and NO
   « Réserver »; another named car → said with that car, it still books; made after the card → the card ended, « Ce client
   a déjà été réservé (…) après cette carte. »; the other card of one answer → « … par l’autre carte »; a card never
   promises the confirmation text once it cannot book; « Rendez-vous réservé » after « Réserver »; « avec le camion » in
   one piece. The pretended world of cards-round12.test.tsx. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';

const seen = vi.hoisted(() => ({ maps: [] as unknown[], nav: [] as string[], asked: [] as unknown[], orders: [] as string[], mounted: false }));
const api = vi.hoisted(() => ({ confirmCard: vi.fn(), pickMoment: vi.fn(), reviseCard: vi.fn(), cancelCard: vi.fn(), undoCard: vi.fn(), readCard: vi.fn() }));
vi.mock('../api', async (orig) => ({ ...(await orig<typeof import('../api')>()), ...api }));
vi.mock('../../map/MapView', () => ({ MapView: (p: unknown) => { seen.maps.push(p); return null; } }));
vi.mock('../../map/useRoads', () => ({ useRoads: () => 0, roadOf: (leg: { points: unknown }) => leg.points, roadTotal: () => null, roadAdded: () => null, roadState: () => 'known' }));
vi.mock('../../moment/deviceDay', () => ({ dayOf: () => ({ home: { lat: 45.5, lng: -73.65, label: 'Centrale', address: '' }, trucks: [{ id: 'T1', name: 'Camion', color: '#D3000E', driver_id: null }],
  jobs: [{ id: 'J1', number: 41, truck_id: 'T1', order: 1, eta_min: 600, status: 'booked', block: 'pm', name: 'Jean', address: '', lat: 45.52, lng: -73.6 }], people: [], trips: [] }) }));
vi.mock('../../../platform/router', async (orig) => ({ ...(await orig<typeof import('../../../platform/router')>()), navigate: (to: string) => { seen.nav.push(to); } }));
vi.mock('../../jobs/textAsk', () => ({ askMovedText: (j: unknown, o: unknown) => { seen.asked.push([j, o]); return true; }, toldDayAfter: () => undefined }));
vi.mock('../../jobs/DayOrderHost', () => ({ openDayOrder: (day: string) => { seen.orders.push(day); } }));
vi.mock('../../jobs/hosts', () => ({ hostMounted: () => seen.mounted }));
// the address field: a button that picks a sure place (the real one asks TomTom and Photon)
vi.mock('../../places/AddressField', async (orig) => ({
  ...(await orig<typeof import('../../places/AddressField')>()),
  AddressField: (p: { value: { address: string }; onValue: (v: unknown) => void }) => (
    <div data-testid="fake-address">
      <span data-testid="fake-address-value">{p.value.address}</span>
      <button data-testid="fake-pick" onClick={() => p.onValue({ address: '1200 boul. Chomedey', unit: null, postal_code: 'H7V 2X1', lat: 45.56, lng: -73.74, city: 'Laval' })} />
    </div>
  )
}));

// the customer picker: a button that picks the file C1 (the real one searches the phone's copy)
vi.mock('../../customers/CustomerPicker', () => ({
  CustomerPicker: (p: { onPick: (id: string | null) => void }) => <button data-testid="fake-customer-pick" onClick={() => p.onPick('C1')} />
}));

import { lang } from '../../../lib/i18n';
import { access } from '../../../data/auth';
import { replaceLocal, clearAll } from '../../../data/store';
import type { Access } from '../../../data/types';
import type { BookingCard, Card, CardMoment, MomentsCard } from '../cardTypes';
import { MuseCard } from './MuseCard';



const box = document.createElement('div');
document.body.appendChild(box);
const q = (id: string) => box.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const show = async (card: Card, hooks: Record<string, unknown> = {}) => { await act(async () => { render(null, box); render(<MuseCard card={card} {...hooks} />, box); }); await tick(); };

const person = (o: Partial<Access>): Access => ({ id: 'S1', full_name: 'Hassan', short_name: 'Hassan', email: null, phone: null, roles: ['owner'], owner: true, lang: 'fr', prefs: {}, color: null,
  rights: { map: true, book: true } as Access['rights'], trucks: [], ...o } as Access);
const LATER = new Date(Date.now() + 10 * 60000).toISOString();
const ID = '7b0c6f7e-1d2a-4f3b-9c5e-0a1b2c3d4e5f';
const ASK = { day: '2026-12-17', block: 'pm', truckId: 'T1', lat: 45.5, lng: -73.62, when: 'Jeudi, 13 h à 17 h' };
const moment = (o: Partial<CardMoment> = {}): CardMoment => ({ n: 1, day: '2026-12-17', block: 'pm', win_start: null, win_end: null, flex: false, kind: 'truck', add_min: 12, unmeasured: false, best: true, ask: ASK, ...o });
const booking = (o: Partial<BookingCard> = {}): BookingCard => ({
  type: 'booking', id: ID, kind: 'booking', status: 'proposed', expires_at: LATER, target: { customer_id: 'C1' }, tainted: null, choices: [], changed: null, refused: null, steps: [], done: null,
  customer: { id: 'C1', name: 'Marc Tremblay' }, new_customer: null, dupes: [], car: { vehicle_id: 'V1', year: 2012, make: 'Honda', model: 'Civic', vin: null },
  services: [{ service_id: 'S-oil', name: 'Changement d’huile', qty: 1, unit_cents: 8999 }], total_cents: 8999, moment: moment(), others: [moment({ n: 2, day: '2026-12-18', best: false })],
  place: null, area: null, text: { first_name: 'Marc', off: null }, problem: null, notes: null, ...o
});

beforeEach(() => {
  seen.maps = []; seen.nav = []; seen.asked = []; seen.orders = []; seen.mounted = false;
  Object.values(api).forEach((f) => f.mockReset());
  lang.value = 'fr';
  access.value = person({});
  replaceLocal('settings', [{ id: '1', booking: { blocks: [{ key: 'am', start: 480, end: 720 }, { key: 'pm', start: 780, end: 1020 }, { key: 'eve', start: 1020, end: 1200 }] }, messages: { on: {} } } as never]);
  replaceLocal('trucks', [{ id: 'T1', name: 'Camion', active: true, sort: 0 }] as never);
  replaceLocal('customers', [{ id: 'C1', first_name: 'Jean', last_name: 'T.', phone: '5145550141', sms_ok: true }] as never);
  replaceLocal('jobs', [{ id: 'J1', number: 41, customer_id: 'C1', day: '2026-12-16', block: 'am', status: 'booked', truck_id: 'T1', duration_min: 60 }] as never);
});
afterEach(() => { act(() => render(null, box)); clearAll(); });

const NB = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ').replace(/\u2060/g, '');
const APPT = { day: '2026-12-17', from: 480, to: 720, car: null, after: false, blocks: true };

describe('ERRATA 78 (c): a booking card says the customer’s coming appointment', () => {
  it('the same car (or none named): the line above the buttons, NO « Réserver » (nor « Réserver quand même »), « Modifier » and « Annuler » stay, no promise of a text', async () => {
    await show(booking({ kind: 'chat_booking', appointment: APPT, choices: [{ choice: 'force' }] }));
    const line = q('muse-booking-appt')!;
    expect(line.dataset.blocks).toBe('true');
    expect(NB(line.textContent!)).toBe('Marc a déjà un rendez-vous jeu. 17 déc., 8 h – 12 h.Pour un deuxième rendez-vous de la même voiture, touche « Modifier ».');
    // the appointment's moment never breaks inside
    expect(line.querySelector('.banner, [role="status"], div')!.textContent).toContain('jeu.\u00a017\u00a0déc.,\u00a08\u00a0h\u00a0\u2060–\u2060\u00a012\u00a0h');
    expect(q('muse-booking-book')).toBeNull();
    expect(q('muse-card-choice-force')).toBeNull();
    expect(q('muse-card-modify')).not.toBeNull();
    expect(q('muse-card-cancel')).not.toBeNull();
    expect(q('muse-booking-text')).toBeNull();
    // above the buttons
    const order = [...box.querySelectorAll('[data-testid="muse-booking-appt"], [data-testid="muse-card-actions"]')].map((e) => (e as HTMLElement).dataset.testid);
    expect(order).toEqual(['muse-booking-appt', 'muse-card-actions']);
  });
  it('another named car: the line says which car, « Réserver » stays, the text is promised', async () => {
    await show(booking({ appointment: { ...APPT, blocks: false, car: { year: 2012, make: 'Ford', model: 'Focus' } } }));
    expect(q('muse-booking-appt')!.dataset.blocks).toBe('false');
    expect(NB(q('muse-booking-appt')!.textContent!)).toBe('Marc a déjà un rendez-vous jeu. 17 déc., 8 h – 12 h (2012 Ford Focus).');
    expect(q('muse-booking-book')).not.toBeNull();
    expect(q('muse-booking-text')?.textContent).toBe('Marc recevra le texto de confirmation.');
  });
  it('a window of « Plages d’arrivée » says its hours; a flexible day « dans la journée »; English', async () => {
    await show(booking({ appointment: { ...APPT, from: 600, to: 840 } }));
    expect(NB(q('muse-booking-appt')!.textContent!)).toMatch(/^Marc a déjà un rendez-vous jeu\. 17 déc\., 10 h – 14 h\./);
    await show(booking({ appointment: { ...APPT, from: null, to: null } }));
    expect(NB(q('muse-booking-appt')!.textContent!)).toMatch(/^Marc a déjà un rendez-vous jeu\. 17 déc\., dans la journée\./);
    lang.value = 'en';
    await show(booking({ appointment: APPT }));
    expect(NB(q('muse-booking-appt')!.textContent!)).toMatch(/^Marc already has an appointment Thu,? Dec\.? 17, 8 a\.m\. – 12 p\.m\.For/);
  });
  it('the claim refused it (`has_job`): greyed, « Refusé : Marc a déjà un rendez-vous … »', async () => {
    await show(booking({ status: 'refused', refused: { code: 'has_job', error: '' }, appointment: APPT }));
    expect(NB(q('muse-card-state')!.textContent!)).toBe('Refusé : Marc a déjà un rendez-vous jeu. 17 déc., 8 h – 12 h.');
    expect(box.querySelector('.muse-cv')?.classList.contains('muse-cv-ended')).toBe(true);
    expect(q('muse-booking-text')).toBeNull();
  });
});

describe('ERRATA 78 (b), 79: a card ended by an appointment made after it, or by the other card of its answer', () => {
  it('booked anywhere after the card: greyed, « Ce client a déjà été réservé (jeu. 17 déc., 8 h – 12 h) après cette carte. », no « Réserver », no promise', async () => {
    await show(booking({ kind: 'chat_booking', status: 'cancelled', ended: 'booked', appointment: { ...APPT, after: true } }));
    expect(NB(q('muse-card-state')!.textContent!)).toBe('Ce client a déjà été réservé (jeu. 17 déc., 8 h – 12 h) après cette carte.');
    expect(q('muse-booking-book')).toBeNull();
    expect(q('muse-booking-appt')).toBeNull();
    expect(q('muse-booking-text')).toBeNull();
    expect(box.querySelector('.muse-cv')?.classList.contains('muse-cv-ended')).toBe(true);
  });
  it('the other card of the same answer booked: « Ce client vient d’être réservé par l’autre carte »', async () => {
    await show(booking({ status: 'cancelled', ended: 'sibling' }));
    expect(q('muse-card-state')?.textContent).toBe('Ce client vient d’être réservé par l’autre carte');
    expect(q('muse-booking-book')).toBeNull();
    lang.value = 'en';
    await show(booking({ status: 'cancelled', ended: 'sibling' }));
    expect(q('muse-card-state')?.textContent).toBe('This customer was just booked by the other card');
  });
  it('a waiting card that reads its state: its appointment came (another device, the agenda) → it shows it at once', async () => {
    api.readCard.mockResolvedValue({ ok: true, card: booking({ kind: 'chat_booking', appointment: APPT }) });
    await show(booking({ kind: 'chat_booking' }));
    expect(q('muse-booking-book')).not.toBeNull();
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await tick();
    expect(q('muse-booking-book')).toBeNull();
    expect(q('muse-booking-appt')!.dataset.blocks).toBe('true');
  });
});

describe('ERRATA 81: a card never promises what will not happen', () => {
  it('replaced, cancelled, expired, refused: no « Marc recevra le texto de confirmation. »', async () => {
    for (const o of [{ status: 'cancelled', ended: 'replaced' }, { status: 'cancelled' }, { status: 'expired' }, { status: 'refused', refused: { code: 'superseded', error: 'Ce client vient d’être réservé par une carte plus récente.' } }] as Partial<BookingCard>[]) {
      await show(booking({ kind: 'chat_booking', ...o }));
      expect(q('muse-booking-text'), JSON.stringify(o)).toBeNull();
    }
    await show(booking({ kind: 'chat_booking' }));
    expect(q('muse-booking-text')?.textContent).toBe('Marc recevra le texto de confirmation.');
  });
  it('after « Réserver »: the heading says « Rendez-vous réservé »', async () => {
    await show(booking());
    expect(box.querySelector('.muse-cv')!.textContent).toContain('Rendez-vous à réserver');
    await show(booking({ status: 'done', done: { href: '#/job/J1', undo: true } }));
    expect(box.querySelector('.muse-cv')!.textContent).toContain('Rendez-vous réservé');
    expect(box.querySelector('.muse-cv')!.textContent).not.toContain('Rendez-vous à réserver');
    expect(q('muse-booking-text')).toBeNull();
  });
  it('the moment line never breaks inside « avec le camion » (nor « avec la voiture »), booking card and « Places possibles »', async () => {
    await show(booking());
    expect(q('muse-booking-when')!.textContent).toContain('avec\u00a0le\u00a0camion');
    await show(booking({ moment: moment({ kind: 'car' }) }));
    expect(q('muse-booking-when')!.textContent).toContain('avec\u00a0la\u00a0voiture');
    const places: MomentsCard = { type: 'moments', id: ID, status: 'draft', expires_at: LATER, offers: [moment()], area: null, taken: false, tainted: null };
    await show(places);
    expect(box.querySelector('.muse-moment-line')!.textContent).toContain('avec\u00a0le\u00a0camion');
  });
});
