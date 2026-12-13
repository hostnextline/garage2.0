// The request to Meta (contract §5.2): Chat Completions `POST {MUSE_BASE}/chat/completions`, streamed (or not, for the
// drafts of §21.4), `store: false`. The stream is read as Meta really sends it (fixtures/README.md, recorded 2026-12-10;
// tests/fixtures/meta-stream.txt): `data: {chunk}` lines and a blank line, `data: [DONE]` at the end; text by pieces;
// tool calls by `index` (the first piece has `id` and the name, the next ones only argument fragments); `usage` on the
// chunk that carries `finish_reason`. An `{"error": …}` line, a close without `finish_reason`, or `function_call` = cut,
// what came is kept. Owner: E1. No import: the app's unit tests read this file (the network part uses only `fetch`).

import type { MetaUsage } from './cost.ts';

export type Effort = 'low' | 'medium' | 'high';
export type ContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
export interface ToolCall { id: string; name: string; arguments: string }
export type MetaMessage =
  | { role: 'developer' | 'user'; content: string | ContentPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[] }
  | { role: 'tool'; tool_call_id: string; content: string };
export interface MetaTool { type: 'function'; function: { name: string; description: string; parameters: unknown } }

/** what one request says (§5.2) */
export interface RoundInput {
  messages: MetaMessage[];
  tools?: MetaTool[];
  effort: Effort;
  /** `his-muse-v2` (questions), `his-muse-chat-v2` (drafts), `his-muse-pilot-v2` (the pilot): never per person */
  cacheKey: string;
  /** sha256(staff id + MUSE_SALT), 32 hex; drafts and the pilot: the customer's (§12) */
  safety: string;
  stream: boolean;
  /** `max_completion_tokens` (reasoning included): 8000, or less for a short call (the pilot's second read, errata 15) */
  max?: number;
  /** `response_format: { type: 'json_object' }` (the pilot's second read, ERRATA 19: accepted by the real Muse Spark) */
  format?: 'json_object';
}

/** how a round ended: Meta's finish, or `cut` (a broken stream, an error line, a close without finish, `function_call`) */
export type RoundFinish = 'stop' | 'length' | 'tool_calls' | 'content_filter' | 'cut';
export interface RoundOutput { text: string; calls: ToolCall[]; finish: RoundFinish; usage: MetaUsage | null }

/** a refusal of Meta's (or of the way to it), in our codes (§5.1): `muse_key`, `muse_billing`, `busy`, `muse_down`,
    `timeout`, `photo_refused`; `retry_after` in seconds for `busy` */
export class MetaFault extends Error {
  constructor(public code: string, public status: number, message: string, public retry_after?: number) { super(message); }
}

const env = (name: string): string | undefined => (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(name);

/** the model (§2): `MUSE_MODEL` or `muse-spark-1.3`; an id holding « contributor » is refused (Meta trains on those
    requests: our customers) */
export function museModel(id: string | undefined = env('MUSE_MODEL')): string {
  const m = (id || '').trim() || 'muse-spark-1.3';
  if (/contributor/i.test(m)) throw new MetaFault('muse_model', 500, 'Ce modèle de Muse est refusé : Meta apprendrait sur nos clients.');
  return m;
}

/** the request's body (§5.2); never `temperature`, `top_p`, `stop`, `n`, `logprobs`, penalties, `tool_choice` */
export function requestBody(model: string, x: RoundInput): Record<string, unknown> {
  const body: Record<string, unknown> = { model, stream: x.stream };
  if (x.stream) body.stream_options = { include_usage: true };
  body.messages = x.messages;
  if (x.tools?.length) { body.tools = x.tools; body.parallel_tool_calls = true; }
  body.reasoning_effort = x.effort;
  body.max_completion_tokens = x.max ?? 8000;
  if (x.format) body.response_format = { type: x.format };
  body.store = false;
  body.prompt_cache_key = x.cacheKey;
  body.safety_identifier = x.safety;
  return body;
}

/** the first 32 hex of sha256(seed + salt): who asks, for Meta's abuse checks, never a name (§12) */
export async function safetyId(seed: string, salt: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed + salt));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

type Chunk = {
  choices?: { delta?: { content?: string | null; refusal?: string | null; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string | null }[];
  usage?: MetaUsage | null;
  error?: unknown;
};

/** reads Meta's stream piece by piece, whatever the pieces' cut (a line split anywhere); `onText` gets the words as they
    come (`delta.content`, and `delta.refusal`: shown as the answer); reasoning is never kept */
export class StreamReader {
  private buf = '';
  private text = '';
  private calls: { id: string; name: string; arguments: string }[] = [];
  private finish: string | null = null;
  private usage: MetaUsage | null = null;
  private broken = false;
  private ended = false;
  constructor(private onText: (t: string) => void = () => {}) {}

  /** a piece of the body as received */
  push(piece: string): void {
    this.buf += piece;
    let i: number;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, '');
      this.buf = this.buf.slice(i + 1);
      this.line(line);
    }
  }

  private line(line: string): void {
    if (this.ended || this.broken || !line.startsWith('data:')) return;     // blank lines, `: comments`, `event:` lines
    const data = line.slice(5).trim();
    if (data === '[DONE]') { this.ended = true; return; }
    let c: Chunk;
    try { c = JSON.parse(data) as Chunk; } catch { this.broken = true; return; }
    if (c.error) { this.broken = true; return; }
    if (c.usage) this.usage = c.usage;
    const ch = c.choices?.[0];
    if (!ch) return;
    const d = ch.delta || {};
    for (const words of [d.content, d.refusal]) {
      if (typeof words === 'string' && words) { this.text += words; this.onText(words); }
    }
    for (const t of d.tool_calls || []) {
      const at = typeof t.index === 'number' ? t.index : this.calls.length;
      const call = this.calls[at] ??= { id: '', name: '', arguments: '' };
      if (t.id) call.id = t.id;
      if (t.function?.name) call.name += t.function.name;
      if (typeof t.function?.arguments === 'string') call.arguments += t.function.arguments;
    }
    if (ch.finish_reason) this.finish = ch.finish_reason;
  }

  /** the round as it stands (call it when the body ended, or was cut) */
  end(): RoundOutput {
    if (this.buf.trim()) { this.line(this.buf.replace(/\r$/, '')); this.buf = ''; }
    const calls = this.calls.filter(Boolean).map((c, i) => ({ id: c.id || `call_${i}`, name: c.name, arguments: c.arguments }));
    return { text: this.text, calls, finish: finishOf(this.broken ? null : this.finish), usage: this.usage };
  }
}

function finishOf(f: string | null): RoundFinish {
  return f === 'stop' || f === 'length' || f === 'tool_calls' || f === 'content_filter' ? f : 'cut';
}

/** a non-streamed answer (`stream: false`, the drafts) read the same way */
export function readAnswer(d: unknown): RoundOutput {
  const c = (d || {}) as { choices?: { message?: { content?: string | null; refusal?: string | null; tool_calls?: { id: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string }[]; usage?: MetaUsage };
  const ch = c.choices?.[0];
  const m = ch?.message || {};
  const calls = (m.tool_calls || []).map((t, i) => ({ id: t.id || `call_${i}`, name: t.function?.name || '', arguments: t.function?.arguments || '' }));
  return { text: (m.content || '') + (m.refusal || ''), calls, finish: finishOf(ch?.finish_reason ?? null), usage: c.usage ?? null };
}

/** Meta's HTTP status → our refusal (§5.1, §5.2); `photos` = the request carried pictures (400 / 413 = the picture) */
export function faultOf(status: number, retryAfter: number | null, photos: boolean): MetaFault {
  if (status === 401 || status === 403) return new MetaFault('muse_key', 502, 'Meta refuse la clé de Muse.');
  if (status === 402) return new MetaFault('muse_billing', 502, 'Le compte Meta de Muse n’a plus de crédit.');
  // at most 60 s: a longer wait would read as the person's own hourly brake in the panel (« Réessaie vers {heure} »)
  if (status === 429 || status === 503) return new MetaFault('busy', 429, 'Muse est occupé. Réessaie dans un instant.', Math.min(60, Math.max(1, Math.ceil(retryAfter ?? 10))));
  if ((status === 400 || status === 413) && photos) return new MetaFault('photo_refused', 502, 'Meta a refusé cette photo.');
  return new MetaFault('muse_down', 502, 'Muse ne répond pas pour l’instant.');
}

/** `Retry-After` in seconds (a number or an HTTP date); null when absent */
export function retryAfterOf(h: string | null, now = Date.now()): number | null {
  if (!h) return null;
  const s = Number(h);
  if (Number.isFinite(s)) return Math.max(0, s);
  const at = Date.parse(h);
  return Number.isNaN(at) ? null : Math.max(0, (at - now) / 1000);
}

/** where and how to reach Meta (the function's secrets: `MUSE_BASE`, `MUSE_KEY`, `MUSE_MODEL`) */
export interface MetaConfig { base: string; key: string; model: string }
export function metaConfig(): MetaConfig {
  return { base: (env('MUSE_BASE') || 'https://api.meta.ai/v1').replace(/\/+$/, ''), key: env('MUSE_KEY') || '', model: museModel() };
}

/** what a round may be told while it runs: the words as they come, the abort (« Arrêter », the time limit), and when it
    must have answered by */
export interface RoundHooks { onText?: (t: string) => void; signal?: AbortSignal; deadline: number; sleep?: (ms: number) => Promise<void> }

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** ERRATA 24: Meta's burst limit (real Meta, 2026-12-11: 429 « Your traffic to this model increased too quickly » at 30
    parallel calls) comes WITHOUT Retry-After: waited once 2 to 4 s, at random so that callers refused together do not come
    back together */
export const burstWait = (random: () => number = Math.random): number => 2000 + Math.round(random() * 2000);
const hasPhotos = (x: RoundInput) => x.messages.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url'));

/** one round with Meta: the request (429 / 503 waited once when Retry-After ≤ 5 s, or 2–4 s when it says none — ERRATA 24;
    500 tried again once after 1 s; the others never; a wait that would pass the deadline is not waited), then the answer
    read (streamed or not). A refusal before any word → MetaFault; a stream cut after it
    started → `finish: 'cut'` with what came (an abort says it through `signal.aborted`) */
export async function round(cfg: MetaConfig, x: RoundInput, h: RoundHooks): Promise<RoundOutput> {
  if (!cfg.key) throw new MetaFault('muse_key', 502, 'La clé de Muse (MUSE_KEY) n’est pas posée.');
  const sleep = h.sleep ?? pause;
  const body = JSON.stringify(requestBody(cfg.model, x));
  let res: Response | null = null;
  let signal: AbortSignal | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const left = h.deadline - Date.now();
    if (left <= 0) throw new MetaFault('timeout', 504, 'Muse a pris trop de temps.');
    signal = AbortSignal.any([AbortSignal.timeout(left), ...(h.signal ? [h.signal] : [])]);
    try {
      res = await fetch(`${cfg.base}/chat/completions`, {
        method: 'POST', body, signal,
        headers: { authorization: `Bearer ${cfg.key}`, 'content-type': 'application/json', accept: x.stream ? 'text/event-stream' : 'application/json' }
      });
    } catch (e) {
      if (h.signal?.aborted) return { text: '', calls: [], finish: 'cut', usage: null };
      const name = (e as Error)?.name;
      throw new MetaFault(name === 'TimeoutError' ? 'timeout' : 'muse_down', name === 'TimeoutError' ? 504 : 502, 'Muse ne répond pas pour l’instant.');
    }
    if (res.ok) break;
    const wait = retryAfterOf(res.headers.get('retry-after'));
    await res.body?.cancel();
    const busy = res.status === 429 || res.status === 503;
    const again = attempt === 0 && ((busy && (wait == null || wait <= 5)) || res.status === 500);
    if (!again) throw faultOf(res.status, wait, hasPhotos(x));
    const ms = res.status === 500 ? 1000 : wait == null ? burstWait() : Math.ceil(wait * 1000);
    // the round's own deadline (the second read's 15 s, the question's time): never waited past it
    if (Date.now() + ms >= h.deadline - 250) throw faultOf(res.status, wait ?? ms / 1000, hasPhotos(x));
    await sleep(ms);
  }
  if (!res?.ok) throw faultOf(res?.status ?? 502, null, hasPhotos(x));
  if (!x.stream) {
    try { return readAnswer(await res.json()); }
    catch { return { text: '', calls: [], finish: 'cut', usage: null }; }
  }
  const reader = new StreamReader(h.onText);
  const dec = new TextDecoder();
  const r = res.body!.getReader();
  // an abort (« Arrêter », the time limit) ends the reading at once, whatever the body does
  signal?.addEventListener('abort', () => { r.cancel().catch(() => {}); }, { once: true });
  try {
    for (;;) {
      const { value, done } = await r.read();
      if (done) break;
      reader.push(dec.decode(value, { stream: true }));
    }
  } catch { /* cut (« Arrêter », the time limit, the network): what came is kept */ }
  return reader.end();
}
