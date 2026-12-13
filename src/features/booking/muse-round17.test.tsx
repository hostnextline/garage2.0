/* Round 17 (ERRATA-v2 103): « Modifier » of a Muse booking card that names a block (« jeudi matin », {day, block})
   opens the booking screen with that moment chosen, like a card that names its hour — in window mode the window the card
   shows (the proposal's `moment`, as « Réserver » books it), never « Choisis le moment ». The world of muse.test.tsx. */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import type { BlockPickerProps } from '../../domain/moment/choice';
import type { ServicePickerProps } from '../../shared/moment/ServicePicker';

const muse = vi.hoisted(() => ({ proposalArgs: vi.fn() }));
const ui = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('../../shared/muse/api', async (orig) => ({ ...(await orig<typeof import('../../shared/muse/api')>()), proposalArgs: muse.proposalArgs }));
vi.mock('../../ui', async (orig) => ({ ...(await orig<typeof import('../../ui')>()), toast: ui.toast }));
vi.mock('../../data/api', async (orig) => ({ ...(await orig<typeof import('../../data/api')>()), suggestBlocks: vi.fn().mockResolvedValue([]) }));
vi.mock('../../shared/places/withPosition', () => ({ withPosition: async (p: unknown) => p }));
vi.mock('../../shared/jobs/CarFirst', () => ({ OilHint: () => null }));
vi.mock('../../shared/moment/BlockPicker', () => ({
  BlockPicker: (p: BlockPickerProps) => <span data-testid="stub-moment">{p.value ? `${p.value.day} ${p.value.block} ${p.value.win_start ?? '-'}-${p.value.win_end ?? '-'}` : 'none'}</span>
}));
vi.mock('../../shared/moment/ServicePicker', () => ({
  ServicePicker: (p: ServicePickerProps) => <div data-testid="stub-services" data-lines={p.value.map((i) => `${i.description}:${i.unit_cents}`).join(',')} />
}));

import { upsertLocal, clearAll } from '../../data/store';
import { access } from '../../data/auth';
import { addDays, today } from '../../lib/dates';
import { lang } from '../../lib/i18n';
import BookScreen from './BookScreen';

const ID = '7b0c6f7e-1d2a-4f3b-9c5e-0a1b2c3d4e5f';
const DAY = addDays(today(), 2);
const box = document.createElement('div');
document.body.appendChild(box);
const q = (id: string) => box.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const wait = async (ms = 30) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const draw = async (query: string) => { await act(() => render(<BookScreen params={{}} query={new URLSearchParams(query)} />, box)); await wait(60); };

beforeEach(() => {
  lang.value = 'fr';
  access.value = { id: 'me', full_name: 'Bureau', short_name: null, email: null, phone: null, roles: ['office'], owner: false, lang: 'fr', prefs: {}, color: null,
    rights: { book: true, agenda: true, clients: true } as never, trucks: [] };
  upsertLocal('settings', [{ id: '1', booking: {}, taxes: { enabled: true, tps: 0.05, tvq: 0.09975 }, messages: { on: { booking: true } } }], { force: true });
  upsertLocal('trucks', [{ id: 'T1', name: 'Camion', active: true, sort: 0 }], { force: true });
  upsertLocal('services', [{ id: 's-oil', name_fr: 'Changement d’huile', name_en: 'Oil change', category: 'entretien', price_cents: 8999, duration_min: 45, taxable: true, active: true, sort: 0, includes: [], is_promo: false, promo_until: null }], { force: true });
  upsertLocal('customers', [{ id: 'c-1', first_name: 'Julie', last_name: 'Tremblay', phone: '514 555-0141', address: '1 rue A', lat: 45.5, lng: -73.6 }], { force: true });
  upsertLocal('vehicles', [{ id: 'v-1', customer_id: 'c-1', year: 2019, make: 'Honda', model: 'Civic' }, { id: 'v-2', customer_id: 'c-1', year: 2012, make: 'Toyota', model: 'Yaris' }], { force: true });
  muse.proposalArgs.mockReset(); ui.toast.mockReset();
});
afterEach(() => { act(() => render(null, box)); clearAll(); access.value = null; });

describe('ERRATA 103: « Modifier » of a block card', () => {
  const windows = () => upsertLocal('settings', [{ id: '1', booking: { windows_on: true }, taxes: { enabled: true, tps: 0.05, tvq: 0.09975 }, messages: { on: { booking: true } } }], { force: true });
  const args = { customer_id: 'c-1', vehicle_id: 'v-1', services: [{ service_id: 's-oil', qty: 1 }], moment: { day: DAY, block: 'am' } };
  it('window mode: the window the card showed is chosen (the proposal’s `moment`), never « Choisis le moment »', async () => {
    windows();
    muse.proposalArgs.mockResolvedValue({ ok: true, kind: 'booking', args, moment: { day: DAY, block: 'day', win_start: 480, win_end: 720, flex: false } });
    await draw(`muse=${ID}`);
    expect(q('stub-moment')!.textContent).toBe(`${DAY} day 480-720`);
    expect(box.textContent).not.toContain('Choisis le moment');
  });
  it('blocks mode: the block (as before); an older server without `moment`: the arguments’ moment', async () => {
    muse.proposalArgs.mockResolvedValue({ ok: true, kind: 'booking', args, moment: { day: DAY, block: 'am', win_start: null, win_end: null, flex: false } });
    await draw(`muse=${ID}`);
    expect(q('stub-moment')!.textContent).toBe(`${DAY} am ---`);
    act(() => render(null, box));
    muse.proposalArgs.mockResolvedValue({ ok: true, kind: 'booking', args });
    await draw(`muse=${ID}`);
    expect(q('stub-moment')!.textContent).toBe(`${DAY} am ---`);
  });
});

describe('ERRATA 104 (c): the booking screen opened from Muse', () => {
  it('carries `book-from-muse` (its subtitle hidden and its client card wrapped under 360 px: booking.css); the plain screen does not', async () => {
    muse.proposalArgs.mockResolvedValue({ ok: true, kind: 'booking', args: { customer_id: 'c-1', services: [], moment: null } });
    await draw(`muse=${ID}`);
    expect(q('book-screen')!.classList.contains('book-from-muse')).toBe(true);
    act(() => render(null, box));
    await draw('');
    expect(q('book-screen')!.classList.contains('book-from-muse')).toBe(false);
  });
});

