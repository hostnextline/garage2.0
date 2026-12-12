// Round 9b (ERRATA-v2 51–53, the last privacy change; after it the privacy rounds are CLOSED). ERRATA 51: rule (g) of net 2 —
// a text that is ONLY a street's name — also accepts a floor beside the name (« en haut / en bas / upstairs / downstairs /
// au 2e / au sous-sol »), which closes verify8's v23 (« Fleury en haut » / « le 12 avant midi svp »: the last plausible form);
// its cost « Martin en haut » → « [rue] en haut » is accepted. ERRATA 52: a lower-case « est » after a name is the direction
// only when what follows is the end of the text, a sign, a number, a unit word, a town or a street type; otherwise it is the
// verb and the name stays (« Julie est en retard »). Each text is scrubbed ALONE, read by tests/fixtures/leaks.mjs.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import forms from '../../../tests/fixtures/privacy-forms.json';
import { REGION_STREETS } from '../../../supabase/functions/muse/data/region-streets';
import { scrubText, setRegionStreets, setKnownStreets } from '../../../supabase/functions/muse/scrub';
// @ts-ignore: plain JavaScript shared with the stack's tests (no types)
import { leakOf } from '../../../tests/fixtures/leaks.mjs';

const R = '[rue]';
type F = { id: string; place: string; cat: string; real: string; in: string; msgs?: string[]; civic?: string; street: string; unit?: string };
const FX = forms as unknown as { v8: { forms: F[] }; x8: { forms: F[] } };
const leakIs = leakOf as (f: F, out: string) => { leak: boolean; why: string[] };
/** does this form still leak (each of its texts scrubbed alone, in ONE body), nothing on file and with its street on file */
function leaks(id: string): boolean {
  const f = [...FX.v8.forms, ...FX.x8.forms].find((g) => g.id === id)!;
  let out = false;
  for (const onFile of [false, true]) {
    setKnownStreets(onFile ? [`${(f.civic ?? '1').replace(/\D/g, '') || '1'} rue ${f.street}, Montréal`] : []);
    if (leakIs(f, (f.msgs ?? [f.in]).map((t) => scrubText(t)).join('\n')).leak) out = true;
  }
  setKnownStreets([]);
  return out;
}

beforeAll(() => { setRegionStreets(REGION_STREETS); });
afterAll(() => { setRegionStreets(''); });
afterEach(() => { setKnownStreets([]); });

describe('ERRATA 51: rule (g) also accepts a floor beside the name (en haut, en bas, upstairs, downstairs, au 2e, au sous-sol)', () => {
  it('verify8 v23 « Fleury en haut » / « le 12 avant midi svp » no longer leaks (the street goes: one net is enough)', () => {
    expect(leaks('v23')).toBe(false);
  });
  it('a text that is only a name and a floor hides the name, with « c\'est », a direction, a type or polite words too', () => {
    for (const [s, out] of [['Fleury en haut', `${R} en haut`], ['Masson en bas', `${R} en bas`], ['Fleury upstairs', `${R} upstairs`],
      ['Garnier downstairs', `${R} downstairs`], ['Garnier au 2e', `${R} au 2e`], ['Beaubien au 3e', `${R} au 3e`], ['Masson au sous-sol', `${R} au sous-sol`],
      ["c'est Fleury en haut svp", `c'est ${R} en haut svp`], ['Fleury, en haut !', `${R}, en haut !`], ['en bas, Garnier', `en bas, ${R}`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('the price accepted by the lead: a person\'s name that is a street, alone with a floor, goes too (« Martin en haut »)', () => {
    expect(scrubText('Martin en haut')).toBe(`${R} en haut`);
    expect(scrubText('Tremblay en bas')).toBe(`${R} en bas`);
  });
  it('only those floor words: a name with any other word, a floor word alone, or after a title keeps the name', () => {
    for (const s of ['Fleury en haut du dépanneur', 'Martin en haut avec le client', 'Fleury en', 'Garnier au', 'Masson sous-sol', 'Mme Fleury en haut', 'Martin au 2e étage']) {
      expect(scrubText(s), s).not.toContain(R);
    }
  });
});
