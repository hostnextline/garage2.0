/* ✨ Muse: the round button and where the panel sits (contract §3.1–§3.3, errata 5): who sees it, the red number and the
   dot, a computer's docked panel from 1 280 px (`muse-docked` on <html>, Échap closes), a sheet OVER the page under 1 280 px
   (errata 14: one tap folds it, nothing moves under it), a phone's sheet that folds when a screen opens; « Muse a ouvert :
   … · Revenir à Muse » in the page's own flow (the shell's banners), never over the screen. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { access, viewAs } from '../../data/auth';
import { replaceLocal, clearAll } from '../../data/store';
import type { Access } from '../../data/types';
import type { Card } from '../../shared/muse/cardTypes';
import { setLang } from '../../lib/i18n';
import { wide, dockWide, dockRoom } from '../../platform/media';
import { navigate } from '../../platform/router';
import { museOpen, setMuseOpen, foldMuse } from '../../services/bubbles';
import { io, turns, unseen, opened, restart, turnOf } from './session';
import { MuseHost } from './host';
import { MuseBack } from './MuseBack';

vi.mock('./MusePanel', () => ({ MusePanel: (p: { docked: boolean; onClose: () => void }) => <section data-testid="muse-panel" data-docked={String(p.docked)}><button type="button" onClick={p.onClose}>x</button></section> }));

const box = document.createElement('div');
document.body.appendChild(box);
const q = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const wait = () => act(() => new Promise<void>((r) => setTimeout(r, 20)));
const html = () => document.documentElement.classList;
const person = (id: string, roles: string[]): Access => ({ id, full_name: id, short_name: id, email: null, phone: null, roles, owner: roles.includes('owner'), lang: 'fr', prefs: {}, color: null, rights: { agenda: true }, trucks: [] } as unknown as Access);
const seed = (muse: Record<string, unknown>) => replaceLocal('settings', [{ id: '1', muse } as never]);
/** as the shell has them: the banners in the page's flow (ShellBanners mounts MuseBack), the host beside */
const show = async () => { await act(async () => { render(<><main id="main"><div class="shell-banners"><MuseBack /></div><p>la page</p></main><MuseHost /></>, box); }); await wait(); };
/** the banner sits in the page's flow, never in a layer over it */
const inFlow = () => !!q('muse-opened')?.closest('.shell-banners');

beforeEach(() => {
  setLang('fr');
  io.call = (async () => ({ ok: true, turns: [] })) as typeof io.call;
  seed({ on: true, roles: { office: true, mechanic: false, treasurer: true } });
  access.value = person('hassan', ['owner']);
  viewAs.value = null;
  restart();
  setMuseOpen(false);
  wide.value = true;
  dockWide.value = true;
  dockRoom.value = false;
});
afterEach(async () => { await act(() => render(null, box)); clearAll(); viewAs.value = null; setMuseOpen(false); });

describe('who sees ✨', () => {
  it('the owner: the button « Ouvrir Muse, ton assistant »; never while « Voir l’app comme… »', async () => {
    await show();
    expect(q('muse-bubble')?.getAttribute('aria-label')).toBe('Ouvrir Muse, ton assistant');
    expect(html().contains('has-muse')).toBe(true);
    await act(async () => { viewAs.value = person('saleh', ['mechanic']); });
    expect(q('muse-bubble')).toBeNull();
    expect(html().contains('has-muse')).toBe(false);
  });
  it('a role whose switch is off has no button; the owner keeps it while Muse is off for the team', async () => {
    access.value = person('saleh', ['mechanic']);
    await show();
    expect(q('muse-bubble')).toBeNull();
    access.value = person('nadia', ['office']);
    await wait();
    expect(q('muse-bubble')).not.toBeNull();
    access.value = person('hassan', ['owner']);
    seed({ on: false });
    await wait();
    expect(q('muse-bubble')).not.toBeNull();
    access.value = person('nadia', ['office']);
    await wait();
    expect(q('muse-bubble')).toBeNull();
  });
  it('a red number when a card waits; the dot when an answer finished while closed', async () => {
    await show();
    await act(async () => {
      turns.value = [turnOf({ qid: 'q', question: 'x', photos: 0, answer: 'a', finish: 'stop', error: null, at: new Date().toISOString(),
        cards: [{ type: 'action', id: 'p1', kind: 'move', status: 'proposed', expires_at: new Date(Date.now() + 60000).toISOString() } as unknown as Card] })];
    });
    expect(q('muse-count')?.textContent).toBe('1');
    expect(q('muse-bubble')?.getAttribute('aria-label')).toBe('Ouvrir Muse, ton assistant, 1 carte attend ta confirmation');
    await act(async () => { turns.value = []; unseen.value = true; });
    expect(q('muse-dot')).not.toBeNull();
  });
});

describe('a computer: the panel docked, the screen beside it', () => {
  it('open: docked, <html> says muse-docked, the button gives way; Échap closes', async () => {
    await show();
    await act(async () => { q('muse-bubble')!.click(); });
    await wait();
    expect(museOpen.value).toBe(true);
    expect(q('muse-panel')?.dataset.docked).toBe('true');
    expect(html().contains('muse-docked')).toBe(true);
    expect(q('muse-bubble')).toBeNull();
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    await wait();
    expect(museOpen.value).toBe(false);
    expect(html().contains('muse-docked')).toBe(false);
  });
});

describe('a computer narrower than 1 680 px (fix2 B, §3.3): a screen Muse opens, or a card\'s « Modifier », folds the panel with the banner', () => {
  it('Muse opens a screen: the panel folds into ✨, « Muse a ouvert : mardi 15 décembre · Revenir à Muse »; « Revenir à Muse » docks it again', async () => {
    await show();
    await act(async () => { q('muse-bubble')!.click(); });
    await wait();
    expect(html().contains('muse-docked')).toBe(true);
    expect(html().contains('muse-push')).toBe(false);
    await act(async () => { opened.value = { words: 'mardi 15 décembre', path: '/agenda/2026-12-15' }; navigate('/agenda/2026-12-15?view=day'); });
    await wait(); await wait();
    expect(museOpen.value).toBe(false);
    expect(html().contains('muse-docked')).toBe(false);
    expect(q('muse-opened')?.textContent).toContain('Muse a ouvert\u00a0: mardi 15 décembre');
    expect(inFlow()).toBe(true);
    expect(q('muse-bubble')).not.toBeNull();
    await act(async () => { q('muse-reopen')!.click(); });
    await wait();
    expect(museOpen.value).toBe(true);
    expect(q('muse-panel')?.dataset.docked).toBe('true');
    expect(q('muse-opened')).toBeNull();
  });
  it('a card\'s « Modifier » (foldMuse): folded, the banner without words of Muse\'s (« Revenir à Muse »)', async () => {
    await show();
    await act(async () => { q('muse-bubble')!.click(); });
    await wait();
    await act(async () => { foldMuse(null); navigate('/book?customer=c-julie'); });
    await wait(); await wait();
    expect(museOpen.value).toBe(false);
    expect(q('muse-opened')?.textContent).toContain('Revenir à Muse');
  });
  it('1 680 px and more: the screen keeps its whole layout beside the panel (muse-push); a screen Muse opens leaves it open', async () => {
    dockRoom.value = true;
    await show();
    await act(async () => { q('muse-bubble')!.click(); });
    await wait();
    expect(html().contains('muse-push')).toBe(true);
    await act(async () => { opened.value = { words: 'mardi 15 décembre', path: '/agenda/2026-12-15' }; navigate('/agenda/2026-12-15?view=day'); });
    await wait(); await wait();
    expect(museOpen.value).toBe(true);
    expect(q('muse-opened')).toBeNull();
  });
});

describe('under 1 280 px of window (errata 14): the panel opens OVER the page as a sheet, nothing moves under it', () => {
  it('open: <html> says muse-over (never muse-docked: the page keeps its width), a scrim over the page; one tap on it folds the panel', async () => {
    dockWide.value = false;
    await show();
    await act(async () => { q('muse-bubble')!.click(); });
    await wait();
    expect(museOpen.value).toBe(true);
    expect(html().contains('muse-over')).toBe(true);
    expect(html().contains('muse-docked')).toBe(false);
    expect(html().contains('muse-sheet')).toBe(false);
    expect(q('muse-panel')?.dataset.docked).toBe('true');
    await act(async () => { q('muse-scrim')!.click(); });
    await wait();
    expect(museOpen.value).toBe(false);
    expect(html().contains('muse-over')).toBe(false);
    expect(q('muse-scrim')).toBeNull();
  });
  it('Muse opens a screen: the sheet folds, « Muse a ouvert : … » in the page\'s flow; a later screen of the person\'s own takes it away', async () => {
    dockWide.value = false;
    await show();
    await act(async () => { q('muse-bubble')!.click(); });
    await wait();
    await act(async () => { opened.value = { words: 'mardi 15 décembre', path: '/agenda/2026-12-15' }; navigate('/agenda/2026-12-15?view=day'); });
    await wait(); await wait();
    expect(museOpen.value).toBe(false);
    expect(html().contains('muse-over')).toBe(false);
    expect(q('muse-opened')?.textContent).toContain('Muse a ouvert\u00a0: mardi 15 décembre');
    expect(inFlow()).toBe(true);
    await act(async () => { await new Promise((r) => setTimeout(r, 1600)); navigate('/customers'); });
    await wait();
    expect(q('muse-opened')).toBeNull();
  });
  it('from 1 280 px it docks again (the window made wider while open)', async () => {
    dockWide.value = false;
    await show();
    await act(async () => { q('muse-bubble')!.click(); });
    await wait();
    expect(html().contains('muse-over')).toBe(true);
    await act(async () => { dockWide.value = true; });
    await wait();
    expect(html().contains('muse-over')).toBe(false);
    expect(html().contains('muse-docked')).toBe(true);
    expect(q('muse-scrim')).toBeNull();
  });
});

describe('a phone: the full-screen sheet', () => {
  it('open: the sheet (muse-sheet); Muse opens a screen: the sheet folds, « Muse a ouvert : … · Revenir à Muse »', async () => {
    wide.value = false;
    await show();
    await act(async () => { q('muse-bubble')!.click(); });
    await wait();
    expect(q('muse-panel')?.dataset.docked).toBe('false');
    expect(html().contains('muse-sheet')).toBe(true);
    await act(async () => { opened.value = { words: 'mardi 15 décembre', path: '/agenda/2026-12-15' }; navigate('/agenda/2026-12-15?view=day'); });
    await wait(); await wait();
    expect(museOpen.value).toBe(false);
    expect(html().contains('muse-sheet')).toBe(false);
    expect(q('muse-opened')?.textContent).toContain('Muse a ouvert\u00a0: mardi 15 décembre');
    expect(inFlow()).toBe(true);
    await act(async () => { q('muse-reopen')!.click(); });
    await wait();
    expect(museOpen.value).toBe(true);
    expect(q('muse-opened')).toBeNull();
  });
});
