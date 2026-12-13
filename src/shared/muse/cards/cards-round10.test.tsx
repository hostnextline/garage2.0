/* Round 10 (ERRATA-v2 57, the photographer's pictures): the cards say one thing clearly. (a) a booking card shows ONE drive
   time, the planner's (the map does not add its own « ajoute 1,5 km et 5 min »); (b) a move that makes someone late: one
   primary « Confirmer » (it IS the move as warned), « Choisir une autre heure » beside it; no double parentheses; a side of
   « avant → après » never breaks in its middle; (c) « Places possibles »: at most 4 places that do not overlap on the same day,
   « Voir plus » for the rest; (d) « Ce qui suit » right under its title; (f) a full stop between two sentences of a card
   line; (g) « En essai depuis 0 jour »; (e) the screen's name: screenName.test.ts. The pretended world of cards.test.tsx. */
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

import { lang, t } from '../../../lib/i18n';
import { access } from '../../../data/auth';
import { replaceLocal, clearAll } from '../../../data/store';
import type { Access } from '../../../data/types';
import type { ActionCard, BookingCard, Card, CardMoment, MomentsCard, SettingCard } from '../cardTypes';
import { MuseCard } from './MuseCard';



const box = document.createElement('div');
document.body.appendChild(box);
const q = (id: string) => box.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const all = (id: string) => [...box.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[];
const text = () => box.textContent || '';
const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const tap = async (id: string) => { await act(async () => { q(id)!.click(); }); await tick(); };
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
import { RouteInline } from '../../moment/RoutePreview';

describe('ERRATA 57 a, f: ONE drive time on a booking card (the planner\'s); a full stop between two sentences', () => {
  it('the card says « + 12 min de route » once; its map says where the stop goes, with its full stop, and no other figure', async () => {
    await show(booking());
    expect(q('muse-booking-road')!.textContent!.replace(/[\u00a0\u202f]/g, ' ')).toBe('+ 12 min de route');  // never broken (ERRATA 70)
    const facts = q('route-inline-facts')!.textContent!;
    expect(facts).toMatch(/^Arrêt \d sur \d dans la journée, sur .+\.$/);
    expect(facts).not.toMatch(/ajoute|Route ajoutée/);
    expect(text().match(/de[\s\u00a0]route/g)).toHaveLength(1);
  });
  it('the app\'s own small map (no planner line beside it) still says what the stop adds, after a full stop', async () => {
    await act(async () => { render(<RouteInline ask={{ day: '2026-12-17', block: 'pm', truckId: 'T1', lat: 45.5, lng: -73.62, name: 'Marc', address: '', when: 'Jeudi', eta: null, exact: false, exclude: null, row: null }} />, box); });
    await tick();
    expect(q('route-inline-facts')!.textContent).toMatch(/^Arrêt \d sur \d dans la journée, sur [^.]+\. Route ajoutée : pas encore calculée$/);
  });
});

describe('ERRATA 57 b: a move that makes someone late — one primary « Confirmer », the other choice clear', () => {
  it('« Confirmer » (primary) moves with the late names; « Choisir une autre heure » moves nothing; no second move button', async () => {
    await show(move({ choices: [{ choice: 'late_ok' }] }));
    expect(all('muse-card-actions')[0].textContent).toBe('ConfirmerChoisir une autre heureAnnuler');
    const confirm = q('muse-card-choice-late_ok')!;
    expect(confirm.textContent).toBe('Confirmer');
    expect(confirm.className).toMatch(/primary/);
    expect(q('muse-card-confirm')).toBeNull();
    expect(text()).not.toContain('Déplacer quand même');
    await tap('muse-card-modify');
    expect(api.confirmCard).not.toHaveBeenCalled();
    api.confirmCard.mockResolvedValue({ ok: true, status: 'done', card: move({ status: 'done', done: { href: '#/job/J1', undo: true } }) });
    await show(move({ choices: [{ choice: 'late_ok' }] }));
    await tap('muse-card-choice-late_ok');
    expect(api.confirmCard).toHaveBeenCalledWith(ID, { choice: 'late_ok' });
  });
  it('« Mettre à 8 h 06 » stays a secondary choice beside them; a move nobody is late for keeps « Confirmer · Modifier · Annuler »', async () => {
    await show(move({ choices: [{ choice: 'late_ok' }, { choice: 'earliest', at: 486 }] }));
    expect(all('muse-card-actions')[0].textContent).toBe('ConfirmerMettre à 8 h 06Choisir une autre heureAnnuler');
    await show(move());
    expect(all('muse-card-actions')[0].textContent).toBe('ConfirmerModifierAnnuler');
  });
  it('the map\'s line never doubles its parentheses (« Arrive à 15 h — Camion Complet (Saleh). »)', () => {
    const s = t('booking.preview.exactStop', { time: '15 h', truck: 'Camion Complet (Saleh)' });
    expect(s).toBe('Arrive à 15 h — Camion Complet (Saleh). Les autres arrêts gardent leur ordre.');
    expect(s).not.toMatch(/\)\)|\(\(/);
    expect(t('booking.preview.exactStop', { time: '3 PM', truck: 'Truck (Saleh)' }, 'en')).not.toMatch(/\)\)/);
  });
  it('a side of « avant → après » stays whole: the arrow goes with « après », each side an inline block', async () => {
    await show(move({ lines: [{ label: 'Rendez-vous #8371', before: 'lun. 14 déc. · 8 h – 12 h', after: 'dim. 13 déc. · 15 h' }] }));
    const side = box.querySelector('.muse-after-side')!;
    expect(side.textContent!.replace(/[\u00a0\u202f]/g, ' ')).toBe('→ dim. 13 déc. · 15 h');  // no-break spaces at display (ERRATA 76)
    expect(q('muse-card-lines')!.textContent!.replace(/[\u00a0\u202f]/g, ' ')).toBe('Rendez-vous #8371lun. 14 déc. · 8 h – 12 h → dim. 13 déc. · 15 h');  // no-break spaces at display (ERRATA 76)
    expect(css).toMatch(/\.muse-before,\s*\.muse-after-side\s*\{[^}]*display:\s*inline-block/);
  });
});

describe('ERRATA 57 c: « Places possibles » — at most 4 places that do not overlap on one day, « Voir plus » for the rest', () => {
  const WIN = (n: number, start: number, day = '2026-12-17'): CardMoment => moment({ n, day, block: 'day', win_start: start, win_end: start + 240, best: n === 1 });
  const ten = [8, 9, 10, 11, 12, 13, 14, 15, 16].map((h, i) => WIN(i + 1, h * 60)).concat(WIN(10, 480, '2026-12-18'));
  const card = (offers: CardMoment[]): MomentsCard => ({ type: 'moments', id: ID, status: 'draft', expires_at: LATER, offers, area: null, taken: false, tainted: null });
  it('ten 4-hour windows (nine on one day): 8–12, 12–16, 16–20 and the other day first; « Voir plus (6) » shows the rest', async () => {
    await show(card(ten));
    const hours = () => [...box.querySelectorAll('.muse-moment-pick')].map((b) => `${b.querySelector('.muse-moment-day')!.textContent} ${b.querySelector('.muse-moment-hours')!.textContent}`.replace(/[\u00a0\u202f]/g, ' '));
    expect(hours()).toEqual(['Jeu. 17 déc. 8 h – 12 h', 'Jeu. 17 déc. 12 h – 16 h', 'Jeu. 17 déc. 16 h – 20 h', 'Ven. 18 déc. 8 h – 12 h']);
    expect(q('muse-moments-more')!.textContent).toBe('Voir plus (6)');
    await tap('muse-moments-more');
    expect(hours()).toHaveLength(10);
    expect(q('muse-moments-more')).toBeNull();
  });
  it('never more than 4 first, the best one always among them; three places that do not overlap: no « Voir plus »', async () => {
    const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'].map((d, i) => WIN(i + 1, 480, d));
    await show(card(days));
    expect(box.querySelectorAll('.muse-moment-pick')).toHaveLength(4);
    expect(box.querySelector('.muse-moment-pick')!.textContent).toContain('Meilleur');
    expect(q('muse-moments-more')!.textContent).toBe('Voir plus (2)');
    await show(card([WIN(1, 480), WIN(2, 720), WIN(3, 960)]));
    expect(box.querySelectorAll('.muse-moment-pick')).toHaveLength(3);
    expect(q('muse-moments-more')).toBeNull();
  });
  it('the car and the truck in the same window are two real choices: both shown', async () => {
    await show(card([WIN(1, 480), { ...WIN(2, 480), kind: 'car' }, WIN(3, 540)]));
    expect([...box.querySelectorAll('.muse-moment-kind')].map((k) => k.textContent)).toEqual(['avec\u00a0le\u00a0camion', 'avec\u00a0la\u00a0voiture']);  // mid-line (ERRATA 70), in one piece (ERRATA 81)
    expect(q('muse-moments-more')!.textContent).toBe('Voir plus (1)');
  });
  it('a place\'s map does not say a second drive time either (the line says the planner\'s)', async () => {
    await show(card([WIN(1, 480)]));
    await tap('muse-moment-map-1');
    expect(document.querySelector('[data-testid="route-preview-extra"]')).toBeNull();
    expect(document.querySelector('[data-testid="route-preview"]')).toBeTruthy();
  });
});

describe('ERRATA 60: on the move card the moved stop sits on its route, with its number (the server\'s order)', () => {
  const EXACT = { day: '2026-12-17', block: 'pm', truckId: 'T1', lat: 45.5, lng: -73.62, when: 'jeu. 17 déc. · 15 h', eta: 900, exact: true, exclude: null };
  it('with the server\'s order: numbered, and the route goes through it', async () => {
    await show(move({ ask: { ...EXACT, row: { block: 'day', truck: 'T1', rank: 2, route: ['J1', 'new'], stops: 1 } } }));
    const last = (seen.maps as { markers: { id: string; number?: unknown; lat: number; lng: number }[]; lines: { points: [number, number][] }[] }[]).at(-1)!;
    const fresh = last.markers.find((m) => m.id === 'new-stop')!;
    expect(fresh.number).toBe(2);
    expect(last.markers.find((m) => m.id === 'J1')!.number).toBe(1);
    expect(last.lines.some((l) => l.points.some(([la, ln]) => la === 45.5 && ln === -73.62)), 'a leg of the route ends at it').toBe(true);
    expect(q('route-inline-stops')!.textContent).toContain('2Jean');  // the strip's name form (ERRATA 70)
  });
  it('without it (the app\'s own exact move): as before, a pin without a number', async () => {
    await show(move({ ask: { ...EXACT, row: null } }));
    const last = (seen.maps as { markers: { id: string; number?: unknown }[] }[]).at(-1)!;
    expect(last.markers.find((m) => m.id === 'new-stop')!.number).toBe('');
  });
});

describe('ERRATA 57 d, g: « Ce qui suit » right under its title; « 0 jour »', () => {
  it('the list of what follows has no margin of its own (no empty gap)', async () => {
    const s: SettingCard = { type: 'setting', id: ID, kind: 'setting', status: 'proposed', expires_at: LATER, target: {}, tainted: null, choices: [], changed: null, refused: null, steps: [], done: null,
      title: 'Liste de prix : Changement d’huile (5 L)', lines: [{ label: 'Prix', before: '80,00 $', after: '94,99 $' }], follows: ['Les rendez-vous déjà pris gardent leur prix.'], jobs: [] } as unknown as SettingCard;
    await show(s);
    expect(q('muse-card-lines')!.textContent!.replace(/[\u00a0\u202f]/g, ' ')).toBe('Prix80,00 $ → 94,99 $');  // no-break spaces at display (ERRATA 76)
    expect(box.querySelector('.muse-card-follows')).toBeTruthy();
    expect(css).toMatch(/\.muse-card-follows\s*\{[^}]*margin:\s*0/);
  });
  it('« En essai depuis 0 jour », « 1 jour », « 3 jours » (French says the singular under 2); English « 0 days », « 1 day »', () => {
    expect(t('museChat.settings.trialDays', { n: 0 })).toBe('En essai depuis 0 jour (une semaine conseillée).');
    expect(t('museChat.settings.trialDays', { n: 1 })).toBe('En essai depuis 1 jour (une semaine conseillée).');
    expect(t('museChat.settings.trialDays', { n: 3 })).toBe('En essai depuis 3 jours (une semaine conseillée).');
    expect(t('museChat.log.mode.shadow', { n: 0 })).toMatch(/^En essai depuis 0 jour \(/);
    expect(t('museChat.settings.early', { n: 1 })).toMatch(/^Seulement 1 jour d’essai/);
    expect(t('museChat.settings.trialDays', { n: 0 }, 'en')).toBe('On trial for 0 days (a week advised).');
    expect(t('museChat.settings.trialDays', { n: 1 }, 'en')).toBe('On trial for 1 day (a week advised).');
  });
});
