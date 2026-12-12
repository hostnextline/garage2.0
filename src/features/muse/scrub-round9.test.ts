// Round 9 (ERRATA-v2 47–49, the LAST privacy round: fold-in only): verify8's white-box forms (tests/fixtures/privacy-forms.json
// `v8`, 30 forms written against round 8's two nets) and fix8's own (`x8`, 24 forms), and the closed rules the lead adopted from
// what verify8 and fix8 measured. ERRATA 47: verify8's prototype R1 (net 2's (f) reads up to 12 words after a name for a marked
// small number that ends the text; an ordinal, a count or a hidden word does not stop it), R2 (the words that name a civic,
// « apartment / apartamento » as unit words, a bare date or « N qui » before a house word), R3 (a numbered street « la 4e
// avenue » is a mention), and its exception (a name right after a person word is a person's). Each text of a form is scrubbed
// ALONE (as each message, note or field is), the outputs in ONE Meta body, read by tests/fixtures/leaks.mjs; nothing on file,
// then the form's street on file.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import forms from '../../../tests/fixtures/privacy-forms.json';
import { REGION_STREETS } from '../../../supabase/functions/muse/data/region-streets';
import { scrubText, setRegionStreets, setKnownStreets } from '../../../supabase/functions/muse/scrub';
// @ts-ignore: plain JavaScript shared with the stack's tests (no types)
import { leakOf } from '../../../tests/fixtures/leaks.mjs';

const N = '[n°]', R = '[rue]';
type F = { id: string; place: string; cat: string; real: string; in: string; msgs?: string[]; civic?: string; street: string; unit?: string };
const FX = forms as unknown as { v8: { forms: F[] }; x8: { forms: F[] } };
const ALL = [...FX.v8.forms, ...FX.x8.forms];
const leakIs = leakOf as (f: F, out: string) => { leak: boolean; why: string[] };
/** what ONE Meta body holds of a form: each of its texts scrubbed alone */
const body = (f: F) => (f.msgs ?? [f.in]).map((t) => scrubText(t)).join('\n');
/** the ids of these forms that still leak (nothing on file, then the form's street on file) */
function leakyIds(ids: readonly string[]): string[] {
  const out = new Set<string>();
  for (const f of ALL.filter((g) => ids.includes(g.id))) {
    for (const onFile of [false, true]) {
      setKnownStreets(onFile ? [`${(f.civic ?? '1').replace(/\D/g, '') || '1'} rue ${f.street}, Montréal`] : []);
      if (leakIs(f, body(f)).leak) out.add(f.id);
    }
  }
  setKnownStreets([]);
  return [...out];
}
const ids = (list: F[], real?: string) => list.filter((f) => !real || f.real === real).map((f) => f.id);

beforeAll(() => { setRegionStreets(REGION_STREETS); });
afterAll(() => { setRegionStreets(''); });
afterEach(() => { setKnownStreets([]); });

describe('ERRATA 47: verify8\'s white-box forms (privacy-forms.json `v8`)', () => {
  it('the plausible ones R1–R3 close: only v23 (« Fleury en haut » / « le 12 avant midi svp », a bare date by design: verify8\'s own prototype left it) still leaks', () => {
    expect(leakyIds(ids(FX.v8.forms, 'plausible'))).toEqual(['v23']);
  });
  it('the rare ones R2 closes (v25 « apartamento 3 », v26 / v27 « le N avec la porte verte »)', () => {
    expect(leakyIds(['v25', 'v26', 'v27'])).toEqual([]);
  });
});

describe('ERRATA 47 R1: (f) reads up to 12 words after the name for a marked small number that ENDS the text', () => {
  it('the one-text forms: a description, an ordinal, a count or a cross street between the name and « le N » no longer hide the street (the street goes: one net is enough)', () => {
    for (const [s, out] of [['Fleury, en haut du dépanneur, le 12', `${R}, en haut du dépanneur, le 12`], ['Masson, deuxième étage, porte de côté, le 9', `${R}, deuxième étage, porte de côté, le 9`],
      ['Bruit dans les freins. Fleury, la maison avec le balcon bleu, numéro 12', `Bruit dans les freins. ${R}, la maison avec le balcon bleu, numéro 12`],
      ['Garnier, au 2e, le 6', `${R}, au 2e, le 6`], ['Beaubien, 3 maisons après le coin, le 9', `${R}, 3 maisons après le coin, le 9`],
      ["It's Wagner, the white house with the porch, number 7", `It's ${R}, the white house with the porch, number 7`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('« number », « c\'est », « it\'s », « civique » mark a number too', () => {
    for (const [s, out] of [["Fleury pis le numéro c'est 12", `${R} pis le numéro c'est ${N}`], ['Wagner, number 7', `${R}, number 7`]] as const) expect(scrubText(s), s).toBe(out);
  });
  it('beyond 3 words, a number that does not end the text, or a date, keeps the name', () => {
    for (const s of ['Martin a appelé ce matin, il confirme le 12 pour les pneus', 'Fleury fermé le 1er juillet, ouvert le 2 décembre', 'Gagnon a laissé un message hier soir pour le 12 avant midi']) {
      expect(scrubText(s), s).not.toContain(R);
    }
  });
});

describe('ERRATA 47 R2: the words that name a civic, two unit words, a house word after a bare date', () => {
  it('« numéro civique », « no civique », « le numéro c\'est », « house number », « street number », « the number is » + a number → « [n°] », whatever follows', () => {
    for (const [s, out] of [['numéro civique 12', `numéro civique ${N}`], ['Rue Gilford, numéro civique 1567. Fuite', `${R}, numéro civique ${N}. Fuite`], ["le numéro c'est 9", `le numéro c'est ${N}`],
      ['mon numéro est 45 pour la vidange', `mon numéro est ${N} pour la vidange`], ['house number 12', `house number ${N}`], ['street number 7, the blue one', `street number ${N}, the blue one`],
      ['the number is 22', `the number is ${N}`], ['civique : 8', `civique : ${N}`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('a text that is only « número / c\'est / it\'s » and a small number (the second text of a thread)', () => {
    for (const [s, out] of [['número 68', `número ${N}`], ["c'est 14", `c'est ${N}`], ["it's 12", `it's ${N}`], ['C’est 14 !', `C’est ${N} !`]] as const) expect(scrubText(s), s).toBe(out);
  });
  it('« apartment / apartamento / departamento / apto » are unit words (ERRATA 30), glued too', () => {
    for (const [s, out] of [['apartment 12', `apartment ${N}`], ['apartamento 3', `apartamento ${N}`], ['departamento 4, por favor', `departamento ${N}, por favor`], ['apto 7', `apto ${N}`],
      ['apartment12', `apartment ${N}`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('a bare day, or « N qui », with a house word within 6 words after it is where someone lives', () => {
    for (const [s, out] of [['le 12 avec la porte verte', `le ${N} avec la porte verte`], ['le 6 qui a le balcon bleu', `le ${N} qui a le balcon bleu`],
      ["c'est le 12 avec la porte verte", `c'est le ${N} avec la porte verte`], ['the 9 with the green door', `the ${N} with the green door`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
    // without a house word, a bare day is still a date (round 7's price)
    for (const s of ['revenir le 18 pour les pneus', 'le 12 avant midi svp', 'pour le 22 si possible', "c'est le 3 qui est brisé"]) expect(scrubText(s), s).toBe(s);
  });
  it('« N pour la vidange » is no price right after « au / at / chez »', () => {
    expect(scrubText('au 12 pour la vidange')).toBe(`au ${N} pour la vidange`);
    for (const s of ["95 pour l'inspection", "Alignement 129, 95 pour l'inspection"]) expect(scrubText(s), s).toBe(s);
  });
});

describe('ERRATA 47\'s exception reopens one rare form of verify7 (accepted by the lead\'s own rule, listed in docs/ARCHITECTURE.md)', () => {
  it('w04 « Client Garnier le 6 ou le 8, demander au client lequel »: « Client » makes Garnier a person; 6 is a list', () => {
    const v7 = (forms as unknown as { v7: { forms: F[] } }).v7.forms.find((f) => f.id === 'w04')!;
    expect(v7.in).toBe('Client Garnier le 6 ou le 8, demander au client lequel');
    expect(leakIs(v7, scrubText(v7.in)).leak).toBe(true);
  });
});

describe('ERRATA 47 R3: a numbered street is a mention (« la 4e avenue », « 1re Avenue », « 10e Rue », « 6th avenue »)', () => {
  it('the ordinal and its type become « [rue] »', () => {
    for (const [s, out] of [['Je suis sur la 4e avenue', `Je suis sur la ${R}`], ['la 1re avenue à Lachine', `la ${R} à Lachine`], ['10e Rue, Laval-Ouest', `${R}, Laval-Ouest`],
      ['on the 6th avenue', `on the ${R}`], ['32e Avenue Nord', R]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
    for (const s of ['au 2e étage', 'la 3e fois', '2e rendez-vous']) expect(scrubText(s), s).toBe(s);
  });
});

describe('ERRATA 47: a name right after a person word is a person\'s, never a street for (f) (client, cliente, M., Mme, Mlle, monsieur, madame, Mr, Mrs, Ms, Dr, rappeler, appeler, texter, contacter, call, text, technicien, tech)', () => {
  const SUR = ['Tremblay', 'Gagnon', 'Roy', 'Côté', 'Bouchard', 'Gauthier', 'Morin', 'Lavoie', 'Fortin', 'Fleury', 'Garnier', 'Masson', 'Martin', 'Bélanger', 'Lapointe'];
  const FIRST = ['Marc', 'Julie', 'Pierre', 'Martin', 'Sylvie', 'Louise', 'Jean', 'Nathalie', 'Luc', 'Isabelle'];
  it('the names probe: « Rappeler X le 12 pour la vidange », « Client X, Civic grise, freins avant, revenir le 14 » keep the name', () => {
    for (const w of [...SUR, ...FIRST]) {
      for (const s of [`Rappeler ${w} le 12 pour la vidange`, `Client ${w}, Civic grise, freins avant, revenir le 14`, `appeler ${w} le 9 svp`, `texter ${w} demain, au plus tard le 15`,
        `Contacter ${w} le 22 pour la soumission`, `call ${w} on the 12th`, `Tech ${w} le 12 sur la route`, `Cliente ${w} le 3 avant midi`]) {
        expect(scrubText(s), s).not.toContain(R);
      }
    }
  });
  it('a first name then a surname after the person word is one name (« Rappeler Julie Tremblay le 12 »)', () => {
    for (const s of ['Rappeler Julie Tremblay le 12 pour la vidange', 'Client Marc Fleury, revenir le 14']) expect(scrubText(s), s).not.toContain(R);
    // (round 8's « Client Garnier le 6 ou le 8 » now keeps the person: ERRATA 47 reverses P1 after a person word)
    expect(scrubText('Client Garnier le 6 ou le 8, demander au client lequel')).toBe(`Client Garnier le 6 ou le ${N}, demander au client lequel`);
  });
  it('a street with a marker, a type or a direction is still one after a person word; a name without one still goes before « le N »', () => {
    for (const [s, out] of [['Client sur Fleury le 12', `Client sur ${R} le 12`], ['Rappeler rue Fleury', `Rappeler ${R}`], ['Gagnon le 12 pour la vidange', `${R} le 12 pour la vidange`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
});
