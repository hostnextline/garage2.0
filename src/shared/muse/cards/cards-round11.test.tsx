/* Round 11 (ERRATA-v2 70, the second shoot): words and lines of the cards — the moment line « jeu. 17 déc. · 8 h – 12 h · avec le
   camion · + 26 min de route » with no-break spaces, « Véhicule du client : … », full stops, the other moments under « Autres
   moments » and never overlapping the chosen one, « Voir plus » that looks like a button, the same name form in every pill,
   no lone button at the start of a row. The pretended world of cards.test.tsx. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';

const seen = vi.hoisted(() => ({ maps: [] as unknown[], nav: [] as string[], asked: [] as unknown[], orders: [] as string[], mounted: false }));
const api = vi.hoisted(() => ({ confirmCard: vi.fn(), pickMoment: vi.fn(), reviseCard: vi.fn(), cancelCard: vi.fn(), undoCard: vi.fn() }));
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
// the test runner empties CSS imports (even ?raw): the stylesheet is read from the disk
const disk = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync: (p: URL, enc: 'utf8') => string };
const css = disk.readFileSync(new URL(import.meta.url.replace(/cards\/[^/]*$/, 'cards.css')), 'utf8');
import { NEW_STOP } from '../../moment/preview';


const nb = (s: string | null | undefined) => String(s ?? '').replace(/[  ]/g, ' ');

describe('ERRATA 70: the booking card\'s words and lines', () => {
  it('the moment line has its separators, « avec » in small letters, and never breaks inside « + 12 min de route » or the hours', async () => {
    await show(booking());
    const when = q('muse-booking-when')!.textContent!;
    expect(nb(when)).toMatch(/^Jeu\. 17 déc\. · 13 h – 17 h · avec le camion · \+ 12 min de route$/);
    expect(q('muse-booking-road')!.textContent).toBe('+ 12 min de route');
    expect(when).toContain('13 h – 17 h');
  });
  it('« Véhicule du client : 2012 Honda Civic » (the garage has a vehicle called « Voiture »); the text line ends with its full stop', async () => {
    await show(booking());
    expect(nb(q('muse-booking-car')!.textContent)).toBe('Véhicule du client : 2012 Honda Civic');
    expect(q('muse-booking-text')!.textContent).toBe('Marc recevra le texto de confirmation.');
  });
  it('the other choices under « Autres moments », never one that overlaps the chosen moment', async () => {
    await show(booking({ others: [moment({ n: 2, best: false }), moment({ n: 3, day: '2026-12-18', best: false })] }));
    const box2 = q('muse-booking-others')!;
    expect(nb(box2.textContent)).toMatch(/^Autres moments/);
    expect(q('muse-booking-other-2')).toBeNull();
    expect(q('muse-booking-other-3')).toBeTruthy();
    await show(booking({ others: [moment({ n: 2, best: false })] }));
    expect(q('muse-booking-others')).toBeNull();
  });
  it('« Voir plus (N) » on « Places possibles » looks like a button (not a bare word)', async () => {
    const offers = Array.from({ length: 6 }, (_, i) => moment({ n: i + 1, day: `2026-12-${17 + i}`, best: i === 0 }));
    await show({ type: 'moments', id: ID, status: 'draft', expires_at: LATER, offers, taken: false, area: null, tainted: null } as unknown as MomentsCard);
    const more = q('muse-moments-more')!;
    expect(more.className).not.toMatch(/ghost/);
  });
  it('a move: the stop on the map has the same name form as the other stops of the strip (the first name, as « Alice », « Benoit »)', async () => {
    await show(move());
    const props = seen.maps.at(-1) as { markers: { id: string; label?: string }[] };
    const fresh = props.markers.find((m) => m.id === NEW_STOP);
    expect(fresh?.label).toBe('Jean');
  });
  it('a row of buttons that wraps never leaves one alone at the start of a row: each takes its share of the row', () => {
    expect(css).toMatch(/\.muse-card-actions > \.btn \{[^}]*flex: 1 1 auto/);
  });
});
