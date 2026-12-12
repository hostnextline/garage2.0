/* ERRATA 85 (round 14, the lead's default): « Modifier » of a Muse booking card blocked by a coming appointment opens this
   booking screen, which never refuses a person. So the screen says the appointment above « Réserver », in the card's own
   words (« Marc a déjà un rendez-vous ven. 18 déc., 8 h – 12 h. »): nobody books a second visit without seeing it. The
   card's rule (`muse_book_seen` on the server), read from the phone's copy of the jobs: an appointment of the customer
   booked, on the way or on site, today or later; the same car or none named (on either side) first — it is the one that
   « blocks » the card —, else one of another named car (said with its car). Only on the screen opened by a Muse card
   (`?muse=`): the app's own booking screen is unchanged (Hassan can change this later). */
import type { Job } from '../../data/types';
import { jobsOfCustomer, blockOfKey, vehicle as vehicleRow } from '../../data/select';
import { today as todayOf } from '../../lib/dates';
import type { CardAppointment } from '../../shared/muse/cardTypes';

const COMING: readonly Job['status'][] = ['booked', 'en_route', 'on_site'];

/** the hours of an appointment as the card says them: its window, else its block's; null = « dans la journée » */
function hoursOf(j: Pick<Job, 'block' | 'win_start' | 'win_end' | 'win_flex'>): { from: number | null; to: number | null } {
  if (j.win_start != null && j.win_end != null && !j.win_flex) return { from: j.win_start, to: j.win_end };
  if (j.block === 'day') return { from: null, to: null };
  const b = blockOfKey(j.block);
  return { from: b.start, to: b.end };
}

/** the customer's coming appointment for a booking of `car` (null / '' = no car named), as a card's `appointment`
    (`blocks`: the same car or none named; else `car` says the other car); null = none */
export function comingAppointment(customerId: string | null, car: string | null, today = todayOf()): CardAppointment | null {
  if (!customerId) return null;
  const list = jobsOfCustomer(customerId).filter((j) => COMING.includes(j.status) && j.day >= today && !j.deleted_at);
  if (!list.length) return null;
  const same = (j: Job) => !car || !j.vehicle_id || j.vehicle_id === car;
  const first = [...list].sort((a, b) => Number(same(b)) - Number(same(a)) || a.day.localeCompare(b.day) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')))[0];
  const blocks = same(first);
  const v = blocks ? undefined : vehicleRow(first.vehicle_id);
  return { day: first.day, ...hoursOf(first), after: false, blocks, car: v ? { year: v.year ?? null, make: v.make ?? '', model: v.model ?? '' } : null };
}
