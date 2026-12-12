// Round 7 (ERRATA-v2 36–40): TWO NETS. A leak needs a civic AND its street; until round 6 only the number side was guarded,
// so every exception that keeps a number (a count, a car, a date, a second text) was a hole. Net 2: a street MENTION becomes
// « [rue] » (towns never: a town is the area, §12) — a closed list (a) a type and its name, (b) a street on file that is no
// everyday word, (c) a marker or a strong lead then a name of the region, (d) a name then a direction, (e) a corner, (f) a
// name then a small number nothing explains, (g) a text that is only a name. Net 1 (the number rules) stays, ERRATA 31
// withdrawn; ERRATA 37 (counts agree, glued units split, a lone « 2P3 », enclosed digits) and 38 (« reste », « je suis à »,
// « à / vers » + a 24-hour time, the Damerau distance) tighten it. verify6's 60 forms (tests/fixtures/privacy-forms.json
// `v6`): each text of a form scrubbed ALONE (as each message, note or field is), the outputs in ONE Meta body, read by
// tests/fixtures/leaks.mjs.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import forms from '../../../tests/fixtures/privacy-forms.json';
import { REGION_STREETS } from '../../../supabase/functions/muse/data/region-streets';
import { scrubText, setRegionStreets, setKnownStreets } from '../../../supabase/functions/muse/scrub';
// @ts-ignore: plain JavaScript shared with the stack's tests (no types)
import { leakOf } from '../../../tests/fixtures/leaks.mjs';

const N = '[n°]', R = '[rue]';
type F6 = { id: number; in: string; real: string; msgs?: string[]; fields?: Record<string, string>; civic?: string; street?: string; unit?: string; postal?: string; phone?: string };
const V6 = (forms as unknown as { v6: { forms: F6[] } }).v6.forms;
const leakIs = leakOf as (f: F6, out: string) => { leak: boolean; why: string[] };
/** what ONE Meta body holds of a form: each of its texts scrubbed alone */
const body = (f: F6) => (f.msgs ?? (f.fields ? Object.values(f.fields) : [f.in])).map((t) => scrubText(t)).join('\n');
/** the forms of these ids that still leak, with what Meta would get */
const leaky = (ids: readonly number[]) => V6.filter((f) => ids.includes(f.id)).map((f) => ({ f, out: body(f) })).filter(({ f, out }) => leakIs(f, out).leak)
  .map(({ f, out }) => `#${f.id} ${JSON.stringify(f.in)} → ${JSON.stringify(out)}`);

beforeAll(() => { setRegionStreets(REGION_STREETS); });
afterAll(() => { setRegionStreets(''); });
afterEach(() => { setKnownStreets([]); });

describe('ERRATA 36 (net 2): verify6\'s forms a street MENTION closes, whatever the other texts say', () => {
  it('(M) the street and the small civic in two texts of one conversation (#9–13): each text\'s mention is hidden', () => {
    expect(leaky([9, 10, 11, 12, 13])).toEqual([]);
    expect(body(V6.find((f) => f.id === 10)!)).toBe(`c'est sur ${R}\nle 7`);
  });
  it('(H) a small civic before a count-list word in a text that names its street (#2–8, #57, #59)', () => {
    expect(leaky([2, 3, 4, 5, 6, 7, 8, 57, 59])).toEqual([]);
  });
  it('rare: a bare street then the small civic (#23–29), the street named beyond the veto\'s two words (#39–41), two fields of a job (#15)', () => {
    expect(leaky([15, 23, 24, 25, 26, 27, 28, 29, 39, 40, 41])).toEqual([]);
  });
});

describe('ERRATA 36: what a street mention is — a closed list', () => {
  it('(a) a street type and its name (its civic or its unit attached: still « [adresse] »)', () => {
    for (const [s, out] of [['Je suis sur la rue des Érables à Laval', `Je suis sur la ${R} à Laval`], ['rue Garnier', R], ['chez nous: rue Lincoln, unité 3', `chez nous: ${R}, unité ${N}`],
      ['on est sur le boulevard Saint-Laurent coin Rachel', `on est sur le ${R} coin ${R}`], ['55 rue Garnier', '[adresse]'], ['Quelle rue? Lajeunesse', `Quelle rue? ${R}`],
      ['I live on Elm Street', `I live on ${R}`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('(b) a street on file that is no everyday word, anywhere; an everyday one only after a marker', () => {
    setKnownStreets(['55 rue Tillemont, Montréal', '12 rue de la Montagne, Montréal']);
    expect(scrubText('tillemont, la maison bleue')).toBe(`${R}, la maison bleue`);
    expect(scrubText('la montagne est belle')).toBe('la montagne est belle');
    expect(scrubText('sur la Montagne, le 12')).toBe(`sur la ${R}, le 12`);
  });
  it('(c) « sur / on / coin / au coin de / au bout de / en face de / près de / proche de / à côté de / derrière » or a strong lead, then a name of the region or a near-match', () => {
    for (const [s, out] of [['sur Fleury', `sur ${R}`], ['on est sur beaubien', `on est sur ${R}`], ['au bout de Garnier, le 6', `au bout de ${R}, le 6`],
      ['juste à côté de Fleury', `juste à côté de ${R}`], ['en face de Masson', `en face de ${R}`], ['proche de Beaubien', `proche de ${R}`], ['derrière Masson', `derrière ${R}`],
      ["J'habite Wagner, numéro 12", `J'habite ${R}, numéro 12`], ['my address is Wagner, 7', `my address is ${R}, 7`], ["I'm on Wagner", `I'm on ${R}`],
      ['sur belechasse', `sur ${R}`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('(d) a name then a direction; (e) a corner; (g) a text that is only a name', () => {
    for (const [s, out] of [['Bonjour, on est sur Fleury est', `Bonjour, on est sur ${R}`], ['Fleury ouest, la maison bleue', `${R}, la maison bleue`],
      ['Fleury/Lajeunesse, le 8', `${R}/${R}, le 8`], ['coin Beaubien et Lajeunesse', `coin ${R} et ${R}`], ['Lajeunesse', R], ["c'est Lajeunesse :)", `c'est ${R} :)`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('(f) a name then « # / no / n° / numéro / le / au » and a small number, or a small number nothing explains', () => {
    for (const [s, out] of [['Wagner, le 12 :)', `${R}, le 12 :)`], ['Wagner #12', `${R} #12`], ['Fleury, 4 :)', `${R}, 4 :)`], ['Garnier au 14', `${R} au ${N}`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('never a town (the area, §12); a deny-list name (make, model, brand, colour, common word) only with a type, on file, or after a marker with a capital', () => {
    for (const s of ['Je suis à Laval', 'sur Laval', 'Longueuil est loin', 'sur wagner demain', 'la Civic grise est prête', 'sur la table', 'sur place']) expect(scrubText(s), s).toBe(s);
    expect(scrubText('sur Wagner demain')).toBe(`sur ${R} demain`);
  });
  it('a person\'s name after a title is no street (« Mme Fleury le 14 »)', () => {
    for (const s of ['Rappeler Mme Fleury le 14', 'M. Garnier au 12 décembre']) expect(scrubText(s), s).toBe(s);
  });
});

describe('ERRATA 31 withdrawn: a small number in a text that names a street keeps its fate by net 1 alone', () => {
  it('verify6\'s price text #9, fix6\'s #1: the street is hidden, the days stay; a count list, a vehicle\'s number stay', () => {
    for (const [s, out] of [['Bonjour, je suis sur la rue Beaubien, est-ce que vous pouvez venir le 22 ou le 23 ?', `Bonjour, je suis sur la ${R}, est-ce que vous pouvez venir le 22 ou le 23 ?`],
      ['Bonjour, on est sur la rue Wagner, vous pouvez passer le 14 ?', `Bonjour, on est sur la ${R}, vous pouvez passer le 14 ?`],
      ['sur Wagner, 2 ou 3 jours', `sur ${R}, 2 ou 3 jours`], ['Je suis à Laval, camion 2', 'Je suis à Laval, camion 2']] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('a small civic a word follows is still hidden (ERRATA 27a): « On est sur Wagner. Le 12, porte de côté. »', () => {
    expect(scrubText('On est sur Wagner. Le 12, porte de côté.')).toBe(`On est sur ${R}. Le ${N}, porte de côté.`);
  });
});
