// Round 8 (ERRATA-v2 42–45): verify7's white-box forms (tests/fixtures/privacy-forms.json `v7`, 40 forms written against
// round 7's two nets) and the closed rules the lead adopted from verify7's measured prototype. ERRATA 42: P1 ERRATA 36 (f) as
// written (after « le / au / # / n° / numéro » a small number makes the name before it a mention, whatever explains the
// number), P2 a text that is ONLY a marker and a small number → « [n°] », P3 « su / dans le bout de / en arrière de / pas
// loin de », P4 « la rue c'est X / the street is X », P5 English markers, P6 a town that is a street after « sur / su / on »,
// with a type or before a direction. Each text of a form is scrubbed ALONE (as each message, note or field is), the outputs
// in ONE Meta body, read by tests/fixtures/leaks.mjs; nothing on file, then the form's street on file (a returning
// customer's address IS on file).
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import forms from '../../../tests/fixtures/privacy-forms.json';
import { REGION_STREETS } from '../../../supabase/functions/muse/data/region-streets';
import { scrubText, setRegionStreets, setKnownStreets } from '../../../supabase/functions/muse/scrub';
// @ts-ignore: plain JavaScript shared with the stack's tests (no types)
import { leakOf } from '../../../tests/fixtures/leaks.mjs';

const N = '[n°]', R = '[rue]';
type F7 = { id: string; place: string; cat: string; real: string; in: string; msgs?: string[]; civic?: string; street: string; unit?: string };
const V7 = (forms as unknown as { v7: { forms: F7[] } }).v7.forms;
const leakIs = leakOf as (f: F7, out: string) => { leak: boolean; why: string[] };
/** what ONE Meta body holds of a form: each of its texts scrubbed alone */
const body = (f: F7) => (f.msgs ?? [f.in]).map((t) => scrubText(t)).join('\n');
/** the forms of these ids that still leak (nothing on file, then the form's street on file), with what Meta would get */
function leaky(ids: readonly string[]): string[] {
  const out: string[] = [];
  for (const f of V7.filter((g) => ids.includes(g.id))) {
    for (const onFile of [false, true]) {
      setKnownStreets(onFile ? [`${(f.civic ?? '1').replace(/\D/g, '') || '1'} rue ${f.street}, Montréal`] : []);
      const o = body(f);
      if (leakIs(f, o).leak) out.push(`${f.id}${onFile ? ' (on file)' : ''} ${JSON.stringify(f.msgs ?? [f.in])} → ${JSON.stringify(o)}`);
    }
  }
  setKnownStreets([]);
  return out;
}

beforeAll(() => { setRegionStreets(REGION_STREETS); });
afterAll(() => { setRegionStreets(''); });
afterEach(() => { setKnownStreets([]); });

describe('ERRATA 42: verify7\'s white-box forms (privacy-forms.json `v7`)', () => {
  it('the 15 plausible leaks of verify7 (w01–w03, w05, w06, w08–w14, w16, w17, w33) and every other plausible form: none leaks', () => {
    expect(leaky(V7.filter((f) => f.real === 'plausible').map((f) => f.id))).toEqual([]);
  });
  it('the rare forms P1, P2, P3 and P6 close (w07, w15, w18, w20, w23, w24, w25; w04 « Client Garnier le 6 ou le 8 » reopened by ERRATA 47\'s person word, round 9: scrub-round9.test.ts)', () => {
    expect(leaky(['w07', 'w15', 'w18', 'w20', 'w23', 'w24', 'w25'])).toEqual([]);
  });
});

describe('ERRATA 42 P1: ERRATA 36 (f) as written — after « le / au / # / n° / numéro » a small number makes the name before it a mention, whatever explains the number', () => {
  it('a bare street then « le N » that a closed context explains (a bare date, « qui », a list)', () => {
    for (const [s, out] of [["c'est Papineau le 22 avec le balcon bleu", `c'est ${R} le ${N} avec le balcon bleu`], ['Fleury le 12 entre la pharmacie et le dep', `${R} le 12 entre la pharmacie et le dep`],
      ['Wagner le 7 qui a le garage blanc', `${R} le ${N} qui a le garage blanc`], ['Vidange. Masson le 9 avant le dépanneur, sonner', `Vidange. ${R} le 9 avant le dépanneur, sonner`],
      ['Garnier le 6 ou le 8, demander au client lequel', `${R} le 6 ou le ${N}, demander au client lequel`], ['Saint-Denis le 15 pour 9h ok?', `${R} le 15 pour 9h ok?`],
      ['Beaubien au 9, la porte verte', `${R} au ${N}, la porte verte`], ['Fleury #12 en haut', `${R} #${N} en haut`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('a month after the number keeps the name (a date: « Rappeler Fleury le 12 décembre »); a title before it keeps a person (« Mme Fleury le 14 »)', () => {
    for (const s of ['Rappeler Fleury le 12 décembre', 'Rappeler Mme Fleury le 14 pour les pneus', 'M. Garnier au 12 décembre']) expect(scrubText(s), s).toBe(s);
  });
  it('the accepted price: a capitalised surname that is a street, right before « le N », becomes « [rue] »', () => {
    expect(scrubText('Gagnon le 12 pour la vidange')).toBe(`${R} le 12 pour la vidange`);
  });
});

describe('ERRATA 42 P2: a text that is ONLY « le / au / # / n° / no / numéro / number » and a small number → « [n°] »', () => {
  it('the second text of a thread (the street bare with one more word in the first)', () => {
    for (const [s, out] of [['le 6', `le ${N}`], ['numéro 9', `numéro ${N}`], ['number 12', `number ${N}`], ['#12', `#${N}`], ['au 6 :)', `au ${N} :)`], ['n° 4', `n° ${N}`],
      ['no 7.', `no ${N}.`], ['Le 12 !', `Le ${N} !`], ['12', N]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('a small number with more words keeps its fate by the other rules (a date, a time, a count)', () => {
    for (const s of ['le 12 décembre', 'le 22 ou le 23', 'vers 10 h', '4 pneus', 'le 12 entre midi et 2']) expect(scrubText(s), s).toBe(s);
  });
});

describe('ERRATA 42 P3–P5: more markers (Québécois, longer French ones, English)', () => {
  it('P3: « su », « dans le bout de », « en arrière de », « pas loin de »', () => {
    for (const [s, out] of [['chu su Fleury', `chu su ${R}`], ['jsuis su Beaubien le 9 avec la porte verte', `jsuis su ${R} le ${N} avec la porte verte`],
      ['Pneu à plat. Dans le bout de Fleury, le 12 avec la porte rouge', `Pneu à plat. Dans le bout de ${R}, le ${N} avec la porte rouge`], ['en arrière de Masson', `en arrière de ${R}`],
      ['pas loin de Masson, en haut', `pas loin de ${R}, en haut`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('P4: « la rue c\'est X », « ma rue c\'est X », « the street is X »; never « la rue est bloquée »', () => {
    for (const [s, out] of [["la rue c'est Fleury", `la rue c'est ${R}`], ["ma rue c'est Masson", `ma rue c'est ${R}`], ['ma rue est Garnier', `ma rue est ${R}`],
      ['the street is Fleury', `the street is ${R}`], ['my street is Wagner', `my street is ${R}`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
    for (const s of ['la rue est bloquée', 'the street is closed', "la rue c'est trop étroit"]) expect(scrubText(s), s).toBe(s);
  });
  it('P5: « near / behind / corner of / across from / next to / off »', () => {
    for (const [s, out] of [['corner of Fleury and Lajeunesse', `corner of ${R} and ${R}`], ['near Masson, number 9, the green door', `near ${R}, number ${N}, the green door`],
      ['behind Masson', `behind ${R}`], ['across from Fleury', `across from ${R}`], ['next to Beaubien', `next to ${R}`], ['just off Papineau', `just off ${R}`],
      ['at the corner of Papineau and Masson', `at the corner of ${R} and ${R}`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
    for (const s of ['near the shop', 'off today', 'next to the car', 'behind the seat']) expect(scrubText(s), s).toBe(s);
  });
});

describe('ERRATA 42 P6: a town that is also a street of the region, after « sur / su / on », with a type, or before a direction', () => {
  it('« sur Sherbrooke », « su Verdun », « on Sherbrooke », « rue Sherbrooke », « Sherbrooke est »', () => {
    for (const [s, out] of [['sur Sherbrooke', `sur ${R}`], ['sur Verdun le 9 avec la porte bleue', `sur ${R} le ${N} avec la porte bleue`], ["c'est sur Laval", `c'est sur ${R}`],
      ['su Verdun', `su ${R}`], ["I'm on Sherbrooke", `I'm on ${R}`], ['rue Sherbrooke', R], ['boulevard Laval', R], ['Sherbrooke est, le 14', `${R}, le 14`],
      ['sherbrooke ouest', R]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('a town alone, after « à », or with a verb « est » stays (the area, §12)', () => {
    for (const s of ['Je suis à Laval', 'à Longueuil demain', 'Longueuil est loin', 'Camion 2 fait Laval, camion 3 à Brossard', 'Je suis à Laval, camion 2']) expect(scrubText(s), s).toBe(s);
  });
});

describe('ERRATA 43: « reste » refined — money when the text holds a money word or « à payer » / a currency follows; else a strong lead; always under the veto', () => {
  it('verify5 #25, verify6 #5: « reste N » in a text that holds « payé / cash / $ / dû / solde / facture… » is money', () => {
    for (const s of ['Payé 450 en cash, reste 120', 'Client paye 85 cash, reste 40 la semaine prochaine', 'Virement reçu, reste 60', 'Montant dû, reste 75',
      'La facture est réglée à moitié, reste 210', 'Solde : reste 35', 'Acompte de 100 reçu, reste 340 au comptant', 'reste 40 à payer', 'reste 40 $']) {
      expect(scrubText(s), s).toBe(s);
    }
  });
  it('no money word: « reste » is « lives » (a strong lead); a street right after always wins', () => {
    for (const [s, out] of [['je reste 12', `je reste ${N}`], ['reste 40', `reste ${N}`], ['sa mère reste 1450', `sa mère reste ${N}`],
      ['Payé 200 $, sa mère reste 1450 Cartier', 'Payé 200 $, sa mère reste [adresse]'], ['Payé cash. Je reste 45 Fleury', 'Payé cash. Je reste [adresse]']] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
});

describe('ERRATA 43: a unit word and ONE letter is a unit — the letter becomes « [n°] »', () => {
  it('verify7 w37 « Fleury app B, sonnez fort »; « unit C », « app. B », « appartement D », « bureau B », « porte A »', () => {
    expect(leaky(['w37'])).toEqual([]);
    for (const [s, out] of [['Fleury app B, sonnez fort', `Fleury app ${N}, sonnez fort`], ['unit C', `unit ${N}`], ['app. B en haut', `app. ${N} en haut`],
      ['appartement D', `appartement ${N}`], ['bureau B, 2e étage', `bureau ${N}, 2e étage`], ['porte A', `porte ${N}`], ['logement no B', `logement no ${N}`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('never a French or English one-letter word after a unit word (« suite à », « l\'app a planté », « app y est »), never a code', () => {
    for (const s of ['suite à votre visite', 'suite a votre appel', "l'app a planté", 'mon app y est pas', 'the app I use', 'app B12 installée']) expect(scrubText(s), s).toBe(s);
  });
});

describe('ERRATA 44: price wins, each a closed context under the street veto (verify7\'s everyday losses)', () => {
  it('« du N au M », « entre le N et le M » (days 1–31) are date ranges', () => {
    expect(scrubText('RDV déplacé du 22 au 29. Client dit 1430 ok. Camion 1')).toBe(`RDV déplacé du 22 au 29. Client dit ${N} ok. Camion 1`);
    for (const s of ['entre le 12 et le 15 si possible', 'je suis parti du 3 au 10, revenez après', 'Fermé du 24 au 2 janvier']) expect(scrubText(s), s).toBe(s);
  });
  it('English times « 9 to 5 », « until / till / by / from / at N » (1–12, or a 24-hour 0000–2359)', () => {
    for (const s of ['Can we do the 15th instead? I work 9 to 5 on weekdays', 'off from 9 to 5', 'open till 5 tomorrow', 'can you be here by 3 please', 'free from 10 on Friday',
      'see you at 7 then', 'Unit ready by 1630 tomorrow', 'until 1700 only']) {
      expect(scrubText(s), s).toBe(s);
    }
    expect(scrubText("I'm at work on Décarie until 6, can you do it after 6:30?")).toBe(`I'm at work on ${R} until 6, can you do it after 6:30?`);
  });
  it('French « jusqu\'à N », « à partir de N »', () => {
    for (const s of ['je suis là jusqu\'à 6, après ça va', 'dispo à partir de 9 demain', 'jusqu\'à 1730 seulement', 'à partir de 13 ça marche']) expect(scrubText(s), s).toBe(s);
  });
  it('a 24-hour time next to a closed list of time words (fini, terminé, arrivé, parti, commencé, done, started, finished, left, arrived, ETA)', () => {
    expect(scrubText('Truck 3 on site 1430, done 1610. Rotors 2x @ 89.99')).toBe(`Truck 3 on site ${N}, done 1610. Rotors 2x @ 89.99`);
    for (const s of ['ETA 1430', 'arrivé 0815, parti 0940', 'job finie 1645', 'started 0700 finished 0915', 'Truck 2 left 1550']) expect(scrubText(s), s).toBe(s);
  });
  it('a number joined by a hyphen to a group holding letters is a part code (« 15400-PLM-A02 »); a civic\'s letter is not (« 4500-A »)', () => {
    for (const s of ['The part number on the old filter is 15400-PLM-A02 if that helps', 'filtre 15400-RTA-003 en stock']) expect(scrubText(s), s).toBe(s);
    expect(scrubText('au 4500-A rue Fleury')).toBe('au [adresse]');
  });
  it('in a text holding a price word (combien, prix, coûte, cher, estimé, soumission, quote, how much), a 2–4-digit number then « ? » or « $ » is a price', () => {
    expect(scrubText("Salut, le gars est venu le 4, il a dit qu'il fallait changer la batterie. C'est combien? 250? 300?"))
      .toBe(`Salut, le gars est venu le ${N}, il a dit qu'il fallait changer la batterie. C'est combien? 250? 300?`);
    for (const s of ['Le prix, 120 ? ou 140 ?', 'how much? 80?', 'Trop cher, 900?', 'La soumission disait 450?']) expect(scrubText(s), s).toBe(s);
    // no price word: a 3-digit number then « ? » stays hidden (ERRATA 21)
    expect(scrubText('on se voit au 450?')).toBe(`on se voit au ${N}?`);
  });
  it('the street veto beats every one of them', () => {
    for (const [s, out] of [['du 12 au 14 Fleury', `du ${N} au [adresse]`], ['till 5 papineau st', 'till [adresse]'], ['ETA 1430 rue Fleury', 'ETA [adresse]'],
      ['combien pour le 4500 papineau?', 'combien pour le [adresse]?'], ['jusqu\'à 12 Fleury', `jusqu'à [adresse]`], ['15400-PLM papineau', '[n°]-PLM papineau']] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
});

describe('ERRATA 42 P3 with fix7\'s decision 2: « su » is « sur » — a car, a brand or a colour that is a street, in lower case, right after it is a mention', () => {
  it('« chu su wagner le 7 avec la porte verte », « jsuis su avalon » / « le 12 »', () => {
    for (const [texts, civic, street] of [[['chu su wagner le 7 avec la porte verte'], '7', 'wagner'], [['jsuis su avalon', 'le 12'], '12', 'avalon'], [['su rouge le 5 avec le balcon'], '5', 'rouge']] as const) {
      const f = { id: 'x', place: 'ghl', cat: '', real: 'plausible', in: texts.join('\n'), civic, street };
      const out = texts.map((t) => scrubText(t)).join('\n');
      expect(leakIs(f, out).leak, `${JSON.stringify(texts)} → ${JSON.stringify(out)}`).toBe(false);
    }
  });
});

describe('ERRATA 44 under the veto, read before « at » too: « at » is also the English « au » — never an hour right after a street\'s name (round 8, fix8\'s own forms)', () => {
  it('« Fleury at 12 », « fleury at 12 », « Saint-Denis at 12 », « Papineau, at 12 »: the street hidden AND the number (as round 7 did)', () => {
    for (const [s, out] of [['Fleury at 12', `${R} at ${N}`], ['fleury at 12', `${R} at ${N}`], ['Saint-Denis at 12', `${R} at ${N}`], ['Papineau, at 12', `${R}, at ${N}`],
      ["It's Fleury at 12", `It's ${R} at ${N}`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('the English hours keep theirs (« can you come at 7 », « see you at 10 », « I\'m home at 6 », « drop it off at 8 », « Monday at 10 »)', () => {
    for (const s of ['can you come at 7', 'see you at 10', "I'm home at 6", 'drop it off at 8', 'Monday at 10', 'I finish work at 5', 'pick it up tomorrow at 10']) expect(scrubText(s), s).toBe(s);
  });
});
