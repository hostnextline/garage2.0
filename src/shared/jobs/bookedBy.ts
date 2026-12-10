/* « Réservé par »: who made the appointment and when (jobs.created_by, created_at, source). The customer on the booking
   page has no account (created_by is null): « Le client, en ligne ». Booked with Muse (Part 31, `jobs.via = 'muse'`, set
   by the server): « Hassan avec Muse, le … »; the pilot's own account « Muse (auto) » (settings.muse.chat.bot_staff)
   books with Muse by nature: « Muse (auto), le … ». */
import type { Job, Lang } from '../../data/types';
import { stamp } from '../../lib/dates';
import { tl } from '../../lib/i18n';
import { settings } from '../../data/select';

/** the pilot's account (« Muse (auto) »), from the phone's copy of the settings */
const pilotOf = (): string | null => settings.value.muse?.chat?.bot_staff ?? null;

/** `name`: the team member's name as shown in the app ('' when this phone does not know them); `bot`: the pilot's staff
    id (read from the settings when not given) */
export function bookedBy(j: Pick<Job, 'source' | 'created_by' | 'created_at' | 'via'>, name: string, l: Lang, bot: string | null = pilotOf()): string | null {
  const when = stamp(j.created_at, l);
  if (j.source === 'web') return tl(l, 'jobs.moment.byWeb', { when });
  if (!j.created_by) return null;
  const who = name || tl(l, 'jobs.moment.bySomeone');
  const muse = j.via === 'muse' && j.created_by !== bot;
  if (muse) return tl(l, j.source === 'walk_in' ? 'museCards.booked.walkIn' : 'museCards.booked.phone', { who, when });
  return tl(l, j.source === 'walk_in' ? 'jobs.moment.byWalkIn' : j.source === 'quote' ? 'jobs.moment.byQuote' : 'jobs.moment.byStaff', { who, when });
}
