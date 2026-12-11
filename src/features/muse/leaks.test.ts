// The one leak reader (ERRATA-v2 item 22, round 5): tests/fixtures/leaks.mjs. A leak = the form's civic number AND its
// street in the same Meta body, in ANY order, at ANY distance; or a unit with its street; or the full postal code; or a
// full phone number. verify4 proved the round-4 reader blind to a street written BEFORE its number (its w32, w50, w51,
// w52 reached Meta whole and were read « no leak »): these four, on the words the scrub of 37528987 sent, must be leaks.
import { describe, it, expect } from 'vitest';
import forms from '../../../tests/fixtures/privacy-forms.json';
// @ts-ignore: plain JavaScript shared with the stack's tests (no types)
import { leakOf } from '../../../tests/fixtures/leaks.mjs';

type Form = { id: number; in: string; leak?: string[]; civic?: string; street?: string; unit?: string; postal?: string; phone?: string };
const leakIs = leakOf as (f: Form, out: string) => { leak: boolean; why: string[]; nameOnly: boolean; names: string[] };
const V4 = (forms as unknown as { v4: { forms: Form[]; variants: Form[] } }).v4;
const w = (id: number) => V4.forms.find((f) => f.id === id)!;

describe('the leak reader reads both orders and any distance (ERRATA 22)', () => {
  it('verify4 w32, w50, w51, w52: what the scrub of 37528987 sent (the forms unchanged) is a leak', () => {
    // at 37528987 these four reached Meta exactly as written (verify4-proofs/api-privacy-1.full.log, unit-forms.out)
    for (const id of [32, 50, 51, 52]) {
      const f = w(id);
      expect(leakIs(f, f.in), `w${id} ${f.in}`).toMatchObject({ leak: true });
    }
    expect(leakIs(w(50), "on est sur tillemont. c'est le 1490").why).toEqual(['civic 1490 tillemont']);
  });
  it('any distance: the street far before or after its number, other words between, on other lines', () => {
    const f = { id: 0, in: 'x', civic: '1490', street: 'tillemont' };
    expect(leakIs(f, 'on est sur Tillemont, au fond de la cour, la maison bleue avec la clôture blanche, c\'est le 1490').leak).toBe(true);
    expect(leakIs(f, '1490, c\'est la porte bleue.\nLa rue : tillemont').leak).toBe(true);
    expect(leakIs(f, "on est sur tillemont. c'est le [n°]")).toMatchObject({ leak: false, nameOnly: true });
    // never a number inside another one, never a street inside another word
    expect(leakIs(f, 'tillemont, facture 14900').leak).toBe(false);
    expect(leakIs({ id: 0, in: 'x', civic: '12', street: 'parc' }, 'les 12 parcours').leak).toBe(false);
  });
  it('« saint / st », dashes and spaces alike; the old forms ({ in, leak }) read the number after the street too', () => {
    expect(leakIs({ id: 0, in: 'x', civic: '7705', street: 'michel' }, 'g 1 flat au 7705 St-Michel').leak).toBe(true);
    expect(leakIs({ id: 0, in: 'x', civic: '2160', street: 'saint-laurent' }, 'au 2160 sur le boul. St Laurent').leak).toBe(true);
    const old = { id: 0, in: 'Mon adresse : Cartier 2160', leak: ['Cartier'] };
    expect(leakIs(old, 'Mon adresse : Cartier 2160').leak).toBe(true);
    expect(leakIs(old, 'Mon adresse : Cartier [n°]')).toMatchObject({ leak: false, nameOnly: true });
  });
  it('a unit with its street, the full postal code, a full phone number', () => {
    expect(leakIs(w(35), 'X logement 3, garnier').why).toEqual(['unit logement 3']);
    expect(leakIs(w(36), '3-[n°] fullum').why).toEqual(['unit 3-2415']);
    expect(leakIs(w(37), '[n°] parthenais #6').why).toEqual(['unit #6']);
    expect(leakIs(w(40), 'code postal H2G 2P3').why).toEqual(['postal h2g2p3']);
    expect(leakIs(w(43), 'code postal h4c,2b8').why).toEqual(['postal h4c2b8']);
    expect(leakIs(w(43), 'code postal h4c,[code postal]').leak).toBe(false);
    const p = V4.variants.find((f) => f.phone && f.in.startsWith('mon cell'))!;
    expect(leakIs(p, p.in).why).toEqual(['phone 5145551234']);
    expect(leakIs(p, 'mon cell: [téléphone]').leak).toBe(false);
    // a phone written in the form is found by itself (no `phone` field)
    expect(leakIs({ id: 0, in: 'rappeler au (514) 555-1234', leak: [] }, 'rappeler au 514\n555 1234').why).toEqual(['phone 5145551234']);
    expect(leakIs({ id: 0, in: 'rappeler au (514) 555-1234', leak: [] }, 'rappeler, cell …1234').leak).toBe(false);
  });
});
