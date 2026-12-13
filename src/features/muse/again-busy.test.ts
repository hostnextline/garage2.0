// @vitest-environment node
// ERRATA 107 (round 18, verify18's LOW): Muse's day-order / « moves » card asks day_order_preview again when the preview
// gave up on a stop's row another write held (55P03, its 500 ms lock_timeout), as the app's « Réorganiser » does
// (src/data/dayOrder.ts isLockBusy). A preview writes nothing, so asking again is always safe.
import { describe, it, expect } from 'vitest';
import { againWhenStopped, stoppedByDb, lockBusy } from '../../../supabase/functions/muse/again';
import src from '../../../supabase/functions/muse/tools/act/move.ts?raw';

const busy = { code: '55P03', message: 'canceling statement due to lock timeout' };

describe('ERRATA 107: a preview that gave up on a lock is asked again', () => {
  it('55P03 is « busy », and it is not « stopped » (a write step is not resent for it)', () => {
    expect(lockBusy(busy)).toBe(true);
    expect([lockBusy({ code: '40P01' }), lockBusy({ code: 'P0001' }), lockBusy(null)]).toEqual([false, false, false]);
    expect(stoppedByDb(busy)).toBe(false);
  });
  it('againWhenStopped with the busy rule asks again after a 55P03, at most twice more', async () => {
    let n = 0;
    expect(await againWhenStopped(async () => { if (++n === 1) throw busy; return 'ok'; }, () => 1, (e) => stoppedByDb(e) || lockBusy(e))).toBe('ok');
    expect(n).toBe(2);
    n = 0;
    await expect(againWhenStopped(async () => { n++; throw busy; }, () => 1, (e) => stoppedByDb(e) || lockBusy(e))).rejects.toMatchObject({ code: '55P03' });
    expect(n).toBe(3);
  });
  it('the default rule still lets a 55P03 through at once (write steps unchanged)', async () => {
    let n = 0;
    await expect(againWhenStopped(async () => { n++; throw busy; }, () => 1)).rejects.toMatchObject({ code: '55P03' });
    expect(n).toBe(1);
  });
  it('move.ts asks day_order_preview through againWhenStopped with the busy rule', () => {
    expect(src).toMatch(/againWhenStopped\(async \(\) => \{\s*const \{ data, error \} = await x\.me\.db\.rpc\('day_order_preview'/);
    expect(src).toMatch(/lockBusy\(e\)/);
  });
});
