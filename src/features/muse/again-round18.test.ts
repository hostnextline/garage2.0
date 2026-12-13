// @vitest-environment node
/* ERRATA 105 (round 18): Muse's server sends a write step PostgreSQL stopped again (supabase/functions/muse/again.ts,
   used by runSteps for every step of tools/act/*). Pure: read here as it runs in Deno. Owner: E3. */
import { describe, it, expect } from 'vitest';
import { againWhenStopped, stoppedByDb, AGAIN } from '../../../supabase/functions/muse/again';
import actions from '../../../supabase/functions/muse/actions.ts?raw';
import common from '../../../supabase/functions/muse/tools/act/common.ts?raw';

const stopped = (code: string) => Object.assign(new Error(code === '40P01' ? 'deadlock detected' : 'could not serialize access'), { code });

describe('ERRATA 105: a step PostgreSQL stopped runs again', () => {
  it('a deadlock (40P01) or a conflict (40001) is PostgreSQL stopping a write; a refusal, a missing row, a bug are not', () => {
    expect([stoppedByDb(stopped('40P01')), stoppedByDb(stopped('40001'))]).toEqual([true, true]);
    expect([stoppedByDb({ code: 'P0001', hint: 'changed' }), stoppedByDb({ code: '42501' }), stoppedByDb(new Error('x')), stoppedByDb(null)]).toEqual([false, false, false, false]);
  });
  it('stopped once: the step runs again and its answer is the step\'s', async () => {
    let n = 0;
    const waits: number[] = [];
    const r = await againWhenStopped(async () => { if (++n === 1) throw stopped('40P01'); return { ok: true }; }, (k) => { waits.push(k); return 1; });
    expect([r, n, waits]).toEqual([{ ok: true }, 2, [0]]);
  });
  it('at most twice more: stopped three times, the error goes on as before (the server\'s « Réessaie dans un instant »)', async () => {
    let n = 0;
    await expect(againWhenStopped(async () => { n++; throw stopped('40001'); }, () => 1)).rejects.toMatchObject({ code: '40001' });
    expect([AGAIN, n]).toEqual([2, 3]);
  });
  it('a refusal or any other error is never run again', async () => {
    let n = 0;
    await expect(againWhenStopped(async () => { n++; throw Object.assign(new Error('Déplacé'), { code: 'P0001', hint: 'changed' }); }, () => 1)).rejects.toMatchObject({ hint: 'changed' });
    expect(n).toBe(1);
  });
  it('the default wait is short and random (50 to 200 ms)', async () => {
    let n = 0;
    const t0 = Date.now();
    await againWhenStopped(async () => { if (++n === 1) throw stopped('40P01'); return 1; });
    const ms = Date.now() - t0;
    expect(ms).toBeGreaterThanOrEqual(45);
    expect(ms).toBeLessThan(400);
  });
  it('every step of a change goes through it (runSteps), and no step keeps a retry of its own', () => {
    expect(actions).toMatch(/r = await againWhenStopped\(\(\) => step\.run\(op\)\)/);
    expect(common).not.toMatch(/againOnDeadlock/);
  });
});
