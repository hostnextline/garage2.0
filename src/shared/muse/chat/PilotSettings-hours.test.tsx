/* ERRATA-v2 68 (round 11, the second shoot): the autopilot's hour fields showed « 08:00 AM » and « 08:00 PM » in a fr-CA
   browser — a native time input draws its time the device's way, whatever the app's language. The fields are now the
   app's own: a list of the quarter hours said the app's way (« 8 h », « 8 h 15 », « 20 h » in French; « 8:00 a.m. »… in
   English), the stored value unchanged (« 08:00 », the server's shape), never a native time input. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { useState } from 'preact/hooks';

vi.mock('../../../data/select', async () => {
  const { signal } = await import('@preact/signals');
  return {
    settings: signal({ muse: { on: true, chat: { auto: { mode: 'shadow', shadow_since: new Date().toISOString(), hours: { from: '08:00', to: '20:00', days: [1, 2, 3, 4, 5, 6] } } } } }),
    activeServices: signal([])
  };
});
const { default: PilotSettings, autoOf } = await import('./PilotSettings');
const { lang } = await import('../../../lib/i18n');
const { settings } = await import('../../../data/select');

const box = document.createElement('div');
document.body.appendChild(box);
const q = (id: string) => box.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
beforeEach(() => { lang.value = 'fr'; });
afterEach(() => act(() => render(null, box)));

function Section(p: { out: { value: ReturnType<typeof autoOf> | null } }) {
  const [v, setV] = useState(autoOf(settings.value.muse));
  p.out.value = v;
  return <PilotSettings value={v} onValue={setV} />;
}

describe('ERRATA 68: the autopilot\'s hours in French whatever the browser', () => {
  it('no native time input: each field is a list of quarter hours said the app\'s way, « 8 h » and « 20 h » chosen', async () => {
    const out = { value: null as ReturnType<typeof autoOf> | null };
    await act(() => render(<Section out={out} />, box));
    expect(box.querySelector('input[type="time"]')).toBeNull();
    const from = q('muse-pilot-from') as HTMLSelectElement, to = q('muse-pilot-to') as HTMLSelectElement;
    expect(from.tagName).toBe('SELECT');
    expect(to.tagName).toBe('SELECT');
    const label = (s: HTMLSelectElement) => s.options[s.selectedIndex].textContent;
    expect(label(from)).toBe('8\u00a0h');  // never broken (ERRATA 76)
    expect(label(to)).toBe('20\u00a0h');
    const words = [...from.options].map((o) => o.textContent);
    expect(words).toContain('8\u00a0h\u00a015');
    expect(words).toContain('13\u00a0h\u00a045');
    expect(words.some((w) => /AM|PM|:/.test(w ?? ''))).toBe(false);
    // the stored shape stays the server's « HH:MM »
    await act(() => { to.value = '18:30'; to.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(out.value?.hours.to).toBe('18:30');
    expect(label(q('muse-pilot-to') as HTMLSelectElement)).toBe('18\u00a0h\u00a030');
  });
  it('a time stored off the quarter hours (an old row) is still shown and kept, the app\'s way', async () => {
    (settings as unknown as { value: unknown }).value = { muse: { on: true, chat: { auto: { mode: 'shadow', shadow_since: null, hours: { from: '07:10', to: '20:00', days: [1] } } } } };
    const out = { value: null as ReturnType<typeof autoOf> | null };
    await act(() => render(<Section out={out} />, box));
    const from = q('muse-pilot-from') as HTMLSelectElement;
    expect(from.value).toBe('07:10');
    expect(from.options[from.selectedIndex].textContent).toBe('7\u00a0h\u00a010');
  });
  it('in English, the English clock of the app (never the device\'s)', async () => {
    lang.value = 'en';
    const out = { value: null as ReturnType<typeof autoOf> | null };
    await act(() => render(<Section out={out} />, box));
    const from = q('muse-pilot-from') as HTMLSelectElement;
    expect(from.tagName).toBe('SELECT');
    expect(from.options[from.selectedIndex].textContent).not.toMatch(/ h$/);
  });
});
