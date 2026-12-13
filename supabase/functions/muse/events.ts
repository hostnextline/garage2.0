/* A question to Muse, between the app and the function `muse` (contract §5.1, §5.3.3, §6): what the app sends, the
   stream that comes back, the plain answer. TWO copies, byte for byte: supabase/functions/muse/events.ts (the server)
   and src/shared/muse/events.ts (the app; src never imports supabase). src/features/muse/muse-server.test.ts compares
   them: change both or neither.

   On the wire: `text/event-stream; charset=utf-8`, each event `event: <type>\ndata: <one JSON line>\n\n`, `: ping` every
   10 s. A refusal before the stream starts is plain JSON (`MuseRefusal`) with its HTTP status. This file imports nothing:
   the card is a type parameter (the server: muse/cards.ts; the app: src/shared/muse/cardTypes.ts). */

export type MuseLang = 'fr' | 'en';

/** « where » the person is (§5.3.3): ids only, each read again AS the person on the server (an id they may not read is
    dropped); `path` = the screen's app address (`#/job/…`, `#/agenda/2026-12-15`) without its query */
export interface MuseWhere {
  path: string;
  job_id?: string; customer_id?: string; vehicle_id?: string; invoice_id?: string;
  day?: string; truck_id?: string; text_id?: string; call_id?: string;
}

/** `{action:'ask'}` (§5.1): only the NEW question (the history is the server's); photos = `data:image/jpeg;base64,…`
    (≤ 3, ≤ 1.5 MB each); `base` = the app's address (links of texts); `stream: false` → a `MuseAnswer` */
export interface MuseAsk {
  action: 'ask'; session: string; question: string; photos?: string[]; where?: MuseWhere; lang: MuseLang; base: string;
  stream?: boolean;
}

/** a refusal (§3.5, §5.1): its code (words in src/i18n/{fr,en}/errors.ts), the server's sentence, the seconds to wait
    (`busy`), the short reference of a server problem (« (code {ref}) ») */
export interface MuseFault { code: string; error: string; retry_after?: number; ref?: string }
export interface MuseRefusal extends MuseFault { ok: false }

/** how an answer ended (`muse_questions.finish`): stop = whole; length = Meta's token limit; cut = our limits, a broken
    stream or a row left running (§5.3); stopped = « Arrêter »; filter = Meta's content filter; error = a refusal */
export type MuseFinish = 'stop' | 'length' | 'cut' | 'stopped' | 'filter' | 'error';

/** a question's tokens and cost (§13): sent to the owner only */
export interface MuseUsage { in: number; cached: number; out: number; usd: number }

/** every event of §6 (`start` opens the stream, `done` closes it) */
export const MUSE_EVENTS = ['start', 'status', 'delta', 'card', 'open', 'error', 'done'] as const;
export type MuseEventType = (typeof MUSE_EVENTS)[number];

/** the data of each event (§6) */
export interface MuseEventData<Card = unknown> {
  /** the question's row is written: the app keeps `qid` (« Arrêter » sends it) */
  start: { qid: string; session: string };
  /** the status line: thinking, or the tool running (« Je regarde l'agenda de mardi… ») */
  status: { step: 'thinking' | 'tool'; tool?: string; words: string };
  /** words of the answer, appended */
  delta: { text: string };
  /** a card drawn in place, from ids and the server's preview (the model never writes it) */
  card: { card: Card };
  /** Muse opens a screen: an address the server built from the app's routes (checked again by the app) + the banner's words */
  open: { href: string; words: string };
  /** a refusal on the way (§3.5): the words so far stay */
  error: MuseFault;
  /** the end; `usage` to the owner only; `budget` to the owner only, once the month passed 80 % of it (§3.5, §13) */
  done: { qid: string; finish: MuseFinish; usage?: MuseUsage; budget?: MuseBudget };
}

/** the month's spend against its ceiling (US $) */
export interface MuseBudget { spent_usd: number; budget_usd: number }

/** one event of the stream, as written on the wire (`event:` = `event`, `data:` = `data`) */
export type MuseEvent<Card = unknown> = { [K in MuseEventType]: { event: K; data: MuseEventData<Card>[K] } }[MuseEventType];

/** `{action:'ask', stream:false}` (§5.1): the same answer at once */
export interface MuseAnswer<Card = unknown> {
  ok: true; qid: string; text: string; cards: Card[]; finish: MuseFinish; usage?: MuseUsage; budget?: MuseBudget;
}

/** who made a question or a proposal (§9): a person, a chat draft, the pilot */
export type MuseActor = 'person' | 'draft' | 'pilot';

/** one past question of the person's own conversation (`{action:'thread', session}` → `{ok, turns}`, oldest first, the
    last 20); `finish` null = still running; a row left running over 3 minutes reads `cut`; `error` = our code */
export interface MuseTurn<Card = unknown> {
  qid: string; question: string; answer: string | null; finish: MuseFinish | null; error: string | null; photos: number; at: string;
  /** the cards of its proposals, drawn again from their rows */
  cards: Card[];
}
export interface MuseThread<Card = unknown> { ok: true; turns: MuseTurn<Card>[] }

/** a tool a question ran: its name, whether it answered, how long (never its data) */
export interface MuseToolRun { name: string; ok: boolean; ms: number }

/** the owner's « Questions de l'équipe » → « Questions » (`{action:'log', staff_id?, before?}`: 100 at a time, newest
    first; `before` = the `at` of the last one shown); the admin's private rows only to him (§22.4) */
export interface MuseLogRow {
  id: string; staff_id: string; staff_name: string; actor: MuseActor; question: string; answer: string | null;
  finish: MuseFinish | null; error: string | null; outcome: string | null; photos: number; tools: MuseToolRun[];
  usd: number; private: boolean; at: string;
}
export interface MuseLog { ok: true; questions: MuseLogRow[] }

/** « Actions » (`{action:'actions', staff_id?, before?}`): every proposal, newest first, 100 at a time */
export interface MuseActionRow<Card = unknown> {
  id: string; question_id: string | null; staff_id: string; staff_name: string; actor: MuseActor; kind: string;
  status: string; error: string | null; tainted: boolean; private: boolean; at: string; decided_at: string | null;
  steps: { step: string; ok: boolean; code: string | null; at: string }[];
  /** the card drawn again from the row (null: a kind no longer known) */
  card: Card | null;
}
export interface MuseActions<Card = unknown> { ok: true; actions: MuseActionRow<Card>[] }

/** the month's spend (`{action:'usage'}`, the owner; Réglages → Muse « Dépensé ce mois »): `by_person` = the team's
    questions, then the chat drafts and the pilot apart; the private rows count in the totals */
export interface MuseUsageAnswer {
  ok: true; month: string; spent_usd: number; budget_usd: number;
  by_person: { staff_id: string; name: string; usd: number }[]; drafts_usd: number; pilot_usd: number;
}
