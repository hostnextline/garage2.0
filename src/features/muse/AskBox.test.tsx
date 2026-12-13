/* ✨ Muse: the box (contract §3.2, §3.3, §3.5, §17 question 11): Entrée sends on a computer only, the words of a question
   too long, a photo refused, and the dictation: what is heard goes in the box; on a phone it sends by itself 3 s after
   the silence (« Envoi dans 3 s · Annuler »), never on a computer; « Annuler » keeps it. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { access } from '../../data/auth';
import { net } from '../../data/sync';
import type { Access } from '../../data/types';
import { setLang } from '../../lib/i18n';
import { wide } from '../../platform/media';
import type { AskEnd } from './stream';
import { io, draft, pics, restart, turns } from './session';
import { AskBox } from './AskBox';

const box = document.createElement('div');
document.body.appendChild(box);
const q = (id: string) => box.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const wait = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
let asked: string[] = [];

class FakeRec {
  static last: FakeRec | null = null;
  lang = ''; interimResults = false; continuous = false;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  constructor() { FakeRec.last = this; }
  start() { /* listening */ }
  stop() { this.onend?.(); }
  abort() { /* closed */ }
  say(words: string) { this.onresult?.({ results: [[{ transcript: words }]] }); this.onend?.(); }
}
const show = async () => { await act(async () => { render(<AskBox off={false} />, box); }); await wait(); };
const type = async (text: string) => { const el = q('muse-ask') as HTMLTextAreaElement; await act(async () => { el.value = text; el.dispatchEvent(new Event('input', { bubbles: true })); }); };

beforeEach(() => {
  setLang('fr'); asked = []; net.value = { ...net.value, online: true };
  (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition = FakeRec;
  io.stream = (async (b) => { asked.push(b.question); return { kind: 'ended' } as AskEnd; }) as typeof io.stream;
  access.value = { id: 'hassan', roles: ['owner'], owner: true, prefs: {}, rights: {}, trucks: [], lang: 'fr' } as unknown as Access;
  restart(); draft.value = ''; pics.value = [];
});
afterEach(async () => { vi.useRealTimers(); await act(() => render(null, box)); delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition; });

describe('the box', () => {
  it('a computer: Entrée sends, Maj+Entrée does not; a phone: Entrée is a new line', async () => {
    wide.value = true;
    await show();
    await type('Mardi ?');
    await act(async () => { q('muse-ask')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true })); });
    expect(asked).toEqual([]);
    await act(async () => { q('muse-ask')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    await wait();
    expect(asked).toEqual(['Mardi ?']);
    wide.value = false;
    await type('Mercredi ?');
    await act(async () => { q('muse-ask')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    await wait();
    expect(asked).toEqual(['Mardi ?']);
  });
  it('a question too long: its words under the box, « Envoyer » off', async () => {
    await show();
    await type('x'.repeat(4001));
    expect(q('muse-note')?.textContent).toBe('Ta question est trop longue (4000 caractères au plus).');
    expect((q('muse-send') as HTMLButtonElement).disabled).toBe(true);
  });
  it('a photo the phone cannot read: « Ce format de photo n’est pas lu… », nothing added', async () => {
    await show();
    const input = q('muse-photo-input') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [new File(['%PDF'], 'x.pdf', { type: 'application/pdf' })], configurable: true });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    await vi.waitFor(() => expect(q('muse-note')?.textContent).toBe('Ce format de photo n’est pas lu. Prends la photo avec l’appareil photo.'));
    expect(pics.value).toEqual([]);
  });
});

describe('the dictation', () => {
  it('a phone: the words heard go in the box, then « Envoi dans 3 s · Annuler » counts down and sends', async () => {
    wide.value = false;
    await show();
    vi.useFakeTimers();
    await act(async () => { q('muse-mic')!.click(); });
    await act(async () => { FakeRec.last!.say('Ma journée dans quel ordre'); });
    expect((q('muse-ask') as HTMLTextAreaElement).value).toBe('Ma journée dans quel ordre');
    expect(q('muse-countdown')?.textContent).toContain('Envoi dans 3 s');
    await act(async () => { vi.advanceTimersByTime(1000); });
    expect(q('muse-countdown')?.textContent).toContain('Envoi dans 2 s');
    await act(async () => { vi.advanceTimersByTime(2000); });
    await act(async () => { await Promise.resolve(); });
    expect(asked).toEqual(['Ma journée dans quel ordre']);
    expect(q('muse-countdown')).toBeNull();
  });
  it('« Annuler », or a word typed: nothing goes, the words stay in the box', async () => {
    wide.value = false;
    await show();
    vi.useFakeTimers();
    await act(async () => { q('muse-mic')!.click(); });
    await act(async () => { FakeRec.last!.say('Annule pas'); });
    await act(async () => { q('muse-countdown-cancel')!.click(); });
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(asked).toEqual([]);
    expect(draft.value).toBe('Annule pas');
    await act(async () => { q('muse-mic')!.click(); });
    await act(async () => { FakeRec.last!.say('encore'); });
    await type('Annule pas encore, merci');
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(asked).toEqual([]);
    expect(turns.value).toEqual([]);
  });
  it('a computer: never sent by itself (Entrée sends)', async () => {
    wide.value = true;
    await show();
    vi.useFakeTimers();
    await act(async () => { q('muse-mic')!.click(); });
    await act(async () => { FakeRec.last!.say('Bonjour'); });
    expect(q('muse-countdown')).toBeNull();
    await act(async () => { vi.advanceTimersByTime(5000); });
    expect(asked).toEqual([]);
  });
  it('the microphone refused: « Autorise le micro pour cette app… »', async () => {
    await show();
    await act(async () => { q('muse-mic')!.click(); });
    await act(async () => { FakeRec.last!.onerror?.({ error: 'not-allowed' }); FakeRec.last!.onend?.(); });
    expect(q('muse-note')?.textContent).toBe('Autorise le micro pour cette app (Réglages de Safari, ou le cadenas à côté de l’adresse).');
  });
});
