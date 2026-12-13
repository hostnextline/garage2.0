// The past of the questions (contract §5.1, §5.3.2, §5.3.7–8, §9, §13, §22.4): the person's own conversation as Meta gets
// it again (`pastTurns`) and as the app draws it (`thread`), the owner's « Questions de l'équipe » (`log`, `actions`),
// the month's spend (`spent`, `usage`), and the daily prune. Muse's own tables are read with `adminDb()` (no policy on
// them); each action checks who asks first. The admin's `private` rows reach only him (§22.4). Owner: E1.
import { fail, json } from '../_shared/http.ts';
import { adminDb, caller, type Caller } from '../_shared/db.ts';
import { cardOf, proposalOf, withJobs } from './actions.ts';
import type { ActionRun, Body } from './handler.ts';
import type { MuseActionRow, MuseFinish, MuseLogRow, MuseTurn } from './events.ts';
import type { Card } from './cards.ts';
import type { Turn } from './prompt.ts';
import { monthOf, monthStart, spendOf, usdOf, type SpendRow } from './cost.ts';
import { isAdmin, museSettings } from './db.ts';
import { brake } from './lease.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** a question still running after this long was killed by the platform (150 s): it reads `cut` everywhere (§5.3.7) */
const LEFT_RUNNING_MS = 3 * 60_000;

/** a row's finish as it must be read: null while it runs, `cut` once left running over 3 minutes */
export function finishOf(row: { finish: string | null; created_at: string }, now = Date.now()): MuseFinish | null {
  if (row.finish) return row.finish as MuseFinish;
  return now - Date.parse(row.created_at) > LEFT_RUNNING_MS ? 'cut' : null;
}

/** a card drawn again from a `muse_actions` row (a booking card still waiting read against the real appointments first,
    ERRATA 78); null for a kind no longer known */
async function cardOfRow(row: Record<string, unknown>): Promise<Card | null> {
  let p;
  try { p = proposalOf(row); } catch { return null; }
  const q = await withJobs(p);
  try { return cardOf(q); } catch { return null; }
}
/** a card drawn as its row keeps it (the owner's « Questions de l'équipe »); null for a kind no longer known */
function cardKept(row: Record<string, unknown>): Card | null {
  try { return cardOf(proposalOf(row)); } catch { return null; }
}

/** this person's last 12 questions of this conversation, oldest first, for Meta (§5.3.2); the question being asked
    (`except`) left out; past tool results are never kept, so never replayed */
export async function pastTurns(staffId: string, session: string, except: string): Promise<Turn[]> {
  const { data, error } = await adminDb().from('muse_questions').select('id, question, answer, photos, taint, created_at')
    .eq('staff_id', staffId).eq('session', session).eq('actor', 'person').neq('id', except)
    .order('created_at', { ascending: false }).limit(12);
  if (error) throw error;
  const rows = (data || []) as { id: string; question: string; answer: string | null; photos: number; taint: Turn['taint'] }[];
  const props = await proposalsOf(rows.map((r) => r.id));
  return rows.reverse().map((r) => ({ question: r.question, answer: r.answer, photos: r.photos, proposals: props.get(r.id) ?? [], taint: r.taint ?? null }));
}
async function proposalsOf(ids: string[]): Promise<Map<string, { kind: string; id: string; status: string }[]>> {
  const out = new Map<string, { kind: string; id: string; status: string }[]>();
  if (!ids.length) return out;
  const { data, error } = await adminDb().from('muse_actions').select('id, question_id, kind, status').in('question_id', ids).order('created_at');
  if (error) throw error;
  for (const a of (data || []) as { id: string; question_id: string; kind: string; status: string }[]) {
    out.set(a.question_id, [...(out.get(a.question_id) ?? []), { kind: a.kind, id: a.id, status: a.status }]);
  }
  return out;
}

/** `{action:'thread', session}`: the person's own last 20 questions of that conversation, with their cards */
export const thread: ActionRun = async (b, { req }) => {
  const me = await caller(req);
  const session = String(b.session ?? '');
  if (!UUID.test(session)) return json({ ok: true, turns: [] });
  const { data, error } = await adminDb().from('muse_questions').select('id, question, answer, finish, error, photos, created_at')
    .eq('staff_id', me.id).eq('session', session.toLowerCase()).eq('actor', 'person')
    .order('created_at', { ascending: false }).limit(20);
  if (error) throw error;
  const rows = ((data || []) as { id: string; question: string; answer: string | null; finish: string | null; error: string | null; photos: number; created_at: string }[]).reverse();
  const cards = await cardsOf(rows.map((r) => r.id));
  const turns: MuseTurn<Card>[] = rows.map((r) => ({
    qid: r.id, question: r.question, answer: r.answer, finish: finishOf(r), error: r.error, photos: r.photos, at: r.created_at, cards: cards.get(r.id) ?? []
  }));
  return json({ ok: true, turns });
};
async function cardsOf(ids: string[]): Promise<Map<string, Card[]>> {
  const out = new Map<string, Card[]>();
  if (!ids.length) return out;
  const { data, error } = await adminDb().from('muse_actions').select('*').in('question_id', ids).order('created_at');
  if (error) throw error;
  for (const row of (data || []) as Record<string, unknown>[]) {
    const card = await cardOfRow(row);
    if (card) out.set(row.question_id as string, [...(out.get(row.question_id as string) ?? []), card]);
  }
  return out;
}

/** the owner, and whether he is the admin (who alone reads the private rows) */
async function ownerAsking(req: Request): Promise<{ me: Caller; admin: boolean }> {
  const me = await caller(req);
  if (!me.access.owner) fail('owner_only', 'Seul le propriétaire relit les questions posées à Muse.', 403);
  return { me, admin: await isAdmin(me.db) };
}
/** the names of the team, for the lists */
async function staffNames(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const { data, error } = await adminDb().from('staff').select('id, full_name, short_name').in('id', [...new Set(ids)]);
  if (error) throw error;
  for (const s of (data || []) as { id: string; full_name: string; short_name: string | null }[]) out.set(s.id, s.short_name || s.full_name);
  return out;
}
/** the list's filters: one person, and « Voir plus » (older than the last one shown) */
function pageOf(b: Body): { staff: string | null; before: string | null } {
  const staff = typeof b.staff_id === 'string' && UUID.test(b.staff_id) ? b.staff_id : null;
  const before = typeof b.before === 'string' && !Number.isNaN(Date.parse(b.before)) ? b.before : null;
  return { staff, before };
}

/** `{action:'log', staff_id?, before?}`: every question (persons, drafts, pilot runs), newest first, 100 at a time */
export const log: ActionRun = async (b, { req }) => {
  const { admin } = await ownerAsking(req);
  const { staff, before } = pageOf(b);
  let q = adminDb().from('muse_questions')
    .select('id, staff_id, actor, question, answer, finish, error, outcome, photos, tools, cost_micros, private, created_at')
    .order('created_at', { ascending: false }).limit(100);
  if (!admin) q = q.eq('private', false);
  if (staff) q = q.eq('staff_id', staff);
  if (before) q = q.lt('created_at', before);
  const { data, error } = await q;
  if (error) throw error;
  const rows = (data || []) as Record<string, any>[];
  const names = await staffNames(rows.map((r) => r.staff_id));
  const questions: MuseLogRow[] = rows.map((r) => ({
    id: r.id, staff_id: r.staff_id, staff_name: names.get(r.staff_id) ?? '', actor: r.actor, question: r.question, answer: r.answer,
    finish: finishOf(r as { finish: string | null; created_at: string }), error: r.error, outcome: r.outcome, photos: r.photos,
    tools: Array.isArray(r.tools) ? r.tools : [], usd: usdOf(r.cost_micros ?? 0), private: !!r.private, at: r.created_at
  }));
  return json({ ok: true, questions });
};

/** `{action:'actions', staff_id?, before?}`: every proposal, newest first, 100 at a time, with its card */
export const actions: ActionRun = async (b, { req }) => {
  const { admin } = await ownerAsking(req);
  const { staff, before } = pageOf(b);
  let q = adminDb().from('muse_actions').select('*').order('created_at', { ascending: false }).limit(100);
  if (!admin) q = q.eq('private', false);
  if (staff) q = q.eq('staff_id', staff);
  if (before) q = q.lt('created_at', before);
  const { data, error } = await q;
  if (error) throw error;
  const rows = (data || []) as Record<string, any>[];
  const names = await staffNames(rows.map((r) => r.staff_id));
  const list: MuseActionRow<Card>[] = rows.map((r) => ({
    id: r.id, question_id: r.question_id, staff_id: r.staff_id, staff_name: names.get(r.staff_id) ?? '', actor: r.actor, kind: r.kind,
    status: r.status, error: r.error, tainted: !!r.tainted, private: !!r.private, at: r.created_at, decided_at: r.decided_at,
    steps: (Array.isArray(r.steps) ? r.steps : []).map((s: Record<string, any>) => ({ step: s.step, ok: !!s.ok, code: s.code ?? null, at: s.at })),
    // the owner's log draws each row as it is kept (no read of the jobs: a list of 100, nobody books from it)
    card: cardKept(r)
  }));
  return json({ ok: true, actions: list });
};

/** every row of the month (questions, drafts, pilot runs: §13 « all actors »), a page at a time */
export async function monthRows(now = new Date()): Promise<SpendRow[]> {
  const from = monthStart(now);
  const out: SpendRow[] = [];
  for (let at = 0; ; at += 1000) {
    const { data, error } = await adminDb().from('muse_questions').select('staff_id, actor, cost_micros')
      .gte('created_at', from).gt('cost_micros', 0).order('id').range(at, at + 999);
    if (error) throw error;
    out.push(...((data || []) as SpendRow[]));
    if (!data || data.length < 1000) return out;
  }
}

/** `{action:'usage'}`: the month's spend (the owner; Réglages → Muse) */
export const usage: ActionRun = async (_b, { req }) => {
  await ownerAsking(req);
  const [s, rows] = await Promise.all([museSettings(), monthRows()]);
  const spend = spendOf(rows);
  const names = await staffNames(Object.keys(spend.byPerson));
  const by_person = Object.entries(spend.byPerson).sort((a, b) => b[1] - a[1])
    .map(([staff_id, micros]) => ({ staff_id, name: names.get(staff_id) ?? '', usd: usdOf(micros) }));
  return json({ ok: true, month: monthOf(), spent_usd: usdOf(spend.all), budget_usd: s.budget_usd, by_person,
    drafts_usd: usdOf(spend.drafts), pilot_usd: usdOf(spend.pilot) });
};

/** the first question of the day prunes (§5.3.8): questions over 12 months (their actions stay, `question_id` set null by
    the foreign key), and the change requests' screenshots never sent: their proposal cancelled or expired, or past its
    time and neither done nor running */
export async function pruneDaily(): Promise<void> {
  if (!(await brake('muse:prune', 86400, 1))) return;
  const db = adminDb();
  const yearAgo = new Date(Date.now() - 365 * 86_400_000).toISOString();
  const { error } = await db.from('muse_questions').delete().lt('created_at', yearAgo);
  if (error) throw error;
  const { data: shots, error: e2 } = await db.from('muse_request_shots').select('id, action_id').is('request_id', null);
  if (e2) throw e2;
  const actionIds = [...new Set(((shots || []) as { action_id: string }[]).map((s) => s.action_id))];
  if (!actionIds.length) return;
  const { data: acts, error: e3 } = await db.from('muse_actions').select('id, status, expires_at').in('id', actionIds);
  if (e3) throw e3;
  const now = Date.now();
  const gone = new Set(((acts || []) as { id: string; status: string; expires_at: string }[])
    .filter((a) => a.status === 'cancelled' || a.status === 'expired' || (Date.parse(a.expires_at) < now && a.status !== 'done' && a.status !== 'running'))
    .map((a) => a.id));
  const drop = ((shots || []) as { id: string; action_id: string }[]).filter((s) => gone.has(s.action_id)).map((s) => s.id);
  if (drop.length) {
    const { error: e4 } = await db.from('muse_request_shots').delete().in('id', drop);
    if (e4) throw e4;
  }
}
