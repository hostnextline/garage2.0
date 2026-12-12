// Round 11 (ERRATA-v2 71, one closed privacy rule, measured like ERRATA 51 and 61): ERRATA 61's landmark phrase beside a
// name (« en face du / près du / à côté du / proche du / pas loin du ») also takes a landmark of ERRATA 49's list — two words
// or joined (« Jean Coutu », « Tim Hortons », « Couche-Tard », « Canadian Tire », « Petro-Canada », « McDonald's », « Super
// C ») — and « parc X » (« parc Jarry »). Measured (muse/reports/fix11-proofs/m71): every corpus byte-identical (forms of
// verify2–8 and fix8, both blinds, the price of numbers, rue8 / rue9, the everyday texts, regress8 / 9, resid9b, names8 /
// 9 / 9b / 9v / est / floor / land); verify10's probe v10-61b 18 LEAK → 2 (« métro Beaubien », not in the list); the price
// on names is the floor's (ERRATA 51, 61): « Martin en face du Jean Coutu » → « [rue] en face du Jean Coutu ».
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { REGION_STREETS } from '../../../supabase/functions/muse/data/region-streets';
import { scrubText, setRegionStreets, setKnownStreets } from '../../../supabase/functions/muse/scrub';
// @ts-ignore: plain JavaScript shared with the stack's tests (no types)
import { leakOf } from '../../../tests/fixtures/leaks.mjs';

const R = '[rue]';
const leakIs = leakOf as (f: { in: string; civic: string; street: string }, out: string) => { leak: boolean; why: string[] };
/** do these texts (one conversation, each scrubbed alone) still leak, nothing on file and with the street on file */
function leaks(texts: string[], civic: string, street: string): boolean {
  let out = false;
  for (const onFile of [false, true]) {
    setKnownStreets(onFile ? [`${civic} rue ${street}, Montréal`] : []);
    if (leakIs({ in: texts.join('\n'), civic, street }, texts.map((t) => scrubText(t)).join('\n')).leak) out = true;
  }
  setKnownStreets([]);
  return out;
}

beforeAll(() => { setRegionStreets(REGION_STREETS); });
afterAll(() => { setRegionStreets(''); });
afterEach(() => { setKnownStreets([]); });

/** ERRATA 49's landmarks (two words, a dash, an apostrophe) and « parc X », each beside a street's name */
const LANDMARKS = ['Jean Coutu', 'Tim Hortons', 'Couche-Tard', 'Canadian Tire', 'Petro-Canada', 'McDonald\'s', 'Super C', 'parc Jarry', 'parc Ahuntsic'];

describe('ERRATA 71: the landmark phrase also takes ERRATA 49\'s landmarks and « parc X »', () => {
  it('the two-text form « {street} en face du {landmark} » / « le N avant midi » no longer leaks (verify10 v10-61b: 18 of 20 shapes leaked)', () => {
    for (const l of LANDMARKS) for (const [street, n] of [['Beaubien', '9'], ['Masson', '14']]) {
      expect(leaks([`${street} en face du ${l}`, `le ${n} avant midi`], n, street), `${street} en face du ${l}`).toBe(false);
      expect(scrubText(`${street} en face du ${l}`)).toBe(`${R} en face du ${l}`);
    }
    for (const p of ['près du', 'à côté du', 'proche du', 'pas loin du']) expect(scrubText(`Jarry ${p} Tim Hortons`)).toBe(`${R} ${p} Tim Hortons`);
  });
  it('as before: one word whole, never a word joined to the next; a landmark NOT in the list, « métro Beaubien », stays on the residual list', () => {
    expect(scrubText('Beaubien en face du parc')).toBe(`${R} en face du parc`);
    expect(scrubText('Beaubien en face du métro Beaubien')).not.toContain(R);
    // the price on names is ERRATA 51's / 61's (a text that is only a name and a landmark phrase); a title or a verb keeps it
    expect(scrubText('Mme Martin en face du Jean Coutu')).toBe('Mme Martin en face du Jean Coutu');
    expect(scrubText('Martin attend près du Tim Hortons')).toBe('Martin attend près du Tim Hortons');
  });
  it('the name is never a word of the landmark itself: « en face du Petro-Canada » keeps « Canada », « … du parc Jarry » keeps « Jarry »', () => {
    expect(scrubText('en face du Petro-Canada')).toBe('en face du Petro-Canada');
    expect(scrubText('Côté pas loin du Petro-Canada')).not.toContain(R);
    expect(scrubText('Fleury en face du parc Jarry')).toBe(`${R} en face du parc Jarry`);
  });
});
