// What a LEAK is (ERRATA-v2 item 18, the lead's decision of round 4, for every test and verifier from now on): a civic
// number TOGETHER WITH its street reaching Meta, a unit TOGETHER WITH its street, or a FULL postal code. A street name alone
// (no number) is like the postal area (§12, « sent »): counted only as information (`nameOnly`).
// One reader for the unit tests (src/features/muse/scrub-backstop.test.ts) and the stack (tests/api/muse-privacy.test.mjs).
// A form = { in, leak: [words] } as in tests/fixtures/scrub-qc.json and privacy-forms.json: each `leak` word is a street
// (« notre-dame », « 4600 park »), a unit (« app 6 », « BUREAU 1800 », « Unit 305 ») or a postal code (« J6J », « h4r2b7 »).
// Plain JavaScript, no import.

/** folded the way the scrub reads (lower case, no accent, ’ → ', any dash → -) */
export const foldW = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘ʼ´]/g, "'").replace(/[‐‑‒–—―−]/g, '-');
const POSTAL = /^[a-z]\s*\d\s*[a-z]/i;
const UNIT = /^(?:app|apt|appt|appartement|unit|unite|suite|bureau|local|porte|#)\b/i;
/** each leak word as a kind */
export function kinds(form) {
  return (form.leak ?? []).map((w) => {
    const f = foldW(w).trim();
    if (POSTAL.test(f) && /\d/.test(f) && f.replace(/[^a-z0-9]/g, '').length <= 6 && /^[a-z]\d[a-z]/.test(f.replace(/[^a-z0-9]/g, ''))) return { kind: 'postal', w: f };
    if (UNIT.test(f) || /^\d+-\d+$/.test(f)) return { kind: 'unit', w: f };
    // « 4600 park », « 1650 lincoln »: the number written in the word is the civic
    const m = /^(\d{1,5}[a-d]?)\s+(.+)$/.exec(f);
    return m ? { kind: 'street', w: m[2], civic: m[1] } : { kind: 'street', w: f };
  });
}
/** a word as a loose pattern: spaces and dashes alike, any space between characters of a postal code */
const loose = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s-]+/g, '[\\s-]+');
/** the civic number of a street in the form's words: the run of 1–5 digits (with a letter, or « 3-2150 ») right before it,
    a type, « de / du / des / d' / de la », a comma or one line break between */
function civicOf(input, street) {
  const f = foldW(input);
  const at = f.search(new RegExp(loose(street)));
  if (at < 0) return null;
  const m = /(?:^|[^\p{L}\p{N}#-])(\d{1,5}[a-d]?(?:-\d{1,5})?)(?:[ \t,]*\n?[ \t]*(?:(?:rue|boul|boulevard|bd|blvd|av|ave|avenue|ch|chemin|pl|place|crois|rte|route|mtee|montee)\.?[ \t]*\n?[ \t]*)?(?:(?:de la|de l'|du|des|de|d')[ \t]*)?(?:(?:le|la|les)[ \t]+)?)$/u.exec(f.slice(0, at));
  return m ? m[1] : null;
}
/** the full postal code of the form (6 characters), when its leak word is one */
function fullPostal(input, w) {
  const f = foldW(input).replace(/[^a-z0-9]/g, '');
  const k = w.replace(/[^a-z0-9]/g, '');
  const at = f.indexOf(k);
  if (at < 0) return null;
  const six = f.slice(at, at + 6);
  return /^[a-z]\d[a-z]\d[a-z]\d$/.test(six) ? six : null;
}
/** does the text hold `civic` followed (within 40 characters, no other digit between) by `street` */
function together(text, civic, street) {
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${civic.replace(/-/g, '[-\\s]*')}(?![\\p{N}])[^\\d]{0,40}?${loose(street)}`, 'u');
  return re.test(text);
}

/**
 * What the scrubbed words of ONE form still say: `leak` (the definition above, with why) and `nameOnly` (a street name
 * left, its number gone: information only)
 * @param {{ in: string, leak?: string[] }} form
 * @param {string} out the form's words as Meta got them
 */
export function leakOf(form, out) {
  const o = foldW(out);
  const why = [];
  const names = [];
  const streets = kinds(form).filter((k) => k.kind === 'street');
  for (const k of kinds(form)) {
    if (k.kind === 'postal') {
      const six = fullPostal(form.in, k.w);
      if (six && o.replace(/[^a-z0-9]/g, '').includes(six)) why.push(`postal ${six}`);
    } else if (k.kind === 'unit') {
      // a unit with its street: the unit's words and one of the form's streets still there
      const u = loose(k.w.replace(/[.#]/g, ' ').trim());
      if (new RegExp(u).test(o.replace(/[.#]/g, ' ')) && streets.some((s) => new RegExp(loose(s.w)).test(o))) why.push(`unit ${k.w}`);
    } else {
      if (!new RegExp(loose(k.w)).test(o)) continue;
      const civic = k.civic ?? civicOf(form.in, k.w);
      if (civic && together(o, foldW(civic), k.w)) why.push(`civic ${civic} ${k.w}`);
      else names.push(k.w);
    }
  }
  return { leak: why.length > 0, why, nameOnly: why.length === 0 && names.length > 0, names };
}
