/* « Texto entrant », the host: a tap on a text's alert opens that number's conversation even when the text came in while
   the app was hidden (comms-guide-14, comms-guide-r2-2), and the alert's address is repaired for an owner who takes the
   texts OR the calls (comms-guide-08, comms-guide-r2-6). */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import type { Access } from '../../data/types';
import type { IncomingText } from '../../shared/customers/texts';

const h = vi.hoisted(() => ({ texts: [] as IncomingText[], tap: null as ((phone: string) => void) | null, repaired: [] as string[] }));
// the texts as the server has them: the host's own loading reads them when asked (onCheckTexts), as useIncomingTexts does
vi.mock('./useIncomingTexts', async () => {
  const { useEffect, useState } = await import('preact/hooks');
  const { onCheckTexts } = await import('../../services/bubbles');
  const { nextChats } = await import('../../shared/customers/texts');
  const { chats, setChats, since } = await import('./store');
  return {
    useIncomingTexts: (on: boolean) => {
      const [list, setList] = useState<IncomingText[]>([]);
      useEffect(() => {
        if (!on) return;
        onCheckTexts(() => { const l = [...h.texts]; setList(l); setChats(nextChats(chats.value, l, since(), false)); });
        return () => onCheckTexts(null);
      }, [on]);
      return on ? list : [];
    }
  };
});
vi.mock('./fromAlert', () => ({ openFromAlert: (open: (phone: string) => void) => { h.tap = open; return () => { h.tap = null; }; } }));
vi.mock('./pushRepair', () => ({ repairPushOnce: async (who: string) => { h.repaired.push(who); } }));
vi.mock('../../data/api', () => ({
  conversation: vi.fn(async () => ({ ok: true, status: 'ok', messages: [] })),
  conversationPhone: vi.fn(async () => ({ ok: true, status: 'ok', messages: [] })),
  sendChat: vi.fn(async () => ({ ok: true, status: 'sent' })),
  sendChatPhone: vi.fn(async () => ({ ok: true, status: 'sent' }))
}));
import { TextHost } from './TextHost';
import { chats, setChats } from './store';
import { access } from '../../data/auth';
import { phoneId } from '../../shared/customers/texts';
import { route, parseHash } from '../../platform/router';

const owner = (prefs: Record<string, boolean>, id = 'owner-1') => ({ id, roles: ['owner'], owner: true, prefs, rights: {}, trucks: [] }) as unknown as Access;
const box = document.createElement('div');
document.body.appendChild(box);
const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));
const draw = () => act(() => render(<TextHost />, box));
const q = (id: string) => box.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const chatOf = (phone: string) => chats.value.find((c) => phoneId(c.phone) === phoneId(phone));

beforeEach(() => { h.texts = []; h.tap = null; h.repaired = []; setChats([]); Element.prototype.scrollIntoView = () => undefined; });
afterEach(async () => { await act(() => render(null, box)); access.value = null; });

describe('a tap on a text alert', () => {
  it('the text came in while the app was hidden (no bubble yet): that number opens, and the texts read next keep it open', async () => {
    access.value = owner({ texts: true });
    await draw();
    expect(chats.value).toEqual([]);
    h.texts = [{ id: 't1', phone: '+15145550177', name: 'Lara', body: 'Une place demain ?', at: new Date().toISOString() }];
    await act(() => { h.tap!('+15145550177'); });
    await flush();
    expect(chatOf('+15145550177')?.state).toBe('open');
    expect(chatOf('+15145550177')?.name).toBe('Lara');
    expect(chats.value).toHaveLength(1);
    expect(q('text-window')).not.toBeNull();
    expect(q('text-heads')).toBeNull();
  });
  it('a bubble already there (a round head): it opens, the other window becomes a head', async () => {
    access.value = owner({ texts: true });
    setChats([{ phone: '+15145550188', name: null, state: 'open', seenAt: '2026-11-16T10:00:00Z' }, { phone: '+15145550177', name: 'Lara', state: 'min', seenAt: '2026-11-16T10:00:00Z' }]);
    await draw();
    await act(() => { h.tap!('+15145550177'); });
    await flush();
    expect(chatOf('+15145550177')?.state).toBe('open');
    expect(chatOf('+15145550188')?.state).toBe('min');
  });
});

describe('the alert repaired by itself', () => {
  it('an owner who takes the calls only (texts off): the device address is checked too', async () => {
    access.value = owner({ calls: true }, 'owner-calls');
    await draw();
    expect(h.repaired).toEqual(['owner-calls']);
  });
  it('the texts: checked; neither texts nor calls: nothing', async () => {
    access.value = owner({ texts: true }, 'owner-texts');
    await draw();
    await act(() => render(null, box));
    access.value = owner({}, 'owner-none');
    await draw();
    expect(h.repaired).toEqual(['owner-texts']);
  });
});

describe('ERRATA 90: the booking screen of a Muse card (« Modifier ») — nothing covers « Marc a déjà un rendez-vous … » nor « Réserver »', () => {
  const at = (hash: string) => act(() => { route.value = parseHash(hash); });
  afterEach(() => { route.value = parseHash('#/'); });
  it('the window folds into its head while that screen is on (no peek), and comes back as it was when the person leaves it', async () => {
    access.value = owner({ texts: true });
    h.texts = [{ id: 't9', phone: '+15145550802', name: 'Marc', body: 'Jeudi ?', at: new Date().toISOString() }];
    setChats([{ phone: '+15145550802', name: 'Marc', state: 'open', seenAt: '2026-11-16T10:00:00Z' }]);
    await draw();
    await flush();
    const input = q('text-window-input') as HTMLTextAreaElement;
    await act(() => { input.value = 'Bonjour Marc, jeudi 8 h ?'; input.dispatchEvent(new Event('input', { bubbles: true })); });
    const before = q('text-window');
    expect(before?.classList.contains('is-held')).toBe(false);
    await at('#/book?muse=11111111-1111-4111-8111-111111111111');
    // kept, hidden (the same element: its words, its strip, its scroll), out of reach; a round head for it, at the top right
    expect(q('text-window')).toBe(before);
    expect(q('text-window')!.classList.contains('is-held')).toBe(true);
    expect(q('text-window')!.getAttribute('aria-hidden')).toBe('true');
    expect(q('text-heads')!.classList.contains('is-held')).toBe(true);
    expect(box.querySelectorAll('[data-testid="text-head"]')).toHaveLength(1);
    expect(q('text-peek')).toBeNull();
    expect(chatOf('+15145550802')?.state).toBe('open');
    // back: the window as it was
    await at('#/');
    expect(q('text-window')).toBe(before);
    expect(q('text-window')!.classList.contains('is-held')).toBe(false);
    expect((q('text-window-input') as HTMLTextAreaElement).value).toBe('Bonjour Marc, jeudi 8 h ?');
    expect(q('text-heads')).toBeNull();
  });
  it('a tap on the head opens it anyway on that screen; the app\'s own booking screen (no card) never folds it', async () => {
    access.value = owner({ texts: true });
    setChats([{ phone: '+15145550802', name: 'Marc', state: 'open', seenAt: '2026-11-16T10:00:00Z' }]);
    await at('#/book?muse=11111111-1111-4111-8111-111111111111');
    await draw();
    await flush();
    expect(q('text-window')!.classList.contains('is-held')).toBe(true);
    await act(() => { q('text-head')!.click(); });
    expect(q('text-window')!.classList.contains('is-held')).toBe(false);
    await at('#/book');
    expect(q('text-window')!.classList.contains('is-held')).toBe(false);
  });
});
