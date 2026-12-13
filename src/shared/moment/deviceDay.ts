/* A day of the team from the phone's copy (the shape of team_map), as every map of the moment pickers draws it. */
import { activeTrucks, job as jobRow } from '../../data/select';
import { fromDevice } from '../map/device';
import type { TeamMapAnswer } from '../map/assemble';

/** the day as it is, without the appointment being moved (it is not in its old place any more), and without the
    vehicles switched off that hold nothing that day (a new stop must never be put on one: « Arrêt 1 sur 1 » of a
    vehicle nobody drives). `asOf` (an ISO time): the day as it was then — the appointments made after it are left out
    (an ended Muse card's map: its own stop as it was proposed, never beside the appointment booked after it, ERRATA 102) */
export function dayOf(day: string, exclude?: string | null, asOf?: string | null): TeamMapAnswer {
  const d = fromDevice(day);
  const then = asOf ? Date.parse(asOf) : NaN;
  const madeAfter = (id: string) => { const at = jobRow(id)?.created_at; return !Number.isNaN(then) && !!at && Date.parse(at) > then; };
  const jobs = d.jobs.filter((j) => j.id !== exclude && !madeAfter(j.id));
  const on = new Set(activeTrucks.value.map((x) => x.id));
  return { ...d, jobs, trucks: d.trucks.filter((tr) => on.has(tr.id) || jobs.some((j) => j.truck_id === tr.id)) };
}
