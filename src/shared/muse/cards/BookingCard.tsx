/* The `booking` card (contract §3.4, §7.5, §21.2): the customer (or the « Nouveau client » fields), the car, the
   services at their list prices and « Total : … + tx » as the booking text will say it, the moment, the real map, two
   other moments, « {prénom} recevra le texto de confirmation » (or « Pas de texto : {raison} »). An area, a new
   customer or an address for this appointment only: « Adresse du rendez-vous » (the app's AddressField, prefilled with
   the address WORDS the server found); a sure place picked = `revise {place}` (the moment asked again at that point,
   its minutes now shown); « Réserver » stays off until then. « Réserver » runs the server's steps (file, car, the
   booking, then the confirmation text at once); its outcome is said with the app's own words. */
import { useState } from 'preact/hooks';
import { t, lang } from '../../../lib/i18n';
import { money } from '../../../lib/money';
import { phoneDigits } from '../../../lib/text';
import { customer as customerRow } from '../../../data/select';
import { Banner, Button, Field, Input, PhoneInput, Pill } from '../../../ui';
import type { BookingCard as BookingCardT, CardFields } from '../cardTypes';
import { actionable, bookingMissing, choiceKey, isEnded, type Phase } from './state';
import { CardShell, StateLine, TaintLine, Actions } from './parts';
import { CustomerPicker } from '../../customers/CustomerPicker';
import { CardMap } from './CardMap';
import { SmsLine } from './SmsLine';
import { PlaceField } from './PlaceField';
import { momentWords, midLine, overlaps, SEP, frSpaces, appointmentWhen, oneDot, screenWords } from './words';
import type { CardFlow } from './useCard';

export function BookingCardView(p: { flow: CardFlow }) {
  const f = p.flow;
  const c = f.card as BookingCardT;
  const l = lang.value;
  const nc = c.new_customer;
  const [typed, setTyped] = useState<CardFields>({});
  const [tell, setTell] = useState(false);
  const picked = c.place?.picked ?? null;
  const live = actionable(f.phase);
  const missing = bookingMissing(c, { first_name: typed.first_name, phone: typed.phone });
  const w = momentWords(c.moment, l, !!c.area && !picked);
  const others = c.others.filter((m) => !overlaps(m, c.moment));
  const file = c.customer ? customerRow(c.customer.id) : undefined;
  const addressShown = picked?.address || file?.address || '';
  const name = c.customer?.name || [nc?.first_name, nc?.last_name].filter(Boolean).join(' ');
  // ERRATA 78: the customer's appointment (the jobs table, any source). The same car or none named: said above the
  // buttons, no « Réserver » (« Modifier » opens the booking screen for a real second one); another named car: said, it
  // still books; made after the card: the card ended (its state line says when)
  const appt = c.appointment ?? null;
  const blocked = !!appt && appt.blocks && !appt.after;
  const first = (c.text.first_name || '').trim() || t('museCards.booking.someone');
  // the screen's typography (ERRATA 89): « (2017 Toyota Corolla) » never breaks after the year
  const apptWords = appt ? screenWords(oneDot(t(appt.blocks || !appt.car ? 'museCards.booking.hasAppt' : 'museCards.booking.hasApptCar',
    { name: first, when: appointmentWhen(appt, l), car: appt.car ? carWords(appt.car) : '' })), l) : '';
  const stateWords = f.phase === 'cancelled' && c.ended === 'booked' && appt?.after ? t('museCards.state.bookedAfter', { when: appointmentWhen(appt, l) })
    : f.phase === 'refused' && c.refused?.code === 'has_job' && appt ? t('museCards.state.refused', { why: apptWords }) : undefined;
  // ERRATA 86: ONE booking button, never « Réserver » beside « Réserver quand même ». The moment still offered:
  // « Réserver »; not offered: one sentence that says why, then « Réserver quand même » when the person may force it
  // (owner, office: the server offers it), else no booking button at all — ERRATA 93: a « Réserver » that can only be
  // refused is never shown (the mechanic, a conversation's card): the sentence and « Modifier · Annuler »
  const force = c.choices.some((x) => x.choice === 'force') && c.offered !== true;
  const gone = c.offered === false && live && !blocked;
  const goneWhy = c.offered_why && ['full', 'far', 'kind'].includes(c.offered_why) ? c.offered_why : 'other';
  // ERRATA 93: not offered and no « quand même »: the card cannot book from here (as a blocked one: no promise, no « En
  // attente de ta confirmation »)
  const stuck = gone && !force;
  // « {prénom} recevra le texto de confirmation » only while the card can still book (ERRATA 81: never on a card that
  // ended, nor one that cannot book)
  const promise = (live || f.phase === 'running' || f.phase === 'pending') && !blocked && !stuck;

  const fields = (): CardFields | undefined => {
    if (!nc) return undefined;
    const out: CardFields = {};
    if (typed.first_name != null) out.first_name = typed.first_name.trim();
    if (typed.last_name != null) out.last_name = typed.last_name.trim() || null;
    if (typed.company != null) out.company = typed.company.trim() || null;
    if (!nc.phone && typed.phone) out.phone = phoneDigits(typed.phone) || typed.phone;
    return Object.keys(out).length ? out : undefined;
  };
  const book = (choice?: 'force') => f.confirm({ ...(choice ? { choice } : {}), ...(fields() ? { fields: fields() } : {}) });
  const modify = () => { if (f.modify() === 'tell') setTell(true); };
  const set = (k: keyof CardFields) => (v: string) => setTyped((x) => ({ ...x, [k]: v }));

  return (
    <CardShell type="booking" id={c.id} ended={isEnded(f.phase)} title={t(`museCards.booking.${titleOf(f.phase, c)}`)}>
      {/* the customer; nobody named (an area): « Pour qui ? », a file of ours or the « Nouveau client » fields */}
      {c.customer && <p class="muse-card-who" style={{ margin: 0 }} data-testid="muse-booking-customer"><b>{c.customer.name}</b></p>}
      {c.choose_customer && live && (
        <div class="stack" data-testid="muse-booking-who">
          <b>{t('museCards.booking.whoFor')}</b>
          <CustomerPicker value={null} onPick={(id) => { if (id) void f.revise({ customer_id: id }); }} />
          <p class="small muted" style={{ margin: 0 }}>{t('museCards.booking.orNew')}</p>
        </div>
      )}
      {nc && (
        <div class="stack" data-testid="muse-booking-new">
          <p style={{ margin: 0 }}><b>{t('museCards.booking.newCustomer')}</b>{nc.to_check && <> <Pill tone="warn">{t('museCards.booking.toCheck')}</Pill></>}</p>
          <div class="grid-2">
            <Field label={t('museCards.booking.firstName')}><Input value={typed.first_name ?? nc.first_name} onValue={set('first_name')} disabled={!live} data-testid="muse-booking-first" /></Field>
            <Field label={t('museCards.booking.lastName')} optional><Input value={typed.last_name ?? nc.last_name ?? ''} onValue={set('last_name')} disabled={!live} /></Field>
          </div>
          {(nc.company || live) && <Field label={t('museCards.booking.company')} optional><Input value={typed.company ?? nc.company ?? ''} onValue={set('company')} disabled={!live} /></Field>}
          {!nc.phone && (
            <Field label={t('museCards.booking.phone')} hint={t('museCards.booking.phoneHint')}>
              <PhoneInput value={typed.phone ?? ''} onValue={set('phone')} invalid={!!typed.phone && missing === 'phone'} />
            </Field>
          )}
        </div>
      )}
      {c.dupes.map((d) => (
        <div key={d.id} class="row-wrap muse-card-dupe" data-testid="muse-booking-dupe">
          <span>{t('museCards.booking.dupe', { name: d.name })}</span>
          {live && <Button size="sm" onClick={() => f.revise({ customer_id: d.id })} data-testid="muse-booking-use">{t('museCards.booking.useDupe')}</Button>}
        </div>
      ))}
      {/* the car and the work */}
      <p class="small" style={{ margin: 0 }} data-testid="muse-booking-car">
        {c.car ? t('museCards.booking.carIs', { car: carWords(c.car) }) : c.cars?.length && live ? t('museCards.booking.pickCar') : t('museCards.booking.noCar')}
      </p>
      {live && !c.car && !!c.cars?.length && (
        <div class="row-wrap" data-testid="muse-booking-cars">
          {c.cars.map((v) => <Button key={v.vehicle_id} onClick={() => void f.revise({ vehicle_id: v.vehicle_id! })} data-testid="muse-booking-car-pick">{carWords(v)}</Button>)}
        </div>
      )}
      <ul class="muse-card-services" data-testid="muse-booking-services">
        {c.services.map((s, i) => (
          <li key={s.service_id || i} class="row between">
            <span>{s.qty > 1 ? `${s.qty}\u00a0× ` : ''}{frSpaces(s.name, l)}</span>
            <span class="num">{s.unit_cents == null ? t('museCards.booking.byHour') : money(s.unit_cents * s.qty, l)}</span>
          </li>
        ))}
      </ul>
      <p style={{ margin: 0 }} data-testid="muse-booking-total"><b>{c.total_cents == null ? t('museCards.booking.totalByHour') : t('museCards.booking.total', { total: money(c.total_cents, l) })}</b></p>
      {/* the moment */}
      <p class="muse-card-when" style={{ margin: 0 }} data-testid="muse-booking-when">
        {/* one line with its separators (ERRATA 70: « Jeu. 17 déc. 8 h – 12 h Avec le camion + 26 min de route » ran together) */}
        <b>{w.day}</b>{SEP}<span class="num">{w.hours}</span>{w.kind && <>{SEP}<span>{midLine(w.kind)}</span></>}{w.road && <>{SEP}<span class="muted" data-testid="muse-booking-road">{w.road}</span></>}
        {c.area && !picked && <> <span class="muted">({t('museCards.moments.near', { label: c.area.label })})</span></>}
      </p>
      {/* ERRATA 102: a card that no longer waits draws the day as it was when it was made (its own stop as proposed) */}
      <CardMap ask={c.moment.ask} area={picked ? null : c.area} day={c.moment.day} name={name} address={addressShown} noAdds
        asOf={isEnded(f.phase) || f.phase === 'done' ? c.made_at ?? null : null} />
      {/* the other moments under their heading, never one that overlaps the chosen moment (ERRATA 70: « 9 h – 13 h » and
          « 10 h – 14 h » were offered beside a chosen « 8 h – 12 h », with no word of what they were) */}
      {live && others.length > 0 && (
        <div class="stack muse-booking-others" data-testid="muse-booking-others">
          <p class="small muted" style={{ margin: 0 }}>{t('museCards.booking.others')}</p>
          <div class="row-wrap">
            {others.map((m) => { const o = momentWords(m, l, !!c.area && !picked); return <Button key={m.n} size="sm" onClick={() => f.pick(m.n)} data-testid={`muse-booking-other-${m.n}`}>{`${o.day}, ${o.hours}`}</Button>; })}
          </div>
        </div>
      )}
      {/* the address of this appointment */}
      {c.place && (live || f.local.busy) && <PlaceField field={c.place} open={live} onPlace={(place) => void f.revise({ place })} />}
      {c.problem && <p class="small" style={{ margin: 0 }}>{t('museCards.booking.problemIs', { text: c.problem })}</p>}
      {c.notes && <p class="small" style={{ margin: 0 }}>{t('museCards.booking.notesIs', { text: c.notes })}</p>}
      {/* the confirmation text */}
      {!f.sms && promise && (
        <p class="small" style={{ margin: 0 }} data-testid="muse-booking-text">
          {c.text.off ? t('museCards.booking.noText', { why: noTextWhy(c.text.off) }) : t('museCards.booking.text', { name: c.text.first_name })}
        </p>
      )}
      <TaintLine tainted={c.tainted} />
      {/* the appointment the customer already has, above the buttons (ERRATA 78 c) */}
      {appt && !appt.after && live && (
        blocked
          ? <div class="stack" data-testid="muse-booking-appt" data-blocks="true"><Banner kind="warn">{apptWords}</Banner><p class="small muted" style={{ margin: 0 }}>{t('museCards.booking.hasApptHint')}</p></div>
          : <p class="small" style={{ margin: 0 }} data-testid="muse-booking-appt" data-blocks="false">{apptWords}</p>
      )}
      {/* why the moment is no longer offered, right above its one booking button (ERRATA 86) */}
      {gone && <div data-testid="muse-booking-gone"><Banner kind="warn">{t('museCards.booking.notOffered', { why: t(`museCards.booking.notOfferedWhy.${goneWhy}`) })}</Banner></div>}
      <StateLine phase={f.phase} card={c} local={f.local} words={(blocked || stuck) && live ? null : stateWords} />
      {f.sms && <SmsLine shown={f.sms} kind="booking" />}
      {tell && <p class="small muted" style={{ margin: 0 }}>{f.tellWords}</p>}
      {live && (
        // ERRATA 99 (a): « Réserver quand même · Modifier · Annuler » on one row where it fits, like the offered card
        <Actions fit={!blocked && force}>
          {!blocked && (force
            ? <Button variant="primary" disabled={!!missing} onClick={() => book('force')} data-testid="muse-card-choice-force">{t(choiceKey(c.kind, { choice: 'force' }))}</Button>
            : !gone && <Button variant="primary" disabled={!!missing} onClick={() => book()} data-testid="muse-booking-book">{t('museCards.book')}</Button>)}
          <Button variant="ghost" onClick={modify} data-testid="muse-card-modify">{t('museCards.modify')}</Button>
          <Button variant="ghost" onClick={() => f.cancel()} data-testid="muse-card-cancel">{t('museCards.cancel')}</Button>
        </Actions>
      )}
      {f.phase === 'done' && c.done?.href && <Actions><Button href={c.done.href} data-testid="muse-card-open">{t('museCards.open')}</Button></Actions>}
    </CardShell>
  );
}

/** the card's heading (ERRATA 81, 87): « Rendez-vous à réserver » while it may still book, « Rendez-vous réservé » once
    booked; a greyed card says how it ended — replaced by a newer card, the customer booked elsewhere (after it, by the
    other card of its answer, a coming appointment, a newer card), cancelled, expired, refused */
const BOOKED_CODES = ['has_job', 'superseded', 'booked', 'sibling'];
export function titleOf(phase: Phase, c: Pick<BookingCardT, 'ended' | 'refused'>): string {
  switch (phase) {
    case 'done': return 'titleDone';
    case 'expired': return 'titleExpired';
    case 'cancelled': return c.ended === 'replaced' ? 'titleReplaced' : c.ended === 'booked' || c.ended === 'sibling' ? 'titleBooked' : 'titleCancelled';
    case 'refused': return BOOKED_CODES.includes(c.refused?.code ?? '') ? 'titleBooked' : 'titleRefused';
    // ERRATA 97: « Modifier » gave it to the app's booking screen
    case 'continued': return 'titleContinued';
    default: return 'title';
  }
}

/** a car in words: « 2016 Honda Civic » */
const carWords = (v: { year: number | null; make: string; model: string }): string => [v.year, v.make, v.model].filter(Boolean).join(' ');

/** why the confirmation will not go, from the server's code */
export function noTextWhy(code: string): string {
  const k = `museCards.noTextWhy.${code}`;
  const w = t(k);
  return w === k ? t('museCards.noTextWhy.other') : w;
}
