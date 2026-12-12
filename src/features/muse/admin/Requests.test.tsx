/* « Demandes de changement » (contract §22.4), the admin's screen: the list as the server answers it (status, his words,
   Muse's summary, the developer's note), his notes saved through `{action:'request_note'}`, a refusal said with its words
   and « Réessayer ». The server's half is tests/api/muse-admin.test.mjs. Owner: E2. */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { talkStamp } from '../../../lib/dates';
import { lang } from '../../../lib/i18n';

const sent: Record<string, unknown>[] = [];
let answer: (body: Record<string, unknown>) => Record<string, unknown> = () => ({ ok: true, requests: [] });
vi.mock('../../../data/auth', async (orig) => {
  const real = await orig<typeof import('../../../data/auth')>();
  return { ...real, callFn: async (_name: string, body: Record<string, unknown>) => { sent.push(body); return answer(body); } };
});
import Requests from './Requests';

const box = document.createElement('div');
document.body.appendChild(box);
const q = (id: string) => box.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const wait = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const show = async () => { await act(async () => { render(null, box); render(<Requests />, box); }); await wait(); };
const type = async (el: HTMLTextAreaElement, v: string) => { await act(async () => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }); await wait(); };

const ONE = {
  id: 'r1', title: 'Bouton Réserver vert', status: 'en_cours', words: 'Le bouton Réserver devrait être vert.\n\nPlus foncé.', summary: 'Mettre le bouton en vert.',
  screen: '/book', owner_notes: null, dev_notes: 'Je m’y mets.', created_at: '2026-12-10T15:00:00Z', updated_at: '2026-12-10T15:00:00Z', done_at: null, shots: 1
};

beforeEach(() => { sent.length = 0; lang.value = 'fr'; answer = () => ({ ok: true, requests: [] }); });

describe('« Demandes de changement »', () => {
  it('asks the list once and says there is none yet, and how to make one', async () => {
    await show();
    expect(sent).toEqual([{ action: 'requests' }]);
    expect(box.textContent).toContain('Aucune demande pour l’instant.');
    expect(box.textContent).toContain('«\u00a0Demande de changement\u00a0: …\u00a0»');
  });
  it('a request: its status in words, when and where, his words, Muse\'s summary, the developer\'s note', async () => {
    answer = () => ({ ok: true, requests: [ONE] });
    await show();
    const item = q('muse-request-r1')!;
    expect(q('muse-request-status')!.textContent).toBe('En cours');
    expect(item.textContent).toContain('Bouton Réserver vert');
    // dated like the texts (ERRATA 76): this year without the year, with its time
    expect(item.textContent!.replace(/[\u00a0\u202f]/g, ' ')).toContain(`Envoyée le ${talkStamp(ONE.created_at).replace(/\u00a0/g, ' ')}`);
    expect(item.textContent).not.toMatch(/\b2026\b/);
    // ERRATA 57 e: the screen's name, never its address
    expect(item.textContent!.replace(/[\u00a0\u202f]/g, ' ')).toContain('Écran : Réserver');  // no-break spaces (ERRATA 70)
    expect(item.textContent).not.toContain('/book');
    expect(item.textContent).toContain('1 capture d’écran');
    expect(item.textContent).toContain('Plus foncé.');
    expect(item.textContent).toContain('Mettre le bouton en vert.');
    expect(item.textContent).toContain('Je m’y mets.');
  });
  it('his notes: « Enregistrer mes notes » only once they changed; the server\'s row comes back', async () => {
    answer = (b) => (b.action === 'requests' ? { ok: true, requests: [ONE] } : { ok: true, request: { ...ONE, owner_notes: String(b.notes) } });
    await show();
    expect(q('muse-request-save')).toBeNull();
    await type(q('muse-request-notes') as HTMLTextAreaElement, 'Comme le bouton Payer');
    await act(async () => { q('muse-request-save')!.click(); });
    await wait();
    expect(sent[1]).toEqual({ action: 'request_note', id: 'r1', notes: 'Comme le bouton Payer' });
    expect(q('muse-request-save')).toBeNull();
    expect((q('muse-request-notes') as HTMLTextAreaElement).value).toBe('Comme le bouton Payer');
  });
  it('a refusal (another owner): its words and « Réessayer »', async () => {
    answer = () => ({ ok: false, code: 'not_admin', error: 'Seul le compte de Hassan voit les demandes de changement.' });
    await show();
    expect(q('muse-requests-failed')!.textContent).toContain('Seul le compte de Hassan');
    answer = () => ({ ok: true, requests: [ONE] });
    await act(async () => { (q('muse-requests-failed')!.querySelector('button') as HTMLButtonElement).click(); });
    await wait();
    expect(q('muse-request-r1')).not.toBeNull();
  });
});
