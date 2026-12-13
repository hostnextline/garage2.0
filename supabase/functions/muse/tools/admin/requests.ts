// « Demandes de changement » (contract §22.4), the admin only: Hassan asks Muse for a change of the app; his own words go
// verbatim to the developer (Claude Code sessions, which read `muse_requests` and set its status with
// `muse_request_status`). Here: the tools `propose_request` (a `request` card → « Envoyer au développeur ») and
// `my_requests`, the kind `request`, and the actions of the panel's ⋯ « Demandes de changement » (`Requests.tsx`):
// `{action:'requests'}` (the list) and `{action:'request_note', id, notes}` (his notes). Muse's own tables are read and
// written with the service role (RLS on, no policy, §12), after `muse_is_admin()` as the person. Owner: E2.
import { adminDb, caller } from '../../../_shared/db.ts';
import { fail, json } from '../../../_shared/http.ts';
import type { ActionRun } from '../../handler.ts';
import type { Ctx, Tool, ToolResult } from '../registry.ts';
import type { MuseWhere } from '../../events.ts';
import type { RequestCard } from '../../cards.ts';
import { baseOf, defineKind, propose, type Proposal } from '../../actions.ts';
import { badArgs, int, isUuid, refuse, str } from '../read/common.ts';
import { NotFound } from './settings.ts';

export const STATUSES = ['nouvelle', 'en_cours', 'faite', 'refusee'] as const;
export type RequestStatus = (typeof STATUSES)[number];

/** what the `request` kind stores (§22.4) */
export interface RequestArgs {
  title: string;
  /** his last questions of this conversation, verbatim (never rewritten), oldest first */
  words: string;
  /** Muse's write-up, editable on the card (`revise {summary}`) */
  summary: string;
  /** the screen he was on, without its ids */
  screen: string | null;
  /** « where »'s ids */
  place: Omit<MuseWhere, 'path'> | null;
  /** a note added to a request already sent (`owner_notes`), instead of a new request */
  request_id: string | null;
  note: string | null;
  /** how many screenshots of the question are kept with it (`muse_request_shots`) */
  shots: number;
}
/** a note added: the notes as read and when, so « Envoyer » appends once (§8.2.4: an update carries its basis) */
interface NotePreview { notes: string | null; updated_at: string; title: string }

/** a screen's address without its ids nor its days: `#/job/0b1…?do=edit` → `/job/:id` (§22.4) */
export function screenOf(path: string | null | undefined): string | null {
  const p = String(path ?? '').replace(/^#/, '').split('?')[0].trim();
  if (!p) return null;
  return p.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id').replace(/\d{4}-\d{2}-\d{2}/g, ':day').slice(0, 200);
}
/** « where » without its path: the ids of the screen */
export function placeOf(w: MuseWhere | null | undefined): Omit<MuseWhere, 'path'> | null {
  if (!w) return null;
  const { path: _path, ...ids } = w;
  return Object.keys(ids).length ? ids : null;
}
/** his words, verbatim: the earlier questions oldest first, then this one; at most 8000 characters (the column's limit),
    the oldest cut first */
export function wordsOf(earlier: string[], now: string): string {
  const all = [...earlier, now].map((s) => s.trim()).filter(Boolean);
  let out = all.join('\n\n');
  while (out.length > 8000 && all.length > 1) { all.shift(); out = all.join('\n\n'); }
  return out.slice(0, 8000);
}
/** a note appended to his notes, dated (Montréal) */
export function appendNote(notes: string | null, note: string, at: Date): string {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  return [String(notes ?? '').trim(), `[${day}] ${note.trim()}`].filter(Boolean).join('\n\n');
}

const notAdmin = () => fail('not_admin', 'Seul le compte de Hassan voit les demandes de changement.', 403);
/** the screens the photos of this question are kept for (the panel sends them as `data:image/jpeg;base64,…`) */
function photosOf(ctx: Ctx): string[] {
  return ctx.question.photos.filter((x) => x.startsWith('data:image/jpeg;base64,'));
}

/** his last questions of this conversation before this one (Muse's own table), newest first */
async function earlierQuestions(ctx: Ctx, n: number): Promise<string[]> {
  if (n <= 0) return [];
  const { data, error } = await adminDb().from('muse_questions').select('question')
    .eq('staff_id', ctx.me.id).eq('session', ctx.question.session).eq('actor', 'person').neq('id', ctx.question.id)
    .order('created_at', { ascending: false }).limit(n);
  if (error) throw error;
  return ((data || []) as { question: string }[]).map((r) => r.question).reverse();
}

const kind = defineKind<RequestArgs, NotePreview | null>({
  kind: 'request',
  async preview(args) {
    if (!args.request_id) return { preview: null, basis: null };
    const { data, error } = await adminDb().from('muse_requests').select('title, owner_notes, updated_at').eq('id', args.request_id).maybeSingle();
    if (error) throw error;
    if (!data) throw new NotFound();
    const r = data as { title: string; owner_notes: string | null; updated_at: string };
    return { preview: { notes: r.owner_notes, updated_at: r.updated_at, title: r.title }, basis: r.updated_at };
  },
  async basis(p) {
    if (!p.args.request_id) return null;
    const { data, error } = await adminDb().from('muse_requests').select('updated_at').eq('id', p.args.request_id).maybeSingle();
    if (error) throw error;
    return (data as { updated_at?: string } | null)?.updated_at === p.basis ? null : 'la demande';
  },
  steps(p) {
    const db = adminDb();
    return [{
      name: 'request',
      async run(op) {
        if (p.args.request_id) {
          const was = p.preview as NotePreview;
          const notes = appendNote(was.notes, p.args.note ?? '', new Date(p.created_at));
          const { data, error } = await db.from('muse_requests').update({ owner_notes: notes, updated_at: new Date().toISOString() })
            .eq('id', p.args.request_id).eq('updated_at', was.updated_at).select('id');
          if (error) throw error;
          if (data?.length === 1) return { ok: true };
          // nothing changed: already done by a first try, or the request changed meanwhile
          const { data: now } = await db.from('muse_requests').select('owner_notes').eq('id', p.args.request_id).maybeSingle();
          return (now as { owner_notes?: string } | null)?.owner_notes === notes
            ? { ok: true } : { ok: false, code: 'changed', error: 'La demande a changé depuis la carte.' };
        }
        const row = {
          id: op, staff_id: p.staff_id, action_id: p.id, title: p.args.title, words: p.args.words, summary: p.args.summary || null,
          screen: p.args.screen, place: p.args.place, status: 'nouvelle'
        };
        const ins = await db.from('muse_requests').upsert(row, { onConflict: 'id', ignoreDuplicates: true });
        if (ins.error) throw ins.error;
        const shots = await db.from('muse_request_shots').update({ request_id: op }).eq('action_id', p.id).is('request_id', null);
        if (shots.error) throw shots.error;
        return { ok: true };
      }
    }];
  },
  undo: null,
  never_tainted: true,
  // « revise {summary} »: his edit of Muse's write-up on the card; his own words never change
  revise: (p, patch) => Promise.resolve(typeof patch.summary === 'string' ? { ...p.args, summary: patch.summary.trim().slice(0, 4000) } : p.args),
  card: (p) => requestCard(p)
});

/** the `request` card (§22.4): « Demande de changement : {titre} » → « Envoyer au développeur » */
export function requestCard(p: Proposal<RequestArgs, NotePreview | null>): RequestCard {
  return {
    ...baseOf(p), type: 'request',
    title: p.args.request_id ? (p.preview as NotePreview | null)?.title ?? p.args.title : p.args.title,
    words: p.args.words, summary: p.args.summary, screen: p.args.screen, shots: p.args.shots,
    request_id: p.args.request_id, note: p.args.note
  };
}

/** `propose_request {title, summary, turns, request_id?, add_note?}` (§22.4) */
export async function proposeRequest(ctx: Ctx, args: Record<string, unknown>): Promise<ToolResult> {
  const request_id = args.request_id == null || args.request_id === '' ? null : args.request_id;
  if (request_id != null && !isUuid(request_id)) return badArgs('request_id: a uuid');
  const note = str(args.add_note, 4000);
  if (request_id && !note) return badArgs('add_note: the note to add to that request');
  const title = str(args.title, 140);
  if (!request_id && !title) return badArgs('title: 1–140 characters');
  const turns = int(args.turns) ?? 1;
  if (turns < 1 || turns > 5) return badArgs('turns: 1–5');
  if (request_id) {
    const { data, error } = await adminDb().from('muse_requests').select('id').eq('id', request_id).eq('staff_id', ctx.me.id).maybeSingle();
    if (error) throw error;
    if (!data) return refuse('not_found', 'No such request of this person.');
  }
  const photos = request_id ? [] : photosOf(ctx);
  const r: RequestArgs = {
    title: title ?? '', words: wordsOf(await earlierQuestions(ctx, turns - 1), ctx.question.text),
    summary: str(args.summary, 4000) ?? '', screen: screenOf(ctx.where?.path), place: placeOf(ctx.where),
    request_id, note, shots: photos.length
  };
  // the engine's one path (E3): a question that read words its asker did not write sends no change request (§10.4,
  // §22.5), 5 proposals at most, the row, the card
  const out = await propose(ctx, kind, r, request_id ? { request_id } : {});
  const id = (out.model as { proposal_id?: string }).proposal_id;
  if (id && photos.length) {
    const { error } = await adminDb().from('muse_request_shots')
      .insert(photos.map((d) => ({ action_id: id, mime: 'image/jpeg', data: d.slice(d.indexOf(',') + 1) })));
    if (error) throw error;
  }
  return out;
}

/** a request as the list shows it (the panel and `my_requests`) */
const COLS = 'id, title, status, words, summary, screen, owner_notes, dev_notes, created_at, updated_at, done_at';

/** `my_requests {status?}`: his requests, newest first (20) */
export async function myRequests(ctx: Ctx, args: Record<string, unknown>): Promise<ToolResult> {
  const status = args.status == null || args.status === '' ? null : STATUSES.find((s) => s === args.status);
  if (status === undefined) return badArgs(`status: ${STATUSES.join(', ')}`);
  let q = adminDb().from('muse_requests').select('id, title, status, owner_notes, dev_notes, created_at, updated_at, done_at')
    .eq('staff_id', ctx.me.id).order('created_at', { ascending: false }).limit(21);
  if (status) q = q.eq('status', status);
  const { data, error } = await q;
  if (error) throw error;
  const rows = (data || []) as Record<string, unknown>[];
  return { model: { ok: true, requests: rows.slice(0, 20), ...(rows.length > 20 ? { more: true } : {}) } };
}

export const TOOLS: Tool[] = [
  {
    name: 'propose_request', pack: ['admin'],
    description: 'Prepares a change request for the app\'s developer from the owner\'s own words (a card he sends). Or, with request_id + add_note, a note added to one already sent.',
    params: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '≤ 140 characters' },
        summary: { type: 'string', description: 'your write-up of what he wants (he can edit it on the card)' },
        turns: { type: 'integer', minimum: 1, maximum: 5, description: 'how many of his last questions hold the request (his words are copied as written)' },
        request_id: { type: 'string' },
        add_note: { type: 'string' }
      }
    },
    offered: () => true,
    run: proposeRequest
  },
  {
    name: 'my_requests', pack: ['admin'],
    description: 'The owner\'s change requests: title, status (nouvelle, en_cours, faite, refusee), dates, his notes, the developer\'s notes.',
    params: { type: 'object', properties: { status: { type: 'string', enum: [...STATUSES] } } },
    offered: () => true,
    run: myRequests
  }
];

/** `{action:'requests'}` / `{action:'request_note', id, notes}` (the panel's ⋯, the admin only) */
export const run: ActionRun = async (b, x) => {
  const me = await caller(x.req);
  const { data: admin, error } = await me.db.rpc('muse_is_admin');
  if (error) throw error;
  if (admin !== true) notAdmin();
  const db = adminDb();
  if (b.action === 'request_note') {
    if (!isUuid(b.id)) fail('not_found', 'Cette demande n’existe pas.', 404);
    const notes = typeof b.notes === 'string' ? b.notes.trim().slice(0, 8000) : '';
    const { data, error: e } = await db.from('muse_requests').update({ owner_notes: notes || null, updated_at: new Date().toISOString() })
      .eq('id', b.id).eq('staff_id', me.id).select(COLS);
    if (e) throw e;
    if (!data?.length) fail('not_found', 'Cette demande n’existe pas.', 404);
    return json({ ok: true, request: data[0] });
  }
  const { data, error: e } = await db.from('muse_requests').select(COLS).eq('staff_id', me.id).order('created_at', { ascending: false }).limit(100);
  if (e) throw e;
  const rows = (data || []) as { id: string }[];
  const shots = rows.length
    ? await db.from('muse_request_shots').select('request_id').in('request_id', rows.map((r) => r.id))
    : { data: [], error: null };
  if (shots.error) throw shots.error;
  const n = new Map<string, number>();
  for (const s of (shots.data || []) as { request_id: string }[]) n.set(s.request_id, (n.get(s.request_id) || 0) + 1);
  return json({ ok: true, requests: rows.map((r) => ({ ...r, shots: n.get(r.id) || 0 })) });
};
