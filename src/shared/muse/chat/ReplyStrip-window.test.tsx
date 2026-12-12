/* ERRATA-v2 59 (round 10, the photographer's pictures): the phone's conversation window. The reply box cut the draft's
   last line in half (96 px for 3.2 lines), and the booking card inside the small window needed a long fight with the
   scroll to reach « Réserver ». Now: the box shows whole lines only (6 at most, then it scrolls), the phone's window takes
   the height the screen has, and on a phone the booking or places card of the strip opens FULL HEIGHT (a sheet) with its
   buttons, from one clear button; the conversation sheets of a job or a file keep it inline.
   ERRATA-v2 67 (round 11): the computer's small window too — its 460 px left « Voir la carte » half under the reply box
   and « Réserver » a long scroll away: the card opens in a sheet as on the phone, the window is taller (620 px), and the
   app's sheets open left of the docked Muse panel (they cut its words by about 30 px). */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import type { SlotApi } from '../../customers/ConversationSheet';
import type { ChatMessage } from '../../../data/api';

const h = vi.hoisted(() => ({ answers: [] as unknown[] }));
vi.mock('../../../services/bubbles', () => ({ museState: () => 'on' }));
vi.mock('../../../platform/router', () => ({ navigate: () => undefined }));
vi.mock('../../../data/auth', async () => { const { signal: s } = await import('@preact/signals'); return { me: s({ id: 'owner-1', owner: true }), callFn: vi.fn() }; });
vi.mock('../../../data/select', async () => { const { signal: s } = await import('@preact/signals'); return { settings: s({ muse: { chat: { draft_open: true, auto: { mode: 'off' } } } }) }; });
vi.mock('./api', async (orig) => ({
  ...(await orig<typeof import('./api')>()),
  chatDraft: vi.fn(async () => h.answers.shift() ?? { ok: true, status: 'none', why: 'ours' }),
  chatHold: vi.fn(async () => ({ ok: true, held: true, pilot: false })),
  chatSent: vi.fn(async () => ({ ok: true, told: false })),
  chatIgnore: vi.fn(async () => ({ ok: true }))
}));
vi.mock('../cards/MuseCard', () => ({
  MuseCard: (p: { card: { type: string } }) => <div data-testid="muse-card-stub" data-type={p.card.type}><button data-testid="muse-booking-book">Réserver</button></div>
}));

const { ReplyStrip } = await import('./ReplyStrip');
const { wide } = await import('../../../platform/media');
const { lang } = await import('../../../lib/i18n');

// the test runner empties CSS imports (even ?raw): the stylesheet is read from the disk
const disk = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as { readFileSync: (p: URL, enc: 'utf8') => string };
const css = disk.readFileSync(new URL(import.meta.url.replace(/muse\/chat\/[^/]*$/, 'customers/conversation.css')), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const box = document.createElement('div');
document.body.appendChild(box);
const flush = () => act(async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); });
const q = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const msgs: ChatMessage[] = [{ id: 'm1', at: '2026-12-15T19:00:00Z', dir: 'in', body: 'Bonjour, une vidange jeudi ?', kind: 'SMS', status: null }];
const BOOKING = { type: 'booking', id: 'c1', kind: 'chat_booking', status: 'proposed' };
const DRAFT = { ok: true, status: 'draft', id: '0b6a3f0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b', words: 'Bonjour Marc, jeudi ?', replaced: false, basis: 'm1', card: BOOKING, asks: null, flags: [] };
function draw(inWindow: boolean) {
  const api: SlotApi = { messages: msgs, text: '', setText: () => undefined, guardSend: () => undefined, onSent: () => undefined };
  return act(() => render(<ReplyStrip target={{ customerId: null, phone: '+15145550177' }} api={api} inWindow={inWindow} />, box));
}

beforeEach(() => { lang.value = 'fr'; h.answers = [DRAFT]; });
afterEach(() => { act(() => render(null, box)); wide.value = false; });

describe('ERRATA 59: the phone\'s conversation window', () => {
  it('a phone, the small window: the booking card is not squeezed inline — one button opens it full height, with « Réserver »', async () => {
    wide.value = false;
    await draw(true);
    await flush();
    expect(box.querySelector('[data-testid="muse-card-stub"]')).toBeNull();
    expect(q('muse-reply-open-card')!.textContent).toBe('Voir la carte de réservation');
    expect(q('muse-reply-see-card')).toBeNull();
    await act(async () => { q('muse-reply-open-card')!.click(); });
    await flush();
    const sheet = q('muse-reply-card-sheet')!;
    expect(sheet).toBeTruthy();
    expect(sheet.querySelector('[data-type="booking"] [data-testid="muse-booking-book"]')).toBeTruthy();
  });
  it('ERRATA 67: a computer\'s small window opens the card in a sheet too; a conversation sheet (not the small window) keeps it inline', async () => {
    wide.value = true;
    await draw(true);
    await flush();
    expect(box.querySelector('[data-testid="muse-card-stub"]')).toBeNull();
    expect(q('muse-reply-open-card')).toBeTruthy();
    await act(async () => { q('muse-reply-open-card')!.click(); });
    await flush();
    expect(q('muse-reply-card-sheet')!.querySelector('[data-type="booking"]')).toBeTruthy();
    act(() => render(null, box));
    wide.value = false;
    h.answers = [DRAFT];
    await draw(false);
    await flush();
    expect(box.querySelector('[data-type="booking"]')).toBeTruthy();
  });
  it('ERRATA 67: the computer\'s window gives the thread room (620 px high, 380 wide), and the app\'s sheets open left of the docked panel', () => {
    expect(css).toMatch(/\.app-wide \.conv-win \{[^}]*width: min\(380px[^}]*height: min\(620px/);
    const muse = disk.readFileSync(new URL(import.meta.url.replace(/shared\/muse\/chat\/[^/]*$/, 'features/muse/muse.css')), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const room = /html\.muse-docked \.sheet-back, html\.muse-over \.sheet-back \{ padding-right: calc\((\d+)px/.exec(muse);
    // the panel: right 12 px, 420 px wide → its left edge 432 px from the screen's right
    expect(Number(room?.[1])).toBeGreaterThanOrEqual(432);
  });
  it('the reply box shows whole lines only (6 at most, then it scrolls): never half of the last line', () => {
    expect(css).toMatch(/\.conv-win-input\.textarea \{[^}]*max-height: calc\(6lh \+ 22px\)/);
    expect(css).not.toMatch(/\.conv-win-input\.textarea \{[^}]*max-height: 96px/);
  });
  it('the phone\'s window takes the height the screen has (no 440 px cap)', () => {
    const phone = /\.conv-win \{[^}]*\}/.exec(css)![0];
    expect(phone).toMatch(/height: calc\(100dvh - 224px/);
    expect(phone).not.toMatch(/min\(440px/);
    expect(css).toMatch(/\.app-wide \.conv-win \{[^}]*height: min\(620px/);
  });
});
