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

const A = '[adresse]', N = '[n°]';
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
    // explained: a van's model number (« 4500 Express », Chevrolet's), two measures (« 4500 miles », « 4500 watts »)
    expect(leaks.bare.sort()).toEqual(['express', 'miles', 'watts']);
    expect(leaks.capital.sort()).toEqual(['express', 'miles', 'watts']);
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
    for (const s of ['2012 Honda Civic', 'une 2018 Ford F-150', 'Le Lincoln Navigator 2018 de M. Roy', 'On a 2 Toyota et 3 Ford ce matin', 'sa 1999 Cadillac']) {
      expect(scrubText(s), s).toBe(s);
    }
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
    for (const [s, out] of [['4500', N], ['job 1234', `job ${N}`], ['ok,3515 zorblatt', `ok,${N} zorblatt`], ['demain…6790 zorblatt', `demain...${N} zorblatt`],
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
      'dossier 4412 en retard', 'Réf. 7781, pièces arrivées', 'Bon de travail 4512 : freins', 'facture #2287', 'PO 5521', 'facture n° 1234', 'Bon de travail 1187 fermé à 17 h 05']) {
      expect(scrubText(s), s).toBe(s);
    }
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
      ['Mazda 3 45 querbes', `Mazda 3 ${N} querbes`], ['On a 2 Tremblay et 1 Gagnon demain', `On a ${N} Tremblay et ${N} Gagnon demain`],
      ['au 12 sur cartier', `au ${N} sur cartier`], ['sortie 76 Laval', `sortie ${N} Laval`]] as const) expect(scrubText(s), s).toBe(out);
    // no street after it: stays (a count, a measure, a time, a car, « à Laval »)
    for (const s of ['4 pneus d\'hiver', '3 derniers jours', '2 gros camions', '6 bougies NGK', '3 rendez-vous demain', '12 lignes de facture', 'le 22 février',
      'Dec 18 between 9 and 1', 'le 15 de chaque mois', 'la 20 Ouest', 'autoroute 40 direction', 'J\'ai 3 clients à Laval et 2 à Longueuil', 'après 16 h Laval',
      'Pneus 4 saisons', 'Camion 2', 'Pneus: 4\nHuile: 5W-30', '4 x 4 = 16', '3,0 L twin turbo']) {
      expect(scrubText(s), s).toBe(s);
    }
    // after « camion / truck / van / job / équipe / voiture / unité »: stays when no street TYPE follows
    for (const s of ['camion 2 Denis', 'voiture 2 Ibrahim', 'job 14 Lavoie à 9 h']) expect(scrubText(s), s).toBe(s);
    expect(scrubText('camion 2 rue Fleury')).toBe(`camion ${A}`);
  });
  it('the card\'s address box is not the backstop: it shows the card\'s own words (§12)', () => {
    expect(addressWords(['aller 9123 qwertyville après dîner'])).toBeNull();
    expect(addressWords(['pickup 3550 notre-dame ouest demain'])).toBe('3550 notre-dame ouest');
  });
});

describe('ERRATA 28: one normalisation before every layer (`normalise`), and Meta gets the normalised text', () => {
  type F5 = Form & { id: number; civic?: string; street?: string; unit?: string; postal?: string; phone?: string };
  const V5 = (forms as unknown as { v5: { forms: F5[]; variants: F5[] } }).v5;
  const leaky5 = (list: readonly F5[]) => list.map((f) => ({ f, out: scrubText(f.in) })).filter(({ f, out }) => leakIs(f, out).leak)
    .map(({ f, out }) => `${f.id} ${JSON.stringify(f.in)} → ${JSON.stringify(out)} (${leakIs(f, out).why.join(', ')})`);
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
  it('« [adresse] » where there is no address: at most 2 %; « [n°] » on a harmless number (ERRATA 21\'s price, measured at fix5: 46 of 445): at most 11 %', () => {
    const adr = all.filter((p) => scrubText(p).includes(A)).map((p) => `${p} → ${scrubText(p)}`);
    const num = all.filter((p) => !scrubText(p).includes(A) && scrubText(p).includes(N)).map((p) => `${p} → ${scrubText(p)}`);
    const other = all.filter((p) => scrubText(p) !== p && !scrubText(p).includes(A) && !scrubText(p).includes(N)).map((p) => `${p} → ${scrubText(p)}`);
    console.log(`SHOP-TALK ${all.length} phrases: [adresse] ${adr.length} (${(100 * adr.length / all.length).toFixed(1)} %), [n°] only ${num.length} (${(100 * num.length / all.length).toFixed(1)} %), other ${other.length}\n${[...adr, ...num, ...other].join('\n')}`);
    expect(adr.length / all.length, adr.join('\n')).toBeLessThanOrEqual(0.02);
    expect(num.length / all.length, num.join('\n')).toBeLessThanOrEqual(0.11);
    expect(other, 'no other change (a phone, a link)').toEqual([]);
  });
});
