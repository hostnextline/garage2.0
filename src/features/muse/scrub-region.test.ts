// The scrub's three layers after verify2 (contract §12, errata 13, fix3 A): the region's street list (third layer, built
// from OpenStreetMap), what each generic rule now reads (« ch » without its period, a number and its street on two lines,
// « chez nous », « c'est le », ALL CAPS), the unit that goes with its street, and the false positives measured on the
// shop's own words (tests/fixtures/shop-talk.json: at most 3 %).
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import shopTalk from '../../../tests/fixtures/shop-talk.json';
import regionFile from '../../../supabase/functions/muse/data/region-streets.ts?raw';
import { REGION_STREETS } from '../../../supabase/functions/muse/data/region-streets';
import { scrubText, setRegionStreets, regionStreets, setKnownStreets } from '../../../supabase/functions/muse/scrub';
import { addressWords } from '../../../supabase/functions/muse/words';

const A = '[adresse]';

describe('the region\'s street list (data/region-streets.ts, errata 13)', () => {
  it('holds the region\'s names, folded, with OpenStreetMap\'s attribution and the script that rebuilds it', () => {
    expect(regionFile).toContain("© les contributeurs d'OpenStreetMap");
    expect(regionFile).toContain('ODbL');
    expect(regionFile).toContain('ops/generateurs/rues/build.mjs');
    const names = REGION_STREETS.split('\n').filter(Boolean);
    expect(names.length).toBeGreaterThan(15_000);
    // folded: lower case, no accent, no type, no « de / du », « st » = « saint »
    for (const n of ['beaubien', 'langelier', 'henri julien', 'coteau rouge', 'cote sainte catherine', 'gauchetiere', 'saint laurent', 'jarry', 'hochelaga', 'delorimier', 'lorimier', 'chambly']) {
      expect(names, n).toContain(n);
    }
    for (const n of names.slice(0, 2000)) expect(n).toMatch(/^[a-z0-9' ]+$/);
    expect(names).not.toContain('rue beaubien');
    expect(names).not.toContain('saint-laurent');
  });
  it('loads in well under a second, and the first scrub after it is quick (one instance, once)', () => {
    const t0 = performance.now();
    const n = setRegionStreets(REGION_STREETS);
    const t1 = performance.now();
    scrubText("prendre l'auto 2875 beaubien puis revenir, Mazda 3 2014, 4 pneus 225/65R17");
    const t2 = performance.now();
    expect(n).toBe(regionStreets());
    expect(n).toBeGreaterThan(15_000);
    expect(t1 - t0).toBeLessThan(500);
    expect(t2 - t1).toBeLessThan(200);
    setRegionStreets('');
  });
});

describe('with the region\'s list (as on the server)', () => {
  beforeAll(() => { setRegionStreets(REGION_STREETS); });
  afterAll(() => { setRegionStreets(''); });

  it('a street of the region, written any way, is an address (verify2 f34, f12, f36)', () => {
    expect(scrubText("prendre l'auto 2875 beaubien puis revenir")).toBe(`prendre l'auto ${A} puis revenir`);
    expect(scrubText('voisin 8770 langelier a la clé')).toBe(`voisin ${A} a la clé`);
    expect(scrubText('je reste 1270 jarry est')).toBe(`je reste ${A}`);
    expect(scrubText('le 4870 de la roche, merci')).toBe(`le ${A}, merci`);
    expect(scrubText('5000 cote des neiges')).toBe(A);
    expect(scrubText('1000 La Gauchetière O')).toBe(A);
    expect(scrubText('2100 delorimier')).toBe(A);
    expect(scrubText('225 St Zotique E')).toBe(A);
    // across one line break, with its unit
    expect(scrubText('client au 4501\nontario est #204')).toBe(`client au ${A}`);
  });
  it('the deny list: a make, a model, a brand, a unit, a shop word or a town counted is no street without its type', () => {
    for (const s of ['Il conduit un 1500 Silverado 2017', 'On a fait 12 Civic et 14 Corolla', '2 Ranger et 1 Explorer', 'jantes 18 Pirelli Scorpion',
      '2 Golf et 1 Jetta', '4 Cooper CS5', '120 de main-d’oeuvre', 'Déjà venu chez nous : 1 visite']) {
      expect(scrubText(s), s).toBe(s);
    }
    // ERRATA 26: a deny-list word that is a street of the region vetoes the number before it (« Rue Main », « avenue des Pins »)
    for (const [s, out] of [['120 de main d’oeuvre', '[n°] de main d’oeuvre'], ['connecteur 4 pins', 'connecteur [n°] pins']] as const) expect(scrubText(s), s).toBe(out);
    // a count before a listed street or town is no « [adresse] » (the street layers' count list), but ERRATA 21 hides its
    // number: « countList yields to a street »; a year a listed street follows (« de Julie ») is hidden the same way
    for (const [s, out] of [['3 Laval et 2 Longueuil', '[n°] Laval et [n°] Longueuil'], ['2 Tremblay et 1 Gagnon', '[n°] Tremblay et [n°] Gagnon'],
      ['J’ai fait 2 Saint-Laurent et 1 Anjou', 'J’ai fait [n°] Saint-Laurent et [n°] Anjou'], ['Le Malibu 2018 de Julie', 'Le Malibu [n°] de Julie']] as const) {
      expect(scrubText(s), s).toBe(out);
    }
    // ERRATA 18, A4: a 1- or 2-digit civic number before a listed street is an address (a count only in a list of counts)
    expect(scrubText('J’ai fait 2 Saint-Laurent')).toBe(`J’ai fait ${A}`);
    // with its type, or 3 digits for a town, it is one
    expect(scrubText('12 rue Ranger')).toBe(A);
    expect(scrubText('350 Laval, app 2')).toBe(A);
    expect(scrubText('350 Victoria payée')).toBe(`${A} payée`);
  });
  it('the shop\'s own words (tests/fixtures/shop-talk.json, ≥ 150 phrases): no « [adresse] » but the two left on purpose (the « [n°] » of ERRATA 21 are measured in scrub-backstop.test.ts)', () => {
    const phrases = (shopTalk as { phrases: string[] }).phrases;
    expect(phrases.length).toBeGreaterThanOrEqual(150);
    const changed = phrases.filter((p) => scrubText(p).includes(A)).map((p) => `${p} → ${scrubText(p)}`);
    // measured at fix3: 0 of 215; fix4 (255 with verify3's 40): the one left on purpose — « client 6789 st-hubert » is an
    // address (verify3 f2), so « Client 3307 Lapointe » goes too; since round 6 a fleet's « unité 14 » is a unit: « unité [n°] »
    // (ERRATA 30), no « [adresse] »
    expect(changed).toEqual(['Client 3307 Lapointe : rappel huile → Client [adresse] : rappel huile']);
  });
  it('the card\'s address box reads the same streets (words.ts → addressSpans)', () => {
    expect(addressWords(["prendre l'auto 2875 beaubien puis revenir"])).toBe('2875 beaubien');
    expect(addressWords(['voisin 8770 LANGELIER a la clé'])).toBe('8770 LANGELIER');
    expect(addressWords(['Mon adresse:\n3200\nrue Hochelaga'])).toBe('3200 rue Hochelaga');
    expect(addressWords(['Il conduit un 1500 Silverado 2017'])).toBeNull();
  });
});

describe('the generic layers alone (no list): what verify2 found', () => {
  afterEach(() => { setKnownStreets([]); });
  it('« ch / pl / crois / av / boul / bd / rte / mtée » without their period are types (A1)', () => {
    for (const s of ['3456 ch du coteau-rouge', '1850 ch de Chambly', '10 pl Ville-Marie', '22 crois des Hirondelles', '4500 boul Pie-IX', '4500 bd Rosemont',
      '245 rte de l’Église', '250 mtée des Pionniers', '12 av du Parc']) {
      expect(scrubText(s), s).toBe(A);
    }
    expect(scrubText("c'est le 3456 ch du coteau-rouge a longueuil")).toBe(`c'est le ${A} a longueuil`);
    // horsepower and « plus » are no street (no « [adresse] »); « ch » is a street's type, so never a unit: ERRATA 21 hides a
    // number of 3 digits before it
    for (const s of ['il reste 2 pl de libre', 'un moteur de 400 ch de puissance', 'moteur de 300 ch, 2 turbos', '5W-30, P0420, 4,4 L, 650 CCA, 400 ch']) {
      expect(scrubText(s), s).not.toContain(A);
    }
    // ERRATA 34: « reste » before a number says money (or what is left): kept; without it, « pl » is no count noun of the
    // lists and a word follows the number (ERRATA 27a)
    expect(scrubText('il reste 2 pl de libre')).toBe('il reste 2 pl de libre');
    expect(scrubText('encore 2 pl de libre')).toBe('encore [n°] pl de libre');
    expect(scrubText('un moteur de 400 ch de puissance')).toBe('un moteur de [n°] ch de puissance');
    // on file, « ch » without its period is a type too (the street on file is the proof)
    setKnownStreets(['3400 chemin du Coteau-Rouge, Longueuil']);
    expect(scrubText('3456 ch coteau-rouge')).toBe(A);
  });
  it('a civic number and its street on two lines (A2)', () => {
    expect(scrubText('On est au 1600\nboul. Saint-Martin Ouest, Laval')).toBe(`On est au ${A}, Laval`);
    expect(scrubText('Mon adresse:\n3200\nrue Hochelaga')).toBe(`Mon adresse:\n${A}`);
    expect(scrubText('1600 boul.\nSaint-Martin Ouest')).toBe(A);
    expect(scrubText('4500\nde lorimier')).toBe(A);
    // two line breaks, or a list, stay apart (no « [adresse] »); ERRATA 21: a number of 3 to 5 digits nothing explains is hidden
    for (const s of ['Total 125\nTaxes incluses']) expect(scrubText(s), s).toBe(s);
    // ERRATA 27a: a word after the number on the next line hides a number of 1 or 2 digits
    expect(scrubText('Pneus: 4\nHuile: 5W-30')).toBe('Pneus: [n°]\nHuile: 5W-30');
    expect(scrubText('3200\n\nrue Hochelaga est fermée')).toBe('[n°]\n\nrue Hochelaga est fermée');
  });
  it('the words before the number that say an address follows (A3)', () => {
    for (const [s, out] of [
      ['venez chez nous 7070 henri-julien, la porte en arrière', `venez chez nous ${A}, la porte en arrière`],
      ['chez moi 55 bellechasse svp', `chez moi ${A} svp`], ['chez lui 340 marquette', `chez lui ${A}`], ['chez eux 12 fleury', `chez eux ${A}`],
      ['chez elle 900 beaubien', `chez elle ${A}`], ['on est au 4500 papineau', `on est au ${A}`], ['je reste au 1270 jarry', `je reste au ${A}`],
      ["j'habite 3400 marquette", `j'habite ${A}`], ["j'habite au 3400 marquette", `j'habite au ${A}`], ['je demeure au 88 gilford', `je demeure au ${A}`],
      ['situé au 5600 hochelaga', `situé au ${A}`], ['située au 5600 hochelaga', `située au ${A}`], ['venez au 245 bélanger', `venez au ${A}`],
      ["c'est le 3456 coteau-rouge", `c'est le ${A}`], ['my place is 55 Elm', `my place is ${A}`], ['I live at 77 Maple', `I live at ${A}`],
      ['come to 55 Elm', `come to ${A}`], ['je reste 1270 jarry', `je reste ${A}`]
    ] as const) expect(scrubText(s), s).toBe(out);
    for (const s of ["c'est le 15 décembre", 'Il reste 2 pneus', 'Déjà venu chez nous : 1 visite', 'come to 3 appointments a day', "c'est le 3 qui est brisé"]) {
      expect(scrubText(s), s).toBe(s);
    }
  });
  it('a street in ALL CAPITALS (A4), never a make, a model or a shop word', () => {
    expect(scrubText('voisin 8770 LANGELIER a la clé')).toBe(`voisin ${A} a la clé`);
    expect(scrubText('client 1234 SHERBROOKE EST')).toBe(`client ${A}`);
    for (const s of ['IL CONDUIT UN 1500 SILVERADO 2017', 'PAYÉ 600 COMPTANT', 'BATTERIE 650 CCA', 'On a fait 12 CIVIC', 'acheté 4 MICHELIN']) expect(scrubText(s), s).toBe(s);
  });
  it('the unit right after a street goes with it: one « [adresse] » (A5)', () => {
    for (const [s, out] of [
      ['4501 rue Ontario Est #204', A], ['4501 rue Ontario Est, #204, Montréal', `${A}, Montréal`], ['4500 rue Papineau app 3', A], ['4500 rue Papineau, app. 3', A],
      ['1000 rue De La Gauchetière Ouest bureau 2300, venir', `${A}, venir`], ['1200 McGill College Ave., Suite 1100', A], ['55 rue Elm local 4', A],
      ['55 rue Elm unité 5', A], ['55 rue Elm, porte 2', A], ['55 rue Elm apt 12B', A]
    ] as const) expect(scrubText(s), s).toBe(out);
    // a unit alone: its number hidden, always (ERRATA 30: « app [n°] », « porte [n°] »); a unit-civic alone goes whole (« #3-1401 »)
    expect(scrubText('sonner app 3')).toBe('sonner app [n°]');
    expect(scrubText('Au 2e étage, porte 3')).toBe('Au 2e étage, porte [n°]');
    expect(scrubText('sonner au #3-1401')).toBe(`sonner au ${A}`);
  });
});
