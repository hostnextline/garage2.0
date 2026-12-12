/* « Pilote automatique » (contract §21.5, errata 2 and 11): the list gives words to ALL 15 outcomes (never a raw code),
   « Arrêter le pilote » writes the mode « Éteint »; the settings make « Essai » the first switch-on and ask before « En
   vrai » under 7 days of trial. Owner: E7. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { useState } from 'preact/hooks';

const h = vi.hoisted(() => ({ saved: [] as unknown[], asks: [] as boolean[], list: null as unknown }));
vi.mock('../../../data/api', () => ({ saveSettings: vi.fn(async (_k: string, v: unknown) => { h.saved.push(v); }) }));
vi.mock('../../../data/select', async () => {
  const { signal } = await import('@preact/signals');
  return {
    settings: signal({ muse: { on: true, chat: { draft_open: true, bot_staff: 'bot', auto: { mode: 'shadow', shadow_since: new Date(Date.now() - 3 * 86_400_000).toISOString() } } } }),
    activeServices: signal([{ id: 's1', name_fr: 'Changement d’huile', name_en: 'Oil change', price_cents: 7999 }, { id: 's2', name_fr: 'Diagnostic', name_en: null, price_cents: null }])
  };
});
vi.mock('../../../ui', async (orig) => ({ ...(await orig<typeof import('../../../ui')>()), ask: vi.fn(async () => h.asks.shift() ?? false) }));
vi.mock('../../../shared/muse/cards/MuseCard', () => ({ MuseCard: (p: { card: { type: string } }) => <div data-testid="muse-card-stub" data-type={p.card.type} /> }));
vi.mock('../../../shared/muse/chat/api', async (orig) => ({ ...(await orig<typeof import('../../../shared/muse/chat/api')>()), pilotRuns: vi.fn(async () => h.list) }));

const { default: PilotLog, outcomeOf, whyWords } = await import('./PilotLog');
const { default: PilotSettings, autoOk, autoOf } = await import('../../../shared/muse/chat/PilotSettings');
const { OUTCOMES, trialDays } = await import('../../../shared/muse/chat/api');
const { lang } = await import('../../../lib/i18n');
const { settings } = await import('../../../data/select');
const { ask } = await import('../../../ui');

const box = document.createElement('div');
document.body.appendChild(box);
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
const q = (id: string) => box.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
beforeEach(() => { lang.value = 'fr'; h.saved = []; h.asks = []; vi.mocked(ask).mockClear(); });
afterEach(() => act(() => render(null, box)));

describe('the outcomes’ words (errata 11)', () => {
  it('every one of the 15 outcomes, in French and in English, has words (never a code)', () => {
    for (const l of ['fr', 'en'] as const) {
      lang.value = l;
      for (const o of OUTCOMES) {
        const w = outcomeOf({ outcome: o, reason: 'stop', running: false }).words;
        expect(w, `${l} ${o}`).not.toMatch(/museChat|\{/);
        expect(w.length, `${l} ${o}`).toBeGreaterThan(2);
      }
    }
  });
  it('the chips as §21.5 says them', () => {
    expect(outcomeOf({ outcome: 'replied', reason: null, running: false }).words).toBe('Répondu');
    expect(outcomeOf({ outcome: 'booked', reason: null, running: false }).words).toBe('Réservé');
    expect(outcomeOf({ outcome: 'handoff', reason: 'cancel', running: false }).words).toBe('Laissé à toi\u00a0: il veut annuler');
    expect(outcomeOf({ outcome: 'handoff', reason: 'lint:url,amount', running: false }).words).toBe('Laissé à toi\u00a0: la réponse avait un problème');
    expect(outcomeOf({ outcome: 'shadow', reason: 'reply', running: false }).words).toBe('Essai\u00a0: aurait répondu');
    expect(outcomeOf({ outcome: 'shadow', reason: 'book', running: false }).words).toBe('Essai\u00a0: aurait réservé');
    expect(outcomeOf({ outcome: 'quiet', reason: null, running: false }).words).toBe('Hors heures');
    expect(outcomeOf({ outcome: 'capped', reason: null, running: false }).words).toBe('Plafond');
    expect(outcomeOf({ outcome: 'unverified', reason: null, running: false }).words).toBe('Non vérifié');
    expect(outcomeOf({ outcome: 'off', reason: 'pause', running: false }).words).toBe('Éteint');
    expect(outcomeOf({ outcome: null, reason: null, running: true }).words).toBe('En cours…');
  });
  it('a reason it does not know reads « problème du serveur »', () => {
    expect(whyWords('muse_key')).toBe('problème du serveur');
    expect(whyWords(null)).toBe('problème du serveur');
  });
});

describe('the list « Pilote automatique »', () => {
  it('each run: the customer, his words, the chip, the words sent; the STOP cards on top; « Arrêter le pilote » writes « Éteint »', async () => {
    h.list = { ok: true, mode: 'shadow', shadow_since: new Date(Date.now() - 2 * 86_400_000).toISOString(), more: false,
      stops: [{ type: 'stop', id: 'p1', first_name: 'Marc' }],
      runs: [
        { id: 'r1', at: '2026-12-15T19:00:00Z', customer_id: 'c1', name: 'Marc Tremblay', words: 'Une place jeudi ?', outcome: 'shadow', reason: 'reply', sent: 'Jeudi 13 h – 17 h ?\n— Muse', job_id: null, running: false },
        { id: 'r2', at: '2026-12-15T18:00:00Z', customer_id: 'c2', name: 'Julie Côté', words: 'Annulez tout', outcome: 'handoff', reason: 'cancel', sent: null, job_id: null, running: false }
      ] };
    await act(() => render(<PilotLog />, box)); await flush();
    expect(q('muse-pilot-mode')?.textContent).toBe('En essai depuis 2 jours (une semaine conseillée)\u00a0: rien ne part.');
    expect(q('muse-card-stub')?.dataset.type).toBe('stop');
    const runs = [...box.querySelectorAll('[data-testid="muse-pilot-run"]')];
    expect(runs.map((r) => r.querySelector('[data-testid="muse-pilot-outcome"]')?.textContent)).toEqual(['Essai\u00a0: aurait répondu', 'Laissé à toi\u00a0: il veut annuler']);
    expect(runs[0].querySelector('a')?.getAttribute('href')).toBe('#/customer/c1?do=text');
    expect(q('muse-pilot-sent')?.textContent).toContain('Aurait envoyé\u00a0:');
    await act(() => { (box.querySelector('[data-testid="muse-pilot-trial"]') as HTMLInputElement).click(); });
    expect(box.querySelectorAll('[data-testid="muse-pilot-run"]')).toHaveLength(1);
    await act(() => { q('muse-pilot-stop')!.click(); }); await flush();
    expect((h.saved[0] as { chat: { auto: { mode: string } } }).chat.auto.mode).toBe('off');
  });
});

/** the section's side: the pilot's draft, kept and drawn again at each change (as Réglages → Muse does) */
function Section(p: { out: { value: unknown } }) {
  const [v, setV] = useState(autoOf(settings.value.muse));
  p.out.value = v;
  return <PilotSettings value={v} onValue={setV} />;
}
describe('Réglages → « Pilote automatique » (errata 2)', () => {
  it('the trial’s days; « En vrai » under 7 days asks first, and nothing changes on « Annuler »; no button of its own (the section saves it)', async () => {
    const out = { value: null as unknown };
    await act(() => render(<Section out={out} />, box));
    expect(q('muse-pilot-trial-days')?.textContent).toBe('En essai depuis 3 jours (une semaine conseillée).');
    const on = () => [...q('muse-pilot-mode')!.querySelectorAll('button')][2] as HTMLButtonElement;
    h.asks.push(false);
    await act(() => { on().click(); }); await flush();
    expect(vi.mocked(ask).mock.calls[0][0].title).toBe('Seulement 3 jours d’essai sur 7 conseillés. Passer en vrai quand même\u202f?');
    expect(on().getAttribute('aria-pressed')).toBe('false');
    h.asks.push(true);
    await act(() => { on().click(); }); await flush();
    expect(on().getAttribute('aria-pressed')).toBe('true');
    expect(out.value).toMatchObject({ mode: 'on', wait_s: 60 });
    expect(q('muse-pilot-save')).toBeNull();
  });
  it('the hours must end after they start, and one day at least', () => {
    const a = autoOf(undefined);
    expect(autoOk(a)).toBe(true);
    expect(autoOk({ ...a, hours: { ...a.hours, from: '20:00', to: '08:00' } })).toBe(false);
    expect(autoOk({ ...a, hours: { ...a.hours, days: [] } })).toBe(false);
    expect(trialDays(null)).toBe(0);
  });
});
