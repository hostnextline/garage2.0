// Who may go now (contract §13): the brakes (`rate_hit`: so many an hour / a day, per person, per number, for the
// garage) and the leases (`muse_take` / `muse_free`: one question at a time per person, one draft or pilot run at a time
// per number). Both through `adminDb()` (service_role only). Used by the questions (loop.ts), the drafts and the pilot
// (E7). Owner: E1.
import { adminDb } from '../_shared/db.ts';

/** counts one more under `key` in a window of `windowSec`; false once past `max` (`rate_hit`, the app's one brake) */
export async function brake(key: string, windowSec: number, max: number): Promise<boolean> {
  const { data, error } = await adminDb().rpc('rate_hit', { p_key: key, p_window_sec: windowSec, p_max: max });
  if (error) throw error;
  return data === true;
}

/** the seconds until `rate_hit`'s next window (its buckets are floor(epoch / window)) */
export function secondsToNextWindow(windowSec: number, now = Date.now()): number {
  const s = now / 1000;
  return Math.max(1, Math.ceil((Math.floor(s / windowSec) + 1) * windowSec - s));
}

/** takes the lease `key` for `sec` seconds as `holder`; false while another holder has it */
export async function take(key: string, holder: string, sec: number): Promise<boolean> {
  const { data, error } = await adminDb().rpc('muse_take', { p_key: key, p_holder: holder, p_sec: sec });
  if (error) throw error;
  return data === true;
}

/** lets the lease go (only its holder's); a failure is logged, the lease ends by itself anyway */
export async function free(key: string, holder: string): Promise<void> {
  const { error } = await adminDb().rpc('muse_free', { p_key: key, p_holder: holder });
  if (error) console.error('muse free', key.split(':')[0], error.message);
}
