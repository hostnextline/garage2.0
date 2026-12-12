/* ✨ Muse: the panel (contract §3.2, §3.3, §3.5, §12.3, §15.1): every state of §3.5 in the person's words (the team's and
   the owner's), the status line, the first screen by role with the privacy lines, the menu by right, the banners, and
   « Arrêter » that sends the server's flag before it stops reading. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { access } from '../../data/auth';
import { net } from '../../data/sync';
import { replaceLocal, clearAll } from '../../data/store';
import type { Access } from '../../data/types';
import { lang, setLang, t } from '../../lib/i18n';
import { ContextMenuHost } from '../../ui/ContextMenu';
import type { AskEnd, Event } from './stream';
import { io, turns, restart, live } from './session';
import { faultWords, endOf, statusWords, SLOW_MS, LONG_MS } from './Thread';
import { MusePanel, starterKeys } from './MusePanel';

vi.mock('./admin/Requests', () => ({ default: () => <p data-testid="requests-list">requests</p> }));
vi.mock('./pilot/PilotLog', () => ({ default: () => <p data-testid="pilot-log">pilot</p> }));

const box = document.createElement('div');
document.body.appendChild(box);
const q = (id: string) => box.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const all = (id: string) => [...box.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[];
const wait = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const person = (id: string, roles: string[], rights: string[] = []): Access => ({ id, full_name: id, short_name: id, email: null, phone: null, roles, owner: roles.includes('owner'), lang: 'fr', prefs: {}, color: null,
  rights: Object.fromEntries(rights.map((r) => [r, true])), trucks: [] } as unknown as Access);
const seed = (muse: Record<string, unknown>) => replaceLocal('settings', [{ id: '1', muse } as never]);
const show = async () => { await act(async () => { render(null, box); render(<><MusePanel docked onClose={() => undefined} /><ContextMenuHost /></>, box); }); await wait(); };
const owner = { owner: true, budget: 100, now: Date.parse('2026-12-10T19:00:00Z') };   // 14 h in Montréal
const team = { owner: false, now: owner.now };

beforeEach(() => {
  setLang('fr'); net.value = { ...net.value, online: true };
  io.call = (async () => ({ ok: true, turns: [] })) as typeof io.call;
  seed({ on: true, roles: { office: true, mechanic: true, treasurer: true }, admin_staff: 'hassan', budget_usd: 100 });
  access.value = person('hassan', ['owner']);
  restart();
});
afterEach(async () => { await act(() => render(null, box)); clearAll(); setLang('fr'); });

describe('§3.5: every state in the person’s words', () => {
  it('the key refused, Meta’s billing, our budget: the team is told plainly, the owner what to fix', () => {
    expect(faultWords({ code: 'muse_key', error: '' }, team)).toBe('Muse n’est pas branché correctement. Le propriétaire est averti.');
    expect(faultWords({ code: 'muse_key', error: '' }, owner)).toBe('Meta refuse la clé de Muse\u00a0: remets la clé MUSE_KEY dans Supabase (Edge Functions → Secrets).');
    expect(faultWords({ code: 'muse_billing', error: '' }, team)).toBe('Muse est en pause (compte Meta).');
    expect(faultWords({ code: 'muse_billing', error: '' }, owner)).toBe('Le compte Meta n’a plus de crédit\u00a0: ajoute du crédit sur dev.meta.ai.');
    expect(faultWords({ code: 'muse_budget', error: '' }, team)).toBe('Muse a atteint son budget du mois. Il revient le 1er.');
    expect(faultWords({ code: 'muse_budget', error: '' }, owner)).toBe('Budget du mois atteint (100\u00a0$ US). Tu peux le monter dans Réglages → Muse.');
    expect(faultWords({ code: 'muse_off', error: '' }, owner)).toBe('Muse est éteint pour l’équipe (Réglages → Muse).');
  });
  it('busy: a few seconds (Meta, a lease) / this person’s hour (« vers 15 h ») / the garage’s hour; the other device', () => {
    expect(faultWords({ code: 'busy', error: '', retry_after: 12 }, team)).toBe('Muse est occupé. Réessaie dans 12 s.');
    expect(faultWords({ code: 'busy', error: '', retry_after: 3600 }, team)).toBe('Tu as posé beaucoup de questions cette heure-ci. Réessaie vers 15 h.');
    expect(faultWords({ code: 'busy', error: '' }, team)).toBe('Muse a reçu beaucoup de questions cette heure-ci. Réessaie un peu plus tard.');
    expect(faultWords({ code: 'busy_other', error: '' }, team)).toBe('Une autre question est en cours sur ton autre appareil.');
  });
  it('photos, filter, server (with its reference), input', () => {
    expect(faultWords({ code: 'photo_too_big', error: '' }, team)).toBe('Cette photo est trop lourde, même réduite. Essaie une autre photo.');
    expect(faultWords({ code: 'photo_type', error: '' }, team)).toBe('Ce format de photo n’est pas lu. Prends la photo avec l’appareil photo.');
    expect(faultWords({ code: 'photos_many', error: '' }, team)).toBe('3 photos au plus par question.');
    expect(faultWords({ code: 'photo_refused', error: '' }, team)).toBe('Meta a refusé cette photo.');
    expect(faultWords({ code: 'server', error: 'HTTP 502', ref: 'a1b2c3' }, team)).toBe('Muse a un problème. Réessaie dans un instant. (code a1b2c3)');
    expect(faultWords({ code: 'server', error: 'HTTP 502' }, team)).toBe('Muse a un problème. Réessaie dans un instant.');
    expect(faultWords({ code: 'empty', error: '' }, team)).toBe('Écris ta question.');
    expect(faultWords({ code: 'too_long', error: '' }, team)).toBe('Ta question est trop longue (4000 caractères au plus).');
    expect(faultWords({ code: 'not_admin', error: '' }, team)).toBe('Seul le compte de Hassan change les réglages avec Muse. Ouvre Réglages.');
    expect(faultWords({ code: 'timeout', error: '' }, team)).toBe('Réponse coupée\u00a0: c’était trop long. Pose une question plus précise.');
  });
  it('in English, the English words (never the server’s French sentence)', () => {
    setLang('en');
    expect(faultWords({ code: 'muse_down', error: 'Muse ne répond pas.' }, team)).toBe('Muse isn’t answering. Try again in a moment.');
    expect(faultWords({ code: 'busy', error: 'Muse est occupé.', retry_after: 5 }, team)).toBe('Muse is busy. Try again in 5 s.');
    expect(faultWords({ code: 'muse_key', error: '' }, owner)).toMatch(/^Meta refuses Muse’s key/);
  });
  it('how an answer ended: stopped, cut by the network (« Réessayer »), too long, Meta’s filter, a refusal', () => {
    const turn = (o: Record<string, unknown>) => ({ key: 'k', qid: 'q', question: 'x', photos: [], photoCount: 0, answer: 'Début', cards: [], state: 'done', finish: 'stop', fault: null, at: 0, ...o }) as never;
    expect(endOf(turn({ state: 'stopped', finish: 'stopped' }), team)).toEqual({ words: '(arrêté)', retry: false });
    expect(endOf(turn({ state: 'lost', finish: null }), team)).toEqual({ words: 'Réponse coupée (réseau).', retry: true });
    expect(endOf(turn({ finish: 'cut' }), team)).toEqual({ words: 'Réponse coupée\u00a0: c’était trop long. Pose une question plus précise.', retry: false });
    expect(endOf(turn({ finish: 'filter' }), team)).toEqual({ words: 'Muse ne peut pas répondre à ça.', retry: false });
    expect(endOf(turn({ state: 'refused', fault: { code: 'muse_down', error: '' } }), team)).toEqual({ words: 'Muse ne répond pas. Réessaie dans un instant.', retry: true });
    expect(endOf(turn({ state: 'refused', fault: { code: 'muse_budget', error: '' } }), team).retry).toBe(false);
    expect(endOf(turn({}), team)).toEqual({ words: null, retry: false });
  });
  it('the status line: « Je réfléchis… », the tool’s words, 8 s « Je cherche encore… », 60 s « C’est long. Tu peux arrêter. »', () => {
    const asked = 1_000_000;
    expect(statusWords(asked + 500, { at: asked, answer: '' }, { words: null, heard: asked })).toBe('Je réfléchis…');
    expect(statusWords(asked + 900, { at: asked, answer: '' }, { words: 'Je regarde l’agenda de mardi…', heard: asked + 800 })).toBe('Je regarde l’agenda de mardi…');
    expect(statusWords(asked + 2000, { at: asked, answer: 'Mardi' }, { words: null, heard: asked + 1900 })).toBeNull();
    expect(statusWords(asked + SLOW_MS + 1, { at: asked, answer: 'Mardi' }, { words: null, heard: asked })).toBe('Je cherche encore…');
    expect(statusWords(asked + LONG_MS, { at: asked, answer: 'Mardi' }, { words: null, heard: asked + LONG_MS })).toBe('C’est long. Tu peux arrêter.');
  });
});

describe('the first screen (§3.2, §12.3)', () => {
  it('three questions by what the person does', () => {
    expect(starterKeys({ ownerOrOffice: true, treasurer: false }).map((k) => t(k))).toEqual(['Qu’est-ce qui est important aujourd’hui\u202f?', 'Trouve-moi une place jeudi pour un changement d’huile à Laval', 'Qui me doit de l’argent\u202f?']);
    expect(starterKeys({ ownerOrOffice: false, treasurer: false }).map((k) => t(k))).toEqual(['Ma journée\u00a0: dans quel ordre\u202f?', 'Check engine P0420 sur une Civic 2012\u00a0: par où commencer\u202f?', 'Quel est le prochain arrêt\u202f?']);
    expect(starterKeys({ ownerOrOffice: false, treasurer: true }).map((k) => t(k))).toEqual(['Les factures pas payées', 'Les dépenses de ce mois', 'La TPS et la TVQ à remettre']);
  });
  it('the owner: the lead, the owner’s questions, the privacy line (not « ta conversation est privée »)', async () => {
    await show();
    expect(q('muse-empty')?.textContent).toContain('Demande-moi n’importe quoi sur le garage');
    expect(all('muse-starter').map((b) => b.textContent)).toEqual(starterKeys({ ownerOrOffice: true, treasurer: false }).map((k) => t(k)));
    expect(q('muse-privacy')?.textContent).toBe('Muse ne voit pas les numéros de téléphone ni les adresses des clients. Les photos ne sont pas gardées.');
    expect(q('muse-private')).toBeNull();
  });
  it('a mechanic: his questions, and he is told the owner can read his questions', async () => {
    access.value = person('saleh', ['mechanic'], ['agenda']);
    await show();
    expect(all('muse-starter')[0].textContent).toBe('Ma journée\u00a0: dans quel ordre\u202f?');
    expect(q('muse-private')?.textContent).toMatch(/^Ta conversation est privée/);
  });
  it('no network: the banner, « Envoyer » off; Muse off for the team: the owner is told where to switch it on', async () => {
    net.value = { ...net.value, online: false };
    seed({ on: false });
    await show();
    expect(q('muse-offline')?.textContent).toContain('Pas de réseau\u00a0: Muse répond seulement en ligne.');
    expect(q('muse-off')?.textContent).toContain('Muse est éteint pour l’équipe (Réglages → Muse).');
    expect((q('muse-send') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('the menu ⋯ by right (§3.2, §22.4)', () => {
  const menuLabels = async () => { await act(async () => { q('muse-more')!.click(); }); await wait(); return [...document.querySelectorAll('[role="menuitem"], .agenda-menu button')].map((b) => b.textContent?.trim()); };
  it('Hassan’s account: « Questions de l’équipe » and « Demandes de changement »; each opens in the panel', async () => {
    await show();
    const labels = await menuLabels();
    expect(labels).toContain('Questions de l’équipe');
    expect(labels).toContain('Demandes de changement');
    expect(labels).toContain('Lire les réponses à voix haute');
    expect(labels).toContain('Fermer Muse');
    await act(async () => { (document.querySelector('[data-testid="muse-menu-requests"]') as HTMLElement).click(); });
    await wait();
    expect(q('requests-list')).not.toBeNull();
    // ERRATA 89: the panel's title on one line — a shorter title than the menu's words
    expect(box.querySelector('.muse-title')!.textContent).toBe('Mes demandes');
    await act(async () => { q('muse-back')!.click(); });
    await act(async () => { q('muse-more')!.click(); });
    await act(async () => { (document.querySelector('[data-testid="muse-menu-team"]') as HTMLElement).click(); });
    await wait();
    expect(q('muse-team')).not.toBeNull();
  });
  it('another owner: the team’s questions, no change requests; a mechanic: neither', async () => {
    access.value = person('ibrahim', ['owner', 'treasurer']);
    await show();
    let labels = await menuLabels();
    expect(labels).toContain('Questions de l’équipe');
    expect(labels).not.toContain('Demandes de changement');
    await act(async () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    access.value = person('saleh', ['mechanic'], ['agenda']);
    await show();
    labels = await menuLabels();
    expect(labels).not.toContain('Questions de l’équipe');
    expect(labels).not.toContain('Demandes de changement');
  });
});

describe('« Arrêter » in the panel (§5.3.6)', () => {
  it('« Envoyer » becomes « Arrêter »; a tap sends {action:"stop", qid} BEFORE the stream is aborted; « (arrêté) » under the words', async () => {
    const order: string[] = [];
    let emit!: (e: Event) => void;
    io.stream = (_b, on, signal) => new Promise<AskEnd>((end) => { emit = on; signal.addEventListener('abort', () => { order.push('abort'); end({ kind: 'stopped' }); }); });
    io.call = (async (b: Record<string, unknown>) => { order.push(`call:${b.action}:${b.qid ?? ''}`); return { ok: true, turns: [] }; }) as typeof io.call;
    await show();
    order.length = 0;
    const ask = q('muse-ask') as HTMLTextAreaElement;
    await act(async () => { ask.value = 'Ma journée ?'; ask.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => { q('muse-send')!.click(); });
    await act(async () => { emit({ event: 'start', data: { qid: 'q7', session: 's' } }); emit({ event: 'delta', data: { text: 'Commence par **Sophie**' } }); });
    expect(q('muse-stop')?.textContent).toBe('Arrêter');
    expect(q('muse-answer')?.querySelector('strong')?.textContent).toBe('Sophie');
    await act(async () => { q('muse-stop')!.click(); });
    await wait(); await wait();
    expect(order).toEqual(['call:stop:q7', 'abort']);
    expect(q('muse-end')?.textContent).toBe('(arrêté)');
    expect(q('muse-send')?.textContent).toBe('Envoyer');
    expect(turns.value[0].answer).toBe('Commence par **Sophie**');
    expect(live.value).toBeNull();
    expect(lang.value).toBe('fr');
  });
});
