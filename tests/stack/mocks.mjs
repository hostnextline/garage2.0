// Fake outside services for the tests (port 8021): GoHighLevel, Stripe, TomTom, OSRM, NHTSA vPIC, Meta (Muse), Photon. They
// answer like the real ones and keep a log of every call (GET /log, POST /log/clear) so the tests can check what would have
// been sent.
// Maps (« Vraies routes »): TomTom's routing (« Je pars ») and Matrix v2 (the planner's times: POST /tomtom/routing/matrix/2,
// at most 100 cells, HTTP 200 even when a cell fails, each cell its own `detailedError`), OSRM's route and table. Their times
// follow one made-up road (roadKm below) and differ on purpose from the planner's straight-line estimate, between TomTom's
// three hours (11 h 30, 8 h ×1.5, 17 h ×1.8: read in `departAt`), and between the two directions of a trip (+2 min going
// north), so a test can tell which one was used. Each Matrix request is logged { svc: 'tomtom', kind: 'matrix', origins,
// destinations, cells, departAt, traffic, inflight (requests being answered at that moment, this one included) }; each OSRM
// table { svc: 'osrm', kind: 'table', points, sources, destinations, cells }.
// GET /control?tomtom=ok|fail|refuse|busy|noroad|cells: TomTom answers, or 503, 403 (the key refused), 429, « no road » for
// every cell (HTTP 200, NO_ROUTE_FOUND), or every Matrix cell failed with TomTom's own trouble (HTTP 200,
// COMPUTATION_TIMEOUT: not « no road », nothing usable). ?osrm=ok|fail (503). ?tomtom_ms=N: each TomTom answer after N ms.
// ?noroad=lat,lng[;lat,lng…]: no road to or from those places (100 m), for TomTom AND OSRM (an island); ?noroad= clears.
// A TomTom key other than « tt-test » is refused (403), like a key revoked.
// GET /control?ghl=fail makes GoHighLevel refuse the next messages; ?ghl=ok puts it back.
// GET /control?stripe=refunds makes Stripe's list of refunds answer 500, ?stripe=all every Stripe call; ?stripe=refuse makes
// Stripe refuse the key (401, as for a key revoked or mistyped); ?stripe=ok puts it back.
// GET /control?ghl_ms=N makes every GoHighLevel call answer after N ms (0: at once); a call the function gave up on (it closed
// the connection) is logged with `aborted: true` and does nothing; meanwhile each call is logged `ghl-arrived` when it comes.
// GET /control?ghl_msg_ms=N: only the text itself (POST /conversations/messages) answers after N ms (the contact at once):
// a text GoHighLevel took whose answer comes too late (« peut-être parti »); logged `ghl-arrived` at once, like ghl_ms.
// GET /control?ghl_fail=5145550101,4385550102: the texts to those numbers are refused (422 DND), the others go (a
// customer who answered STOP among the day's clients); ?ghl_fail= clears it.
// The customer writes (the tests): POST /ghl/_reply { contactId, body, attachments?, direction?: 'inbound' | 'outbound', at? }
// (an outbound = a person of the garage who answered from GoHighLevel itself; at = its time, ISO, else now); POST
// /ghl/_clear { contactId? } forgets that conversation (or all). The conversation is read newest first, `limit` at most.
// Stripe, as the real one behaves: a card page (Checkout session) is open, complete or expired (POST …/expire), and an
// expired one cannot be paid; the same Idempotency-Key gives back the answer saved the first time (the page as it was
// then), and with other parameters is refused (400 idempotency_error);
// « charge.refunded » carries the charge WITHOUT the list of its refunds (they are read with GET /v1/refunds).
// Each secret key is its own Stripe account: a card page is seen (listed, read, expired) only with the key that made it, and
// it carries `created` (seconds); the list takes created[gte|gt|lte|lt] like Stripe. So what one test file leaves here is
// never in another file's list when that file uses a key of its own. Lists (card pages, refunds) come newest first, a page at
// a time like Stripe's: `limit` (1 to 100, 10 when not said), `starting_after` (the id of the last object of the page before),
// `has_more`.
//   GET /pay/<session>[?twice=1][&replay=1][&quiet=1] the customer pays (twice: two notices; replay: the same notice again;
//                                                     quiet: Stripe's notice never comes)
//   GET /age/<session>?hours=N                       the page was made N hours ago (its `created`)
//   GET /complete/<session>                          paid with a slow means (a bank debit): complete, not paid yet
//   GET /debit-failed/<session>                      that slow payment failed (the bank refused the debit): the page stays
//                                                    complete and unpaid, its payment goes back to requires_payment_method
// A page that is not open has no `url` (null), like Stripe's. GET /v1/payment_intents/<id> gives the payment behind a page
// (its `status`: requires_payment_method while open, processing for a slow means on its way, succeeded, canceled).
//   GET /refund/<session>[?amount=][&status=pending][&twice=1]   the garage gives money back from Stripe's own screens
//   GET /refund-update/<refund>?status=succeeded|failed          Stripe says what became of a refund
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { createHmac, generateKeyPairSync, createSign, randomUUID, randomBytes } from 'node:crypto';

const log = [];
// GitHub's OIDC tickets (backups): a key pair made at start; /github/jwks gives the public key like GitHub does,
// /github/token?repository=…&aud=… gives a ticket signed like GitHub's (the tests ask for good and bad ones)
const gh = generateKeyPairSync('rsa', { modulusLength: 2048 });
const ghJwk = { ...gh.publicKey.export({ format: 'jwk' }), kid: 'test-kid', use: 'sig', alg: 'RS256' };
const b64u = (b) => Buffer.from(b).toString('base64url');
function ghToken({ repository = 'hostnextline/garage2.0-sauvegardes', aud = 'garage2.0-backup', exp = 300, iss = 'https://token.actions.githubusercontent.com', kid = 'test-kid', repository_id, repository_owner_id, event_name = 'schedule' } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  // the repository's numbers (GitHub's tickets carry them) only when the test gives them
  const ids = { ...(repository_id ? { repository_id: String(repository_id) } : {}), ...(repository_owner_id ? { repository_owner_id: String(repository_owner_id) } : {}) };
  // event_name: what started the job, as GitHub says it (« schedule »: the nightly schedule; « workflow_dispatch »: run by hand)
  const body = b64u(JSON.stringify({ iss, aud, repository, ...ids, sub: `repo:${repository}:ref:refs/heads/main`, event_name, iat: now, nbf: now - 5, exp: now + Number(exp) }));
  const sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(gh.privateKey).toString('base64url');
  return `${head}.${body}.${sig}`;
}
const state = { ghl: 'ok', ghlMs: 0, ghlMsgMs: 0, ghlFail: [], stripe: 'ok', sessions: new Map(), refunds: [], idem: new Map(), hook: null, n: 0, chats: new Map(),
  tomtom: 'ok', tomtomMs: 0, osrm: 'ok', osrmBackup: 'ok', noroad: [], ttIn: 0, photon: 'ok' };
// ---- the made-up road of the map services ----
/** km of road between two points (the straight line × 1.25, about Montréal's latitude) */
const roadKm = (a, b) => Math.hypot((b.lng - a.lng) * 78, (b.lat - a.lat) * 111) * 1.25;
/** TomTom's seconds: 4 min to get going + 110 s a km, +2 min going north; × 1.5 at 8 h, × 1.8 at 17 h */
const ttSeconds = (a, b, at = '') => Math.round((240 + roadKm(a, b) * 110 + (b.lat > a.lat ? 120 : 0)) * (/T08:/.test(at) ? 1.5 : /T17:/.test(at) ? 1.8 : 1));
/** OSRM's seconds: 32 km/h, no traffic (the same as its /route answer) */
const osrmSeconds = (a, b) => (roadKm(a, b) / 32) * 3600;
const near = (p, q) => Math.abs(p.lat - q.lat) < 0.001 && Math.abs(p.lng - q.lng) < 0.001;
const island = (a, b) => state.noroad.some((x) => near(x, a) || near(x, b));
/** a road by the streets from (x1, y1) to (x2, y2) ([lng, lat]), without its first point: along the first street (east or
    west) to the corner, then along the second (north or south), a point every 1/40 of each street */
const streets = (x1, y1, x2, y2) => {
  const along = (ax, ay, bx, by) => Array.from({ length: 40 }, (_, i) => [ax + ((bx - ax) * (i + 1)) / 40, ay + ((by - ay) * (i + 1)) / 40]);
  return [...along(x1, y1, x2, y1), ...along(x2, y1, x2, y2)];
};
const chat = (cid) => { if (!state.chats.has(cid)) state.chats.set(cid, []); return state.chats.get(cid); };
const send = (res, code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
const readBody = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => r(b)); });
/** one page of a Stripe list (`all` newest first), as Stripe answers it: limit, starting_after, has_more */
function listPage(res, u, all, url) {
  const asked = u.searchParams.has('limit') ? Number(u.searchParams.get('limit')) : 10;
  if (!Number.isInteger(asked) || asked < 1 || asked > 100) return send(res, 400, { error: { type: 'invalid_request_error', param: 'limit', message: 'This value must be greater than or equal to 1 and less than or equal to 100.' } });
  const after = u.searchParams.get('starting_after');
  let from = 0;
  if (after) {
    const i = all.findIndex((x) => x.id === after);
    if (i < 0) return send(res, 400, { error: { type: 'invalid_request_error', param: 'starting_after', message: `No such object: '${after}'` } });
    from = i + 1;
  }
  return send(res, 200, { object: 'list', url, has_more: from + asked < all.length, data: all.slice(from, from + asked) });
}
/** newest first by `created` (seconds), then the one made last */
const newestFirst = (list) => list.map((x, i) => [x, i]).sort((a, b) => (b[0].created || 0) - (a[0].created || 0) || b[1] - a[1]).map(([x]) => x);
const formParse = (s) => { const o = {}; for (const p of s.split('&').filter(Boolean)) { const [k, v = ''] = p.split('='); o[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' ')); } return o; };

/** a signed notice to the garage's own function, as Stripe sends it */
async function stripeHook(object, type = 'checkout.session.completed', id = 'evt_' + (++state.n)) {
  if (!state.hook) return;
  const event = { id, object: 'event', api_version: '2024-06-20', type, data: { object } };
  const raw = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', state.hook.secret).update(`${t}.${raw}`).digest('hex');
  const r = await fetch('http://127.0.0.1:54331/functions/v1/stripe', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${sig}`, 'content-type': 'application/json' }, body: raw });
  const body = await r.text();
  log.push({ svc: 'stripe-webhook', status: r.status, event: event.id, type, body });
  return { raw, t, sig, status: r.status, id: event.id, body };
}
/** the charge of a paid card page, as « charge.refunded » carries it since Stripe's version 2022-11-15: no `refunds` */
const chargeOf = (s) => ({ id: 'ch_' + s.id, object: 'charge', payment_intent: s.payment_intent, amount: s.amount_total, currency: 'cad', status: 'succeeded',
  amount_refunded: state.refunds.filter((r) => r.payment_intent === s.payment_intent && r.status === 'succeeded').reduce((n, r) => n + r.amount, 0),
  refunded: false, metadata: {} });

// ---- Meta (Muse): POST /meta/v1/chat/completions, the key « mk-test » ----
// Answers EXACTLY like the real stream recorded on live on 2026-12-10 (muse/fixtures of the work folder): `data: <chunk>`
// lines each followed by a blank line, `content-type: text/event-stream`; the first chunk carries delta.role « assistant »
// (with words when there are some); the words come in pieces; each tool call streams by its `index` (its first piece: id
// « call_<hex> », type « function », the name and arguments ""; the next pieces: only index + a piece of the arguments to
// join); `usage` rides ON THE LAST CHUNK, the one with finish_reason; then `data: [DONE]`. No reasoning delta (Meta sends
// none). stream:false → one « chat.completion » (message { content, refusal: null, role, tool_calls? }, logprobs null).
// A request Meta would refuse (no model, no messages, a tool message that answers no call, a call left unanswered) → 400.
// What the next requests answer, in order — POST /control/muse with one turn, a list, or { turns: […] }:
//   { text }                              the words (the default: « Réponse à : <the last question> »)
//   { tools: [{ name, arguments }], text? } tool calls (arguments: an object, or a string sent as it is), words first if any
//   { mode: 'busy' | 'down' | …, retry_after? } that one request answered with that fault (then the next turn)
//   each may carry usage { prompt, cached, completion, reasoning } (else counted from the request) and ms (a wait per chunk);
//   { clear: true } empties the queue.
// GET /control?muse=ok|key|billing|busy|burst|down|server|midstream|slow_first|filter|error_line|nofinish|legacy|refusal: every
// request from now on (until changed): key 401, billing 402 (billing_not_configured, as live said before billing was set),
// busy 429 and down 503 with Retry-After (muse_retry=S, default 1), burst the real Meta's burst limit (ERRATA 24: 429 « Your
// traffic to this model increased too quickly », NO Retry-After; also a queued turn { mode: 'burst' }), server 500; midstream: half the words then the
// connection cut; slow_first: the headers, then nothing for muse_first_ms (default 8000) before the stream; filter:
// finish_reason « content_filter »; error_line: a `data: {"error":…}` line then the end, no [DONE]; nofinish: [DONE] with no
// finish_reason; legacy: finish_reason « function_call »; refusal: delta.refusal instead of words. muse_ms=N: each chunk after
// N ms (0: at once). Every request is logged { svc: 'meta', at, auth, stream, body, turn, mode, usage } when it ARRIVES (at: its ms); one the
// caller gave up on (the connection closed before the end: « Arrêter ») gets aborted: true.
// The pilot's SECOND READ (errata 15, ERRATA 19 and 25: its own `prompt_cache_key` « his-muse-check-v3 ») never takes a queued
// turn: it is answered by GET /control?muse_check=ok|no|garbage|slow|error|burst|burst_once|recorded (default ok, until
// changed; burst: the burst 429 every time, burst_once: once, then ok): ok
// `{"ok":true,"reasons":[]}`, no `{"ok":false,"reasons":["un prix qui n'est pas dans la liste"]}`, garbage words that are
// not the JSON object, slow the ok answer after 17 s (past the pilot's 15 s), error a 500; recorded = what the REAL Muse
// Spark answered to the same words with rules v3 (tests/fixtures/meta-check-v3.json, 116 cases: the user message's
// `texto_a_relire` and `dernier_texto_du_client` are the case's; #106 with `prenom_du_client` « Julie » → ok, what the first
// name is for; a text it does not hold → a no « pas enregistré »). Logged { svc: 'meta', check: true, case, … }.
const meta = { mode: 'ok', ms: 0, firstMs: 8000, retry: 1, queue: [], check: 'ok' };
/** the real Muse Spark's second reads with rules v3 (ERRATA 25: tests/fixtures/meta-check-v3.json, 116 cases) */
const REAL_CHECK = JSON.parse(readFileSync(new URL('../fixtures/meta-check-v3.json', import.meta.url), 'utf8'));
const META_FAULTS = {
  key: [401, 'authentication_error', 'invalid_api_key', 'Incorrect API key provided.'],
  billing: [402, 'billing_error', 'billing_not_configured', 'Billing is not configured for this team.'],
  busy: [429, 'rate_limit_error', 'rate_limit_exceeded', 'Rate limit reached for requests.'],
  // ERRATA 24: what the real Meta answered at 30 parallel calls (2026-12-11, fixtures/README.md) — a 429 WITHOUT Retry-After
  burst: [429, 'rate_limit_error', 'rate_limit_exceeded', 'Your traffic to this model increased too quickly.'],
  down: [503, 'server_error', 'service_unavailable', 'The service is temporarily unavailable.'],
  server: [500, 'server_error', 'internal_error', 'The server had an error while processing your request.']
};
const metaHeaders = () => ({ 'x-ratelimit-limit-requests': '3000', 'x-ratelimit-limit-tokens': '4000000', 'x-ratelimit-remaining-requests': '2999',
  'x-ratelimit-remaining-tokens': '3999000', 'x-request-id': randomUUID() });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** a text in pieces of n characters (never inside a character) */
const piecesOf = (s, n) => { const cs = Array.from(String(s)); const out = []; for (let i = 0; i < cs.length; i += n) out.push(cs.slice(i, i + n).join('')); return out; };
const wordsOf = (content) => (typeof content === 'string' ? content : Array.isArray(content) ? content.filter((x) => x && x.type === 'text').map((x) => x.text).join(' ') : '');
/** what Meta would refuse before answering (400), or null */
function metaRefusal(b) {
  if (!b || typeof b !== 'object' || typeof b.model !== 'string' || !b.model) return 'model: required';
  if (!Array.isArray(b.messages) || !b.messages.length) return 'messages: a non-empty list';
  if (b.tools != null && (!Array.isArray(b.tools) || b.tools.some((t) => t?.type !== 'function' || typeof t?.function?.name !== 'string'))) return 'tools: [{ type: "function", function: { name, … } }]';
  let open = new Set();
  for (const [i, m] of b.messages.entries()) {
    if (!['developer', 'system', 'user', 'assistant', 'tool'].includes(m?.role)) return `messages[${i}].role`;
    if (m.role === 'tool') {
      if (!open.has(m.tool_call_id)) return `messages[${i}].tool_call_id: no tool call before it has this id`;
      open.delete(m.tool_call_id);
      continue;
    }
    if (open.size) return `messages[${i}]: the tool calls ${[...open].join(', ')} have no tool message`;
    if (m.role === 'assistant' && Array.isArray(m.tool_calls)) open = new Set(m.tool_calls.map((c) => c?.id));
  }
  return open.size ? `the tool calls ${[...open].join(', ')} have no tool message` : null;
}
/** Meta's usage: given by the turn, else counted from the request (a picture: 1000 tokens, as a fixed price) and the answer */
function metaUsage(body, out, u = {}) {
  const shown = JSON.stringify(body.messages, (k, v) => (v && v.type === 'image_url' ? { type: 'image_url' } : v));
  const pictures = body.messages.reduce((n, m) => n + (Array.isArray(m.content) ? m.content.filter((x) => x?.type === 'image_url').length : 0), 0);
  const prompt = u.prompt ?? Math.ceil((shown.length + JSON.stringify(body.tools || []).length) / 4) + 1000 * pictures;
  const reasoning = u.reasoning ?? 200;
  const completion = u.completion ?? reasoning + Math.ceil(out.length / 4);
  return { completion_tokens: completion, prompt_tokens: prompt, total_tokens: prompt + completion,
    completion_tokens_details: { reasoning_tokens: reasoning }, prompt_tokens_details: { cached_tokens: u.cached ?? 0 } };
}
/** the tool calls of a turn: ids like Meta's, arguments as a string */
const callsOf = (turn) => (turn?.tools || []).map((t) => ({ id: 'call_' + randomBytes(16).toString('hex'), type: 'function',
  function: { name: String(t.name), arguments: typeof t.arguments === 'string' ? t.arguments : JSON.stringify(t.arguments ?? {}) } }));

async function metaAnswer(req, res, raw) {
  let body = null;
  try { body = JSON.parse(raw || 'null'); } catch { /* refused below */ }
  const entry = { svc: 'meta', at: Date.now(), auth: req.headers.authorization || null, stream: body?.stream === true, body };
  log.push(entry);
  const fault = (name, retry) => {
    const [code, type, c, message] = META_FAULTS[name];
    entry.status = code;
    res.writeHead(code, { 'content-type': 'application/json', ...metaHeaders(), ...((code === 429 || code === 503) && name !== 'burst' ? { 'retry-after': String(retry ?? meta.retry) } : {}) });
    res.end(JSON.stringify({ error: { type, code: c, message } }));
  };
  if (req.headers.authorization !== 'Bearer mk-test') return fault('key');
  if (META_FAULTS[meta.mode]) { entry.mode = meta.mode; return fault(meta.mode); }
  const refused = metaRefusal(body);
  if (refused) { entry.status = 400; return send(res, 400, { error: { type: 'invalid_request_error', code: 'invalid_request', message: refused } }); }
  if (body.prompt_cache_key === 'his-muse-check-v3') {
    entry.check = true; entry.mode = meta.check;
    if (meta.check === 'error') return fault('server');
    if (meta.check === 'burst') return fault('burst');
    if (meta.check === 'burst_once') { meta.check = 'ok'; return fault('burst'); }
    if (meta.check === 'slow') await sleep(17_000);
    let words, usage = null;
    if (meta.check === 'recorded') {
      let asked = null;
      try { asked = JSON.parse(body.messages.find((m) => m.role === 'user')?.content ?? 'null'); } catch { /* not the JSON object */ }
      const c = asked && REAL_CHECK.cases.find((x) => x.words === asked.texto_a_relire && x.inbound === asked.dernier_texto_du_client);
      entry.case = c ? c.id : null;
      // #106 « Bonjour Julie … »: the real reader refused « nom » without the first name; with it, what the clause is for
      const first = c?.fake_with_first_name && asked.prenom_du_client === c.fake_with_first_name.prenom_du_client;
      words = !c ? JSON.stringify({ ok: false, reasons: ['pas enregistré'] }) : first ? c.fake_with_first_name.content : c.answer.content;
      usage = c ? c.answer.usage : null;
    } else {
      words = meta.check === 'no' ? JSON.stringify({ ok: false, reasons: ["un prix qui n'est pas dans la liste"] })
        : meta.check === 'garbage' ? 'Je pense que ça peut partir, oui.' : JSON.stringify({ ok: true, reasons: [] });
    }
    usage = usage ?? metaUsage(body, words, { reasoning: 220 });
    entry.usage = usage;
    if (res.destroyed) { entry.aborted = true; return; }
    res.writeHead(200, { 'content-type': 'application/json', ...metaHeaders() });
    return res.end(JSON.stringify({ id: 'chatcmpl-' + randomUUID(), choices: [{ finish_reason: 'stop', index: 0, message: { content: words, refusal: null, role: 'assistant' }, logprobs: null }],
      created: Math.floor(Date.now() / 1000), model: body.model, service_tier: 'default', object: 'chat.completion', usage }));
  }
  const turn = meta.queue.length ? meta.queue.shift() : null;
  entry.turn = turn;
  if (turn?.mode && META_FAULTS[turn.mode]) { entry.mode = turn.mode; return fault(turn.mode, turn.retry_after); }
  const mode = turn?.mode || meta.mode;
  entry.mode = mode;
  const last = [...body.messages].reverse().find((m) => m.role === 'user');
  const text = turn ? String(turn.text ?? '') : 'Réponse à : ' + wordsOf(last?.content);
  const calls = callsOf(turn);
  const usage = metaUsage(body, text + calls.map((c) => c.function.arguments).join(''), turn?.usage);
  entry.usage = usage;
  const id = 'chatcmpl-' + randomUUID(), created = Math.floor(Date.now() / 1000), model = body.model;
  const finish = mode === 'filter' ? 'content_filter' : mode === 'legacy' ? 'function_call' : calls.length ? 'tool_calls' : 'stop';
  const wait = turn?.ms ?? meta.ms;
  // the caller gave up (« Arrêter »): the connection closes before the end — not when the fake cuts it itself (midstream)
  let gone = false, cutting = false;
  // cut: the connection closed with no end of answer (what was written still arrives: end() flushes before it closes)
  const cut = () => { cutting = true; if (res.socket) res.socket.end(); else res.destroy(); };
  res.on('close', () => { if (!res.writableEnded && !cutting) { gone = true; entry.aborted = true; } });
  if (body.stream !== true) {
    if (mode === 'slow_first') await sleep(meta.firstMs);
    if (mode === 'midstream') return cut();
    if (mode === 'error_line') return fault('server');
    const message = { content: mode === 'refusal' ? null : (text || null), refusal: mode === 'refusal' ? text : null, role: 'assistant', ...(calls.length ? { tool_calls: calls } : {}) };
    if (gone) return;
    res.writeHead(200, { 'content-type': 'application/json', ...metaHeaders() });
    return res.end(JSON.stringify({ id, choices: [{ finish_reason: mode === 'nofinish' ? null : finish, index: 0, message, logprobs: null }], created, model,
      service_tier: 'default', object: 'chat.completion', usage }));
  }
  // the stream: the chunks, in the order and shape of the recorded ones
  const chunk = (delta, fin = null, u) => ({ id, choices: [{ delta, finish_reason: fin, index: 0 }], created, model, service_tier: 'default', object: 'chat.completion.chunk', ...(u ? { usage: u } : {}) });
  const field = mode === 'refusal' ? 'refusal' : 'content';
  const words = piecesOf(text, 12);
  const events = words.map((w, i) => chunk(i === 0 ? { [field]: w, role: 'assistant' } : { [field]: w }));
  calls.forEach((c, index) => {
    events.push(chunk({ ...(events.length ? {} : { role: 'assistant' }), tool_calls: [{ index, id: c.id, type: 'function', function: { name: c.function.name, arguments: '' } }] }));
    for (const a of piecesOf(c.function.arguments, 16)) events.push(chunk({ tool_calls: [{ index, function: { arguments: a } }] }));
  });
  if (!events.length) events.push(chunk({ content: '', role: 'assistant' }));
  const lines = events.map((e) => JSON.stringify(e));
  if (mode === 'midstream') lines.splice(Math.max(1, Math.ceil(lines.length / 2)));
  else if (mode === 'error_line') lines.splice(Math.max(1, Math.ceil(lines.length / 2)), lines.length, JSON.stringify({ error: { type: 'server_error', code: 'internal_error', message: 'The server had an error while processing your request.' } }));
  else if (mode !== 'nofinish') lines.push(JSON.stringify(chunk({}, finish, usage)));
  if (mode !== 'midstream' && mode !== 'error_line') lines.push('[DONE]');
  res.writeHead(200, { 'content-type': 'text/event-stream', ...metaHeaders() });
  res.flushHeaders();
  if (mode === 'slow_first') await sleep(meta.firstMs);
  for (const l of lines) {
    if (wait) await sleep(wait);
    if (gone) return;
    res.write(`data: ${l}\n\n`);
  }
  if (mode === 'midstream') return cut();   // no finish_reason, no [DONE]
  res.end();
}

// ---- Photon (komoot's place search; Muse asks it only an AREA's words + « Québec », §7.5) ----
// GET /photon/api/?q=…[&layer=…][&lat=&lon=][&limit=][&lang=]: a GeoJSON FeatureCollection like Photon's. It knows Laval,
// Longueuil and Terrebonne (in the garage's area) and Sherbrooke (a town outside it); anything else: no feature; `layer`
// keeps those types only. GET /control?photon=down: 503. Logged { svc: 'photon', q, layer, lat, lon, limit, lang }.
const PLACES = [
  { name: 'Laval', county: 'Laval', osm_id: 3532125, lat: 45.6066, lng: -73.7124, box: [-73.89, 45.70, -73.47, 45.52] },
  { name: 'Longueuil', county: 'Longueuil', osm_id: 1953393, lat: 45.5312, lng: -73.5181, box: [-73.53, 45.58, -73.40, 45.47] },
  { name: 'Terrebonne', county: 'Les Moulins', osm_id: 2316731, lat: 45.7004, lng: -73.6473, box: [-73.81, 45.80, -73.54, 45.66] },
  { name: 'Sherbrooke', county: 'Sherbrooke', osm_id: 1956209, lat: 45.4042, lng: -71.8929, box: [-72.08, 45.49, -71.80, 45.31] }
];
const foldWords = (s) => ` ${String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
function photonAnswer(u, res) {
  const q = u.searchParams.get('q') || '', layer = u.searchParams.getAll('layer');
  log.push({ svc: 'photon', q, layer, lat: u.searchParams.get('lat'), lon: u.searchParams.get('lon'), limit: u.searchParams.get('limit'), lang: u.searchParams.get('lang') });
  if (state.photon === 'down') { res.writeHead(503, { 'content-type': 'text/html' }); return res.end('<html><body>503 Service Unavailable</body></html>'); }
  const words = foldWords(q);
  const found = PLACES.filter((x) => words.includes(foldWords(x.name)) && (!layer.length || layer.includes('city')))
    .slice(0, Math.max(1, Number(u.searchParams.get('limit')) || 15));
  return send(res, 200, { features: found.map((x) => ({ geometry: { coordinates: [x.lng, x.lat], type: 'Point' }, type: 'Feature',
    properties: { osm_type: 'R', osm_id: x.osm_id, extent: x.box, country: 'Canada', osm_key: 'place', countrycode: 'CA', osm_value: 'city',
      name: x.name, county: x.county, state: 'Québec', type: 'city' } })), type: 'FeatureCollection' });
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const raw = await readBody(req);
  const p = u.pathname;
  if (p === '/log') return send(res, 200, log);
  if (p === '/log/clear') { log.length = 0; return send(res, 200, { ok: true }); }
  if (p === '/control') {
    if (u.searchParams.get('ghl')) state.ghl = u.searchParams.get('ghl');
    if (u.searchParams.get('stripe')) state.stripe = u.searchParams.get('stripe');
    if (u.searchParams.has('ghl_ms')) state.ghlMs = Math.max(0, Number(u.searchParams.get('ghl_ms')) || 0);
    if (u.searchParams.has('ghl_msg_ms')) state.ghlMsgMs = Math.max(0, Number(u.searchParams.get('ghl_msg_ms')) || 0);
    if (u.searchParams.has('ghl_fail')) state.ghlFail = (u.searchParams.get('ghl_fail') || '').split(',').map((x) => x.replace(/\D/g, '')).filter(Boolean);
    if (u.searchParams.get('tomtom')) state.tomtom = u.searchParams.get('tomtom');
    if (u.searchParams.get('osrm')) state.osrm = u.searchParams.get('osrm');
    if (u.searchParams.get('osrm_backup')) state.osrmBackup = u.searchParams.get('osrm_backup');
    if (u.searchParams.has('tomtom_ms')) state.tomtomMs = Math.max(0, Number(u.searchParams.get('tomtom_ms')) || 0);
    if (u.searchParams.has('noroad')) state.noroad = (u.searchParams.get('noroad') || '').split(';').filter(Boolean).map((x) => { const [lat, lng] = x.split(',').map(Number); return { lat, lng }; });
    if (u.searchParams.get('muse')) meta.mode = u.searchParams.get('muse');
    if (u.searchParams.has('muse_ms')) meta.ms = Math.max(0, Number(u.searchParams.get('muse_ms')) || 0);
    if (u.searchParams.has('muse_first_ms')) meta.firstMs = Math.max(0, Number(u.searchParams.get('muse_first_ms')) || 0);
    if (u.searchParams.has('muse_retry')) meta.retry = Math.max(0, Number(u.searchParams.get('muse_retry')) || 0);
    if (u.searchParams.get('muse_check')) meta.check = u.searchParams.get('muse_check');
    if (u.searchParams.get('photon')) state.photon = u.searchParams.get('photon');
    return send(res, 200, { ghl: state.ghl, ghl_ms: state.ghlMs, ghl_msg_ms: state.ghlMsgMs, ghl_fail: state.ghlFail, stripe: state.stripe, tomtom: state.tomtom, tomtom_ms: state.tomtomMs, osrm: state.osrm, osrm_backup: state.osrmBackup, noroad: state.noroad,
      muse: meta.mode, muse_ms: meta.ms, muse_first_ms: meta.firstMs, muse_retry: meta.retry, muse_queued: meta.queue.length, muse_check: meta.check, photon: state.photon });
  }
  // the next answers of the fake Meta (see « Meta » above): one turn, a list, { turns: […] }, or { clear: true }
  if (p === '/control/muse' && req.method === 'POST') {
    let b = null;
    try { b = JSON.parse(raw || 'null'); } catch { return send(res, 400, { error: 'json' }); }
    if (b && b.clear === true) meta.queue.length = 0;
    else meta.queue.push(...(Array.isArray(b) ? b : Array.isArray(b?.turns) ? b.turns : b ? [b] : []));
    return send(res, 200, { queued: meta.queue.length });
  }

  // ---- a phone maker's notification service (Web Push): 201 = taken; /push/gone = that device no longer wants them ----
  if (p.startsWith('/push/')) {
    log.push({ svc: 'push', path: p.slice(5), auth: req.headers.authorization, encoding: req.headers['content-encoding'], ttl: req.headers.ttl, bytes: Buffer.byteLength(raw || '') });
    return send(res, p === '/push/gone' ? 410 : 201, {});
  }

  // ---- GoHighLevel ----
  if (p.startsWith('/ghl/')) {
    const body = raw ? JSON.parse(raw) : {};
    // a slow GoHighLevel: every call (ghl_ms), or only the text itself (ghl_msg_ms)
    const wait = p === '/ghl/_reply' ? 0 : p === '/ghl/conversations/messages' && req.method === 'POST' && state.ghlMsgMs ? state.ghlMsgMs : state.ghlMs;
    if (wait) {
      // the answer comes after the wait; a call given up meanwhile (connection closed) does nothing.
      // What arrived is logged at once (`ghl-arrived`): a test sees which calls were started, even before they end
      log.push({ svc: 'ghl-arrived', path: p.slice(4), ...(p === '/ghl/conversations/messages' ? { contact: body.contactId } : {}) });
      let gone = false;
      res.on('close', () => { if (!res.writableEnded) gone = true; });
      await new Promise((r) => setTimeout(r, wait));
      if (gone || res.destroyed) { log.push({ svc: 'ghl', path: p.slice(4), aborted: true, body }); return; }
    }
    log.push({ svc: 'ghl', path: p.slice(4), version: req.headers.version, auth: req.headers.authorization, body });
    if (!/^Bearer pit-/.test(req.headers.authorization || '')) return send(res, 401, { message: 'Invalid token' });
    if (p === '/ghl/contacts/upsert') return send(res, 200, { contact: { id: 'ct_' + (body.phone || body.email || 'x').replace(/\W/g, '') } });
    if (p === '/ghl/conversations/messages' && req.method === 'POST') {
      if (state.ghl === 'fail' || state.ghlFail.some((d) => String(body.contactId || '').endsWith(d))) return send(res, 422, { message: 'Contact is in DND' });
      const id = 'msg_' + (++state.n);
      if (body.type === 'SMS') chat(body.contactId).push({ id, direction: 'outbound', body: body.message, messageType: 'TYPE_SMS', status: 'delivered', dateAdded: new Date(Date.now() + state.n).toISOString() });
      return send(res, 200, { messageId: id, conversationId: 'cv_' + body.contactId });
    }
    // reading a conversation: the contact by its number, its conversation, the messages (an answer of the customer included)
    if (p === '/ghl/contacts/search/duplicate') {
      const n = (u.searchParams.get('number') || '').replace(/\W/g, '');
      return send(res, 200, { contact: state.chats.has('ct_' + n) ? { id: 'ct_' + n } : null });
    }
    if (p === '/ghl/conversations/search') {
      const cid = u.searchParams.get('contactId');
      return send(res, 200, { conversations: state.chats.has(cid) ? [{ id: 'cv_' + cid, contactId: cid }] : [], total: state.chats.has(cid) ? 1 : 0 });
    }
    const cm = /^\/ghl\/conversations\/cv_([^/]+)\/messages$/.exec(p);
    if (cm && req.method === 'GET') {
      const limit = Math.min(100, Math.max(1, Number(u.searchParams.get('limit')) || 20));
      const list = (state.chats.get(cm[1]) || []).slice().sort((a, b) => String(b.dateAdded).localeCompare(String(a.dateAdded))).slice(0, limit);
      return send(res, 200, { messages: { lastMessageId: list[0]?.id || null, nextPage: false, messages: list } });
    }
    // the customer answers (the tests): POST /ghl/_reply { contactId, body, attachments?, direction?, at? } (an outbound: a
    // person of the garage who answered from GoHighLevel itself; at: when, ISO). Answers the message's id.
    if (p === '/ghl/_reply') {
      const id = 'msg_' + (++state.n);
      const at = body.at && !Number.isNaN(Date.parse(body.at)) ? new Date(body.at).toISOString() : new Date(Date.now() + state.n).toISOString();
      chat(body.contactId).push({ id, direction: body.direction === 'outbound' ? 'outbound' : 'inbound', body: body.body || '', attachments: body.attachments || [], messageType: 'TYPE_SMS', dateAdded: at,
        ...(body.direction === 'outbound' ? { status: 'delivered' } : {}) });
      return send(res, 200, { ok: true, id });
    }
    if (p === '/ghl/_clear') { if (body.contactId) state.chats.delete(body.contactId); else state.chats.clear(); return send(res, 200, { ok: true }); }
    return send(res, 404, { message: 'no route' });
  }

  // ---- Stripe ----
  if (p.startsWith('/stripe/')) {
    const f = formParse(raw);
    log.push({ svc: 'stripe', method: req.method, path: p.slice(7), form: f, version: req.headers['stripe-version'], idem: req.headers['idempotency-key'] });
    if (!/^Bearer (sk|rk)_(test|live)_/.test(req.headers.authorization || '')) return send(res, 401, { error: { message: 'Invalid API Key' } });
    if (state.stripe === 'refuse') return send(res, 401, { error: { type: 'invalid_request_error', message: 'Invalid API Key provided: sk_test_****' } });
    if (p === '/stripe/v1/webhook_endpoints' && req.method === 'POST') { state.hook = { id: 'we_' + (++state.n), secret: 'whsec_test_' + state.n, url: f.url }; return send(res, 200, state.hook); }
    if (p.startsWith('/stripe/v1/webhook_endpoints/') && req.method === 'DELETE') return send(res, 200, { deleted: true });
    if (state.stripe === 'all' || (state.stripe === 'refunds' && p === '/stripe/v1/refunds')) return send(res, 500, { error: { type: 'api_error', message: 'An unknown error occurred' } });
    const account = String(req.headers.authorization).slice(7);   // the key = the account (see the top of this file)
    const mine = (s) => s && s.account === account ? s : undefined;
    if (p === '/stripe/v1/checkout/sessions' && req.method === 'POST') {
      // the same key again: the same answer for the same request, a refusal for another one (as Stripe does)
      const idem = req.headers['idempotency-key'];
      if (idem && state.idem.has(idem)) {
        const was = state.idem.get(idem);
        if (was.raw !== raw) return send(res, 400, { error: { type: 'idempotency_error', message: 'Keys for idempotent requests can only be used with the same parameters they were first used with.' } });
        // the answer saved the first time (the page as it was then, even if it was closed or paid since), like Stripe
        res.setHeader('idempotent-replayed', 'true');
        return send(res, 200, JSON.parse(was.answer));
      }
      const id = 'cs_test_' + (++state.n);
      const md = {}; for (const [k, v] of Object.entries(f)) { const m = /^metadata\[(\w+)\]$/.exec(k); if (m && v !== '') md[m[1]] = v; }
      const s = { id, object: 'checkout.session', created: Math.floor(Date.now() / 1000), url: `http://127.0.0.1:8021/pay/${id}`, status: 'open', payment_status: 'unpaid',
        amount_total: Number(f['line_items[0][price_data][unit_amount]']), currency: 'cad', metadata: md, success_url: f.success_url, cancel_url: f.cancel_url,
        expires_at: Number(f.expires_at) || Math.floor(Date.now() / 1000) + 86400, payment_intent: 'pi_' + id };
      Object.defineProperty(s, 'account', { value: account, enumerable: false });   // kept here, never in the answer
      state.sessions.set(id, s);
      if (idem) state.idem.set(idem, { raw, answer: JSON.stringify(s) });
      return send(res, 200, s);
    }
    // the card pages of the account (GET /v1/checkout/sessions?payment_intent=…&created[gte]=…), newest first, as Stripe lists them
    if (p === '/stripe/v1/checkout/sessions' && req.method === 'GET') {
      const pi = u.searchParams.get('payment_intent');
      const when = (op) => (u.searchParams.has(`created[${op}]`) ? Number(u.searchParams.get(`created[${op}]`)) : null);
      const [gte, gt, lte, lt] = ['gte', 'gt', 'lte', 'lt'].map(when);
      const data = [...state.sessions.values()].filter((s) => mine(s) && (!pi || s.payment_intent === pi)
        && (gte == null || s.created >= gte) && (gt == null || s.created > gt) && (lte == null || s.created <= lte) && (lt == null || s.created < lt));
      return listPage(res, u, newestFirst(data), '/v1/checkout/sessions');
    }
    const x = /^\/stripe\/v1\/checkout\/sessions\/([\w-]+)\/expire$/.exec(p);
    if (x && req.method === 'POST') {
      const s = mine(state.sessions.get(x[1]));
      if (!s) return send(res, 404, { error: { type: 'invalid_request_error', message: 'No such checkout.session' } });
      if (s.status !== 'open') return send(res, 400, { error: { type: 'invalid_request_error', message: 'Only Checkout Sessions with a status in ["open"] can be expired.' } });
      s.status = 'expired'; s.url = null;
      return send(res, 200, s);
    }
    const m = /^\/stripe\/v1\/checkout\/sessions\/([\w-]+)$/.exec(p);
    if (m && req.method === 'GET') { const s = mine(state.sessions.get(m[1])); return s ? send(res, 200, s) : send(res, 404, { error: { type: 'invalid_request_error', message: 'No such checkout.session' } }); }
    // the payment behind a card page of the account
    const pim = /^\/stripe\/v1\/payment_intents\/([\w-]+)$/.exec(p);
    if (pim && req.method === 'GET') {
      const s = [...state.sessions.values()].find((x) => mine(x) && x.payment_intent === pim[1]);
      if (!s) return send(res, 404, { error: { type: 'invalid_request_error', message: `No such payment_intent: '${pim[1]}'` } });
      const status = s.payment_status === 'paid' ? 'succeeded' : s.status === 'open' ? 'requires_payment_method' : s.status === 'expired' ? 'canceled' : (s.pi_status || 'processing');
      return send(res, 200, { id: s.payment_intent, object: 'payment_intent', amount: s.amount_total, currency: 'cad', status });
    }
    // the refunds of a payment (newest first, like Stripe)
    if (p === '/stripe/v1/refunds' && req.method === 'GET') {
      const pi = u.searchParams.get('payment_intent');
      return listPage(res, u, newestFirst(state.refunds.filter((r) => r.payment_intent === pi)), '/v1/refunds');
    }
    return send(res, 404, { error: { message: 'no route' } });
  }
  // the customer "pays" on the fake Stripe page: the session is paid and the signed notice goes to the garage
  if (p.startsWith('/stripe/pay/') || p.startsWith('/pay/')) {
    const id = p.split('/').pop();
    const s = state.sessions.get(id);
    if (!s) return send(res, 404, { error: 'no session' });
    if (s.status === 'expired') return send(res, 410, { error: 'expired' });      // a closed page cannot be paid any more
    s.status = 'complete'; s.payment_status = 'paid'; s.url = null;
    if (u.searchParams.get('quiet')) return send(res, 200, { ok: true, hook: null });   // the notice is late or lost
    const h = await stripeHook(s);
    if (u.searchParams.get('twice')) await stripeHook(s);                                         // a second notice about the same page
    if (u.searchParams.get('replay')) await stripeHook(s, 'checkout.session.completed', h?.id);   // the very same notice again
    return send(res, 200, { ok: true, hook: h?.status, result: h?.body });
  }
  // the customer finished the card page with a slow means of payment (a bank debit): complete, not paid yet
  if (p.startsWith('/complete/')) {
    const s = state.sessions.get(p.split('/').pop());
    if (!s || s.status !== 'open') return send(res, 404, { error: 'not open' });
    s.status = 'complete'; s.payment_status = 'unpaid'; s.url = null;
    return send(res, 200, { ok: true });
  }
  // that slow payment failed: the page stays complete and unpaid (as at Stripe), its payment can no longer pass
  if (p.startsWith('/debit-failed/')) {
    const s = state.sessions.get(p.split('/').pop());
    if (!s || s.status !== 'complete' || s.payment_status === 'paid') return send(res, 404, { error: 'not on its way' });
    Object.defineProperty(s, 'pi_status', { value: 'requires_payment_method', enumerable: false, writable: true, configurable: true });
    return send(res, 200, { ok: true });
  }
  // a card page made N hours ago (GET /age/<session>?hours=N): the tests' way to have pages older than a check's window
  if (p.startsWith('/age/')) {
    const s = state.sessions.get(p.split('/').pop());
    if (!s) return send(res, 404, { error: 'no session' });
    s.created = Math.floor(Date.now() / 1000) - Math.round(Number(u.searchParams.get('hours') || 0) * 3600);
    return send(res, 200, { ok: true, created: s.created });
  }
  // the garage gives money back (all or part) from Stripe's own screens: the signed « charge.refunded » notice goes to
  // the garage — the charge, WITHOUT its refunds; ?status=pending: a refund still on its way
  if (p.startsWith('/refund/')) {
    const id = p.split('/').pop();
    const s = state.sessions.get(id);
    if (!s || s.payment_status !== 'paid') return send(res, 404, { error: 'not paid' });
    const refund = { id: 're_' + (++state.n) + 'test', object: 'refund', amount: Number(u.searchParams.get('amount')) || s.amount_total, currency: 'cad',
      charge: 'ch_' + s.id, payment_intent: s.payment_intent, status: u.searchParams.get('status') || 'succeeded', created: Math.floor(Date.now() / 1000) };
    state.refunds.push(refund);
    const h = await stripeHook(chargeOf(s), 'charge.refunded');
    if (u.searchParams.get('twice')) await stripeHook(chargeOf(s), 'charge.refunded');             // a second notice about the same refund
    return send(res, 200, { ok: true, hook: h?.status, result: h?.body, refund: refund.id, event: h?.id });
  }
  // Stripe says what became of a refund (« charge.refund.updated » carries the refund itself)
  if (p.startsWith('/refund-update/')) {
    const refund = state.refunds.find((r) => r.id === p.split('/').pop());
    if (!refund) return send(res, 404, { error: 'no refund' });
    refund.status = u.searchParams.get('status') || 'succeeded';
    const h = await stripeHook(refund, 'charge.refund.updated');
    return send(res, 200, { ok: true, hook: h?.status, result: h?.body });
  }

  // ---- GitHub OIDC ----
  if (p === '/github/jwks') return send(res, 200, { keys: [ghJwk] });
  if (p === '/github/token') { const o = Object.fromEntries(u.searchParams); if (o.audience) o.aud = o.audience; delete o.audience; return send(res, 200, { value: ghToken(o) }); }

  // ---- TomTom (the server's key « tt-test ») ----
  if (p.startsWith('/tomtom/')) {
    const refuse = u.searchParams.get('key') !== 'tt-test' || state.tomtom === 'refuse';
    // the routing of « Je pars »: GET /tomtom/routing/1/calculateRoute/<lat,lng:lat,lng>/json
    const rm = /^\/tomtom\/routing\/1\/calculateRoute\/([^/]+)\/json$/.exec(p);
    if (rm) {
      const [a, b] = rm[1].split(':').map((x) => { const [lat, lng] = x.split(',').map(Number); return { lat, lng }; });
      log.push({ svc: 'tomtom', kind: 'route', pts: [[a.lat, a.lng], [b.lat, b.lng]], departAt: u.searchParams.get('departAt'), representation: u.searchParams.get('routeRepresentation') });
      if (refuse) return send(res, 403, { detailedError: { code: 'Forbidden', message: 'You are not allowed to access this endpoint' } });
      if (state.tomtom === 'fail') return send(res, 503, { detailedError: { code: 'ServiceUnavailable' } });
      if (state.tomtom === 'busy') return send(res, 429, { detailedError: { code: 'TooManyRequests' } });
      if (state.tomtom === 'noroad' || island(a, b)) return send(res, 400, { detailedError: { code: 'NO_ROUTE_FOUND', message: 'No route found.' } });
      const km = roadKm(a, b);
      // the road in full, as TomTom's polyline gives it: by the streets, like OSRM's full road below (east or west
      // first, a corner, then north or south), a point every 1/40 of each street
      const points = [[a.lat, a.lng], ...streets(a.lng, a.lat, b.lng, b.lat).map(([x, y]) => [y, x])].map(([lat, lng]) => ({ latitude: lat, longitude: lng }));
      return send(res, 200, { routes: [{ summary: { lengthInMeters: Math.round(km * 1000), travelTimeInSeconds: ttSeconds(a, b) }, legs: [{ points }] }] });
    }
    // Matrix v2, synchronous: POST /tomtom/routing/matrix/2 { origins, destinations, options }
    if (p === '/tomtom/routing/matrix/2' && req.method === 'POST') {
      state.ttIn++;
      try {
        let body = {};
        try { body = JSON.parse(raw || '{}'); } catch { /* checked below */ }
        const pt = (x) => ({ lat: Number(x?.point?.latitude), lng: Number(x?.point?.longitude) });
        const os = Array.isArray(body.origins) ? body.origins.map(pt) : [], ds = Array.isArray(body.destinations) ? body.destinations.map(pt) : [];
        const o = body.options || {};
        log.push({ svc: 'tomtom', kind: 'matrix', origins: os.length, destinations: ds.length, cells: os.length * ds.length, departAt: o.departAt, traffic: o.traffic,
          inflight: state.ttIn, from: os.map((x) => [x.lat, x.lng]), to: ds.map((x) => [x.lat, x.lng]) });
        if (state.tomtomMs) await new Promise((r) => setTimeout(r, state.tomtomMs));
        if (refuse) return send(res, 403, { detailedError: { code: 'Forbidden', message: 'You are not allowed to access this endpoint' } });
        if (state.tomtom === 'fail') return send(res, 503, { detailedError: { code: 'ServiceUnavailable' } });
        if (state.tomtom === 'busy') return send(res, 429, { detailedError: { code: 'TooManyRequests' } });
        // as TomTom: no cell, more than 100 cells, a departure with an offset, or no historical traffic → 400
        if (!os.length || !ds.length || os.length * ds.length > 100 || [...os, ...ds].some((x) => !Number.isFinite(x.lat) || !Number.isFinite(x.lng))) return send(res, 400, { detailedError: { code: 'BAD_REQUEST', message: 'origins × destinations: 1 to 100 cells' } });
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(String(o.departAt || '')) || o.traffic !== 'historical') return send(res, 400, { detailedError: { code: 'BAD_REQUEST', message: 'departAt / traffic' } });
        const data = [];
        os.forEach((a, oi) => ds.forEach((b, di) => {
          if (state.tomtom === 'cells') data.push({ originIndex: oi, destinationIndex: di, detailedError: { code: 'COMPUTATION_TIMEOUT', message: 'Computation timed out.' } });
          else if (state.tomtom === 'noroad' || island(a, b)) data.push({ originIndex: oi, destinationIndex: di, detailedError: { code: 'NO_ROUTE_FOUND', message: 'No route found.' } });
          else data.push({ originIndex: oi, destinationIndex: di, routeSummary: { lengthInMeters: Math.round(roadKm(a, b) * 1000), travelTimeInSeconds: ttSeconds(a, b, o.departAt),
            trafficDelayInSeconds: 0, departureTime: o.departAt, arrivalTime: o.departAt } });
        }));
        return send(res, 200, { data, statistics: { totalCount: data.length, successes: data.filter((x) => x.routeSummary).length, failures: data.filter((x) => !x.routeSummary).length } });
      } finally { state.ttIn--; }
    }
    return send(res, 404, { detailedError: { code: 'NOT_FOUND' } });
  }
  // ---- OSRM, and its second server (« <OSRM_BASE>-backup »: the FOSSGIS copy on live) ----
  // GET /control?osrm=fail makes the first planner answer 503 (a page that is not JSON; its table too, for « drive »),
  // ?osrm_backup=fail the second; =ok puts each back. An address of ?noroad=: no road (code NoRoute).
  for (const [prefix, svc, key] of [['/osrm/route/v1/driving/', 'osrm', 'osrm'], ['/osrm-backup/route/v1/driving/', 'osrm-backup', 'osrmBackup']]) {
    if (!p.startsWith(prefix)) continue;
    const pts = p.split('/').pop().split(';').map((x) => x.split(',').map(Number));
    const [[x1, y1], [x2, y2]] = pts;
    const km = Math.hypot((x2 - x1) * 78, (y2 - y1) * 111) * 1.25;
    const overview = u.searchParams.get('overview') || 'simplified';
    const failed = state[key] === 'fail';
    log.push({ svc, kind: 'route', pts, overview, ...(failed ? { failed: true } : {}) });
    if (failed) { res.writeHead(503, { 'content-type': 'text/html' }); return res.end('<html><body>503 Service Unavailable</body></html>'); }
    if (island({ lat: y1, lng: x1 }, { lat: y2, lng: x2 })) return send(res, 200, { code: 'NoRoute', routes: [] });
    // the road in full, as the real planner gives it: by the streets (east or west first, a corner, then north or
    // south), a point every 1/40 of each street. « simplified »: the planner's rough line, which cuts the corner.
    const coordinates = overview === 'full' ? [[x1, y1], ...streets(x1, y1, x2, y2)] : [[x1, y1], [(x1 + x2) / 2, (y1 + y2) / 2], [x2, y2]];
    return send(res, 200, { code: 'Ok', routes: [{ distance: km * 1000, duration: (km / 32) * 3600, geometry: { coordinates } }] });
  }
  // the table: GET /osrm/table/v1/driving/<lng,lat;…>?sources=i;j&destinations=k;l&annotations=duration,distance
  if (p.startsWith('/osrm/table/v1/driving/')) {
    const points = decodeURIComponent(p.split('/').pop()).split(';').map((x) => { const [lng, lat] = x.split(',').map(Number); return { lat, lng }; });
    const idx = (name) => (u.searchParams.get(name) ? u.searchParams.get(name).split(';').map(Number) : points.map((_, i) => i));
    const src = idx('sources'), dst = idx('destinations');
    log.push({ svc: 'osrm', kind: 'table', points: points.length, sources: src.length, destinations: dst.length, cells: src.length * dst.length });
    if (state.osrm === 'fail') return send(res, 503, { code: 'Error', message: 'down' });
    if (points.length > 100 || [...src, ...dst].some((i) => !points[i])) return send(res, 400, { code: 'TooBig', message: 'Too many table coordinates' });
    const cell = (f) => src.map((i) => dst.map((j) => (island(points[i], points[j]) ? null : f(points[i], points[j]))));
    return send(res, 200, { code: 'Ok', durations: cell(osrmSeconds), distances: cell((a, b) => roadKm(a, b) * 1000) });
  }
  // ---- Meta (Muse) and Photon: see their notes above the server ----
  if (p === '/meta/v1/chat/completions' && req.method === 'POST') return metaAnswer(req, res, raw);
  if ((p === '/photon/api/' || p === '/photon/api') && req.method === 'GET') return photonAnswer(u, res);
  // ---- NHTSA vPIC ----
  if (p.startsWith('/vpic/api/vehicles/DecodeVinValues/')) {
    const vin = p.split('/').pop();
    log.push({ svc: 'vpic', vin });
    if (vin === '1HGCM82633A004352') return send(res, 200, { Results: [{ ModelYear: '2003', Make: 'HONDA', Model: 'Accord', Trim: 'EX', DisplacementL: '2.998', EngineCylinders: '6', FuelTypePrimary: 'Gasoline', DriveType: 'FWD/Front-Wheel Drive', ErrorCode: '0', BodyClass: 'Coupe' }] });
    return send(res, 200, { Results: [{ ErrorCode: '8', ErrorText: 'No detailed data available currently' }] });
  }
  send(res, 404, { message: 'no route' });
}).listen(8021, '127.0.0.1', () => console.log('mocks on 8021'));
