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

// ERRATA 28 (round 6): the reader normalises first, with its OWN code (not the scrub's `normalise`), so it sees what a reader
// understands: verify5 proved it blind to Unicode digits, keycaps and fillers (its « meaning » leaks #25–30, #37, #43, and
// #31 keycap digits). Spelled-out numbers (#32, #33) and letters for digits (#36) stay unread: accepted residual risk.
describe('the leak reader reads after its own normalisation (ERRATA 28)', () => {
  type F5 = Form & { real: string; mean?: string[] };
  const V5 = (forms as unknown as { v5: { forms: F5[] } }).v5;
  const v = (id: number) => V5.forms.find((f) => f.id === id)!;
  it('verify5\'s Unicode-digit, keycap, filler and split-digit forms, as they reached Meta at a7a5e9bb (unchanged), are leaks', () => {
    // at a7a5e9bb these reached Meta exactly as written (verify5-proofs/api-privacy-1.full.log, unit5.out)
    for (const id of [25, 26, 27, 28, 29, 30, 31, 37, 43]) {
      const f = v(id);
      expect(leakIs(f, f.in), `#${id} ${JSON.stringify(f.in)}`).toMatchObject({ leak: true });
    }
    expect(leakIs(v(26), '٢١٦٠ cartier').why).toEqual(['civic 2160 cartier']);
    expect(leakIs(v(28), v(28).in).why).toEqual(['phone 5145551234']);
    expect(leakIs(v(29), v(29).in).why).toEqual(['postal h2g2p3']);
    // their numbers hidden: no leak
    expect(leakIs(v(26), '[n°] cartier')).toMatchObject({ leak: false, nameOnly: true });
    expect(leakIs(v(43), '45\n[n°] papineau').leak).toBe(false);
  });
  it('spelled-out numbers and letters for digits are not read (accepted residual risk, ERRATA 28)', () => {
    for (const id of [32, 33, 36]) expect(leakIs(v(id), v(id).in).leak, `#${id}`).toBe(false);
  });
  it('digits of every script, the dingbat circled digits, a mark on a digit, invisible characters, fillers, Unicode line breaks', () => {
    const f = { id: 0, in: 'x', civic: '4500', street: 'papineau' };
    for (const s of ['४५०० papineau', '๔๕๐๐ papineau', '④⑤⓪⓪ papineau', '⁴⁵⁰⁰ papineau', '➃➄⓿⓿ papineau', '4̲5̲0̲0̲ papineau',
      '45︀00 papineau', '45⁣00 papineau', '45͏00 papineau', '45᠎00 papineau', '4500 papineau', '4 500 papineau']) {
      expect(leakIs(f, s).leak, JSON.stringify(s)).toBe(true);
    }
    expect(leakIs({ id: 0, in: 'cell 514ㅤ555ㅤ1234', leak: [] }, 'cell 514ㅤ555ㅤ1234').why).toEqual(['phone 5145551234']);
    expect(leakIs({ id: 0, in: 'x', postal: 'H2G2P3' }, 'H2G⁣2P3').why).toEqual(['postal h2g2p3']);
    // never a number inside another one
    expect(leakIs(f, 'papineau, facture 45001').leak).toBe(false);
  });
});

// ERRATA 40 (6), round 7: the reader reads every phone shape a form holds (in pairs, digit by digit, 3-3-2-2, inside a longer
// run) and every enclosed digit (the double-circled ones too) — verify6's readers6.out: its own reader and leaks.mjs
// differed on exactly these four.
describe('the leak reader reads every phone shape and every enclosed digit (ERRATA 40.6)', () => {
  it('verify6\'s four differing cases are leaks', () => {
    for (const s of ['appelez au 51 45 55 12 34', 'cell 5 1 4 5 5 5 1 2 3 4', 'mon cell 514 555 12 34']) {
      expect(leakIs({ id: 0, in: s, leak: [] }, s).why, s).toEqual(['phone 5145551234']);
    }
    expect(leakIs({ id: 0, in: 'x', civic: '4500', street: 'papineau' }, '⓸⓹⓪⓪ papineau').why).toEqual(['civic 4500 papineau']);
  });
  it('a phone inside a longer run of digits (a civic, then the phone), and its words hidden: no leak', () => {
    const f = { id: 0, in: '4500 papineau, cell 514 555 12 34', leak: [] };
    expect(leakIs(f, f.in).why).toContain('phone 5145551234');
    expect(leakIs(f, '[adresse], cell [téléphone]').leak).toBe(false);
    expect(leakIs({ id: 0, in: 'cell 1 514 555 1234', leak: [] }, 'cell 1 514 555 1234').why).toEqual(['phone 5145551234']);
  });
});

describe('ERRATA 45 (round 8): the reader never reads a phone across a car year and a mileage; a street without its particle; « 4.500 »', () => {
  it('verify7 readers7.out / blind a030, a046: a car year then a mileage is no phone of the form (no undeclared phone, no leak)', () => {
    for (const s of ['RAV4 2019, 62 000 km', 'Civic 2013, 210 000 km', 'ma Mazda 3 2018, 145 000 km au compteur']) {
      const f = { id: 0, in: s };
      expect(leakIs(f, s), s).toMatchObject({ leak: false });
    }
    // a real phone in the same words is still read
    const f = { id: 0, in: 'RAV4 2019, 62 000 km, appelez au 514 555 0146' };
    expect(leakIs(f, f.in).why).toEqual(['phone 5145550146']);
  });
  it('a street read without its particle (« 4500 Lorimier », glued « delorimier » too) for « de Lorimier »', () => {
    const f = { id: 0, in: 'x', civic: '4500', street: 'de Lorimier' };
    for (const s of ['4500 Lorimier', '4500 de Lorimier', 'Lorimier, le 4500', '4500 delorimier']) expect(leakIs(f, s).leak, s).toBe(true);
    expect(leakIs(f, '[n°] Lorimier')).toMatchObject({ leak: false, nameOnly: true });
  });
  it('a civic of 4 or 5 digits written with a period or a comma of thousands (« 4.500 », « 4,500 », « 12.340 »)', () => {
    expect(leakIs({ id: 0, in: 'x', civic: '4500', street: 'papineau' }, '4.500 papineau').leak).toBe(true);
    expect(leakIs({ id: 0, in: 'x', civic: '4500', street: 'papineau' }, 'papineau, au 4,500').leak).toBe(true);
    expect(leakIs({ id: 0, in: 'x', civic: '12340', street: 'cavendish' }, '12.340 Cavendish').leak).toBe(true);
    // never a decimal that is no thousands (« 4.5 L », « 45.00 $ »)
    expect(leakIs({ id: 0, in: 'x', civic: '4500', street: 'papineau' }, 'papineau, 45.00 $').leak).toBe(false);
  });
});
