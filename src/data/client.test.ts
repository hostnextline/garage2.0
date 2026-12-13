import { describe, it, expect, afterEach } from 'vitest';
import { guardedFetch, expectAccount, ask } from './client';
import { jwt } from './testkit';
import { SUPABASE_URL, SUPABASE_KEY } from '../lib/config';
import { NO_SESSION, OTHER_ACCOUNT } from '../lib/errors';

const REST = `${SUPABASE_URL}/rest/v1/jobs?select=*`;
let sent: string[] = [];
const ok = async (input: RequestInfo | URL) => { sent.push(String(input)); return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }); };

afterEach(() => { sent = []; expectAccount(null); });

describe('the door every request goes through (core-data-09)', () => {
  it('a database request with the public key in place of a session never leaves', async () => {
    (globalThis as { fetch: unknown }).fetch = ok;
    const r = await guardedFetch(REST, { headers: { Authorization: `Bearer ${SUPABASE_KEY}` } });
    expect(r.status).toBe(401);
    expect((await r.json()).code).toBe(NO_SESSION);
    expect(sent).toEqual([]);
  });
  it('another account\'s session never sends this account\'s changes', async () => {
    (globalThis as { fetch: unknown }).fetch = ok;
    expectAccount('00000000-0000-4000-8000-00000000000a');
    const r = await guardedFetch(REST, { headers: { Authorization: `Bearer ${jwt('00000000-0000-4000-8000-00000000000b')}` } });
    expect((await r.json()).code).toBe(OTHER_ACCOUNT);
    expect(sent).toEqual([]);
  });
  it('the right session goes through; server functions and the demo are not concerned', async () => {
    (globalThis as { fetch: unknown }).fetch = ok;
    expectAccount('00000000-0000-4000-8000-00000000000a');
    expect((await guardedFetch(REST, { headers: { Authorization: `Bearer ${jwt('00000000-0000-4000-8000-00000000000a')}` } })).status).toBe(200);
    expect((await guardedFetch(`${SUPABASE_URL}/functions/v1/team`, { headers: { Authorization: `Bearer ${SUPABASE_KEY}` } })).status).toBe(200);
    expectAccount('demo-x', false);
    expect((await guardedFetch(REST, { headers: { Authorization: `Bearer ${SUPABASE_KEY}` } })).status).toBe(200);
    expect(sent.length).toBe(3);
  });
});

describe('a time limit that really cancels the request (core-data-26)', () => {
  it('the request is aborted and the error says « try again »', async () => {
    let signal: AbortSignal | undefined;
    const hanging = (s: AbortSignal) => { signal = s; return new Promise<{ data: unknown; error: unknown }>((res) => s.addEventListener('abort', () => res({ data: null, error: { message: 'AbortError: aborted', code: '' } }))); };
    await expect(ask(hanging, 30)).rejects.toMatchObject({ kind: 'network', sub: 'timeout' });
    expect(signal?.aborted).toBe(true);
  });
  it('an answer carries its HTTP status into the error\'s kind', async () => {
    await expect(ask(async () => ({ data: null, error: { message: 'Bad gateway' }, status: 502 }), 1000)).rejects.toMatchObject({ kind: 'network', sub: 'server', status: 502 });
    await expect(ask(async () => ({ data: null, error: { code: 'P0001', hint: 'past', message: 'Ce jour est passé.' }, status: 400 }), 1000)).rejects.toMatchObject({ kind: 'refusal', hint: 'past' });
  });
});

describe('ERRATA 105: a write PostgreSQL stopped is sent again by itself', () => {
  const stopped = (code: string) => ({ data: null, error: { code, message: code === '40P01' ? 'deadlock detected' : 'could not serialize access' }, status: 500 });
  it('a deadlock (40P01) or a conflict (40001) is sent again, after a short wait: the answer of the next try', async () => {
    for (const code of ['40P01', '40001']) {
      let n = 0;
      const t0 = Date.now();
      const data = await ask<string>(async () => (++n === 1 ? stopped(code) : { data: 'fait', error: null, status: 200 }), 1000);
      expect([data, n]).toEqual(['fait', 2]);
      expect(Date.now() - t0).toBeGreaterThanOrEqual(90);
    }
  });
  it('at most twice: the third time stopped, the usual « try again » (network, server), nothing more sent', async () => {
    let n = 0;
    await expect(ask(async () => { n++; return stopped('40P01'); }, 1000)).rejects.toMatchObject({ kind: 'network', sub: 'server', code: '40P01' });
    expect(n).toBe(3);
  });
  it('anything else is never sent again here: a refusal, a server down, a time limit, a request cancelled', async () => {
    let n = 0;
    await expect(ask(async () => { n++; return { data: null, error: { code: 'P0001', hint: 'changed', message: 'Déplacé.' }, status: 400 }; }, 1000)).rejects.toMatchObject({ kind: 'refusal', hint: 'changed' });
    await expect(ask(async () => { n++; return { data: null, error: { message: 'Bad gateway' }, status: 502 }; }, 1000)).rejects.toMatchObject({ status: 502 });
    expect(n).toBe(2);
    const outer = new AbortController();
    let m = 0;
    await expect(ask(async () => { m++; outer.abort('stop'); return stopped('40P01'); }, 1000, outer.signal)).rejects.toMatchObject({ kind: 'network' });
    expect(m).toBe(1);
  });
});
