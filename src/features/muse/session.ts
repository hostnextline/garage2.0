/* ✨ Muse: one person's conversation (contract §3, §5.1, §5.3, §6). No drawing here: tested in session.test.ts.
   - The history is the SERVER's (`muse_questions`): the app sends only the new question, its photos and « where »; the
     conversation on screen comes back after a reload from `{action:'thread', session}` (the last 20 turns, own only).
   - The answer streams in (stream.ts): words, the status line, cards drawn in place, a screen Muse opens (nav.ts checks it).
   - « Arrêter » sends `{action:'stop', qid}` FIRST (the server's flag, read between rounds), then stops reading.
   - The session id and the conversation belong to the person signed in: another account (a shared office computer, a
     sign-out without a reload) starts from nothing, and an answer still coming for the last person is dropped.
   - Only one question at a time (the server holds a lease too: `busy_other` on another device). */
import { signal, computed, effect, untracked } from '@preact/signals';
import type { MuseAsk, MuseFault, MuseFinish, MuseTurn } from '../../shared/muse/events';
import type { Card } from '../../shared/muse/cardTypes';
import { asSeen } from '../../shared/muse/cards/state';
import { access, callFn } from '../../data/auth';
import { uuid } from '../../data/sender';
import { appBase } from '../../lib/config';
import { lang } from '../../lib/i18n';
import { navigate } from '../../platform/router';
import { museOpen, setMuseOpen } from '../../services/bubbles';
import { askMuse, type AskEnd, type Event } from './stream';
import { openPath } from './nav';
import { whereNow } from './where';
import { speak, stopSpeaking, voiceOn } from './speech';

/** how a question stands: asking (our stream is open); running (after a reload: the server is still answering); done;
    stopped (« Arrêter »); lost (the stream broke: « Réponse coupée (réseau). » + « Réessayer »); refused (before the stream) */
export type TurnState = 'asking' | 'running' | 'done' | 'stopped' | 'lost' | 'refused';
export interface Turn {
  /** this device's key for the turn (the server's `qid` comes with `start`) */
  key: string;
  qid: string | null;
  question: string;
  /** the photos sent (this visit only: « Réessayer » sends them again); after a reload only their count is known */
  photos: string[];
  photoCount: number;
  answer: string;
  cards: Card[];
  state: TurnState;
  finish: MuseFinish | null;
  /** a refusal, before the stream or on the way (the words so far stay) */
  fault: MuseFault | null;
  /** when it was asked (ms) */
  at: number;
}

/** a turn as `{action:'thread'}` answers it (contract §5.1; E1 builds it): `photos` = how many; `finish` null = still running
    (a row left running more than 3 min reads as `cut`, §5.3.7); `error` = our code, never Meta's words */
/** a past turn as `{action:'thread'}` answers it (the server's type, events.ts) */
export type ThreadTurn = MuseTurn<Card>;

export const MAX_QUESTION = 4000;
/** what the box says before anything is sent (« Écris ta question. », « Ta question est trop longue… ») */
export function inputFault(text: string): 'empty' | 'too_long' | null {
  const q = text.trim();
  return !q ? 'empty' : q.length > MAX_QUESTION ? 'too_long' : null;
}

export const turns = signal<Turn[]>([]);
/** the question being written (kept when the panel closes) */
export const draft = signal('');
/** the photos waiting to go with it */
export const pics = signal<string[]>([]);
/** a question is on its way (« Envoyer » becomes « Arrêter ») */
export const busy = signal(false);
/** the status line: the server's words (« Je regarde l'agenda de mardi… »; null while words stream) and when the last event came */
export const live = signal<{ words: string | null; heard: number } | null>(null);
/** an answer finished while the panel was closed: the dot on the button */
export const unseen = signal(false);
/** Muse opened a screen (§3.2): the phone folds its sheet and says « Muse a ouvert : {words} · Revenir à Muse » */
export const opened = signal<{ words: string; path: string } | null>(null);
/** the conversation is being read back from the server */
export const restoring = signal(false);

/** a proposal waiting for the person (the red « 1 »): a card still to confirm, or places still to pick, not expired */
export function waitingCards(list: Turn[], now = Date.now()): number {
  let n = 0;
  for (const t of list) for (const c0 of t.cards) {
    // a booking card already booked after it is not waiting (ERRATA 84 a)
    const c = asSeen(c0);
    if (!('status' in c) || !('expires_at' in c)) continue;
    // a booking card that cannot book from the card waits for « Modifier » or « Annuler », not for a confirmation: a coming
    // appointment blocks it (ERRATA 95), or its moment is no longer offered and the person cannot force it (ERRATA 93)
    if (c.type === 'booking' && ((c.appointment?.blocks && !c.appointment.after) || (c.offered === false && !c.choices.some((x) => x.choice === 'force')))) continue;
    if ((c.status === 'proposed' || c.status === 'draft') && Date.parse(c.expires_at) > now) n++;
  }
  return n;
}
export const waiting = computed(() => waitingCards(turns.value));

/* ---------- the server (a test hands in its pretend one) ---------- */
export interface MuseIo {
  stream: typeof askMuse;
  call: <T = Record<string, unknown>>(body: Record<string, unknown>, ms?: number) => Promise<T & { ok: boolean; code?: string; error?: string }>;
}
export const io: MuseIo = { stream: askMuse, call: (body, ms) => callFn('muse', body, ms) };

/* ---------- the person and their session ---------- */
const SESSION = 'his-muse-session';
let session = '';
let owner: string | null = null;
function sessionFor(staff: string, fresh = false): string {
  if (!fresh) {
    try {
      const v = JSON.parse(localStorage.getItem(SESSION) || 'null') as { staff?: unknown; session?: unknown } | null;
      if (v && v.staff === staff && typeof v.session === 'string' && v.session) return v.session;
    } catch { /* unreadable: a new one */ }
  }
  const s = uuid();
  try { localStorage.setItem(SESSION, JSON.stringify({ staff, session: s })); } catch { /* a private window: this visit only */ }
  return s;
}
export function sessionId(): string { return session; }

/* ---------- a question on its way ---------- */
interface Pending { key: string; ctl: AbortController; qid: string | null; stopping: boolean }
let pending: Pending | null = null;
let stoppedAt = 0;
const STOP_MS = 5000;

function patch(key: string, change: Partial<Turn> | ((t: Turn) => Partial<Turn>)) {
  turns.value = turns.value.map((t) => (t.key === key ? { ...t, ...(typeof change === 'function' ? change(t) : change) } : t));
}
/** the same card: the same proposal (its id; the places picked become the booking card of the same id, §7.5.6) */
const sameCard = (a: Card, b: Card) => a === b || ('id' in a && 'id' in b && a.id === b.id);
/** a card drawn again (same id: confirmed, changed, picked) takes its place; a new one goes after the others */
export function putCard(cards: Card[], card: Card): Card[] {
  return cards.some((c) => sameCard(c, card)) ? cards.map((c) => (sameCard(c, card) ? card : c)) : [...cards, card];
}
/** a card changed on the screen (« Confirmer », « Annuler », a moment picked): kept in its place (the red « 1 », a reload) */
export function cardChanged(card: Card) {
  turns.value = turns.value.map((t) => (t.cards.some((c) => sameCard(c, card)) ? { ...t, cards: t.cards.map((c) => (sameCard(c, card) ? card : c)) } : t));
}
/** a card that comes after another (§8.5 the follow-up « Envoyer les heures aux clients de ce jour », an undo's new
    proposal): below the cards of the same answer */
export function cardFollows(from: Card, follow: Card) {
  turns.value = turns.value.map((t) => (t.cards.some((c) => sameCard(c, from)) ? { ...t, cards: putCard(t.cards, follow) } : t));
}

function sendStop(qid: string): Promise<unknown> {
  return io.call({ action: 'stop', qid }, STOP_MS).catch(() => undefined);
}

function onEvent(p: Pending, e: Event) {
  if (e.event === 'start') {
    p.qid = e.data.qid;
    patch(p.key, { qid: e.data.qid });
    // « Arrêter » came before the question had its number: the server's flag first, then the stream stops
    if (p.stopping) void sendStop(e.data.qid).then(() => p.ctl.abort());
    return;
  }
  if (p.stopping) return;
  const now = Date.now();
  switch (e.event) {
    case 'status': live.value = { words: e.data.words, heard: now }; break;
    case 'delta': live.value = { words: null, heard: now }; patch(p.key, (t) => ({ answer: t.answer + e.data.text })); break;
    case 'card': live.value = { words: live.value?.words ?? null, heard: now }; patch(p.key, (t) => ({ cards: putCard(t.cards, e.data.card) })); break;
    case 'open': {
      const path = openPath(e.data.href);
      if (path) { opened.value = { words: e.data.words, path }; navigate(path); }
      break;
    }
    case 'error': patch(p.key, { fault: e.data }); break;
    case 'done': patch(p.key, { finish: e.data.finish }); break;
  }
}

/** how the stream ended → the turn's state */
export function stateAfter(end: AskEnd, finish: MuseFinish | null): TurnState {
  if (end.kind === 'stopped') return 'stopped';
  if (end.kind === 'refused') return 'refused';
  if (end.kind === 'cut') return 'lost';
  return finish === 'stopped' ? 'stopped' : 'done';
}

async function run(key: string): Promise<void> {
  const t = turns.value.find((x) => x.key === key);
  if (!t) return;
  stopSpeaking();
  const p: Pending = { key, ctl: new AbortController(), qid: null, stopping: false };
  pending = p;
  busy.value = true;
  live.value = { words: null, heard: Date.now() };
  const body: MuseAsk = {
    action: 'ask', session, question: t.question, ...(t.photos.length ? { photos: t.photos } : {}),
    where: whereNow(), lang: lang.value, base: appBase(), stream: true
  };
  const ask = () => io.stream(body, (e) => { if (pending === p) onEvent(p, e); }, p.ctl.signal).catch((): AskEnd => ({ kind: 'cut' }));
  let end = await ask();
  // right after « Arrêter » the server may still hold this person's question for a moment: asked once more, 2 s later
  if (end.kind === 'refused' && end.fault.code === 'busy_other' && Date.now() - stoppedAt < 6000 && pending === p) {
    await new Promise((r) => setTimeout(r, 2000));
    if (pending === p) end = await ask();
  }
  if (pending !== p) return;   // dropped: a new conversation, another account
  pending = null;
  busy.value = false;
  live.value = null;
  const ended = turns.value.find((x) => x.key === key);
  if (!ended) return;
  const state = p.stopping ? 'stopped' : stateAfter(end, ended.finish);
  patch(key, { state, ...(end.kind === 'refused' ? { fault: end.fault } : {}), ...(state === 'stopped' ? { finish: 'stopped' as const } : {}) });
  if (!museOpen.value) unseen.value = true;
  if (state === 'done' && !ended.fault && ended.answer && voiceOn()) speak(ended.answer, lang.value === 'en' ? 'en-CA' : 'fr-CA');
}

/** sends the question in the box (or the one given) with the photos waiting; the box checks the words first */
export async function send(text: string = draft.value, photos: string[] = pics.value): Promise<void> {
  const q = text.trim();
  if (busy.value || inputFault(q) || !owner) return;
  const t: Turn = { key: uuid(), qid: null, question: q, photos, photoCount: photos.length, answer: '', cards: [], state: 'asking', finish: null, fault: null, at: Date.now() };
  turns.value = [...turns.value, t];
  draft.value = '';
  pics.value = [];
  opened.value = null;
  await run(t.key);
}

/** « Réessayer » (a lost or refused answer): the same question and photos again, in its place */
export async function retry(key: string): Promise<void> {
  const t = turns.value.find((x) => x.key === key);
  if (!t || busy.value || t.state === 'asking') return;
  turns.value = turns.value.filter((x) => x.key !== key);
  await send(t.question, t.photos);
}

/** « Arrêter »: « (arrêté) » at once, the server's flag FIRST (`{action:'stop', qid}`), then the stream stops */
export async function stop(): Promise<void> {
  const p = pending;
  if (!p || p.stopping) return;
  p.stopping = true;
  stoppedAt = Date.now();
  patch(p.key, { state: 'stopped', finish: 'stopped' });
  live.value = null;
  if (p.qid) { await sendStop(p.qid); p.ctl.abort(); return; }
  // no number yet: `start` sends the flag then stops; a stream that never starts is let go after a moment
  setTimeout(() => p.ctl.abort(), STOP_MS);
}

/** drops the question on its way without waiting (a new conversation, another account): the server is told to stop */
function drop() {
  const p = pending;
  pending = null;
  busy.value = false;
  live.value = null;
  if (!p) return;
  if (p.qid) void sendStop(p.qid);
  p.ctl.abort();
}

/** « Nouvelle conversation »: empty, a new session (the server's history starts again) */
export function restart() {
  drop();
  stopSpeaking();
  turns.value = [];
  opened.value = null;
  unseen.value = false;
  if (owner) { session = sessionFor(owner, true); restoredFor = session; }
}

/* ---------- the conversation read back after a reload ---------- */
let restoredFor: string | null = null;
let rereads = 0;
const REREAD_MS = 4000, REREADS = 45;

export function turnOf(r: ThreadTurn): Turn {
  const state: TurnState = r.finish === null ? 'running' : r.finish === 'stopped' ? 'stopped' : r.finish === 'error' ? 'refused' : 'done';
  return {
    key: r.qid, qid: r.qid, question: r.question, photos: [], photoCount: r.photos || 0, answer: r.answer || '',
    cards: Array.isArray(r.cards) ? r.cards : [], state, finish: r.finish,
    fault: r.error ? { code: r.error, error: '' } : null, at: Date.parse(r.at) || Date.now()
  };
}

/** reads this person's conversation back (once per session, when nothing is on screen); a turn the server is still
    answering is read again every few seconds until it ends */
export async function restore(): Promise<void> {
  if (!owner || !session || restoredFor === session || turns.value.length || busy.value) return;
  const mine = session;
  restoredFor = mine;
  restoring.value = true;
  try {
    const r = await io.call<{ turns?: ThreadTurn[] }>({ action: 'thread', session: mine }, 15000);
    if (session !== mine || turns.value.length || busy.value) return;
    if (!r.ok || !Array.isArray(r.turns)) { restoredFor = null; return; }
    turns.value = r.turns.map(turnOf);
    rereads = 0;
    rereadLater(mine);
  } catch { restoredFor = null; } finally { if (session === mine) restoring.value = false; }
}
function rereadLater(mine: string) {
  if (!turns.value.some((t) => t.state === 'running') || rereads >= REREADS) return;
  rereads++;
  const seen = turns.value;
  setTimeout(async () => {
    // a question asked meanwhile, or another conversation: the screen is no longer the one read back
    if (session !== mine || turns.value !== seen || busy.value) return;
    try {
      const r = await io.call<{ turns?: ThreadTurn[] }>({ action: 'thread', session: mine }, 15000);
      if (session === mine && turns.value === seen && !busy.value && r.ok && Array.isArray(r.turns)) turns.value = r.turns.map(turnOf);
    } catch { /* no signal: tried again */ }
    rereadLater(mine);
  }, REREAD_MS);
}

/* ---------- the account the conversation belongs to ---------- */
/** called with the signed-in account's id each time it may have changed */
export function claimMuse(id: string | null) {
  if (id === owner) return;
  const had = owner !== null;
  drop();
  stopSpeaking();
  turns.value = []; draft.value = ''; pics.value = []; opened.value = null; unseen.value = false; restoring.value = false;
  owner = id;
  session = id ? sessionFor(id) : '';
  restoredFor = null;
  // the last person's panel does not stay open for the next one
  if (had) setMuseOpen(false);
}
// sign-out sets access to null (a button, another tab, a refused token); a new sign-in, the new person
effect(() => { const id = access.value?.id ?? null; untracked(() => claimMuse(id)); });
