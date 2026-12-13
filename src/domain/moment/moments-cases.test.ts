/* The moments offered (contract §7.5.4), on the cases Muse's server reads too (tests/fixtures/moments-cases.json; the
   server's side: src/shared/muse/act-server.test.ts). The app's own rules, as its pickers apply them to the planner's
   rows: a far moment is never offered (`offered`, `isFar`); one whose trips are not all measured is never « Meilleur »
   (`unmeasured`: the pickers' « i === 0 && !unmeasured », the day strip's best day) and comes after every measured one
   (the planner's order, suggest_core; here the app's `unmeasured` splits the rows the same way). Owner: E3. */
import { describe, it, expect } from 'vitest';
import { isFar, offered, unmeasured, type Moment } from './logic';
import cases from '../../../tests/fixtures/moments-cases.json';

type Row = Moment & { win_start?: number | null };
const keyOf = (m: Row): string => `${m.day}|${m.block}|${m.win_start ?? ''}`;

/** the app's rules on the planner's rows: never far, the measured first, at most n; « Meilleur » = the first, measured */
function appOffers(rows: Row[], n: number): { offered: string[]; best: string | null } {
  const fine = offered(rows, rows.length);
  const order = [...fine.filter((m) => !unmeasured(m)), ...fine.filter(unmeasured)].slice(0, n);
  return { offered: order.map(keyOf), best: order.length && !unmeasured(order[0]) ? keyOf(order[0]) : null };
}

describe('moments offered: the shared cases (tests/fixtures/moments-cases.json)', () => {
  it('the fixture holds the cases of §7.5.4', () => {
    expect(cases.cases.length).toBeGreaterThanOrEqual(8);
  });
  it.each(cases.cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const rows = c.rows as Row[];
    expect(appOffers(rows, c.n)).toEqual({ offered: c.offered, best: c.best });
    // the far rows the fixture leaves out are far by the app's own rule, and only those
    const want = c.offered as string[];
    const left = rows.filter((r) => !want.includes(keyOf(r)));
    for (const r of left) if (want.length < c.n) expect(isFar(r)).toBe(true);
  });
});
