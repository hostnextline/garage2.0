/* ERRATA 85 (round 14, the lead's default): « Modifier » of a Muse booking card blocked by a coming appointment opens this
   booking screen, which never refuses a person. So the screen says the appointment above « Réserver », in the card's own
   words (« Marc a déjà un rendez-vous ven. 18 déc., 8 h – 12 h. »): nobody books a second visit without seeing it. The
   card's rule (`muse_book_seen` on the server), read from the phone's copy of the jobs: an appointment of the customer
   booked, on the way or on site, today or later; the same car or none named (on either side) first — it is the one that
   « blocks » the card —, else one of another named car (said with its car). Only on the screen opened by a Muse card
   (`?muse=`): the app's own booking screen is unchanged (Hassan can change this later).
   ERRATA 91 (round 15): one number, two files = one customer, as `muse_book_seen` reads it — the jobs of every customer
   file with the same number (the 10 digits the app keeps) count too; « the same car » on another file of the number (its
   own row of that car): the same make and model (and year, and VIN, when both have one). */
import type { Job, Vehicle } from '../../data/types';
import { jobsOfCustomer, blockOfKey, vehicle as vehicleRow, customer as customerRow, customersList } from '../../data/select';
import { phoneOwners } from '../../shared/customers/dupes';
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

/** the customer's files: his own, then every other file with his number (ERRATA 91) */
function filesOf(customerId: string): string[] {
  const me = customerRow(customerId);
  if (!me) return [customerId];
  const number = me.phone_digits && me.phone_digits.length === 10 ? me.phone_digits : me.phone;
  return [customerId, ...phoneOwners(number, customersList.value, customerId).map((c) => c.id)];
}
const word = (v: string | null | undefined) => String(v ?? '').trim().toLowerCase();
/** another file's row of the card's car (the server's rule): the same make and model, the year and the VIN when both have one */
function sameCarRow(mine: Vehicle | undefined, other: Vehicle | undefined): boolean {
  if (!mine || !other || !word(mine.make)) return false;
  return word(mine.make) === word(other.make) && word(mine.model) === word(other.model)
    && (mine.year == null || other.year == null || mine.year === other.year)
    && (!mine.vin || !other.vin || mine.vin.toUpperCase() === other.vin.toUpperCase());
}

/** the customer's coming appointment for a booking of `car` (null / '' = no car named), as a card's `appointment`
    (`blocks`: the same car or none named; else `car` says the other car); null = none */
export function comingAppointment(customerId: string | null, car: string | null, today = todayOf()): CardAppointment | null {
  if (!customerId) return null;
  const list = filesOf(customerId).flatMap((id) => jobsOfCustomer(id)).filter((j) => COMING.includes(j.status) && j.day >= today && !j.deleted_at);
  if (!list.length) return null;
  const mine = car ? vehicleRow(car) : undefined;
  const same = (j: Job) => !car || !j.vehicle_id || j.vehicle_id === car || (j.customer_id !== customerId && sameCarRow(mine, vehicleRow(j.vehicle_id)));
  const first = [...list].sort((a, b) => Number(same(b)) - Number(same(a)) || a.day.localeCompare(b.day) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')))[0];
  const blocks = same(first);
  const v = blocks ? undefined : vehicleRow(first.vehicle_id);
  return { day: first.day, ...hoursOf(first), after: false, blocks, car: v ? { year: v.year ?? null, make: v.make ?? '', model: v.model ?? '' } : null };
}
