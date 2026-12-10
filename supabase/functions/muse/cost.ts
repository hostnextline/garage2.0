// What Muse costs (contract §13): Meta's `usage` of each round (real shape, fixtures/README.md fact 6: on the last chunk,
// `prompt_tokens_details.cached_tokens`, `completion_tokens_details.reasoning_tokens`) turned into micro-dollars, added up
// per question, and the month's ceiling. Owner: E1. No import: the app's unit tests read this file.

/** Meta's `usage` as it comes (Chat Completions) */
export interface MetaUsage {
  prompt_tokens?: number; completion_tokens?: number; total_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number } | null;
  completion_tokens_details?: { reasoning_tokens?: number } | null;
}
/** a question's tokens: `in` = the prompt (cached included), `out` = the completion (reasoning included) */
export interface Tokens { in: number; cached: number; out: number; reasoning: number }

/** Meta's prices of 2026-12-10, US $ per million tokens; reasoning is billed as output */
export const PRICES = { input: 1.25, cached: 0.15, output: 4.25 } as const;
/** one question, one draft, one pilot run (§13), in micro-dollars */
export const CEILING_MICROS = { question: 500_000, draft: 100_000, pilot: 100_000 } as const;
/** the owner is warned from this share of the month's budget */
export const WARN_SHARE = 0.8;

const n = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.round(x) : 0);

export const NO_TOKENS: Tokens = { in: 0, cached: 0, out: 0, reasoning: 0 };

/** a round's tokens from Meta's usage (none → zeros: a cut stream that never sent its usage costs what we can know) */
export function tokensOf(u: MetaUsage | null | undefined): Tokens {
  if (!u) return NO_TOKENS;
  const inTok = n(u.prompt_tokens);
  return { in: inTok, cached: Math.min(n(u.prompt_tokens_details?.cached_tokens), inTok), out: n(u.completion_tokens), reasoning: n(u.completion_tokens_details?.reasoning_tokens) };
}

export function addTokens(a: Tokens, b: Tokens): Tokens {
  return { in: a.in + b.in, cached: a.cached + b.cached, out: a.out + b.out, reasoning: a.reasoning + b.reasoning };
}

/** (prompt − cached) × 1.25 + cached × 0.15 + completion × 4.25 US $ per million tokens = that many micro-dollars per
    token; rounded up to the micro-dollar */
export function costMicros(t: Tokens): number {
  return Math.ceil((t.in - t.cached) * PRICES.input + t.cached * PRICES.cached + t.out * PRICES.output);
}

/** micro-dollars → US $ (4 decimals: a question is a few cents) */
export const usdOf = (micros: number): number => Math.round(micros / 100) / 10_000;

/** the first instant of the month in Montréal (ISO, UTC), the month's spend counts from it */
export function monthStart(now: Date = new Date()): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit' })
    .formatToParts(now).map((p) => [p.type, p.value]));
  const y = Number(parts.year), m = Number(parts.month);
  // midnight of the 1st in Montréal = 05:00 or 04:00 UTC: the offset of that very instant
  const guess = Date.UTC(y, m - 1, 1, 5);
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hourCycle: 'h23', hour: '2-digit' }).format(new Date(guess));
  return new Date(guess - Number(local) * 3_600_000).toISOString();
}

/** the month (`YYYY-MM`) in Montréal */
export function monthOf(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit' }).format(now).slice(0, 7);
}

/** where the month stands against the budget: `over` refuses every question (`muse_budget`), `warn` tells the owner */
export function budgetState(spentMicros: number, budgetUsd: number): 'ok' | 'warn' | 'over' {
  const cap = Math.max(0, budgetUsd) * 1_000_000;
  if (spentMicros >= cap) return 'over';
  return spentMicros >= cap * WARN_SHARE ? 'warn' : 'ok';
}

/** one row of the month (a question, a draft, a pilot run) */
export interface SpendRow { staff_id: string; actor: string; cost_micros: number | null }
/** the month's spend: in all, per person (the questions), the drafts, the pilot (§5.1 `usage`) */
export function spendOf(rows: readonly SpendRow[]): { all: number; drafts: number; pilot: number; byPerson: Record<string, number> } {
  const out = { all: 0, drafts: 0, pilot: 0, byPerson: {} as Record<string, number> };
  for (const r of rows) {
    const c = n(r.cost_micros);
    out.all += c;
    if (r.actor === 'draft') out.drafts += c;
    else if (r.actor === 'pilot') out.pilot += c;
    else out.byPerson[r.staff_id] = (out.byPerson[r.staff_id] || 0) + c;
  }
  return out;
}
