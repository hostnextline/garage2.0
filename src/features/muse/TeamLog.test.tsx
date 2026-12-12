/* ✨ Muse, the owners: « Questions de l'équipe » (contract §9, §21.5): the questions with their answers, the actions with
   what became of them, the autopilot's list (E7), one person at a time, page after page; a late answer for the person
   chosen before is never drawn; no signal is said. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { replaceLocal, clearAll } from '../../data/store';
import { setLang } from '../../lib/i18n';
import { TeamLog, PAGE, type LogQuestion, type LogAction, type readPage } from './TeamLog';

vi.mock('./pilot/PilotLog', () => ({ default: () => <p data-testid="pilot-log">pilot</p> }));

const box = document.createElement('div');
document.body.appendChild(box);
const q = (id: string) => box.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const rows = (id: string) => [...box.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[];
const wait = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const question = (id: string, staff: string, o: Partial<LogQuestion> = {}): LogQuestion => ({ id, staff_id: staff, staff_name: '', actor: 'person', question: `Question ${id}`, answer: `Réponse ${id}`, finish: 'stop', error: null, outcome: null, photos: 0, tools: [], usd: 0, private: false, at: `2026-12-10T1${id.length}:00:00Z`, ...o });
const action = (id: string, o: Partial<LogAction> = {}): LogAction => ({ id, question_id: null, staff_id: 'saleh', staff_name: 'Saleh', actor: 'person', kind: 'move', status: 'done', error: null, tainted: false, private: false, at: '2026-12-10T15:00:00Z', decided_at: null, steps: [],
  card: { type: 'action', title: 'Déplacer Kevin à demain' } as never, ...o });
let asked: [string, string, string | undefined][] = [];
let answer: (action: string, who: string, before?: string) => Promise<unknown> = async () => ({ ok: true, rows: [] });
const read = ((action: 'log' | 'actions', who: string, before?: string) => { asked.push([action, who, before]); return answer(action, who, before); }) as typeof readPage;
const show = async () => { await act(async () => { render(<TeamLog read={read} />, box); }); await wait(); };

beforeEach(() => {
  setLang('fr'); asked = [];
  replaceLocal('staff', [{ id: 'saleh', full_name: 'Saleh Ismail', short_name: 'Saleh', roles: ['mechanic'], active: true } as never, { id: 'hassan', full_name: 'Hassan Ismail', short_name: 'Hassan', roles: ['owner'], active: true } as never]);
});
afterEach(async () => { await act(() => render(null, box)); clearAll(); });

describe('« Questions de l’équipe »', () => {
  it('the questions, newest first, who and when; a tap opens the whole answer; the drafts of a text say so', async () => {
    answer = async () => ({ ok: true, rows: [question('a', 'saleh'), question('b', 'hassan', { actor: 'draft', finish: 'cut' })] });
    await show();
    const r = rows('muse-log-row');
    expect(r).toHaveLength(2);
    expect(r[0].textContent).toContain('Saleh');
    expect(r[0].textContent).toContain('Question a');
    expect(r[1].textContent).toContain('réponse préparée à un texto');
    expect(r[1].textContent).toContain('Réponse coupée');
    await act(async () => { r[0].click(); });
    expect(r[0].getAttribute('aria-expanded')).toBe('true');
  });
  it('an answer’s markdown is drawn, never printed (review-app F10)', async () => {
    answer = async () => ({ ok: true, rows: [question('a', 'saleh', { answer: 'J’ai ouvert **demain** :\n- Jean, `P0420`\n## Fin' })] });
    await show();
    const a = rows('muse-log-row')[0].querySelector('.muse-log-a') as HTMLElement;
    // ERRATA 89: the screen's typography (a no-break space before « : »)
    expect(a.textContent).toBe('J’ai ouvert demain\u00a0:• Jean, P0420Fin');
    expect(a.querySelector('strong')!.textContent).toBe('demain');
  });
  it('one person: asked again for that person only; a late answer for « Tout le monde » is never drawn', async () => {
    let late!: (v: unknown) => void;
    answer = (_a, who) => (who ? Promise.resolve({ ok: true, rows: [question('s', 'saleh')] }) : new Promise((r) => { late = r; }));
    await show();
    const who = q('muse-team-who') as HTMLSelectElement;
    await act(async () => { who.value = 'saleh'; who.dispatchEvent(new Event('change', { bubbles: true })); });
    await wait();
    expect(asked.map((a) => a[1])).toEqual(['', 'saleh']);
    await act(async () => { late({ ok: true, rows: [question('x', 'hassan')] }); });
    await wait();
    expect(rows('muse-log-row').map((r) => r.textContent)).toEqual([expect.stringContaining('Question s')]);
  });
  it('a full page: « Voir plus » asks the next one, before the last row', async () => {
    answer = async (_a, _w, before) => ({ ok: true, rows: before ? [question('z', 'saleh')] : Array.from({ length: PAGE }, (_, i) => question(`p${i}`, 'saleh', { at: `2026-12-10T10:00:${String(i % 60).padStart(2, '0')}Z` })) });
    await show();
    expect(rows('muse-log-row')).toHaveLength(PAGE);
    const more = [...box.querySelectorAll('button')].find((b) => b.textContent === 'Voir plus')!;
    await act(async () => { more.click(); });
    await wait();
    expect(asked.at(-1)?.[2]).toBe(`2026-12-10T10:00:${String((PAGE - 1) % 60).padStart(2, '0')}Z`);
    expect(rows('muse-log-row')).toHaveLength(PAGE + 1);
  });
  it('no signal: said, with « Réessayer »', async () => {
    answer = async () => ({ ok: false, error: 'Pas de réseau.' });
    await show();
    expect(box.textContent).toContain('Pas de réseau.');
    answer = async () => ({ ok: true, rows: [question('a', 'saleh')] });
    const again = [...box.querySelectorAll('button')].find((b) => b.textContent === 'Réessayer')!;
    await act(async () => { again.click(); });
    await wait();
    expect(rows('muse-log-row')).toHaveLength(1);
  });
  it('« Actions »: what was proposed and what became of it; « Pilote automatique »: E7’s list', async () => {
    answer = async (a) => ({ ok: true, rows: a === 'actions' ? [action('m1'), action('m2', { kind: 'booking', status: 'refused', error: 'block_full', tainted: true })] : [] });
    await show();
    await act(async () => { [...box.querySelectorAll('[role="tab"]')].find((b) => b.textContent === 'Actions')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    await wait();
    const r = rows('muse-action-row');
    expect(r[0].textContent).toContain('Déplacement');
    expect(r[0].textContent).toContain('Fait');
    expect(r[0].textContent, 'the card’s own title, the server’s words').toContain('Déplacer Kevin à demain');
    expect(r[1].textContent).toContain('Réservation');
    expect(r[1].textContent).toContain('Refusé');
    expect(r[1].textContent).toContain('Proposé après lecture');
    await act(async () => { [...box.querySelectorAll('[role="tab"]')].find((b) => b.textContent === 'Pilote automatique')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(q('pilot-log')).not.toBeNull();
    expect(q('muse-team-who')).toBeNull();
  });
});
