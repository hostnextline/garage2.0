// The everyday-words builder (ops/generateurs/vocabulaire/build.mjs, ERRATA-v2 item 39): it reads the two saved files of
// hermitdave/FrequencyWords (2018, CC BY-SA 4.0), checks each one's sha256 FIRST, and never writes a cut list (fewer than
// 45 000 words for a language) nor a file built from a line that is not « word <space> count ». The data file it wrote
// (supabase/functions/muse/data/vocabulary.ts) names its source and its licence, and holds both languages whole.
// No network: made-up lists (their sha256 given by `SHA_FR` / `SHA_EN`), and the real files when the work folder has them.
// Run: node --test ops/tests/vocabulaire.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../generateurs/vocabulaire/build.mjs', import.meta.url));
const DATA = fileURLToPath(new URL('../../supabase/functions/muse/data/vocabulary.ts', import.meta.url));
const RAW = process.env.VOCAB_RAW || '/Users/hassan/garage2.0-refonte-scan/muse/vocab-raw';
const B = await import(SCRIPT);
const sha = (s) => createHash('sha256').update(s).digest('hex');
const dir = mkdtempSync(join(tmpdir(), 'vocab-'));
/** n made-up words « mot<letters> <count> », one a line */
const list = (n, tail = '') => Array.from({ length: n }, (_, i) => `mot${String(i).padStart(6, '0').replace(/\d/g, (d) => 'abcdefghij'[d])} ${n - i}`).join('\n') + '\n' + tail;
/** the builder on two made-up files, writing into a file that holds « OLD » */
function build(fr, en, shaFr = sha(fr), shaEn = sha(en)) {
  const raw = join(dir, `r-${Math.random().toString(36).slice(2)}`);
  mkdirSync(raw);
  writeFileSync(join(raw, 'fr_50k.txt'), fr);
  writeFileSync(join(raw, 'en_50k.txt'), en);
  const out = join(dir, `o-${Math.random().toString(36).slice(2)}.ts`);
  writeFileSync(out, 'OLD');
  const r = spawnSync(process.execPath, [SCRIPT, '--raw', raw], { env: { ...process.env, OUT: out, SHA_FR: shaFr, SHA_EN: shaEn }, encoding: 'utf8' });
  return { code: r.status, err: r.stderr + r.stdout, file: readFileSync(out, 'utf8') };
}

test('the sha256 of each file is checked first: another file → nothing written, the script fails', () => {
  const fr = list(46_000), en = list(46_000);
  const bad = build(fr, en, sha(fr), '0'.repeat(64));
  assert.notEqual(bad.code, 0, bad.err);
  assert.match(bad.err, /en_50k\.txt: sha256 [0-9a-f]{64}, expected 0{64}/);
  assert.equal(bad.file, 'OLD', 'the file is not touched');
  // the real expected values (item 39: fr f81f7c57…, en 5351ff40…)
  assert.match(B.SHA.fr, /^f81f7c57/);
  assert.match(B.SHA.en, /^5351ff40/);
});

test('a cut list (fewer than 45 000 words for a language) or a bad line: nothing written, the script fails', () => {
  assert.equal(B.MIN_WORDS, 45_000);
  const cut = build(list(46_000), list(44_000));
  assert.notEqual(cut.code, 0, cut.err);
  assert.match(cut.err, /en: 44000 words, fewer than 45000/);
  assert.equal(cut.file, 'OLD');
  const html = build(list(46_000, '<html><body>429 Too Many Requests</body></html>\n'), list(46_000));
  assert.notEqual(html.code, 0, html.err);
  assert.match(html.err, /fr_50k\.txt line 46001 is not « word <space> count »/);
  assert.equal(html.file, 'OLD');
});

test('a whole list is written folded (lower case, no accent), without numbers, abbreviations nor duplicates, with its source and licence', () => {
  assert.deepEqual(B.wordsOf('Été 10\nété 9\nm. 8\n1er 7\nc\'est 6\naujourd\'hui 5\npare-brise 4\nŒuvre 3\n', 'fr'), ['ete', "c'est", "aujourd'hui", 'pare-brise', 'œuvre']);
  const ok = build(list(46_000), list(45_500));
  assert.equal(ok.code, 0, ok.err);
  assert.match(ok.file, /hermitdave\/FrequencyWords/);
  assert.match(ok.file, /CC BY-SA 4\.0/);
  assert.match(ok.file, /\(fr 46000 words, en 45500 words\)/);
  assert.match(ok.file, /export const VOCABULARY_FR = `\nmotaaaaaa\n/);
});

test('the data file: both languages whole (45 000 words or more each), its source, licence and sha256 in its header', () => {
  const s = readFileSync(DATA, 'utf8');
  for (const w of ['hermitdave/FrequencyWords', 'CC BY-SA 4.0', 'content/2018/fr/fr_50k.txt', B.SHA.fr, B.SHA.en]) assert.ok(s.includes(w), w);
  const part = (name) => s.slice(s.indexOf(`${name} = \``) + name.length + 4, s.indexOf('`', s.indexOf(`${name} = \``) + name.length + 4)).split('\n').filter(Boolean);
  const fr = part('VOCABULARY_FR'), en = part('VOCABULARY_EN');
  assert.ok(fr.length >= 45_000, `fr ${fr.length}`);
  assert.ok(en.length >= 45_000, `en ${en.length}`);
  for (const w of ['rouille', 'signee', 'arriere', 'stationne', 'poulie']) assert.ok(fr.includes(w), w);
  for (const w of ['street', 'garage', 'driveway']) assert.ok(en.includes(w), w);
  // the lead's near-matches (ERRATA 27b) are no word of either list
  for (const w of ['cartie', 'belechasse', 'viaux', 'sommerled', 'normanvile', 'beaubein']) assert.ok(!fr.includes(w) && !en.includes(w), w);
});

test('the data file is exactly what the script writes from the saved files (when the work folder has them)', { skip: !existsSync(join(RAW, 'fr_50k.txt')) && 'no saved files here' }, () => {
  const out = join(dir, 'again.ts');
  const r = spawnSync(process.execPath, [SCRIPT, '--raw', RAW], { env: { ...process.env, OUT: out, SHA_FR: '', SHA_EN: '' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(out, 'utf8'), readFileSync(DATA, 'utf8'));
});
