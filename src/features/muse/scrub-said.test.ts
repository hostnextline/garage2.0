// Round 11 (ERRATA-v2 65): names the server writes are names. What a `propose_*` tool gives Meta is its card's title and
// warnings; the server glues a customer's name from his file into them (« Annuler le rendez-vous #8373 · Louis Hébert »,
// « Chloé Martin sera en retard de 45 min »), and before round 11 that sentence was free text for the street net:
// « Annuler le rendez-vous #[n°] · [rue] » (verify10, 33 of 102 such sentences). The preview now says which words are a
// name read from a name field and which are the server's own (a job's « #8373 »): each piece reaches Meta as what it is
// (`marked` → `said` → `scrubDeep`). A name still goes through the street LAYERS and net 1 (as ERRATA 55), and every
// other word of the sentence is still free text.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { REGION_STREETS } from '../../../supabase/functions/muse/data/region-streets';
import { scrubDeep, setRegionStreets, setKnownStreets, marked, said } from '../../../supabase/functions/muse/scrub';

beforeAll(() => { setRegionStreets(REGION_STREETS); });
afterAll(() => { setRegionStreets(''); });
afterEach(() => { setKnownStreets([]); });

/** what Meta reads of a proposal's answer (the loop's own walk: scrubDeep of the model part, then JSON) */
const toMeta = (model: unknown) => JSON.parse(JSON.stringify(scrubDeep(model)));
/** the names verify10 saw lost (each a street of the region) */
const NAMES = ['Louis Hébert', 'Jeanne Mance', 'Christophe Colomb', 'Diane Place', 'Saint-Denis', 'Fleury & Masson', 'Papineau'];

describe('ERRATA 65: a name the server glued into a card title or a warning reaches Meta whole', () => {
  it('« Annuler le rendez-vous #8373 · {name} »: the name and the job number whole; without the marks (before round 11) the street net took them', () => {
    for (const n of NAMES) {
      const title = `Annuler le rendez-vous #8373 · ${n}`;
      const s = { names: [n], own: ['#8373'] };
      expect(toMeta({ ok: true, summary: marked(title, s) }).summary).toBe(title);
      // the control: the very sentence as free text loses the name (what verify10 saw)
      expect(toMeta({ ok: true, summary: title }).summary).not.toBe(title);
    }
  });
  it('a late line starts with the name and keeps it: « Diane Place sera en retard de 45 min »', () => {
    const w = 'Diane Place sera en retard de 45 min';
    // (Meta gets the text normalised: the no-break space is a space there, ERRATA 28)
    expect(toMeta({ warnings: [marked(w, { names: ['Diane Place'] })] }).warnings[0]).toBe('Diane Place sera en retard de 45 min');
    expect(toMeta({ warnings: [w] }).warnings[0]).toContain('[rue]');
  });
  it('every other word stays free text: an address glued beside the name is still hidden, a phone in a name still goes', () => {
    const t = marked('Note au dossier de Louis Hébert : 1234 rue Fleury', { names: ['Louis Hébert'] });
    const got = toMeta({ summary: t }).summary as string;
    expect(got.startsWith('Note au dossier de Louis Hébert : ')).toBe(true);
    expect(got).not.toMatch(/1234|Fleury/);
    // a name field still goes through net 1 and the layers (ERRATA 55): a phone typed in a name is hidden
    const p = toMeta({ summary: marked('Nouveau client : Louis 514 555 1234', { names: ['Louis 514 555 1234'] }) }).summary as string;
    expect(p).not.toMatch(/555/);
  });
  it('the marks are found wherever they are, longest first; a mark that is not in the words changes nothing', () => {
    const t = marked('#12 · Jeanne Mance et Jeanne Mance-Côté', { names: ['Jeanne Mance', 'Jeanne Mance-Côté'], own: ['#12'] });
    expect(toMeta({ s: t }).s).toBe('#12 · Jeanne Mance et Jeanne Mance-Côté');
    expect(marked('Le client ne sera pas texté.', { names: ['Louis Hébert'] })).toBe('Le client ne sera pas texté.');
    expect(typeof marked('x', null)).toBe('string');
  });
  it('a sentence of pieces is a string everywhere (JSON writes it as one) and its free spaces are kept', () => {
    const s = said([{ own: 'booking' }, { own: ' · ' }, { name: 'Louis Hébert' }, ' · jeu. 17 déc.']);
    expect(JSON.stringify({ s })).toBe('{"s":"booking · Louis Hébert · jeu. 17 déc."}');
    expect(toMeta({ s }).s.startsWith('booking · Louis Hébert · ')).toBe(true);
  });
});
