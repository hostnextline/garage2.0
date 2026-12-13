/* What the cards' buttons and Réglages → « Muse » ask the function `muse` (contract §5.1, §8): plain JSON requests
   through the app's own `callFn` (it applies the answer's `rows` to the phone's copy, §8.5). Never offline: a card's
   button needs the server; a network failure throws (the card says it and keeps its buttons: every step is idempotent,
   §8.2). A refusal comes back as `{ ok:false, code, error, card? }` (`CardRefusal`), never thrown. */
import { callFn } from '../../data/auth';
import { appBase } from '../../lib/config';
import type { CardAnswer, CardFields, CardPlace, CardRefusal, Choice, ConfirmDone, ProposalArgs, ReviseBody } from './cardTypes';
import type { MuseUsageAnswer } from './events';

/** what `revise` changes: a place picked, a text's words, a request's summary, new-customer fields, « Utiliser ce
    client » (a booking's « Déjà au dossier », §7.5) */
export type RevisePatch = ReviseBody['patch'];

const muse = <T>(body: Record<string, unknown>) => callFn<T>('muse', body);

/** « Confirmer » / « Réserver » / « Enregistrer » (§8.2): an extra choice only as the preview offered it (the server
    knows the minute of « Mettre à 8 h 06 » from its own preview); `base` = the app's address, for the links of a text a
    step sends (as `notify` takes it) */
export function confirmCard(id: string, o: { choice?: Choice; place?: CardPlace; fields?: CardFields } = {}) {
  const body: Record<string, unknown> = { action: 'confirm', id, base: appBase() };
  if (o.choice) body.choice = o.choice;
  if (o.place) body.place = o.place;
  if (o.fields) body.fields = o.fields;
  return muse<ConfirmDone | CardRefusal>(body) as Promise<ConfirmDone | CardRefusal>;
}
/** a moment tapped (§7.5.6): the booking card, no model round */
export const pickMoment = (id: string, offer: number) => muse<CardAnswer | CardRefusal>({ action: 'pick', id, offer }) as Promise<CardAnswer | CardRefusal>;
/** a place picked, a text's words, new-customer fields: the same proposal, a new preview */
export const reviseCard = (id: string, patch: RevisePatch) => muse<CardAnswer | CardRefusal>({ action: 'revise', id, patch }) as Promise<CardAnswer | CardRefusal>;
/** « Annuler » */
export const cancelCard = (id: string) => muse<{ ok: true } | CardRefusal>({ action: 'cancel', id }) as Promise<{ ok: true } | CardRefusal>;
/** « Remettre comme avant »: a NEW proposal (`undo_of`), previewed */
export const undoCard = (id: string) => muse<CardAnswer | CardRefusal>({ action: 'undo', id }) as Promise<CardAnswer | CardRefusal>;
/** the card as it is NOW on the server (ERRATA 72 d): a card still waiting on a screen asks it when a newer card came,
    when the app comes back to the screen, and every minute — a newer card or another person may have ended it */
export const readCard = (id: string) => muse<CardAnswer | CardRefusal>({ action: 'card', id }) as Promise<CardAnswer | CardRefusal>;
/** « Modifier » (§8.4): the proposal's stored arguments, to fill the app's own screen */
export const proposalArgs = (id: string) => muse<ProposalArgs | CardRefusal>({ action: 'proposal', id }) as Promise<ProposalArgs | CardRefusal>;

/** `{action:'usage'}` (owner, §5.1, §13): the month's spend, in US dollars (the server's type, events.ts) */
export type { MuseUsageAnswer };
export const museUsage = () => muse<MuseUsageAnswer | CardRefusal>({ action: 'usage' }) as Promise<MuseUsageAnswer | CardRefusal>;

/** a button's answer is a refusal (`{ ok:false, code, error, card? }`) */
export const isRefusal = (a: unknown): a is CardRefusal => !!a && typeof a === 'object' && (a as { ok?: unknown }).ok === false;
