// What the server reads in a person's or a customer's RAW words, never through the model (contract §7.3, §21.3): the one
// phone number of a question (`phone: 'from_question'`), the address words of a customer's texts. Both go to the app's
// card only, never to Meta (Meta sees « [téléphone] », « [adresse] »). Owner: E3; tested in
// src/shared/muse/act-server.test.ts on raw Québec texts. No import: the app's unit tests read this file.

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

/** the street types of Québec, French order (« rue Saint-Denis », « boul. Décarie »): the type first */
const FR_TYPES = String.raw`rue|boulevard|boul\.?|bd|avenue|av\.?|chemin|ch\.?|rang|mont[ée]e|place|pl\.?|route|rte|c[ôo]te|croissant|crois\.?|all[ée]e|terrasse|impasse|promenade|carr[ée]|square|cours|ruelle|circuit|voie|passage|sentier|quai|esplanade`;
/** English order (« Saint-Denis Street »): the type last */
const EN_TYPES = String.raw`street|st\.?|road|rd\.?|avenue|ave\.?|drive|dr\.?|boulevard|blvd\.?|lane|court|crescent|circle|way`;
/** the door number, with a unit before it (« 3-1401 », « #3-1401 ») */
const DOOR = String.raw`(?<![\p{L}\p{N}#])(?:#?\d{1,5}[A-Za-z]?-)?\d{1,6}[A-Za-z]?`;
const FR_START = new RegExp(String.raw`${DOOR}\s*,?\s+(?:${FR_TYPES})(?=\s)`, 'giu');
const EN_START = new RegExp(String.raw`${DOOR}\s*,?\s+(?:[\p{L}'’.\-]+\s+){1,4}?(?:${EN_TYPES})(?![\p{L}])`, 'giu');
/** Montréal's usual way with no type (« 4500 Papineau », « au 1401 Legendre O. »): a door of 2–6 digits and a capitalised
    name, not a year (« 2012 Honda Civic »), not after a capitalised word (« Ram 1500 Laramie »), not a month, a day or a
    measure (« 17 Décembre », « 10 Heures »); the same rule as the scrub's (scrub.ts `bare`) */
const BARE_START = /(?<![\p{L}\p{N}#$.,/\-–])(?!(?:19|20)\d\d\s)\d{2,6}\s+(\p{Lu}\p{Ll}[\p{L}'’\-]*)/gu;
const NOT_STREET = /^(?:janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre|january|february|march|april|may|june|july|august|september|october|november|december|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|monday|tuesday|wednesday|thursday|friday|saturday|sunday|heures?|hours?|minutes?|jours?|days?|km|ans|mois|volts?|dollars?|places?)$/i;
const AFTER_CAPITAL = /(?:^|[^\p{L}'’\-])(\p{Lu}[\p{L}'’\-]*)\s+$/u;
const LEADS = /^(?:adresse|address|au|chez|at|domicile|travail|bureau|maison|home)$/i;
/** a bare start, unless a capitalised word other than « Adresse », « Au »… stands right before it */
function bareStarts(text: string): RegExpMatchArray[] {
  return [...text.matchAll(BARE_START)].filter((m) => {
    if (NOT_STREET.test(m[1])) return false;
    const lead = AFTER_CAPITAL.exec(text.slice(Math.max(0, m.index! - 40), m.index!));
    return !lead || LEADS.test(lead[1]);
  });
}
/** words that are never part of an address: what a text says around it (« svp », « jeudi », « à 13 h »…) */
const NOT_ADDRESS = String.raw`svp|s['’]il|merci|please|thanks?|pour|for|demain|tomorrow|aujourd['’]hui|today|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|monday|tuesday|wednesday|thursday|friday|saturday|sunday|at|le|on|et|and|c['’]est|je|i|vers|entre`;
/** where a street's name ends: a comma, a line, a sentence, « à » / « in » (a town may follow), or a word around it */
const NAME_END = new RegExp(String.raw`[,;\n!?()]|\.(?=\s|$)|\s(?:à|a|in)(?=\s)|\s(?:${NOT_ADDRESS})(?=[\s.,!?]|$)`, 'iu');
/** where a part after a comma ends: a sentence (« Laval. Merci »), a line, or a word around the address */
const PART_END = new RegExp(String.raw`[;!?\n]|\.(?=\s+\p{Lu}\p{Ll})|\.\s*$|\s(?:à|a|in|${NOT_ADDRESS})(?=[\s.,!?]|$)`, 'iu');
const UNIT = /^(?:app(?:artement)?|apt|appt|unit[ée]?|suite|bureau|#)\.?\s*[\p{L}\p{N}]{1,6}$/iu;
const UNIT_IN = /\s+((?:app(?:artement)?|apt|appt|unit[ée]?|suite|bureau)\.?\s*[\p{L}\p{N}]{1,6}|#\s*[\p{L}\p{N}]{1,6})$/iu;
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
/** the address in one text, or null: a door number, then a street type and its name (or a name and an English type),
    then what follows it by commas (unit, town, province, postal code) */
function addressIn(text: string): string | null {
  const typed = [...text.matchAll(FR_START), ...text.matchAll(EN_START)].map((m) => ({ m, bare: false }));
  // a typed street wins over the bare form of the same door (« 1401 rue Saint-Denis » is not « 1401 » + a name)
  const bares = bareStarts(text).filter((b) => !typed.some((t) => t.m.index === b.index)).map((m) => ({ m, bare: true }));
  const starts = [...typed, ...bares].sort((a, b) => a.m.index! - b.m.index!);
  for (const { m, bare } of starts) {
    const from = m.index!;
    const after = text.slice(from + m[0].length);
    const stop = NAME_END.exec(after);
    let street = (m[0] + (stop ? after.slice(0, stop.index) : after)).replace(/\s+/g, ' ').trim();
    let unit: string | null = null;
    const u = UNIT_IN.exec(street);
    if (u) { unit = u[1]; street = street.slice(0, u.index).trim(); }
    // a door number followed by a type and nothing else (« 2 rues plus loin »: « rue » must be followed by a name); the
    // bare form is a door and a name (« 4500 Papineau »)
    if (street.split(/\s+/).length < (bare ? 2 : 3)) continue;
    const tail = stop && stop[0].startsWith(',') ? tailOf(after.slice(stop.index + 1)) : [];
    const town = stop && !stop[0].startsWith(',') ? townAfter(after.slice(stop.index)) : null;
    const parts = [street, ...(unit ? [unit] : []), ...tail, ...(town ? [town] : [])];
    return parts.join(', ').replace(/, ([A-Za-z]\d[A-Za-z]\s?\d[A-Za-z]\d)$/u, ' $1');
  }
  return null;
}

/** the address WORDS found in raw inbound texts (number + street type, + unit, city, postal code), to prefill the card's
    « Adresse du rendez-vous »; the newest text first (texts come oldest first); none → null */
export function addressWords(texts: readonly string[]): string | null {
  for (let i = texts.length - 1; i >= 0; i--) {
    const found = addressIn(String(texts[i] ?? ''));
    if (found) return found;
  }
  return null;
}
