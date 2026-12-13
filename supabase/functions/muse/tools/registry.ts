// Muse's tools (contract §7): the shape of a tool, what it is given, the packs that bring it to Meta, and how a tool
// turns the rows it read into what Meta may see. A tool lives in its owner's file (E2: reading, the app's own tools, the
// admin; E3: changing, booking), exported in that file's `TOOLS: Tool[]`; loop.ts gathers them, packs.ts chooses ≤ 16 a
// request (the core + packs, the gates taking no room, §7.0), and the loop runs the ones Meta calls. Owner: E1.
// DAY-1 SEAM (§20.1): the exported names stay; `Ctx.base`, `Ctx.proposals` and the helpers below were added after it.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';
import { adminDb, type Caller } from '../../_shared/db.ts';
import type { MuseEventData, MuseLang, MuseWhere } from '../events.ts';
import type { Card } from '../cards.ts';
import { PACK_NAMES, type PackName } from '../packs.ts';
import { scrubLine } from '../scrub.ts';
import { modelOf, type Entity } from '../columns.ts';
import { mark, wordsOf, type Taint, type Words } from '../taint.ts';
import { gate, type Who } from './gates.ts';

/** the packs (§7.0), added to the core by « where », by the question's words, or by `more_tools {pack}` for the next round */
export const PACKS = PACK_NAMES;
export type { PackName, Taint };
/** `core` = always offered (find_customer, agenda, job, settings, open_screen, more_tools) */
export type Pack = 'core' | PackName;

/** what every tool is given for one question (§20.1) */
export interface Ctx {
  /** the person asking (`caller()`): id, token, rights; every read through `me.db` (RLS and the RPCs' own checks) */
  me: Caller;
  /** the person's client with Muse's audit headers (`muse/db.ts`; `x-his-via`, `x-his-muse-action` during a confirm, §9) */
  asPerson: (actionId?: string) => SupabaseClient;
  /** `muse_is_admin()` for this person, read once (§22.1): the `admin` pack and its kinds */
  admin: boolean;
  /** the person's language: the words of statuses, cards and screens opened */
  lang: MuseLang;
  /** the app's address the question came from (`{action:'ask', base}`): the links of the texts a proposal sends */
  base: string;
  /** this question: its row (its proposals point at it), the conversation, its RAW words as typed (a phone
      `from_question`, a price typed, a target named: §7.3, §10.4), `private` = the admin pack was offered (§22.4),
      `photos` = its pictures as sent (`data:image/jpeg;base64,…`; kept only as a change request's screenshots, §22.4) */
  question: { id: string; session: string; text: string; private: boolean; photos: readonly string[] };
  /** « where », ids only, those the person may read (§5.3.3) */
  where: MuseWhere;
  /** what the question has read that the person did not write (§10.3): marked by `seen()` / `seenText()` */
  taint: Taint;
  /** the ids the person NAMED (§10.4): in « where », or found by `find_customer` from words of their own question
      (`namedBy` of taint.ts) */
  named: Set<string>;
  /** the proposals tried by this question so far, counted by taint.ts `mayPropose(ctx, target, neverTainted)`, which
      every `propose_*` calls before storing (§5.3.5: 5 at most; §10.4: 1 when tainted) */
  proposals: number;
}

/** a tool's answer (§7.0 « two-part results »): `model` alone goes to Meta, after columns.ts and scrub.ts; `card` and
    `open` (an `open_screen`) go to the app only — positions, addresses, numbers, the map's ask */
export interface ToolResult {
  model: unknown;
  card?: Card;
  open?: MuseEventData['open'];
}

/** the JSON Schema of a tool's arguments, as Meta reads it (`strict` off: `run` validates them itself) */
export interface ToolParams { type: 'object'; properties: Record<string, unknown>; required?: string[] }

/** one tool (§20.1) */
export interface Tool {
  /** the name Meta calls: `agenda`, `propose_move`… */
  name: string;
  /** the core, or the packs that bring it (`show` is in `jour` and `client`): what packs.ts says, which decides (a
      difference is written in the log when the function loads) */
  pack: readonly Pack[];
  /** what Meta reads to choose it: short */
  description: string;
  params: ToolParams;
  /** may this person be offered it now, besides its line in gates.ts (which always applies): a tool may be stricter */
  offered(ctx: Ctx): boolean;
  /** runs it as the person; it changes nothing of the garage (a change is a proposal, §7.3); bad arguments →
      `model: { ok: false, code: 'bad_args', error }` */
  run(ctx: Ctx, args: Record<string, unknown>): Promise<ToolResult>;
  /** the status line while it runs (« Je regarde l'agenda de mardi… », §3.2); none → the loop's general words */
  status?(args: Record<string, unknown>, lang: MuseLang): string;
}

/** the person as the gates read them */
export function whoOf(ctx: Pick<Ctx, 'me' | 'admin'>): Who {
  const a = ctx.me.access as Caller['access'] & { prefs?: Record<string, unknown> | null };
  return {
    owner: !!a.owner, roles: a.roles || [], rights: a.rights || {}, trucks: a.trucks || [], admin: ctx.admin,
    calls: !!a.calls, texts: a.prefs?.texts === true
  };
}

/** may this person be offered this tool now: its line in gates.ts AND the tool's own `offered` */
export function offeredTo(tool: Tool, ctx: Ctx): boolean {
  return gate(tool.name, whoOf(ctx)) && tool.offered(ctx);
}

/** the files, cars and jobs a chat booking with a new file made (errata 9), per question: asked once per id */
const chatMadeOf = new WeakMap<Taint, Map<string, boolean>>();
async function chatMade(ctx: Ctx, ids: string[]): Promise<Set<string>> {
  let known = chatMadeOf.get(ctx.taint);
  if (!known) chatMadeOf.set(ctx.taint, known = new Map());
  const ask = [...new Set(ids)].filter((id) => !known!.has(id));
  if (ask.length) {
    const list = ask.join(',');
    const { data, error } = await adminDb().from('muse_actions').select('target').eq('kind', 'chat_booking')
      .eq('target->>new_customer', 'true')
      .or(`target->>customer_id.in.(${list}),target->>job_id.in.(${list}),target->>vehicle_id.in.(${list})`);
    if (error) throw error;
    const made = new Set<string>();
    for (const r of (data || []) as { target: Record<string, unknown> }[]) {
      for (const k of ['customer_id', 'job_id', 'vehicle_id']) if (typeof r.target?.[k] === 'string') made.add(r.target[k] as string);
    }
    for (const id of ask) known.set(id, made.has(id));
  }
  return new Set(ids.filter((id) => known!.get(id)));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** the rows a tool read, as Meta may see them: each cut to its table's `model` columns (columns.ts; `activity.data` cut
    too), and the question marked tainted by any free text the person did not write (taint.ts, §10.3); the scrub runs
    on the whole result afterwards (the loop). Every tool that puts rows of these tables in its `model` goes through it */
export async function seen(ctx: Ctx, table: Entity, rows: readonly Record<string, unknown>[]): Promise<Record<string, unknown>[]> {
  const authored = ['customers', 'vehicles', 'jobs'].includes(table)
    ? rows.filter((r) => r.created_by != null && typeof r.id === 'string' && UUID.test(r.id)).map((r) => r.id as string)
    : [];
  const made = authored.length ? await chatMade(ctx, authored) : new Set<string>();
  for (const row of rows) {
    const w = wordsOf(table, row, { me: ctx.me.id, chatMade: made });
    if (w) mark(ctx.taint, w.words, scrubLine(w.text));
  }
  return rows.map((r) => modelOf(table, r));
}

/** words read from outside the database's rows (GoHighLevel's conversation: always the customer's; another member's
    text): marks the question */
export function seenText(ctx: Ctx, words: Words, text: string): void {
  if (text.trim()) mark(ctx.taint, words, scrubLine(text));
}
