// « Santé » of the garage's machinery, read only, for the admin alone (contract §22.3): the backups (the nightly one
// told apart from a manual one), the scheduled jobs, the daily reconciliation, the migrations, the versions of the
// functions and of the app, and Muse's own health. The four SQL readers check `muse_is_admin()` themselves (§14.1); the
// tool is offered only to the admin (§22.1). Server-function errors are not in the database: Muse says where they are.
// Owner: E2.
import type { Ctx, Tool, ToolResult } from '../registry.ts';
import type { MuseLang } from '../../events.ts';
import { adminDb } from '../../../_shared/db.ts';
import { env } from '../../../_shared/http.ts';
import { baseOf } from '../../../_shared/links.ts';
import { badArgs, dayStartIso, monthOf, today } from '../read/common.ts';

export const PARTS = ['backups', 'cron', 'recon', 'migrations', 'versions', 'muse'] as const;
export type HealthPart = (typeof PARTS)[number];

/** one row of `ops_backup_runs` as `muse_health_backups()` answers it (§14.1: the last 14, newest first) */
export interface BackupRun { at: string; ok: boolean; tables?: number; rows?: number; commit?: string | null; source: string | null }

/** a nightly run is good for this long (the reconciliation's own rule: the last good backup younger than 26 hours) */
const NIGHTLY_MS = 26 * 3600 * 1000;
const TZ = 'America/Toronto';

/** « 10 déc. » / “Dec 10” (+ the year when it is not this one), Montréal time */
function dayWords(at: Date, lang: MuseLang, now: Date): string {
  const year = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric' });
  const o: Intl.DateTimeFormatOptions = { timeZone: TZ, day: 'numeric', month: 'short', ...(year.format(at) !== year.format(now) ? { year: 'numeric' } : {}) };
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-CA' : 'fr-CA', o).format(at);
}
/** the hour of the day, Montréal: « 3 h » / “3 a.m.”; with the minutes: « 14 h 05 » / “2:05 p.m.” */
function hourWords(at: Date, lang: MuseLang, minutes: boolean): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(at);
  const h = Number(p.find((x) => x.type === 'hour')?.value ?? 0) % 24, m = Number(p.find((x) => x.type === 'minute')?.value ?? 0);
  if (lang === 'en') {
    const h12 = h % 12 === 0 ? 12 : h % 12, ap = h < 12 ? 'a.m.' : 'p.m.';
    return minutes ? `${h12}:${String(m).padStart(2, '0')} ${ap}` : `${h12} ${ap}`;
  }
  return minutes ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

/** a sentence's end: its period, once (« 9 déc. » already ends with one) */
const stop = (s: string) => (s.endsWith('.') ? s : `${s}.`);

const W = {
  fr: {
    nightly: (d: string, h: string) => `Sauvegarde de nuit (automatique) : ${d} (${h})`,
    nightlyLate: (d: string) => stop(`La sauvegarde de nuit (automatique) n’a pas roulé depuis ${d}`),
    nightlyNever: 'La sauvegarde de nuit (automatique) n’a jamais roulé.',
    manual: (d: string) => `Dernière sauvegarde à la main : ${d}`,
    unknownSource: ' (origine non notée)',
    manualNone: 'Aucune sauvegarde à la main.',
    failed: (d: string) => `Une sauvegarde a échoué : ${d}.`,
    at: (d: string, h: string) => `${d} à ${h}`
  },
  en: {
    nightly: (d: string, h: string) => `Nightly backup (automatic): ${d} (${h})`,
    nightlyLate: (d: string) => stop(`The nightly backup (automatic) has not run since ${d}`),
    nightlyNever: 'The nightly backup (automatic) has never run.',
    manual: (d: string) => `Last backup run by hand: ${d}`,
    unknownSource: ' (origin not recorded)',
    manualNone: 'No backup run by hand.',
    failed: (d: string) => `A backup failed: ${d}.`,
    at: (d: string, h: string) => `${d} at ${h}`
  }
} as const;

/** §22.3 « backups »: two lines, never mixed. The nightly line reads only the good runs of the schedule (`source =
    'schedule'`); the manual line any other good run (`source` null = before Part 31: « origine non notée », never counted
    as nightly). Nightly OK = a good `schedule` run younger than 26 h. A failed run newer than the last good one is said. */
export function backupWords(runs: BackupRun[], now: Date, lang: MuseLang): { ok: boolean; nightly: string; manual: string; failed: string | null } {
  const w = W[lang];
  const at = (r: BackupRun) => new Date(r.at);
  const newest = (list: BackupRun[]) => list.reduce<BackupRun | null>((a, r) => (!a || at(r) > at(a) ? r : a), null);
  const nightly = newest(runs.filter((r) => r.ok && r.source === 'schedule'));
  const manual = newest(runs.filter((r) => r.ok && r.source !== 'schedule'));
  const lastGood = newest(runs.filter((r) => r.ok));
  const fail = newest(runs.filter((r) => !r.ok && (!lastGood || at(r) > at(lastGood))));
  const ok = !!nightly && now.getTime() - at(nightly).getTime() < NIGHTLY_MS;
  const nightlyLine = !nightly ? w.nightlyNever
    : ok ? w.nightly(dayWords(at(nightly), lang, now), hourWords(at(nightly), lang, false))
    : w.nightlyLate(dayWords(at(nightly), lang, now));
  const manualLine = manual
    ? w.manual(w.at(dayWords(at(manual), lang, now), hourWords(at(manual), lang, true))) + (manual.source == null ? w.unknownSource : '')
    : w.manualNone;
  return { ok, nightly: nightlyLine, manual: manualLine, failed: fail ? w.failed(w.at(dayWords(at(fail), lang, now), hourWords(at(fail), lang, true))) : null };
}

/** the server functions after Part 31 (13: `hermes` gone, `muse` in) — their `?version` */
export const FUNCTIONS = ['backup', 'book', 'client', 'conversation', 'drive', 'enroute', 'muse', 'notify', 'recon', 'ring', 'stripe', 'team', 'vin'] as const;

async function fetchJson(url: string, ms: number): Promise<Record<string, unknown> | null> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { accept: 'application/json' } });
    if (!r.ok) { await r.body?.cancel(); return null; }
    const j = await r.json();
    return j && typeof j === 'object' ? (j as Record<string, unknown>) : null;
  } catch { return null; }
}

/** a commit as said to Meta: its 8 first characters (a 40-character hash would read as a secret token to the scrub) */
export const shortCommit = (c: unknown): string | null => (typeof c === 'string' && c ? c.slice(0, 8) : null);

/** each function's commit (3 s each, all at once) and the app's version and build time, at the app's own address */
async function versions(base: string): Promise<Record<string, unknown>> {
  const fn = env('SUPABASE_URL').replace(/\/+$/, '');
  const fns = await Promise.all(FUNCTIONS.map(async (name) => {
    const j = await fetchJson(`${fn}/functions/v1/${name}?version`, 3000);
    return { name, commit: shortCommit(j?.commit), answered: !!j };
  }));
  const app = await fetchJson(`${baseOf(base)}version.json`, 3000);
  return {
    functions: fns,
    app: app ? { version: app.version ?? null, built_at: app.built_at ?? null } : { answered: false }
  };
}

/** Muse's own health (its table, adminDb): errors by code over 7 days, the month's spend, the pilot's outcomes */
async function museHealth(): Promise<Record<string, unknown>> {
  const db = adminDb();
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const month = dayStartIso(monthOf(today()));
  const [errs, spent, pilot] = await Promise.all([
    db.from('muse_questions').select('error').gte('created_at', since).not('error', 'is', null).limit(5000),
    db.from('muse_questions').select('actor, cost_micros').gte('created_at', month).limit(50000),
    db.from('muse_questions').select('outcome').eq('actor', 'pilot').gte('created_at', since).limit(5000)
  ]);
  for (const r of [errs, spent, pilot]) if (r.error) throw r.error;
  const count = (rows: Record<string, unknown>[], k: string) =>
    rows.reduce<Record<string, number>>((m, r) => { const v = String(r[k] ?? '—'); m[v] = (m[v] || 0) + 1; return m; }, {});
  const usd = (rows: { cost_micros?: number }[]) => Math.round(rows.reduce((n, r) => n + (Number(r.cost_micros) || 0), 0) / 10000) / 100;
  const rows = (spent.data || []) as { actor: string; cost_micros: number }[];
  return {
    errors_7_days: count(errs.data || [], 'error'),
    month_usd: usd(rows),
    month_usd_by_actor: { person: usd(rows.filter((r) => r.actor === 'person')), draft: usd(rows.filter((r) => r.actor === 'draft')), pilot: usd(rows.filter((r) => r.actor === 'pilot')) },
    pilot_outcomes_7_days: count(pilot.data || [], 'outcome')
  };
}

/** the migrations live: their day and name, newest first (a version `20261210000100` would read as a phone number to the
    scrub); `available: false` where the table is absent (the test stack) */
export function migrationsOf(d: Record<string, unknown>): Record<string, unknown> {
  if (d.available !== true) return { available: false };
  const list = (Array.isArray(d.migrations) ? d.migrations : []) as { version?: string; name?: string | null }[];
  return {
    available: true,
    migrations: list.map((m, i) => {
      const v = String(m.version ?? '');
      return { order: list.length - i, day: /^\d{8}/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : null, name: m.name ?? null };
    })
  };
}

/** a SQL reader of §14.1, as the person (it refuses anyone but the admin itself) */
async function sql(ctx: Ctx, fn: string): Promise<Record<string, unknown>> {
  const { data, error } = await ctx.me.db.rpc(fn);
  if (error) throw error;
  return (data ?? {}) as Record<string, unknown>;
}

const LOGS: Record<MuseLang, string> = {
  fr: 'Les erreurs des fonctions sont dans Supabase → Edge Functions → Logs ; je ne les vois pas.',
  en: 'The functions’ errors are in Supabase → Edge Functions → Logs; I cannot see them.'
};

/** `health {part}` */
export async function health(ctx: Ctx, args: Record<string, unknown>): Promise<ToolResult> {
  const part = PARTS.find((p) => p === args.part);
  if (!part) return badArgs(`part: ${PARTS.join(', ')}`);
  const out: Record<string, unknown> = { ok: true, part, function_errors: LOGS[ctx.lang] };
  if (part === 'backups') {
    const d = await sql(ctx, 'muse_health_backups');
    const runs = (Array.isArray(d.runs) ? d.runs : []) as BackupRun[];
    out.words = backupWords(runs, new Date(), ctx.lang);
    out.runs = runs.map((r) => ({ at: r.at, ok: r.ok, tables: r.tables ?? null, rows: r.rows ?? null, source: r.source ?? null }));
  } else if (part === 'cron') out.cron = await sql(ctx, 'muse_health_cron');
  else if (part === 'recon') out.recon = await sql(ctx, 'muse_health_recon');
  else if (part === 'migrations') out.migrations = migrationsOf(await sql(ctx, 'muse_health_migrations'));
  else if (part === 'versions') out.versions = await versions(ctx.base);
  else out.muse = await museHealth();
  return { model: out };
}

export const TOOLS: Tool[] = [{
  name: 'health', pack: ['admin'],
  description: 'Read-only health of the garage\'s machinery (the admin only): backups (nightly vs by hand), cron jobs, the daily reconciliation, migrations, versions of the functions and the app, Muse\'s own errors and spend.',
  params: { type: 'object', properties: { part: { type: 'string', enum: [...PARTS] } }, required: ['part'] },
  offered: () => true,
  run: health,
  status: (_a, lang) => (lang === 'en' ? 'Checking the machinery…' : 'Je vérifie la machinerie…')
}];
