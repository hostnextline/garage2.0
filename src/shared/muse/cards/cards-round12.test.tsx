/* Round 12 (ERRATA-v2 72 d): a card that no longer waits is never shown with a live « Réserver » — greyed, with why
   (« Remplacée par une carte plus récente », « Ce client vient d’être réservé par une autre carte »); a card still waiting
   reads its state again when another card arrives on this phone, when the app comes back on screen, and every minute.
   The pretended world of cards-round11.test.tsx. */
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
import type { ActionCard, BookingCard, Card, CardMoment, MomentsCard } from '../cardTypes';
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
const move = (o: Partial<ActionCard> = {}): ActionCard => ({
  type: 'action', id: ID, kind: 'move', status: 'proposed', expires_at: LATER, target: { job_id: 'J1' }, tainted: null, choices: [], changed: null, refused: null, steps: [], done: null,
  title: 'Déplacer Jean T. à demain', lines: [{ label: 'Moment', before: 'mardi, matin', after: 'mercredi, 15 h' }], warnings: [{ level: 'amber', words: 'Denis sera en retard de 25 min' }],
  ask: ASK, message: null, place: null, ...o
});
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

describe('ERRATA 72 (d): a card that no longer waits', () => {
  it('replaced by a newer card: greyed, « Remplacée par une carte plus récente », no « Réserver »', async () => {
    await show(booking({ kind: 'chat_booking', status: 'cancelled', ended: 'replaced' }));
    expect(q('muse-card-state')?.textContent).toBe('Remplacée par une carte plus récente');
    expect(q('muse-booking-book')).toBeNull();
    expect(box.querySelector('.muse-cv')?.classList.contains('muse-cv-ended')).toBe(true);
  });
  it('the customer booked by another card: « Ce client vient d’être réservé par une autre carte »', async () => {
    await show(booking({ kind: 'chat_booking', status: 'cancelled', ended: 'booked' }));
    expect(q('muse-card-state')?.textContent).toBe('Ce client vient d’être réservé par une autre carte');
    expect(q('muse-booking-book')).toBeNull();
  });
  it('refused by the claim (`superseded`): the server’s words, greyed', async () => {
    await show(booking({ kind: 'chat_booking', status: 'refused', refused: { code: 'superseded', error: 'Ce client vient d’être réservé par une carte plus récente.' } }));
    expect(q('muse-card-state')?.textContent).toBe('Refusé\u00a0: Ce client vient d’être réservé par une carte plus récente.');
    expect(box.querySelector('.muse-cv')?.classList.contains('muse-cv-ended')).toBe(true);
  });
  it('a places card replaced: greyed, its moments no longer tappable', async () => {
    const places: MomentsCard = { type: 'moments', id: ID, status: 'cancelled', expires_at: LATER, offers: [moment()], area: null, taken: false, tainted: null, ended: 'replaced' };
    await show(places);
    expect(q('muse-card-state')?.textContent).toBe('Remplacée par une carte plus récente');
    expect((q('muse-moment-1') as HTMLButtonElement).disabled).toBe(true);
  });
  it('an English person: « Replaced by a newer card »', async () => {
    lang.value = 'en';
    await show(move({ status: 'cancelled', ended: 'replaced' }));
    expect(q('muse-card-state')?.textContent).toBe('Replaced by a newer card');
  });
  it('a card still waiting and a waiting card that is just cancelled by the person: not « Remplacée »', async () => {
    await show(booking({ kind: 'chat_booking' }));
    expect(q('muse-booking-book')).not.toBeNull();
    expect(box.querySelector('.muse-cv')?.classList.contains('muse-cv-ended')).toBe(false);
    await show(booking({ kind: 'chat_booking', status: 'cancelled' }));
    expect(q('muse-card-state')?.textContent).toBe('Annulé');
  });
});

describe('ERRATA 72 (d): a waiting card reads its state again', () => {
  const two = document.createElement('div');
  document.body.appendChild(two);
  afterEach(() => { act(() => render(null, two)); });
  it('another card arrives on this phone → the waiting one asks the server: replaced → greyed, no « Réserver »', async () => {
    api.readCard.mockResolvedValue({ ok: true, card: booking({ kind: 'chat_booking', status: 'cancelled', ended: 'replaced' }) });
    await show(booking({ kind: 'chat_booking' }));
    expect(q('muse-booking-book')).not.toBeNull();
    expect(api.readCard).not.toHaveBeenCalled();
    await act(async () => { render(<MuseCard card={booking({ id: '11111111-2222-4333-8444-555555555555', kind: 'chat_booking' })} />, two); });
    await tick(); await tick();
    expect(api.readCard).toHaveBeenCalledWith(ID);
    expect(q('muse-booking-book')).toBeNull();
    expect(q('muse-card-state')?.textContent).toBe('Remplacée par une carte plus récente');
  });
  it('the app comes back on screen → the waiting card asks; still waiting → unchanged', async () => {
    api.readCard.mockResolvedValue({ ok: true, card: booking({ kind: 'chat_booking' }) });
    await show(booking({ kind: 'chat_booking' }));
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await tick();
    expect(api.readCard).toHaveBeenCalledTimes(1);
    expect(q('muse-booking-book')).not.toBeNull();
  });
  it('every minute while on screen: another person booked the customer → « Ce client vient d’être réservé par une autre carte »', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    try {
      api.readCard.mockResolvedValue({ ok: true, card: booking({ kind: 'chat_booking', status: 'cancelled', ended: 'booked' }) });
      await show(booking({ kind: 'chat_booking' }));
      await act(async () => { vi.advanceTimersByTime(61_000); });
      await tick();
      expect(api.readCard).toHaveBeenCalled();
      expect(q('muse-card-state')?.textContent).toBe('Ce client vient d’être réservé par une autre carte');
      expect(q('muse-booking-book')).toBeNull();
    } finally { vi.useRealTimers(); }
  });
  it('a card that no longer waits never asks; no signal changes nothing', async () => {
    await show(booking({ kind: 'chat_booking', status: 'done', done: { href: '#/job/J1', undo: false } }));
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(api.readCard).not.toHaveBeenCalled();
    api.readCard.mockRejectedValue(new TypeError('Failed to fetch'));
    await show(booking({ kind: 'chat_booking' }));
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await tick();
    expect(q('muse-booking-book')).not.toBeNull();
  });
});

describe('ERRATA 75–76 on the cards', () => {
  it('75: the move card — « Confirmer » the whole row, « Choisir une autre heure » and « Annuler » side by side under it', async () => {
    await show(move({ choices: [{ choice: 'late_ok' }] }));
    const row = q('muse-card-actions')!;
    expect(row.classList.contains('is-lead')).toBe(true);
    expect([...row.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Confirmer', 'Choisir une autre heure', 'Annuler']);
    // « Confirmer » alone on its row, the two others together in the row under it
    expect([...row.children].map((e) => e.textContent)).toEqual(['Confirmer', 'Choisir une autre heureAnnuler']);
    // another kind keeps its usual row
    await show(booking());
    expect(q('muse-card-actions')!.classList.contains('is-lead')).toBe(false);
  });
  it('76: the moment line\'s « · » has a no-break space before it (it may end a line, never start one), on the booking card and on « Places possibles »', async () => {
    await show(booking());
    const when = q('muse-booking-when')!.textContent!;
    expect(when).toContain(' · ');
    expect(when).not.toMatch(/ ·/);
    const places: MomentsCard = { type: 'moments', id: ID, status: 'draft', expires_at: LATER, offers: [moment()], area: null, taken: false, tainted: null };
    await show(places);
    const line = box.querySelector('.muse-moment-line')!.textContent!;
    expect(line.replace(/[  ]/g, ' ')).toMatch(/^Jeu\.? 17 déc\.? · 13 h – 17 h · avec le camion · \+ 12 min de route$/);
    expect(line).not.toMatch(/ ·/);
  });
});
