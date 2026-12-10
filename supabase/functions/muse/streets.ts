// The streets of our own files (contract §12, the scrub's first layer, fix2 A): the street NAMES of the customers' and the
// jobs' addresses and of the trucks' starts, so « 4500 papineau » in a note or a text is an address as soon as anybody of
// ours lives on Papineau, whatever its case, its type or the word before it (scrub.ts `setKnownStreets`, `addressSpans`).
// Read with the server's key — the one read of the garage's rows that does not go through the person (a mechanic's
// question must be scrubbed of the streets he may not read too); only the street names are kept, in this function
// instance's memory (no number, no person, no row), and nothing of it leaves the server. Kept up to date at each question,
// draft and pilot run, right before anything is scrubbed for Meta and only once the asker is known and within the brakes
// (loop.ts `ask`, chat/draft.ts, pilot/run.ts: nobody unknown makes it read anything): the rows changed since the last read
// (`updated_at`), and all of them again every 6 hours. A read that fails leaves the names already known: the scrub's
// generic forms run anyway. Owner: E1.
import { adminDb } from '../_shared/db.ts';
import { addKnownStreets, knownStreets } from './scrub.ts';

type Table = 'customers' | 'jobs' | 'trucks';
/** where each table keeps an address */
const COLUMN: Record<Table, string> = { customers: 'address', jobs: 'address', trucks: 'start' };
const PAGE = 1000;
/** everything is read again this often (a row written with an old `updated_at`, a restore) */
const FULL_MS = 6 * 3600_000;

/** the latest `updated_at` read in each table (its text: Postgres' microseconds kept) */
const since: Record<Table, string | null> = { customers: null, jobs: null, trucks: null };
let fullAt = 0;
let running: Promise<void> | null = null;

const later = (a: string, b: string) => { const x = Date.parse(a), y = Date.parse(b); return x > y || (x === y && a > b); };
function addressOf(table: Table, row: Record<string, unknown>): string | null {
  const v = row[COLUMN[table]];
  if (table === 'trucks') return v && typeof v === 'object' ? String((v as { address?: unknown }).address ?? '') || null : null;
  return typeof v === 'string' ? v : null;
}

async function readTable(table: Table, from: string | null): Promise<void> {
  for (let off = 0; ; off += PAGE) {
    let q = adminDb().from(table).select(`${COLUMN[table]}, updated_at`).not(COLUMN[table], 'is', null).order('id').range(off, off + PAGE - 1);
    if (from) q = q.gte('updated_at', from);
    const { data, error } = await q;
    if (error) throw error;
    const rows = (data ?? []) as unknown as Record<string, unknown>[];
    addKnownStreets(rows.map((r) => addressOf(table, r)));
    for (const r of rows) {
      const u = typeof r.updated_at === 'string' ? r.updated_at : '';
      if (u && (!since[table] || later(u, since[table]!))) since[table] = u;
    }
    if (rows.length < PAGE) return;
  }
}

/** the street names of our files, up to date for this request; two requests at once share one read */
export function knowStreets(): Promise<void> {
  if (running) return running;
  const full = Date.now() - fullAt > FULL_MS;
  running = (async () => {
    await Promise.all((Object.keys(COLUMN) as Table[]).map((t) => readTable(t, full ? null : since[t])));
    if (full) fullAt = Date.now();
  })().catch((e) => {
    console.error('muse streets', String((e as Error)?.message || e).slice(0, 200), `(${knownStreets()} known)`);
  }).finally(() => { running = null; });
  return running;
}
