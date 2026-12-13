/* ✨ Muse in the conversations: what the strip (ReplyStrip.tsx) and « Pilote automatique » (PilotLog.tsx) ask the
   function `muse` (contract §21.4, errata 1 and 10), through the app's own `callFn`. A refusal comes back as
   `{ ok: false, code, error }`, never thrown; a network failure throws. The answers' types are the server's
   (supabase/functions/muse/chat/draft.ts, pilot/run.ts), written again here: `src` never imports `supabase`. */
import { callFn } from '../../../data/auth';
import type { Card, StopCard, WhoCard } from '../cardTypes';

/** what the lint flagged in a draft (§21.3): its kind and the words that raised it */
export type LintFlag = 'url' | 'number' | 'amount' | 'day' | 'hour' | 'staff' | 'customer' | 'promise' | 'long' | 'reader';
export interface Flag { flag: LintFlag; words: string }
/** the customer asks to move or cancel his next visit: the strip opens the app's own screen */
export interface ChatAsks { kind: 'move' | 'cancel'; job_id: string; day: string }
/** `chat_draft`'s answer */
export type DraftAnswer =
  | { ok: true; status: 'draft'; id: string; words: string; flags: Flag[]; card: Card | null; asks: ChatAsks | null; replaced: boolean; basis: string }
  | { ok: true; status: 'who'; card: WhoCard }
  | { ok: true; status: 'stop'; card: StopCard | null }
  | { ok: true; status: 'pilot' }
  | { ok: true; status: 'none'; why: 'ours' | 'empty' | 'off' | 'no_phone' | 'error' };
export interface Refusal { ok: false; code?: string; error?: string; retry_after?: number }

/** a conversation: a customer's file (his « Conversation »), or a number (the « Texto entrant » window: the server says
    who it is, « C'est qui ? » for a shared number) */
export interface ChatTarget { customerId: string | null; phone: string | null }
const targetOf = (t: ChatTarget) => (t.customerId ? { customer_id: t.customerId } : { phone: t.phone });
const muse = <T>(body: Record<string, unknown>, ms?: number) => callFn<T>('muse', body, ms) as Promise<(T & { ok: true }) | Refusal>;

/** the draft of the newest inbound text (§21.2); `again` = « Refaire »; `pick` = the customer chosen on « C'est qui ? » */
export const chatDraft = (t: ChatTarget, o: { again?: boolean; pick?: string } = {}) =>
  muse<DraftAnswer>({ action: 'chat_draft', ...(o.pick ? { customer_id: o.pick, ...(t.phone ? { phone: t.phone } : {}) } : targetOf(t)), ...(o.again ? { again: true } : {}) }, 40000);
/** the conversation held while it is open (errata 1): `pilot` = « Muse (auto) » holds it now */
export const chatHold = (t: ChatTarget, on: boolean) => muse<{ held: boolean; pilot: boolean }>({ action: 'chat_draft', ...targetOf(t), hold: on }, 15000);
/** the words the window sent (edited or not) */
export const chatSent = (id: string, words: string) => muse<{ told: boolean }>({ action: 'chat_sent', id, words });
/** « Ignorer » */
export const chatIgnore = (id: string) => muse<Record<string, never>>({ action: 'chat_ignore', id });
/** « Pause Muse pour ce client » (the owner): the pilot leaves this number 12 h */
export const pilotPause = (t: ChatTarget) => muse<{ until: string }>({ action: 'pilot_pause', ...targetOf(t) });

/* ———————————— « Pilote automatique » (the owner) ———————————— */

/** how a pilot's run ended (§21.5) */
export type Outcome =
  | 'replied' | 'booked' | 'handoff' | 'shadow' | 'quiet' | 'capped' | 'budget' | 'unverified' | 'human' | 'off' | 'bot_off'
  | 'unknown_number' | 'sms_off' | 'busy' | 'error' | 'second_read';
export const OUTCOMES: readonly Outcome[] = ['replied', 'booked', 'handoff', 'shadow', 'quiet', 'capped', 'budget', 'unverified', 'human', 'off', 'bot_off', 'unknown_number', 'sms_off', 'busy', 'error', 'second_read'];
export interface PilotRun {
  id: string; at: string; customer_id: string | null; name: string | null;
  /** GoHighLevel's words it answered (« [texto reçu] » until it read them) */
  words: string;
  outcome: Outcome | null;
  /** a hand-off's reason (`lint:url,amount` = the flags), `reply` / `book` of a trial, `pause`, `time`… */
  reason: string | null;
  /** the exact words sent, or that would have been */
  sent: string | null;
  job_id: string | null;
  running: boolean;
}
export interface PilotList { ok: true; mode: 'off' | 'shadow' | 'on'; shadow_since: string | null; runs: PilotRun[]; stops: StopCard[]; more: boolean }
export const pilotRuns = (before?: string) => muse<PilotList>({ action: 'pilot', ...(before ? { before } : {}) });
/** the days of « Essai » so far (`chat.auto.shadow_since`) */
export const trialDays = (since: string | null, now = Date.now()): number => (since ? Math.max(0, Math.floor((now - Date.parse(since)) / 86_400_000)) : 0);

/* ———————————— the op a draft's words leave with (errata 10) ———————————— */

/** Muse's namespace (supabase/functions/muse/ops.ts: never changed) */
const NS_MUSE = 'b1d5a0c2-7f3e-5c4b-9a61-6d7573650031';
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** UUID version 5 (RFC 4122 §4.3, SHA-1) of `name` in Muse's namespace: the server's opOf, written again */
async function uuidV5(name: string): Promise<string> {
  const ns = NS_MUSE.replace(/-/g, '');
  const text = new TextEncoder().encode(name);
  const data = new Uint8Array(16 + text.length);
  for (let i = 0; i < 16; i++) data[i] = parseInt(ns.slice(2 * i, 2 * i + 2), 16);
  data.set(text, 16);
  const b = new Uint8Array(await crypto.subtle.digest('SHA-1', data)).slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = hex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
/** the op of a draft's words: opOf(draft, 'send:' + sha256(words)); other words = another op, the same words tried again
    after a lost answer = the same op (the server sends them once) */
export async function sendOp(draft: string, words: string): Promise<string> {
  const sha = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(words.trim()))));
  return uuidV5(`${draft.toLowerCase()}:send:${sha}`);
}
