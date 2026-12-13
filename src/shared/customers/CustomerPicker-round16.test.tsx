/* ERRATA-v2 99 (b) (round 16): the booking screen opened from a Muse card for one car of a customer with two — the client
   card named the OTHER car with « et 1 … » (« 2021 Kia Soul et 1 … » while his Mazda was booked). The chosen customer's
   line names the car of the screen, alone; with no car chosen, as before (the first one and « et 1 autre »). */
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { replaceLocal, clearAll } from '../../data/store';
import { lang } from '../../lib/i18n';
import { CustomerPicker } from './CustomerPicker';

const box = document.createElement('div');
document.body.appendChild(box);
const line = () => (box.querySelector('[data-testid="customer-picked"] .customers-line') as HTMLElement | null)?.textContent?.replace(/[  ]/g, ' ') ?? '';
const draw = (car?: string | null) => act(() => render(<CustomerPicker value="C1" car={car} onPick={() => undefined} />, box));

beforeEach(() => {
  lang.value = 'fr';
  replaceLocal('customers', [{ id: 'C1', first_name: 'Marc', last_name: 'Roy', phone: '514 555-0802' }] as never);
  // the Kia is listed first (newer), the Mazda is the car of the booking
  replaceLocal('vehicles', [
    { id: 'V-kia', customer_id: 'C1', year: 2021, make: 'Kia', model: 'Soul', created_at: '2026-12-10T10:00:00Z', updated_at: '2026-12-10T10:00:00Z' },
    { id: 'V-mazda', customer_id: 'C1', year: 2015, make: 'Mazda', model: '3', created_at: '2026-01-10T10:00:00Z', updated_at: '2026-01-10T10:00:00Z' }
  ] as never);
});
afterEach(() => { act(() => render(null, box)); clearAll(); });

describe('ERRATA 99 (b): the client card names the car being booked', () => {
  it('the screen books his Mazda: « 2015 Mazda 3 », never « 2021 Kia Soul et 1 autre »', async () => {
    await draw('V-mazda');
    expect(line()).toContain('2015 Mazda 3');
    expect(line()).not.toContain('Kia');
    expect(line()).not.toMatch(/et 1/);
  });
  it('his Kia: « 2021 Kia Soul » alone', async () => {
    await draw('V-kia');
    expect(line()).toContain('2021 Kia Soul');
    expect(line()).not.toMatch(/Mazda|et 1/);
  });
  it('no car chosen (or one that is not his): as before — one car and « et 1 autre »', async () => {
    await draw(null);
    expect(line()).toMatch(/et 1 autre/);
    await draw('V-of-someone-else');
    expect(line()).toMatch(/et 1 autre/);
  });
});
