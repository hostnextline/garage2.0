/* Round 13 (ERRATA-v2 82): Réglages → Muse, Muse's own settings page, says its words as a French reader expects them —
   the 7 strings verify12 found with plain spaces (lead, onHint, moneyHelp, spent, reached, skipHelp, draftOpenHint) and
   every other string of `settings.muse` (and the Muse row of Réglages), through verify11's W6 reader (round12-words.test.ts). */
import { describe, it, expect } from 'vitest';
import { settings } from '../../i18n/fr/settings';

/** every string of a dictionary, with its key */
function strings(o: unknown, at = ''): [string, string][] {
  if (typeof o === 'string') return [[at, o]];
  if (o && typeof o === 'object') return Object.entries(o).flatMap(([k, v]) => strings(v, at ? `${at}.${k}` : k));
  return [];
}
/** verify11's W6 reader on one string (placeholders filled the way the screens fill them: an amount « 0,00 $ ») */
function faults(s: string): string[] {
  const t = s.replace(/\{[a-z]+\}/gi, (m) => (/n|count|total|d|min|max|time|pct/i.test(m) ? '12' : /spent|budget|questions|drafts|pilot/i.test(m) ? '0,00 $' : 'Mot'));
  const out: string[] = [];
  if (/\d (min|h|\$|km|%)(?![\p{L}])/u.test(t)) out.push('plain space before a unit');
  if (/[\p{L}\d»)] ([?!;:])/u.test(t)) out.push('plain space before ? ! ; :');
  if (/« | »/.test(t)) out.push('plain space inside « »');
  if (/[\p{L}]'[\p{L}]/u.test(t)) out.push('straight apostrophe');
  return out;
}

describe('ERRATA 82: Réglages → Muse in French typography', () => {
  it('every string of settings.muse and the Muse row of Réglages passes verify11\'s W6 reader', () => {
    const all = [...strings(settings.muse, 'settings.muse'), ...strings((settings as unknown as { sections: { muse: unknown } }).sections.muse, 'settings.sections.muse')];
    expect(all.length).toBeGreaterThan(25);
    const bad = all.map(([k, v]) => [k, v, faults(v)] as const).filter(([, , f]) => f.length);
    expect(bad.map(([k, v, f]) => `${k}: ${f.join(', ')} — ${v}`)).toEqual([]);
  });
  it('the 7 strings verify12 named, word for word with their no-break spaces', () => {
    const m = settings.muse;
    expect(m.lead).toBe('Muse, l’assistant de l’app : qui peut lui parler, combien il peut coûter par mois, et comment il travaille. Muse ne change rien sans que la personne touche « Confirmer ».');
    expect(m.onHint).toBe('Éteint : le bouton de Muse disparaît pour tout le monde. Les propriétaires gardent ces réglages.');
    expect(m.moneyHelp).toMatch(/^Muse paie Meta à chaque question\. Le budget compte tout : /);
    expect(m.spent).toBe('Dépensé ce mois : {spent} sur {budget}');
    expect(m.reached).toBe('Budget du mois atteint : Muse revient le 1er. Tu peux monter le budget ici.');
    expect(m.skipHelp).toBe('Ce que Muse peut faire tout de suite, sans la carte « Confirmer ». Jamais après la lecture d’un message de client ou de la note d’un autre.');
    expect(m.draftOpenHint).toBe('Muse écrit une réponse dans la boîte du texto ; tu la relis et tu l’envoies toi-même.');
  });
});
