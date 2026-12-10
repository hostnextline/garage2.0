// Muse's eval (contract §7.0, §15.5, §18 point 9): asks Meta each question of tests/fixtures/muse-eval.json with the SAME
// rules (prompt.ts), packs (packs.ts) and tool descriptions (every owner's tools, through loop.ts `catalog()`) as the
// function `muse`, as Hassan (owner and admin), and scores which tools Meta chooses. Nothing runs on the garage: a tool
// Meta calls is never run (only `more_tools` is followed, one round). Poor tool choice → adjust the packs or the tools'
// descriptions, not the contract.
//
//   MUSE_BASE=https://api.meta.ai/v1 MUSE_KEY=… node tests/tools/muse-eval.mjs [--dry] [--only=<number | words>]
//   --dry: no request at all: which packs each question gets, and whether its expected tools are offered.
//
// The tools are Deno code (their `npm:` packages): under Node this script runs itself again with Deno (DENO=<path to
// deno>, else `deno` on the PATH, else the Mac test stack's own under HIS_STACK). The key is read from the environment
// only and never printed. Owner: E1.
const isDeno = typeof globalThis.Deno !== 'undefined';

if (!isDeno) {
  const { spawnSync } = await import('node:child_process');
  const { existsSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const stack = process.env.HIS_STACK ? `${process.env.HIS_STACK}/tools/npm/node_modules/@deno/darwin-arm64/deno` : '';
  const deno = process.env.DENO || (stack && existsSync(stack) ? stack : 'deno');
  const env = { ...process.env, ...(stack && !process.env.DENO_DIR ? { DENO_DIR: `${process.env.HIS_STACK}/tools/deno-dir` } : {}), DENO_NO_UPDATE_CHECK: '1' };
  const r = spawnSync(deno, ['run', '--quiet', '--allow-net', '--allow-env', '--allow-read', fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: 'inherit', env });
  if (r.error) { console.error(`Deno is needed to read the tools (${r.error.message}): set DENO=<path to deno>.`); process.exit(2); }
  process.exit(r.status ?? 1);
}

const here = (p) => new URL(p, import.meta.url);
const argv = Deno.args;
const dry = argv.includes('--dry');
const only = argv.find((a) => a.startsWith('--only='))?.slice(7) ?? null;
const base = (Deno.env.get('MUSE_BASE') || '').replace(/\/+$/, '');
const key = Deno.env.get('MUSE_KEY') || '';
if (!dry && (!base || !key)) { console.error('MUSE_BASE and MUSE_KEY are needed (or --dry).'); Deno.exit(2); }

const { catalog } = await import(here('../../supabase/functions/muse/loop.ts').href);
const { choosePacks, toolNames, withPack, isPack, PACK_TOOLS } = await import(here('../../supabase/functions/muse/packs.ts').href);
const { RULES, contextMessage } = await import(here('../../supabase/functions/muse/prompt.ts').href);
const { requestBody, readAnswer, museModel, safetyId } = await import(here('../../supabase/functions/muse/meta.ts').href);
const { tokensOf, addTokens, costMicros, usdOf, NO_TOKENS } = await import(here('../../supabase/functions/muse/cost.ts').href);

const set = JSON.parse(await Deno.readTextFile(here('../fixtures/muse-eval.json')));
const tools = new Map(catalog().map((t) => [t.name, t]));
const model = museModel();
const safety = await safetyId('muse-eval', 'muse-eval');
const hassan = { name: 'Hassan Jeha', short: 'Hassan', roles: ['owner'], owner: true, admin: true };

/** the tools offered for a round, as Meta reads them */
const offer = (names) => names.map((n) => { const t = tools.get(n); return { type: 'function', function: { name: t.name, description: t.description, parameters: t.params } }; });

/** one request to Meta (not streamed: the choice of tools is the same) */
async function ask(messages, names) {
  const r = await fetch(`${base}/chat/completions`, {
    method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(requestBody(model, { messages, tools: offer(names), effort: 'medium', cacheKey: 'his-muse-v2', safety, stream: false }))
  });
  if (!r.ok) throw new Error(`Meta answered ${r.status}`);
  return readAnswer(await r.json());
}

const picked = set.questions.map((x, i) => ({ ...x, n: i + 1 }))
  .filter((x) => !only || (/^\d+$/.test(only) ? String(x.n) === only : x.q.toLowerCase().includes(only.toLowerCase())));
let tokens = NO_TOKENS, right = 0, offeredOk = 0;
const missing = new Set();
console.log(`Muse eval: ${picked.length} questions, ${tools.size} tools known, model ${model}${dry ? ' (dry: no request)' : ''}\n`);
for (const x of picked) {
  let packs = choosePacks(x.where?.path, x.q, true);
  let names = toolNames(packs, (n) => tools.has(n));
  for (const e of x.expect) if (!tools.has(e)) missing.add(e);
  // the packs' quality: would the expected tool be in the list (every tool of §7 counted, built or not)
  const offered = x.expect.some((e) => toolNames(packs, () => true).includes(e)) || !!x.none;
  if (offered) offeredOk++;
  const called = [];
  let note = '';
  if (!dry) {
    const screen = x.where ? `${x.where.path}${x.where.job_id ? ` (job_id ${x.where.job_id})` : ''}` : null;
    const messages = [
      { role: 'developer', content: RULES },
      { role: 'developer', content: contextMessage({ ...hassan, lang: x.lang === 'en' ? 'en' : 'fr' }, new Date(), screen) },
      { role: 'user', content: x.q }
    ];
    try {
      for (let round = 0; round < 2; round++) {
        const out = await ask(messages, names);
        tokens = addTokens(tokens, tokensOf(out.usage));
        if (!out.calls.length) break;
        called.push(...out.calls.map((c) => c.name));
        const more = out.calls.find((c) => c.name === 'more_tools');
        if (!more || round > 0) break;
        let pack = null;
        try { pack = JSON.parse(more.arguments || '{}').pack; } catch { /* bad arguments: nothing added */ }
        if (isPack(pack)) { packs = withPack(packs, pack); names = toolNames(packs, (n) => tools.has(n)); }
        messages.push({ role: 'assistant', content: out.text || null, tool_calls: out.calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.arguments } })) });
        for (const c of out.calls) {
          messages.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(c === more && isPack(pack)
            ? { ok: true, added: PACK_TOOLS[pack].filter((n) => names.includes(n)) }
            : { ok: false, code: 'eval', error: 'Not run in the eval: choose the next tool.' }) });
        }
      }
    } catch (e) { note = ` (${e.message})`; }
  }
  const real = called.filter((n) => n !== 'more_tools');
  const ok = dry ? offered : x.none ? real.every((n) => x.expect.includes(n)) : real.some((n) => x.expect.includes(n));
  if (ok) right++;
  console.log(`${ok ? '✓' : '✗'} ${String(x.n).padStart(2)}. ${x.q.slice(0, 70).padEnd(70)}  packs: ${packs.join(',') || '—'}`
    + `${dry ? `  offered: ${offered ? 'yes' : 'NO'}` : `  called: ${called.join(', ') || '(none)'}`}  want: ${x.none ? '(none) or ' : ''}${x.expect.join(' | ')}${note}`);
}
const pct = (a, b) => `${b ? Math.round((100 * a) / b) : 0} %`;
console.log(`\nexpected tool in the packs offered: ${offeredOk}/${picked.length} (${pct(offeredOk, picked.length)})`);
if (!dry) console.log(`right tool chosen: ${right}/${picked.length} (${pct(right, picked.length)}) — tokens in ${tokens.in}, out ${tokens.out}, ≈ ${usdOf(costMicros(tokens))} $ US`);
if (missing.size) console.log(`not built yet (expected but unknown): ${[...missing].sort().join(', ')}`);
console.log(`SCORE ${dry ? pct(offeredOk, picked.length) : pct(right, picked.length)}`);
