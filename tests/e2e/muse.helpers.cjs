// The helpers of tests/e2e/muse.test.cjs (Muse, Part 31, contract §15.4): a browser per step with the outside world
// faked (routes.helpers.cjs fakeWorld: OSRM, tiles and Photon answered; any other host noted and refused), the fake Muse
// of tests/stack/mocks.mjs (port 8021: POST /control/muse queues what the next requests answer, GET /control?muse=…
// switches a fault, every request logged { svc: 'meta', body, … }), Muse's switches written as the database's
// administrator (as at release, §16), the panel driven as a person does, the cards read from their own test ids
// (src/shared/muse/cards: `muse-cv` with `data-card` = its type), and the world put back after each step.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const x = require('./routes.helpers.cjs');
const { h } = x;

const MOCK = 'http://127.0.0.1:8021';
/** the two screens of §15.4: a phone (iPhone 13: 390 × 844, touch) and a computer (1280 × 800, a mouse) */
const PHONE = { kind: 'phone' };
const COMPUTER = { kind: 'desktop', viewport: { width: 1280, height: 800 } };

/* ---------- what a failing step leaves (its own names: fail-muse-*) ---------- */
const pages = new Set();
const opened = new Set();
/** a page in its own context, watched, the outside world faked; `o.speech`: the browser's dictation and voice pretended
    (window.museSpeech: what was said aloud, `hear(words)` makes the microphone hear words) */
async function openM(o = PHONE) {
  const r = await h.open({ kind: o.kind, scheme: o.scheme || 'light' });
  if (o.viewport) await r.page.setViewportSize(o.viewport);
  const page = r.page;
  pages.add(page); page.on('close', () => pages.delete(page));
  x.watch(page);
  // every request of the page to the function « muse »: its action (the tests read what a button asked)
  page.muse = [];
  page.on('request', (q) => {
    if (!/\/functions\/v1\/muse/.test(q.url())) return;
    let b = {}; try { b = JSON.parse(q.postData() || '{}'); } catch { /* not json */ }
    page.muse.push(b);
  });
  if (o.speech) await r.ctx.addInitScript(SPEECH);
  r.world = await x.fakeWorld(r.ctx);
  opened.add(r.ctx);
  r.ctx.on('close', () => opened.delete(r.ctx));
  return r;
}
const onFail = async (name) => {
  let i = 0;
  for (const p of pages) {
    const tag = `fail-muse-${name.slice(0, 24).replace(/\W+/g, '-')}-${i++}`;
    try { await h.shot(p, tag); } catch { /* closed */ }
    try { fs.writeFileSync(path.join(h.OUT, tag + '.txt'), (p.netlog || []).join('\n')); } catch { /* ignore */ }
  }
};
/** the end of every step: its browsers closed, the fake Muse back to normal with nothing queued, the world put back */
async function endStep(tag = 'muse') {
  for (const c of [...opened]) { try { await c.close(); } catch { /* gone */ } }
  opened.clear();
  try { await calmMuse(); await x.calm(); await x.control('ghl=ok&ghl_ms=0&photon=ok'); } catch { /* the mocks are down: the next step says it */ }
  x.putBack(tag);
}

/* ---------- the fake Muse (Meta) ---------- */
/** what the next requests to Meta answer, in order (mocks.mjs « Meta »): { text } | { tools: [{ name, arguments }], text? } */
const turns = async (...list) => (await fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(list) })).json();
/** the fake Muse answers at once, every request, nothing queued */
const calmMuse = async () => {
  await fetch(`${MOCK}/control/muse`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clear: true }) });
  return x.control('muse=ok&muse_ms=0');
};
/** every request Meta received since the log was cleared, in order */
const metaLog = async () => (await x.mockLog()).filter((l) => l.svc === 'meta');
/** the texts the fake GoHighLevel was asked to send (to anyone) */
const ghlTexts = async () => (await x.mockLog()).filter((l) => l.svc === 'ghl' && l.path === '/conversations/messages' && l.body && l.body.type === 'SMS').map((l) => l.body.message);
/** the tools Meta was offered in a request */
const toolsOf = (entry) => (entry.body.tools || []).map((t) => t.function.name);

/* ---------- Muse's switches (as the database's administrator: the guard lets only SQL set admin_staff) ---------- */
function museSet(patch) {
  h.sql(`update public.settings set muse = muse || '${JSON.stringify(patch).replace(/'/g, "''")}'::jsonb where id = 1`);
}
const museOn = () => museSet({ on: true, roles: { office: true, mechanic: true, treasurer: true } });

/* ---------- the panel, as a person uses it ---------- */
/** the round button, then the panel */
async function openPanel(page) {
  const panel = page.getByTestId('muse-panel');
  if (await panel.isVisible().catch(() => false)) return panel;
  await page.getByTestId('muse-bubble').click({ timeout: 15000 });
  await panel.waitFor({ timeout: 10000 });
  return panel;
}
/** a question typed and sent; waits until Muse's answer ends (the « Envoyer » button is back) unless `wait` is false */
async function ask(page, words, { wait = true, timeout = 30000 } = {}) {
  await openPanel(page);
  const box = page.getByTestId('muse-ask');
  await box.fill(words);
  await page.getByTestId('muse-send').click();
  if (wait) await page.getByTestId('muse-send').waitFor({ timeout });
}
/** the words of the last answer on screen */
const lastAnswer = async (page) => x.flat(await page.getByTestId('muse-answer').last().innerText().catch(() => ''));
/** a card of that type in the thread (the last one): the card's own view */
const cardOf = (page, type) => page.locator(`[data-testid="muse-cv"][data-card="${type}"]`).last();
/** the state line of a card */
const stateOf = async (card) => x.flat(await card.getByTestId('muse-card-state').innerText().catch(() => ''));

/* ---------- the database ---------- */
const museQuestion = (staff) => x.json(`select json_build_object('id', id, 'finish', finish, 'answer', answer, 'question', question, 'actor', actor) from public.muse_questions
  where staff_id = '${staff}' order by created_at desc limit 1`);
const museActions = (staff) => x.json(`select coalesce(json_agg(json_build_object('id', id, 'kind', kind, 'status', status, 'steps', steps) order by created_at), '[]') from public.muse_actions where staff_id = '${staff}'`);

/* ---------- pictures ---------- */
/** a plain PNG of w × h (one colour), as a phone's camera would hand a big picture */
function bigPng(w, hgt, rgb = [200, 40, 40]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(hgt, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 0).map((_, i) => rgb[i % 3])]);
  const raw = Buffer.concat(Array.from({ length: hgt }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/** a JPEG's width and height (its SOF marker); null when it is not a JPEG */
function jpegSize(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) return null;
    const m = buf[i + 1], len = buf.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return null;
}
/** the pictures of a request to Meta: [{ mime, bytes }] */
function picturesOf(entry) {
  const out = [];
  for (const m of entry.body.messages || []) for (const p of Array.isArray(m.content) ? m.content : []) {
    if (p && p.type === 'image_url') { const u = p.image_url.url; const mm = /^data:([^;]+);base64,(.*)$/.exec(u); if (mm) out.push({ mime: mm[1], bytes: Buffer.from(mm[2], 'base64') }); }
  }
  return out;
}

/* ---------- the browser's speech, pretended (dictation and « Lire les réponses à voix haute ») ---------- */
const SPEECH = `(() => {
  const said = []; let mic = null;
  window.museSpeech = { said, hear: (words) => { if (!mic) return false; const ev = { resultIndex: 0, results: [Object.assign([{ transcript: words, confidence: 0.9 }], { isFinal: true })] };
    mic.onresult && mic.onresult(ev); mic.onend && mic.onend(); mic = null; return true; } };
  class FakeRecognition { constructor() { this.lang = 'fr-CA'; this.continuous = false; this.interimResults = false; }
    start() { mic = this; this.onstart && this.onstart(); } stop() { if (mic === this) { mic = null; this.onend && this.onend(); } } abort() { this.stop(); } }
  window.webkitSpeechRecognition = FakeRecognition; window.SpeechRecognition = FakeRecognition;
  const synth = { speaking: false, pending: false, paused: false, speak: (u) => { said.push(u.text); u.onend && setTimeout(() => u.onend(), 0); }, cancel: () => {}, pause: () => {}, resume: () => {},
    getVoices: () => [{ lang: 'fr-CA', name: 'Amélie', default: true, localService: true, voiceURI: 'fr' }], addEventListener: () => {}, removeEventListener: () => {} };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = function (text) { this.text = text; this.lang = 'fr-CA'; };
})();`;

/* ---------- French typography (ERRATA 76: verify11's W6 reader, made a test over every Muse screen) ---------- */
/** every text node shown inside the roots matched by `sel`: the typography faults a French reader sees — a plain
    (breakable) space before a unit, after a sign, before « ? ! ; : », inside « », a straight apostrophe, today's date with
    its year. Left out: what a person or the model wrote (the box, the answer, the question, the messages), the map's
    tiles, a car's year. `{ faults, texts }`: `texts` proves the roots were there */
const typo = (page, sel) => page.evaluate((sel) => {
  const out = []; const texts = [];
  for (const root of document.querySelectorAll(sel)) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n;
    while ((n = w.nextNode())) {
      const el = n.parentElement;
      if (!el || el.closest('textarea, input, select, [data-testid="text-window-input"], .leaflet-container, .muse-md, .muse-q, .conv-msg > p, .muse-card-quote, [data-testid="muse-card-words"]')) continue;
      if (el.closest('[aria-hidden="true"]') || !el.getClientRects().length) continue;
      const s = n.textContent; if (!s.trim()) continue; texts.push(s.trim());
      const add = (why, m) => out.push(`${why}: « ${s.trim().slice(Math.max(0, m.index - 18), m.index + 22)} »`);
      for (const m of s.matchAll(/\d (min|h|\$|km|%)(?![\p{L}])/gu)) add('plain space before a unit', m);
      for (const m of s.matchAll(/(^|\s)[+−] \d/g)) add('plain space after a sign', m);
      for (const m of s.matchAll(/[\p{L}\d»)] ([?!;:])/gu)) add(`plain space before « ${m[1]} »`, m);
      for (const m of s.matchAll(/« | »/g)) add('plain space inside « »', m);
      for (const m of s.matchAll(/[\p{L}]'[\p{L}]/gu)) add('straight apostrophe', m);
      for (const m of s.matchAll(/\b\d{1,2} [\p{L}]+\.? 20\d\d\b/gu)) add('a date with its year', m);
    }
  }
  return { faults: [...new Set(out)], texts };
}, sel);

module.exports = {
  x, h, assert, PHONE, COMPUTER, openM, onFail, endStep, turns, calmMuse, metaLog, ghlTexts, toolsOf, museSet, museOn,
  openPanel, ask, lastAnswer, cardOf, stateOf, museQuestion, museActions, bigPng, jpegSize, picturesOf, typo
};
