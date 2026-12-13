/* ✨ Muse's strip in a conversation (contract §21.1, §21.2; errata 1, 10): it drafts when the newest message is the
   customer's, puts the words INTO the box (never over the person's own), shows the flags, guards the box's own send (a
   flag asked once, the pilot waited for, the draft's op), records what went, holds the conversation while it is open,
   « C'est qui ? », the booking card that empties the box, the customer's move asked. Owner: E7. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { signal } from '@preact/signals';
import { useState } from 'preact/hooks';
import type { SendGuard, SlotApi } from '../../customers/ConversationSheet';
import type { ChatMessage } from '../../../data/api';

const h = vi.hoisted(() => ({
  state: 'on' as 'on' | 'off' | 'hidden',
  answers: [] as unknown[],
  holds: [] as unknown[],
  asks: [] as boolean[],
  nav: [] as string[]
}));
vi.mock('../../../services/bubbles', () => ({ museState: () => h.state }));
vi.mock('../../../platform/router', () => ({ navigate: (to: string) => { h.nav.push(to); } }));
vi.mock('../../../data/auth', async () => { const { signal: s } = await import('@preact/signals'); return { me: s({ id: 'owner-1', owner: true }), callFn: vi.fn() }; });
vi.mock('../../../data/select', async () => { const { signal: s } = await import('@preact/signals'); return { settings: s({ muse: { chat: { draft_open: true, auto: { mode: 'off' } } } }) }; });
vi.mock('../../../ui', async (orig) => ({ ...(await orig<typeof import('../../../ui')>()), ask: vi.fn(async () => h.asks.shift() ?? false), toast: vi.fn() }));
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  chatDraft: vi.fn(async () => h.answers.shift() ?? { ok: true, status: 'none', why: 'ours' }),
  chatHold: vi.fn(async () => h.holds.shift() ?? { ok: true, held: true, pilot: false }),
  chatSent: vi.fn(async () => ({ ok: true, told: false })),
  chatIgnore: vi.fn(async () => ({ ok: true })),
  pilotPause: vi.fn(async () => ({ ok: true, until: '' }))
}));
// the cards are E6's: a stub that shows the card's type and gives its hooks to the test
const cardHooks = vi.hoisted(() => ({ onWho: null as null | ((id: string) => void), onCard: null as null | ((c: unknown) => void) }));
vi.mock('../cards/MuseCard', () => ({
  MuseCard: (p: { card: { type: string }; onWho?: (id: string) => void; onCard?: (c: unknown) => void }) => {
    cardHooks.onWho = p.onWho ?? null; cardHooks.onCard = p.onCard ?? null;
    return <div data-testid="muse-card-stub" data-type={p.card.type} />;
  }
}));

const { ReplyStrip, HOLD_MS } = await import('./ReplyStrip');
const api = await import('./api');
const { ask } = await import('../../../ui');
const { settings } = await import('../../../data/select');
const { lang } = await import('../../../lib/i18n');

const box = document.createElement('div');
document.body.appendChild(box);
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
const q = (id: string) => box.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const msg = (id: string, dir: 'in' | 'out', body = 'Bonjour'): ChatMessage => ({ id, at: '2026-12-15T19:00:00Z', dir, body, kind: 'SMS', status: null });
const DRAFT = { ok: true, status: 'draft', id: '0b6a3f0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b', words: 'Bonjour Marc, jeudi 13 h ? Voir www.x.com', replaced: false, basis: 'm1', card: null, asks: null,
  flags: [{ flag: 'url', words: 'www.x.com' }] };
const target = { customerId: null, phone: '+15145550177' };

/** the host's side of the slot: its box (a state: the strip reads the words as they are now), its hooks */
type Out = { text: string; guard: SendGuard | null; sent: null | ((w: string, st: string) => void); setText: (v: string) => void };
function Host(p: { messages: ChatMessage[] | null; init: string; out: Out }) {
  const [text, setText] = useState(p.init);
  p.out.text = text; p.out.setText = setText;
  const api: SlotApi = { messages: p.messages, text, setText, guardSend: (fn) => { p.out.guard = fn; }, onSent: (fn) => { p.out.sent = fn; } };
  return <ReplyStrip target={target} api={api} />;
}
function host(messages: ChatMessage[] | null, text = '') {
  const s: Out = { text, guard: null, sent: null, setText: () => undefined };
  return { s, draw: (m: ChatMessage[] | null = messages) => act(() => render(<Host messages={m} init={text} out={s} />, box)) };
}

beforeEach(() => {
  lang.value = 'fr';
  h.state = 'on'; h.answers = []; h.holds = []; h.asks = []; h.nav = [];
  cardHooks.onWho = null; cardHooks.onCard = null;
  (settings as ReturnType<typeof signal>).value = { muse: { chat: { draft_open: true, auto: { mode: 'off' } } } };
  vi.mocked(api.chatDraft).mockClear(); vi.mocked(api.chatHold).mockClear(); vi.mocked(api.chatSent).mockClear(); vi.mocked(api.chatIgnore).mockClear();
  vi.mocked(ask).mockClear();
});
afterEach(() => act(() => render(null, box)));

describe('when the strip shows and drafts (§21.1, §21.2)', () => {
  it('Muse off for this person (or « Voir l’app comme… »): nothing at all, nothing asked', async () => {
    h.state = 'hidden';
    const x = host([msg('m1', 'in')]);
    await x.draw(); await flush();
    expect(box.innerHTML).toBe('');
    expect(api.chatDraft).not.toHaveBeenCalled();
    expect(api.chatHold).not.toHaveBeenCalled();
  });
  it('the newest message is the customer’s: the conversation is held, the draft asked, its words go INTO the empty box, the flags in red', async () => {
    h.answers.push(DRAFT);
    const x = host([msg('m0', 'out'), msg('m1', 'in')]);
    await x.draw(); await flush();
    expect(api.chatHold).toHaveBeenCalledWith(target, true);
    expect(api.chatDraft).toHaveBeenCalledWith(target, {});
    expect(x.s.text).toBe(DRAFT.words);
    expect(q('muse-reply-written')?.textContent).toBe('Écrit par Muse\u00a0: relis avant d’envoyer');
    expect(q('muse-reply-flags')?.textContent).toBe('un lien (www.x.com)');
  });
  it('the person already typed: the words stay theirs', async () => {
    h.answers.push(DRAFT);
    const x = host([msg('m1', 'in')], 'Oui, jeudi');
    await x.draw(); await flush();
    expect(x.s.text).toBe('Oui, jeudi');
    expect(q('muse-reply-written')).not.toBeNull();
  });
  it('the newest message is ours: no draft asked', async () => {
    const x = host([msg('m1', 'in'), msg('m2', 'out')]);
    await x.draw(); await flush();
    expect(api.chatDraft).not.toHaveBeenCalled();
    expect(box.innerHTML).toBe('');
  });
  it('« Préparer la réponse quand j’ouvre un texto » off: nothing until « Proposer une réponse »', async () => {
    (settings as ReturnType<typeof signal>).value = { muse: { chat: { draft_open: false } } };
    h.answers.push(DRAFT);
    const x = host([msg('m1', 'in')]);
    await x.draw(); await flush();
    expect(api.chatDraft).not.toHaveBeenCalled();
    await act(() => { q('muse-reply-propose')!.click(); }); await flush();
    expect(api.chatDraft).toHaveBeenCalledTimes(1);
    expect(x.s.text).toBe(DRAFT.words);
  });
  it('« Muse prépare une réponse… » while it comes; a refusal says why, with « Réessayer »', async () => {
    let done: (v: unknown) => void = () => undefined;
    vi.mocked(api.chatDraft).mockImplementationOnce(() => new Promise((r) => { done = r; }) as never);
    const x = host([msg('m1', 'in')]);
    await x.draw(); await flush();
    expect(q('muse-reply-preparing')?.textContent).toBe('Muse prépare une réponse…');
    await act(async () => { done({ ok: false, code: 'muse_budget', error: 'Muse a atteint son budget du mois. Il revient le 1er.' }); });
    await flush();
    expect(q('muse-reply-error')?.textContent).toContain('Muse a atteint son budget du mois');
  });
});

describe('the box’s own send (§21.2, errata 1, 10)', () => {
  it('a flag still in the words asks once: « Annuler » sends nothing; « Envoyer quand même » sends with the draft’s op; no second question', async () => {
    h.answers.push(DRAFT);
    const x = host([msg('m1', 'in')]);
    await x.draw(); await flush();
    h.asks.push(false);
    expect(await x.s.guard!(DRAFT.words)).toBe(false);
    expect(vi.mocked(ask).mock.calls[0][0].title).toBe('Muse a signalé\u00a0: un lien (www.x.com). Envoyer quand même\u202f?');
    h.asks.push(true);
    const op = await x.s.guard!(DRAFT.words);
    expect(op).toBe(await api.sendOp(DRAFT.id, DRAFT.words));
    expect(await x.s.guard!(DRAFT.words)).toBe(op);
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it('the flagged words taken out: no question; edited words get another op', async () => {
    h.answers.push(DRAFT);
    const x = host([msg('m1', 'in')]);
    await x.draw(); await flush();
    const op = await x.s.guard!('Bonjour Marc, jeudi 13 h ?');
    expect(ask).not.toHaveBeenCalled();
    expect(op).toBe(await api.sendOp(DRAFT.id, 'Bonjour Marc, jeudi 13 h ?'));
    expect(op).not.toBe(await api.sendOp(DRAFT.id, DRAFT.words));
  });
  it('no draft: the send goes as usual (its own op)', async () => {
    const x = host([msg('m1', 'in', 'x'), msg('m2', 'out')]);
    await x.draw(); await flush();
    expect(await x.s.guard!('Merci')).toBe(true);
  });
  it('after it went: the words sent are recorded once (edited or not); a send that failed records nothing', async () => {
    h.answers.push(DRAFT);
    const x = host([msg('m1', 'in')]);
    await x.draw(); await flush();
    x.s.sent!('Bonjour Marc', 'error');
    expect(api.chatSent).not.toHaveBeenCalled();
    x.s.sent!('Bonjour Marc', 'sent');
    x.s.sent!('Bonjour Marc', 'sent');
    expect(vi.mocked(api.chatSent).mock.calls).toEqual([[DRAFT.id, 'Bonjour Marc']]);
  });
  it('the pilot holds the conversation: « Muse (auto) répond… », the send waits until it gives it back, then asks', async () => {
    vi.useFakeTimers();
    try {
      h.holds.push({ ok: true, held: false, pilot: true });
      h.answers.push({ ok: true, status: 'pilot' });
      const x = host([msg('m1', 'in')]);
      await x.draw();
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
      expect(q('muse-reply-pilot')?.textContent).toBe('Muse (auto) répond…');
      h.holds.push({ ok: true, held: false, pilot: true }, { ok: true, held: false, pilot: true }, { ok: true, held: true, pilot: false });
      h.asks.push(true);
      let out: unknown = 'waiting';
      const going = x.s.guard!('Oui').then((v) => { out = v; });
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(out).toBe('waiting');
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
      await going;
      expect(out).toBe(true);
      expect(vi.mocked(ask).mock.calls[0][0].title).toBe('Muse (auto) vient peut-être de répondre à ce client. Envoyer quand même\u202f?');
    } finally { vi.useRealTimers(); }
  });
  it('the conversation is held again every 30 s while open, and given back when it closes', async () => {
    vi.useFakeTimers();
    try {
      const x = host([msg('m2', 'out')]);
      await x.draw();
      await act(async () => { await vi.advanceTimersByTimeAsync(HOLD_MS * 2 + 10); });
      expect(vi.mocked(api.chatHold).mock.calls.filter((c) => c[1] === true)).toHaveLength(3);
      await act(() => render(null, box));
      expect(vi.mocked(api.chatHold).mock.calls.at(-1)).toEqual([target, false]);
    } finally { vi.useRealTimers(); }
  });
});

describe('what goes with a draft', () => {
  it('« C’est qui ? »: a name tapped asks the draft for that customer', async () => {
    h.answers.push({ ok: true, status: 'who', card: { type: 'who', people: [{ customer_id: 'c1', name: 'Marc' }, { customer_id: 'c2', name: 'Julie' }] } }, DRAFT);
    const x = host([msg('m1', 'in')]);
    await x.draw(); await flush();
    expect(q('muse-card-stub')?.dataset.type).toBe('who');
    expect(x.s.text).toBe('');
    await act(() => { cardHooks.onWho!('c2'); }); await flush();
    expect(vi.mocked(api.chatDraft).mock.calls.at(-1)).toEqual([target, { pick: 'c2' }]);
    expect(x.s.text).toBe(DRAFT.words);
  });
  it('the booking card done: its confirmation is the answer, the box empties of Muse’s words', async () => {
    h.answers.push({ ...DRAFT, card: { type: 'booking', status: 'proposed' } });
    const x = host([msg('m1', 'in')]);
    await x.draw(); await flush();
    expect(q('muse-card-stub')?.dataset.type).toBe('booking');
    await act(() => { cardHooks.onCard!({ type: 'booking', status: 'done' }); });
    expect(x.s.text).toBe('');
    expect(api.chatIgnore).toHaveBeenCalledWith(DRAFT.id);
  });
  it('the customer asks to move his visit: « Ouvrir » opens the app’s own « Déplacer » of that job', async () => {
    h.answers.push({ ...DRAFT, flags: [], asks: { kind: 'move', job_id: 'j1', day: '2026-12-17' } });
    const x = host([msg('m1', 'in')]);
    await x.draw(); await flush();
    expect(q('muse-reply-asks')?.textContent).toContain('Le client demande de changer son rendez-vous du jeudi 17 décembre');
    await act(() => { q('muse-reply-asks-open')!.click(); });
    expect(h.nav).toEqual(['/job/j1?do=move']);
  });
  it('« Refaire » asks again; « Ignorer » takes Muse’s words out of the box', async () => {
    h.answers.push(DRAFT, { ...DRAFT, id: '1b6a3f0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b', words: 'Bonjour Marc !', flags: [] });
    const x = host([msg('m1', 'in')]);
    await x.draw(); await flush();
    await act(() => { q('muse-reply-again')!.click(); }); await flush();
    expect(vi.mocked(api.chatDraft).mock.calls.at(-1)).toEqual([target, { again: true }]);
    expect(x.s.text).toBe('Bonjour Marc !');
    await act(() => { q('muse-reply-ignore')!.click(); }); await flush();
    expect(x.s.text).toBe('');
    expect(api.chatIgnore).toHaveBeenCalledWith('1b6a3f0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b');
  });
  it('a newer customer text: the new draft replaces the old one in the box, « Réponse remplacée »', async () => {
    h.answers.push(DRAFT, { ...DRAFT, id: '2b6a3f0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b', words: 'Vendredi ?', flags: [], replaced: true, basis: 'm3' });
    const x = host([msg('m1', 'in')]);
    await x.draw(); await flush();
    await x.draw([msg('m1', 'in'), msg('m3', 'in', 'Plutôt vendredi')]);
    await flush();
    expect(x.s.text).toBe('Vendredi ?');
    expect(q('muse-reply-replaced')).not.toBeNull();
  });
});
