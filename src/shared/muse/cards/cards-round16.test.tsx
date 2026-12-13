/* Round 16 (ERRATA-v2 97): a card ended by « Modifier » (the booking screen took it: `cancelled` / `continued` on the
   server) is drawn ended everywhere it is shown again — Muse's panel, a conversation's « Voir la carte de réservation »:
   « Continué dans l'app », no « Réserver », no promise of a text, no red count. verify15 W15f / W15h: the card drawn again
   was live (« En attente de ta confirmation », « Réserver ») and its « Réserver » ended in « Annulé ». The pretended world of
   cards-round14.test.tsx. */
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
import { phaseOf, isEnded } from './state';
import { waitingCards } from '../../../features/muse/session';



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

const ended = (c: Card): Record<string, unknown> => c as unknown as Record<string, unknown>;

describe('ERRATA 97: a booking card ended by « Modifier » is drawn ended wherever it is shown again', () => {
  it('« Modifier » opens the booking screen and hands back the card ended (`cancelled`, `continued`): the panel\'s thread keeps that, not the live card', async () => {
    const got: Card[] = [];
    await show(booking(), { onCard: (c: Card) => got.push(c) });
    expect(q('muse-booking-book')).toBeTruthy();
    await act(async () => { q('muse-card-modify')!.click(); });
    await tick();
    expect(seen.nav).toEqual([`/book?muse=${ID}`]);
    expect(got.length).toBe(1);
    expect([ended(got[0]).status, ended(got[0]).ended]).toEqual(['cancelled', 'continued']);
    // the view tapped: « Continué dans l'app », nothing to book
    expect(NB(q('muse-card-state')!.textContent || '')).toBe('Continué dans l’app');
    expect(q('muse-booking-book')).toBeNull();
    expect(q('muse-booking-text')).toBeNull();
  });
  it('the card drawn again (the thread\'s copy, or the server\'s read: `cancelled` / `continued`) is ended: greyed, its heading and state line say it continued in the app, no « Réserver », no « Modifier », no promise of a text', async () => {
    await show(booking({ status: 'cancelled', ended: 'continued' } as never));
    const shell = box.querySelector('[data-card="booking"]') as HTMLElement;
    expect(shell.dataset.ended).toBe('true');
    expect(NB(shell.querySelector('.muse-cv-title')!.textContent || '')).toBe('Réservation continuée dans l’app');
    expect(q('muse-card-state')!.dataset.phase).toBe('continued');
    expect(NB(q('muse-card-state')!.textContent || '')).toBe('Continué dans l’app');
    for (const id of ['muse-booking-book', 'muse-card-choice-force', 'muse-card-modify', 'muse-card-cancel', 'muse-booking-text']) expect(q(id), id).toBeNull();
    // the same in English
    lang.value = 'en';
    await show(booking({ status: 'cancelled', ended: 'continued' } as never));
    expect(NB(box.querySelector('.muse-cv-title')!.textContent || '')).toBe('Booking continued in the app');
    expect(NB(q('muse-card-state')!.textContent || '')).toBe('Continued in the app');
  });
  it('a card still waiting on this phone that reads its state again (another card arrived) and finds it continued: drawn ended', async () => {
    api.readCard.mockResolvedValue({ ok: true, card: booking({ status: 'cancelled', ended: 'continued' } as never) });
    await show(booking());
    expect(q('muse-booking-book')).toBeTruthy();
    // another card arrives on this phone: the waiting ones read their state again
    const other = document.createElement('div');
    document.body.appendChild(other);
    await act(async () => { render(<MuseCard card={booking({ id: 'another-card-0000-0000-000000000000' })} />, other); });
    await tick(); await tick();
    expect(api.readCard).toHaveBeenCalledWith(ID);
    expect(q('muse-card-state')!.dataset.phase).toBe('continued');
    expect(q('muse-booking-book')).toBeNull();
    act(() => render(null, other)); other.remove();
  });
  it('no red count: a card continued in the app is not waiting', () => {
    const turn = (c: Card) => ({ cards: [c] }) as never;
    expect(waitingCards([turn(booking())])).toBe(1);
    expect(waitingCards([turn(booking({ status: 'cancelled', ended: 'continued' } as never))])).toBe(0);
  });
  it('the state: `cancelled` with `continued` is the phase « continued », and it is an ended phase (greyed)', () => {
    expect(phaseOf({ status: 'cancelled', expires_at: LATER, changed: null, ended: 'continued' } as never, Date.now())).toBe('continued');
    expect(phaseOf({ status: 'cancelled', expires_at: LATER, changed: null, ended: null } as never, Date.now())).toBe('cancelled');
    expect(isEnded('continued')).toBe(true);
  });
});

describe('ERRATA 99 (a): the owner\'s card whose moment is no longer offered keeps its three buttons on one row where it fits', () => {
  it('« Réserver quand même · Modifier · Annuler »: the row says it may fit them (`is-fit`: the long label wraps inside its button); the offered card and the mechanic\'s two buttons as before', async () => {
    await show(booking({ offered: false, offered_why: 'full', choices: [{ choice: 'force' }] } as never));
    const row = q('muse-card-actions')!;
    expect([...row.querySelectorAll('button')].map((b) => NB(b.textContent || ''))).toEqual(['Réserver quand même', 'Modifier', 'Annuler']);
    expect(row.classList.contains('is-fit')).toBe(true);
    await show(booking());
    expect(q('muse-card-actions')!.classList.contains('is-fit')).toBe(false);
    await show(booking({ offered: false, offered_why: 'full', choices: [] } as never));
    expect(q('muse-card-actions')!.classList.contains('is-fit')).toBe(false);
  });
});
