/* DEV ONLY — a pretend ✨ Muse (the real one is the server function `muse`, contract §5): canned answers STREAMED like
   the real one (`text/event-stream`, the same events: start, status, delta, card, open, done), and one card of each kind
   to try the panel and the cards (ask « montre-moi les cartes »). Nothing leaves the page: no model, no request out.
   Muse is switched on for the team in the pretend settings, and Hassan's account is the admin (« Demandes de
   changement »). What to ask:
   - « montre-moi les cartes » / « cards »: one card of each kind;
   - « montre-moi demain » / « show tomorrow »: Muse opens tomorrow's agenda (a phone folds the sheet);
   - « une place … » / « réserve … »: the places (moments), a tap gives the booking card;
   - « déplace … » / « move … »: a move card with the map;
   - « long » / « slow »: a slow answer (the status line says « Je cherche encore… »);
   - anything else: a short answer with a list, a table and the day's map. */
import { registerFn, put, uuid } from '../fake-server';
import { addDays, today } from '../../lib/dates';
import { ME, TRUCK } from '../demo-data';
import type { Card, CardMoment, ProposalBase, ProposalKind, BookingCard, MomentsCard } from '../../shared/muse/cardTypes';
import type { MuseActions, MuseEventType, MuseFinish, MuseLog, MuseLogRow } from '../../shared/muse/events';

const D = (n: number) => addDays(today(), n);
const soon = (min: number) => new Date(Date.now() + min * 60000).toISOString();
/** a row of « Questions de l'équipe » as the server answers it */
const logRow = (r: { id: string; staff_id: string; question: string; answer: string | null; finish: MuseFinish | null; photos: number; at: string }): MuseLogRow =>
  ({ ...r, staff_name: '', actor: 'person', error: null, outcome: null, tools: [], usd: 0, private: false });
const me = () => (globalThis as { __demoUser?: string }).__demoUser || ME.owner;

function base(kind: ProposalKind, target: ProposalBase['target'] = {}): ProposalBase {
  return { id: uuid(), kind, status: 'proposed', expires_at: soon(15), target, tainted: null, choices: [], changed: null, refused: null, steps: [], done: null };
}
function moment(n: number, day: string, block: string, addMin: number | null, best: boolean): CardMoment {
  return { n, day, block, win_start: null, win_end: null, flex: false, kind: 'truck', add_min: addMin, unmeasured: false, best,
    ask: { day, block, truckId: TRUCK.complet, lat: 45.4972, lng: -73.6588, when: block === 'am' ? 'matin' : 'après-midi' } };
}
const moveCard = (): Card => ({
  ...base('move', { job_id: 'j-4', day: D(1) }), type: 'action', choices: [{ choice: 'late_ok' }],
  title: 'Déplacer Kevin Nguyen à demain après-midi',
  lines: [{ label: 'Jour', before: 'aujourd’hui', after: 'demain' }, { label: 'Moment', before: 'après-midi', after: 'après-midi' }],
  warnings: [{ level: 'amber', words: 'Kevin Nguyen (demain, 13 h) sera en retard de 10 min' }],
  ask: { day: D(1), block: 'pm', truckId: TRUCK.complet, lat: 45.4955, lng: -73.6152, when: 'Demain, après-midi', exclude: 'j-4' }, message: null, place: null
});
const momentsCard = (area: boolean): MomentsCard => ({
  type: 'moments', id: uuid(), status: 'draft', expires_at: soon(30), taken: false, tainted: null,
  offers: [moment(1, D(2), 'pm', area ? null : 12, !area), moment(2, D(3), 'am', area ? null : 18, false), moment(3, D(3), 'pm', area ? null : 25, false)],
  area: area ? { label: 'Laval', lat: 45.6066, lng: -73.7124 } : null
});
function bookingFrom(id: string, m: CardMoment, others: CardMoment[]): BookingCard {
  return {
    ...base('booking', { customer_id: 'c-sophie', day: m.day }), id, type: 'booking',
    customer: { id: 'c-sophie', name: 'Sophie Lavoie' }, new_customer: null, dupes: [],
    car: { vehicle_id: 'v-sophie', year: 2021, make: 'Toyota', model: 'RAV4', vin: null },
    services: [{ service_id: 's-huile', name: 'Changement d’huile et filtre', qty: 1, unit_cents: 8999 }], total_cents: 8999,
    moment: m, others, place: null, area: null, text: { first_name: 'Sophie', off: null }, problem: null, notes: null
  };
}
/** one card of each kind (contract §3.4, §21, §22) */
function everyCard(): Card[] {
  const mo = momentsCard(false);
  return [
    moveCard(),
    bookingFrom(uuid(), mo.offers[0], mo.offers.slice(1)),
    mo,
    { ...base('moves', { day: D(1) }), type: 'order', day: D(1), was: {}, lists: [{ truck: TRUCK.complet, block: 'am', jobs: ['j-t1'] }, { truck: TRUCK.complet, block: 'pm', jobs: ['j-t2'] }], moved: ['j-t2'], auto: false, preview: null },
    { type: 'who', people: [{ customer_id: 'c-julie', name: 'Julie Tremblay' }, { customer_id: 'c-emilie', name: 'Émilie Côté' }] },
    { ...base('setting'), type: 'setting', part: 'services', title: 'Changement d’huile et filtre : nouveau prix', lines: [{ label: 'Prix', before: '89,99 $', after: '94,99 $' }], follows: ['Les rendez-vous déjà pris gardent leur prix.'], jobs: [] },
    { ...base('request'), type: 'request', title: 'Le bouton Réserver devrait être vert', words: 'Le bouton Réserver devrait être vert.', summary: 'Mettre le bouton « Réserver » en vert sur l’écran de réservation.', screen: '#/book', shots: 1, request_id: null, note: null },
    { ...base('customer', { customer_id: 'c-emilie' }), type: 'stop', first_name: 'Émilie', tainted: { via: 'chat', quote: 'STOP' } },
    { type: 'job', id: 'j-3' },
    { type: 'customer', id: 'c-sophie' },
    { type: 'invoice', id: 'f-1' },
    { type: 'day_map', day: D(0) }
  ];
}

interface Canned { status: string; text: string; cards: Card[]; open?: { href: string; words: string }; pause?: number }
function canned(q: string, en: boolean): Canned {
  const s = q.toLowerCase();
  if (/carte|card|démo|demo/.test(s)) return { status: en ? 'Getting the cards ready…' : 'Je prépare les cartes…', cards: everyCard(),
    text: en ? 'Here is **one card of each kind**. Nothing changes until you tap **Confirm**.' : 'Voici **une carte de chaque sorte**. Rien ne change tant que tu ne touches pas **Confirmer**.' };
  if (/montre|show/.test(s)) return { status: en ? 'Opening tomorrow’s schedule…' : 'J’ouvre l’agenda de demain…', cards: [], open: { href: `#/agenda/${D(1)}?view=day`, words: en ? 'tomorrow' : 'demain' },
    text: en ? 'I opened **tomorrow**: 2 appointments, the morning is still free.' : 'J’ai ouvert **demain** : 2 rendez-vous, le matin est encore libre.' };
  // « déplace » holds « place »: a move is asked first
  if (/déplac|deplac|move/.test(s)) return { status: en ? 'Preparing the change…' : 'Je prépare le changement…', cards: [moveCard()],
    text: en ? 'I propose to move Kevin to tomorrow afternoon. **Confirm on the card.**' : 'Je te propose de déplacer Kevin à demain après-midi. **Confirme sur la carte.**' };
  if (/place|réserv|reserv|book|spot/.test(s)) { const area = /laval/.test(s); return { status: en ? 'Working out the possible spots…' : 'Je calcule les places possibles…', cards: [momentsCard(area)],
    text: en ? 'Here are 3 spots. Tap one: the booking card comes, with the map.' : 'Voici 3 places. Touche-en une : la carte de réservation arrive, avec la carte.' }; }
  return {
    status: en ? 'Looking at today’s schedule…' : 'Je regarde l’agenda d’aujourd’hui…', cards: [{ type: 'day_map', day: D(0) }], pause: /long|lent|slow/.test(s) ? 9500 : 0,
    text: en
      ? 'Today:\n\n- **7 appointments**, 2 still to start\n- Kevin: *check engine*, start with the codes\n\n| Vehicle | Stops |\n|---|---|\n| Camion Complet | 5 |\n| Voiture | 2 |'
      : 'Aujourd’hui :\n\n- **7 rendez-vous**, 2 encore à commencer\n- Kevin : *check engine*, commence par les codes\n\n| Véhicule | Arrêts |\n|---|---|\n| Camion Complet | 5 |\n| Voiture | 2 |'
  };
}

/* ---------- what was asked in this demo (the thread, « Questions de l'équipe ») ---------- */
interface Asked { qid: string; staff_id: string; session: string; question: string; photos: number; answer: string; finish: 'stop' | 'stopped' | null; cards: Card[]; at: string }
const asked: Asked[] = [];
const stopped = new Set<string>();
const cards = new Map<string, Card>();
/** the proposals shown (their buttons answer from here) */
const keep = (list: Card[]) => { for (const c of list) if ('kind' in c || c.type === 'moments') cards.set(c.id, c); };

const wire = (event: MuseEventType, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
/** the answer, streamed: the status line, the words in small pieces, the cards, the end */
function stream(b: Record<string, unknown>): Response {
  const en = b.lang === 'en';
  const c = canned(String(b.question || ''), en);
  const row: Asked = { qid: uuid(), staff_id: me(), session: String(b.session || ''), question: String(b.question || ''), photos: Array.isArray(b.photos) ? b.photos.length : 0, answer: '', finish: null, cards: [], at: new Date().toISOString() };
  asked.push(row);
  keep(c.cards);
  const pieces = c.text.match(/[\s\S]{1,14}/g) || [];
  const timers: ReturnType<typeof setTimeout>[] = [];
  const body = new ReadableStream<Uint8Array>({
    start(ctl) {
      const enc = new TextEncoder();
      const send = (e: MuseEventType, d: unknown) => { try { ctl.enqueue(enc.encode(wire(e, d))); } catch { /* the reader went away */ } };
      const end = (finish: 'stop' | 'stopped') => { row.finish = finish; send('done', { qid: row.qid, finish }); try { ctl.close(); } catch { /* closed */ } };
      send('start', { qid: row.qid, session: row.session });
      send('status', { step: 'tool', tool: 'agenda', words: c.status });
      let i = 0;
      const next = () => {
        if (stopped.has(row.qid)) { end('stopped'); return; }
        if (i < pieces.length) { row.answer += pieces[i]; send('delta', { text: pieces[i++] }); timers.push(setTimeout(next, 45)); return; }
        for (const card of c.cards) { row.cards.push(card); send('card', { card }); }
        if (c.open) send('open', c.open);
        end('stop');
      };
      timers.push(setTimeout(next, 700 + (c.pause || 0)));
    },
    cancel() { for (const tm of timers) clearTimeout(tm); }
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' } });
}

const done = (c: Card): Card => ('kind' in c ? { ...c, status: 'done', done: { href: c.target.job_id ? `#/job/${c.target.job_id}` : null, undo: c.kind === 'move' } } as Card : c);

export function load() {
  // Muse on for the team; Hassan's account is the admin (contract §14.1, §22.1)
  put('settings', { id: '1', muse: { on: true, roles: { office: true, mechanic: true, treasurer: true }, budget_usd: 100, effort: 'medium', addresses: false, skip: [], admin_staff: ME.owner,
    chat: { draft_open: true, bot_staff: null, auto: { mode: 'off' } } } });
  registerFn('muse', (b) => {
    switch (b.action) {
      case 'ask': return stream(b);
      case 'stop': stopped.add(String(b.qid)); return { ok: true };
      case 'thread': return { ok: true, turns: asked.filter((a) => a.staff_id === me() && a.session === b.session).slice(-20).map((a) => ({ qid: a.qid, question: a.question, photos: a.photos, answer: a.answer, finish: a.finish, error: null, cards: a.cards, at: a.at })) };
      case 'log': return { ok: true, questions: [...asked].reverse().filter((a) => !b.staff_id || a.staff_id === b.staff_id).map((a) => logRow({ id: a.qid, staff_id: a.staff_id, question: a.question, answer: a.answer, finish: a.finish, photos: a.photos, at: a.at }))
        .concat(!b.staff_id || b.staff_id === ME.saleh ? [logRow({ id: 'mq-1', staff_id: ME.saleh, question: 'Ma journée : dans quel ordre ?', answer: 'Commence par Sophie (12 h 15), puis Kevin.', finish: 'stop', photos: 0, at: soon(-90) })] : []) } satisfies MuseLog;
      case 'actions': return { ok: true, actions: [...cards.values()].filter((c): c is Card & ProposalBase => 'kind' in c).map((c) => ({ id: c.id, question_id: null, staff_id: me(), staff_name: '', actor: 'person' as const, kind: c.kind, status: c.status, error: null, tainted: !!c.tainted, private: false, at: new Date().toISOString(), decided_at: null, steps: [], card: c })) } satisfies MuseActions<Card>;
      // the server's own shape (PilotList): its runs, the STOP cards waiting, the mode (review-app F9)
      case 'pilot': return { ok: true, mode: 'off', shadow_since: null, runs: [], stops: [], more: false };
      case 'requests': return { ok: true, requests: [] };
      case 'request_note': case 'cancel': case 'chat_sent': case 'chat_ignore': case 'pilot_pause': return { ok: true };
      case 'usage': return { ok: true, month: today().slice(0, 7), spent_usd: 12.4, budget_usd: 100, by_person: [{ staff_id: ME.owner, usd: 9.1 }, { staff_id: ME.saleh, usd: 3.3 }], drafts_usd: 0, pilot_usd: 0 };
      case 'version': return { ok: true, commit: 'demo' };
      case 'confirm': { const c = cards.get(String(b.id)); if (!c) return { ok: false, code: 'expired', error: 'Expirée : redemande à Muse.' }; const d = done(c); cards.set(String(b.id), d);
        return { ok: true, status: 'done', card: d, ...(c.type === 'booking' ? { text: { ok: true, status: 'sent' } } : {}) }; }
      case 'pick': { const m = cards.get(String(b.id)) as MomentsCard | undefined; const o = m?.offers.find((x) => x.n === Number(b.offer)); if (!m || !o) return { ok: false, code: 'expired', error: 'Expirée : redemande à Muse.' };
        const card = bookingFrom(m.id, o, m.offers.filter((x) => x !== o).slice(0, 2)); cards.set(m.id, card); return { ok: true, card }; }
      case 'revise': { const c = cards.get(String(b.id)); return c ? { ok: true, card: c } : { ok: false, code: 'expired', error: 'Expirée : redemande à Muse.' }; }
      case 'undo': { const card = { ...moveCard(), title: 'Remettre Kevin Nguyen à aujourd’hui après-midi' } as Card; keep([card]); return { ok: true, card }; }
      case 'proposal': { const c = cards.get(String(b.id)); return c && 'kind' in c ? { ok: true, kind: c.kind, args: c.target } : { ok: false, code: 'expired', error: 'Expirée : redemande à Muse.' }; }
      // the conversations' strip (E7): the lease while a conversation is open, then a draft with the booking card
      case 'chat_draft': {
        if (b.hold !== undefined) return { ok: true, held: !!b.hold, pilot: false };
        const card = bookingFrom(uuid(), moment(1, D(2), 'pm', 12, true), []);
        keep([card]);
        return { ok: true, status: 'draft', id: uuid(), words: 'Bonjour ! Oui, nous avons une place jeudi après-midi. Voulez-vous que je réserve ?', flags: [], card, asks: null, replaced: false, basis: 'demo' };
      }
      default: return { ok: false, code: 'action', error: 'Action inconnue.' };
    }
  });
}
