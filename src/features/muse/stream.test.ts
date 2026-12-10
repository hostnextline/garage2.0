/* ✨ Muse: the stream of an answer (contract §6, §15.1): chunks split anywhere, `: ping`, a broken line, the end, and
   askMuse against a pretend server (a refusal before the stream, a cut, « Arrêter »). */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { sseReader, askMuse, type Event } from './stream';
import type { MuseAsk } from '../../shared/muse/events';

const wire = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const STREAM = [
  ': ping\n\n',
  wire('start', { qid: 'q1', session: 's1' }),
  wire('status', { step: 'tool', tool: 'agenda', words: 'Je regarde l’agenda de mardi…' }),
  wire('delta', { text: 'Bonjour ' }),
  wire('delta', { text: 'Hassan, voici « mardi » : 3 rendez-vous.' }),
  wire('card', { card: { type: 'day_map', day: '2026-12-15' } }),
  wire('done', { qid: 'q1', finish: 'stop' })
].join('');

function readAll(chunks: string[]): Event[] {
  const r = sseReader();
  return [...chunks.flatMap((c) => r.push(c)), ...r.end()];
}
const types = (list: Event[]) => list.map((e) => e.event);

describe('the stream of an answer, read piece by piece', () => {
  it('whole: every event in order, the ping skipped', () => {
    const got = readAll([STREAM]);
    expect(types(got)).toEqual(['start', 'status', 'delta', 'delta', 'card', 'done']);
    expect(got[3]).toEqual({ event: 'delta', data: { text: 'Hassan, voici « mardi » : 3 rendez-vous.' } });
  });
  it('split at every single character: the same events', () => {
    expect(readAll(STREAM.split(''))).toEqual(readAll([STREAM]));
  });
  it('split at random places (inside a line, inside the JSON, between the two new lines): the same events', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const cuts: string[] = [];
      let i = 0, n = seed;
      while (i < STREAM.length) { n = (n * 7919 + 13) % 97; const len = 1 + (n % 23); cuts.push(STREAM.slice(i, i + len)); i += len; }
      expect(readAll(cuts)).toEqual(readAll([STREAM]));
    }
  });
  it('\\r\\n line ends, even when a piece ends between the \\r and the \\n', () => {
    const crlf = STREAM.replace(/\n/g, '\r\n');
    expect(readAll([crlf])).toEqual(readAll([STREAM]));
    const at = crlf.indexOf('\r\n\r\n') + 1;
    expect(readAll([crlf.slice(0, at), crlf.slice(at)])).toEqual(readAll([STREAM]));
  });
  it('a broken line (data that is not JSON, an unknown event, no data) is skipped and the rest still comes', () => {
    const got = readAll([
      'event: delta\ndata: {"text": "coup\n\n',
      'event: surprise\ndata: {"x":1}\n\n',
      'event: delta\n\n',
      'event: delta\ndata: [1,2]\n\n',
      wire('delta', { text: 'suite' })
    ]);
    expect(got).toEqual([{ event: 'delta', data: { text: 'suite' } }]);
  });
  it('the last event written without its blank line is read when the stream ends', () => {
    const r = sseReader();
    expect(r.push('event: done\ndata: {"qid":"q1","finish":"stop"}')).toEqual([]);
    expect(r.end()).toEqual([{ event: 'done', data: { qid: 'q1', finish: 'stop' } }]);
  });
  it('a data line split over two data: fields is joined (the SSE rule)', () => {
    expect(readAll(['event: delta\ndata: {"text":\ndata: "a"}\n\n'])).toEqual([{ event: 'delta', data: { text: 'a' } }]);
  });
});

/* ---------- askMuse against a pretend server ---------- */
vi.mock('../../data/auth', () => ({ sb: { auth: { getSession: async () => ({ data: { session: { access_token: 'tok-1' } } }) } } }));
const sent: { url: string; init: RequestInit }[] = [];
vi.mock('../../data/client', () => ({ guardedFetch: (url: string, init: RequestInit) => { sent.push({ url, init }); return reply(url, init); } }));
let reply: (url: string, init: RequestInit) => Promise<Response> = async () => new Response(null);
afterEach(() => { sent.length = 0; });

const ASK: MuseAsk = { action: 'ask', session: 's1', question: 'Mardi ?', lang: 'fr', base: 'https://app/' };
const sse = (body: BodyInit) => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream; charset=utf-8' } });
function chunked(parts: string[], o: { breakAfter?: boolean } = {}): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) { for (const p of parts) c.enqueue(enc.encode(p)); if (o.breakAfter) c.error(new TypeError('network')); else c.close(); }
  });
}

describe('askMuse', () => {
  it('sends the question with the person’s session, POST, and hands each event over as it comes', async () => {
    reply = async () => sse(chunked([STREAM.slice(0, 50), STREAM.slice(50)]));
    const got: Event[] = [];
    const end = await askMuse(ASK, (e) => got.push(e), new AbortController().signal);
    expect(end).toEqual({ kind: 'ended' });
    expect(types(got)).toEqual(['start', 'status', 'delta', 'delta', 'card', 'done']);
    expect(sent[0].url).toMatch(/\/functions\/v1\/muse$/);
    expect(sent[0].init.method).toBe('POST');
    expect((sent[0].init.headers as Record<string, string>).authorization).toBe('Bearer tok-1');
    expect(JSON.parse(String(sent[0].init.body))).toEqual(ASK);
  });
  it('a refusal before the stream (plain JSON with its HTTP status): its code, words and seconds to wait', async () => {
    reply = async () => new Response(JSON.stringify({ ok: false, code: 'busy', error: 'Muse est occupé.', retry_after: 12 }), { status: 429, headers: { 'content-type': 'application/json' } });
    expect(await askMuse(ASK, () => undefined, new AbortController().signal))
      .toEqual({ kind: 'refused', status: 429, fault: { ok: false, code: 'busy', error: 'Muse est occupé.', retry_after: 12 } });
  });
  it('a gateway page that is not JSON: « server » with the HTTP status', async () => {
    reply = async () => new Response('<html>Bad gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } });
    expect(await askMuse(ASK, () => undefined, new AbortController().signal))
      .toEqual({ kind: 'refused', status: 502, fault: { ok: false, code: 'server', error: 'HTTP 502' } });
  });
  it('the stream closing before `done`: cut, the words so far handed over', async () => {
    reply = async () => sse(chunked([wire('start', { qid: 'q1', session: 's1' }), wire('delta', { text: 'Bon' })]));
    const got: Event[] = [];
    expect(await askMuse(ASK, (e) => got.push(e), new AbortController().signal)).toEqual({ kind: 'cut' });
    expect(types(got)).toEqual(['start', 'delta']);
  });
  it('the network breaking in the middle: cut', async () => {
    reply = async () => sse(chunked([wire('delta', { text: 'Bon' })], { breakAfter: true }));
    expect(await askMuse(ASK, () => undefined, new AbortController().signal)).toEqual({ kind: 'cut' });
  });
  it('no network at all: cut (« Réessayer »)', async () => {
    reply = async () => { throw new TypeError('Failed to fetch'); };
    expect(await askMuse(ASK, () => undefined, new AbortController().signal)).toEqual({ kind: 'cut' });
  });
  it('« Arrêter » (our own abort) in the middle of the stream: stopped, nothing more handed over', async () => {
    const ctl = new AbortController();
    let feed!: ReadableStreamDefaultController<Uint8Array>;
    reply = async (_u, init) => {
      const body = new ReadableStream<Uint8Array>({ start(c) { feed = c; init.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError'))); } });
      return sse(body);
    };
    const got: Event[] = [];
    const p = askMuse(ASK, (e) => got.push(e), ctl.signal);
    await vi.waitFor(() => expect(feed).toBeDefined());
    feed.enqueue(new TextEncoder().encode(wire('delta', { text: 'Bon' })));
    await vi.waitFor(() => expect(got).toHaveLength(1));
    ctl.abort();
    expect(await p).toEqual({ kind: 'stopped' });
    expect(got).toHaveLength(1);
  });
});
