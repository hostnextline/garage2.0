/* ERRATA-v2 97 (round 16): the conversation's booking card ended by « Modifier » (`cancelled` / `continued`) is drawn
   ended when « Voir la carte de réservation » opens it again — the strip keeps the card's newest state (the card hands it
   back), never the live card it was given first (verify15 W15f: « Réserver » again, then « Annulé »). */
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
// the card: says the status it was given; « Modifier » hands back the card ended, as useCard does
vi.mock('../cards/MuseCard', () => ({
  MuseCard: (p: { card: { type: string; status: string; ended?: string }; onCard?: (c: unknown) => void }) => (
    <div data-testid="muse-card-stub" data-type={p.card.type} data-status={p.card.status} data-ended={p.card.ended ?? ''}>
      <button data-testid="stub-modify" onClick={() => p.onCard?.({ ...p.card, status: 'cancelled', ended: 'continued' })}>Modifier</button>
    </div>
  )
}));

const { ReplyStrip } = await import('./ReplyStrip');
const { wide } = await import('../../../platform/media');
const { lang } = await import('../../../lib/i18n');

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

describe('ERRATA 97: « Voir la carte de réservation » after « Modifier »', () => {
  for (const isWide of [false, true]) {
    it(`${isWide ? 'a computer' : 'a phone'}: the card opened again is the ended one (\`cancelled\`, \`continued\`), not the live card of the draft`, async () => {
      wide.value = isWide;
      await draw(true);
      await flush();
      await act(async () => { q('muse-reply-open-card')!.click(); });
      await flush();
      expect(q('muse-card-stub')!.dataset.status).toBe('proposed');
      // « Modifier » on the card: the booking screen takes it (the sheet closes with the navigation)
      await act(async () => { q('stub-modify')!.click(); });
      await flush();
      await act(async () => { (document.querySelector('[data-testid="muse-reply-card-sheet"] [aria-label="Fermer"], [data-testid="muse-reply-card-sheet"] .sheet-close') as HTMLElement | null)?.click(); });
      await flush();
      // back in the conversation: « Voir la carte de réservation » again
      await act(async () => { q('muse-reply-open-card')!.click(); });
      await flush();
      const stub = q('muse-card-stub')!;
      expect([stub.dataset.status, stub.dataset.ended]).toEqual(['cancelled', 'continued']);
    });
  }
  it('a conversation sheet (the card inline): the card drawn again keeps the ended state', async () => {
    await draw(false);
    await flush();
    await act(async () => { q('stub-modify')!.click(); });
    await flush();
    // the strip drawn again from its state (the window reduced and opened again keeps the strip)
    expect([q('muse-card-stub')!.dataset.status, q('muse-card-stub')!.dataset.ended]).toEqual(['cancelled', 'continued']);
  });
});
