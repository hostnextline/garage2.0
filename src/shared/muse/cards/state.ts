/* The life of a card on the phone (contract §3.4, §8.1): what its state line says and which buttons it offers, from the
   server's card and what happened on this phone (a confirm under way, « Déjà en cours » on another device, « Modifier »
   continued in the app). Pure: the cards draw it (tested in state.test.ts). */
import type { BookingCard, CardChoice, CardStep, ProposalBase, ProposalKind } from '../cardTypes';

/** what this phone knows beyond the server's card */
export interface Local {
  /** « Confirmer » (or another button) sent, its answer not back yet */
  busy?: boolean;
  /** the server said another device of this person is confirming it (`pending`) */
  pending?: boolean;
  /** « Modifier » opened the app's own screen with it */
  continued?: boolean;
  /** a network failure: nothing left this phone (every step is idempotent: the buttons stay) */
  offline?: boolean;
}

export type Phase = 'waiting' | 'changed' | 'running' | 'pending' | 'done' | 'refused' | 'cancelled' | 'expired' | 'continued' | 'shadow' | 'draft';

/** the card's state, in this order: what this phone did, then the server's status (a `proposed` card past its time is
    expired, a changed one says what changed) */
export function phaseOf(c: Pick<ProposalBase, 'status' | 'expires_at' | 'changed'> & { ended?: ProposalBase['ended'] }, now: number, local: Local = {}): Phase {
  // ERRATA 97: « Modifier » on this phone, or a card the booking screen took (`cancelled` / `continued`) drawn again
  if (local.continued || (c.status === 'cancelled' && c.ended === 'continued')) return 'continued';
  if (local.busy) return 'running';
  if (local.pending) return 'pending';
  switch (c.status) {
    case 'proposed': {
      const end = Date.parse(c.expires_at);
      if (Number.isFinite(end) && end <= now) return 'expired';
      return c.changed ? 'changed' : 'waiting';
    }
    // running on the server but not from this phone (this phone's own confirm is `busy`): another device has it
    case 'running': return 'pending';
    case 'done': return 'done';
    case 'refused': return 'refused';
    case 'cancelled': return 'cancelled';
    case 'expired': return 'expired';
    case 'shadow': return 'shadow';
    case 'draft': {
      const end = Date.parse(c.expires_at);
      return Number.isFinite(end) && end <= now ? 'expired' : 'draft';
    }
  }
  return 'waiting';
}

/** ERRATA 84 (a): a booking card the server would refuse is never drawn live. One still `proposed` (or `draft`) whose
    customer was booked AFTER it (`appointment.after`: a read that lost a race with another read of the same card, an old
    answer kept somewhere) is drawn as it truly is: ended, `booked` (greyed, « Ce client a déjà été réservé (…) après cette
    carte. », no « Réserver »). Every other card: as it is */
export function asSeen<C>(c: C): C {
  const b = c as { type?: string; status?: string; ended?: unknown; appointment?: { after?: boolean } | null };
  if (b?.type !== 'booking' || b.appointment?.after !== true || !(b.status === 'proposed' || b.status === 'draft')) return c;
  return { ...c, status: 'cancelled', ended: b.ended ?? 'booked' } as C;
}

/** the card waits for the person: « Confirmer », « Modifier », « Annuler » and the choices are offered */
export const actionable = (p: Phase): boolean => p === 'waiting' || p === 'changed';
/** the card no longer waits and never will (cancelled — by the person or by a newer card —, expired, refused, continued in
    the app by « Modifier », ERRATA 97): it is drawn greyed, its state line says why (ERRATA 72 d) */
export const isEnded = (p: Phase): boolean => p === 'cancelled' || p === 'expired' || p === 'refused' || p === 'continued';

/** the dictionary key of an extra button the preview offered (§3.4): `late_ok` is « Déplacer quand même » for a move,
    « Enregistrer quand même » for a whole day */
export function choiceKey(kind: ProposalKind, c: CardChoice): string {
  if (c.choice === 'force') return 'museCards.choice.force';
  if (c.choice === 'earliest') return 'museCards.choice.earliest';
  return kind === 'move' ? 'museCards.choice.lateMove' : 'museCards.choice.lateSave';
}

/** the steps that went before a refused one (« the card says which ones went », §8.2.4), as dictionary keys: a step
    with a number (`item:2`, `day:1`) is said by its name */
export function stepsWent(steps: readonly CardStep[]): string[] {
  if (!steps.some((s) => !s.ok)) return [];
  const keys = steps.filter((s) => s.ok).map((s) => s.step.split(':')[0]);
  return [...new Set(keys)];
}

/** where « Modifier » goes (§8.4): the booking screen filled from the proposal, the job's own move, the day's order kept
    as the phone's draft, the job's or customer's edit sheet, the words of a text; else Muse is told what to change */
export type ModifyWay =
  | { way: 'book'; href: string }
  | { way: 'move'; href: string }
  | { way: 'order'; day: string }
  | { way: 'edit'; href: string }
  | { way: 'words' }
  | { way: 'tell' };
export function modifyWay(c: Pick<ProposalBase, 'id' | 'kind' | 'target'> & { message?: { editable: boolean } | null }): ModifyWay {
  const job = c.target.job_id, cust = c.target.customer_id;
  switch (c.kind) {
    case 'booking': case 'chat_booking': return { way: 'book', href: `#/book?muse=${encodeURIComponent(c.id)}` };
    case 'move': return job ? { way: 'move', href: `#/job/${job}?do=move` } : { way: 'tell' };
    case 'moves': case 'day_order': return c.target.day ? { way: 'order', day: c.target.day } : { way: 'tell' };
    case 'job_change': return job ? { way: 'edit', href: `#/job/${job}?do=edit` } : { way: 'tell' };
    case 'customer': case 'vehicle': case 'note': return cust ? { way: 'edit', href: `#/customer/${cust}?do=edit` } : { way: 'tell' };
    case 'text': case 'chat_reply': return c.message?.editable ? { way: 'words' } : { way: 'tell' };
    default: return { way: 'tell' };
  }
}

/** what « Réserver » still waits for on a booking card (§7.5): a sure address when the card asks one (an area, a new
    customer, « for this appointment only »), a new customer's first name and cell phone (the number the server holds,
    else the one typed on the card: 10 digits); null = ready */
export function bookingMissing(c: Pick<BookingCard, 'place' | 'new_customer'>, typed: { first_name?: string; phone?: string } = {}): 'place' | 'name' | 'phone' | null {
  if (c.place?.required && !c.place.picked) return 'place';
  const n = c.new_customer;
  if (!n) return null;
  if (!(typed.first_name ?? n.first_name ?? '').trim()) return 'name';
  if (!n.phone && (typed.phone ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '').length !== 10) return 'phone';
  return null;
}
