// Builds supabase/functions/muse/data/region-streets.ts, Muse's third privacy layer (contract §12, errata 13): the street
// NAMES of the region — Montréal, Laval, Longueuil, the Rive-Sud and the Rive-Nord, Vaudreuil, Saint-Jean (latitude 45.0 to
// 46.0, longitude −74.6 to −72.8) — read ONCE from OpenStreetMap (public data, © les contributeurs d'OpenStreetMap, licence
// ODbL 1.0) and folded the way the scrub reads a text (scrub.ts `setRegionStreets`): lower case, no accent, the street type,
// « de / du / des / d' / de la / de l' » and the direction taken off, « st / ste » = « saint / sainte », a dash = a space.
//
//   node ops/generateurs/rues/build.mjs              one Overpass query (the box split in four when it times out, one query
//                                                    at a time), then the file
//   node ops/generateurs/rues/build.mjs --raw <csv>  the same from a saved answer (tab-separated « highway <TAB> name »)
//   OUT=<file> …                                     write there instead
//   … --shorter-ok                                   a person said a list with FEWER names than the file may be written
//
// It never writes a cut list (ERRATA-v2 18, verify3): the WHOLE answer is searched for Overpass' error markers (« runtime
// error », « runtime remark », « timed out », « out of memory », an HTML or XML page…) and every line must be « highway
// <TAB> name »; fewer than MIN_NAMES (15 000) names, or fewer than the file already holds (without --shorter-ok) → the
// file is not touched and the script fails.
//
// The query asks only names and road kinds (no position, no person): `[out:csv(highway,name;false)]`. The ways kept are the
// roads people live on (residential … trunk, service, pedestrian, the links, a street being built); footways, cycleways,
// paths, motorways and the like are left out. No dependency: Node 18+ (its own fetch).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = process.env.OUT || join(HERE, '..', '..', '..', 'supabase', 'functions', 'muse', 'data', 'region-streets.ts');
const BOX = [45.0, -74.6, 46.0, -72.8];
const OVERPASS = 'https://overpass-api.de/api/interpreter';
const ROADS = new Set(('residential tertiary secondary primary unclassified living_street trunk service road pedestrian construction ' +
  'trunk_link primary_link secondary_link tertiary_link').split(' '));

/* ———— the same folding as scrub.ts `fold` (one character for one), then words ———— */
function fold(s) {
  let o = '';
  for (const c of s) {
    if (c.charCodeAt(0) < 0x80) o += c.toLowerCase();
    else if ('’‘ʼ´'.includes(c)) o += "'";
    else if ('‐‑‒–—―−'.includes(c)) o += '-';
    else { const d = c.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); o += d.length === 1 ? d : c; }
  }
  return o;
}
const words = (s) => fold(s).match(/[\p{L}\p{N}]+/gu) ?? [];
const set = (s) => new Set(s.split(/\s+/).filter(Boolean));
/** a type that starts a name (French order) */
const FR_TYPE = set('rue boulevard boul blvd bd avenue av ave chemin ch rang montee mtee croissant crois terrasse place pl allee cote ' +
  'carre promenade route rte autoroute impasse square sentier ruelle esplanade voie cours circuit passage carrefour rond point ' +
  'parc jardin jardins domaine cite quai cul sac');
/** a type that ends a name (English order) */
const EN_TYPE = set('street st road rd avenue ave boulevard blvd drive dr lane ln court ct way crescent cres place pl terrace circle ' +
  'parkway pkwy highway hwy trail row square park gardens grove close');
const DIRECTION = set('est ouest nord sud east west north south e o n s w');
const PREFIX = set('de du des d l');

/** the street's name as the scrub matches it, or null (nothing left, a number, fewer than 3 letters) */
export function core(name) {
  let w = words(name);
  const n0 = w.length;
  // « Rue du Parc » → « du parc »; « Cul-de-sac des Pins »: the three words of the type
  if (w[0] === 'cul' && w[1] === 'de' && w[2] === 'sac') w = w.slice(3);
  else if (w[0] === 'rond' && w[1] === 'point') w = w.slice(2);
  else if (w.length > 1 && FR_TYPE.has(w[0])) w = w.slice(1);
  // « Lakeshore Road », « Saint-Denis Street West »: the direction, then the type
  if (w.length > 1 && DIRECTION.has(w[w.length - 1])) w = w.slice(0, -1);
  if (w.length > 1 && EN_TYPE.has(w[w.length - 1])) w = w.slice(0, -1);
  if (w.length > 1 && DIRECTION.has(w[w.length - 1])) w = w.slice(0, -1);
  // a type, a direction or « de / du » taken off: what is left is the street's OWN name, even a word that is also a type
  // (« avenue du Parc » → « parc », « Park Avenue » → « park », « rue de la Promenade », « chemin du Domaine »: ERRATA 18, A5)
  const typed = w.length < n0;
  w = w.map((x) => (x === 'st' ? 'saint' : x === 'ste' ? 'sainte' : x));
  // « de la », « de l' », « du », « des », « d' », « l' »
  let glue = null;
  if (w[0] === 'de' && (w[1] === 'la' || w[1] === 'l') && w.length > 2) w = w.slice(2);
  else if (PREFIX.has(w[0]) && w.length > 1) { glue = w[0] === 'de' || w[0] === 'du' ? w[0] : null; w = w.slice(1); }
  if (!w.length || w.every((x) => /^\d/.test(x)) || (w.join('').match(/\p{L}/gu) ?? []).length < 3) return null;
  if (w.length === 1 && (DIRECTION.has(w[0]) || (!typed && !glue && (FR_TYPE.has(w[0]) || EN_TYPE.has(w[0]))))) return null;
  return { name: w.join(' '), glued: glue && w.length === 1 ? glue + w[0] : null };
}

/** the region's names from Overpass' CSV answer (« highway <TAB> name » per line), folded, without duplicates */
export function namesOf(csv) {
  const out = new Set();
  for (const line of csv.split('\n')) {
    const [kind, name] = line.split('\t');
    if (!name || !ROADS.has(kind)) continue;
    // « Rue Ontario / Rue Saint-Jean »: each name of a way
    for (const one of name.split(/\s*[;/]\s*/)) {
      const c = core(one);
      if (!c) continue;
      out.add(c.name);
      if (c.glued) out.add(c.glued);
    }
  }
  return [...out].sort();
}

/** the fewest names a whole answer gives (16 918 on 2026-12-10): fewer = a cut answer, never written */
export const MIN_NAMES = 15_000;
/** Overpass' ways of saying it stopped, anywhere in the answer (a CSV answer carries its error as a line, often at the END) */
const ERROR_MARK = /runtime (?:error|remark)|timed out|time-?out|out of memory|rate_limited|too many requests|<html|<\?xml|<remark|<osm[ >]|"remark"/i;
/** throws when the answer is not a whole « highway <TAB> name » list */
export function checkAnswer(text) {
  const m = ERROR_MARK.exec(text);
  if (m) throw new Error(`the Overpass answer holds an error marker « ${text.slice(Math.max(0, m.index - 20), m.index + 80).replace(/\s+/g, ' ')} »`);
  const bad = text.split('\n').filter((l) => l.trim() && l.split('\t').length !== 2);
  if (bad.length) throw new Error(`the Overpass answer has ${bad.length} line(s) that are not « highway <TAB> name », the first: « ${bad[0].slice(0, 120)} »`);
}
/** how many names the file already holds (null: no file) */
function namesNow(file) {
  let s;
  try { s = readFileSync(file, 'utf8'); } catch { return null; }
  const at = s.indexOf('REGION_STREETS = `');
  return at < 0 ? null : s.slice(at + 'REGION_STREETS = `'.length, s.lastIndexOf('`')).split('\n').filter(Boolean).length;
}
/** throws when the list must not be written: fewer than MIN_NAMES, or fewer than the file holds (unless `shorterOk`) */
export function guard(count, now, shorterOk = false) {
  if (count < MIN_NAMES) throw new Error(`${count} names, fewer than ${MIN_NAMES}: the answer was cut, nothing written`);
  if (now != null && count < now && !shorterOk) throw new Error(`${count} names, fewer than the ${now} of the file: nothing written (--shorter-ok if a person checked it)`);
}

async function overpass(box) {
  const q = `[out:csv(highway,name;false)][timeout:180];way[highway][name](${box.join(',')});out tags;`;
  const r = await fetch(OVERPASS, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'street-list-builder/1.0' },
    body: 'data=' + encodeURIComponent(q), signal: AbortSignal.timeout(400_000) });
  const text = await r.text();
  if (!r.ok) throw new Error(`overpass ${r.status}: ${text.slice(0, 200)}`);
  checkAnswer(text);
  return text;
}
/** one query; when it fails, the box in four, ONE query at a time (Overpass' usage rules: no parallel requests) */
async function fetchAll() {
  try { return await overpass(BOX); }
  catch (e) {
    console.error(String(e.message).slice(0, 200), '→ the box in four');
    const [s, w, n, e2] = BOX, mlat = (s + n) / 2, mlon = (w + e2) / 2;
    let all = '';
    for (const b of [[s, w, mlat, mlon], [s, mlon, mlat, e2], [mlat, w, n, mlon], [mlat, mlon, n, e2]]) {
      all += await overpass(b) + '\n';
      await new Promise((r) => setTimeout(r, 5000));
    }
    return all;
  }
}

async function main() {
  const i = process.argv.indexOf('--raw');
  const csv = i > 0 ? readFileSync(process.argv[i + 1], 'utf8') : await fetchAll();
  checkAnswer(csv);
  const names = namesOf(csv);
  guard(names.length, namesNow(OUT), process.argv.includes('--shorter-ok'));
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
  const from = i > 0 ? 'a saved Overpass answer' : 'the Overpass API';
  for (const n of names) if (/[`$\\]/.test(n)) throw new Error(`unexpected character in ${n}`);
  const head = [
    '// Les noms de rues de la région (Montréal, Laval, Longueuil, Rive-Sud, Rive-Nord, Vaudreuil, Saint-Jean; latitude 45.0 à 46.0,',
    '// longitude −74.6 à −72.8): la troisième couche de la confidentialité de Muse (contrat §12, errata 13, scrub.ts `setRegionStreets`).',
    "// © les contributeurs d'OpenStreetMap — données sous licence ODbL 1.0 (https://www.openstreetmap.org/copyright).",
    `// Built ${day} by ops/generateurs/rues/build.mjs from ${from} (${names.length} names): never edit by hand, run the`,
    '// script again. One name a line, folded: lower case, no accent, no street type, no « de / du / des / d\' / de la », no direction,',
    '// « st / ste » = « saint / sainte », a dash = a space; « de X » / « du X » of one word also glued (« delorimier »).'
  ];
  writeFileSync(OUT, `${head.join('\n')}\nexport const REGION_STREETS = \`\n${names.join('\n')}\n\`;\n`);
  console.log(`${names.length} names → ${OUT}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { await main(); } catch (e) { console.error(String(e?.message ?? e)); process.exit(1); }
}
