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
import { scrubText, scrubDeep, own, setRegionStreets, setKnownStreets } from '../../../supabase/functions/muse/scrub';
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
    // (round 8, ERRATA 42 P2: a text that is only « le 7 » hides its number too)
    expect(body(V6.find((f) => f.id === 10)!)).toBe(`c'est sur ${R}\nle ${N}`);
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
  it('never a town (the area, §12) — but after « sur / su / on », with a type or before a direction (ERRATA 42 P6, round 8: scrub-round8.test.ts); a deny-list name (make, model, brand, colour, common word) only with a type, on file, or after a marker with a capital', () => {
    for (const s of ['Je suis à Laval', 'Longueuil est loin', 'la Civic grise est prête', 'sur la table', 'sur place', 'sur la golf de Marc']) expect(scrubText(s), s).toBe(s);
    // « sur » right before a car, a brand or a colour that is a street, in lower case: a street (fix7's own forms)
    for (const s of ['sur wagner demain', 'on est sur avalon', 'sur rouge']) expect(scrubText(s), s).toContain(R);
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

describe('ERRATA 37 (net 1): verify6\'s three plausible classes closed in the number rules too', () => {
  it('(H) a count agrees: 1 + a singular, 2 or more + a plural or an invariable noun; « le 7 porte », « au 8 garage » are no counts', () => {
    expect(leaky([1, 19, 46, 60])).toEqual([]);
    for (const [s, out] of [['sur wagner le 7 porte de cote svp', `sur ${R} le ${N} porte de cote svp`], ['au 8 garage blanc', `au ${N} garage blanc`],
      ['au 4 porte arrière', `au ${N} porte arrière`], ['5 camion blanc devant', `${N} camion blanc devant`], ['I\'m on wagner, 7 garage door', `I'm on wagner, ${N} garage door`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
    for (const s of ['1 pneu à changer', '4 pneus d\'hiver', '2 Civic et 1 Corolla', '3 RAV4 à faire', '2 rendez-vous demain', '1 auto grise', '3 autos grises', '2 portes avant',
      '10 jobs aujourd\'hui', '2 Michelin X-Ice']) {
      expect(scrubText(s), s).toBe(s);
    }
  });
  it('(U) a unit word glued to its number is split before every layer and the number hidden; a unit word is never a model code', () => {
    expect(leaky([17, 18, 19, 20, 21])).toEqual([]);
    for (const [s, out] of [['12 dunlop app3, sonnez fort', `${N} dunlop app ${N}, sonnez fort`], ['12 golf apt2 en arrière', `${N} golf apt ${N} en arrière`],
      ['chez nous: rue Lincoln, unité3', `chez nous: ${R}, unité ${N}`], ['log4', `log ${N}`], ['suite5', `suite ${N}`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('a lone local half of a postal code (« 2P3 ») is « [code] », never « 4x4 », « 2x4 »; two texts of a postal code no longer give it whole (#54)', () => {
    expect(leaky([54])).toEqual([]);
    for (const [s, out] of [['2P3', '[code]'], ['le code finit par 2p3', 'le code finit par [code]']] as const) expect(scrubText(s), s).toBe(out);
    for (const s of ['un 4x4 noir', '2x4 de cèdre', 'huile 5W30', 'Ram 1500 4x4']) expect(scrubText(s), s).toBe(s);
  });
  it('every enclosed or circled digit block → ASCII (U+2460–24FF with the double-circled U+24F5–24FE, U+2776–2793, U+1F100–1F10C)', () => {
    expect(leaky([48])).toEqual([]);
    expect(scrubText('⓸⓹⓪⓪ papineau')).toBe('[adresse]');
    expect(scrubText('⓵⓶ fleury')).toBe('[adresse]');
  });
});

describe('ERRATA 38 (net 1): « reste », « je suis à », « à / vers » + a 24-hour time, the Damerau distance', () => {
  it('« reste » is « lives »: money only in « il reste N », « reste à payer », « reste N à payer » or with a currency; else a strong lead', () => {
    expect(leaky([39, 42])).toEqual([]);
    for (const s of ['il reste 40 à payer', 'il me reste 120', 'reste à payer 120', 'reste 40 à payer', 'reste 40 $', 'il reste 2 places']) expect(scrubText(s), s).toBe(s);
    for (const [s, out] of [['client reste 1430 jarri', `client reste [adresse]`], ['je reste 12', `je reste ${N}`], ['reste 40', `reste ${N}`]] as const) expect(scrubText(s), s).toBe(out);
  });
  it('« je suis à / on est à / c\'est à / chez nous à » + a number is a lead, never a time unless written « h » or « : »', () => {
    expect(leaky([41, 45])).toEqual([]);
    for (const [s, out] of [['je suis à 1215 beaubein', `je suis à ${N} ${R}`], ['on est à 1450', `on est à ${N}`], ["c'est a 12", `c'est a ${N}`], ['chez nous à 1145', `chez nous à ${N}`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
    for (const s of ['je suis à 10 h', 'on est à 14:30', 'je suis à 5 minutes', "c'est à 15 km", 'on est à 100 %']) expect(scrubText(s), s).toBe(s);
  });
  it('« à / vers » + a 4-digit 24-hour time stays only when no street, near-match or street type follows within 3 words', () => {
    expect(leaky([44])).toEqual([]);
    for (const s of ['vers 1430 si possible', 'à 0730 demain matin', 'arrive vers 1430 pour le diagnostic']) expect(scrubText(s), s).toBe(s);
    for (const [s, out] of [['vers 1430 juste à côté de Fleury', `vers ${N} juste à côté de ${R}`], ['vers 1430 en face de la rue Garnier', `vers ${N} en face de la ${R}`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('the near-match reads the Damerau distance: two neighbouring letters swapped count as one edit (« beaubein »)', () => {
    for (const [s, out] of [['facture 1215 beaubein', `facture ${N} beaubein`], ['sur beaubein', `sur ${R}`], ['facture 1215 papienau', `facture ${N} papienau`]] as const) expect(scrubText(s), s).toBe(out);
  });
});

describe('verify6\'s rare forms a closed rule closes (ERRATA 35, 41 c), each with its rule', () => {
  it('the count-list exception holds only when the other count is a car, a brand or a colour too (#30–34)', () => {
    expect(leaky([30, 31, 32, 33, 34])).toEqual([]);
    for (const s of ['2 Golf et 1 Jetta', '3 Corolla grises et 2 Civic noires', '2 grises et 1 noire']) expect(scrubText(s), s).toBe(s);
  });
  it('a car\'s year after the car\'s words keeps only before a colour, a trim or no name of the list — never before another make or model (#35, #37, #38)', () => {
    expect(leaky([35, 37, 38])).toEqual([]);
    for (const s of ['Civic 2012 grise', 'Honda Civic 2018 Sport', 'Silverado 2019 LT', 'Ford F-150 2018 Lariat']) expect(scrubText(s), s).toBe(s);
  });
  it('a typo of a street glued to its civic is that street (#58 « 12lajeunese »); a code glued stays (« 62TE », « 4MATIC », « 5W30 »)', () => {
    expect(leaky([58])).toEqual([]);
    for (const s of ['transmission 62TE', 'Mercedes 4MATIC', 'huile 5W30']) expect(scrubText(s), s).toBe(s);
  });
  it('« condo » and « chambre » are unit words (#22, #23)', () => {
    expect(leaky([22, 23])).toEqual([]);
    for (const [s, out] of [['Dunlop, condo 12', `Dunlop, condo ${N}`], ['chambre 4', `chambre ${N}`]] as const) expect(scrubText(s), s).toBe(out);
  });
});

describe('ERRATA 40 (1): dates — the server\'s own words are never scrubbed; a day right before a month is a date', () => {
  it('fix6\'s days.ts: a job\'s `day_words` and a moment\'s words, every month (Rue Janvier, Rue Mars, Rue Juillet, Chemin des Sept are streets of the region)', () => {
    for (const s of ['lundi 4 janvier', 'jeu. 4 mars · 13 h – 17 h · avec le camion', 'jeudi 4 mars', 'dimanche 4 juillet', 'sam. 4 sept. · 13 h – 17 h · avec le camion',
      'jeudi 31 décembre', 'Thu, Mar 4', 'Sunday, July 4']) {
      expect(scrubText(s), s).toBe(s);
    }
  });
  it('in free text, a day 1–31 or « 1er » right before a month name is a date, even a month that is a street (verify6 price #21)', () => {
    for (const s of ['Rendez-vous déplacé au 9 janvier, rue Saint-Denis', 'le 1er mars', 'du 3 au 7 juillet', 'revenir le 12 sept. pour les pneus']) {
      expect(scrubText(s).replace('[rue]', 'rue Saint-Denis'), s).toBe(s);
    }
    // never after a strong lead or a unit word
    for (const [s, out] of [["j'habite au 9 janvier", `j'habite au ${N} janvier`], ['app 9 janvier', `app ${N} janvier`]] as const) expect(scrubText(s), s).toBe(out);
  });
  it('words the server built (`own`) reach Meta as written, whatever they hold; free text beside them is scrubbed', () => {
    const r = scrubDeep({ day_words: own('samedi 4 janvier'), when: own('13 h – 17 h (près de 4500 Papineau)'), notes: '4500 papineau' }) as Record<string, string>;
    expect(r).toEqual({ day_words: 'samedi 4 janvier', when: '13 h – 17 h (près de 4500 Papineau)', notes: '[adresse]' });
    expect(JSON.stringify({ w: own('jeu. 17 déc.') })).toBe('{"w":"jeu. 17 déc."}');
  });
});

describe('ERRATA 41 (round 7): the price won back — closed contexts, each under the street veto', () => {
  it('a day said bare as a date: after « avant / après / pour / dès / depuis / d\'ici le », « jusqu\'au », or before « pour / si / ou / et… »', () => {
    for (const s of ['2 Silverado et 1 Sierra à faire avant le 20, priorité aux freins', 'Garde la Jetta blanche jusqu\'au 15, il revient de voyage',
      'Mme Tremblay : revenir le 18 pour les pneus d\'hiver', 'c\'est pour le 22 si possible', 'dès le 3, on ouvre']) {
      expect(scrubText(s), s).toBe(s);
    }
    // the veto still beats it; a small civic a word follows stays hidden
    for (const [s, out] of [['avant le 20 rue Fleury', 'avant le [adresse]'], ['le 7 porte de côté', `le ${N} porte de côté`], ['pour le 12 cartie', `pour le ${N} cartie`]] as const) expect(scrubText(s), s).toBe(out);
  });
  it('a service\'s price said bare: right after the service, or « pour (le / la / l\') » the service after it; « budget (environ) »', () => {
    for (const s of ['Alignement 129, rotation 39, total 168 avant taxes', 'Est-ce que 95 pour l\'inspection c\'est le prix final?', 'Prix donné : 129 pour l\'alignement, 89 pour la rotation',
      'Démarreur 289 + pose 120', 'budget environ 800']) {
      expect(scrubText(s), s).toBe(s);
    }
    expect(scrubText('Alignement 1290 papineau')).toBe('Alignement [adresse]');
  });
  it('what a small number counts: a participle (« 4 posés »), « en stock », a ratio (« 7 fois sur 10 »), a rate (« 2 par cylindre »), a weekday (« 4 lundi »), « à » + a town; an object\'s own number (« pont 2 », « clé numéro 7 »)', () => {
    for (const s of ['Pneus 245/60R18 Michelin Defender, 4 posés, balancement 60', 'Pneus 215/55R17 Bridgestone Blizzak, 4 en stock au garage', 'Changer le filtre à air 7 fois sur 10 ça règle le problème',
      'Ram 1500 2022 : 5,7 L Hemi, 16 bougies (2 par cylindre)', 'On a 12 rendez-vous cette semaine, 4 lundi', 'j\'ai 3 rendez-vous à Laval et 2 à Longueuil, lequel en premier ?',
      'Mettre l\'auto sur le pont 2 après la job', 'Clé numéro 7 dans la boîte', 'Batterie 650 CCA groupe 35 posée']) {
      expect(scrubText(s), s).toBe(s);
    }
    // a rate never before a street (« 12 par fleury »: no rate, a word follows: hidden)
    expect(scrubText('12 par fleury')).toBe(`${N} par fleury`);
  });
  it('a person\'s name or a brand before a bare small number is no street mention (« Fred a fait 6 vidanges, Marc 4 », « Michelin Defender, 4 posés »)', () => {
    for (const s of ['Fred a fait 6 vidanges, Marc 4', 'Pneus Michelin Defender, 4 posés']) expect(scrubText(s), s).toBe(s);
  });
});
describe('ERRATA 41 (round 7): part numbers, a job\'s number, a 3-digit count', () => {
  it('« pièce numéro 52-4471 », « ampoule 9005 », « Job 1234 terminée », « 120 jobs en novembre »; the veto still beats them', () => {
    for (const s of ['Pièce numéro 52-4471 à commander', '1 ampoule H11 et 2 ampoules 9005', 'Clignotant arrière gauche brûlé, 1 ampoule 7443', 'Job 1234 terminée, facture envoyée',
      'Fais la facture de la job 1234', 'On a fait 120 jobs en novembre']) {
      expect(scrubText(s), s).toBe(s);
    }
    for (const [s, out] of [['ampoule 4500 papineau', 'ampoule [adresse]'], ['job 1234 cartie', `job ${N} cartie`]] as const) expect(scrubText(s), s).toBe(out);
  });
});
describe('ERRATA 41 (round 7): a part number is no phone and no position', () => {
  it('« Denso 280-0367 », « Brembo 09.9772.11 »; a phone and a position stay hidden', () => {
    for (const s of ['Démarreur Denso 280-0367 commandé, 289 + pose 120', 'Rotor avant gauche Brembo 09.9772.11, plaquettes Akebono ACT1210']) expect(scrubText(s), s).toBe(s);
    for (const [s, out] of [['appelle au 280-0367', 'appelle au [téléphone]'], ['45.53129, -73.65446', '[position], [position]'], ['Denso 514 555-1234', 'Denso [téléphone]']] as const) expect(scrubText(s), s).toBe(out);
  });
});
describe('fix7\'s own white-box forms against round 7 (muse/reports/fix7-proofs/adv7-forms.json): the plausible ones closed', () => {
  it('« sur » + a car, a brand or a colour that is a street, in lower case, then the small civic in the next text', () => {
    for (const [texts, civic, street] of [[["c'est sur wagner", 'le 7'], '7', 'wagner'], [['on est sur avalon', 'le 12'], '12', 'avalon'], [['sur golf', '#9'], '9', 'golf'],
      [["j'habite sur lincoln", 'le 12'], '12', 'lincoln'], [['sur rouge', 'le 5'], '5', 'rouge']] as const) {
      const f = { id: 0, in: texts.join('\n'), real: 'plausible', civic, street };
      const out = texts.map((t) => scrubText(t)).join('\n');
      expect(leakIs(f, out).leak, `${JSON.stringify(texts)} → ${JSON.stringify(out)}`).toBe(false);
    }
    // a day before « sur » and a name is where, not when
    expect(scrubText('pour le 12 sur Zorblatt')).toBe(`pour le ${N} sur Zorblatt`);
  });
});
