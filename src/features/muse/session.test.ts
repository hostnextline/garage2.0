/* ✨ Muse: one person's conversation (contract §3, §5.1, §5.3, §6, §15.1): only the new question goes, the stream fills the
   turn, « Arrêter » sends the server's flag before it stops reading, a refusal and a cut keep what came and offer
   « Réessayer », the thread comes back after a reload, and nothing of one person is left for the next. */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { access } from '../../data/auth';
import type { Access } from '../../data/types';
import type { MuseAsk } from '../../shared/muse/events';
import type { Card } from '../../shared/muse/cardTypes';
import { museOpen, setMuseOpen } from '../../services/bubbles';
import { setLang } from '../../lib/i18n';
import type { AskEnd, Event } from './stream';
import {
  io, turns, draft, pics, busy, live, unseen, opened, send, stop, retry, restart, restore, sessionId, waitingCards, inputFault,
  cardChanged, cardFollows, turnOf, type ThreadTurn
} from './session';

const navigated: string[] = [];
vi.mock('../../platform/router', async (orig) => ({ ...(await orig<typeof import('../../platform/router')>()), navigate: (to: string) => { navigated.push(to); } }));

const person = (id: string, roles = ['owner']) => ({ id, roles, owner: roles.includes('owner'), prefs: {}, rights: {}, trucks: [], lang: 'fr' }) as unknown as Access;
type Call = { body: MuseAsk; emit: (e: Event) => void; end: (x: AskEnd) => void; signal: AbortSignal };
let calls: Call[] = [];
const order: string[] = [];
const said: Record<string, unknown>[] = [];

beforeEach(() => {
  calls = []; order.length = 0; said.length = 0; navigated.length = 0;
  io.stream = (body, emit, signal) => new Promise<AskEnd>((end) => {
    calls.push({ body, emit, end, signal });
    signal.addEventListener('abort', () => { order.push('abort'); end({ kind: 'stopped' }); });
  });
  io.call = (async (body: Record<string, unknown>) => { said.push(body); order.push(`call:${body.action}`); return { ok: true }; }) as typeof io.call;
  setLang('fr');
  access.value = person('owner-1');
  restart();
  draft.value = ''; pics.value = []; unseen.value = false;
  setMuseOpen(true);
});
const ev = <K extends Event['event']>(event: K, data: Extract<Event, { event: K }>['data']) => ({ event, data }) as Event;
const tick = () => new Promise((r) => setTimeout(r, 0));
const ID = '0b3c6a1e-2f4d-4c8a-9e7b-5a6d7c8e9f01';
const proposal = (id: string, o: Partial<{ status: string; expires_at: string }> = {}) => ({
  type: 'action', id, kind: 'move', status: 'proposed', expires_at: new Date(Date.now() + 600000).toISOString(), target: {}, tainted: null, choices: [],
  changed: null, refused: null, steps: [], done: null, title: 'Déplacer', lines: [], warnings: [], ask: null, message: null, ...o
}) as unknown as Card;

describe('a question to Muse', () => {
  it('only the new question goes, with the session, « where », the language and the photos: never the history', async () => {
    const first = send('Mardi ?', ['data:image/jpeg;base64,AAA']);
    expect(busy.value).toBe(true);
    expect(calls[0].body).toMatchObject({ action: 'ask', session: sessionId(), question: 'Mardi ?', photos: ['data:image/jpeg;base64,AAA'], lang: 'fr', stream: true });
    expect(calls[0].body.where?.path).toMatch(/^#\//);
    calls[0].emit(ev('done', { qid: 'q1', finish: 'stop' }));
    calls[0].end({ kind: 'ended' });
    await first;
    const second = send('Et mercredi ?');
    expect(calls[1].body).not.toHaveProperty('messages');
    expect(calls[1].body.question).toBe('Et mercredi ?');
    expect(calls[1].body).not.toHaveProperty('photos');
    calls[1].end({ kind: 'ended' });
    await second;
  });
  it('the box is emptied, the photos leave with it; a second question while one is on its way is not sent', async () => {
    draft.value = 'Un'; pics.value = ['data:image/jpeg;base64,BBB'];
    const p = send();
    expect(draft.value).toBe('');
    expect(pics.value).toEqual([]);
    await send('Deux');
    expect(calls).toHaveLength(1);
    calls[0].end({ kind: 'ended' });
    await p;
  });
  it('the box says « Écris ta question » / « trop longue » before anything is sent', async () => {
    expect(inputFault('   ')).toBe('empty');
    expect(inputFault('x'.repeat(4001))).toBe('too_long');
    expect(inputFault('x'.repeat(4000))).toBeNull();
    await send('x'.repeat(4001));
    expect(calls).toHaveLength(0);
  });
  it('the stream fills the turn: the number, the status line, the words, a card drawn again in its place, the end', async () => {
    const p = send('Montre mardi');
    const c = calls[0];
    c.emit(ev('start', { qid: 'q1', session: sessionId() }));
    c.emit(ev('status', { step: 'tool', tool: 'agenda', words: 'Je regarde l’agenda de mardi…' }));
    expect(live.value?.words).toBe('Je regarde l’agenda de mardi…');
    c.emit(ev('delta', { text: 'Mardi : ' }));
    c.emit(ev('delta', { text: '3 rendez-vous.' }));
    expect(live.value?.words).toBeNull();
    c.emit(ev('card', { card: proposal(ID) }));
    c.emit(ev('card', { card: proposal(ID, { status: 'done' }) }));
    c.emit(ev('done', { qid: 'q1', finish: 'stop' }));
    c.end({ kind: 'ended' });
    await p;
    const t = turns.value[0];
    expect(t).toMatchObject({ qid: 'q1', answer: 'Mardi : 3 rendez-vous.', state: 'done', finish: 'stop', fault: null });
    expect(t.cards).toHaveLength(1);
    expect((t.cards[0] as { status: string }).status).toBe('done');
    expect(busy.value).toBe(false);
  });
  it('Muse opens a screen: only an address the app checks (nav.ts); the phone folds with « Muse a ouvert : … »', async () => {
    access.value = person('owner-2', ['owner']);
    const p = send('montre-moi mardi');
    calls[0].emit(ev('open', { href: 'javascript:alert(1)', words: 'piège' }));
    expect(navigated).toEqual([]);
    calls[0].emit(ev('open', { href: '#/agenda/2026-12-15?view=day', words: 'mardi 15 décembre' }));
    expect(navigated).toEqual(['/agenda/2026-12-15?view=day']);
    expect(opened.value).toEqual({ words: 'mardi 15 décembre', path: '/agenda/2026-12-15?view=day' });
    calls[0].end({ kind: 'ended' });
    await p;
  });
  it('an error on the way keeps the words so far; the stream cut keeps them too and offers « Réessayer » (lost)', async () => {
    const a = send('Un');
    calls[0].emit(ev('delta', { text: 'Début' }));
    calls[0].emit(ev('error', { code: 'muse_down', error: 'Muse ne répond pas.' }));
    calls[0].emit(ev('done', { qid: 'q1', finish: 'error' }));
    calls[0].end({ kind: 'ended' });
    await a;
    expect(turns.value[0]).toMatchObject({ answer: 'Début', state: 'done', finish: 'error', fault: { code: 'muse_down' } });
    const b = send('Deux');
    calls[1].emit(ev('delta', { text: 'Moit' }));
    calls[1].end({ kind: 'cut' });
    await b;
    expect(turns.value[1]).toMatchObject({ answer: 'Moit', state: 'lost' });
  });
  it('a refusal before the stream: its code kept; « Réessayer » sends the same question and photos again, in its place', async () => {
    const a = send('Mardi ?', ['data:image/jpeg;base64,CCC']);
    calls[0].end({ kind: 'refused', status: 429, fault: { ok: false, code: 'busy', error: 'Occupé', retry_after: 12 } });
    await a;
    expect(turns.value[0]).toMatchObject({ state: 'refused', fault: { code: 'busy', retry_after: 12 } });
    const b = retry(turns.value[0].key);
    expect(turns.value).toHaveLength(1);
    expect(calls[1].body).toMatchObject({ question: 'Mardi ?', photos: ['data:image/jpeg;base64,CCC'] });
    calls[1].end({ kind: 'ended' });
    await b;
  });
  it('an answer that ends while the panel is closed: the dot', async () => {
    setMuseOpen(false);
    const p = send('Un');
    calls[0].end({ kind: 'ended' });
    await p;
    expect(unseen.value).toBe(true);
    setMuseOpen(true);
  });
});

describe('« Arrêter »', () => {
  it('the server’s flag FIRST ({action:"stop", qid}), THEN the stream stops; « (arrêté) » at once, later words dropped', async () => {
    const p = send('Long calcul');
    calls[0].emit(ev('start', { qid: 'q9', session: sessionId() }));
    calls[0].emit(ev('delta', { text: 'Je commence' }));
    const s = stop();
    expect(turns.value[0].state).toBe('stopped');
    calls[0].emit(ev('delta', { text: ' et je continue' }));
    await s;
    await p;
    expect(order).toEqual(['call:stop', 'abort']);
    expect(said[0]).toEqual({ action: 'stop', qid: 'q9' });
    expect(turns.value[0]).toMatchObject({ answer: 'Je commence', state: 'stopped', finish: 'stopped' });
    expect(busy.value).toBe(false);
  });
  it('before the question has its number: the flag goes as soon as `start` brings it, then the stream stops', async () => {
    const p = send('Long');
    void stop();
    expect(order).toEqual([]);
    calls[0].emit(ev('start', { qid: 'q10', session: sessionId() }));
    await p;
    expect(order).toEqual(['call:stop', 'abort']);
    expect(said[0]).toEqual({ action: 'stop', qid: 'q10' });
  });
  it('a question asked right after « Arrêter » that meets the old one still held (busy_other) is asked once more 2 s later', async () => {
    vi.useFakeTimers();
    try {
      const a = send('Un');
      calls[0].emit(ev('start', { qid: 'q1', session: sessionId() }));
      await stop();
      await a;
      const b = send('Deux');
      calls[1].end({ kind: 'refused', status: 409, fault: { ok: false, code: 'busy_other', error: 'x' } });
      await vi.advanceTimersByTimeAsync(2000);
      expect(calls).toHaveLength(3);
      calls[2].end({ kind: 'ended' });
      await b;
      expect(turns.value[1].state).toBe('done');
    } finally { vi.useRealTimers(); }
  });
});

describe('the conversation after a reload', () => {
  const row = (o: Partial<ThreadTurn> = {}): ThreadTurn => ({ qid: 'q1', question: 'Mardi ?', photos: 2, answer: 'Trois.', finish: 'stop', error: null, cards: [], at: '2026-12-10T15:00:00Z', ...o });
  it('read back once for this session, when nothing is on screen', async () => {
    io.call = (async (b: Record<string, unknown>) => { said.push(b); return { ok: true, turns: [row(), row({ qid: 'q2', finish: 'stopped', answer: 'Dé' })] }; }) as typeof io.call;
    access.value = person('owner-3');
    await restore();
    expect(said).toEqual([{ action: 'thread', session: sessionId() }]);
    expect(turns.value.map((t) => [t.question, t.photoCount, t.state])).toEqual([['Mardi ?', 2, 'done'], ['Mardi ?', 2, 'stopped']]);
    await restore();
    expect(said).toHaveLength(1);
  });
  it('« Nouvelle conversation »: empty, a new session, nothing read back', async () => {
    const before = sessionId();
    restart();
    expect(sessionId()).not.toBe(before);
    await restore();
    expect(said).toEqual([]);
  });
  it('rows as the server keeps them: still running, stopped, an error code', () => {
    expect(turnOf(row({ finish: null })).state).toBe('running');
    expect(turnOf(row({ finish: 'error', error: 'muse_key' }))).toMatchObject({ state: 'refused', fault: { code: 'muse_key' } });
    expect(turnOf(row({ finish: 'cut' })).state).toBe('done');
  });
});

describe('the cards waiting for the person (the red « 1 »)', () => {
  it('a proposal still to confirm or places still to pick, not expired', () => {
    const t = turnOf({ qid: 'q', question: 'x', photos: 0, answer: '', finish: 'stop', error: null, at: new Date().toISOString(),
      cards: [proposal(ID), proposal('id2', { status: 'done' }), proposal('id3', { expires_at: '2000-01-01T00:00:00Z' }), { type: 'day_map', day: '2026-12-10' } as Card] });
    expect(waitingCards([t])).toBe(1);
  });
  it('ERRATA 95, 93: a booking card that cannot book from the card (a coming appointment blocks it; not offered and no « quand même ») is not counted — it waits for « Modifier » or « Annuler »', () => {
    const book = (o: Record<string, unknown>) => ({ ...(proposal(`b-${Math.random()}`) as object), type: 'booking', kind: 'booking', offered: true, choices: [], appointment: null, ...o }) as unknown as Card;
    const at = (cards: Card[]) => turnOf({ qid: 'q', question: 'x', photos: 0, answer: '', finish: 'stop', error: null, at: new Date().toISOString(), cards });
    const APPT = { day: '2026-12-18', from: 480, to: 720, after: false, blocks: true, car: null };
    expect(waitingCards([at([book({})])])).toBe(1);
    expect(waitingCards([at([book({ appointment: APPT })])])).toBe(0);
    expect(waitingCards([at([book({ appointment: { ...APPT, blocks: false, car: { year: 2021, make: 'Kia', model: 'Soul' } } })])])).toBe(1);
    expect(waitingCards([at([book({ offered: false, choices: [] })])])).toBe(0);
    expect(waitingCards([at([book({ offered: false, choices: [{ choice: 'force' }] })])])).toBe(1);
  });
  it('a card changed on the screen stays in place; its follow-up goes below it', () => {
    turns.value = [turnOf({ qid: 'q', question: 'x', photos: 0, answer: '', finish: 'stop', error: null, at: new Date().toISOString(), cards: [proposal(ID)] })];
    cardChanged(proposal(ID, { status: 'done' }));
    cardFollows(proposal(ID), proposal('follow-1'));
    expect(turns.value[0].cards.map((c) => [(c as { id: string }).id, (c as { status: string }).status])).toEqual([[ID, 'done'], ['follow-1', 'proposed']]);
    expect(waitingCards(turns.value)).toBe(1);
  });
});

describe('the conversation belongs to the person signed in', () => {
  it('sign-out and another person: nothing of the last one is left, the panel closed, an answer still coming dropped', async () => {
    const p = send('Le chiffre du mois ?');
    calls[0].emit(ev('start', { qid: 'q1', session: sessionId() }));
    draft.value = 'et les dépenses';
    const before = sessionId();
    access.value = null;
    expect(turns.value).toEqual([]);
    expect(draft.value).toBe('');
    expect(busy.value).toBe(false);
    expect(museOpen.value).toBe(false);
    expect(said).toContainEqual({ action: 'stop', qid: 'q1' });
    access.value = person('mechanic-1', ['mechanic']);
    expect(sessionId()).not.toBe(before);
    calls[0].emit(ev('delta', { text: '12 000 $' }));
    await p;
    expect(turns.value).toEqual([]);
    await tick();
  });
  it('the same person (a refreshed access) keeps the conversation', async () => {
    const p = send('Bonjour');
    calls[0].end({ kind: 'ended' });
    await p;
    access.value = { ...person('owner-1'), full_name: 'Hassan' } as Access;
    expect(turns.value).toHaveLength(1);
  });
});
