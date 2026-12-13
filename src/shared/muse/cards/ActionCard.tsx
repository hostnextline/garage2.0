/* The `action` card (contract §3.4, §7.3): every change without a card of its own (a move, a cancel, a job's change,
   work, an invoice, a payment, a text…). Its title, « before → after » lines and warnings are the server's preview, in
   the person's language; the real map when the change has one; the EXACT words of a text and who gets them; the tainted
   line. « Confirmer » · « Modifier » · « Annuler », and the buttons the preview offers (« Déplacer quand même »,
   « Réserver quand même », « Mettre à 8 h 06 »). « Fait ✓ »: « Ouvrir », « Remettre comme avant » when the kind has an
   undo. */
import { useState } from 'preact/hooks';
import { t, lang } from '../../../lib/i18n';
import { clock } from '../../../lib/dates';
import { job as jobRow, customer as customerRow, customerName } from '../../../data/select';
import { Button, Textarea } from '../../../ui';
import type { ActionCard as ActionCardT } from '../cardTypes';
import { actionable, choiceKey, isEnded } from './state';
import { CardShell, StateLine, TaintLine, LineList, WarningList, Actions } from './parts';
import { CardMap } from './CardMap';
import { SmsLine } from './SmsLine';
import { PlaceField, placeMissing } from './PlaceField';
import type { CardFlow } from './useCard';

export function ActionCardView(p: { flow: CardFlow }) {
  const f = p.flow;
  const c = f.card as ActionCardT;
  const [words, setWords] = useState<string | null>(null);
  const [tell, setTell] = useState(false);
  const live = actionable(f.phase);
  const j = jobRow(c.target.job_id);
  const name = j ? customerName(customerRow(j.customer_id)) : '';
  // on the map and its strip the stops are named by their first name (« Alice », « Benoit »): the moved one too (ERRATA 70)
  const cu = j ? customerRow(j.customer_id) : null;
  const first = (cu?.first_name || '').trim() || cu?.company || name;
  const modify = () => { const w = f.modify(); if (w === 'words' && c.message) setWords(c.message.words); else if (w === 'tell') setTell(true); };
  // a move that makes someone late: one primary « Confirmer » (with their names), « Choisir une autre heure » beside it
  const late = c.kind === 'move' && c.choices.some((x) => x.choice === 'late_ok');
  return (
    <CardShell type="action" id={c.id} ended={isEnded(f.phase)} title={c.title}>
      <LineList lines={c.lines} />
      <WarningList warnings={c.warnings} />
      {/* a move: the stop on the map is the customer moved, never « Nouveau rendez-vous » (review-app F12) */}
      {c.ask && <CardMap ask={c.ask} name={name} label={c.kind === 'move' && first ? first : undefined} address={c.place?.picked?.address || j?.address || ''} />}
      {c.place && (live || f.local.busy) && <PlaceField field={c.place} open={live} onPlace={(place) => void f.revise({ place })} />}
      {c.message && (
        <div class="muse-card-message stack" data-testid="muse-card-message">
          <p class="small muted" style={{ margin: 0 }}>{t('museCards.message.to', { to: c.message.to })}</p>
          {words == null
            ? <p class="sms-bubble" data-testid="muse-card-words">{c.message.words}</p>
            : <Textarea value={words} onValue={setWords} rows={4} maxLength={1000} data-testid="muse-card-words-edit" />}
          {words != null && <div class="row"><Button size="sm" onClick={async () => { await f.revise({ words }); setWords(null); }} data-testid="muse-card-words-keep">{t('museCards.message.keep')}</Button></div>}
          {!c.message.sms_ok && <p class="small" style={{ margin: 0 }}>{t('museCards.message.noSms')}</p>}
          {live && <p class="faint small" style={{ margin: 0 }}>{t('museCards.message.never')}</p>}
        </div>
      )}
      <TaintLine tainted={c.tainted} />
      <StateLine phase={f.phase} card={c} local={f.local} />
      {f.sms && <SmsLine shown={f.sms} kind="text" />}
      {tell && <p class="small muted" style={{ margin: 0 }} data-testid="muse-card-tell">{f.tellWords}</p>}
      {live && words == null && (
        <Actions lead={c.kind === 'move'}>
          {/* someone would be late (a move): « Confirmer » IS the move as the warning says (the server takes it only with
              those names, `late_ok`), the other choice changes nothing and asks for another time (ERRATA 57 b: two buttons
              side by side that both moved were unclear) */}
          {late
            ? <Button variant="primary" disabled={placeMissing(c.place)} onClick={() => f.confirm({ choice: 'late_ok' })} data-testid="muse-card-choice-late_ok">{t('museCards.confirm')}</Button>
            : <Button variant="primary" disabled={placeMissing(c.place)} onClick={() => f.confirm()} data-testid="muse-card-confirm">{t('museCards.confirm')}</Button>}
          {c.choices.filter((x) => !(late && x.choice === 'late_ok')).map((x) => (
            <Button key={x.choice} disabled={placeMissing(c.place)} onClick={() => f.confirm({ choice: x.choice })} data-testid={`muse-card-choice-${x.choice}`}>
              {t(choiceKey(c.kind, x), x.choice === 'earliest' ? { time: clock(x.at, lang.value) } : undefined)}
            </Button>
          ))}
          <Button variant="ghost" onClick={modify} data-testid="muse-card-modify">{t(late ? 'museCards.otherTime' : 'museCards.modify')}</Button>
          <Button variant="ghost" onClick={() => f.cancel()} data-testid="muse-card-cancel">{t('museCards.cancel')}</Button>
        </Actions>
      )}
      {f.phase === 'done' && c.done && (c.done.href || c.done.undo) && (
        <Actions>
          {c.done.href && <Button href={c.done.href} data-testid="muse-card-open">{t('museCards.open')}</Button>}
          {c.done.undo && <Button variant="ghost" onClick={() => f.undo()} data-testid="muse-card-undo">{t('museCards.undo')}</Button>}
        </Actions>
      )}
    </CardShell>
  );
}
