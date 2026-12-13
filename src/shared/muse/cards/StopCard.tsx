/* The STOP card (contract §21.5, made by code, never by the model): « {prénom} a écrit STOP. Mettre ce client sans
   textos ? » — a `customer` proposal `{sms_ok: false}`, one per owner who takes the texts; the first « Confirmer »
   wins, the others are cancelled by the server. */
import { t } from '../../../lib/i18n';
import { Button } from '../../../ui';
import type { StopCard as StopCardT } from '../cardTypes';
import { actionable, isEnded } from './state';
import { CardShell, StateLine, TaintLine, Actions } from './parts';
import type { CardFlow } from './useCard';

export function StopCardView(p: { flow: CardFlow }) {
  const f = p.flow;
  const c = f.card as StopCardT;
  return (
    <CardShell type="stop" id={c.id} ended={isEnded(f.phase)} title={t('museCards.stop.title', { name: c.first_name })}>
      <TaintLine tainted={c.tainted} />
      <StateLine phase={f.phase} card={c} local={f.local} />
      {actionable(f.phase) && (
        <Actions>
          <Button variant="primary" onClick={() => f.confirm()} data-testid="muse-card-confirm">{t('museCards.confirm')}</Button>
          <Button variant="ghost" onClick={() => f.cancel()} data-testid="muse-card-cancel">{t('museCards.cancel')}</Button>
        </Actions>
      )}
    </CardShell>
  );
}
