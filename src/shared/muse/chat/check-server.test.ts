// @vitest-environment node
/* The pilot's second read (errata 15, supabase/functions/muse/pilot/check.ts): its request (no tools, « low », a small
   ceiling, its own cache key, the words and the customer's last text scrubbed), its answer read strictly, and every way it
   says no (not ok, a fault, 8 s, words that are not its JSON). Deno code (its imports end in .ts): loaded by a name the type
   checker does not follow, typed here. */
import { describe, it, expect, vi, afterEach } from 'vitest';

type Why = 'ok' | 'no' | 'error' | 'timeout' | 'unreadable' | 'none';
interface CheckModule {
  CHECK_MS: number; CHECK_MAX_TOKENS: number; CHECK_CACHE_KEY: string; CHECK_RULES: string;
  checkMessage(x: { words: string; inbound: string; prices: string[]; offers: string[] }): string;
  readVerdict(text: string): { ok: boolean; reasons: string[] } | null;
  secondRead(x: { words: string; inbound: string; prices: string[]; offers: string[] }, o: { safety: string; deadline: number; cfg?: { base: string; key: string; model: string } }):
    Promise<{ ok: boolean; why: Why; reasons: string[]; cost: number }>;
}
const C = (await import(/* @vite-ignore */ ['..', '..', '..', '..', 'supabase', 'functions', 'muse', 'pilot', 'check.ts'].join('/'))) as CheckModule;
const cfg = { base: 'https://meta.test/v1', key: 'mk', model: 'muse-spark-1.3' };
const input = { words: 'Bonjour, la vidange est 79,99 $ + taxes.', inbound: 'Combien? je suis au 4500 de lorimier, 514 555-1234', prices: ['Vidange : 79,99 $ + taxes'], offers: ['jeudi 17 déc., entre 13 h et 17 h'] };
const answer = (content: string, finish = 'stop') => new Response(JSON.stringify({ choices: [{ message: { content, refusal: null, role: 'assistant' }, finish_reason: finish }],
  usage: { prompt_tokens: 400, completion_tokens: 230, completion_tokens_details: { reasoning_tokens: 220 }, prompt_tokens_details: { cached_tokens: 0 } } }), { status: 200 });

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('the second read (errata 15)', () => {
  it('asks Meta once, apart: no tools, « low », a small ceiling, its cache key, the customer’s words scrubbed', async () => {
    const fetch = vi.fn(async () => answer('{"ok": true, "reasons": []}'));
    vi.stubGlobal('fetch', fetch);
    const r = await C.secondRead(input, { safety: 's'.repeat(32), deadline: Date.now() + 60_000, cfg });
    expect(r.ok).toBe(true);
    expect(r.why).toBe('ok');
    expect(r.cost).toBeGreaterThan(0);
    const body = JSON.parse((fetch.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect([body.tools, body.reasoning_effort, body.max_completion_tokens, body.stream, body.prompt_cache_key, body.store]).toEqual([undefined, 'low', C.CHECK_MAX_TOKENS, false, C.CHECK_CACHE_KEY, false]);
    expect(C.CHECK_MAX_TOKENS).toBeLessThanOrEqual(1500);
    expect(body.messages[0]).toEqual({ role: 'developer', content: C.CHECK_RULES });
    const said = body.messages[1].content as string;
    expect(said).toContain('Texto à relire : « Bonjour, la vidange est 79,99 $ + taxes. »');
    expect(said).toContain('Liste de prix : Vidange : 79,99 $ + taxes.');
    expect(said).toContain('Moments offerts : jeudi 17 déc., entre 13 h et 17 h.');
    expect(said).not.toMatch(/lorimier|514|555/i);
  });
  it('its answer is read strictly: exactly {"ok": boolean, "reasons": [words]}', () => {
    expect(C.readVerdict('{"ok":true,"reasons":[]}')).toEqual({ ok: true, reasons: [] });
    expect(C.readVerdict(' {"ok": false, "reasons": ["un prix pas dans la liste"]} ')).toEqual({ ok: false, reasons: ['un prix pas dans la liste'] });
    for (const t of ['', 'ok', 'Oui, ça peut partir.', '```json\n{"ok":true,"reasons":[]}\n```', '{"ok":"true","reasons":[]}', '{"ok":true}', '{"ok":true,"reasons":"aucune"}', '[true]', 'null']) {
      expect(C.readVerdict(t), t).toBeNull();
    }
  });
  it('every way of not saying « ok » is a no: not ok, words that are not its JSON, a cut answer, a fault of Meta, no time left', async () => {
    const run = async (res: () => Promise<Response>, deadline = Date.now() + 60_000) => {
      vi.stubGlobal('fetch', vi.fn(res));
      return C.secondRead(input, { safety: 's'.repeat(32), deadline, cfg });
    };
    expect(await run(async () => answer('{"ok": false, "reasons": ["un rabais"]}'))).toMatchObject({ ok: false, why: 'no', reasons: ['un rabais'] });
    expect(await run(async () => answer('Je pense que oui.'))).toMatchObject({ ok: false, why: 'unreadable' });
    expect(await run(async () => answer('{"ok": true, "rea', 'length'))).toMatchObject({ ok: false, why: 'unreadable' });
    expect(await run(async () => new Response('{}', { status: 401 }))).toMatchObject({ ok: false, why: 'error' });
    expect(await run(async () => new Response('{}', { status: 400 }))).toMatchObject({ ok: false, why: 'error' });
    expect(await run(async () => answer('{"ok":true,"reasons":[]}'), Date.now() + 500)).toMatchObject({ ok: false, why: 'none' });
  });
  it('more than its 8 s: a no (« timeout »)', async () => {
    expect(C.CHECK_MS).toBe(8_000);
    vi.stubGlobal('fetch', vi.fn((_u: string, init: { signal: AbortSignal }) => new Promise((_r, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' })));
    })));
    const t0 = Date.now();
    const r = await C.secondRead(input, { safety: 's'.repeat(32), deadline: Date.now() + 1_500, cfg });
    expect(r).toMatchObject({ ok: false, why: 'timeout' });
    expect(Date.now() - t0).toBeLessThan(3_000);
  });
});
