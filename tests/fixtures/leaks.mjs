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
// ERRATA 28 (round 6): the reader reads what a READER understands, after its OWN normalisation (written here, separately
// from the scrub's `normalise`, so a fault in one is not the other's): NFKC, every decimal digit of any script → its ASCII
// digit, the dingbat circled digits, keycaps and decorations on a digit, invisible and format characters dropped, blank
// fillers and every Unicode space → a space, the Unicode line breaks → a line break. A civic number is read whole even
// when spaces or one line break split its digits (« 4 500 », « 45⏎00 »). Spelled-out numbers (« quarante-cinq cents ») and
// letters for digits (« 2l60 ») are NOT read: ERRATA 28 accepts them as residual risk (docs/ARCHITECTURE.md).
// Code points are written as numbers (no invisible character in this file).

/** the first code point (its « 0 ») of every run of ten decimal digits of Unicode outside ASCII (Arabic-Indic, Persian,
    Devanagari, Thai, fullwidth, mathematical…), listed once from the Unicode tables */
const ZEROS = [0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xde6, 0xe50, 0xed0, 0xf20, 0x1040,
  0x1090, 0x17e0, 0x1810, 0x1946, 0x19d0, 0x1a80, 0x1a90, 0x1b50, 0x1bb0, 0x1c40, 0x1c50, 0xa620, 0xa8d0, 0xa900, 0xa9d0, 0xa9f0, 0xaa50,
  0xabf0, 0xff10, 0x104a0, 0x10d30, 0x10d40, 0x11066, 0x110f0, 0x11136, 0x111d0, 0x112f0, 0x11450, 0x114d0, 0x11650, 0x116c0, 0x116d0,
  0x116da, 0x11730, 0x118e0, 0x11950, 0x11bf0, 0x11c50, 0x11d50, 0x11da0, 0x11de0, 0x11f50, 0x16130, 0x16a60, 0x16ac0, 0x16b50, 0x16d70,
  0x1ccf0, 0x1d7ce, 0x1d7d8, 0x1d7e2, 0x1d7ec, 0x1d7f6, 0x1e140, 0x1e2f0, 0x1e4f0, 0x1e5f1, 0x1e950, 0x1fbf0];
/** the dingbat and double-circled digits NFKC leaves alone: [first, last, value of the first] (« ❶ », « ➀ », « ⓫ », « ⓵ »:
    ERRATA 40.6, round 7) */
const DINGBATS = [[0x2776, 0x277f, 1], [0x2780, 0x2789, 1], [0x278a, 0x2793, 1], [0x24eb, 0x24f4, 11], [0x24f5, 0x24fe, 1], [0x24ff, 0x24ff, 0], [0x1f10b, 0x1f10c, 0]];
const cp = (n) => String.fromCodePoint(n);
/** dropped: format characters, variation selectors, the combining grapheme joiner, the Mongolian vowel separator */
const INVISIBLE = new RegExp(`[\\p{Cf}${cp(0x34f)}${cp(0x180e)}${cp(0xfe00)}-${cp(0xfe0f)}${cp(0xe0100)}-${cp(0xe01ef)}]`, 'gu');
/** blank-looking fillers (Hangul fillers, the Braille blank) */
const FILLERS = new RegExp(`[${cp(0x115f)}${cp(0x1160)}${cp(0x3164)}${cp(0xffa0)}${cp(0x2800)}]`, 'gu');
const LINES = new RegExp(`\\r\\n?|[${cp(0x2028)}${cp(0x2029)}${cp(0x85)}${cp(0xb)}${cp(0xc)}]`, 'gu');
/** a text as a reader understands it (ERRATA 28, the reader's own copy) */
export function meaning(s) {
  let t = String(s ?? '').normalize('NFKC');
  let o = '';
  for (const ch of t) {
    const n = ch.codePointAt(0);
    const z = n > 0x7f ? ZEROS.filter((a) => n >= a && n < a + 10).pop() : undefined;
    const d = DINGBATS.find(([a, b]) => n >= a && n <= b);
    o += z !== undefined ? String(n - z) : d ? String(d[2] + n - d[0]) : ch;
  }
  // a keycap (« 4️⃣ ») or a mark put on a digit (« 4̲ ») is the digit
  o = o.replace(/([0-9])\p{M}+/gu, '$1');
  return o.replace(INVISIBLE, '').replace(FILLERS, ' ').replace(LINES, '\n').replace(/[\p{Zs}\t]/gu, ' ');
}
/** folded the way the scrub reads (lower case, no accent, ’ → ', any dash → -, any Unicode space → a space), after the
    reader's own normalisation */
export const foldW = (s) => meaning(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘ʼ´]/g, "'")
  .replace(/[‐‑‒–—―−]/g, '-');
const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const POSTAL = /^[a-z]\s*\d\s*[a-z]/i;
const UNIT = /^(?:app|apt|appt|appartement|unit|unite|suite|bureau|local|porte|logement|#)\b/i;
/** every phone number a text holds, in ANY shape (ERRATA 40.6, round 7): a run of digit groups with at most 4 signs or
    spaces between two of them, and in it every window of whole groups holding 10 digits, or 11 starting with « 1 » (« 514
    555-1234 », « 51 45 55 12 34 », « 5 1 4 5 5 5 1 2 3 4 », « 514 555 12 34 », a civic then the phone in one run) — its
    last 10 digits */
function phonesOf(text) {
  const out = [];
  for (const run of text.matchAll(/\d+(?:[^\p{L}\p{N}]{1,4}\d+)*/gu)) {
    const g = [...run[0].matchAll(/\d+/g)].map((m) => ({ d: m[0], end: run.index + m.index + m[0].length }));
    for (let i = 0; i < g.length; i++) {
      let d = '';
      for (let j = i; j < g.length && d.length < 11; j++) {
        d += g[j].d;
        if (d.length === 10 || (d.length === 11 && d[0] === '1')) {
          // ERRATA 45 (round 8): never a phone across a car's year and a mileage (« RAV4 2019, 62 000 km », « 2013, 210 000
          // km »: blind a030, a046) — a group that is a year, and the groups end right before « km / mi / miles »
          const mileage = /^[ \t]*(?:km|kms|kilom|mi\b|miles)/.test(text.slice(g[j].end));
          if (!(mileage && g.slice(i, j + 1).some((x) => /^(?:19|20)\d\d$/.test(x.d)))) out.push(d.slice(-10));
        }
      }
    }
  }
  return out;
}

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
  const phones = new Set([form.phone, ...phonesOf(foldW(form.in))].filter(Boolean).map((p) => p.replace(/\D/g, '').slice(-10)));
  for (const p of phones) if (p.length === 10) out.push({ kind: 'phone', w: p });
  return out;
}
/** a word as a loose pattern: spaces and dashes alike, « saint / st » and « sainte / ste » alike, a whole word; a street's
    particle optional, or glued (ERRATA 45, round 8: « 4500 Lorimier », « 4500 delorimier » for « de Lorimier ») */
function loose(w) {
  const p = /^(de la |de l'|du |des |de |d')(?=\p{L})/u.exec(w);
  const name = p ? w.slice(p[0].length) : w;
  const core = esc(name).replace(/(?:\\-|[\s-])+/g, '[\\s-]+').replace(/^saint(?=e?\b|\[)/, '(?:saint|st)').replace(/^st(?=e?\[)/, '(?:saint|st)');
  const part = p ? `(?:${p[0].trim().split(/\s+/).map(esc).join('[\\s-]*')}[\\s-]*)?` : '';
  return new RegExp(`(?<![\\p{L}])${part}${core}(?![\\p{L}])`, 'u');
}
/** a number as a whole number (no digit glued before or after; « 3-2150 » with any dash or space at its dash); its digits
    may be split by spaces or one line break (« 4 500 », « 45⏎00 »: ERRATA 28) */
const whole = (n) => new RegExp(`(?<![\\p{N}])${n.split('-').map((p) => [...p].map((c, i) => (i === 0 ? '' : p.length >= 4 && i === p.length - 3 && /\d/.test(c)
  // ERRATA 45 (round 8): a period or a comma of thousands before the last 3 digits of a civic of 4 or 5 (« 4.500 », « 4,500 »)
  ? '[ \\t]*[.,]?\\n?[ \\t]*' : '[ \\t]*\\n?[ \\t]*') + esc(c)).join('')).join('[\\s-]*')}(?![\\p{N}])`, 'u');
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
