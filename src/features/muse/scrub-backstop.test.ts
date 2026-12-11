// The scrub after verify3 (ERRATA-v2 item 18, round 4): no LEAK — a civic number with its street, a unit with its street, a
// full postal code — in any form verify2 and verify3 wrote (tests/fixtures/scrub-qc.json, privacy-forms.json), the street
// layers widened (A1–A6: a listed name that starts with « notre / le / la / grand… », a make that is a street, a number
// after « rdv / job / 10h », 1- and 2-digit civic numbers, « parc / park », a postal code spaced around its dash), the
// FOURTH layer (A7, the number backstop: a number no context explains, a word after it → « [n°] »; a lead before it →
// « [n°] »), and the false positives verify3 found (A8). The shop's own words (fix3's 215 + verify3's 40) are measured:
// « [adresse] » where there is no address and « [n°] » on an unexplained number are counted APART (the second is the
// intended cost of the backstop).
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import shopTalk from '../../../tests/fixtures/shop-talk.json';
import scrubQc from '../../../tests/fixtures/scrub-qc.json';
import forms from '../../../tests/fixtures/privacy-forms.json';
import { REGION_STREETS } from '../../../supabase/functions/muse/data/region-streets';
import { scrubText, setRegionStreets, setKnownStreets, addressSpans } from '../../../supabase/functions/muse/scrub';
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
  it('a time\'s minutes are never a civic number (« 10 h 30 Julie », « 3 h 30 de route »)', () => {
    for (const s of ['rendez-vous à 10 h 30 Julie', '3 h 30 de route', 'à 9h 15 Pierre arrive']) expect(scrubText(s), s).toBe(s);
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

describe('A7: the backstop, the fourth and last layer (ERRATA 18)', () => {
  it('an unexplained number with a word after it (same line or the next) → « [n°] »; the word stays', () => {
    // no street layer reads these (not listed, not on file, no type): the backstop takes the number
    expect(scrubText('le client est au fond, 7781 zorblatt')).toBe(`le client est au fond, ${N} zorblatt`);
    expect(scrubText('aller 9123 qwertyville après dîner')).toBe(`aller ${N} qwertyville après dîner`);
    expect(scrubText('8124\nxyzabc')).toBe(`${N}\nxyzabc`);
    expect(scrubText('4500, zorblatt')).toBe(`${N}, zorblatt`);
  });
  it('a lead before a number → « [n°] » whatever follows (but a date, a time, a price or a measure said as such)', () => {
    expect(scrubText("j'habite au 7781")).toBe(`j'habite au ${N}`);
    expect(scrubText('adresse: 7781 Ford')).toBe(`adresse: ${A}`);
    expect(scrubText("mon adresse c'est le 4500, merci")).toBe(`mon adresse c'est le ${N}, merci`);
    expect(scrubText('adresse :\n4500\n')).toBe(`adresse :\n${N}\n`);
    // a lead beats a make (A2): the street layers take it whole
    expect(scrubText('mon adresse est 9123 Mustang')).toBe(`mon adresse est ${A}`);
    expect(scrubText("I'm at 2000 Mustang")).toBe(`I'm at ${A}`);
    for (const s of ['on se voit au 25 décembre', 'au 10 h', 'payé au 40 $ près', 'rotation au 10 000 km', 'come to 3 appointments a day', 'at 8 appointments a day']) {
      expect(scrubText(s), s).toBe(s);
    }
  });
  it('explained, kept: a price (« $ » or a price word)', () => {
    for (const s of ['40 $', '$40 de pièces', '40 dollars', '80 piasses', '80 balles', '40 + tx', 'prix 250 pour la job', 'total 1250 avec taxes', 'payé 600 comptant',
      'dépôt 50 reçu', '150 de pièces', '120 de main-d’oeuvre']) expect(scrubText(s), s).toBe(s);
  });
  it('explained, kept: a time (« 10 h », « 10h30 », « 10:30 », its minutes)', () => {
    for (const s of ['rdv 10 h demain', 'à 10h30 Julie', 'vers 14:30 Pierre', 'le client arrive vers 14 h 15, prévoir 1 h 30', 'entre 13 et 17 jeudi', 'de 9 à 5 tous les jours']) {
      expect(scrubText(s), s).toBe(s);
    }
  });
  it('explained, kept: a measure (km, mi, L, V, A, CCA, %, psi…)', () => {
    for (const s of ['120 000 km', '30 mi de plus', '5 L d\'huile', '12 V batterie', '120 A alternateur', '650 CCA Interstate', '50 % usé', '35 psi partout', '17 po jantes']) {
      expect(scrubText(s), s).toBe(s);
    }
  });
  it('explained, kept: a car\'s year next to its make or model, a model\'s number next to its make or model', () => {
    for (const s of ['2012 Honda Civic', 'Civic 2012 grise', 'Lexus RX 350 2015, 4 pneus', 'Silverado 1500 noir', 'un 1500 Silverado blanc', 'Ford F-150 rouge',
      'Mercedes Sprinter 2500 2018 diesel', 'Ford Transit 250 2019 toit haut', 'Mazda 3 2014 grise', 'Acura MDX 2014 blanche', 'Ram 2500 Cummins']) {
      expect(scrubText(s), s).toBe(s);
    }
  });
  it('explained, kept: a count before a countable noun (an adjective between), a date with its month, a highway or an exit', () => {
    for (const s of ['4 pneus', '3 derniers jours', '2 gros camions', '6 bougies NGK', '3 rendez-vous demain', '2 clients ce matin', '12 lignes de facture',
      'le 22 février', 'Dec 18 between 9 and 1', 'le 15 de chaque mois', 'la 20 Ouest', 'autoroute 40 direction', 'sortie 76 Laval', 'Sur la 640 Est vers Terrebonne',
      'Prendre la 440 Laval puis la 15 Nord', 'Sortie 41 de l\'autoroute 20, puis 2 km sur la route 132']) {
      expect(scrubText(s), s).toBe(s);
    }
  });
  it('explained, kept: a document number after « soumission / facture / estimation / commande / dossier / n° / # / réf / bon de travail »', () => {
    for (const s of ['Soumission 2231 Bouchard acceptée', 'Facture 1234 Julie', 'Estimation 1045 Roy envoyée par texto', 'Commande 2210 Napa pour la Civic 2012',
      'dossier 4412 Gagnon', 'n° 5521 Tremblay', 'No. 5521 Tremblay', 'Réf. 7781 Gagnon, pièces arrivées', 'Bon de travail 4512 Tremblay : freins']) {
      expect(scrubText(s), s).toBe(s);
    }
  });
  it('explained, kept: a phone\'s last 4 digits already shown as such', () => {
    for (const s of ['son numéro finit par 1234 Julie', 'cell …1234 Pierre', 'se terminant par 5678 aussi']) expect(scrubText(s), s).toBe(s);
  });
  it('no word after it: nothing to hide (« Camion 2 », « 2026-12-17 », « 4500 » alone, « 4500 - 12 »)', () => {
    for (const s of ['Camion 2', '2026-12-17', '4500', 'job 1234', 'Total 125\nTaxes incluses', 'Pneus: 4\nHuile: 5W-30', '4 x 4 = 16']) expect(scrubText(s), s).toBe(s);
  });
  it('the card\'s address box is not the backstop: it shows the card\'s own words (§12)', () => {
    expect(addressWords(['aller 9123 qwertyville après dîner'])).toBeNull();
    expect(addressWords(['pickup 3550 notre-dame ouest demain'])).toBe('3550 notre-dame ouest');
  });
});

describe('A8: verify3\'s other false positives', () => {
  it('a document number followed by a surname, a model\'s number then its year (not a phone), an exit of a highway', () => {
    for (const s of ['Soumission 2231 Bouchard acceptée, 4 pneus 225/60R18', 'Estimation 1045 Roy envoyée par texto', 'Bon de travail 4512 Tremblay : freins avant et arrière',
      'Réf. 7781 Gagnon, pièces arrivées', 'Commande 2210 Napa pour la Civic 2012', 'Lexus RX 350 2015, 4 pneus 235/55R20', 'Ford Transit 250 2019 toit haut, 210 000 km',
      'Ford F-250 2017 6,2 L, essieu 3.73, 162 000 km', 'Sortie 41 de l\'autoroute 20, puis 2 km sur la route 132', 'Prendre la 440 Laval puis la 15 Nord']) {
      expect(scrubText(s), s).toBe(s);
    }
    // a real local number with a space is still a phone
    expect(scrubText('appelle-la au 555 2015')).toBe('appelle-la au [téléphone]');
  });
});

describe('the shop\'s own words: fix3\'s 215 phrases, verify3\'s 40, fix4\'s 160 (false positives, counted apart)', () => {
  const all = [...(shopTalk as { phrases: string[] }).phrases];
  it('shop-talk.json holds fix3\'s 215 phrases, verify3\'s 40 and fix4\'s 160', () => {
    expect(all.length).toBeGreaterThanOrEqual(415);
    for (const p of F.keep) expect(all, p).toContain(p);
  });
  it('« [adresse] » where there is no address: at most 2 %; « [n°] » on a number nobody explained: at most 3 % (measured, fix4)', () => {
    const adr = all.filter((p) => scrubText(p).includes(A)).map((p) => `${p} → ${scrubText(p)}`);
    const num = all.filter((p) => !scrubText(p).includes(A) && scrubText(p).includes(N)).map((p) => `${p} → ${scrubText(p)}`);
    const other = all.filter((p) => scrubText(p) !== p && !scrubText(p).includes(A) && !scrubText(p).includes(N)).map((p) => `${p} → ${scrubText(p)}`);
    console.log(`SHOP-TALK ${all.length} phrases: [adresse] ${adr.length} (${(100 * adr.length / all.length).toFixed(1)} %), [n°] only ${num.length} (${(100 * num.length / all.length).toFixed(1)} %), other ${other.length}\n${[...adr, ...num, ...other].join('\n')}`);
    expect(adr.length / all.length, adr.join('\n')).toBeLessThanOrEqual(0.02);
    expect(num.length / all.length, num.join('\n')).toBeLessThanOrEqual(0.03);
    expect(other, 'no other change (a phone, a link)').toEqual([]);
  });
});
