/* review-chats F6 (2026-12-10), kept as the rule's test (red before the fix): the « Texto entrant » window keeps the words
   of its box when it closes (features/conversation/store.ts), so the strip still knows Muse's old words after
   « Réduire » / a reopen: a newer text replaces them (§21.2 « A newer inbound replaces it »), never under « Réponse
   remplacée » / « Écrit par Muse » over the OLD answer. The set-up is ReplyStrip.test.tsx's. */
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

const { ReplyStrip } = await import('./ReplyStrip');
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


describe('review-chats: a newer text after the window was closed and opened again', () => {
  it('the box takes Muse’s new answer; the replaced one is never kept under « Réponse remplacée » / « Écrit par Muse »', async () => {
    const first = { ...DRAFT, id: '1a1a1a1a-1c2d-4e5f-8a9b-0c1d2e3f4a5b', words: 'Oui, jeudi entre 13 h et 17 h, ça vous va ?', flags: [], basis: 'm1' };
    const second = { ...DRAFT, id: '2b2b2b2b-1c2d-4e5f-8a9b-0c1d2e3f4a5b', words: 'Je vérifie et je vous reviens rapidement.', flags: [], basis: 'm2', replaced: true };
    // the window opens: Muse's first answer goes into the empty box (ChatWindow's write() also keeps it in store.ts)
    h.answers.push(first);
    const a = host([msg('m1', 'in', 'Une place jeudi ?')]);
    await a.draw(); await flush();
    expect(a.s.text).toBe(first.words);
    // « Réduire »: the window goes; the customer writes « Finalement je dois annuler »; the window opens again with the
    // box as store.ts kept it
    await act(() => render(null, box));
    h.answers.push(second);
    const b = host([msg('m1', 'in', 'Une place jeudi ?'), msg('m2', 'in', 'Finalement je dois annuler')], a.s.text);
    await b.draw(); await flush();
    expect(q('muse-reply-replaced')).not.toBeNull();
    expect(q('muse-reply-written')).not.toBeNull();
    expect(b.s.text, '« Réponse remplacée » is said, yet the box still holds the replaced answer').toBe(second.words);
  });
});
