/* The small maps of Muse's cards (contract §8.3): RouteInline (a booking or a move: the day with the new stop) and
   RouteListsInline (an `order` card's « Avant » / « Après », an area's pin). The map itself, the day and the roads are
   pretended: what is checked is what they ask the map to draw, and that a leg with no real road yet is drawn as nothing
   (never a straight line between two stops) while the words say « Route en cours de calcul… ». */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import type { MapViewProps } from '../map/MapView';
import type { TeamMapAnswer } from '../map/assemble';

const seen = vi.hoisted(() => ({ maps: [] as unknown[], day: null as unknown, road: true }));
vi.mock('../map/MapView', () => ({ MapView: (p: unknown) => { seen.maps.push(p); return null; } }));
// the roads: drawn (`road` true: each leg by the streets, three points), or still asked (nothing to draw yet)
vi.mock('../map/useRoads', () => ({
  useRoads: () => 0,
  roadOf: (leg: { points: [number, number][] }) => (seen.road ? [leg.points[0], [0, 0], leg.points[1]] : []),
  roadTotal: () => null, roadAdded: () => null,
  roadState: () => (seen.road ? 'known' : 'asking')
}));
vi.mock('./deviceDay', () => ({ dayOf: () => seen.day }));

import { lang } from '../../lib/i18n';
import { NEW_STOP, NEW_STOP_COLOR } from './preview';
import { RouteInline, type PreviewAsk } from './RoutePreview';
import { RouteListsInline, putInLists } from './RouteListsInline';

const box = document.createElement('div');
document.body.appendChild(box);
const q = (id: string) => box.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const map = () => seen.maps.at(-1) as MapViewProps;
const job = (id: string, truck: string | null, order: number, name: string, lat: number, lng: number, status = 'booked', block = 'pm') =>
  ({ id, number: order, truck_id: truck, order, eta_min: 700 + order * 60, status, block, name, address: '', lat, lng });
const DAY: TeamMapAnswer = {
  home: { lat: 45.5005, lng: -73.6577, label: 'Centrale', address: '8255 av. Mountain Sights' },
  trucks: [{ id: 'T1', name: 'Camion Complet', color: '#D3000E', driver_id: null }, { id: 'T2', name: 'Voiture', color: '#2F6FD0', driver_id: null }],
  jobs: [job('a', 'T1', 1, 'Julie', 45.5205, -73.6489, 'done'), job('b', 'T1', 2, 'Marc', 45.5022, -73.7094), job('d', 'T2', 1, 'Amira', 45.5307, -73.6702), job('e', 'T2', 2, 'Patrick', 45.4772, -73.6213)],
  people: [], trips: []
};
const ASK: PreviewAsk = { day: '2026-12-17', block: 'pm', truckId: 'T1', lat: 45.4955, lng: -73.6152, name: 'Jean T.', address: '1 rue X', when: 'Jeudi, 12 h à 16 h' };

beforeEach(() => { seen.maps = []; seen.day = DAY; seen.road = true; lang.value = 'fr'; });
afterEach(() => { act(() => render(null, box)); });

describe('RouteInline: the day with the new stop, in a card', () => {
  it('every vehicle’s road, the new stop in black at its place, the strip of its route, the size asked', () => {
    act(() => render(<RouteInline ask={ASK} height={190} />, box));
    const mk = map().markers;
    expect(mk.find((m) => m.id === NEW_STOP)).toMatchObject({ color: NEW_STOP_COLOR, active: true, label: 'Nouveau rendez-vous' });
    expect(mk.filter((m) => m.color === '#2F6FD0').map((m) => m.id)).toEqual(['d', 'e']);
    expect(map().height).toBe('190px');
    expect(map().controls).toBe(false);
    const lines = map().lines!;
    expect(lines.some((x) => x.color === '#D3000E') && lines.some((x) => x.color === '#2F6FD0')).toBe(true);
    expect([...box.querySelectorAll('[data-testid="route-inline-stops"] .bp-pop-stop')].map((x) => x.className.includes('is-new'))).toContain(true);
    expect(q('route-inline-facts')!.textContent).toMatch(/Arrêt \d sur 3 dans la journée/);
    expect(q('route-inline-road')).toBeNull();
  });
  it('a road not known yet: no line between two stops (never a straight line), and it says so', () => {
    seen.road = false;
    act(() => render(<RouteInline ask={ASK} />, box));
    expect(map().lines!.every((x) => x.points.length === 0)).toBe(true);
    expect(q('route-inline-road')!.textContent).toBe('Route en cours de calcul…');
    expect(map().height).toBe('200px');
  });
  it('a day nobody works yet: the stop alone, and it says so', () => {
    seen.day = { ...DAY, trucks: [], jobs: [] };
    act(() => render(<RouteInline ask={{ ...ASK, truckId: null }} />, box));
    expect(map().markers.map((m) => m.id)).toEqual(['from', NEW_STOP]);
    expect(q('route-inline-facts')!.textContent).toContain('Aucun camion ne travaille ce jour-là');
  });
});

describe('RouteListsInline: « Avant » / « Après » of a new order of the day, an area’s pin', () => {
  // the car's two stops go to the truck, after its own (propose_moves): the server's lists
  const LISTS = [{ truck: 'T1', block: 'pm', jobs: ['b', 'e', 'd'] }, { truck: 'T2', block: 'pm', jobs: [] }];
  it('putInLists: each stop on its list’s vehicle, in the list’s order; the others as they were', () => {
    const d = putInLists(DAY, LISTS);
    const of = (id: string) => d.jobs.find((j) => j.id === id)!;
    expect(['b', 'e', 'd'].map((id) => `${of(id).truck_id}:${of(id).order}`)).toEqual(['T1:1', 'T1:2', 'T1:3']);
    expect(of('a')).toEqual(DAY.jobs[0]);
  });
  it('« Avant »: the day as the phone has it; « Après »: the stops in the lists, numbered in their new order', () => {
    act(() => render(<RouteListsInline day="2026-12-17" lists={LISTS} before />, box));
    expect(map().markers.filter((m) => m.kind === 'job').map((m) => `${m.id}:${m.color}:${m.number}`)).toEqual(['a:#D3000E:1', 'b:#D3000E:2', 'd:#2F6FD0:1', 'e:#2F6FD0:2']);
    act(() => render(<RouteListsInline day="2026-12-17" lists={LISTS} />, box));
    // the done stop first (what already happened), then the list's order
    expect(map().markers.filter((m) => m.kind === 'job').map((m) => `${m.id}:${m.color}:${m.number}`)).toEqual(['a:#D3000E:1', 'b:#D3000E:2', 'e:#D3000E:3', 'd:#D3000E:4']);
    expect(map().lines!.every((x) => x.color === '#D3000E')).toBe(true);
  });
  it('a road not known yet: nothing drawn between two stops, « Route en cours de calcul… »', () => {
    seen.road = false;
    act(() => render(<RouteListsInline day="2026-12-17" lists={LISTS} />, box));
    expect(map().lines!.every((x) => x.points.length === 0)).toBe(true);
    expect(q('route-lists-road')!.textContent).toBe('Route en cours de calcul…');
  });
  it('an area: the day’s routes as they are and a pin with its words, no number', () => {
    act(() => render(<RouteListsInline day="2026-12-17" lists={null} pin={{ label: 'Laval (environ)', lat: 45.57, lng: -73.75 }} />, box));
    expect(map().markers.find((m) => m.id === NEW_STOP)).toMatchObject({ label: 'Laval (environ)', number: '', color: NEW_STOP_COLOR });
    expect(map().markers.filter((m) => m.kind === 'job' && m.id !== NEW_STOP)).toHaveLength(4);
  });
});
