/* Round 14 (ERRATA-v2 84–87): (84 a) a booking card the server would refuse is never drawn live — one still `proposed`
   whose customer was booked after it (`appointment.after`: a read that lost a race) is drawn ended `booked`; (86) a card
   never shows both « Réserver » and « Réserver quand même »: the moment still offered → « Réserver » only; not offered →
   one sentence that says why and « Réserver quand même » only; (87) a blocked card never says « En attente de ta
   confirmation », a greyed card's heading says how it ended. The pretended world of cards-round13.test.tsx. */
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
import type { BookingCard, Card, CardMoment } from '../cardTypes';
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

describe('ERRATA 84 (a): a live « Réserver » is never drawn for a card the server would refuse', () => {
  it('a card still `proposed` whose appointment was made after it (a read that lost the race) is drawn ended `booked`: greyed, « Ce client a déjà été réservé (…) après cette carte. », no « Réserver », no promise', async () => {
    await show(booking({ kind: 'chat_booking', status: 'proposed', appointment: { ...APPT, after: true } }));
    expect(q('muse-booking-book')).toBeNull();
    expect(q('muse-card-choice-force')).toBeNull();
    expect(q('muse-card-modify')).toBeNull();
    expect(q('muse-booking-text')).toBeNull();
    expect(box.querySelector('.muse-cv')?.getAttribute('data-ended')).toBe('true');
    expect(NB(q('muse-card-state')!.textContent!)).toBe('Ce client a déjà été réservé (jeu. 17 déc., 8 h – 12 h) après cette carte.');
  });
  it('a `draft` card (the window\'s) the same; a card whose appointment is not after it keeps its buttons', async () => {
    await show(booking({ kind: 'chat_booking', status: 'draft', appointment: { ...APPT, after: true } }));
    expect(q('muse-booking-book')).toBeNull();
    expect(box.querySelector('.muse-cv')?.getAttribute('data-ended')).toBe('true');
    await show(booking({ kind: 'chat_booking', appointment: { ...APPT, blocks: false, car: { year: 2012, make: 'Ford', model: 'Focus' } } }));
    expect(q('muse-booking-book')).not.toBeNull();
  });
  it('the waiting count (the red « 1 ») does not count it', async () => {
    const { waitingCards } = await import('../../../features/muse/session');
    const turn = (c: Card) => ({ cards: [c] }) as never;
    expect(waitingCards([turn(booking({ appointment: { ...APPT, after: true } }))])).toBe(0);
    expect(waitingCards([turn(booking())])).toBe(1);
  });
});

describe('ERRATA 86: a booking card never shows both « Réserver » and « Réserver quand même »', () => {
  const buttons = () => [...box.querySelectorAll('[data-testid="muse-card-actions"] button')].map((b) => NB(b.textContent!));
  it('the moment still offered: « Réserver » only, no sentence', async () => {
    await show(booking({ offered: true }));
    expect(buttons()).toEqual(['Réserver', 'Modifier', 'Annuler']);
    expect(q('muse-booking-gone')).toBeNull();
  });
  it('not offered, owner / office (`force`): ONE sentence that says why above, and « Réserver quand même » only', async () => {
    await show(booking({ offered: false, offered_why: 'full', choices: [{ choice: 'force' }] }));
    expect(buttons()).toEqual(['Réserver quand même', 'Modifier', 'Annuler']);
    expect(q('muse-booking-book')).toBeNull();
    expect(NB(q('muse-booking-gone')!.textContent!)).toBe('Ce moment n’est plus offert : il n’y a plus de place à ce moment-là.');
    const order = [...box.querySelectorAll('[data-testid="muse-booking-gone"], [data-testid="muse-card-actions"]')].map((e) => (e as HTMLElement).dataset.testid);
    expect(order).toEqual(['muse-booking-gone', 'muse-card-actions']);
    for (const [why, words] of [['far', 'il ajoute trop de route à cette journée'], ['kind', 'pas avec ce véhicule'], [null, 'l’horaire a changé']] as const) {
      await show(booking({ offered: false, offered_why: why, choices: [{ choice: 'force' }] }));
      expect(NB(q('muse-booking-gone')!.textContent!)).toBe(`Ce moment n’est plus offert : ${words}.`);
    }
    lang.value = 'en';
    await show(booking({ offered: false, offered_why: 'full', choices: [{ choice: 'force' }] }));
    expect(NB(q('muse-booking-gone')!.textContent!)).toBe('This time is no longer offered: there is no room left at that time.');
    expect(buttons()[0]).toBe('Book anyway');
  });
  it('« Réserver quand même » books with the force choice', async () => {
    api.confirmCard.mockResolvedValue({ ok: true, card: booking({ status: 'done', done: { href: '#/job/J1', undo: true } }) });
    await show(booking({ offered: false, offered_why: 'full', choices: [{ choice: 'force' }] }));
    await act(async () => { q('muse-card-choice-force')!.click(); });
    await tick();
    expect(api.confirmCard).toHaveBeenCalledWith(ID, { choice: 'force' });
  });
  // ERRATA 93 (round 15) replaces round 14's « the sentence and « Réserver » alone »: that « Réserver » could only be refused
  it('not offered and no « quand même » (a conversation’s card, a mechanic): the sentence and « Modifier · Annuler » only — never a « Réserver » that can only be refused (ERRATA 93)', async () => {
    await show(booking({ kind: 'chat_booking', offered: false, offered_why: 'far' }));
    expect(buttons()).toEqual(['Modifier', 'Annuler']);
    expect(q('muse-booking-book')).toBeNull();
    // it cannot book from the card: no promise of a text, no « En attente de ta confirmation » (as a blocked card)
    expect(q('muse-booking-text')).toBeNull();
    expect(q('muse-card-state')?.textContent ?? '').toBe('');
    expect(NB(q('muse-booking-gone')!.textContent!)).toBe('Ce moment n’est plus offert : il ajoute trop de route à cette journée.');
  });
  it('a card that ended or cannot book says nothing of the moment', async () => {
    await show(booking({ status: 'cancelled', ended: 'replaced', offered: false, offered_why: 'full', choices: [{ choice: 'force' }] }));
    expect(q('muse-booking-gone')).toBeNull();
    await show(booking({ offered: false, offered_why: 'full', choices: [{ choice: 'force' }], appointment: APPT }));
    expect(q('muse-booking-gone')).toBeNull();
    expect(q('muse-card-choice-force')).toBeNull();
  });
});

describe('ERRATA 87: card words — a blocked card never waits for a confirmation; a greyed card says how it ended in its heading', () => {
  const title = () => NB(box.querySelector('.muse-cv-title')!.textContent!);
  it('a card blocked by a coming appointment: no « En attente de ta confirmation » (it cannot be confirmed), the amber line and its hint stay', async () => {
    await show(booking({ kind: 'chat_booking', appointment: APPT }));
    expect(box.textContent).not.toContain('En attente de ta confirmation');
    expect(q('muse-booking-appt')!.dataset.blocks).toBe('true');
    expect(title()).toBe('Rendez-vous à réserver');
    // a card that can book still waits for it
    await show(booking({ kind: 'chat_booking' }));
    expect(q('muse-card-state')!.textContent).toBe('En attente de ta confirmation');
  });
  it('the heading of a greyed card: replaced, booked elsewhere (or by the other card), cancelled, expired, refused — never « Rendez-vous à réserver »', async () => {
    const cases: [Partial<BookingCard>, string][] = [
      [{ status: 'cancelled', ended: 'replaced' }, 'Carte remplacée'],
      [{ status: 'cancelled', ended: 'booked', appointment: { ...APPT, after: true } }, 'Client déjà réservé'],
      [{ status: 'proposed', appointment: { ...APPT, after: true } }, 'Client déjà réservé'],
      [{ status: 'cancelled', ended: 'sibling' }, 'Client déjà réservé'],
      [{ status: 'cancelled' }, 'Réservation annulée'],
      [{ status: 'expired' }, 'Carte expirée'],
      [{ status: 'proposed', expires_at: new Date(Date.now() - 60000).toISOString() }, 'Carte expirée'],
      [{ status: 'refused', refused: { code: 'has_job', error: '' }, appointment: APPT }, 'Client déjà réservé'],
      [{ status: 'refused', refused: { code: 'superseded', error: 'Ce client vient d’être réservé par une carte plus récente.' } }, 'Client déjà réservé'],
      [{ status: 'refused', refused: { code: 'block_full', error: 'Ce bloc est plein.' } }, 'Réservation refusée']
    ];
    for (const [o, words] of cases) {
      await show(booking({ kind: 'chat_booking', ...o }));
      expect(title(), JSON.stringify(o)).toBe(words);
      expect(box.querySelector('.muse-cv')?.getAttribute('data-ended'), JSON.stringify(o)).toBe('true');
    }
    lang.value = 'en';
    await show(booking({ status: 'cancelled', ended: 'replaced' }));
    expect(title()).toBe('Card replaced');
    await show(booking({ status: 'cancelled', ended: 'booked' }));
    expect(title()).toBe('Customer already booked');
  });
});

describe('round 14, seen on the AFTER pictures', () => {
  it('87: the blocked card’s empty state line takes no room (the fifth shoot’s gap between the hint and the buttons)', async () => {
    const disk = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync: (p: URL, enc: 'utf8') => string };
    const css = disk.readFileSync(new URL(import.meta.url.replace(/cards\/[^/]*$/, '') + 'cards.css'), 'utf8');
    expect(css).toMatch(/\.muse-card-state:empty\s*\{\s*display:\s*none;?\s*\}/);
    await show(booking({ kind: 'chat_booking', appointment: APPT }));
    expect(q('muse-card-state')!.childNodes.length).toBe(0);
  });
  it('89: the car of the appointment never breaks after its year (« (2017 / Toyota Corolla) » on the phone)', async () => {
    await show(booking({ appointment: { ...APPT, blocks: false, car: { year: 2017, make: 'Toyota', model: 'Corolla' } } }));
    expect(q('muse-booking-appt')!.textContent).toContain('(2017 Toyota Corolla)');
  });
});
