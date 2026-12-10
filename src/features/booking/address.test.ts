/* The address bar of the booking screen: what each address asks (here: Muse's « Modifier », contract §8.4). */
import { describe, it, expect } from 'vitest';
import { readAddress, backOf } from './address';

const read = (q: string) => readAddress(new URLSearchParams(q));
describe('#/book?muse=ID (« Modifier » of Muse’s booking card)', () => {
  it('the proposal to fill the form from; nothing else is asked by it', () => {
    const a = read('muse=7b0c6f7e-1d2a-4f3b-9c5e-0a1b2c3d4e5f');
    expect(a.museId).toBe('7b0c6f7e-1d2a-4f3b-9c5e-0a1b2c3d4e5f');
    expect(a).toMatchObject({ walkIn: false, call: false, customerId: null, quoteId: null, copyId: null, day: null });
    expect(backOf(a, null)).toBe('/agenda');
  });
  it('anything but a proposal id is ignored', () => {
    for (const bad of ['', 'abc', '../job/1', '7b0c6f7e-1d2a-4f3b-9c5e-0a1b2c3d4e5f&x', 'javascript:alert(1)']) expect(read(`muse=${encodeURIComponent(bad)}`).museId).toBeNull();
    expect(read('customer=c-1').museId).toBeNull();
  });
});
