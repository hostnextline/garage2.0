/* A day's routes, small, inside the page, with its stops put in the lists a preview gives (Muse's `order` card, contract
   §8.3: « Avant » / « Après » of moving a whole vehicle's day or of a new order of the day; and an area's point, the day's
   routes with a pin « Laval (environ) »). The phone's copy of the day (dayOf), the stops of each list put on its vehicle
   in the list's order (putInLists), then the pieces every map of the pickers uses: assemble, useRoads (the real roads
   for that day; nothing drawn between two stops before a real road comes: « Route en cours de calcul… »), MapView.
   Part 30's DayOrderMap is not on main: nothing of it is used. */
import { useMemo } from 'preact/hooks';
import { t } from '../../lib/i18n';
import { MapView, type MapMarker, type MapLine } from '../map/MapView';
import { assemble, type TeamMapAnswer } from '../map/assemble';
import { useRoads, roadOf } from '../map/useRoads';
import { staffName } from '../../data/select';
import { dayOf } from './deviceDay';
import { roadNote } from './roadNote';
import { NEW_STOP, NEW_STOP_COLOR } from './preview';

/** a vehicle's stops of a day in order, as a preview gives them (src/data/dayOrder.ts DayOrderList) */
export interface StopList { truck: string; block: string; jobs: string[] }
/** a pin of its own on the day (an area's point: no number, never in a route) */
export interface DayPin { label: string; lat: number; lng: number }

/** the day with each list's stops on its vehicle, in the list's order (the planner's order numbers 1, 2, 3… inside each
    list); a stop no list names stays as it is (done, under way, or not part of the change). Pure. */
export function putInLists(a: TeamMapAnswer, lists: readonly StopList[]): TeamMapAnswer {
  const at = new Map<string, { truck: string; block: string; order: number }>();
  for (const l of lists) l.jobs.forEach((id, i) => at.set(id, { truck: l.truck, block: l.block, order: i + 1 }));
  return { ...a, jobs: a.jobs.map((j) => { const p = at.get(j.id); return p ? { ...j, truck_id: p.truck, block: p.block, order: p.order } : j; }) };
}

/** `before`: the day as the phone has it now (« Avant »); else with the stops put in `lists` (« Après ») */
export function RouteListsInline(p: { day: string; lists: readonly StopList[] | null; before?: boolean; height?: number; pin?: DayPin | null; 'data-testid'?: string }) {
  const sig = (p.lists || []).map((l) => `${l.truck}:${l.block}:${l.jobs.join(',')}`).join('|');
  const view = useMemo(() => {
    const d = dayOf(p.day);
    return assemble(p.before || !p.lists ? d : putInLists(d, p.lists), { nameOf: staffName });
  }, [p.day, p.before, sig]);
  const routes = view.trucks.filter((tr) => tr.stops.some((s) => s.hasPos));
  useRoads(routes, p.day);
  const note = roadNote(routes, p.day);
  const markers: MapMarker[] = [];
  const lines: MapLine[] = [];
  const seen = new Set<string>();
  for (const tr of routes) {
    if (tr.from) {
      const key = `${tr.from[0]},${tr.from[1]}`;
      if (!seen.has(key)) {
        seen.add(key);
        markers.push({ id: `from-${tr.id}`, kind: tr.start ? 'customer' : 'home', lat: tr.from[0], lng: tr.from[1], color: tr.color,
          label: tr.start?.label || view.home?.label || t('booking.preview.start'), title: tr.start?.address || view.home?.address || '' });
      }
    }
    for (const s of tr.stops) {
      if (!s.hasPos) continue;
      markers.push({ id: s.id, kind: 'job', lat: s.lat!, lng: s.lng!, color: tr.color, number: s.n, done: s.done, title: `${s.n}. ${s.name}` });
    }
    for (const leg of tr.legs) lines.push({ points: roadOf(leg, p.day), color: tr.color, weight: 4, opacity: leg.kind === 'done' ? 0.32 : 0.85 });
  }
  if (!markers.length && view.home && view.home.lat != null && view.home.lng != null) {
    markers.push({ id: 'home', kind: 'home', lat: view.home.lat, lng: view.home.lng, label: view.home.label || t('booking.preview.start'), title: view.home.address || '' });
  }
  // an area's point: a pin with its words, no number, in no route (never « + N min »)
  if (p.pin) markers.push({ id: NEW_STOP, kind: 'job', lat: p.pin.lat, lng: p.pin.lng, color: NEW_STOP_COLOR, number: '', active: true, label: p.pin.label, title: p.pin.label });
  return (
    <div class="route-inline stack" data-testid={p['data-testid'] || 'route-lists'}>
      <MapView markers={markers} lines={lines} height={`${p.height ?? 200}px`} controls={false} label={t('booking.preview.mapLabel')} data-testid="route-lists-map" />
      {/* who is 1, 2, 3 (ERRATA 69: the day map showed numbers and no names): each vehicle's stops in order, as under the
          booking card's map */}
      {routes.some((tr) => tr.stops.some((s) => s.hasPos)) && (
        <div class="stack" style={{ gap: '4px' }} data-testid="route-lists-stops">
          {routes.map((tr) => (
            <ol key={tr.id} class="bp-pop-stops" style={{ '--c': tr.color }}>
              {tr.stops.filter((s) => s.hasPos).map((s) => <li key={s.id} class={`bp-pop-stop${s.done ? ' is-done' : ''}`}><i>{s.n}</i>{s.name && <span>{s.name}</span>}</li>)}
            </ol>
          ))}
        </div>
      )}
      {note && <p class="faint small" style={{ margin: 0 }} data-testid="route-lists-road">{note}</p>}
    </div>
  );
}
