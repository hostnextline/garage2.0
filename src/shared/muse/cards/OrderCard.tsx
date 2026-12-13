/* The `order` card (contract §3.4, §7.3 propose_moves / propose_day_order): a day's stops before → after. Two small maps
   « Avant » / « Après » (RouteListsInline: the phone's copy of the day, the stops put in the preview's lists, the real
   roads), each stop's arrival before → after, who would be late or early, a new window, a fixed hour that no longer
   holds, a vehicle past its hours (the words of « Réorganiser la journée »). The server's `day_order_preview` answer is
   read with the app's own dayAnswer(). « Enregistrer », or ONLY « Enregistrer quand même » when the preview asks it (the
   sheet's rule: the verdict shown, one tap that accepts it; review-app F1) · « Modifier » (« Réorganiser la journée »
   with this order as the phone's draft) · « Annuler ». */
import { useState } from 'preact/hooks';
import { t, lang } from '../../../lib/i18n';
import { clock, duration } from '../../../lib/dates';
import { job as jobRow, customer as customerRow, customerName, truckLabel } from '../../../data/select';
import { dayAnswer, newWinOf, type DayAnswer, type DayStop } from '../../../data/dayOrder';
import { Button } from '../../../ui';
import { RouteListsInline } from '../../moment/RouteListsInline';
import type { OrderCard as OrderCardT } from '../cardTypes';
import { actionable, choiceKey, isEnded } from './state';
import { CardShell, StateLine, TaintLine, Actions } from './parts';
import { mapAccess } from './CardMap';
import type { CardFlow } from './useCard';

/** what a stop's row says beyond its hour: late, early, a new window, a fixed hour that goes (the sheet's own words) */
export function stopNotes(s: DayStop, l: 'fr' | 'en'): string[] {
  const out: string[] = [];
  const nw = newWinOf(s);
  const range = (w: readonly [number, number]) => ({ from: clock(w[0], l), to: clock(w[1], l) });
  if (nw && s.win && s.winBack) out.push(t('reorg.winBack', { ...range(s.win), tfrom: clock(nw[0], l), tto: clock(nw[1], l) }, l));
  else if (nw && s.win && !s.flexFixed) out.push(`${t('reorg.newWindow', {}, l)} : ${t('reorg.winNew', { ...range(s.win), nfrom: clock(nw[0], l), nto: clock(nw[1], l) }, l)}`);
  if (s.lateMin > 0) out.push(t('museCards.order.late', { d: duration(s.lateMin, l) }, l));
  if (s.earlyMin > 0) out.push(t('reorg.earlyRow', { by: duration(s.earlyMin, l) }, l));
  if (s.pinLost != null) out.push(t('reorg.pinLost', { time: clock(s.pinLost, l), eta: s.eta != null ? clock(s.eta, l) : '' }, l));
  return out;
}

/** a stop's arrival, before → after, in words; null: no time to say (not measured: said apart) */
export function arrivalWords(s: DayStop, l: 'fr' | 'en'): string | null {
  if (s.measured === false || s.eta == null) return null;
  return s.etaBefore != null && s.etaBefore !== s.eta ? t('museCards.order.arrival', { before: clock(s.etaBefore, l), after: clock(s.eta, l) }, l) : clock(s.eta, l);
}

export function OrderCardView(p: { flow: CardFlow }) {
  const f = p.flow;
  const c = f.card as OrderCardT;
  const l = lang.value;
  const [tell, setTell] = useState(false);
  const live = actionable(f.phase);
  const a = dayAnswer(c.preview);
  const answer: DayAnswer | null = a && a.kind === 'answer' ? a : null;
  const maps = mapAccess();
  const anyway = c.choices.find((x) => x.choice === 'late_ok') ?? null;
  const nameOf = (id: string) => { const j = jobRow(id); return j ? customerName(customerRow(j.customer_id)) || `#${j.number}` : ''; };
  return (
    <CardShell type="order" id={c.id} ended={isEnded(f.phase)} title={t('museCards.order.title')}>
      {maps === 'none' ? <p class="small muted" style={{ margin: 0 }} data-testid="muse-map-none">{t('museCards.map.noAccess')}</p> : (
        <div class="muse-order-maps" data-testid="muse-order-maps">
          <figure class="muse-order-map" data-testid="muse-order-before">
            <figcaption>{t('museCards.map.before')}</figcaption>
            <RouteListsInline day={c.day} lists={c.lists} before height={170} data-testid="route-lists-before" />
          </figure>
          <figure class="muse-order-map" data-testid="muse-order-after">
            <figcaption>{t('museCards.map.after')}</figcaption>
            <RouteListsInline day={c.day} lists={c.lists} height={170} data-testid="route-lists-after" />
          </figure>
        </div>
      )}
      {maps === 'own' && <p class="faint small" style={{ margin: 0 }}>{t('museCards.map.ownTruck')}</p>}
      {a?.kind === 'basis' && <p class="small" style={{ margin: 0 }} data-testid="muse-order-stale">{t('museCards.order.stale')}</p>}
      {answer && (
        <div class="stack" data-testid="muse-order-lists">
          {c.lists.filter((x) => x.jobs.length).map((x) => (
            <div key={`${x.truck}-${x.block}`} class="muse-order-list">
              <b class="small">{truckLabel(x.truck)}</b>
              <ol class="muse-order-stops">
                {x.jobs.map((id) => {
                  const s = answer.byId.get(id);
                  const when = s ? arrivalWords(s, l) : null;
                  return (
                    <li key={id} class={c.moved.includes(id) ? 'is-moved' : ''} data-testid="muse-order-stop">
                      <span>{nameOf(id)}</span>
                      {when && <span class="num muted"> {when}</span>}
                      {s?.measured === false && <span class="muted"> {t('museCards.order.unmeasured')}</span>}
                      {s && stopNotes(s, l).map((w) => <span key={w} class="muse-late" data-testid="muse-order-warn"> {w}</span>)}
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
          {answer.trucks.filter((x) => x.overMin > 0).map((x) => (
            <p key={x.id} class="small muse-late" style={{ margin: 0 }}>{t('museCards.order.over', { truck: truckLabel(x.id), d: duration(x.overMin, l) })}</p>
          ))}
        </div>
      )}
      <TaintLine tainted={c.tainted} />
      <StateLine phase={f.phase} card={c} local={f.local} />
      {tell && <p class="small muted" style={{ margin: 0 }}>{f.tellWords}</p>}
      {live && (
        <Actions>
          {anyway
            ? <Button variant="primary" onClick={() => f.confirm({ choice: 'late_ok' })} data-testid="muse-card-choice-late_ok">{t(choiceKey(c.kind, anyway))}</Button>
            : <Button variant="primary" onClick={() => f.confirm()} data-testid="muse-card-confirm">{t('museCards.save')}</Button>}
          <Button variant="ghost" onClick={() => { if (f.modify() === 'tell') setTell(true); }} data-testid="muse-card-modify">{t('museCards.modify')}</Button>
          <Button variant="ghost" onClick={() => f.cancel()} data-testid="muse-card-cancel">{t('museCards.cancel')}</Button>
        </Actions>
      )}
    </CardShell>
  );
}
