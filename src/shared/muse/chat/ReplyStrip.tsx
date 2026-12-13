/* ✨ Muse in a conversation (contract §21.1, §21.2; errata 1 and 10): the strip under the messages of the « Texto
   entrant » window (features/conversation/ChatWindow.tsx) and of a customer's « Conversation » (shared/customers/
   ConversationSheet.tsx, through its `extra` slot: the job's head and the customer's file).
   - The newest message is the customer's and nobody answered it: Muse drafts the reply AS this person (« Muse prépare une
     réponse… »; with « Préparer la réponse quand j'ouvre un texto » off, on « Proposer une réponse » only). The words go
     INTO the box — never over words the person typed — with « Écrit par Muse : relis avant d'envoyer » and the flags in
     red. The box's OWN « Envoyer » sends them: this strip's guard first (a flag still in the words asks once; the pilot
     answering this customer makes the send wait), with the op of errata 10, then the words sent are recorded.
   - With the draft: its booking or moments card (the planner's places for THIS customer, « Réserver » sends the
     confirmation at once: the box empties), « C'est qui ? » for a shared number, the STOP card, « Le client demande de
     changer son rendez-vous du … : Ouvrir » (the app's own « Déplacer »).
   - While it is on screen the conversation is held (renewed every 30 s, given back on close): the pilot stays out, and
     says « Muse (auto) répond… » when it holds it first.
   Never in « Voir l'app comme… », never for a role without Muse (museState). */
import { useEffect, useRef, useState } from 'preact/hooks';
import { Sparkles, RotateCcw, X, PauseCircle } from 'lucide-preact';
import { t, lang } from '../../../lib/i18n';
import { longDay } from '../../../lib/dates';
import { errorMessage } from '../../../lib/errors';
import { navigate } from '../../../platform/router';
import { me } from '../../../data/auth';
import { settings } from '../../../data/select';
import { museState } from '../../../services/bubbles';
import { Button, Sheet, ask as askUi, toast } from '../../../ui';
import type { SendGuard, SlotApi } from '../../customers/ConversationSheet';
import type { Card } from '../cardTypes';
import { MuseCard } from '../cards/MuseCard';
import { screenWords } from '../cards/words';
import { chatDraft, chatHold, chatSent, chatIgnore, pilotPause, sendOp, type ChatAsks, type ChatTarget, type DraftAnswer, type Flag } from './api';
import './chat.css';

/** the conversation is held this often while the strip is on screen (the server keeps it 45 s) */
export const HOLD_MS = 30_000;
/** how long a send waits for the pilot to give the conversation back, and how often it looks */
const PILOT_WAIT_MS = 60_000, PILOT_LOOK_MS = 2_000;
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

type Drafted = Extract<DraftAnswer, { status: 'draft' }>;
type View = { kind: 'idle' } | { kind: 'offer' } | { kind: 'asking' } | { kind: 'draft'; a: Drafted } | { kind: 'stop' } | { kind: 'error'; why: string };

/** the words Muse last put in a conversation's box. The window keeps its box when it is reduced or closed and the strip
    is drawn again: these words stay Muse's, not the person's, so a newer draft replaces them (review-chats F6) */
const putByMuse = new Map<string, string>();
const keyOf = (t: ChatTarget): string => t.customerId ?? t.phone ?? '';
/** forgets them (sign-out) */
export function forgetMuseWords(): void { putByMuse.clear(); }

/** a flag still in the words about to go (the person did not fix it) */
export function stillThere(f: Flag, words: string): boolean {
  return f.flag === 'long' ? words.length > 480 : fold(words).includes(fold(f.words));
}
/** a flag in the person's words (Muse's piece of the draft with the screen's typography, ERRATA 89: display only, the box
    keeps the words as written) */
export const flagWords = (f: Flag): string => screenWords(t(`museChat.flag.${f.flag}`, { words: f.words }), lang.value);

/** `inWindow`: the strip of the SMALL conversation window (« Texto entrant »): its booking or places card opens full height
    in a sheet from one button, instead of a long card squeezed inside the window — on a phone (ERRATA 59) and on a computer
    (ERRATA 67: its 460 px window left « Réserver » a long scroll away and « Voir la carte » half under the reply box) */
export function ReplyStrip(p: { target: ChatTarget; api: SlotApi; inWindow?: boolean }) {
  if (museState() !== 'on') return null;
  return <Strip key={p.target.customerId ?? p.target.phone ?? ''} target={p.target} api={p.api} inWindow={!!p.inWindow} />;
}

function Strip(p: { target: ChatTarget; api: SlotApi; inWindow: boolean }) {
  const { target } = p;
  const [view, setView] = useState<View>({ kind: 'idle' });
  const [card, setCard] = useState<Card | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  // the small window (phone and computer): the tall cards (a booking, the places) open full height (ERRATA 59, 67)
  const sheetCard = p.inWindow && !!card && (card.type === 'booking' || card.type === 'moments');
  const [pilot, setPilot] = useState(false);
  /** the draft whose words are in the box (or were): its id makes the op of the send */
  const draft = useRef<{ id: string; words: string; flags: Flag[]; warned: boolean } | null>(null);
  const live = useRef(p.api);
  live.current = p.api;
  const asked = useRef(0);
  const alive = useRef(true);
  /** « Écrit par Muse » and the flags, and the card: the small window's body scrolls to them (review-app F5) */
  const notes = useRef<HTMLDivElement>(null);
  const cardBox = useRef<HTMLDivElement>(null);

  /** asks the draft (on opening, « Refaire », « C'est qui ? » answered); only the latest answer is drawn */
  const draftNow = async (o: { again?: boolean; pick?: string } = {}) => {
    const n = ++asked.current;
    setView({ kind: 'asking' });
    try {
      let r = await chatDraft(target, o);
      // another person's draft of this number is being written: it is read once it is there
      if (!r.ok && r.code === 'busy_other') { await pause(3000); if (n === asked.current) r = await chatDraft(target, o); }
      if (!alive.current || n !== asked.current) return;
      if (!r.ok) { setView({ kind: 'error', why: errorMessage(r) }); return; }
      show(r);
    } catch (e) {
      if (alive.current && n === asked.current) setView({ kind: 'error', why: errorMessage(e) });
    }
  };
  const show = (r: DraftAnswer) => {
    if (r.status === 'draft') {
      const before = draft.current?.words ?? putByMuse.get(keyOf(target)) ?? null;
      draft.current = { id: r.id, words: r.words, flags: r.flags, warned: false };
      const box = live.current.text.trim();
      if (!box || (before != null && box === before.trim())) {
        live.current.setText(r.words);
        putByMuse.set(keyOf(target), r.words);
      }
      setCard(r.card);
      setView({ kind: 'draft', a: r });
    } else if (r.status === 'who') { setCard(r.card); setView({ kind: 'idle' }); }
    else if (r.status === 'stop') { setCard(r.card); setView({ kind: 'stop' }); }
    else if (r.status === 'pilot') { setPilot(true); setView({ kind: 'idle' }); }
    else setView({ kind: 'idle' });
  };

  /** the pilot answering this customer: the send waits for it (errata 1), then asks whether to send anyway; Muse not
      answering never holds a person's send back */
  const pilotGone = async (): Promise<boolean> => {
    let waited = false;
    for (const end = Date.now() + PILOT_WAIT_MS; Date.now() < end;) {
      let r;
      try { r = await chatHold(target, true); } catch { break; }
      if (!r.ok || !r.pilot) break;
      waited = true;
      if (alive.current) setPilot(true);
      await pause(PILOT_LOOK_MS);
    }
    if (alive.current) setPilot(false);
    return !waited || askUi({ title: t('museChat.pilotMaybe'), ok: t('museChat.sendAnyway') });
  };
  /** before the box's own send: the pilot, the flags still there (asked once), the draft's op */
  const guard: SendGuard = async (words) => {
    if (!(await pilotGone())) return false;
    const d = draft.current;
    if (!d) return true;
    const open = d.flags.filter((f) => stillThere(f, words));
    if (open.length && !d.warned) {
      if (!(await askUi({ title: t('museChat.flagAsk', { flag: flagWords(open[0]) }), ok: t('museChat.sendAnyway') }))) return false;
      d.warned = true;
    }
    return sendOp(d.id, words);
  };
  /** after the box's send: the words that went are recorded (edited or not) */
  const sent = (words: string, status: string) => {
    const d = draft.current;
    if (!d || status !== 'sent') return;
    draft.current = null;
    putByMuse.delete(keyOf(target));
    setView({ kind: 'idle' });
    void chatSent(d.id, words).catch(() => undefined);
  };
  /** a card's new state: kept, so the card opened again (« Voir la carte de réservation ») is drawn as it is now — ERRATA
      97: ended by « Modifier » (`continued`), never live again; a booking done is the answer (its confirmation went with
      it), the box empties of Muse's words */
  const onCard = (c: Card) => {
    setCard((cur) => (cur && 'id' in cur && 'id' in c && cur.id === c.id ? c : cur));
    if (c.type !== 'booking' || c.status !== 'done') return;
    const d = draft.current;
    if (!d) return;
    if (live.current.text.trim() === d.words.trim()) live.current.setText('');
    draft.current = null;
    putByMuse.delete(keyOf(target));
    setView({ kind: 'idle' });
    void chatIgnore(d.id).catch(() => undefined);
  };
  const ignore = () => {
    const d = draft.current;
    if (!d) return;
    if (live.current.text.trim() === d.words.trim()) live.current.setText('');
    draft.current = null;
    putByMuse.delete(keyOf(target));
    setCard(null);
    setView({ kind: 'idle' });
    void chatIgnore(d.id).catch(() => undefined);
  };
  const pauseIt = async () => {
    try {
      const r = await pilotPause(target);
      toast(r.ok ? t('museChat.paused') : errorMessage(r), { kind: r.ok ? 'ok' : 'bad' });
    } catch (e) { toast(errorMessage(e), { kind: 'bad' }); }
  };
  const open = (a: ChatAsks) => navigate(a.kind === 'move' ? `/job/${a.job_id}?do=move` : `/job/${a.job_id}`);

  // the hooks of the box's own send, and the conversation held while this is on screen (errata 1)
  useEffect(() => {
    const api = live.current;
    api.guardSend(guard);
    api.onSent(sent);
    const hold = () => chatHold(target, true).then((r) => { if (alive.current && r.ok) setPilot(r.pilot); }).catch(() => undefined);
    void hold();
    const tm = setInterval(hold, HOLD_MS);
    return () => {
      alive.current = false;
      clearInterval(tm);
      api.guardSend(null);
      api.onSent(null);
      void chatHold(target, false).catch(() => undefined);
    };
  }, []);
  // the newest message is the customer's: its draft (on opening, or on « Proposer une réponse »)
  const msgs = p.api.messages;
  const last = msgs && msgs.length ? msgs[msgs.length - 1] : null;
  const auto = settings.value.muse?.chat?.draft_open !== false;
  useEffect(() => {
    if (!last || last.dir !== 'in') { setView((v) => (v.kind === 'offer' ? { kind: 'idle' } : v)); return; }
    if (auto) void draftNow(); else setView({ kind: 'offer' });
  }, [last?.id]);

  // a draft arrived: its warning line and flags come into view, above the box (the messages stay above them)
  const shownId = view.kind === 'draft' ? view.a.id : null;
  useEffect(() => { if (shownId) notes.current?.scrollIntoView?.({ block: 'nearest' }); }, [shownId]);

  const owner = !!me.value?.owner;
  const pilotOn = (settings.value.muse?.chat?.auto?.mode ?? 'off') !== 'off';
  if (view.kind === 'idle' && !card && !pilot) return null;
  return (
    <div class="muse-reply" data-testid="muse-reply">
      <div class="muse-reply-head">
        <Sparkles size={16} aria-hidden="true" />
        <b>Muse</b>
        {pilot && <span class="muse-reply-pilot" role="status" data-testid="muse-reply-pilot">{t('museChat.pilotAnswers')}</span>}
        <span class="grow" />
        {owner && pilotOn && <Button size="sm" variant="ghost" icon={<PauseCircle size={16} />} onClick={pauseIt} data-testid="muse-reply-pause">{t('museChat.pause')}</Button>}
      </div>
      {view.kind === 'offer' && <Button size="sm" icon={<Sparkles size={16} />} onClick={() => void draftNow()} data-testid="muse-reply-propose">{t('museChat.propose')}</Button>}
      {view.kind === 'asking' && <p class="small muted muse-reply-line" role="status" data-testid="muse-reply-preparing">{t('museChat.preparing')}</p>}
      {view.kind === 'error' && (
        <p class="small muse-reply-bad muse-reply-line" role="alert" data-testid="muse-reply-error">
          {t('museChat.error', { why: screenWords(view.why, lang.value) })} <Button size="sm" variant="ghost" onClick={() => void draftNow()}>{t('museChat.retry')}</Button>
        </p>
      )}
      {view.kind === 'draft' && (
        <>
          <div class="muse-reply-notes" ref={notes}>
            {view.a.replaced && <p class="small muted muse-reply-line" data-testid="muse-reply-replaced">{t('museChat.replaced')}</p>}
            <p class="small muted muse-reply-line" data-testid="muse-reply-written">{t('museChat.written')}</p>
            {view.a.flags.length > 0 && (
              <ul class="muse-reply-flags" data-testid="muse-reply-flags">{view.a.flags.map((f) => <li key={`${f.flag}|${f.words}`}>{flagWords(f)}</li>)}</ul>
            )}
          </div>
          {view.a.asks && (
            <p class="small muse-reply-line" data-testid="muse-reply-asks">
              {t(`museChat.asks.${view.a.asks.kind}`, { day: longDay(view.a.asks.day, lang.value) })}{' '}
              <Button size="sm" onClick={() => open((view as { a: Drafted }).a.asks!)} data-testid="muse-reply-asks-open">{t('museChat.asks.open')}</Button>
            </p>
          )}
          <div class="muse-reply-actions">
            <Button size="sm" variant="ghost" icon={<RotateCcw size={16} />} onClick={() => void draftNow({ again: true })} data-testid="muse-reply-again">{t('museChat.again')}</Button>
            <Button size="sm" variant="ghost" icon={<X size={16} />} onClick={ignore} data-testid="muse-reply-ignore">{t('museChat.ignore')}</Button>
            {card && !sheetCard && <Button size="sm" variant="ghost" onClick={() => cardBox.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })} data-testid="muse-reply-see-card">{t('museChat.seeCard')}</Button>}
          </div>
        </>
      )}
      {view.kind === 'stop' && !card && <p class="small muted muse-reply-line" data-testid="muse-reply-stop">{t('museChat.stopInfo')}</p>}
      {card && !sheetCard && <div class="muse-reply-card" ref={cardBox}><MuseCard card={card} onWho={(id) => void draftNow({ pick: id })} onCard={onCard} /></div>}
      {card && sheetCard && (
        <div class="muse-reply-actions">
          <Button size="sm" onClick={() => setCardOpen(true)} data-testid="muse-reply-open-card">{t(card.type === 'moments' ? 'museChat.openPlaces' : 'museChat.openCard')}</Button>
        </div>
      )}
      {card && sheetCard && (
        <Sheet open={cardOpen} onClose={() => setCardOpen(false)} title={t('museChat.cardTitle')} data-testid="muse-reply-card-sheet">
          <MuseCard card={card} onWho={(id) => void draftNow({ pick: id })} onCard={onCard} />
        </Sheet>
      )}
    </div>
  );
}
