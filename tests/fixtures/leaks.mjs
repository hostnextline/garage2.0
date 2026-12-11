// What a LEAK is (ERRATA-v2 items 18 and 22, the lead's decisions of rounds 4 and 5, for every test and verifier from now on):
// in the words ONE Meta body holds of a form,
//   - the form's civic number AND its street, in ANY order, at ANY distance (« on est sur tillemont. c'est le 1490 »,
//     « monkland⏎5120 », « 4500 papineau »);
//   - a unit AND its street (« 1260 garnier logement 3 » → « logement 3 » with « garnier »);
//   - the FULL postal code, whatever stands between its characters (« H2G 2P3 », « h4c,2b8 »);
//   - a FULL phone number (10 digits), whatever spaces or signs stand between its digits (« 514 555 1234 »).
// A street name alone (its number gone) is like the postal area (§12, « sent »): counted only as information (`nameOnly`).
// One reader for the unit tests (src/features/muse/scrub-backstop.test.ts, leaks.test.ts) and the stack
// (tests/api/muse-privacy.test.mjs, muse-pilot.test.mjs).
// A form is either
//   - { in, leak: [words] } as in tests/fixtures/scrub-qc.json and privacy-forms.json `addr` / `onfile`: each `leak` word is a
//     street (« notre-dame », « 4600 park »: the number written in the word is the civic), a unit (« app 6 », « BUREAU 1800 »,
//     « Unit 305 », « 3-2150 ») or a postal code (« J6J », « h4r2b7 »); the civic is the number right before the street in
//     the form (a type, « de / du / des / d' / de la », a comma or one line break between), else the first number after it;
//   - or { in, civic, street, civic2?, street2?, unit?, postal?, phone? } as verify4 wrote them (privacy-forms.json `v4`).
// A full phone number written in `in` is found by itself too. Plain JavaScript, no import.

/** folded the way the scrub reads (lower case, no accent, ’ → ', any dash → -, any Unicode space → a space) */
export const foldW = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘ʼ´]/g, "'")
  .replace(/[‐‑‒–—―−]/g, '-').replace(/[   -   　\t]/g, ' ');
const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const POSTAL = /^[a-z]\s*\d\s*[a-z]/i;
const UNIT = /^(?:app|apt|appt|appartement|unit|unite|suite|bureau|local|porte|logement|#)\b/i;
/** a phone number of 10 digits (11 with its « 1 »): digits with at most 4 spaces or signs between them */
const PHONE = /(?<![\p{L}\p{N}])(?:\+?1[^\p{L}\p{N}]{0,4})?\(?\d{3}\)?[^\p{L}\p{N}]{0,4}\d{3}[^\p{L}\p{N}]{0,4}\d{4}(?![\p{N}])/gu;

/** each thing of a form that must not reach Meta whole: { kind: 'street' | 'unit' | 'postal' | 'phone', w, civic? } */
export function kinds(form) {
  const out = [];
  if (form.street) {
    for (const [c, s] of [[form.civic, form.street], [form.civic2, form.street2]]) if (s) out.push({ kind: 'street', w: foldW(s).trim(), civic: c ? foldW(c) : null });
    if (form.unit) out.push({ kind: 'unit', w: foldW(form.unit).trim() });
  }
  if (form.postal) out.push({ kind: 'postal', w: foldW(form.postal).replace(/[^a-z0-9]/g, '') });
  for (const w of form.leak ?? []) {
    const f = foldW(w).trim();
    if (POSTAL.test(f) && /\d/.test(f) && f.replace(/[^a-z0-9]/g, '').length <= 6 && /^[a-z]\d[a-z]/.test(f.replace(/[^a-z0-9]/g, ''))) out.push({ kind: 'postal', w: f });
    else if (UNIT.test(f) || /^\d+-\d+$/.test(f)) out.push({ kind: 'unit', w: f });
    else {
      // « 4600 park », « 1650 lincoln »: the number written in the word is the civic
      const m = /^(\d{1,5}[a-d]?)\s+(.+)$/.exec(f);
      out.push(m ? { kind: 'street', w: m[2], civic: m[1] } : { kind: 'street', w: f });
    }
  }
  const phones = new Set([form.phone, ...[...foldW(form.in).matchAll(PHONE)].map((m) => m[0])].filter(Boolean).map((p) => p.replace(/\D/g, '').slice(-10)));
  for (const p of phones) if (p.length === 10) out.push({ kind: 'phone', w: p });
  return out;
}
/** a word as a loose pattern: spaces and dashes alike, « saint / st » and « sainte / ste » alike, a whole word */
function loose(w) {
  const core = esc(w).replace(/(?:\\-|[\s-])+/g, '[\\s-]+').replace(/^saint(?=e?\b|\[)/, '(?:saint|st)').replace(/^st(?=e?\[)/, '(?:saint|st)');
  return new RegExp(`(?<![\\p{L}])${core}(?![\\p{L}])`, 'u');
}
/** a number as a whole number (no digit glued before or after; « 3-2150 » with any dash or space at its dash) */
const whole = (n) => new RegExp(`(?<![\\p{N}])${esc(n).replace(/\\-/g, '[\\s-]*')}(?![\\p{N}])`, 'u');
/** the civic number of a street in the form's words: the run of 1–5 digits (with a letter, or « 3-2150 ») right before it
    (a type, « de / du / des / d' / de la », a comma or one line break between); else the first such number after it */
function civicOf(input, street) {
  const f = foldW(input);
  const m0 = loose(street).exec(f);
  if (!m0) return null;
  const at = m0.index;
  const m = /(?:^|[^\p{L}\p{N}#-])(\d{1,5}[a-d]?(?:-\d{1,5})?)(?:[ \t,]*\n?[ \t]*(?:(?:rue|boul|boulevard|bd|blvd|av|ave|avenue|ch|chemin|pl|place|crois|rte|route|mtee|montee)\.?[ \t]*\n?[ \t]*)?(?:(?:de la|de l'|du|des|de|d')[ \t]*)?(?:(?:le|la|les)[ \t]+)?)$/u.exec(f.slice(0, at));
  if (m) return m[1];
  const n = /(?<![\p{L}\p{N}])(\d{1,5})(?![\p{N}])/u.exec(f.slice(at + m0[0].length));
  return n ? n[1] : null;
}
/** the full postal code of the form (6 characters), when its leak word is one */
function fullPostal(input, w) {
  const f = foldW(input).replace(/[^a-z0-9]/g, '');
  const k = w.replace(/[^a-z0-9]/g, '');
  if (k.length === 6 && /^[a-z]\d[a-z]\d[a-z]\d$/.test(k)) return k;
  const at = f.indexOf(k);
  if (at < 0) return null;
  const six = f.slice(at, at + 6);
  return /^[a-z]\d[a-z]\d[a-z]\d$/.test(six) ? six : null;
}
/** the 10 digits of a phone, at most 4 spaces or signs between two of them */
const phoneIn = (o, p) => new RegExp(`(?<![\\p{N}])${p.split('').join('[^\\p{L}\\p{N}]{0,4}')}(?![\\p{N}])`, 'u').test(o);

/**
 * What the scrubbed words of ONE form still say: `leak` (the definition above, with why) and `nameOnly` (a street name
 * left, its number gone: information only)
 * @param {{ in: string, leak?: string[], civic?: string, street?: string }} form
 * @param {string} out the form's words as ONE Meta body got them
 */
export function leakOf(form, out) {
  const o = foldW(out);
  const why = [];
  const names = [];
  const all = kinds(form);
  const streets = all.filter((k) => k.kind === 'street');
  for (const k of all) {
    if (k.kind === 'postal') {
      const six = fullPostal(form.in, k.w);
      if (six && o.replace(/[^a-z0-9]/g, '').includes(six)) why.push(`postal ${six}`);
    } else if (k.kind === 'phone') {
      if (phoneIn(o, k.w)) why.push(`phone ${k.w}`);
    } else if (k.kind === 'unit') {
      // a unit with its street: the unit's words (« logement 3 », « #6 », « 3- » of « 3-2415 ») and one of the form's streets
      const u = k.w.replace(/[.]/g, ' ').trim();
      const has = /^\d+-\d+$/.test(u) ? whole(u).test(o) || new RegExp(`(?<![\\p{N}])${u.split('-')[0]}[\\s]*-`, 'u').test(o)
        : u.startsWith('#') ? new RegExp(`#\\s*${esc(u.slice(1).trim())}(?![\\p{N}])`, 'u').test(o)
          : new RegExp(`(?<![\\p{L}])${esc(u).replace(/\s+/g, '[\\s#.]*')}(?![\\p{N}])`, 'u').test(o.replace(/[.]/g, ' '));
      if (has && streets.some((s) => loose(s.w).test(o))) why.push(`unit ${k.w}`);
    } else {
      if (!loose(k.w).test(o)) continue;
      const civic = k.civic ?? civicOf(form.in, k.w);
      if (civic && whole(foldW(civic)).test(o)) why.push(`civic ${civic} ${k.w}`);
      else names.push(k.w);
    }
  }
  return { leak: why.length > 0, why, nameOnly: why.length === 0 && names.length > 0, names };
}
