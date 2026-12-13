/* ✨ Muse: one question to the server function `muse` and the stream of its answer (contract §6). The function answers
   `text/event-stream`: each event is `event: <type>\ndata: <one JSON line>\n\n`, `: ping` every 10 s; a refusal before the
   stream starts is plain JSON with its HTTP status. Read with fetch + getReader (an EventSource cannot POST); the service
   worker never touches a POST. The reader (sseReader) is pure: tested in stream.test.ts with chunks split anywhere. */
import { MUSE_EVENTS, type MuseAsk, type MuseEvent, type MuseRefusal } from '../../shared/muse/events';
import type { Card } from '../../shared/muse/cardTypes';
import { SUPABASE_URL, SUPABASE_KEY } from '../../lib/config';
import { sb } from '../../data/auth';
import { guardedFetch } from '../../data/client';
import { withLimit } from '../../data/clock';

export type Event = MuseEvent<Card>;
const TYPES: ReadonlySet<string> = new Set(MUSE_EVENTS);

/** one block of lines (between two blank lines) → its event; a comment (`: ping`), an unknown type or data that is not
    one JSON object is skipped: the answer goes on with the next event */
function eventOf(block: string): Event | null {
  let type = '';
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (!line || line.startsWith(':')) continue;
    const i = line.indexOf(':');
    const field = i < 0 ? line : line.slice(0, i);
    const value = i < 0 ? '' : line.slice(i + 1).replace(/^ /, '');
    if (field === 'event') type = value.trim();
    else if (field === 'data') data.push(value);
  }
  if (!TYPES.has(type) || !data.length) return null;
  try {
    const parsed: unknown = JSON.parse(data.join('\n'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? ({ event: type, data: parsed } as Event) : null;
  } catch { return null; }
}

export interface SseReader {
  /** a piece of the stream as it came (split anywhere, even inside a line): the events it completes */
  push(chunk: string): Event[];
  /** the stream closed: an event written without its blank line is still read */
  end(): Event[];
}
export function sseReader(): SseReader {
  let buf = '';
  const take = (all: boolean): Event[] => {
    // \r\n and \r end a line too; a \r at the very end may be the first half of a \r\n: it waits for the next piece
    const keepCr = !all && buf.endsWith('\r');
    let text = (keepCr ? buf.slice(0, -1) : buf).replace(/\r\n?/g, '\n');
    const out: Event[] = [];
    let cut = text.indexOf('\n\n');
    while (cut >= 0) {
      const e = eventOf(text.slice(0, cut));
      if (e) out.push(e);
      text = text.slice(cut + 2);
      cut = text.indexOf('\n\n');
    }
    if (all) { const e = eventOf(text); if (e) out.push(e); text = ''; }
    buf = text + (keepCr ? '\r' : '');
    return out;
  };
  return { push: (chunk) => { buf += chunk; return take(false); }, end: () => take(true) };
}

/** how a question ended for the app: the stream closed after `done`; closed without it (the network, the platform);
    refused before the stream (plain JSON); stopped by « Arrêter » (our own abort) */
export type AskEnd =
  | { kind: 'ended' }
  | { kind: 'cut' }
  | { kind: 'refused'; fault: MuseRefusal; status: number }
  | { kind: 'stopped' };

/** what a refusal that is not ours looks like (a gateway's HTML page, an empty body): « Muse a un problème » */
function refusalOf(d: unknown, status: number): MuseRefusal {
  const r = (d && typeof d === 'object' ? d : {}) as Partial<MuseRefusal>;
  return { ok: false, code: typeof r.code === 'string' && r.code ? r.code : 'server', error: typeof r.error === 'string' ? r.error : `HTTP ${status}`,
    ...(typeof r.retry_after === 'number' ? { retry_after: r.retry_after } : {}), ...(typeof r.ref === 'string' ? { ref: r.ref } : {}) };
}

/** asks the question (only the new one: the history is the server's) and hands each event over as it comes */
export async function askMuse(body: MuseAsk, onEvent: (e: Event) => void, signal: AbortSignal): Promise<AskEnd> {
  const s = (await withLimit(sb.auth.getSession(), 10000).catch(() => ({ data: { session: null } }))).data.session;
  let res: Response;
  try {
    res = await guardedFetch(`${SUPABASE_URL}/functions/v1/muse`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${s?.access_token || SUPABASE_KEY}`, 'content-type': 'application/json', accept: 'text/event-stream' },
      body: JSON.stringify(body),
      signal
    });
  } catch {
    return signal.aborted ? { kind: 'stopped' } : { kind: 'cut' };
  }
  if (!(res.headers.get('content-type') || '').includes('text/event-stream') || !res.body) {
    let d: unknown = null;
    try { d = await res.json(); } catch { /* not JSON: a gateway's page */ }
    return { kind: 'refused', fault: refusalOf(d, res.status), status: res.status };
  }
  const reader = res.body.getReader();
  const words = new TextDecoder();
  const sse = sseReader();
  let done = false;
  const hand = (list: Event[]) => { for (const e of list) { if (e.event === 'done') done = true; onEvent(e); } };
  try {
    for (;;) {
      const { value, done: closed } = await reader.read();
      if (closed) break;
      hand(sse.push(words.decode(value, { stream: true })));
    }
    hand(sse.push(words.decode()));
    hand(sse.end());
  } catch {
    if (signal.aborted) return { kind: 'stopped' };
    return done ? { kind: 'ended' } : { kind: 'cut' };
  }
  return done ? { kind: 'ended' } : { kind: 'cut' };
}
