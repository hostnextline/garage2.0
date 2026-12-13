// The street list's builder (ops/generateurs/rues/build.mjs, contract §12, ERRATA-v2 items 13 and 18): it must never write a
// cut list. An Overpass answer holding an error marker ANYWHERE (not only in its first 2 000 characters: verify3), a line
// that is not « highway <TAB> name », fewer than 15 000 names, or fewer names than the file already holds → the file is not
// touched and the script fails. And the names a type would hide (« avenue du Parc » → « parc », « Park Avenue » → « park »:
// ERRATA 18, A5) are kept. No network: `--raw` only, made-up answers.
// Run: node --test ops/tests/rues.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../generateurs/rues/build.mjs', import.meta.url));
const B = await import(SCRIPT);
const dir = mkdtempSync(join(tmpdir(), 'rues-'));
/** a made-up Overpass answer of n distinct residential streets */
const answer = (n, from = 0) => Array.from({ length: n }, (_, i) => `residential\tRue Essai${String(from + i).padStart(6, '0').replace(/\d/g, (d) => 'abcdefghij'[d])}`).join('\n') + '\n';
const OLD = '// old list (`with` a backtick in its header)\nexport const REGION_STREETS = `\nbeaubien\nlangelier\n`;\n';
/** the builder on a saved answer, writing into a file that holds `before` */
function build(csv, before = OLD, ...args) {
  const raw = join(dir, `a-${Math.random().toString(36).slice(2)}.csv`), out = join(dir, `o-${Math.random().toString(36).slice(2)}.ts`);
  writeFileSync(raw, csv);
  writeFileSync(out, before);
  const r = spawnSync(process.execPath, [SCRIPT, '--raw', raw, ...args], { env: { ...process.env, OUT: out }, encoding: 'utf8' });
  return { code: r.status, err: r.stderr + r.stdout, file: readFileSync(out, 'utf8') };
}

test('a whole answer is read: its error markers are searched in ALL of it, its lines must be « highway <TAB> name »', () => {
  assert.doesNotThrow(() => B.checkAnswer(answer(50)));
  // the marker at the END of a long answer (verify3: only the first 2 000 characters were read)
  for (const tail of ['runtime error: Query timed out in "query" at line 1 after 181 seconds.', '<remark> runtime remark: Timeout </remark>',
    'runtime error: Query run out of memory using about 2048 MB of RAM.', '<html><body><h1>429 Too Many Requests</h1></body></html>', '<html><title>504 Gateway Time-out</title></html>']) {
    assert.throws(() => B.checkAnswer(answer(20_000) + tail + '\n'), /error|marker|line/i, tail);
  }
  assert.throws(() => B.checkAnswer(answer(100) + 'residential\n'), /line/);
});

test('a cut answer (fewer than 15 000 names): nothing written, the script fails', () => {
  assert.equal(B.MIN_NAMES, 15_000);
  const r = build(answer(14_000));
  assert.notEqual(r.code, 0, r.err);
  assert.match(r.err, /14000 names/);
  assert.equal(r.file, OLD, 'the file is not touched');
  // the same answer cut in its middle by an error line
  const cut = build(answer(16_000).slice(0, 300_000) + '\nruntime error: Query timed out in "query" at line 1 after 181 seconds.\n');
  assert.notEqual(cut.code, 0);
  assert.equal(cut.file, OLD);
});

test('never a shorter list than the file holds (unless --shorter-ok, said by a person); a longer one is written with its count', () => {
  const now = `// list (\`setRegionStreets\`)\nexport const REGION_STREETS = \`\n${Array.from({ length: 15_200 }, (_, i) => `n${i}`).join('\n')}\n\`;\n`;
  const shorter = build(answer(15_100), now);
  assert.notEqual(shorter.code, 0, shorter.err);
  assert.match(shorter.err, /15100 names, fewer than the 15200/);
  assert.equal(shorter.file, now);
  const ok = build(answer(15_100), now, '--shorter-ok');
  assert.equal(ok.code, 0, ok.err);
  assert.match(ok.file, /\(15100 names\)/);
  const longer = build(answer(15_300), now);
  assert.equal(longer.code, 0, longer.err);
  assert.match(longer.file, /from a saved Overpass answer/);
  assert.equal(longer.file.split('\n').filter((l) => /^rue /.test(l)).length, 0, 'the type is taken off');
  assert.equal((longer.file.match(/^essai/gm) ?? []).length, 15_300);
});

test('ERRATA 18, A5: a word that is a type AND the street\'s own name stays (« avenue du Parc », « Park Avenue », « rue de la Promenade »); a type alone does not', () => {
  assert.deepEqual(B.namesOf(['residential\tAvenue du Parc', 'secondary\tPark Avenue', 'residential\tRue de la Promenade', 'residential\tChemin du Domaine',
    'residential\tParc', 'residential\tRue', 'residential\tAvenue Beaubien Est'].join('\n')), ['beaubien', 'domaine', 'dudomaine', 'duparc', 'parc', 'park', 'promenade']);
});
