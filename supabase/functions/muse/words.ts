// What the server reads in a person's or a customer's RAW words, never through the model (contract §7.3, §21.3): the one
// phone number of a question (`phone: 'from_question'`), the address words of a customer's texts. Both go to the app's
// card only, never to Meta (Meta sees « [téléphone] », « [adresse] »). Owner: E3; tested in
// src/shared/muse/act-server.test.ts on raw Québec texts. One import, pure too (the app's unit tests read both): the
// scrub's reader of street addresses, so the card's box finds exactly what Meta never sees.
// @ts-ignore TS5097: Deno needs the « .ts » ending, the app's type check does not take it (scrub.ts has no import)
import { addressSpans } from './scrub.ts';

/** a North-American number in any of the ways Québec writes one: « 514 555-1234 », « (438) 555 1234 », « 514.555.1234
    poste 22 », « 5145551234 », « +1 514-555-1234 », « 1-514-555-1234 », any dash (« 514–555–1234 »), the last four in
    pairs (« 514 555 12 34 »). Not inside a longer run of digits or letters (a VIN, a part number, a 7-digit run), never a
    price, a year or a time */
const PHONE = /(?<![\p{L}\p{N}])(?:\+?1[\s.\-–—‒]?)?\(?([2-9]\d{2})\)?[\s.\-–—‒]?(\d{3})[\s.\-–—‒]?(\d{4}|\d{2}[\s.\-–—‒]\d{2})(?![\p{L}\p{N}])/gu;

/** the ONE phone number in the person's own raw question, as its 10 digits; none, or two different ones → null (the
    card's « Cellulaire » field, typed by the person). The same number written twice is one number. */
export function onePhone(text: string): string | null {
  const found = new Set<string>();
  for (const m of String(text ?? '').matchAll(PHONE)) found.add(m[1] + m[2] + m[3].replace(/\D/g, ''));
  return found.size === 1 ? [...found][0] : null;
}

/* ---------- address words ---------- */

/** words that are never part of an address: what a text says around it (« svp », « jeudi », « à 13 h »…) */
const NOT_ADDRESS = String.raw`svp|s['’]il|merci|please|thanks?|pour|for|demain|tomorrow|aujourd['’]hui|today|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|monday|tuesday|wednesday|thursday|friday|saturday|sunday|at|le|on|et|and|c['’]est|je|i|vers|entre`;
/** where a part after a comma ends: a sentence (« Laval. Merci »), a line, or a word around the address */
const PART_END = new RegExp(String.raw`[;!?\n]|\.(?=\s+\p{Lu}\p{Ll})|\.\s*$|\s(?:à|a|in|${NOT_ADDRESS})(?=[\s.,!?]|$)`, 'iu');
const UNIT = /^(?:app(?:artement)?|apt|appt|unit[ée]?|suite|bureau|#)\.?\s*[\p{L}\p{N}]{1,6}$/iu;
/** an apartment right after the street, no comma (« 4500 Papineau app 3 ») */
const UNIT_AFTER = /^[ \t]+((?:app(?:artement)?|apt|appt|unit[ée]?|suite|bureau)\.?[ \t]*#?[ \t]*[\p{L}\p{N}]{1,6}|#[ \t]*\d{1,5}[A-Za-z]?)(?![\p{L}\p{N}])/iu;
const POSTAL = /^[A-Za-z]\d[A-Za-z]\s?\d[A-Za-z]\d$/;
const PROVINCE = /^(?:QC|Qc|Québec|Quebec)$/;
/** a town: capitalised words (« Montréal », « Saint-Jean-sur-Richelieu », « Ville Mont-Royal ») */
const TOWN = /^\p{Lu}[\p{L}'’\-]*(?:\s+\p{Lu}[\p{L}'’\-]*){0,3}$/u;

/** the parts after the street, comma by comma: a unit, the town, the province, the postal code (« Montréal H2X 3J4 »
    too); a part that is none of these, or the end of the sentence, ends the address */
function tailOf(rest: string): string[] {
  const out: string[] = [];
  for (const raw of rest.split(',')) {
    const stop = PART_END.exec(raw);
    const part = (stop ? raw.slice(0, stop.index) : raw).replace(/\s+/g, ' ').trim();
    const town = /^(.*?)\s+([A-Za-z]\d[A-Za-z]\s?\d[A-Za-z]\d)$/u.exec(part);
    const fits = UNIT.test(part) || POSTAL.test(part) || PROVINCE.test(part) || TOWN.test(part)
      || (!!town && (TOWN.test(town[1]) || PROVINCE.test(town[1])));
    if (!part || !fits) break;
    out.push(part);
    if (stop || out.length >= 4) break;
  }
  return out;
}
/** « … rue des Érables à Laval jeudi »: the town after « à » / « in », when it is one */
function townAfter(words: string): string | null {
  const m = /^\s(?:à|a|in)\s+(\p{Lu}[\p{L}'’\-]*(?:\s+\p{Lu}[\p{L}'’\-]*){0,2})/u.exec(words);
  return m ? m[1] : null;
}
/** the address in one text, or null: the street as the scrub reads it (scrub.ts `addressSpans`: a civic number and its
    street, a direction; the streets of our own files too), then its apartment, then what follows by commas (unit, town,
    province, postal code) or « à <town> » */
function addressIn(text: string): string | null {
  for (const sp of addressSpans(text)) {
    const street = text.slice(sp.start, sp.end).replace(/\s+/g, ' ').trim();
    let rest = text.slice(sp.end);
    const u = UNIT_AFTER.exec(rest);
    if (u) rest = rest.slice(u[0].length);
    const comma = /^\s*,/.exec(rest);
    const tail = comma ? tailOf(rest.slice(comma[0].length)) : [];
    const town = comma ? null : townAfter(rest);
    const parts = [street, ...(u ? [u[1]] : []), ...tail, ...(town ? [town] : [])];
    return parts.join(', ').replace(/, ([A-Za-z]\d[A-Za-z]\s?\d[A-Za-z]\d)$/u, ' $1');
  }
  return null;
}

/** the address WORDS found in raw inbound texts (the street, its unit, city, postal code), to prefill the card's
    « Adresse du rendez-vous »; the newest text first (texts come oldest first); none → null */
export function addressWords(texts: readonly string[]): string | null {
  for (let i = texts.length - 1; i >= 0; i--) {
    const found = addressIn(String(texts[i] ?? ''));
    if (found) return found;
  }
  return null;
}
