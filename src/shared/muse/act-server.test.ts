// @vitest-environment node
/* Muse's proposals, the server's pure parts read from vitest (contract §8.2, §15.1; like src/shared/map/server-road.test.ts).
   Owner: E3. The op of a step is a real RFC 4122 version 5 UUID, the same for the same proposal and step and nothing
   else; the app's card types are the server's, byte for byte; a kind is said once; the raw words read by the server (one
   phone, an address); an area's words and what Photon is asked; the moments offered (the shared cases of
   tests/fixtures/moments-cases.json, also read by src/domain/moment/moments-cases.test.ts); a price typed; what a card
   shows and what a stored answer keeps. The expected UUIDs come from another implementation (Python's uuid.uuid5). */
import { describe, it, expect, vi } from 'vitest';
import { opOf, uuidV5, NS_MUSE } from '../../../supabase/functions/muse/ops';
import { onePhone, addressWords } from '../../../supabase/functions/muse/words';
import { setKnownStreets } from '../../../supabase/functions/muse/scrub';
import serverCards from '../../../supabase/functions/muse/cards.ts?raw';
import appCards from './cardTypes.ts?raw';
import cases from '../../../tests/fixtures/moments-cases.json';

// the Deno-only modules (the database clients) are never reached by the pure parts tested here
vi.mock('../../../supabase/functions/_shared/db.ts', () => ({ adminDb: () => null, userDb: () => null, caller: async () => null, settings: async () => ({}), secret: async () => null }));
vi.mock('../../../supabase/functions/muse/db.ts', () => ({ asPerson: () => null, isAdmin: async () => false, museSettings: async () => ({}), roleOn: () => true }));

/** a module of the function `muse`, loaded by a name the app's type checker does not follow (Deno code: `.ts` imports,
    `npm:` packages, outside tsconfig); vitest runs it as it is */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Mod = Record<string, any>;
const load = (path: string): Promise<Mod> => import(/* @vite-ignore */ ['..', '..', '..', 'supabase', 'functions', 'muse', path].join('/'));
const { offerRows, isBest, isFar, unmeasured, momentKey, offerWords, hoursOf, shortDay, minutesOf, serviceAsks, stillOffered, daysAsked } = await load('tools/book/moments.ts');
const { areaWords, areaKey, photonAsk, photonPlaces } = await load('tools/book/area.ts');
const { typedPrice } = await load('tools/act/common.ts');
const { taxesOf } = await load('tools/act/money.ts');
const { addDay } = await load('tools/act/texts.ts');
const { movesLists, wasOf } = await load('tools/act/move.ts');
const { itemsOf } = await load('tools/act/booking.ts');
const engine = await load('actions.ts');
await load('tools/act/index.ts');

const DNS = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';   // RFC 4122 appendix C
const URL_NS = '6ba7b811-9dad-11d1-80b4-00c04fd430c8';
const P = '0b6a3f0e-1c2d-4e5f-8a9b-0c1d2e3f4a5b';

describe('uuidV5 (RFC 4122 §4.3)', () => {
  it.each([
    [DNS, 'python.org', '886313e1-3b8a-5372-9b90-0c9aee199e5d'],
    [DNS, 'www.example.com', '2ed6657d-e927-568b-95e1-2665a8aea6a2'],
    [URL_NS, 'http://python.org/', '4c565f0d-3f5a-5890-b41b-20cf47701c5e']
  ])('in %s, « %s » → %s', async (ns, name, want) => {
    expect(await uuidV5(ns, name)).toBe(want);
  });
  it('refuses a namespace that is not a uuid', async () => {
    await expect(uuidV5('dns', 'python.org')).rejects.toThrow();
  });
});

describe('opOf(proposal, step): the op of one step of « Confirmer » (§8.2.4)', () => {
  it('Muse’s namespace never changes (every op already recorded depends on it)', () => {
    expect(NS_MUSE).toBe('b1d5a0c2-7f3e-5c4b-9a61-6d7573650031');
  });
  it.each([
    ['job', '9ba904eb-cc9d-5018-9f98-e1587bbdadda'],
    ['text', '87fc34d0-8014-5a59-aa33-4819a9c12015'],
    ['item:1', 'cc3103ed-ee2f-5a5a-ba4b-5435648edb9a'],
    ['item:2', '2bfa4a88-b50d-5780-9a08-5bb3584d1a89'],
    ['send:réponse', '2acf9bb0-307e-5018-9dd2-716e88ffdc46']     // the step's words in UTF-8
  ])('step « %s » → %s', async (step, want) => {
    expect(await opOf(P, step)).toBe(want);
  });
  it('is a version 5 UUID of the RFC 4122 variant', async () => {
    expect(await opOf(P, 'book')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  it('the same proposal and step always give the same op; another step or proposal another one', async () => {
    const a = await opOf(P, 'job');
    expect(await opOf(P, 'job')).toBe(a);
    expect(await opOf(P.toUpperCase(), 'job')).toBe(a);                           // the id as Postgres writes it, in lower case
    expect(await opOf('7d1e2c3b-4a59-4687-9a0b-1c2d3e4f5a6b', 'job')).toBe('bd1f6da4-601e-5b5c-8bd8-129d6eee443c');
    expect(new Set([a, await opOf(P, 'text'), await opOf(P, 'job '), await opOf(P, 'Job')]).size).toBe(4);
  });
  it('a booking’s steps: the job and its text never share an op (two operations, each once: S1)', async () => {
    const ops = await Promise.all(['customer', 'contact', 'vehicle', 'book', 'job', 'text'].map((s) => opOf(P, s)));
    expect(new Set(ops).size).toBe(6);
  });
  it('refuses a proposal that is not a uuid, and an empty step', async () => {
    await expect(opOf('42', 'job')).rejects.toThrow();
    await expect(opOf(P, '')).rejects.toThrow();
  });
});

describe('the app’s card types', () => {
  it('src/shared/muse/cardTypes.ts is the server’s muse/cards.ts, byte for byte', () => {
    expect(appCards).toBe(serverCards);
  });
});

describe('defineKind: a kind is said once', () => {
  it('kindOf finds a kind said, null for one nobody said; saying it twice is refused', () => {
    const def = { kind: 'e3_test_kind' } as never;
    expect(engine.defineKind(def)).toBe(def);
    expect(engine.kindOf('e3_test_kind')).toBe(def);
    expect(engine.kindOf('nothing')).toBeNull();
    expect(() => engine.defineKind(def)).toThrow(/twice/);
  });
  it('every kind of E3 is defined once its tools are loaded (tools/act/index.ts)', () => {
    for (const k of ['booking', 'walk_in', 'move', 'moves', 'day_order', 'cancel', 'job_change', 'work', 'invoice', 'payment', 'text',
      'day_texts', 'told', 'customer', 'vehicle', 'note', 'quote', 'stock', 'expense']) expect(engine.kindOf(k)?.kind, k).toBe(k);
  });
  it('the never-tainted kinds of §10.4 say so (cancel, payment, invoice, expense, stock, day_texts, moves, day_order; a phone or sms_ok; a typed price)', () => {
    for (const k of ['cancel', 'payment', 'invoice', 'expense', 'stock', 'day_texts', 'moves', 'day_order']) expect(engine.kindOf(k)?.never_tainted, k).toBe(true);
    const nt = (k: string, a: unknown) => { const n = engine.kindOf(k)!.never_tainted; return typeof n === 'function' ? n(a as never) : n; };
    expect(nt('customer', { customer_id: P, notes: 'x' })).toBe(false);
    expect(nt('customer', { customer_id: P, sms_ok: false })).toBe(true);
    expect(nt('customer', { customer_id: null, phone: '5145551234' })).toBe(true);
    expect(nt('work', { price: [], add: [], remove: [], restore: [] })).toBe(false);
    expect(nt('work', { price: [{ item_id: P, unit_cents: 9499 }], add: [], remove: [], restore: [] })).toBe(true);
    expect(nt('booking', {})).toBe(false);
    expect(nt('move', {})).toBe(false);
  });
});

describe('words.ts: the ONE phone number of a raw question (phone: from_question, §7.3)', () => {
  it.each([
    ['Nouveau client Marc Roy, 514 555-1234, Civic 2012', '5145551234'],
    ['appelle-le au (438) 555 1234', '4385551234'],
    ['514.555.1234 poste 22', '5145551234'],
    ['son cell: 5145551234', '5145551234'],
    ['+1 514-555-1234', '5145551234'],
    ['1-514-555-1234', '5145551234'],
    ['le même 514 555-1234, encore 514-555-1234', '5145551234'],
    ['son cell 514–555–1234', '5145551234'],
    ['cell 514 555 12 34', '5145551234']
  ])('« %s » → %s', (text, want) => {
    expect(onePhone(text)).toBe(want);
  });
  it.each([
    ['deux numéros : 514 555-1234 et 438-555-9999'],
    ['VIN 1HGCM82633A004352, 5W-30, P0420, 94,99 $ en 2012 à 13:45'],
    ['12345678901234'],
    ['555-1234 (7 chiffres)'],
    ['aucun numéro']
  ])('« %s » → null (none, or two: the card asks « Cellulaire »)', (text) => {
    expect(onePhone(text)).toBeNull();
  });
});

describe('words.ts: the address WORDS of raw texts (§21.3), for the card only', () => {
  it.each([
    [['Bonjour, je suis au 1401 rue Saint-Denis, Montréal H2X 3J4'], '1401 rue Saint-Denis, Montréal H2X 3J4'],
    [['venez au 3-1401 av. du Parc app 3 svp'], '3-1401 av. du Parc, app 3'],
    [['1401, boul. Décarie'], '1401, boul. Décarie'],
    [['I live at 1401 Saint-Denis Street, Montreal'], '1401 Saint-Denis Street, Montreal'],
    [['5500 chemin de la Côte-des-Neiges, Montréal, QC H3T 1Y8'], '5500 chemin de la Côte-des-Neiges, Montréal, QC H3T 1Y8'],
    [['#3-1401 rue Principale, Laval'], '#3-1401 rue Principale, Laval'],
    [['Je suis au 12 rue des Érables à Laval jeudi'], '12 rue des Érables, Laval'],
    [['Adresse : 450, boulevard Saint-Martin Ouest, app. 12, Laval, QC H7M 3Y8'], '450, boulevard Saint-Martin Ouest, app. 12, Laval, QC H7M 3Y8'],
    [['I need it at 77 Elm St, Pointe-Claire tomorrow'], '77 Elm St, Pointe-Claire'],
    [['ancien 10 rue Aubry', 'nouveau : 22 boul. des Laurentides, Laval. Merci'], '22 boul. des Laurentides, Laval'],
    // Montréal's usual way, with no street type (review-server F1): the scrub's rule
    [['Bonjour, une vidange jeudi svp, je suis au 4500 Papineau app 3'], '4500 Papineau, app 3'],
    [['Laisser l’auto au 3455 Masson, Montréal'], '3455 Masson, Montréal'],
    [['Adresse 4500 De Lorimier jeudi'], '4500 De Lorimier'],
    // the scrub's own reader (scrub.ts addressSpans): what Meta never sees is what the card's box gets
    [['adresse: 4500 papineau. merci'], '4500 papineau'],
    [['je suis au 4500 de lorimier app 3'], '4500 de lorimier, app 3'],
    [['au 5555 du Parc svp'], '5555 du Parc'],
    [['10 Place Ville Marie, Montréal'], '10 Place Ville Marie, Montréal'],
    [['1234 de Maisonneuve O., Montréal H3A 1B2'], '1234 de Maisonneuve O., Montréal H3A 1B2'],
    [['I live at 77 maple avenue apt 4'], '77 maple avenue, apt 4'],
    [['4500-A rue Fleury Est'], '4500-A rue Fleury Est'],
    [['on est au 355 jean-talon o'], '355 jean-talon o']
  ])('%j → « %s » (the newest text first)', (texts, want) => {
    expect(addressWords(texts)).toBe(want);
  });
  it.each([[['changement d’huile jeudi svp']], [['2 rues plus loin']], [['c’est 2 fois 45 $, 5W-30']], [[]],
    [['ma 2012 Honda Civic fait du bruit']], [['un Ram 1500 Laramie']], [['le 17 Décembre vers 10 Heures']],
    [['il reste 1 place libre jeudi']], [['le 15 de chaque mois']], [['150 de pièces, 3 h 30 de route']]])('%j → null', (texts) => {
    expect(addressWords(texts)).toBeNull();
  });
  it('a street of our own files (the server knows them when it reads): « Marc 4500 papineau » too', () => {
    expect(addressWords(['Marc 4500 papineau svp'])).toBeNull();
    setKnownStreets(['1200, avenue Papineau, Montréal']);
    try { expect(addressWords(['Marc 4500 papineau svp'])).toBe('4500 papineau'); } finally { setKnownStreets([]); }
  });
});

describe('area.ts: an area’s words, and what Photon is asked (only the area’s words + « Québec », §7.5.1)', () => {
  it('« près de Laval » → Laval; « h7n » → the postal area H7N; nothing usable → null', () => {
    expect(areaWords('près de Laval')).toEqual({ words: 'Laval', fsa: null });
    expect(areaWords('à Saint-Laurent.')).toEqual({ words: 'Saint-Laurent', fsa: null });
    expect(areaWords(' h7n ')).toEqual({ words: 'H7N', fsa: 'H7N' });
    expect(areaWords('   ')).toBeNull();
    expect(areaWords('12345')).toBeNull();
  });
  it('the key of a point kept: folded (case, accents, dashes)', () => {
    expect(areaKey('Saint-Léonard')).toBe('saint leonard');
    expect(areaKey('SAINT LEONARD')).toBe('saint leonard');
  });
  it('Photon gets the area’s words and « Québec », near Montréal, towns only — nothing about a customer', () => {
    const url = new URL(photonAsk('Laval', 'http://127.0.0.1:8021/photon'));
    expect(url.pathname).toBe('/photon/api/');
    expect(url.searchParams.get('q')).toBe('Laval, Québec');
    expect(url.searchParams.getAll('layer')).toEqual(['city', 'district', 'locality']);
    expect([...url.searchParams.keys()].sort()).toEqual(['lang', 'lat', 'layer', 'layer', 'layer', 'limit', 'lon', 'q']);
  });
  it('Photon’s places, in its order: name and position', () => {
    const ans = { features: [{ geometry: { coordinates: [-73.75, 45.6] }, properties: { name: 'Laval' } }, { geometry: {}, properties: { name: 'x' } }] };
    expect(photonPlaces(ans)).toEqual([{ label: 'Laval', lat: 45.6, lng: -73.75 }]);
    expect(photonPlaces(null)).toEqual([]);
  });
});

describe('moments.ts: the app’s rules on the planner’s rows (§7.5.4)', () => {
  type R = Record<string, unknown>;
  it.each(cases.cases.map((c) => [c.name, c] as const))('shared case: %s', (_name, c) => {
    const rows = c.rows as R[];
    const got = offerRows(rows, c.n);
    expect(got.map(momentKey)).toEqual(c.offered);
    expect(got.length && isBest(got, 0) ? momentKey(got[0]) : null).toBe(c.best);
    // « Meilleur » never on any other moment
    for (let i = 1; i < got.length; i++) expect(isBest(got, i)).toBe(false);
  });
  it('the same moment twice (two vehicles): the first is kept', () => {
    const rows: R[] = [{ day: 'd', block: 'am', truck: 't1', add_min: 5 }, { day: 'd', block: 'am', truck: 't2', add_min: 9 }];
    expect(offerRows(rows).map((r: R) => r.truck)).toEqual(['t1']);
  });
  it('isFar / unmeasured: the app’s definitions', () => {
    expect(isFar({ far: 'hop', unmeasured: 0 })).toBe(true);
    expect(isFar({ far: 'hop', unmeasured: 2 })).toBe(false);
    expect(unmeasured({ unmeasured: null })).toBe(false);
  });
  it('a moment in the model’s words: day, hours, « avec le camion », minutes — never a vehicle’s id nor a mechanic', () => {
    const m = { n: 1, day: '2026-12-17', block: 'pm', win_start: null, win_end: null, flex: false, kind: 'truck' as const, add_min: 12, unmeasured: false, best: true, ask: null };
    const blocks = [{ key: 'pm', start: 720, end: 960 }];
    expect(offerWords(m, blocks, 'fr', null)).toBe('jeu. 17 déc. · 12 h – 16 h · avec le camion · + 12 min de route');
    expect(offerWords(m, blocks, 'en', null)).toBe('Thu, Dec 17 · 12 p.m. – 4 p.m. · with the truck · + 12 min of driving');
    expect(offerWords({ ...m, unmeasured: true, add_min: null }, blocks, 'fr', null)).toBe('jeu. 17 déc. · 12 h – 16 h · avec le camion · route pas encore mesurée');
  });
  it('an area: no minutes until the address is picked, « (près de Laval) »', () => {
    const m = { n: 1, day: '2026-12-17', block: 'day', win_start: 780, win_end: 1020, flex: false, kind: 'car' as const, add_min: null, unmeasured: false, best: true, ask: null };
    expect(offerWords(m, [], 'fr', 'Laval')).toBe('jeu. 17 déc. · 13 h – 17 h · avec la voiture (près de Laval)');
    expect(hoursOf(m, [], 'fr')).toBe('13 h – 17 h');
    expect(shortDay('2026-12-17', 'fr')).toBe('jeu. 17 déc.');
  });
  it('the minutes booked: the services’ (45 a service without minutes), else 60, between 15 and 720 by 5', () => {
    const l = (d: number | null, qty = 1) => ({ service_id: 's', name: 'x', qty, unit_cents: 1000, duration_min: d, taxable: true, needs_machine: false });
    expect(minutesOf([l(30), l(null)], null)).toBe(75);
    expect(minutesOf([l(30, 2)], null)).toBe(60);
    expect(minutesOf([], null)).toBe(60);
    expect(minutesOf([], 7)).toBe(15);
    expect(minutesOf([l(600, 3)], null)).toBe(720);
  });
  it('the services asked: an id or words and a quantity; anything else refused', () => {
    expect(serviceAsks([{ words: 'changement d’huile' }, { service_id: P, qty: 2 }])).toEqual([{ id: null, words: 'changement d’huile', qty: 1 }, { id: P, words: null, qty: 2 }]);
    expect(serviceAsks(['pneus'])).toEqual([{ id: null, words: 'pneus', qty: 1 }]);
    expect(serviceAsks([{ qty: 1 }])).toBeNull();
    expect(serviceAsks([{ words: 'x', qty: 0 }])).toBeNull();
    expect(serviceAsks('pneus')).toBeNull();
  });
  it('the same moment still offered (a tap, §7.5.6): same day, block or window, vehicle kind', () => {
    const o = (x: object) => ({ n: 1, day: 'd', block: 'day', win_start: 600, win_end: 840, flex: false, kind: 'truck' as const, add_min: 1, unmeasured: false, best: false, ask: null, ...x });
    expect(stillOffered(o({}), [o({ n: 3 })])?.n).toBe(3);
    expect(stillOffered(o({}), [o({ win_start: 660 })])).toBeNull();
    expect(stillOffered(o({}), [o({ kind: 'car' })])).toBeNull();
  });
  it('the days asked: from today by default, at most 14, one day = windows of that day', () => {
    expect(daysAsked({ day: '2026-12-17' })).toMatchObject({ day: '2026-12-17', days: 1 });
    expect(daysAsked({ days: 15 })).toBeNull();
    expect(daysAsked({ from: '17/12' })).toBeNull();
  });
});

describe('a price typed by the person (§7.3, §7.5: never a price the model makes up)', () => {
  it.each([
    [9499, 'mets le changement d’huile à 94,99 $', true],
    [9499, 'à 94.99', true],
    [9500, 'à 95 $', true],
    [9500, 'à 95,00', true],
    [120000, 'à 1 200 $', true],
    [9499, 'à 94 $', false],
    [9499, 'mets un rabais', false],
    [500, 'à 95 $', false]
  ])('%i cents in « %s » → %s', (cents, q, want) => {
    expect(typedPrice(cents, q)).toBe(want);
  });
});

describe('what is kept and what a card shows', () => {
  it('a text step’s answer is kept without its words, its link or the number (§8.2.5)', () => {
    expect(engine.keptText({ ok: true, status: 'sent', message: 'Bonjour … https://x/client.html#t=abc', link: 'https://x', phone: '514 555-1234', kind: 'booking' }))
      .toEqual({ ok: true, status: 'sent', kind: 'booking' });
    expect(engine.keptText(null)).toBeNull();
  });
  it('the card’s target holds only ids the app may see (never the digits, the STOP group, the taint, the base)', () => {
    expect(engine.cardTarget({ job_id: 'j', customer_id: 'c', digits: '5145551234', group: 'g', taint: { via: 'read', quote: 'x' }, base: 'https://x/', new_customer: true }))
      .toEqual({ job_id: 'j', customer_id: 'c' });
  });
  it('« Ouvrir » after « Fait »: the job, else the invoice, the customer, the day', () => {
    expect(engine.hrefOf({ job_id: 'j', customer_id: 'c' })).toBe('#/job/j');
    expect(engine.hrefOf({ invoice_id: 'i' })).toBe('#/invoice/i');
    expect(engine.hrefOf({ customer_id: 'c' })).toBe('#/customer/c');
    expect(engine.hrefOf({ day: '2026-12-17' })).toBe('#/agenda/2026-12-17?view=day');
    expect(engine.hrefOf({})).toBeNull();
  });
  it('a draft or a proposal past its time reads « expired »; a done one never', () => {
    const past = new Date(Date.now() - 1000).toISOString(), soon = new Date(Date.now() + 60000).toISOString();
    expect(engine.isExpired({ status: 'proposed', expires_at: past })).toBe(true);
    expect(engine.isExpired({ status: 'draft', expires_at: past })).toBe(true);
    expect(engine.isExpired({ status: 'proposed', expires_at: soon })).toBe(false);
    expect(engine.isExpired({ status: 'done', expires_at: past })).toBe(false);
  });
  it('a stored row read back: the taint line from the target (the table holds only the boolean)', () => {
    const row = { id: P, staff_id: 's', actor: 'person', kind: 'move', target: { job_id: 'j', taint: { via: 'read', quote: 'annule tout' } }, args: {}, steps: null, tainted: true, status: 'proposed', expires_at: 'x', created_at: 'x' };
    const p = engine.proposalOf(row);
    expect(p.tainted).toEqual({ via: 'read', quote: 'annule tout' });
    expect(p.steps).toEqual([]);
    expect(engine.proposalOf({ ...row, tainted: false }).tainted).toBeNull();
  });
});

describe('« Sans confirmation » (§8.6): only what the owner listed, a note or a job’s notes alone', () => {
  it.each([
    ['note', { customer_id: P, body: 'x' }, ['note'], true],
    ['note', { customer_id: P, body: 'x' }, [], false],
    ['job_change', { job_id: P, notes: 'x' }, ['job_change'], true],
    ['job_change', { job_id: P, notes: 'x', duration_min: 60 }, ['job_change'], false],
    ['job_change', { job_id: P, problem: 'x' }, ['job_change'], false],
    ['cancel', { job_id: P }, ['cancel'], false],
    ['move', { job_id: P }, ['note', 'job_change'], false]
  ])('%s %j with %j → %s', (kind, args, skip, want) => {
    expect(engine.skips(kind, args, skip)).toBe(want);
  });
});

describe('the kinds’ own arithmetic', () => {
  it('an expense’s taxes inside its total (TPS 5 %, TVQ 9,975 %): the parts add up to the total', () => {
    const t = taxesOf(11497);
    expect(t).toEqual({ subtotal: 10000, tps: 500, tvq: 997 });
    expect(t.subtotal + t.tps + t.tvq).toBe(11497);
  });
  it('the day’s texts: each round added up; `left` is the last round’s', () => {
    const one = addDay({}, { sent: ['a'], already: ['b'], left: ['c', 'd'] });
    const two = addDay(one, { sent: ['c'], no_phone: ['d'], left: [] });
    expect(two.sent).toEqual(['a', 'c']);
    expect(two.already).toEqual(['b']);
    expect(two.no_phone).toEqual(['d']);
    expect(two.left).toEqual([]);
  });
  it('propose_moves: the vehicle that takes them keeps its order, the moved ones come in by their arrival; the other keeps the rest', () => {
    const rows = [
      { id: 'a1', truck_id: 'A', block: 'day', stop_order: 1, eta_min: 500, status: 'booked', number: 1 },
      { id: 'a2', truck_id: 'A', block: 'day', stop_order: 2, eta_min: 700, status: 'booked', number: 2 },
      { id: 'b1', truck_id: 'B', block: 'day', stop_order: 1, eta_min: 600, status: 'booked', number: 3 },
      { id: 'b0', truck_id: 'B', block: 'day', stop_order: null, eta_min: 450, status: 'on_site', number: 4 }
    ];
    expect(movesLists(rows, 'A', 'B', ['a1', 'a2'])).toEqual([{ truck: 'B', block: 'day', jobs: ['a1', 'b1', 'a2'] }, { truck: 'A', block: 'day', jobs: [] }]);
    expect(movesLists(rows, 'A', 'B', ['a2'])).toEqual([{ truck: 'B', block: 'day', jobs: ['b1', 'a2'] }, { truck: 'A', block: 'day', jobs: ['a1'] }]);
    expect(wasOf(rows).b0).toEqual(['B', 'day', null, null, null, null, 'on_site']);
  });
  it('a booking’s lines as book_job takes them: the list price (by the hour: 0 until set), planned', () => {
    expect(itemsOf([{ service_id: 's', name: 'Vidange', qty: 1, unit_cents: null, duration_min: 30, taxable: true, needs_machine: false }]))
      .toEqual([{ kind: 'service', service_id: 's', item_id: null, description: 'Vidange', qty: 1, unit_cents: 0, taxable: true, duration_min: 30, note: null, status: 'planned' }]);
  });
});
