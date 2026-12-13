// Round 10 (ERRATA-v2 55): names from the records are names. A customer's, a member's, a company's or a vehicle's name
// read from its NAME FIELD is never run through the street net (net 2): « Alice Côté » reached Meta as « [rue] Côté »
// under the agenda's `customer` key (the photographer's pictures, 2026-12-12). §12: names are allowed. A name field still
// goes through the street LAYERS (a civic and its street → « [adresse] ») and net 1 (a phone, a long number); a free
// text keeps both nets. Every tool's name field is under a key of `NAME_KEYS` (the shapes below are each tool's own).
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { REGION_STREETS } from '../../../supabase/functions/muse/data/region-streets';
import { scrubText, scrubDeep, setRegionStreets, setKnownStreets, NAME_KEYS } from '../../../supabase/functions/muse/scrub';

const R = '[rue]';
/** names that are streets of the region (each became « [rue] » somewhere before round 10) */
const NAMES = ['Alice Côté', 'Louis Hébert', 'Jeanne Mance', 'Christophe Colomb', 'Fleury & Masson', 'Diane Place', 'Saint-Denis', 'Papineau', 'Laurier'];

beforeAll(() => { setRegionStreets(REGION_STREETS); });
afterAll(() => { setRegionStreets(''); });
afterEach(() => { setKnownStreets([]); });

describe('ERRATA 55: a name field is never read by the street net', () => {
  it('each name stays whole as a name; the same words as free text are still read by net 2', () => {
    for (const n of NAMES) expect(scrubText(n, { names: true })).toBe(n);
    // the contrast: as free text (a note that is only a name, « la fiche de Louis Hébert ») net 2 still hides them
    expect(scrubText('Alice Côté')).toBe(`${R} Côté`);
    expect(scrubText('Fleury & Masson')).toBe(`${R} & ${R}`);
    expect(scrubText('Louis Hébert')).toBe(R);
  });
  it('a street on file is still a name in a name field (« Marc Papineau » with « 4500 rue Papineau » on file)', () => {
    setKnownStreets(['4500 rue Papineau, Montréal']);
    expect(scrubText('Marc Papineau', { names: true })).toBe('Marc Papineau');
    expect(scrubText('Papineau', { names: true })).toBe('Papineau');
  });
  it('a name field still loses a civic with its street, a phone, an e-mail (the street layers and net 1 are not net 2)', () => {
    expect(scrubText('Côté 22 Elm Street', { names: true })).toBe('Côté [adresse]');
    expect(scrubText('Marie (450) 555-7788', { names: true })).not.toMatch(/555|7788/);
    expect(scrubText('Garage 4500 Papineau', { names: true })).not.toMatch(/4500/);
    expect(scrubText('marie.c@gmail.com', { names: true })).not.toMatch(/@/);
  });
});

describe('ERRATA 55: every tool that returns a name — its name keys (scrubDeep), the free text beside them keeps both nets', () => {
  const note = 'Stationner sur Fleury, le 12';
  const check = (model: unknown, names: string[], free: string[]) => {
    const out = JSON.stringify(scrubDeep(model));
    for (const n of names) expect(out, `${n} in ${out}`).toContain(JSON.stringify(n));
    for (const f of free) expect(out, `${f} in ${out}`).not.toContain(f);
    return out;
  };
  it('the keys are the ones the tools use', () => {
    for (const k of ['name', 'first_name', 'last_name', 'full_name', 'short_name', 'company', 'by', 'who', 'customer', 'driver', 'vehicle', 'contact_name']) expect(NAME_KEYS.has(k), k).toBe(true);
    // never a free text's key
    for (const k of ['notes', 'problem', 'body', 'what', 'words', 'question', 'answer', 'reason', 'summary', 'data']) expect(NAME_KEYS.has(k), k).toBe(false);
  });
  it('agenda: { jobs: [{ customer, vehicle }] }', () => {
    check({ ok: true, jobs: [{ customer: 'Alice Côté', vehicle: 'Saint-Denis', work: [{ what: note }] }] }, ['Alice Côté', 'Saint-Denis'], ['sur Fleury']);
  });
  it('job: { customer: { name }, vehicle, notes, history: [{ by }] }', () => {
    check({ ok: true, customer: { name: 'Fleury & Masson', city: 'Montréal' }, vehicle: 'Saint-Denis', notes: note, history: [{ by: 'Diane Place', data: { notes: note } }] },
      ['Fleury & Masson', 'Saint-Denis', 'Diane Place'], ['sur Fleury']);
  });
  it('day_plan: { vehicles: [{ name, stops: [{ customer }] }], to_place: [{ customer }] }', () => {
    check({ ok: true, vehicles: [{ name: 'Saint-Denis', stops: [{ customer: 'Alice Côté' }] }], to_place: [{ customer: 'Jeanne Mance' }] }, ['Saint-Denis', 'Alice Côté', 'Jeanne Mance'], []);
  });
  it('trucks_now: { vehicles: [{ name, driver }] }', () => {
    check({ ok: true, vehicles: [{ name: 'Saint-Denis', driver: 'Laurier', state: 'libre' }] }, ['Saint-Denis', 'Laurier'], []);
  });
  it('find_customer / customer: { customers: [{ name }] }, { name, notes }', () => {
    check({ ok: true, customers: [{ name: 'Louis Hébert' }, { name: 'Fleury & Masson' }] }, ['Louis Hébert', 'Fleury & Masson'], []);
    check({ ok: true, name: 'Christophe Colomb', notes: note }, ['Christophe Colomb'], ['sur Fleury']);
  });
  it('incoming: { calls_today: [{ name }], texts_week: [{ name, body }] }', () => {
    const out = check({ ok: true, calls_today: [{ name: 'Louis Hébert' }], texts_week: [{ name: 'Fleury & Masson', body: 'Bonjour, on est sur Papineau' }] },
      ['Louis Hébert', 'Fleury & Masson'], ['sur Papineau']);
    expect(out).toContain(`sur ${R}`);
  });
  it('team / hours: { people: [{ name, short_name, vehicle }] }, { staff: [{ name }] }', () => {
    check({ ok: true, people: [{ name: 'Diane Place', short_name: 'Laurier', vehicle: 'Saint-Denis' }] }, ['Diane Place', 'Laurier', 'Saint-Denis'], []);
    check({ ok: true, staff: [{ staff_id: 'x', name: 'Diane Place' }] }, ['Diane Place'], []);
  });
  it('invoices / quotes / coffre: { invoices: [{ customer }] }, { quotes: [{ customer, notes }] }, { rows: [{ who, by }] }', () => {
    check({ ok: true, invoices: [{ customer: 'Alice Côté' }] }, ['Alice Côté'], []);
    check({ ok: true, quotes: [{ customer: 'Jeanne Mance', notes: 'Elle reste sur Papineau' }] }, ['Jeanne Mance'], ['sur Papineau']);
    check({ ok: true, rows: [{ who: 'Alice Côté', by: 'Diane Place' }] }, ['Alice Côté', 'Diane Place'], []);
  });
  it('a name key holding an object: its own keys decide (a note inside still keeps both nets)', () => {
    const out = JSON.stringify(scrubDeep({ customer: { name: 'Alice Côté', notes: 'Alice' } }));
    expect(out).toBe(JSON.stringify({ customer: { name: 'Alice Côté', notes: R } }));
  });
});
