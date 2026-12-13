// Prompt injection (contract §10.3, §10.4, errata 9): any free text the person asking did NOT write makes the question
// « tainted », in two levels. CUSTOMER words: texts (`messages`, GoHighLevel's conversation, `incoming_texts`), and the
// names, problem, notes and car of a file or a job nobody on the team made (`created_by` null: the web booking) or made
// by a chat booking's new file (errata 9: they stay the customer's words after a person confirmed). OTHERS' words: the
// problem / notes of a job, a file's notes, a customer note, a work line's note, a car's notes written by another member,
// `activity.data` of another actor. A tainted question may make ONE proposal, on a target the person NAMED, and never a
// kind that is `never_tainted` after customer words. Nothing here changes anything: it says yes or no.
// Owner: E1. No import: the app's unit tests read this file.

/** a level of words the person did not write, and the first such text (scrubbed, ≤ 140 characters: quoted on the card) */
export interface TaintLevel { customer: boolean; others: boolean; quote: string | null }
/** what the question has read that the person did not write (§10.3): its own tool results, and what the earlier turns
    of the conversation read (their answers may quote those words: they go back to Meta in the history, review F4) */
export interface Taint extends TaintLevel {
  /** what THIS question's own tool results held: kept on its row (`muse_questions.taint`), inherited by the next turns */
  own: TaintLevel;
}
export const newTaint = (): Taint => ({ customer: false, others: false, quote: null, own: { customer: false, others: false, quote: null } });
export const isTainted = (t: TaintLevel): boolean => t.customer || t.others;

export type Words = 'customer' | 'others';

/** the free-text columns of each table (§10.3), the ones a customer or another member may have written */
export const FREE_TEXT: Readonly<Record<string, readonly string[]>> = {
  customers: ['first_name', 'last_name', 'company', 'notes'],
  vehicles: ['make', 'model', 'trim', 'notes'],
  jobs: ['problem', 'notes'],
  job_items: ['description', 'note'],
  customer_notes: ['body'],
  messages: ['body'],
  incoming_texts: ['name', 'body'],
  incoming_calls: ['name'],
  quotes: ['contact_name', 'vehicle_text', 'notes'],
  activity: ['data']
};
/** of those, the ones that are « others' words » when another member wrote them (a name or a car typed by a colleague is
    not: §10.3 lists notes and problems) */
const OTHERS_TEXT: Readonly<Record<string, readonly string[]>> = {
  customers: ['notes'], vehicles: ['notes'], jobs: ['problem', 'notes'], job_items: ['note'], customer_notes: ['body'], activity: ['data']
};
/** tables whose every text is a customer's whoever reads it */
const ALWAYS_CUSTOMER = new Set(['messages', 'incoming_texts', 'incoming_calls']);

/** who reads: `me` = the person asking; `chatMade` = the ids of the files, cars and jobs a chat booking with a new file
    made (errata 9, read by the caller from `muse_actions.target`) */
export interface Reader { me: string; chatMade: ReadonlySet<string> }

const textOf = (v: unknown): string => {
  if (typeof v === 'string') return v.trim();
  if (v && typeof v === 'object') return JSON.stringify(v);
  return '';
};

/** the words of a row that the person did not write, and whose they are; null = nothing of the kind */
export function wordsOf(table: string, row: Record<string, unknown>, r: Reader): { words: Words; text: string } | null {
  const fields = FREE_TEXT[table];
  if (!fields) return null;
  const filled = (keys: readonly string[]) => keys.map((k) => textOf(row[k])).find((s) => s.length > 0) ?? null;
  if (ALWAYS_CUSTOMER.has(table)) {
    const text = filled(fields);
    return text ? { words: 'customer', text } : null;
  }
  const author = table === 'activity' ? row.actor : row.created_by;
  // made by nobody on the team (the web booking, a robot's activity), or by a chat booking's new file (that very row:
  // a job booked later for that customer by a person is that person's)
  if (author == null || (typeof row.id === 'string' && r.chatMade.has(row.id))) {
    const text = filled(fields);
    return text ? { words: 'customer', text } : null;
  }
  if (author === r.me) return null;
  const text = filled(OTHERS_TEXT[table] ?? []);
  return text ? { words: 'others', text } : null;
}

/** notes what a tool read: the level, and the first text quoted (`quote` = the text already scrubbed to one line) */
export function mark(t: Taint, words: Words, quote: string): void {
  for (const l of [t, t.own]) {
    if (words === 'customer') l.customer = true; else l.others = true;
    if (l.quote == null && quote) l.quote = quote;
  }
}
/** a question starts with the taint of the earlier turns its history replays (§5.3.2: their answers may quote what they
    read; review-server F4, review-chats F2): the most severe level, the first quote */
export function inherit(t: Taint, past: readonly (Partial<TaintLevel> | null | undefined)[]): void {
  for (const p of past) {
    if (!p) continue;
    if (p.customer) t.customer = true;
    if (p.others) t.others = true;
    if (t.quote == null && (p.customer || p.others) && p.quote) t.quote = p.quote;
  }
}
/** what is kept on the question's row: its own reads, or null */
export const kept = (t: Taint): TaintLevel | null => (isTainted(t.own) ? { ...t.own } : null);

/** folded for comparing: lower case, no accents, spaces folded */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}
/** a search's words found in the person's OWN question (§10.4: a customer found from them is named by the person): whole
    words, 3 letters at least (« on » inside « bonjour » names nobody: review-server F9) */
export function namedBy(question: string, text: string): boolean {
  const t = fold(text);
  if (t.length < 3) return false;
  const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])`, 'u').test(fold(question));
}

/** a question's proposals so far (§5.3.5: 5 at most; §10.4: 1 when tainted) */
export const MAX_PROPOSALS = 5;
export interface ProposeState { taint: Taint; named: ReadonlySet<string>; proposals: number }
export interface Refused { code: string; error: string }

/** may this question make one more proposal of this kind on this target (§5.3.5, §10.4); it COUNTS the attempt (a
    proposal refused here still counts: two calls at once cannot both pass). `target` = the ids the proposal acts on (a
    job and its customer); `neverTainted` = the kind's rule for these arguments (actions.ts `never_tainted`) */
export function mayPropose(s: ProposeState, target: { job_id?: string | null; customer_id?: string | null }, neverTainted: boolean): Refused | null {
  s.proposals += 1;
  if (s.proposals > MAX_PROPOSALS) return { code: 'too_many', error: 'Cinq propositions au plus par question : demande la suite dans une nouvelle question.' };
  if (!isTainted(s.taint)) return null;
  if (s.proposals > 1) return { code: 'tainted_many', error: 'Après un message de client ou une note d’un autre, une seule proposition : fais le reste dans l’app.' };
  if (s.taint.customer && neverTainted) return { code: 'tainted_kind', error: 'Après un message de client, ce changement se fait dans l’app, pas avec Muse.' };
  const ids = [target.job_id, target.customer_id].filter((x): x is string => !!x);
  if (!ids.length || !ids.some((id) => s.named.has(id))) {
    return { code: 'tainted_target', error: 'Après un message de client ou une note d’un autre, je change seulement ce que tu as nommé toi-même.' };
  }
  return null;
}

/** the proposals made beyond the limit end the answer (`cut`) */
export const overLimit = (s: { proposals: number }): boolean => s.proposals > MAX_PROPOSALS;
