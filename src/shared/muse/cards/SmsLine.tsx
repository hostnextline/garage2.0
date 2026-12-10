/* What became of the text a card's « Confirmer » sent (contract §8.5): the app's own outcome, in the card's line
   (« Texto de confirmation envoyé ✓ », « déjà », « pas de cellulaire », « ne veut pas de textos »), and the « texto à
   envoyer à la main » sheet when the words came back to send by hand. */
import { t } from '../../../lib/i18n';
import { Button } from '../../../ui';
import type { NotifyShown } from '../../moment/notify';

/** `kind`: a booking's confirmation, or another text (« Texto envoyé ✓ ») */
export function SmsLine(p: { shown: NotifyShown; kind: 'booking' | 'text' }) {
  const o = p.shown.outcome;
  const words = o === 'sent' && p.kind === 'text' ? t('museCards.sms.sentText') : t(`museCards.sms.${o}`);
  return (
    <div class={`muse-card-sms row-wrap${o === 'sent' ? ' is-ok' : ''}`} data-testid="muse-card-sms" data-outcome={o}>
      <span>{words}</span>
      {p.shown.open && <Button size="sm" onClick={p.shown.open} data-testid="muse-card-sms-show">{t('museCards.sms.show')}</Button>}
    </div>
  );
}
