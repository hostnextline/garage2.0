/* The `who` card (contract §21.2): a number on several customers' files: « Ce numéro est à plusieurs clients : c'est
   qui ? », one button per name (never a number). A tap = the conversation's draft asked again for that customer (the
   strip of the conversations asks it: `onWho`); nothing is drafted or booked before. */
import { t } from '../../../lib/i18n';
import { Button } from '../../../ui';
import type { WhoCard as WhoCardT } from '../cardTypes';
import { CardShell, Actions } from './parts';

export function WhoCardView(p: { card: WhoCardT; onWho?: (customerId: string) => void }) {
  return (
    <CardShell type="who" title={t('museCards.who.title')}>
      <Actions>
        {p.card.people.map((x) => (
          <Button key={x.customer_id} onClick={() => p.onWho?.(x.customer_id)} disabled={!p.onWho} data-testid="muse-who-pick">{x.name}</Button>
        ))}
      </Actions>
    </CardShell>
  );
}
