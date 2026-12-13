/* The `request` card (contract §22.4, Hassan's account only): « Demande de changement : {titre} », his own words
   verbatim, Muse's summary (editable: `revise`), the screen, the screenshots kept. « Envoyer au développeur » ·
   « Annuler ». A note added to a request already sent says so. */
import { useState } from 'preact/hooks';
import { t, tMaybe } from '../../../lib/i18n';
import { Button, Textarea } from '../../../ui';
import type { RequestCard as RequestCardT } from '../cardTypes';
import { actionable, isEnded } from './state';
import { CardShell, StateLine, Actions } from './parts';
import type { CardFlow } from './useCard';

/** the screen of a request in the app's words (« #/book » → « Réserver », « #/agenda/… » → « Agenda »); a screen the
    menu does not name stays as its address (review-app F12) */
export function screenName(path: string): string {
  const first = (/^#?\/?([a-z-]*)/.exec(path)?.[1] ?? '');
  const key = first === 'book' ? 'shell.book' : `shell.nav.${({ '': 'today', customer: 'customers', invoice: 'invoices', quote: 'quotes' } as Record<string, string>)[first] ?? first}`;
  const w = tMaybe(key);
  return typeof w === 'string' ? w : path;
}

export function RequestCardView(p: { flow: CardFlow }) {
  const f = p.flow;
  const c = f.card as RequestCardT;
  const [summary, setSummary] = useState<string | null>(null);
  const live = actionable(f.phase);
  return (
    <CardShell type="request" id={c.id} ended={isEnded(f.phase)} title={t('museCards.request.title', { title: c.title })}>
      {c.request_id && c.note && <p class="small muted" style={{ margin: 0 }}>{t('museCards.request.note')}</p>}
      <div class="stack">
        <b class="small">{t('museCards.request.words')}</b>
        <blockquote class="muse-card-quote" data-testid="muse-request-words">{c.words}</blockquote>
      </div>
      <div class="stack">
        <b class="small">{t('museCards.request.summary')}</b>
        {summary == null
          ? <p style={{ margin: 0, whiteSpace: 'pre-wrap' }} data-testid="muse-request-summary">{c.note || c.summary}</p>
          : <Textarea value={summary} onValue={setSummary} rows={5} maxLength={4000} data-testid="muse-request-summary-edit" />}
      </div>
      {c.screen && <p class="small muted" style={{ margin: 0 }}>{t('museCards.request.screen', { screen: screenName(c.screen) })}</p>}
      {c.shots > 0 && <p class="small muted" style={{ margin: 0 }} data-testid="muse-request-shots">{t('museCards.request.shots', { n: c.shots })}</p>}
      <StateLine phase={f.phase} card={c} local={f.local} />
      {live && (
        <Actions>
          {summary == null
            ? <Button variant="primary" onClick={() => f.confirm()} data-testid="muse-card-confirm">{t('museCards.request.send')}</Button>
            : <Button variant="primary" onClick={async () => { await f.revise({ summary }); setSummary(null); }} data-testid="muse-request-summary-keep">{t('museCards.message.keep')}</Button>}
          {summary == null && <Button variant="ghost" onClick={() => setSummary(c.summary)} data-testid="muse-card-modify">{t('museCards.request.editSummary')}</Button>}
          <Button variant="ghost" onClick={() => f.cancel()} data-testid="muse-card-cancel">{t('museCards.cancel')}</Button>
        </Actions>
      )}
    </CardShell>
  );
}
