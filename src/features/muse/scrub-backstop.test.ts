// The scrub after verify3 and verify4 (ERRATA-v2 items 18, 21 and 22): no LEAK — a civic number with its street in any
// order at any distance, a unit with its street, a full postal code, a full phone number — in any form verify2, verify3 and
// verify4 wrote (tests/fixtures/scrub-qc.json, privacy-forms.json), the street layers widened (A1–A6: a listed name that
// starts with « notre / le / la / grand… », a make that is a street, a number after « rdv / job / 10h », 1- and 2-digit civic
// numbers, « parc / park », a postal code spaced around its dash), the FOURTH layer as ERRATA 21 rules it (DEFAULT-DENY: a
// number of 3 to 5 digits is « [n°] » unless a context right next to it explains it and no street follows; a number of 1 or
// 2 digits is « [n°] » when a street follows; a lead before it → « [n°] »), Unicode white space normalised first. The shop's
// own words (fix3's 215 + verify3's 40 + fix4's 160) are measured: « [adresse] » where there is no address and « [n°] » on
// a harmless number are counted APART (the second is the price ERRATA 21 accepts).
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import shopTalk from '../../../tests/fixtures/shop-talk.json';
import scrubQc from '../../../tests/fixtures/scrub-qc.json';
import forms from '../../../tests/fixtures/privacy-forms.json';
import { REGION_STREETS } from '../../../supabase/functions/muse/data/region-streets';
import { scrubText, scrubDeep, setRegionStreets, setKnownStreets, addressSpans, normalise } from '../../../supabase/functions/muse/scrub';
import { addressWords } from '../../../supabase/functions/muse/words';
// @ts-ignore: plain JavaScript shared with the stack's tests (no types)
import { leakOf } from '../../../tests/fixtures/leaks.mjs';

const A = '[adresse]', N = '[n°]', R = '[rue]';
type Form = { in: string; leak: string[]; why?: string };
const leakIs = leakOf as (f: Form, out: string) => { leak: boolean; why: string[]; nameOnly: boolean; names: string[] };
const v2 = (scrubQc as { cases: { why: string; in: string; out: string; leak?: string[] }[] }).cases
  .filter((c) => /^verify2 f\d+ /.test(c.why)).map((c) => ({ in: c.in, leak: c.leak ?? [], why: c.why }));
const F = forms as unknown as { addr: (Form & { id: number })[]; onfile: { addresses: string[]; forms: (Form & { id: number })[] }; keep: string[] };

/** the forms that still leak, with what Meta would get */
function leaky(list: readonly Form[]): string[] {
  return list.map((f) => ({ f, out: scrubText(f.in) })).filter(({ f, out }) => leakIs(f, out).leak).map(({ f, out }) => `${f.in} → ${out}`);
}

beforeAll(() => { setRegionStreets(REGION_STREETS); });
afterAll(() => { setRegionStreets(''); });
afterEach(() => { setKnownStreets([]); });

describe('no LEAK in any form of verify2 and verify3 (ERRATA 18: a civic with its street, a unit with its street, a full postal code)', () => {
  it('the leak reader itself: a number with its street is a leak, the street alone is information, « [n°] » or « [adresse] » is none', () => {
    const f = { in: 'pickup 3550 notre-dame ouest demain', leak: ['notre-dame'] };
    expect(leakIs(f, 'pickup 3550 notre-dame ouest demain').leak).toBe(true);
    expect(leakIs(f, `pickup ${N} notre-dame ouest demain`)).toMatchObject({ leak: false, nameOnly: true });
    expect(leakIs(f, `pickup ${A} demain`)).toMatchObject({ leak: false, nameOnly: false });
    const u = { in: 'Unit 305, 3460 Simpson St, Montreal H3G 2J4', leak: ['Unit 305', 'Simpson', 'H3G'] };
    expect(leakIs(u, 'Unit 305, [adresse], Montreal H3G [code postal]').leak).toBe(false);
    expect(leakIs(u, '[adresse], [n°] Simpson St, Montreal [code postal]').leak).toBe(false);
    expect(leakIs(u, '[adresse], [adresse], Montreal H3G 2J4').why).toEqual(['postal h3g2j4']);
    expect(leakIs(u, 'Unit 305, [n°] Simpson St').why).toEqual(['unit unit 305']);
  });
  it('verify2\'s 40 forms: 0 leak', () => { expect(leaky(v2)).toEqual([]); });
  it('verify3\'s 50 forms (32 lower case, no type, no lead; 18 others): 0 leak', () => {
    expect(F.addr).toHaveLength(50);
    expect(leaky(F.addr)).toEqual([]);
  });
  it('verify3\'s 7 forms whose street is ON FILE: 0 leak', () => {
    setKnownStreets(F.onfile.addresses);
    expect(leaky(F.onfile.forms)).toEqual([]);
  });
  it('the street layers alone catch verify3\'s streets as « [adresse] »: a street name alone left in none of them but the ones said', () => {
    const left = F.addr.filter((f) => leakIs(f, scrubText(f.in)).nameOnly).map((f) => `${f.id} ${f.in} → ${scrubText(f.in)}`);
    expect(left).toEqual([]);
    setKnownStreets(F.onfile.addresses);
    expect(F.onfile.forms.filter((f) => leakIs(f, scrubText(f.in)).nameOnly).map((f) => f.in)).toEqual([]);
  });
});

describe('ERRATA 21: verify4\'s 60 forms and its variants, 0 LEAK (ERRATA 22: civic + street in any order, unit + street, postal code, phone)', () => {
  type F4 = Form & { id: number; civic?: string; street?: string; unit?: string; postal?: string; phone?: string };
  const V4 = (forms as unknown as { v4: { forms: F4[]; variants: F4[] } }).v4;
  const leaky4 = (list: readonly F4[]) => list.map((f) => ({ f, out: scrubText(f.in) })).filter(({ f, out }) => leakIs(f, out).leak)
    .map(({ f, out }) => `${f.id} ${JSON.stringify(f.in)} → ${JSON.stringify(out)} (${leakIs(f, out).why.join(', ')})`);
  it('verify4\'s 60 forms (nothing on file): 0 leak', () => {
    expect(V4.forms).toHaveLength(60);
    expect(leaky4(V4.forms)).toEqual([]);
  });
  it('verify4\'s variants (the number\'s context, « numéro / no », phones and postal codes in any spacing): 0 leak', () => {
    expect(V4.variants.length).toBeGreaterThanOrEqual(50);
    expect(leaky4(V4.variants)).toEqual([]);
  });
});

describe('A1: a listed name of several words matches as a whole, whatever its first word (verify3: 443 names never caught bare)', () => {
  it('« notre / le / la / les / grand / petit / general / royal / old … » as the first word of a longer listed name', () => {
    for (const s of ['3550 notre-dame ouest', '155 notre-dame', '1600 le corbusier', '2100 la fontaine', '4500 grand boulevard', '1200 petit bois',
      '3300 general vanier', '45 les erables']) {
      expect(addressSpans(s).length, s).toBe(1);
    }
    expect(scrubText('pickup 3550 notre-dame ouest demain matin')).toBe(`pickup ${A} demain matin`);
    expect(scrubText('3550 Notre-Dame Ouest, Lachine')).toBe(`${A}, Lachine`);
    expect(scrubText("j'habite au 1600 Le Corbusier")).toBe(`j'habite au ${A}`);
  });
  it('the deny list is for a SINGLE word written bare, never the first word of a longer name; and never after a lead', () => {
    // a single word of the deny list, bare: a count, a car, a shop word (« 2 Ranger », « 4 Cooper », « 3 places »)
    for (const s of ['2 Ranger et 1 Explorer', '4 Cooper CS5', 'il reste 3 places', 'On a fait 12 Civic et 14 Corolla']) expect(scrubText(s), s).not.toContain(A);
    // after « j'habite », « adresse », « au »: a street
    expect(scrubText("j'habite au 4500 ranger")).toBe(`j'habite au ${A}`);
    expect(scrubText('adresse: 880 royal')).toBe(`adresse: ${A}`);
  });
});

describe('A1: verify3\'s sweep of the whole list (16 700 names, nothing on file): 0 leak, the 3 that stay explained', () => {
  it('« 4500 <name> », « j\'habite au 4500 <name> », « 4500 <Name> », « 4500 rue <name> »: the number never reaches Meta with the name', () => {
    const names = REGION_STREETS.split('\n').filter((l) => l && !/^\d/.test(l));
    expect(names.length).toBeGreaterThan(16_000);
    const cap = (w: string) => w.replace(/(^|[ -])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase());
    const leaks: Record<string, string[]> = { bare: [], lead: [], capital: [], typed: [] };
    const notAdr: Record<string, number> = { bare: 0, lead: 0, capital: 0, typed: 0 };
    for (const n of names) {
      const w = n.replace(/ /g, '-');
      for (const [k, t] of [['bare', `4500 ${w}`], ['lead', `j'habite au 4500 ${w}`], ['capital', `4500 ${cap(w)}`], ['typed', `4500 rue ${w}`]] as const) {
        const o = scrubText(t);
        if (!o.includes(A)) notAdr[k]++;
        if (/(?<!\d)4500(?!\d)/.test(o) && o.toLowerCase().includes(w)) leaks[k].push(n);
      }
    }
    console.log(`A1 SWEEP ${names.length} names: not « [adresse] » ${JSON.stringify(notAdr)}, leaks ${JSON.stringify(leaks)}`);
    // round 5 left three, explained (« 4500 Express », « 4500 miles », « 4500 watts »): Express, Miles and Watts are streets of
    // the region, so ERRATA 26's veto hides them too
    expect(leaks.bare).toEqual([]);
    expect(leaks.capital).toEqual([]);
    expect(leaks.lead).toEqual([]);
    expect(leaks.typed).toEqual([]);
    expect(notAdr.typed).toBe(0);
  }, 60_000);
});

describe('A2: a lead beats a make, a number that cannot be a model year beats a make (round 3 regression)', () => {
  it('« 5900 Cadillac », « j\'habite au 2000 Lincoln », « I\'m at 2000 Lincoln », « 1650 lincoln »', () => {
    expect(scrubText('5900 Cadillac')).toBe(A);
    expect(scrubText("j'habite au 2000 Lincoln")).toBe(`j'habite au ${A}`);
    expect(scrubText("I'm at 2000 Lincoln, apt 7")).toBe(`I'm at ${A}`);
    expect(scrubText('1650 lincoln')).toBe(A);
    expect(scrubText('4500 ford')).toBe(A);
  });
  it('a model year or a count before a make stays a car (« 2012 Honda Civic », « Lincoln Navigator 2018 », « 2 Toyota »)', () => {
    for (const s of ['2012 Honda Civic', 'une 2018 Ford F-150', 'Le Lincoln Navigator 2018 de M. Roy', 'On a 2 Toyota et 3 Ford ce matin', 'sa 1999 Cadillac Escalade']) {
      expect(scrubText(s), s).toBe(s);
    }
    // ERRATA 26 (b): a make alone after a year, the make a street of the region (« Rue Cadillac »)
    expect(scrubText('sa 1999 Cadillac')).toBe(`sa ${N} Cadillac`);
  });
});

describe('A3: a number after « rdv / rendez-vous / job / camion / 10h » still goes through the street list', () => {
  it('verify3 f45, f46 and its probes', () => {
    expect(scrubText('rdv demain 10h 2250 rachel')).toBe(`rdv demain 10h ${A}`);
    expect(scrubText('job 2830 masson a 10h')).toBe(`job ${A} a 10h`);
    expect(scrubText('rendez-vous 2250 beaubien demain')).toBe(`rendez-vous ${A} demain`);
    expect(scrubText('demain 9h 4870 jarry')).toBe(`demain 9h ${A}`);
    expect(scrubText('camion 2 au 4500 papineau')).toBe(`camion 2 au ${A}`);
    expect(scrubText('rdv 2250 de lorimier')).toBe(`rdv ${A}`);
  });
  it('a time\'s minutes stay when no street follows (« 3 h 30 de route »); a street after them hides them (ERRATA 21: « 9h 12 rue villeray »)', () => {
    for (const s of ['3 h 30 de route', 'rdv à 10 h 30 demain', 'vers 9 h 15 le matin', 'à 9h 15 il arrive']) expect(scrubText(s), s).toBe(s);
    // « Julie », « Pierre » are streets of the region: as « 10h 45 bellechasse »
    expect(scrubText('rendez-vous à 10 h 30 Julie')).toBe(`rendez-vous à 10 h ${N} Julie`);
    expect(scrubText('à 9h 15 Pierre arrive')).toBe(`à 9h ${N} Pierre arrive`);
    expect(scrubText('job demain 9h 12 rue villeray')).toBe(`job demain 9h ${A}`);
  });
});

describe('A4: 1- and 2-digit civic numbers before a listed or an on-file street (ERRATA 13: 1–5 digits)', () => {
  it('verify3 f30, f32 and the same on file', () => {
    expect(scrubText('88 querbes')).toBe(A);
    expect(scrubText('45 ste catherine')).toBe(A);
    expect(scrubText('5 beaubien')).toBe(A);
    setKnownStreets(['88 avenue Querbes, Outremont']);
    expect(scrubText('le client au 88 querbes')).toBe(`le client au ${A}`);
  });
  it('the deny list still guards the counts: « 4 pneus », « 2 Toyota », « 12 Civic », « connecteur 4 pins », « 3 Laval et 2 Longueuil »', () => {
    setKnownStreets(['4500 avenue des Pins, Montréal']);
    for (const s of ['4 pneus d\'hiver', '2 Toyota', '12 Civic', 'connecteur 4 pins', '3 Laval et 2 Longueuil', '2 jantes', '1 place libre']) {
      expect(scrubText(s), s).not.toContain(A);
    }
  });
});

describe('A5: « parc / park » and the other words the builder took for a type are in the list', () => {
  it('verify3 f7 and on file', () => {
    const names = new Set(REGION_STREETS.split('\n'));
    for (const n of ['parc', 'park']) expect(names.has(n), n).toBe(true);
    expect(scrubText('4600 park 2e etage')).toBe(`${A} 2e etage`);
    expect(scrubText('5555 parc')).toBe(A);
    setKnownStreets(['4600 avenue du Parc, Montréal']);
    expect(scrubText('4600 park')).toBe(A);
  });
});

describe('A6: a postal code with any spaces around its dash', () => {
  it('verify3 f41', () => {
    expect(scrubText('code postal : H 7 N - 5 H 9, j4w   3m5, H7N  -  5H9')).toBe('code postal : [code postal], [code postal], [code postal]');
    expect(scrubText('H2X   -   1Y4')).toBe('[code postal]');
    expect(scrubText('h2x\t-\t1y4')).toBe('[code postal]');
  });
});

describe('ERRATA 21: the backstop, the fourth and last layer — default-deny for 3–5 digits, the street rule for 1–2', () => {
  it('a number of 3 to 5 digits nothing explains → « [n°] », its words kept; glued to any sign, with its letter, at the end of a sentence', () => {
    expect(scrubText('le client est au fond, 7781 zorblatt')).toBe(`le client est au fond, ${N} zorblatt`);
    expect(scrubText('aller 9123 qwertyville après dîner')).toBe(`aller ${N} qwertyville après dîner`);
    expect(scrubText('8124\nxyzabc')).toBe(`${N}\nxyzabc`);
    expect(scrubText('4500, zorblatt')).toBe(`${N}, zorblatt`);
    for (const [s, out] of [['4500', N], ['client 1234', `client ${N}`], ['ok,3515 zorblatt', `ok,${N} zorblatt`], ['demain…6790 zorblatt', `demain...${N} zorblatt`],
      ['c @2280 zorblatt', `c @${N} zorblatt`], ['4550 b zorblatt', `${N} b zorblatt`], ['4500A zorblatt', `${N} zorblatt`], ['3-2415 zorblatt', `${N} zorblatt`],
      ['on est sur zorblatt. c\'est le 1490', `on est sur zorblatt. c'est le ${N}`], ['numéro 3595 zorblatt', `numéro ${N} zorblatt`],
      ['no 3595 zorblatt', `no ${N} zorblatt`], ['jsuis en route 2675 zorblatt', `jsuis en route ${N} zorblatt`], ['rdv mardi 12 3340 zorblatt', `rdv mardi 12 ${N} zorblatt`],
      ['Le code de la porte est 4512', `Le code de la porte est ${N}`], ['12 340 zorblatt', `${N} zorblatt`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('a lead before a number → « [n°] » whatever follows (but a date, a time, a price or a measure said as such)', () => {
    expect(scrubText("j'habite au 7781")).toBe(`j'habite au ${N}`);
    expect(scrubText('adresse: 7781 Ford')).toBe(`adresse: ${A}`);
    expect(scrubText("mon adresse c'est le 4500, merci")).toBe(`mon adresse c'est le ${N}, merci`);
    expect(scrubText('adresse :\n4500\n')).toBe(`adresse :\n${N}\n`);
    expect(scrubText('mon adresse est 9123 Mustang')).toBe(`mon adresse est ${A}`);
    expect(scrubText("I'm at 2000 Mustang")).toBe(`I'm at ${A}`);
    expect(scrubText("j'habite à 4500 km d'ici")).toBe("j'habite à 4500 km d'ici");
    expect(scrubText("j'habite au 4500 miles")).toBe(`j'habite au ${N} miles`);
    for (const s of ['on se voit au 25 décembre', 'au 10 h', 'payé au 40 $ près', 'rotation au 10 000 km', 'come to 3 appointments a day', 'at 8 appointments a day']) {
      expect(scrubText(s), s).toBe(s);
    }
  });
  it('explained, kept: a price (a currency after, « $ » before, a price word before, money after « de »)', () => {
    for (const s of ['1250 $', '$400 de pièces', '800 dollars', '180 piasses', '250 balles', '350 + tx', '350 tx', 'prix 250 pour la job', 'total 1250 avec taxes',
      'payé 600 comptant', 'dépôt 500 reçu', 'ça coûte 450', 'montant 1250', 'facturé 320', 'chargé 380 pour la vidange', 'prix de 1250', '150 de pièces',
      '120 de main-d’oeuvre', '300 de rabais', '100 de plus']) expect(scrubText(s), s).toBe(s);
  });
  it('explained, kept: a unit, a time, a date in figures, a tire size, a decimal, round thousands, a mileage word', () => {
    for (const s of ['120 000 km', '300 mi de plus', '650 CCA Interstate', '240 V', '1500W', '220A à changer', '100 %', '225 lb-pi', '108 N·m', '300 hp', '250 psi',
      '1030 h de moteur', '14:30', 'à 14:02:33.1234', 'le 2026-12-17', 'créé 2026-12-10T14:02:00.123456+00:00', 'le 17/12/2026', '4 pneus 225/65R17',
      'Pneus 225 65 17 en stock', '129,99 pour les freins', 'Total 1 245,30', 'il est rendu à 98 000', 'Odomètre 134500', 'Odomètre à 98 750', '187000 au compteur',
      'alternateur 140 A, 13,8 V', 'alternateur 140 A remplacé']) {
      expect(scrubText(s), s).toBe(s);
    }
    // « A » and « W » written apart may be a civic's letter or « West »: a name after them is no unit's
    expect(scrubText('450 A Zorblatt')).toBe(`${N} A Zorblatt`);
  });
  it('explained, kept: a car\'s year next to the car\'s words, a model\'s number next to a make or a model that has numbers', () => {
    for (const s of ['2012 Honda Civic', 'Civic 2012 grise', 'Honda CR-V 2019', 'Lexus RX 350 2015, 4 pneus', 'Silverado 1500 noir', 'un 1500 Silverado blanc',
      'Ford F-150 rouge', 'Mercedes Sprinter 2500 2018 diesel', 'Ford Transit 250 2019 toit haut', 'Mazda 3 2014 grise', 'Acura MDX 2014 blanche', 'Ram 2500 Cummins',
      'Silverado 2500 HD 2019', 'Silverado 2500HD 2016', 'BMW 328i 2012', 'BMW X5 2018', 'Infiniti Q50 2017', 'Hyundai Santa Fe 2019', 'Tesla Model 3 2021',
      'une 2015 de Toyota', 'ma 2012', 'modèle 2019', 'depuis 2019', 'le 17 décembre 2026', 'GLC 300 4MATIC', 'Filtre FL-910S', 'Motorcraft FL-820S']) {
      expect(scrubText(s), s).toBe(s);
    }
    // a car before a number is no model's number unless that model has numbers (verify4: « Corolla 455 charlevoix »)
    expect(scrubText('Corolla 455 zorblatt')).toBe(`Corolla ${N} zorblatt`);
    expect(scrubText('Civic 2012 455 zorblatt')).toBe(`Civic 2012 ${N} zorblatt`);
    // a year a listed street follows is hidden (ERRATA 21: « AND not followed by a street type or a listed / on-file street »)
    expect(scrubText('Le Malibu 2018 de Julie')).toBe(`Le Malibu ${N} de Julie`);
    expect(scrubText('Civic 2012 rue Fleury')).toBe(`Civic ${A}`);
  });
  it('explained, kept: a document number after « facture / soumission / estimation / commande / dossier / bon / PO / réf » (« no / n° / # » between); hidden when a street follows', () => {
    for (const s of ['Soumission 2231 acceptée', 'Facture no 1234 envoyée', 'Estimation 1045 envoyée par texto', 'Commande 2210 Napa pour la Civic 2012',
      'dossier 4412 en retard', 'Réf. 7781, pièces arrivées', 'Bon de travail 4512 : freins', 'facture #2287', 'PO 5521', 'facture n° 1234', 'Bon de travail 1187 terminé à 17 h 05']) {
      expect(scrubText(s), s).toBe(s);
    }
    // ERRATA 26: « fermé » folds to « ferme », a street of the region (« Rue de la Ferme »)
    expect(scrubText('Bon de travail 1187 fermé à 17 h 05')).toBe(`Bon de travail ${N} fermé à 17 h 05`);
    // a surname that is a street of the region after the number: hidden (« facture 4500 papineau » is the job at that address)
    expect(scrubText('Soumission 2231 Bouchard acceptée')).toBe(`Soumission ${N} Bouchard acceptée`);
    expect(scrubText('Facture 4500 papineau envoyée')).toBe(`Facture ${N} papineau envoyée`);
    // « n° / no » alone is no document noun (ERRATA 21)
    expect(scrubText('n° 5521 zorblatt')).toBe(`n° ${N} zorblatt`);
  });
  it('explained, kept: a phone\'s last 4 digits shown as such, the end of a number said as such', () => {
    // (« … » reaches Meta as « ... »: NFKC, ERRATA 28)
    for (const s of ['son numéro finit par 1234', 'cell …1234', 'Julie (…1234)', 'se terminant par 5678 aussi', 'VIN finit par 48213']) expect(scrubText(s), s).toBe(normalise(s));
    // « … » alone is no phone's end (verify4: « ok demain…6790 lacordaire »); nor a word that only ends like one
    expect(scrubText('ok demain…6790 zorblatt')).toBe(`ok demain...${N} zorblatt`);
    expect(scrubText('see you this weekend in 4500 zorblatt')).toBe(`see you this weekend in ${N} zorblatt`);
    expect(scrubText('le trajet se définit par 4500 zorblatt')).toBe(`le trajet se définit par ${N} zorblatt`);
  });
  it('1–2 digits: « [n°] » when a street follows (a type, a listed street; after one letter or « sur / dans »), even after a time or in a list of counts', () => {
    for (const [s, out] of [['rdv 10h 45 bellechasse', `rdv 10h ${N} bellechasse`], ['demain 2 jobs: 12 greene et 45 victoria', `demain 2 jobs: ${N} greene et ${N} victoria`],
      ['Mazda 3 45 querbes', `Mazda 3 ${N} ${R}`], ['On a 2 Tremblay et 1 Gagnon demain', `On a ${N} Tremblay et ${N} Gagnon demain`],
      ['au 12 sur cartier', `au ${N} sur ${R}`], ['sortie 76 Laval', `sortie ${N} Laval`]] as const) expect(scrubText(s), s).toBe(out);
    // no street after it: stays (a count, a measure, a time, a car, « à Laval »)
    for (const s of ['4 pneus d\'hiver', '3 derniers jours', '2 gros camions', '6 bougies NGK', '3 rendez-vous demain', '12 lignes de facture', 'le 22 février',
      'Dec 18 between 9 and 1', 'le 15 de chaque mois', 'la 20 Ouest', 'autoroute 40 direction', 'après 16 h Laval',
      'Camion 2', '4 x 4 = 16', '3,0 L twin turbo']) {
      expect(scrubText(s), s).toBe(s);
    }
    // after « camion / truck / van / job / équipe / voiture »: stays when no street follows (ERRATA 26: any name of the list
    // is one: « Rue Denis », « Rue Lavoie »)
    for (const s of ['voiture 2 Ibrahim', 'camion 2 fait Laval']) expect(scrubText(s), s).toBe(s);
    for (const [s, out] of [['camion 2 Denis', `camion ${N} Denis`], ['job 14 Lavoie à 9 h', `job ${N} Lavoie à 9 h`], ['Pneus 4 saisons', `Pneus ${N} saisons`],
      ['J\'ai 3 clients à Laval et 2 à Longueuil', `J'ai 3 clients à Laval et 2 à Longueuil`], ['Pneus: 4\nHuile: 5W-30', `Pneus: ${N}\nHuile: 5W-30`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
    expect(scrubText('camion 2 rue Fleury')).toBe(`camion ${A}`);
  });
  it('the card\'s address box is not the backstop: it shows the card\'s own words (§12)', () => {
    expect(addressWords(['aller 9123 qwertyville après dîner'])).toBeNull();
    expect(addressWords(['pickup 3550 notre-dame ouest demain'])).toBe('3550 notre-dame ouest');
  });
});

/* ———— verify5's forms (privacy-forms.json `v5`, round 6) ———— */
type F5 = Form & { id: number; civic?: string; street?: string; unit?: string; postal?: string; phone?: string; onfile?: boolean; real?: string };
const V5 = (forms as unknown as { v5: { forms: F5[]; variants: F5[]; onfile: string[]; cost: { in: string; out: string }[] } }).v5;
/** the forms that leak (ERRATA 22, tests/fixtures/leaks.mjs), with what Meta would get; a variant marked `onfile` is read with
    v5's streets on file */
function leaky5(list: readonly F5[]): string[] {
  const out: string[] = [];
  for (const f of list) {
    setKnownStreets(f.onfile ? V5.onfile : []);
    const o = scrubText(f.in);
    if (leakIs(f, o).leak) out.push(`${f.id} ${JSON.stringify(f.in)} → ${JSON.stringify(o)} (${leakIs(f, o).why.join(', ')})`);
  }
  setKnownStreets([]);
  return out;
}

describe('ERRATA 28: one normalisation before every layer (`normalise`), and Meta gets the normalised text', () => {
  it('NFKC; every decimal digit of any script, circled / superscript / dingbat digits → ASCII; a keycap → its digit', () => {
    expect(normalise('４５００ ٢١٦٠ ۳۵۱۵ ४५०० ๔๕๐๐ 𝟒𝟓𝟎𝟎 ④⑤⓪⓪ ⁴⁵⁰⁰ ₄₅ ❹➄⓫ 4️⃣5️⃣0️⃣0️⃣')).toBe('4500 2160 3515 4500 4500 4500 4500 4500 45 4511 4500');
    expect(normalise('Ｈ２Ｇ　２Ｐ３')).toBe('H2G 2P3');
    expect(normalise('4\u03325\u0332')).toBe('45');
  });
  it('format and invisible characters dropped; fillers and every Unicode space → a space; Unicode line breaks → a line break', () => {
    expect(normalise('45\u00ad\u200b\u200c\u200d\u2060\u2061\u2062\u2063\u2064\ufeff\u034f\u180e\ufe00\ufe0f\u{e0100}\u202e00')).toBe('4500');
    expect(normalise('514\u3164555\u115f1234\u1160x\uffa0y\u2800z')).toBe('514 555 1234 x y z');
    expect(normalise('a\u00a0b\u202fc\u2009d\u3000e\u1680f\tg')).toBe('a b c d e f g');
    expect(normalise('a\u2028b\u2029c\u0085d\u000be\u000cf\r\ng\rh')).toBe('a\nb\nc\nd\ne\nf\ng\nh');
    // the words and the signs stay as they are; « … » is three periods after NFKC
    expect(normalise('Côte-des-Neiges, l’œil, 89,99 $')).toBe('Côte-des-Neiges, l’œil, 89,99 $');
    expect(normalise('ok…')).toBe('ok...');
  });
  it('Meta gets the normalised text: what the scrub returns is it', () => {
    expect(scrubText('Ｂｏｎｊｏｕｒ\u00a0Julie\u2028à\u200bdemain')).toBe('Bonjour Julie\nàdemain');
  });
  it('verify5\'s Unicode forms (#25–31, #37: fullwidth, Arabic-Indic, Persian, math and keycap digits, a fullwidth postal code, a phone with fillers) and its Unicode variants: 0 leak', () => {
    expect(leaky5(V5.forms.filter((f) => [25, 26, 27, 28, 29, 30, 31, 37].includes(f.id)))).toEqual([]);
    // the digits and blanks of other scripts (the signs between a postal code's or a phone's halves are ERRATA 32's, below)
    const uni = V5.variants.filter((f) => /[\p{Cf}\p{M}\p{No}\u3000\u2009\u2028\ufe00-\ufe0f\u034f\u180e\u00bd]|(?![0-9])\p{Nd}/u.test(f.in));
    expect(uni.length).toBeGreaterThanOrEqual(17);
    expect(leaky5(uni)).toEqual([]);
  });
});

describe('ERRATA 26–31 (round 6): verify5\'s 60 forms and its variants, 0 LEAK after ERRATA 28\'s normalisation', () => {
  /** ERRATA 32's postal codes and phones in odd spellings (tested below): forms #40, #41, #55–58 and the variants of that kind */
  const C32 = [40, 41, 55, 56, 57, 58];
  const postalOrPhone = (f: F5) => !!(f.postal || f.phone);
  /** spelled-out numbers and letters for digits: accepted residual risk (ERRATA 28, docs/ARCHITECTURE.md) */
  const RESIDUAL = [32, 33, 36];
  it('verify5\'s 60 forms (nothing on file): 0 leak, but the accepted residual (#32, #33, #36) and ERRATA 32\'s postal codes and phones', () => {
    expect(V5.forms).toHaveLength(60);
    const list = V5.forms.filter((f) => !C32.includes(f.id) && !RESIDUAL.includes(f.id));
    expect(list).toHaveLength(51);
    expect(leaky5(list)).toEqual([]);
  });
  it('the accepted residual: « quarante-cinq cents », « 45 cents », « 2l60 » reach Meta as written (no digit to read)', () => {
    for (const id of RESIDUAL) {
      const f = V5.forms.find((x) => x.id === id)!;
      expect(scrubText(f.in), `#${id}`).toBe(f.in);
    }
  });
  it('verify5\'s variants (its streets ON FILE where marked): 0 leak, but ERRATA 32\'s postal codes and phones', () => {
    expect(V5.variants.length).toBeGreaterThanOrEqual(70);
    expect(V5.variants.filter((f) => f.onfile)).toHaveLength(3);
    expect(leaky5(V5.variants.filter((f) => !postalOrPhone(f)))).toEqual([]);
  });
  it('the price side of verify5\'s variants: a make alone after a year, a year a listed name follows (ERRATA 26)', () => {
    for (const c of V5.cost) expect(scrubText(c.in), c.in).toBe(c.out);
  });
});

describe('ERRATA 26: the street veto knows every street — the deny list and the near-matches included — but closed exceptions', () => {
  it('a make, a model, a brand, a colour or a common word that is a street of the region: the number before it is hidden', () => {
    for (const [s, out] of [['1985 lincoln, sonnez fort', `${N} lincoln, sonnez fort`], ['2010 cadillac, la maison bleue au fond', `${N} cadillac, la maison bleue au fond`],
      ['12 cadillac, cour arrière', `${N} cadillac, cour arrière`], ['8 dunlop, la porte rouge', `${N} dunlop, la porte rouge`], ['45 royal, sonnez svp', `${N} royal, sonnez svp`],
      ['7 grise, dans le stationnement', `${N} grise, dans le stationnement`], ['22 golf, coin de l\'école', `${N} golf, coin de l'école`], ['📍19 rouge', `📍${N} rouge`],
      ['🏠 3 marine 🚗', `🏠 ${N} marine 🚗`], ['kom o 16 jaune svp', `kom o ${N} jaune svp`], ['2030 sport, porte arrière', `${N} sport, porte arrière`],
      ['bon 450 dunlop alors, demain 9h', `bon ${N} dunlop alors, demain 9h`], ['300 miles', `${N} miles`], ['le 3 rue janvier', `le [adresse]`]] as const) {
      // (« le 3 janvier » is a date again: ERRATA 40.1, round 7, scrub-nets.test.ts)
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('a street ON FILE vetoes too, a make included (« 12 rue Cadillac » on file: « 12 cadillac »)', () => {
    setKnownStreets(['12 rue Cadillac, Montréal', '8 avenue Dunlop']);
    expect(scrubText('12 cadillac, cour arrière')).toBe(`${N} cadillac, cour arrière`);
    expect(scrubText('8 dunlop')).toBe(`${N} dunlop`);
  });
  it('within 2 words, whatever spaces, line breaks, signs or emoji stand between; a currency, percent or degree sign right after the number is its unit', () => {
    for (const [s, out] of [['4500🔧papineau', `${N}🔧${R}`], ['31\n\nrue Saint-Hubert', `${N}\n\n${R}`], ['1985, lincoln', `${N}, lincoln`],
      ['facture 3300.\nPapineau', `facture ${N}.\nPapineau`], ['4550 b somerled', `${N} b ${R}`], ['2160 sur cartier', `${N} sur ${R}`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
    for (const s of ['payé 40 $ près du garage', '15 % de rabais', '-37 °C vérifié']) expect(scrubText(s), s).toBe(s);
  });
  it('(a) a car\'s year right after the car\'s words and a deny-list name after it stays; a near-match, a street on file or another name of the list: hidden', () => {
    for (const s of ['Civic 2012 grise', 'Honda Civic 2018 Sport, 65 000 km', 'Mazda 3 2014 grise', 'Chevrolet Malibu 2016, en attente']) expect(scrubText(s), s).toBe(s);
    for (const [s, out] of [['Civic 2014 belechasse', `Civic ${N} belechasse`], ['la mazda 2010 cartier', `la mazda ${N} cartier`], ['Le Malibu 2018 de Julie', `Le Malibu ${N} de Julie`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
    setKnownStreets(['2200 rue Grise, Longueuil']);
    expect(scrubText('Civic 2012 grise')).toBe(`Civic ${N} grise`);
  });
  it('(b) a year right before a make AND that make\'s model stays (« 2015 Ford F-150 »); a make alone after a year is hidden (« 1985 lincoln »)', () => {
    for (const s of ['2015 Ford F-150', '2015 Ford Escape de M. Roy', '2012 Mercedes C300', '1999 Cadillac Escalade', '2012 Honda Civic']) expect(scrubText(s), s).toBe(s);
    for (const [s, out] of [['sa 1999 Cadillac', `sa ${N} Cadillac`], ['1985 lincoln, sonnez fort', `${N} lincoln, sonnez fort`], ['2008 Ranger, 4x4', `${N} Ranger, 4x4`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('1–2 digits before a car, a brand or a colour that is a street: a list of counts, the plural, a model or a size after it keeps them; a list of addresses does not', () => {
    for (const s of ['2 Golf et 1 Jetta demain matin', '2 grises et une noire', '4 Cooper CS5', '4 Cooper CS5 et 2 Dunlop', '2 General Altimax', 'On a 2 Express et 1 Savana',
      '2 Express 2500 en attente', '2 Royal Purple 5W-30', '1 Jeep Cherokee 2016 et 1 Grand Cherokee 2018', 'Customer has 3 cars, 2 Ford and 1 Dodge']) {
      expect(scrubText(s), s).toBe(s);
    }
    // every thing counted a street of the region: a list of addresses (verify5 #60), never kept
    for (const [s, out] of [['demain: 12 traverse et 8 canyon', `demain: ${N} traverse et ${N} canyon`], ['3 Murano depuis lundi', `${N} Murano depuis lundi`],
      ['Ramasser 6 Michelin chez le fournisseur', `Ramasser ${N} Michelin chez le fournisseur`], ['2 Avalon et 1 Sonata', `${N} Avalon et ${N} Sonata`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
});

describe('ERRATA 26: a street\'s name glued to the number (a missed space) is the word after it', () => {
  it('« jsuis au 14papineau », « 14fleury »: hidden (the street\'s exact name, not a near-match); a unit, an ordinal or a code glued stays', () => {
    for (const [s, out] of [['jsuis au 14papineau', `jsuis au ${N}`], ['14fleury svp', `${N} svp`]] as const) expect(scrubText(s), s).toBe(out);
    for (const s of ['5km de route', 'à 12h', '2e étage', 'transmission 62TE', 'Mercedes C300 2016 4MATIC', 'GLC 300 4MATIC']) expect(scrubText(s), s).toBe(s);
  });
});

describe('ERRATA 27: a number of 1 or 2 digits a word follows; the near-matches, for the number decisions only', () => {
  it('(a) a word follows (on the same line or after line breaks) and nothing explains it → « [n°] » (verify5 #21–24)', () => {
    for (const [s, out] of [['14 bellechase pres du parc', `${N} ${R} pres du parc`], ['9 ste-catrine est, en face du dépanneur', `${N} ste-catrine est, en face du dépanneur`],
      ['jsuis o 6 lajeunese', `jsuis o ${N} ${R}`], ['venez o 27 de normanvile', `venez o ${N} de ${R}`], ['Pneus: 4\nHuile: 5W-30', `Pneus: ${N}\nHuile: 5W-30`],
      ['c\'est le 12, en arrière', `c'est le ${N}, en arrière`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('(a) what explains it: a count, a list, a date, a time, a highway, a vehicle, « qui », a unit, money, an ordinal, « fois / x »', () => {
    for (const s of ['4 pneus d\'hiver', '3 derniers jours', '2 ou 3 jours', 'entre 9 et 12', 'le 22 février', 'samedi 4', 'lundi le 12 si possible', 'Dec 18 between 9 and 1',
      'le 15 de chaque mois', 'du 24 au 27 décembre', 'le 25 et le 26 décembre', 'libre le 9 ou le 10', '3 h 30 de route', 'à 9h 15 il arrive', 'la 20 Ouest', 'Take the 40 East',
      'sortie 76 vers Laval', 'camion 2 fait Laval', "c'est le 3 qui est brisé", '5 L de 5W-30', '40 $ de rabais', 'au 2e étage', 'sonner 2 fois', 'Bougies x 6', 'at 10 a.m. sharp']) {
      expect(scrubText(s), s).toBe(s);
    }
    // nothing after it: stays (when the text names no street)
    for (const s of ['Camion 2', 'On était 4.']) expect(scrubText(s), s).toBe(s);
    // … but after a weak lead (ERRATA 18, 20; round 7: verify5 #44 « sur avalon⏎au 12 » once ERRATA 31 is withdrawn)
    for (const [s, out] of [['au 12', `au ${N}`], ["c'est le 7 :)", `c'est le ${N} :)`]] as const) expect(scrubText(s), s).toBe(out);
  });
  it('(b) one letter off a street\'s name (doubled letters, « st / ste / saint / sainte » alike) vetoes a number like the street, never scrubs the name', () => {
    // (round 7, ERRATA 36 f: the name a hidden CIVIC — a number nothing explains — stands right before becomes « [rue] »)
    for (const [s, out] of [['facture 3300 cartie', `facture ${N} cartie`], ['payé 3300 cartie', `payé ${N} cartie`], ['Soumission 4500 belechasse', `Soumission ${N} belechasse`],
      ['bon 3515 viaux, à demain', `bon ${N} ${R}, à demain`], ['la mazda 4550 sommerled, en arrière', `la mazda ${N} ${R}, en arrière`], ['facture 2020 normanvile', `facture ${N} normanvile`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
    // a near-match never scrubs a name by itself (net 1); a text that is only one is a street mention (net 2, ERRATA 36 g)
    expect(scrubText('on passe par belechasse')).toBe('on passe par belechasse');
    for (const s of ['cartie', 'sommerled']) expect(scrubText(s), s).toBe(R);
  });
  it('(b) a word written exactly as one of the scrub\'s own words is never a near-match (« place » / Plage, « matin » / Martin, « Laramie » / Laramée)', () => {
    for (const s of ['il reste 1 place jeudi', 'Ram 1500 Laramie', 'vers 10 Heures', 'Payé 300 $ comptant + 87,40 $ Visa', 'Commande 3315 arrivée chez Lordco',
      'facture 2045 payée', 'Le client arrive vers 14 h 15, prévoir 1 h 30']) {
      expect(scrubText(s), s).toBe(s);
    }
  });
});

describe('ERRATA 39 (round 7): the near-match guard is a real vocabulary — the 50 000 most frequent French and English words', () => {
  it('verify6\'s 36 everyday words read as a street one letter off (near6.out) no longer hide a number a closed context explains', () => {
    const words = 'souvent signée signé poulie pompe bobine cardan biellette sabot cabine capot coffre hayon patron ruelle condo stationné stationnée parti commencé inspecter aligné arrivage original rouille rouillé corrodé craqué cassé crevé peinture neige glace moyen étroit arrière'.split(' ');
    expect(words).toHaveLength(36);
    const hit = words.filter((w) => [`facture 1234 ${w}`, `payé 120 ${w}`, `vers 1430 ${w}`].some((t) => scrubText(t) !== t));
    expect(hit).toEqual([]);
    for (const s of ['Facture 1234 signée par le client', 'Pièce 18-2271 poulie de tendeur', 'NGK 6619 bobine à changer', 'Commande 5521 capot à peindre',
      'Payé 450 rouille sur le cadre', 'vers 1430 stationné devant']) expect(scrubText(s), s).toBe(s);
  });
  it('an exact street still counts, and the lead\'s near-matches (no word of either list) still veto', () => {
    expect(scrubText('facture 1234 fleury')).toBe(`facture ${N} fleury`);
    expect(scrubText('payé 120 rouge')).toBe(`payé ${N} rouge`);
    for (const [s, out] of [['facture 3300 cartie', `facture ${N} cartie`], ['Soumission 4500 belechasse', `Soumission ${N} belechasse`], ['facture 2020 normanvile', `facture ${N} normanvile`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
});

describe('ERRATA 29: the contexts are closed lists — « bon », the model numbers of each make (data/car-models.ts)', () => {
  it('« bon » explains a number only in « bon de commande / bon de travail / bon no / bon n° / bon # »', () => {
    for (const s of ['Bon de travail 4512 : freins', 'bon de commande 2210 envoyé', 'bon no 4512 envoyé', 'bon n° 4512', 'bon #4512']) expect(scrubText(s), s).toBe(s);
    for (const [s, out] of [['bon 4512 alors', `bon ${N} alors`], ['bon 3515 viaux, à demain', `bon ${N} ${R}, à demain`]] as const) expect(scrubText(s), s).toBe(out);
  });
  it('a model\'s number only from its make\'s closed list: « Mazda 3 », « RX 350 », « Silverado 1500 », « C 300 », « BMW 328i », « Chrysler 300 »; never « mazda 4550 »', () => {
    for (const s of ['Mazda 3 2014', 'Mazda 6 bruit de roulement', 'Lexus RX 350 2015', 'Silverado 1500 noir', 'un 1500 Silverado', 'Mercedes C 300', 'BMW 328i 2012', 'Chrysler 300 2012',
      'Ford Transit 250 2019', 'Ram 2500 Cummins', 'Lexus IS 250 2012']) {
      expect(scrubText(s), s).toBe(s);
    }
    for (const [s, out] of [['la mazda 4550 sommerled', `la mazda ${N} ${R}`], ['Corolla 455 zorblatt', `Corolla ${N} zorblatt`], ['mazda 1234 demain', `mazda ${N} demain`],
      ['it is 300 zorblatt', `it is ${N} zorblatt`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
});

describe('ERRATA 30: a unit before a number hides it, always', () => {
  it('« app / appt / apt / appart / appartement / logement / log / unité / unit / suite / local / bureau / porte » + « no / n° / numéro / # / : » + a number', () => {
    for (const [s, out] of [['sur forester, app numéro 3', `sur forester, app numéro ${N}`], ['Dunlop, local 12', `Dunlop, local ${N}`], ['porte 2, 1985 lincoln', `porte ${N}, ${N} lincoln`],
      ['sur forester, app. no 3', `sur forester, app. no ${N}`], ['Dunlop, appartement numéro 12', `${R}, appartement numéro ${N}`], ['logement: 4', `logement: ${N}`],
      ['appart 6B', `appart ${N}`], ['Au 2e étage, porte 3', `Au 2e étage, porte ${N}`], ['unité 14', `unité ${N}`], ['suite #1100', `suite #${N}`], ['log 3', `log ${N}`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
});

describe('ERRATA 31 WITHDRAWN (round 7): the street net hides the street; a small number keeps its fate by net 1 alone', () => {
  it('round 6\'s street texts: the mention is « [rue] », a loose small number a word follows or a weak lead stands before is still hidden', () => {
    for (const [s, out] of [['sur avalon\nau 12', `sur avalon\nau ${N}`], ['On est sur Wagner. Le 12, porte de côté.', `On est sur ${R}. Le ${N}, porte de côté.`],
      ['rue des Érables à Laval… c\'est le 45', `${R} à Laval... c'est le ${N}`], ['on est sur fleury, au 12', `on est sur ${R}, au ${N}`],
      ['au coin de Papineau, le 14', `au coin de ${R}, le 14`], ['on est sur la rue Wagner, passez le 14', `on est sur la ${R}, passez le 14`],
      ['Je suis à Laval, camion 2', 'Je suis à Laval, camion 2'], ['sur Wagner, 2 ou 3 jours', `sur ${R}, 2 ou 3 jours`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
    setKnownStreets(['55 rue Tillemont, Montréal']);
    expect(scrubText('tillemont. c\'est le 14')).toBe(`${R}. c'est le ${N}`);
  });
  it('what explains a small number explains it beside a mention too: a count, a unit, a time, a date, money, an ordinal, « fois », an exit, a decimal, a code, a model', () => {
    for (const s of ['2 Golf et 1 Jetta', '3 pneus à changer', '5 L d\'huile', 'vers 9 h 30', 'le 14 décembre', 'samedi 4', '40 $ de rabais', '2e étage', 'sonnez 2 fois', 'sortie 76',
      'essieu 3.73', 'transmission 62TE', 'Mercedes C300 2016 4MATIC', 'ma Mazda 3 2016']) {
      expect(scrubText(`sur Wagner, ${s}`), s).toBe(`sur ${R}, ${s}`);
    }
  });
  it('a word that only looks like a mention is none: « il a été », « à côté du parc », « la rue est bloquée », the pronoun « on » (« on ferme »)', () => {
    for (const s of ['il a été payé, encore 2', 'garé à côté du parc, le 14', 'la rue est bloquée, le 14', 'On ferme à 17 h 30, le 24', 'le 2 janv. on rouvre, le 3']) expect(scrubText(s), s).toBe(s);
    // English « on » before a capitalised name, or after « live / I'm / we are… »
    expect(scrubText('we are on Wagner, number 12')).toBe(`we are on ${R}, number 12`);
    expect(scrubText('I live on cartier, 12')).toBe(`I live on ${R}, 12`);
  });
});

describe('ERRATA 32: postal codes and phones, after ERRATA 28\'s normalisation', () => {
  it('verify5\'s postal codes and phones (#40, #41, #55–58) and every variant of that kind: 0 leak', () => {
    expect(leaky5(V5.forms.filter((f) => f.postal || f.phone))).toEqual([]);
    const pp = V5.variants.filter((f) => f.postal || f.phone);
    expect(pp.length).toBeGreaterThanOrEqual(25);
    expect(leaky5(pp)).toEqual([]);
  });
  it('a postal code: letter-digit-letter, 0 to 3 signs, digit-letter-digit, any case, letters glued before or after', () => {
    for (const [s, out] of [['H2G/2P3', '[code postal]'], ['H2G_2P3', '[code postal]'], ['H2G·2P3', '[code postal]'], ['H2G−2P3', '[code postal]'], ['h2g2p3qc', '[code postal]qc'],
      ['MontréalH2G 2P3', 'Montréal[code postal]'], ['H2G 2P3QC', '[code postal]QC'], ['(H2G - 2P3)', '([code postal])'], ['H 2 G 2 P 3', '[code postal]'], ['qch2g 2p3', 'qc[code postal]']] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('a phone: a run of digits, at most 3 signs between two of them, exactly 10 digits (11 starting with 1); in a longer run, any 3-3-4 group', () => {
    for (const [s, out] of [['appelez au 51 45 55 12 34', 'appelez au [téléphone]'], ['5 1 4 5 5 5 1 2 3 4', '[téléphone]'], ['51-45-55-12-34', '[téléphone]'],
      ['514//555 1234', '[téléphone]'], ['514 . 555 . 1234', '[téléphone]'], ['1 514 555 1234', '[téléphone]'], ['+1 (514) 555-1234 poste 22', '[téléphone]'],
      ['514/555-1234', '[téléphone]'], ['cell: 514 555 1234, merci', 'cell: [téléphone], merci']] as const) {
      expect(scrubText(s), s).toBe(out);
    }
    // after another number or a code, the groups in a row that make a phone (fix6, found on the stack: a marker « (z33) »)
    for (const [s, out] of [['camion 2 514 555 12 34', 'camion 2 [téléphone]'], ['(z33) 514 555 12 34', '(z33) [téléphone]'], ['(z70) 51 45 55 12 34', '(z70) [téléphone]']] as const) {
      expect(scrubText(s), s).toBe(out);
    }
    // a longer run: its 3-3-4 group (the small numbers before it then meet ERRATA 27a: a word follows them)
    expect(scrubText('réf 77 2 514 555 1234')).toMatch(/^réf \S+ \S+ \[téléphone\]$/);
  });
  it('its false positives are measured: tire sizes, dates with times, lists of days and counts, positions, a VIN, part numbers stay', () => {
    for (const s of ['4 pneus 225/65R17 et 2 en 205 55 16', 'le 2026-12-17 14:30', 'créé 2026-12-10T14:02:00.123456+00:00', 'Disponible les 12, 13, 14, 15 et 16 décembre',
      'VIN 2HGFC2F59JH512345', 'Pièce 52-1145 et 52-4471', 'Total 1 234,56 $ ou $1,234.56', '45.5312898, -73.6544639']) {
      expect(scrubText(s), s).not.toContain('[téléphone]');
      expect(scrubText(s), s).not.toContain('[code postal]');
    }
  });
});

describe('ERRATA 34: the price won back — each context closed, each under the street veto', () => {
  it('money after « reste / doit / dois / doit encore / solde / balance / acompte / taux (horaire) / tarif / prix : » and before « chacun / chaque / + pose / l\'unité »', () => {
    // (round 7, ERRATA 38: « reste » is « lives »; money only in « il reste N », « reste à payer », « reste N à payer », or with
    // a currency — « Payé 450 en cash, reste 120 » now hides its 120: scrub-nets.test.ts)
    for (const s of ['Il me doit encore 240 pour la batterie', 'Payé 450 en cash, il reste 120', 'il doit 180 pour les plaquettes', 'je dois 300 au garage', 'solde 1450 à la livraison',
      'balance 320 à payer', 'acompte 200 reçu', 'Taux horaire 125, diag 1,5 h', 'taux 115', 'tarif 95 de l\'heure', 'Prix : 210', '4 pneus Michelin X-Ice à 189 chacun',
      'à 189 chaque', 'Prix du pneu 245 75 R16 : 210 + pose 25', 'Bougies à 12 $ l\'unité']) {
      expect(scrubText(s), s).toBe(s);
    }
    // « 189 l'unité »: the street layers read « 189 de l'Unité » first (Rue de l'Unité is a street of the region)
    expect(scrubText('Bougies à 189 l\'unité')).toBe(`Bougies à ${A}`);
  });
  it('a part\'s number after « pièce / part / réf » or a parts brand of the closed list (« # » between allowed); no brand of the list is a street of the region', () => {
    for (const s of ['Pièce Napa #4502 en back order', 'Bougies NGK 6619 x 6', 'Pièce 52-1145 commandée', 'part 4471 en stock', 'filtre Fram 3614', 'Motorcraft 1234 et Wix 51515',
      'Bosch 3330 à poser', 'réf 8812 arrivée']) {
      expect(scrubText(s), s).toBe(s);
    }
    const names = new Set(REGION_STREETS.split('\n'));
    for (const b of ['napa', 'ngk', 'bosch', 'denso', 'motorcraft', 'acdelco', 'mopar', 'monroe', 'moog', 'raybestos', 'akebono', 'wix', 'fram', 'purolator', 'champion', 'autolite', 'dayco', 'gates']) {
      expect(names.has(b), b).toBe(false);
    }
  });
  it('a 24-hour time (0000–2359) after « vers / à / avant / après / entre / dès », in a text that names no street', () => {
    for (const s of ['Le client arrive vers 1430', 'à 0730 demain', 'avant 1600 svp', 'après 1215', 'entre 1300 et 1500', 'dès 0800']) expect(scrubText(s), s).toBe(s);
    for (const [s, out] of [['vers 2460', `vers ${N}`], ['vers 1290', `vers ${N}`], ['il a 1430', `il a ${N}`], ['jsuis sur wagner a 1430', `jsuis sur wagner a ${N}`],
      ['on est sur Wagner, à 1430', `on est sur ${R}, à ${N}`], ['on est sur wagner, à 1430', `on est sur wagner, à ${N}`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('the street veto beats each of them; a door code stays hidden', () => {
    for (const [s, out] of [['reste 120 papineau', `reste ${A}`], ['reste 120 cartie', `reste ${A}`], ['vers 1430 fleury', `vers ${A}`], ['vers 1430 sommerled', `vers ${N} sommerled`], ['Napa #4502 dunlop', `Napa #${N} dunlop`], ['solde 1450 cartie', `solde ${N} cartie`],
      ['à 189 chacun, 1490 tilemont', `à 189 chacun, ${N} ${R}`], ['Code de la porte du garage : 4471', `Code de la porte du garage : ${N}`]] as const) {
      expect(scrubText(s), s).toBe(out);
    }
  });
  it('a date with « juill. » (the short month the app writes) is a date', () => {
    for (const s of ['dim. 4 juill. · 13 h – 17 h · avec le camion', 'le 4 juill.']) expect(scrubText(s), s).toBe(s);
  });
});

describe('ERRATA 21: Unicode white space before every layer; postal codes and phone numbers in any spacing', () => {
  it('a non-breaking, a narrow non-breaking or a thin space, a tab: read as a space; a zero-width space dropped', () => {
    expect(scrubText('mon cell: 514\u00a0555\u00a01234')).toBe('mon cell: [téléphone]');
    expect(scrubText('cell 514\u202f555\u202f1234')).toBe('cell [téléphone]');
    expect(scrubText('code postal H2G\u00a02P3')).toBe('code postal [code postal]');
    expect(scrubText('code postal H2G\u202f2P3')).toBe('code postal [code postal]');
    expect(scrubText('code H2G\t2P3')).toBe('code [code postal]');
    expect(scrubText('4500\u200b papineau')).toBe(A);
  });
  it('a line break, 4 spaces or a comma between the halves of a postal code, glued to « QC »; a phone\'s groups on two lines or with a comma', () => {
    for (const [s, out] of [['Longueuil J4K    2T3', 'Longueuil [code postal]'], ['mon code H2S\n3J9', 'mon code [code postal]'], ['code postal h4c,2b8', 'code postal [code postal]'],
      ['Montreal QCH3N1T5', 'Montreal QC[code postal]'], ['Montréal, qch2g 2p3', 'Montréal, qc[code postal]'], ['code postal H2G , 2P3', 'code postal [code postal]'],
      ['cell 514\n555-1234', 'cell [téléphone]'], ['cell 514 555\n1234', 'cell [téléphone]'], ['cell 514,555-1234', 'cell [téléphone]'],
      ['appelez au 514, 555 1234 svp', 'appelez au [téléphone] svp']] as const) expect(scrubText(s), s).toBe(out);
  });
  it('a customer\'s last 4 digits in a tool\'s result (`last4`, computed on the server) stay as such', () => {
    const r = scrubDeep({ last4: '1234', notes: 'zorblatt, 4500 ou 1234' }) as { last4: string; notes: string };
    expect(r).toEqual({ last4: '1234', notes: `zorblatt, ${N} ou ${N}` });
    expect(scrubDeep({ last4: '4500 papineau' })).toEqual({ last4: A });
  });
});

describe('A8: verify3\'s other false positives', () => {
  it('a model\'s number then its year (not a phone), an exit of a highway, a document\'s number', () => {
    for (const s of ['Lexus RX 350 2015, 4 pneus 235/55R20', 'Ford Transit 250 2019 toit haut, 210 000 km', 'Ford F-250 2017 6,2 L, essieu 3.73, 162 000 km',
      'Sortie 41 de l\'autoroute 20', 'Commande 2210 Napa pour la Civic 2012', 'Estimation 1045 envoyée par texto']) {
      expect(scrubText(s), s).toBe(s);
    }
    // a real local number with a space is still a phone
    expect(scrubText('appelle-la au 555 2015')).toBe('appelle-la au [téléphone]');
  });
});

describe('the shop\'s own words: fix3\'s 215 phrases, verify3\'s 40, fix4\'s 160, fix5\'s 30 (false positives, counted apart)', () => {
  const all = [...(shopTalk as { phrases: string[] }).phrases];
  it('shop-talk.json holds fix3\'s 215 phrases, verify3\'s 40, fix4\'s 160 and fix5\'s 30', () => {
    expect(all.length).toBeGreaterThanOrEqual(445);
    for (const p of F.keep) expect(all, p).toContain(p);
  });
  it('« [adresse] » where there is no address: at most 2 %; « [n°] » on a harmless number (the price of ERRATA 21, then 26–31 and 34: fix5 46 of 445, fix6 80): at most 18 %', () => {
    const adr = all.filter((p) => scrubText(p).includes(A)).map((p) => `${p} → ${scrubText(p)}`);
    const num = all.filter((p) => !scrubText(p).includes(A) && scrubText(p).includes(N)).map((p) => `${p} → ${scrubText(p)}`);
    // round 7 (ERRATA 36): a street mention « [rue] » counted apart — in these texts, which hold no address, every one is a
    // word that was no street of the person's (a name, a place word): its own price
    const rue = all.filter((p) => scrubText(p).includes(R)).map((p) => `${p} → ${scrubText(p)}`);
    const other = all.filter((p) => scrubText(p) !== p && !scrubText(p).includes(A) && !scrubText(p).includes(N) && !scrubText(p).includes(R)).map((p) => `${p} → ${scrubText(p)}`);
    console.log(`SHOP-TALK ${all.length} phrases: [adresse] ${adr.length} (${(100 * adr.length / all.length).toFixed(1)} %), [n°] only ${num.length} (${(100 * num.length / all.length).toFixed(1)} %), [rue] ${rue.length}, other ${other.length}\n${[...adr, ...num, ...rue, ...other].join('\n')}`);
    expect(adr.length / all.length, adr.join('\n')).toBeLessThanOrEqual(0.02);
    expect(num.length / all.length, num.join('\n')).toBeLessThanOrEqual(0.18);
    expect(rue.length / all.length, rue.join('\n')).toBeLessThanOrEqual(0.03);
    expect(other, 'no other change (a phone, a link)').toEqual([]);
  });
});
