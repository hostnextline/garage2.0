/* Round 17 (ERRATA-v2 102): an ended booking card's map shows the card's own stop as it was proposed — the day as it was
   when the card was made (`made_at`), never re-planned with the appointment booked after it (the eighth shoot,
   16-carte-continuee: « 1 Marc · 2 Nouveau rendez-vous », « Arrêt 2 sur 2 » on a card continued and booked on the app's
   screen). A live card draws the day as it is now. The pretended world of cards-round16.test.tsx. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';

const seen = vi.hoisted(() => ({ maps: [] as unknown[], days: [] as unknown[][] }));
const api = vi.hoisted(() => ({ confirmCard: vi.fn(), pickMoment: vi.fn(), reviseCard: vi.fn(), cancelCard: vi.fn(), undoCard: vi.fn(), readCard: vi.fn() }));
vi.mock('../api', async (orig) => ({ ...(await orig<typeof import('../api')>()), ...api }));
vi.mock('../../map/MapView', () => ({ MapView: (p: unknown) => { seen.maps.push(p); return null; } }));
vi.mock('../../map/useRoads', () => ({ useRoads: () => 0, roadOf: (leg: { points: unknown }) => leg.points, roadTotal: () => null, roadAdded: () => null, roadState: () => 'known' }));
// the day of the phone's copy: Jean (made before the card) and Marc's appointment booked AFTER it (on the app's screen)
const JOBS = [
  { id: 'J1', number: 41, truck_id: 'T1', order: 1, eta_min: 600, status: 'booked', block: 'pm', name: 'Jean', address: '', lat: 45.52, lng: -73.6, made: '2026-12-13T10:00:00Z' },
  { id: 'J2', number: 42, truck_id: 'T1', order: 2, eta_min: 700, status: 'booked', block: 'pm', name: 'Marc', address: '', lat: 45.501, lng: -73.621, made: '2026-12-13T10:20:00Z' }
];
vi.mock('../../moment/deviceDay', () => ({ dayOf: (...a: unknown[]) => { seen.days.push(a); const asOf = a[2] as string | null | undefined;
  return { home: { lat: 45.5, lng: -73.65, label: 'Centrale', address: '' }, trucks: [{ id: 'T1', name: 'Camion', color: '#D3000E', driver_id: null }],
    jobs: JOBS.filter((j) => !asOf || j.made <= asOf).map(({ made: _m, ...j }) => j), people: [], trips: [] }; } }));

import { lang } from '../../../lib/i18n';
import { access } from '../../../data/auth';
import { clearAll } from '../../../data/store';
import type { Access } from '../../../data/types';
import type { BookingCard, Card, CardMoment } from '../cardTypes';
import { MuseCard } from './MuseCard';

const box = document.createElement('div');
document.body.appendChild(box);
const q = (id: string) => box.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const show = async (card: Card) => { await act(async () => { render(null, box); render(<MuseCard card={card} />, box); }); await tick(); };
const person = (o: Partial<Access>): Access => ({ id: 'S1', full_name: 'Hassan', short_name: 'Hassan', email: null, phone: null, roles: ['owner'], owner: true, lang: 'fr', prefs: {}, color: null,
  rights: { map: true, book: true } as Access['rights'], trucks: [], ...o } as Access);
const LATER = new Date(Date.now() + 10 * 60000).toISOString();
const ID = '7b0c6f7e-1d2a-4f3b-9c5e-0a1b2c3d4e5f';
const ASK = { day: '2026-12-17', block: 'pm', truckId: 'T1', lat: 45.5, lng: -73.62, when: 'Jeudi, 13 h à 17 h' };
const moment = (o: Partial<CardMoment> = {}): CardMoment => ({ n: 1, day: '2026-12-17', block: 'pm', win_start: null, win_end: null, flex: false, kind: 'truck', add_min: 12, unmeasured: false, best: true, ask: ASK, ...o });
const booking = (o: Partial<BookingCard> = {}): BookingCard => ({
  type: 'booking', id: ID, kind: 'booking', status: 'proposed', expires_at: LATER, target: { customer_id: 'C1' }, tainted: null, choices: [], changed: null, refused: null, steps: [], done: null,
  made_at: '2026-12-13T10:10:00Z',
  customer: { id: 'C1', name: 'Marc Tremblay' }, new_customer: null, dupes: [], car: { vehicle_id: 'V1', year: 2012, make: 'Honda', model: 'Civic', vin: null },
  services: [{ service_id: 'S-oil', name: 'Changement d’huile', qty: 1, unit_cents: 8999 }], total_cents: 8999, moment: moment(), others: [],
  place: null, area: null, text: { first_name: 'Marc', off: null }, problem: null, notes: null, ...o
});
const ids = () => ((seen.maps.at(-1) as { markers: { id: string }[] }).markers).map((m) => m.id);

beforeEach(() => { seen.maps = []; seen.days = []; lang.value = 'fr'; access.value = person({}); });
afterEach(() => { act(() => render(null, box)); clearAll(); });

describe('ERRATA 102: an ended card’s map is the day as the card proposed it', () => {
  for (const [what, o] of [
    ['continued by « Modifier » (then booked on the app’s screen)', { status: 'cancelled', ended: 'continued' }],
    ['ended by a booking made after it', { status: 'cancelled', ended: 'booked' }],
    ['replaced by a newer card', { status: 'cancelled', ended: 'replaced' }],
    ['expired', { status: 'expired' }],
    ['booked by itself (« Fait »)', { status: 'done', done: { href: '#/job/J9', undo: true } }]
  ] as [string, Partial<BookingCard>][]) {
    it(`${what}: the appointment made after the card is not on its map — its own stop alone on Jean’s route, « Arrêt 2 sur 2 », never Marc’s`, async () => {
      await show(booking(o));
      expect(seen.days.at(-1)?.[2]).toBe('2026-12-13T10:10:00Z');
      expect(ids()).not.toContain('J2');
      expect(ids()).toContain('J1');
      expect(q('route-inline-facts')!.textContent).toMatch(/Arrêt \d sur 2 dans la journée/);
    });
  }
  it('a live card draws the day as it is now (Marc’s appointment made since is there: it is the real day)', async () => {
    await show(booking());
    expect(seen.days.at(-1)?.[2] ?? null).toBeNull();
    expect(ids()).toContain('J2');
    expect(q('route-inline-facts')!.textContent).toMatch(/Arrêt \d sur 3 dans la journée/);
  });
  it('an ended card from an older server (no `made_at`): the day as it is, as before', async () => {
    await show(booking({ status: 'cancelled', ended: 'continued', made_at: undefined }));
    expect(seen.days.at(-1)?.[2] ?? null).toBeNull();
  });
});
