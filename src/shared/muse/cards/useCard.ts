/* A card's buttons at work (contract §5.1, §8): each asks the function `muse`, then the card shows the server's new card.
   After « Fait » the app does what it does after the same change made by hand (§8.5): the rows are already in the
   phone's copy (callFn applied them), the place of a booking or a move is measured with « Vraies routes » on, a
   booking's confirmation text is said with the app's own words and sheets (showNotifyOutcome), a move asks the app's
   ONE « Texter … ? » when the server says its customer should hear (`ask_text`), a follow-up card goes below. « Modifier » opens the app's
   own screen, filled (§8.4). Nothing is sent offline: a network failure leaves the buttons as they were (every step is
   idempotent on the server, §8.2). */
import { useEffect, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { isNetworkError, errorMessage } from '../../../lib/errors';
import { navigate } from '../../../platform/router';
import { wide, dockRoom } from '../../../platform/media';
import { foldMuse } from '../../../services/bubbles';
import { me } from '../../../data/auth';
import { job as jobRow } from '../../../data/select';
import { warmJob } from '../../../data/roads';
import { keepDraft } from '../../../data/dayOrder';
import type { Job } from '../../../data/types';
import { showNotifyOutcome, type NotifyShown } from '../../moment/notify';
import { askMovedText, toldDayAfter } from '../../jobs/textAsk';
import { openDayOrder } from '../../jobs/DayOrderHost';
import { hostMounted } from '../../jobs/hosts';
import { toast } from '../../../ui';
import { t } from '../../../lib/i18n';
import { confirmCard, cancelCard, undoCard, pickMoment, reviseCard, readCard, isRefusal, type RevisePatch } from '../api';
import type { Card, CardAnswer, CardFields, CardPlace, CardRefusal, Choice, ConfirmDone, OrderCard } from '../cardTypes';
import { phaseOf, modifyWay, actionable, asSeen, type Local, type Phase } from './state';

/* ERRATA 72 (d), 78: a card that no longer waits is never shown with a live « Réserver ». The server ends a card when a
   newer one of the same thing is made (`replaced`), the customer is booked by another card or anywhere else after it
   (`booked`: the jobs table, read by the server at every read), or by the other card of its answer (`sibling`); a card still waiting
   on this phone reads its state again (`readCard`) when another card arrives on this phone, when the app comes back on
   screen, and every minute while it is on screen — then it is drawn greyed with why. */
/** bumped by every card that arrives on this phone (a draft's, a question's, a follow-up) */
const arrived = signal(0);
/** how often a waiting card on screen reads its state again */
export const RECHECK_MS = 60_000;
/** never twice within this (a thread read back draws many cards at once) */
const QUIET_MS = 3_000;
/** the card ids with a server state to read (the cards made by the server's proposals; not a job, customer or invoice) */
const readable = (c: Card): boolean => 'kind' in c || c.type === 'moments';

export interface CardHooks {
  /** a card that goes below this one: a follow-up (« Envoyer les heures aux clients de ce jour »), an undo's new proposal */
  onFollow?: (c: Card) => void;
  /** this card's new state (the thread may keep it) */
  onCard?: (c: Card) => void;
  /** « C'est qui ? » answered (§21.2): the conversation's draft is asked again for that customer */
  onWho?: (customerId: string) => void;
}

/** the job a card is about, as the server's rows or its target say it */
const jobOf = (c: Card, rows?: ConfirmDone['rows']): string | null => {
  const target = 'target' in c ? c.target.job_id ?? null : null;
  return target ?? (rows?.jobs?.[0]?.id as string | undefined) ?? null;
};

/** the proposal (or moments row) a card's buttons name; '' for the cards with no button of the server */
const idOf = (c: Card): string => ('id' in c && c.type !== 'job' && c.type !== 'customer' && c.type !== 'invoice' ? c.id : '');

/** a refusal read into the card: a changed preview comes with its new card; `pending` = another device has it */
export function cardAfterRefusal(c: Card, r: CardRefusal): { card: Card; local: Local } {
  if (r.card) return { card: r.card, local: {} };
  if (r.code === 'pending') return { card: c, local: { pending: true } };
  if (!('kind' in c)) return { card: c, local: {} };
  if (r.code === 'expired') return { card: { ...c, status: 'expired' }, local: {} };
  return { card: { ...c, status: 'refused', refused: { code: r.code, error: r.error } } as Card, local: {} };
}

export function useCard(initial: Card, hooks: CardHooks) {
  const [card, setCard] = useState<Card>(initial);
  const [local, setLocal] = useState<Local>({});
  const [sms, setSms] = useState<NotifyShown | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // the card shown now: the thread handing back the card this one just showed (onCard) changes nothing
  const held = useRef<Card>(initial);
  held.current = card;
  // the thread gave another card for this place (the server's, a replay): it wins
  useEffect(() => { if (initial !== held.current) { setCard(initial); setLocal({}); } }, [initial]);
  // « Expirée » comes by itself
  useEffect(() => { const tm = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(tm); }, []);
  // ERRATA 84 (a): what is drawn — a booking card already booked after it is drawn ended, whatever answer brought it
  const view = asSeen(card);
  const phase: Phase = 'status' in view ? phaseOf(view as never, now, local) : 'waiting';
  const live = useRef({ phase, local });
  live.current = { phase, local };

  /** the server's state of a card still waiting (ERRATA 72 d): ended meanwhile → drawn as it is now; quiet on a failure */
  const lastRead = useRef(0);
  const recheck = async () => {
    const c = held.current;
    const cid = idOf(c);
    const { phase: ph, local: lo } = live.current;
    if (!cid || !readable(c) || !(actionable(ph) || ph === 'draft') || lo.busy || lo.pending) return;
    if (Date.now() - lastRead.current < QUIET_MS) return;
    lastRead.current = Date.now();
    try {
      const a = await readCard(cid);
      if (isRefusal(a) || !a?.card || held.current !== c || live.current.local.busy) return;
      const was = c as { status?: string; ended?: unknown; changed?: unknown; appointment?: unknown };
      const now2 = a.card as { status?: string; ended?: unknown; changed?: unknown; appointment?: unknown };
      // its state, why it ended, or the customer's appointment (ERRATA 78: booked elsewhere, or that appointment gone)
      if (now2.status !== was.status || (now2.ended ?? null) !== (was.ended ?? null)
        || JSON.stringify(now2.appointment ?? null) !== JSON.stringify(was.appointment ?? null)) show(a.card);
    } catch { /* no signal: read again later */ }
  };
  useEffect(() => {
    // another card arrived on this phone: the ones still waiting read their state (this one announces itself)
    const mine = ++arrived.value;
    const off = arrived.subscribe((v) => { if (v !== mine) void recheck(); });
    const seen = () => { if (document.visibilityState === 'visible') void recheck(); };
    document.addEventListener('visibilitychange', seen);
    const tm = setInterval(seen, RECHECK_MS);
    return () => { off(); document.removeEventListener('visibilitychange', seen); clearInterval(tm); };
  }, []);

  const show = (c: Card) => { setCard(c); hooks.onCard?.(c); };
  /** one button's request: the card waits, then shows the answer; a network failure changes nothing */
  async function ask<A>(fn: () => Promise<A | CardRefusal>, done: (a: A) => void): Promise<void> {
    setLocal({ busy: true });
    try {
      const a = await fn();
      if (isRefusal(a)) { const r = cardAfterRefusal(card, a); setLocal(r.local); show(r.card); return; }
      setLocal({});
      done(a as A);
    } catch (e) {
      setLocal(isNetworkError(e) ? { offline: true } : {});
      if (!isNetworkError(e)) toast(errorMessage(e), { kind: 'bad' });
    }
  }
  const id = idOf(card);

  /** « Confirmer » (and « Réserver », « Enregistrer », « Envoyer au développeur ») */
  const confirm = (o: { choice?: Choice; place?: CardPlace; fields?: CardFields } = {}) => {
    const move = card.type === 'action' && card.kind === 'move' && card.target.job_id ? card.target.job_id : null;
    const jobBefore: Job | undefined = move ? jobRow(move) : undefined;
    return ask<ConfirmDone>(() => confirmCard(id, o), (a) => {
      show(a.card);
      // a second confirm of a proposal already done answers its stored answer: nothing happens twice
      if (a.again) return;
      const job = jobOf(a.card, a.rows);
      const kind = 'kind' in a.card ? a.card.kind : null;
      if (job && (kind === 'booking' || kind === 'chat_booking' || kind === 'move' || kind === 'walk_in')) warmJob(job);
      // the confirmation text (or the card's text) already went (step `text`): its outcome, with the app's words and sheets
      if (a.text) {
        const customerId = 'target' in a.card ? a.card.target.customer_id ?? null : null;
        setSms(showNotifyOutcome(/moved|window/.test(String(a.text.kind)) ? 'moved' : 'booking', job ?? '', a.text as never, { customerId, quiet: true }));
      }
      // a move whose customer should hear about it: the app's ONE « Texter … ? » (nothing is sent by the card)
      if (move) {
        const after = (a.rows?.jobs?.find((j) => j.id === move) as Job | undefined) ?? null;
        if (!(a.ask_text && askMovedText(jobBefore ?? a.ask_text, { via: 'notify', after })) && jobBefore) toldDayAfter(jobBefore);
      }
      if (a.follow) hooks.onFollow?.(a.follow);
    });
  };
  const cancel = () => ask<{ ok: true }>(() => cancelCard(id), () => { if ('kind' in card || card.type === 'moments') show({ ...card, status: 'cancelled' } as Card); });
  /** « Remettre comme avant »: a NEW proposal, previewed, below */
  const undo = () => ask<CardAnswer>(() => undoCard(id), (a) => hooks.onFollow?.(a.card));
  /** a moment tapped (§7.5.6): the booking card in its place, no model round */
  const pick = (offer: number) => ask<CardAnswer>(() => pickMoment(id, offer), (a) => show(a.card));
  /** a place picked, words changed, new-customer fields: the same proposal, a new preview */
  const revise = (patch: RevisePatch) => ask<CardAnswer>(() => reviseCard(id, patch), (a) => show(a.card));

  /** « Modifier » (§8.4): the app's own screen, filled; the card says « Continué dans l'app ». `words`: a text's words
      become editable on the card itself (the caller shows the field) */
  const modify = (): 'words' | 'tell' | 'opened' => {
    if (!('kind' in card)) return 'tell';
    const w = modifyWay({ ...card, message: card.type === 'action' ? card.message : null });
    if (w.way === 'words' || w.way === 'tell') return w.way;
    if (w.way === 'order') {
      const o = card as OrderCard;
      const staff = me.value?.id || '';
      keepDraft(staff, w.day, { was: o.was as Record<string, readonly unknown[]>, lists: o.lists, moved: o.moved, auto: false, at: new Date().toISOString() });
      // its sheet rises on this screen when it holds « Réorganiser la journée », else on that day's agenda (its host,
      // mounted there, draws the sheet asked before it came: no host was here to drop it)
      if (!hostMounted('dayOrder')) navigate(`/agenda/${w.day}?view=day`);
      openDayOrder(w.day);
    } else navigate(w.href.slice(1));
    setLocal({ continued: true });
    // ERRATA 97: the booking screen takes the card (the server ends it: `cancelled` / `continued`): the card is handed back
    // ended, so the panel's thread and the conversation draw it ended wherever it is shown again (never a live « Réserver »
    // that can only end in « Annulé »), and it no longer counts in the red number
    if (w.way === 'book' && (card.status === 'proposed' || card.status === 'draft')) show({ ...card, status: 'cancelled', ended: 'continued' } as Card);
    // a computer too narrow for the panel beside a screen: the panel folds with « Revenir à Muse », the screen is whole
    // (a phone's sheet folds by itself on the navigation) — review-app F3, fix2 B
    if (wide.value && !dockRoom.value) foldMuse(null);
    return 'opened';
  };
  return { card: view, phase, local, sms, confirm, cancel, undo, pick, revise, modify, tellWords: t('museCards.state.tellMuse') };
}
export type CardFlow = ReturnType<typeof useCard>;
