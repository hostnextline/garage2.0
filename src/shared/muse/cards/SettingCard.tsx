/* The `setting` card (contract §22.2, Hassan's account only): a change of the settings by the same write the Réglages
   screens make. « Avant → Après » (the server's lines), what follows (« Les rendez-vous déjà pris gardent leur prix »),
   and for new hours the booked appointments outside them. « Confirmer » · « Annuler »; « Fait ✓ »: « Remettre comme
   avant ». */
import { useState } from 'preact/hooks';
import { t } from '../../../lib/i18n';
import { Button } from '../../../ui';
import type { SettingCard as SettingCardT } from '../cardTypes';
import { actionable, isEnded } from './state';
import { CardShell, StateLine, TaintLine, LineList, Actions } from './parts';
import type { CardFlow } from './useCard';

export function SettingCardView(p: { flow: CardFlow }) {
  const f = p.flow;
  const c = f.card as SettingCardT;
  const [tell, setTell] = useState(false);
  const live = actionable(f.phase);
  return (
    <CardShell type="setting" id={c.id} ended={isEnded(f.phase)} title={c.title}>
      <LineList lines={c.lines} />
      {(c.follows.length > 0 || c.jobs.length > 0) && (
        <div class="stack" data-testid="muse-setting-follows">
          <b class="small">{t('museCards.setting.follows')}</b>
          <ul class="muse-card-follows">
            {c.follows.map((x, i) => <li key={i}>{x}</li>)}
            {c.jobs.map((j) => <li key={j.job_id}><a href={`#/job/${j.job_id}`}>{j.words}</a></li>)}
          </ul>
        </div>
      )}
      <TaintLine tainted={c.tainted} />
      <StateLine phase={f.phase} card={c} local={f.local} />
      {tell && <p class="small muted" style={{ margin: 0 }}>{f.tellWords}</p>}
      {live && (
        <Actions>
          <Button variant="primary" onClick={() => f.confirm()} data-testid="muse-card-confirm">{t('museCards.confirm')}</Button>
          <Button variant="ghost" onClick={() => { f.modify(); setTell(true); }} data-testid="muse-card-modify">{t('museCards.modify')}</Button>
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
