/* The moment: the block (or with « Plages d'arrivée » the day and its window), chosen in the shared picker. On top,
   « Choisir une date »: a coming day opens the picker there; a day already gone shows PastMoment instead (the hour he
   came, no planning). Drawn again only when what it shows changes: typing the problem or the name leaves the calendar
   and its map alone. */
import { memo } from 'preact/compat';
import { useState, type MutableRef } from 'preact/hooks';
import { t } from '../../lib/i18n';
import { addDays, isValidDay, today as todayOf } from '../../lib/dates';
import { settings } from '../../data/select';
import { firstPastDay, isPastDay } from '../../domain/jobs/after';
import { Panel, Banner, Field, DateInput } from '../../ui';
import { BlockPicker, type BlockChoice, type VehicleKind } from '../../shared/moment/BlockPicker';
import { PastMoment } from './PastMoment';
import type { Action } from './draft';
import type { FarAsk } from './far';

export interface MomentPanelProps {
  title: string; sub?: string; error: string | null;
  lat: number | null; lng: number | null; address: string; duration: number; truckId: string | null;
  value: BlockChoice | null; need: boolean; kind: VehicleKind; openDay: string | null; reload: number;
  /** the vehicles a day gone can be put on (several: the person says which) */
  pastTrucks: string[];
  anchor: MutableRef<HTMLDivElement | null>;
  act: (a: Action) => void;
}
export const MomentPanel = memo(function MomentPanel(p: MomentPanelProps) {
  const { act } = p;
  const today = todayOf();
  const lastDay = addDays(today, Math.max(14, Number(settings.value.booking.horizon_days) || 120));
  // the date typed (or said by the address bar); the picker's own choice shows in the field too
  const [typed, setTyped] = useState<string>(() => (p.value?.at != null ? p.value.day : p.openDay ?? ''));
  const [at, setAt] = useState<number | null>(p.value?.at ?? null);
  const past = isPastDay(typed, today) && (!p.value || p.value.at != null) ? typed : null;
  const jump = isValidDay(typed) && typed >= today && typed <= lastDay ? typed : null;
  const tooFar = isValidDay(typed) && typed > lastDay && !p.value;
  const say = (day: string, m: number | null) => {
    if (m == null) { if (p.value) act({ t: 'clearChoice' }); return; }
    act({ t: 'choice', choice: { day, block: 'day', at: m } });
  };
  const onDate = (v: string) => {
    setTyped(v);
    if (isPastDay(v, today)) say(v, at);
    else if (p.value && v !== p.value.day) act({ t: 'clearChoice' });
  };
  // a score is for the question the picker was shown: written down with it, so « Réserver » believes it only while it
  // would still ask the same thing (booking-r2-1)
  const ask: FarAsk = { lat: p.lat, lng: p.lng, minutes: p.duration, need: p.need, kind: p.kind, truck: p.truckId };
  return (
    <div ref={p.anchor} class="book-block-anchor">
      <Panel title={p.title} sub={past ? undefined : p.sub} data-tour="book-block">
        {p.error && <div style={{ marginBottom: 'var(--sp-3)' }}><Banner kind="bad">{p.error}</Banner></div>}
        <div style={{ marginBottom: 'var(--sp-4)' }} data-testid="book-date">
          <Field label={t('booking.anyDate.label')} hint={t('booking.anyDate.hint')} error={tooFar ? t('booking.anyDate.tooFar') : null}>
            <DateInput value={p.value && p.value.at == null ? p.value.day : typed} onValue={onDate} min={firstPastDay(today)} max={lastDay} aria-label={t('booking.anyDate.label')} />
          </Field>
        </div>
        {past ? (
          <PastMoment day={past} at={at} onAt={(m) => { setAt(m); say(past, m); }} onLeave={() => { setTyped(''); if (p.value) act({ t: 'clearChoice' }); }}
            trucks={p.pastTrucks} truckId={p.truckId} act={act} />
        ) : (
          <BlockPicker key={jump ?? ''} lat={p.lat} lng={p.lng} address={p.address} duration={p.duration} truckId={p.truckId} value={p.value}
            need={p.need} kind={p.kind} onKind={(kind) => act({ t: 'kind', kind })}
            onPick={(choice) => act({ t: 'choice', choice })} onClear={() => act({ t: 'clearChoice' })} openDay={jump ?? p.openDay} reload={p.reload}
            onFar={(far, seen) => act({ t: 'far', far, seen: seen ? { ...seen, ask } : null })} />
        )}
      </Panel>
    </div>
  );
});
