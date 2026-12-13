// Builds supabase/functions/muse/data/vocabulary.ts, the everyday words of Muse's privacy layers (ERRATA-v2 items 36 and 39):
// the 50 000 most frequent words of French and of English, from hermitdave/FrequencyWords (2018 content: subtitles of
// OpenSubtitles 2018, https://github.com/hermitdave/FrequencyWords, content/2018/fr/fr_50k.txt and en/en_50k.txt; licence
// CC BY-SA 4.0 for the content, MIT for the code), folded the way the scrub reads a text (scrub.ts `fold`: lower case, no
// accent, ’ → ', any dash → -). A word of these lists is never a near-match of a street (item 39: an exact street name
// still counts), and a street name on file that is one of them becomes « [rue] » only after a marker (item 36 b).
//
//   node ops/generateurs/vocabulaire/build.mjs --raw <folder>     the two saved files of that folder (fr_50k.txt, en_50k.txt),
//                                                                  each checked against its sha256 first
//   OUT=<file> …                                                   write there instead
//
// No network (the files are fetched once by a person: `curl -O` of the two raw files of the repository, then their sha256
// checked by this script). Its guard: a file whose sha256 is not the one below, a line that is not « word <space> count »,
// or fewer than MIN_WORDS (45 000) words kept for a language → the data file is not touched and the script fails.
// `SHA_FR` / `SHA_EN` replace the expected sha256 (the tests' made-up lists only).
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = process.env.OUT || join(HERE, '..', '..', '..', 'supabase', 'functions', 'muse', 'data', 'vocabulary.ts');
/** the sha256 of the two files as read on 2026-12-11 (hermitdave/FrequencyWords, master, content/2018) */
export const SHA = {
  fr: process.env.SHA_FR || 'f81f7c570b6433764da99aa30f4dfb08d81c5926301377b709af23a13b1f9596',
  en: process.env.SHA_EN || '5351ff405b1126ef555791dd4d9798a48e3e9a501a9fc481a9da957752cfb458'
};
/** the fewest words a language keeps (the lists hold 50 000 lines; a few hundred are abbreviations or numbers) */
export const MIN_WORDS = 45_000;

/** the same folding as scrub.ts `fold` (one character for one) */
export function fold(s) {
  let o = '';
  for (const c of s) {
    if (c.charCodeAt(0) < 0x80) o += c.toLowerCase();
    else if ('’‘ʼ´'.includes(c)) o += "'";
    else if ('‐‑‒–—―−'.includes(c)) o += '-';
    else { const d = c.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); o += d.length === 1 ? d : c; }
  }
  return o;
}
/** throws unless the bytes are the expected file */
export function checkSha(lang, bytes) {
  const got = createHash('sha256').update(bytes).digest('hex');
  if (got !== SHA[lang]) throw new Error(`${lang}_50k.txt: sha256 ${got}, expected ${SHA[lang]}: nothing written`);
}
/** the words of a list (« word count » a line), folded, letters only (an apostrophe or a dash inside allowed), without
    duplicates, in the list's order (most frequent first); throws on a line that is not « word <space> count » */
export function wordsOf(text, lang) {
  const out = new Set();
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].replace(/\r$/, '');
    if (!l.trim()) continue;
    const m = /^(\S+) (\d+)$/.exec(l);
    if (!m) throw new Error(`${lang}_50k.txt line ${i + 1} is not « word <space> count »: « ${l.slice(0, 80)} »`);
    const w = fold(m[1].normalize('NFC'));
    if (/^\p{L}+(?:['-]\p{L}+)*$/u.test(w)) out.add(w);
  }
  return [...out];
}
/** throws when a language keeps fewer than MIN_WORDS words */
export function guard(lang, count) {
  if (count < MIN_WORDS) throw new Error(`${lang}: ${count} words, fewer than ${MIN_WORDS}: a cut list, nothing written`);
}

function main() {
  const i = process.argv.indexOf('--raw');
  if (i < 0 || !process.argv[i + 1]) throw new Error('usage: node ops/generateurs/vocabulaire/build.mjs --raw <folder holding fr_50k.txt and en_50k.txt>');
  const dir = process.argv[i + 1];
  const lists = {};
  for (const lang of ['fr', 'en']) {
    const bytes = readFileSync(join(dir, `${lang}_50k.txt`));
    checkSha(lang, bytes);
    lists[lang] = wordsOf(bytes.toString('utf8'), lang);
    guard(lang, lists[lang].length);
    for (const w of lists[lang]) if (/[`$\\]/.test(w)) throw new Error(`unexpected character in ${w}`);
  }
  const head = [
    '// Les mots de tous les jours (français et anglais) des couches de confidentialité de Muse (ERRATA-v2 39 et 36 b, scrub.ts):',
    '// un mot de ces listes n\'est jamais une « presque-rue » (une rue à une lettre près), et un nom de rue de nos fichiers qui en',
    '// est un ne devient « [rue] » qu\'après un mot qui dit une rue (« sur », « coin »…).',
    '// Source : hermitdave/FrequencyWords (https://github.com/hermitdave/FrequencyWords), contenu 2018 (sous-titres',
    '// d\'OpenSubtitles 2018), fichiers content/2018/fr/fr_50k.txt et content/2018/en/en_50k.txt — les 50 000 mots les plus',
    `// fréquents de chaque langue. Licence du contenu : CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/);`,
    '// © Hermit Dave et les contributeurs; cette liste dérivée (mots pliés : minuscules, sans accents, sans les nombres et les',
    '// abréviations) est partagée sous la même licence.',
    `// sha256 des fichiers lus : fr ${SHA.fr}, en ${SHA.en}.`,
    `// Built by ops/generateurs/vocabulaire/build.mjs (fr ${lists.fr.length} words, en ${lists.en.length} words): never edit by hand,`,
    '// run the script again. One string a language, the words in the list\'s order (most frequent first), one a line.'
  ];
  writeFileSync(OUT, `${head.join('\n')}\nexport const VOCABULARY_FR = \`\n${lists.fr.join('\n')}\n\`;\nexport const VOCABULARY_EN = \`\n${lists.en.join('\n')}\n\`;\n`);
  console.log(`fr ${lists.fr.length} words, en ${lists.en.length} words → ${OUT}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { main(); } catch (e) { console.error(String(e?.message ?? e)); process.exit(1); }
}
