/* One card of Muse, whatever its type (contract §3.4): drawn by the app from ids and the server's preview, never from
   the model's words. The panel's thread (E5) and the conversations' strip (E7) mount it:
     <MuseCard card={card} onFollow={(c) => …add below…} onWho={(id) => …ask the draft again…} />
   The card keeps its own state while its buttons work (useCard): a confirm's answer, a pick's booking card, an undo's
   new proposal (below, through onFollow). */
import type { Card } from '../cardTypes';
import { useCard, type CardHooks } from './useCard';
import { ActionCardView } from './ActionCard';
import { BookingCardView } from './BookingCard';
import { MomentsCardView } from './MomentsCard';
import { OrderCardView } from './OrderCard';
import { WhoCardView } from './WhoCard';
import { SettingCardView } from './SettingCard';
import { RequestCardView } from './RequestCard';
import { StopCardView } from './StopCard';
import { ShowCardView } from './ShowCard';
import { DayMapCardView } from './DayMapCard';
import '../../moment/booking.css';
import '../../moment/notify.css';
import '../cards.css';

export type MuseCardProps = CardHooks & { card: Card };

export function MuseCard(p: MuseCardProps) {
  const f = useCard(p.card, p);
  const c = f.card;
  switch (c.type) {
    case 'action': return <ActionCardView flow={f} />;
    case 'booking': return <BookingCardView flow={f} />;
    case 'moments': return <MomentsCardView flow={f} />;
    case 'order': return <OrderCardView flow={f} />;
    case 'setting': return <SettingCardView flow={f} />;
    case 'request': return <RequestCardView flow={f} />;
    case 'stop': return <StopCardView flow={f} />;
    case 'who': return <WhoCardView card={c} onWho={p.onWho} />;
    case 'job': case 'customer': case 'invoice': return <ShowCardView card={c} />;
    case 'day_map': return <DayMapCardView card={c} />;
  }
  return null;
}
