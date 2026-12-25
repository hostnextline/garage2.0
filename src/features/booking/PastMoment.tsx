/* « Date passée »: an appointment written down after the fact. Only its hour, and the vehicle that went when the garage
   has several: nothing is planned, nobody is texted. MomentPanel shows it instead of the calendar. */
import { CalendarDays } from 'lucide-preact';
import { t, lang } from '../../lib/i18n';
import { hm, longDay, parseHm } from '../../lib/dates';
import { Banner, Button, Field } from '../../ui';
import { TruckChips } from './OptionPanels';
import type { Action } from './draft';

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export function PastMoment(p: {
  day: string; at: number | null; onAt: (at: number | null) => void; onLeave: () => void;
  /** the vehicles to choose from (none: only one could have gone) */
  trucks: string[]; truckId: string | null; act: (a: Action) => void;
}) {
  const truck = t('booking.past.truck');
  return (
    <div class="stack" data-testid="past-moment">
      <Banner kind="info" title={cap(longDay(p.day, lang.value))}>{t('booking.past.text')}</Banner>
      <Field label={t('booking.past.time')}>
        <input class="input" type="time" step={60} value={p.at == null ? '' : hm(p.at)} aria-label={t('booking.past.time')} data-testid="past-time"
          onInput={(e) => p.onAt(parseHm((e.currentTarget as HTMLInputElement).value))} />
      </Field>
      {p.trucks.length > 1 && <Field label={truck} group><TruckChips label={truck} value={p.truckId} ids={p.trucks} auto={false} act={p.act} /></Field>}
      <div><Button size="sm" variant="ghost" icon={<CalendarDays />} onClick={p.onLeave} data-testid="past-leave">{t('booking.past.leave')}</Button></div>
    </div>
  );
}
