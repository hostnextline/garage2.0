// What every change of Muse shares (contract §7.3, §8.2.4): the three ways a step writes, each made once by its op, the
// cards' common lines, the arguments read, who may propose what (the app's own rules, src/domain/jobs/rights.ts, rights.ts).
// Owner: E3.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';
import type { Caller } from '../../../_shared/db.ts';
import { fail, refusalOf } from '../../../_shared/http.ts';
import type { ActionCard, CardLine, CardWarning } from '../../cards.ts';
import { baseOf, type Proposal, type Said, type StepOutcome } from '../../actions.ts';
import { can, hasRole, isField, nameOf } from '../read/common.ts';
import { gate } from '../gates.ts';
import { whoOf } from '../registry.ts';

type Row = Record<string, any>;
type Access = Caller['access'];

/* ———————————— the steps' writes, each once (§8.2.4) ———————————— */

/** a refusal of the database (public.fail) as a step's outcome; anything else is thrown (the server's problem) */
export function refused(e: unknown): StepOutcome {
  const code = refusalOf(e);
  if (!code) throw e;
  return { ok: false, code, error: String((e as { message?: string }).message || code) };
}
/** an RPC with its op as `p_op` (op_begin / op_done: the same op answers what it did the first time) */
export async function rpcStep(db: SupabaseClient, name: string, args: Record<string, unknown>): Promise<{ ok: true; data: Row } | StepOutcome & { ok: false }> {
  const { data, error } = await db.rpc(name, args);
  if (error) return refused(error) as StepOutcome & { ok: false };
  return { ok: true, data: (data ?? {}) as Row };
}
/** an insert whose id is the step's op: sent as « add if not there yet », then read back (as src/data/send.ts); a row
    the person may not add (RLS) → `not_allowed` */
export async function insertOnce(db: SupabaseClient, table: string, row: Row): Promise<{ ok: true; row: Row } | StepOutcome & { ok: false }> {
  const { data, error } = await db.from(table).upsert(row, { onConflict: 'id', ignoreDuplicates: true }).select('*');
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'not_allowed', error: 'Tu ne peux pas ajouter ça.' };
    return refused(error) as StepOutcome & { ok: false };
  }
  let got = (data as Row[] | null)?.[0];
  if (!got) {
    const { data: again, error: e2 } = await db.from(table).select('*').eq('id', row.id).maybeSingle();
    if (e2) throw e2;
    got = again as Row | null ?? undefined;
  }
  if (!got) return { ok: false, code: 'not_allowed', error: 'Tu ne peux pas ajouter ça.' };
  return { ok: true, row: got };
}
/** ERRATA 100: every path that touches an appointment takes its locks in one order (the block, the file, the number, THEN
    the row: public.job_locks). An UPDATE statement of a position (an appointment's address, a customer's) cannot: it locks
    its row before its trigger re-plans the block, so PostgreSQL may stop it (40P01, a deadlock with a booking of that
    block). Such a write is made again ONCE, from its start (what it reads, read again); any other error as it was. */
export async function againOnDeadlock<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if ((e as { code?: string } | null)?.code !== '40P01') throw e;
    return await run();
  }
}
/** the values of `want` all in `row` */
const holds = (row: Row, want: Row): boolean => Object.entries(want).every(([k, v]) => JSON.stringify(row[k] ?? null) === JSON.stringify(v ?? null));
/** an update that carries its basis (`updated_at` as read for the card): exactly one row; none → read again: already
    what was wanted (a second claim; `already`, by default the values of the patch) → done; else `changed` when a basis was
    given, `not_allowed` without one (0 rows then = the database's row rule refused it: never « Fait » while the row
    stays as it was, review-server F5) (§8.2.4) */
export async function updateOnce(db: SupabaseClient, table: string, id: string, patch: Row, basis: string | null,
  already: (row: Row) => boolean = (row) => holds(row, patch)): Promise<{ ok: true; row: Row } | StepOutcome & { ok: false }> {
  let q = db.from(table).update(patch).eq('id', id);
  if (basis) q = q.eq('updated_at', basis);
  const { data, error } = await q.select('*');
  if (error) return refused(error) as StepOutcome & { ok: false };
  const got = (data as Row[] | null)?.[0];
  if (got) return { ok: true, row: got };
  const { data: now, error: e2 } = await db.from(table).select('*').eq('id', id).maybeSingle();
  if (e2) throw e2;
  if (now && already(now as Row)) return { ok: true, row: now as Row };
  if (!now) return { ok: false, code: 'gone', error: 'Cette fiche n’existe plus (ou tu n’y as plus accès).' };
  if (!basis) return { ok: false, code: 'not_allowed', error: 'Tu ne peux pas changer ça : fais-le dans l’app.' };
  return { ok: false, code: 'changed', error: 'Quelqu’un a changé cette fiche entre-temps : redemande à Muse.' };
}

/** a car of THIS customer, read as the person; another customer's car (a model's mix-up) is refused `bad_vehicle`
    (review-server F3: book_job takes any vehicle_id) */
export async function ownCar(me: Caller, vehicleId: string, customerId: string | null): Promise<Row> {
  const { data, error } = await me.db.from('vehicles').select('id, customer_id, year, make, model, vin').eq('id', vehicleId).is('deleted_at', null).maybeSingle();
  if (error) throw error;
  if (!data) fail('not_found', 'Cette auto n’est plus au dossier.', 404);
  if (!customerId || data.customer_id !== customerId) fail('bad_vehicle', 'Cette auto n’est pas à ce client. Choisis une de ses autos.', 400);
  return data as Row;
}
/* ———————————— the cards ———————————— */

/** an `action` card (§3.4) from its row and the kind's own words */
export function actionCard(p: Proposal<any, any>, parts: Pick<ActionCard, 'title' | 'lines'> & Partial<Pick<ActionCard, 'warnings' | 'ask' | 'message' | 'place'>>): ActionCard {
  return { ...baseOf(p), type: 'action', title: parts.title, lines: parts.lines, warnings: parts.warnings ?? [], ask: parts.ask ?? null,
    message: parts.message ?? null, place: parts.place ?? null };
}
/** what a preview of these kinds carries for its card: lines, warnings, the title; `said` = the names (name fields) and the
    server's own tokens glued into the title and warnings, so they reach Meta as names (ERRATA 65; `summaryOf`) */
export interface Shown { title: string; lines: CardLine[]; warnings: CardWarning[]; choices?: { choice: string }[]; said?: Said }
/** the customer's name and the job's « #N » of a job row glued into a title (ERRATA 65) */
export const saidOfJob = (j: { number?: unknown; customers?: unknown }, more: string[] = []): Said =>
  ({ names: [nameOf(j.customers as never), ...more].filter(Boolean), own: j.number != null ? [`#${j.number}`] : [] });
/** names glued into a title (ERRATA 65) */
export const saidNames = (...names: (string | null | undefined)[]): Said => ({ names: names.map((n) => String(n ?? '').trim()).filter(Boolean) });
export const line = (label: string, before: string | null, after: string | null): CardLine => ({ label, before, after });
export const amber = (words: string): CardWarning => ({ level: 'amber', words });
export const red = (words: string): CardWarning => ({ level: 'red', words });

/* ———————————— arguments ———————————— */

/** a price the person typed in their OWN question (§7.3, §7.5: « another price only when the person typed it »): 94,99 $,
    94.99, 95 $, $95 */
export function typedPrice(cents: number, question: string): boolean {
  if (!Number.isInteger(cents) || cents < 0) return false;
  const whole = Math.floor(cents / 100), part = String(cents % 100).padStart(2, '0');
  const forms = part === '00' ? [`${whole}`, `${whole}[.,]00`] : [`${whole}[.,]${part}`];
  return forms.some((f) => new RegExp(`(?<![\\d.,])${f}(?![\\d]|[.,]\\d)`).test(question.replace(/\s(?=\d{3}\b)/g, '')));
}
/** money in the person's language: « 94,99 $ » / “$94.99” */
export { money } from '../../../_shared/texts.ts';

/* ———————————— who may propose what (§7.3 « Who »; the server decides in the end) ———————————— */

/** « Confirmer » asks again the tool's own line of gates.ts (E1), for the person as they are NOW (§8.2.1) */
export const gateFor = (tool: string) => (me: Caller): boolean => gate(tool, whoOf({ me, admin: false }));
/** owner or office: « Réserver quand même », the job's office buttons */
export const office = (a: Access): boolean => a.owner || hasRole(a, 'office');
/** the person drives this job's truck */
export const mine = (a: Access, j: { truck_id?: string | null }): boolean => !!j.truck_id && (a.trucks ?? []).includes(j.truck_id);
/** job_actor (job_step) on THIS job: the owner, the booking right, the job's truck, its author on the team */
export function actor(a: Access, j: { truck_id?: string | null; created_by?: string | null }, me: string): boolean {
  return a.owner || can(a, 'book') || mine(a, j) || (isField(a) && j.created_by === me);
}
/** job_items_editable on THIS job: the booking right (the owner has it), the job's truck, its author (review-server F5:
    a person who reads the job without this right was offered « Retirer » and told « Fait ») */
export function editsItems(a: Access, j: { truck_id?: string | null; created_by?: string | null }, me: string): boolean {
  return a.owner || can(a, 'book') || mine(a, j) || j.created_by === me;
}
/** the day's texts (tell_list / notify day): the owner or the booking right */
export const mayTell = (a: Access): boolean => a.owner || can(a, 'book');
