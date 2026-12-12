// Round 10 (ERRATA-v2 61, the one closed privacy rule of the polish round, measured like ERRATA 51): rule (g) of net 2 — a
// text that is ONLY a street's name — also accepts a landmark phrase beside the name: « en face du / près du / à côté du /
// proche du / pas loin du » and ONE word. It closes verify9b's plausible « Beaubien en face du parc » / « le 9 avant midi
// svp » (v23's family with a landmark instead of a floor) and the two-text « est » twin round 9b opened (« Fleury est près du
// parc » / « le 12 avant midi »). Measured (muse/reports/fix10-proofs/g61-*): every corpus byte-identical but one white-box
// text that gains its « [rue] » (verify7 w10); the price on names is the floor's (ERRATA 51): « Martin en face du parc » →
// « [rue] en face du parc ». The ONE-text shapes (« Fleury est près du parc, le 12 avant midi ») are not « only a name »:
// they stay on the FINAL residual list. Each text is scrubbed ALONE, read by tests/fixtures/leaks.mjs.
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

describe('ERRATA 61: rule (g) also accepts a landmark phrase beside the name (en face du, près du, à côté du, proche du, pas loin du + a word)', () => {
  it('verify9b\'s plausible « Beaubien en face du parc » / « le 9 avant midi svp » no longer leaks (the street goes)', () => {
    expect(leaks(['Beaubien en face du parc', 'le 9 avant midi svp'], '9', 'Beaubien')).toBe(false);
    expect(leaks(['Beaubien, en face du parc', 'le 9 avant midi svp'], '9', 'Beaubien')).toBe(false);
  });
  it('the « est » twin round 9b opened (two texts) no longer leaks: « Fleury est près du parc » / « le 12 avant midi »', () => {
    expect(leaks(['Fleury est près du parc', 'le 12 avant midi'], '12', 'Fleury')).toBe(false);
    expect(leaks(['Beaubien est en face du parc', 'le 9 avant midi svp'], '9', 'Beaubien')).toBe(false);
  });
  it('each phrase of the list hides the name, the phrase stays', () => {
    for (const [s, out] of [['Beaubien en face du parc', `${R} en face du parc`], ['Fleury près du métro', `${R} près du métro`],
      ['Masson à côté du dépanneur', `${R} à côté du dépanneur`], ['Garnier proche du parc', `${R} proche du parc`],
      ['Beaubien pas loin du parc', `${R} pas loin du parc`], ['Fleury est près du parc', `${R} est près du parc`],
      ['c\'est Masson, en face du parc svp', `c'est ${R}, en face du parc svp`]]) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('anything else beside the name is not (g): a title, a verb, more words, a phrase not in the list, a number for the word', () => {
    for (const s of ['Mme Fleury en face du parc', 'Fleury attend en face du parc', 'Fleury est près du parc avec le camion',
      'Fleury en face de l’école', 'Fleury près de la caisse', 'Fleury en face du', 'Fleury près du 12 avril']) {
      expect(scrubText(s).startsWith(R), `${s} → ${scrubText(s)}`).toBe(false);
    }
  });
  it('the price, as ERRATA 51\'s floor: a person\'s name alone with a landmark phrase becomes « [rue] » (« Martin en face du parc »)', () => {
    expect(scrubText('Martin en face du parc')).toBe(`${R} en face du parc`);
    expect(scrubText('Julie attend en face du parc')).toBe('Julie attend en face du parc');
  });
  it('still on the FINAL residual list (one text, the civic as a bare date with words after it; a phrase with « de la / de l\' »)', () => {
    expect(leaks(['Fleury près du parc, le 12 avant midi'], '12', 'Fleury')).toBe(true);
    expect(leaks(['Fleury est près du parc, le 12 avant midi'], '12', 'Fleury')).toBe(true);
    expect(leaks(['Fleury est en haut, le 12 avant midi'], '12', 'Fleury')).toBe(true);
    expect(leaks(['Beaubien en face de l’école', 'le 9 avant midi svp'], '9', 'Beaubien')).toBe(true);
  });
});
