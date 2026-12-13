/* Réglages → « Muse » (contract §13, §8.6, §21.2, errata 2): the owner's switches and budget written as every section
   writes (the `muse` column, the rest of it kept), the month's spending from the function, the pilot's block for
   Hassan's account only, nothing on a server of before Part 31. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';

const calls = vi.hoisted(() => ({ saved: [] as [string, unknown][], usage: vi.fn() }));
vi.mock('../../data/api', async (orig) => ({ ...(await orig<typeof import('../../data/api')>()), saveSettings: async (part: string, value: unknown) => { calls.saved.push([part, value]); } }));
vi.mock('../../shared/muse/api', async (orig) => ({ ...(await orig<typeof import('../../shared/muse/api')>()), museUsage: calls.usage }));
// the pilot's block: a button that changes its wait (the real one is tested in features/muse/pilot/pilot.test.tsx)
vi.mock('../../shared/muse/chat/PilotSettings', async (orig) => ({
  ...(await orig<typeof import('../../shared/muse/chat/PilotSettings')>()),
  default: (p: { value: { wait_s: number }; onValue: (a: unknown) => void }) => (
    <button data-testid="pilot-settings" onClick={() => p.onValue({ ...p.value, wait_s: 30 })}>{`attendre ${p.value.wait_s} s`}</button>
  )
}));
vi.mock('../../shared/app/UpdatePanel', () => ({ UpdatePanel: () => null }));

import SettingsScreen from './SettingsScreen';
import { MuseSection, museSaved, museValue, budgetOf, MUSE_DEFAULTS } from './MuseSection';
import { drafts } from './SectionFrame';
import { replaceLocal, clearAll } from '../../data/store';
import { access } from '../../data/auth';
import { net } from '../../data/sync';
import { wide } from '../../platform/media';
import { lang } from '../../lib/i18n';
import type { Access, MuseSettings } from '../../data/types';

const box = document.createElement('div');
document.body.appendChild(box);
const q = (id: string) => box.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const wait = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const show = async (el: preact.JSX.Element) => { await act(async () => { render(null, box); render(el, box); }); await wait(); await wait(); };
const person = (o: Partial<Access> = {}): Access => ({ id: 'hassan', full_name: 'Hassan', short_name: 'Hassan', email: null, phone: null, roles: ['owner'], owner: true, lang: 'fr', prefs: {}, color: null,
  rights: { settings: true } as Access['rights'], trucks: [], ...o } as Access);
const MUSE: MuseSettings = { ...MUSE_DEFAULTS, on: true, admin_staff: 'hassan', chat: { ...MUSE_DEFAULTS.chat, bot_staff: 'bot', auto: { ...MUSE_DEFAULTS.chat.auto, mode: 'shadow', shadow_since: '2026-12-01T12:00:00Z' } } };
const seed = (muse: MuseSettings | null = MUSE) => replaceLocal('settings', [{ id: '1', company: { name: 'H.I.S' }, ...(muse ? { muse } : {}) } as never]);
const flip = async (id: string) => { await act(async () => { (q(id)!.closest('.switch-row')?.querySelector('button') ?? q(id)!).click(); }); await wait(); };

beforeEach(() => {
  lang.value = 'fr'; net.value = { ...net.value, online: true }; wide.value = true; drafts.value = {}; calls.saved = [];
  calls.usage.mockReset().mockResolvedValue({ ok: true, month: '2026-12', spent_usd: 12.4, budget_usd: 100, drafts_usd: 2.1, pilot_usd: 0.3 });
  access.value = person(); seed();
});
afterEach(() => { act(() => render(null, box)); clearAll(); });

describe('Réglages → « Muse »', () => {
  it('the owner’s section; not the office’s (the server’s guard refuses anyone but an owner)', async () => {
    await show(<SettingsScreen params={{}} query={new URLSearchParams()} />);
    expect(q('settings-nav-muse')!.textContent).toContain('Muse');
    access.value = person({ id: 'office', owner: false, roles: ['office'] });
    await show(<SettingsScreen params={{}} query={new URLSearchParams()} />);
    expect(q('settings-nav-muse')).toBeNull();
  });
  it('shows the switches as stored, and the month’s spending as the function counts it', async () => {
    await show(<MuseSection />);
    expect(museSaved()).toMatchObject({ on: true, office: true, mechanic: true, treasurer: true, budget: '100', think: false, skip_note: false, skip_job: false, draft_open: true });
    expect(q('muse-set-spent')!.textContent).toMatch(/^Dépensé ce mois\u00a0: 12,40\s\$ sur 100,00\s\$Questions 10,00\s\$, textos 2,10\s\$, pilote 0,30\s\$$/);  // ERRATA 82
    expect(q('muse-set-warn')).toBeNull();
  });
  it('at 80 % of the budget: the owner is warned; offline: said', async () => {
    calls.usage.mockResolvedValue({ ok: true, month: '2026-12', spent_usd: 85, budget_usd: 100 });
    await show(<MuseSection />);
    expect(q('muse-set-warn')!.textContent).toBe('Tu as utilisé 85\u00a0% du budget du mois.');  // ERRATA 82
    net.value = { ...net.value, online: false };
    await show(<MuseSection />);
    expect(q('muse-set-spent')!.textContent).toBe('Les dépenses du mois se voient seulement en ligne.');
  });
  it('saves the `muse` column: the form’s keys put in the stored value, the pilot’s and the guarded keys kept', async () => {
    await show(<MuseSection />);
    await flip('muse-set-mechanic');
    await flip('muse-set-think');
    const skip = q('muse-set-skip-note') as HTMLInputElement;
    await act(async () => { skip.click(); });
    const budget = q('muse-set-budget') as HTMLInputElement;
    await act(async () => { budget.value = '150'; budget.dispatchEvent(new Event('input', { bubbles: true })); });
    await wait();
    await act(async () => { (q('settings-save') as HTMLButtonElement).click(); });
    await wait();
    expect(calls.saved).toHaveLength(1);
    const [part, value] = calls.saved[0] as [string, MuseSettings];
    expect(part).toBe('muse');
    expect(value).toMatchObject({ on: true, roles: { office: true, mechanic: false, treasurer: true }, budget_usd: 150, effort: 'high', skip: ['note'], admin_staff: 'hassan' });
    expect(value.chat).toEqual({ ...MUSE.chat, draft_open: true });
  });
  it('a budget that is not one: said, nothing saved', async () => {
    await show(<MuseSection />);
    const budget = q('muse-set-budget') as HTMLInputElement;
    await act(async () => { budget.value = 'beaucoup'; budget.dispatchEvent(new Event('input', { bubbles: true })); });
    await wait();
    expect(box.textContent).toContain('Écris un montant entre 1 et 10000\u00a0$\u00a0US.');  // ERRATA 82
    expect((q('settings-save') as HTMLButtonElement).disabled).toBe(true);
    expect([budgetOf('99,5'), budgetOf('0'), budgetOf('20000'), budgetOf('')]).toEqual([99.5, null, null, null]);
  });
  it('« Pilote automatique » is part of the section’s form: a change is « non enregistré » (the bar, the dot), kept when leaving, saved by the section (review-app F6)', async () => {
    await show(<MuseSection />);
    await act(async () => { q('pilot-settings')!.click(); });
    await wait();
    expect((q('settings-save') as HTMLButtonElement).disabled).toBe(false);
    // left and opened again: the change is still there, the list says it is not saved
    await show(<SettingsScreen params={{}} query={new URLSearchParams()} />);
    expect(q('settings-nav-muse')!.textContent).toContain('Changements non enregistrés');
    await show(<MuseSection />);
    expect(q('pilot-settings')!.textContent).toBe('attendre 30 s');
    await act(async () => { (q('settings-save') as HTMLButtonElement).click(); });
    await wait();
    const [, value] = calls.saved[0] as [string, MuseSettings];
    expect(value.chat.auto).toMatchObject({ mode: 'shadow', wait_s: 30 });
  });
  it('« Pilote automatique »: Hassan’s account only (the admin), not another owner', async () => {
    await show(<MuseSection />);
    expect(q('pilot-settings')).toBeTruthy();
    access.value = person({ id: 'ibrahim' });
    await show(<MuseSection />);
    expect(q('pilot-settings')).toBeNull();
  });
  it('a server of before Part 31 (no `muse`): said, no form, nothing written', async () => {
    seed(null);
    await show(<MuseSection />);
    expect(q('muse-settings-missing')!.textContent).toBe('Muse n’est pas encore installé sur le serveur.');
    expect(q('muse-set-on')).toBeNull();
  });
  it('museValue: « Sans confirmation » holds only the notes; nothing else is touched', () => {
    const v = museValue(MUSE, { ...museSaved(), skip_note: true, skip_job: true, draft_open: false });
    expect(v.skip).toEqual(['note', 'job_change']);
    expect(v.chat.draft_open).toBe(false);
    expect(v.chat.auto).toBe(MUSE.chat.auto);
    expect(v.chat.bot_staff).toBe('bot');
  });
  it('« Muse voit les adresses » is not offered (no tool sends one yet): the key stays as the server holds it', async () => {
    await show(<MuseSection />);
    expect(q('muse-set-think')).not.toBeNull();
    expect(box.textContent).not.toContain('Muse voit les adresses');
    expect(museValue({ ...MUSE, addresses: false }, museSaved()).addresses).toBe(false);
  });
});
