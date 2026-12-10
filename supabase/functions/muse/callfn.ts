// Another server function of the garage called AS THE PERSON (contract §7.3, §7.5, §8.2.4): `notify` (a text, the day's
// texts, a text's words without sending them), `conversation` (a free text, a GoHighLevel contact), `drive` (« Vraies
// routes »: an address measured before the planner is asked), `vin` (a VIN decoded). The person's own token, so each
// function applies its own rules to them; a step's op goes in the body (`op`), so the same step sent twice is done once
// (_shared/once.ts, op_begin). The app's `callFn` (src/data/auth.ts) does the same from the phone. Owner: E3.
import { env, fail, withTimeout } from '../_shared/http.ts';

/** a function's answer: its JSON, `ok: false` with its `code` and `error` when it refused */
export type FnAnswer = Record<string, unknown> & { ok?: boolean; code?: string; error?: string };

/** the functions Muse calls as the person */
export type GarageFn = 'notify' | 'conversation' | 'drive' | 'vin';

/** calls `name` with the person's token; its refusal comes back as its answer (`ok: false`, `code`), never thrown; no
    answer in `ms` → `timeout` (thrown, as the app's own call says it) */
export async function callFn(jwt: string, name: GarageFn, body: Record<string, unknown>, ms = 35000): Promise<FnAnswer> {
  const url = `${env('SUPABASE_URL').replace(/\/+$/, '')}/functions/v1/${name}`;
  const ctl = new AbortController();
  const go = fetch(url, {
    method: 'POST', signal: ctl.signal,
    headers: { authorization: `Bearer ${jwt}`, apikey: env('SUPABASE_ANON_KEY'), 'content-type': 'application/json' },
    body: JSON.stringify(body)
  }).then(async (r) => {
    const text = await r.text();
    let data: FnAnswer;
    try { data = JSON.parse(text) as FnAnswer; } catch { data = {}; }
    if (!data || typeof data !== 'object' || Array.isArray(data)) data = {};
    // a refusal said as JSON keeps its code; a gateway or crash page without one is the server's problem
    if (!r.ok && typeof data.code !== 'string') fail('server', `La fonction ${name} n’a pas répondu correctement.`, 502);
    return data;
  });
  try { return await withTimeout(go, ms, name); }
  finally { ctl.abort(); }
}

/** a function's refusal as a step's outcome; its answer otherwise */
export function refusedBy(a: FnAnswer): { ok: false; code: string; error: string } | null {
  return a.ok === false && typeof a.code === 'string' ? { ok: false, code: a.code, error: String(a.error ?? a.code) } : null;
}
