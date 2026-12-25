/* An appointment written down after its day was gone (« Date passée », the server's book_past): its row was made on a
   later day than the day it names. Nobody is on the way for it: no « Je pars », no signature on the spot, no text by
   itself, and the clocks of its steps (the day it was typed) say nothing of the visit. Tested in after.test.ts. */
import type { Job } from '../../data/types';
import { addDays, dayOf, isValidDay, today as todayOf, type Day } from '../../lib/dates';

export function notedAfter(j: Pick<Job, 'day'> & { created_at?: string | null }): boolean {
  if (!j.created_at) return false;
  const made = dayOf(new Date(j.created_at));
  return !!made && made > j.day;
}
/** the farthest day back that can be written down (the server's own limit is 10 years) */
export const PAST_DAYS = 3650;
export const firstPastDay = (today: Day = todayOf()): Day => addDays(today, -PAST_DAYS);
/** a day already gone, near enough to be meant (a year half typed on a computer, « 0002 », is not one) */
export function isPastDay(day: string | null | undefined, today: Day = todayOf()): day is Day {
  return isValidDay(day) && day < today && day >= firstPastDay(today);
}
