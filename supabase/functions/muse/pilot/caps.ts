// The pilot's rules that need no database (contract §13, §21.5): the words that hand a text to a person (checked in code,
// never by the model), a STOP-like message, the hours, the caps, the time budget of one run. The chats' strip (A) uses
// `stopLike` too (§21.2: a STOP newest message gets no draft, only the STOP card).
// Pure, no import: the app's unit tests read this file (src/shared/muse/chat/chat-server.test.ts). Owner: E7.

/** why a text is left to a person (`muse_questions.reason` of a `handoff` run; the push and « Pilote automatique » say it) */
export type HandOff =
  | 'stop' | 'human' | 'move' | 'cancel' | 'complaint' | 'refund' | 'warranty' | 'insurance' | 'owed' | 'wrong_number'
  | 'attachment' | 'no_position' | 'shared' | 'lint' | 'asked' | 'model' | 'book' | 'book_text';

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** STOP / ARRÊT / ARRÊTE / ARRÊTEZ / UNSUBSCRIBE / DÉSABONNER and the carriers' own opt-out words (STOPALL, CANCEL, END,
    QUIT: errata 15), alone or repeated, with « svp / please / merci » at most (case, accents, spaces and punctuation aside;
    « arrête » and « arrete »: fix2 C; « Stop!!! Arrêtez », « STOP STOP », « Cancel please ») */
const STOP_WORDS = new Set(['stop', 'stopall', 'arret', 'arrete', 'arretez', 'arreter', 'unsubscribe', 'unsub', 'desabonner', 'desabonnez', 'desabo',
  'desinscrire', 'optout', 'revoke', 'sotp', 'stpo', 'tsop']);
/** the carriers' words that are also ordinary words (« Please cancel » = the appointment, « fin de semaine »): alone or
    repeated only */
const BARE_STOP = new Set(['cancel', 'end', 'quit', 'fin']);
const POLITE = new Set(['svp', 'stp', 'please', 'plz', 'pls', 'merci', 'thanks', 'thank', 'you', 's', 'il', 'vous', 'plait', 'now', 'maintenant', 'me']);
/** a stop word, its letters repeated too (« Stopppp », « STOOOP ») */
const isStop = (x: string) => STOP_WORDS.has(x) || STOP_WORDS.has(x.replace(/(.)\1+/g, '$1'));
export function stopLike(words: string): boolean {
  const w = fold(String(words ?? '')).split(/[^a-z]+/).filter(Boolean);
  if (!w.length) return false;
  if (STOP_WORDS.has(w.join('')) || w.every((x) => BARE_STOP.has(x) || isStop(x))) return true;
  return w.some(isStop) && w.every((x) => isStop(x) || POLITE.has(x));
}

/** the customer asks to stop the texts in other words (« Ne me textez plus », « Arrêtez de m'écrire », « Stop texting
    me », « STOP svp »): STOP-like too — no reply, the STOP card (review-chats F7). Folded, apostrophes as spaces */
const OPT_OUT = /\b(?:(?:arrete[sz]?|arreter|cesse[sz]?|cesser) (?:de |d )?(?:me |m )?(?:ecrire|texter|textez|envoyer|contacter|harceler|deranger|spammer|achaler)|(?:pu|plus) (?:rien )?recevoir|arret\w*(?: \w+){0,3} (?:textos?|texts?|messages?|sms|spam\w*|courriels?|ecri\w*|contact\w*)|stop (?:les |vos |tes |ces |ce |de |d |the |your )?(?:messages?|textos?|texts?|sms|spam\w*|courriels?|appels?|rappels?)|(?:me|m) (?:text\w*|ecri\w*|contact\w*|envoie\w*) (?:pu|plus)|text\w*[- ]moi (?:pu|plus)|(?:retire[rz]?|enleve[rz]?|ote[rz]?|efface[rz]?)[- ](?:mon nom|mon contact)|ne (?:me |m )?(?:ecri\w*|text\w*|contact\w*|envoy\w*|derang\w*) plus|ne plus (?:me |m )?(?:ecrire|texter|contacter|envoyer|deranger|recevoir)|plus (?:jamais )?de (?:textos?|messages?|sms)|(?:veux|veut|voulons|voulais) plus (?:recevoir|avoir) |desabonn\w*|desinscri\w*|unsubscrib\w*|opt (?:me )?out|stop (?:texting|messaging|sending|contacting|writing|it|now)|(?:please|pls|plz) stop|(?:don ?t|do not) (?:text|message|contact) me|(?:retire[rz]?|enleve[rz]?|ote[rz]?|sorte[rz]?)[- ](?:moi|mon numero)|de (?:votre|ta|vos) liste|remove me|take me off|from your (?:list|contacts)|no more (?:texts?|messages?|sms)|laisse[rz]?[- ](?:moi|nous) tranquilles?|leave (?:me|us) alone)\b|^\W*(?:stop|arret|arrete|arretez)\W+(?:svp|stp|s il vous plait|please|merci|thanks?)\W*$/;
const folded = (words: string) => fold(String(words ?? '')).replace(/['’]/g, ' ').replace(/\s+/g, ' ').trim();
/** STOP alone, or the customer asking to stop the texts in other words */
export function optOut(words: string): boolean {
  return stopLike(words) || OPT_OUT.test(folded(words));
}

/** the words of each hand-off, folded (no accents, lower case); the first that matches is the reason */
const WORDS: [Exclude<HandOff, 'stop' | 'attachment' | 'no_position' | 'shared' | 'lint' | 'asked' | 'model' | 'book' | 'book_text'>, RegExp][] = [
  ['wrong_number', /\b(?:mauvais numero|pas le bon numero|wrong number)\b/],
  // a person asked for, or a call (« Appelez-moi », « Can you call me? »)
  // (« Pouvez-vous me rappeler ? », « Tu peux m'appeler ? », « Me téléphoner », « Ring me »: fix2 C; never « je m'appelle Marc »)
  // errata 15: « parler à … », « speak / talk to … », any word of a call (« appel », « caller », « call », « phone »,
  // « téléphone »; never « je m'appelle »)
  // fix4 B (verify3): stems, and over-catch on purpose (a hand-off only gives the text to a person): « contacte(z)-moi »,
  // « joignez-moi », « jaser avec le boss », « le patron / gérant », « coup de fil », « bout du fil », « tel moi », « Appelle
  // stp » (never « je m'appelle », « il s'appelle »), « rappel », « humian », « give me a ring / buzz », « stop » as a word
  // anywhere (« stop » ALONE or the opt-out phrases are `stop`, above)
  ['human', /\b(?:humain|human|hum[aeiou]{1,3}n\w*|quelqu ?un|someone|somebody|une vraie personne|real person|a person|hassan|r?appel(?:ez|le|er)[- ]?moi|telephonez[- ]?moi|(?:me|m) (?:rappel(?:er|ez|le|les)|appel(?:er|ez)|telephon\w*|contact\w*|joindre)|call me|give me a call|phone me|ring me|(?:se )?parler (?:a|au|aux|avec)|speak (?:to|with)|talk (?:to|with)|(?<!\b[mst] )appel\w*|rappel\w*|caller|call\w*|phone\w*|telephon\w*|tel[- ]?moi|contact\w*[- ]moi|joign\w*|rejoindre|jaser|boss|patron|gerant\w*|proprio\w*|proprietaire|responsable|manager|superviseur|bout du fil|coup de fil|ring|buzz|stop\w*)\b/],
  ['cancel', /\b(?:an+ul+\w*|cancel\w*)\b/],
  // a change of the visit, or « I won't be there » (« Je ne serai pas là jeudi », « I can't make it Thursday »)
  ['move', /\b(?:deplac\w*|report\w*|reschedul\w*|changer? (?:de |mon |ma |le |la |l )?(?:rendez|rdv|heure|date|jour|plage)\w*|change (?:my |the )?(?:appointment|time|date|day)|autre (?:jour|date|heure|moment|plage)|another (?:day|date|time)|move (?:my|the|it)\b|(?:je )?(?:ne )?(?:serai|suis|serais) (?:pas|plus) (?:la|disponible|dispo)|can ?t make it|cannot make it|won ?t be (?:there|home|available)|will not be (?:there|home|available))/],
  // a complaint, anger (« Je suis fâché », « C'est inacceptable », « I am so angry »)
  ['complaint', /\b(?:plainte\w*|plaindre|insatisf\w*|mecontent\w*|decu\w*|pas content\w*|pas satisf\w*|arnaque\w*|complain\w*|unhappy|not happy|disappointed|dissatisfied|scam\w*|fache\w*|en colere|furieu\w*|inacceptable|unacceptable|merde|marde|chier|pourri\w*|poubelle|scandal\w*|degueu\w*|voleurs?|honte\w*|ridicule|ridiculous|angry|furious|horrible|terrible|worst)\b/],
  ['refund', /\b(?:rembours\w*|refund\w*|money back|(?:redonn|rend)\w*[- ](?:moi )?(?:mon |notre |l )?argent|mon argent|my money)\b/],
  ['warranty', /\b(?:garanti\w*|warrant\w*|guarante\w*)\b/],
  ['insurance', /\b(?:assuran\w*|assureur\w*|insurance|insurer)\b/],
  // (never « due » nor « balance »: « my car is due for an oil change », « tire balance »)
  ['owed', /\b(?:factur\w*|invoice\w*|payer|paye|paie|paiement\w*|payment\w*|pay|paid|solde|je (?:vous )?dois|owe|owed|owing)\b/]
];

/** the hand-off the newest inbound text asks for, in code (§21.5): STOP alone, a person asked for, a move / cancel /
    complaint / refund / warranty / insurance / money owed, « mauvais numéro », an attachment; null = none */
export function handOffOf(words: string, files: number): HandOff | null {
  if (optOut(words)) return 'stop';
  if (files > 0) return 'attachment';
  const w = folded(words);
  return WORDS.find(([, re]) => re.test(w))?.[0] ?? null;
}
/** the hand-off of the customer's texts not answered yet (every inbound after the last outbound, the conversation oldest
    first): a STOP-like one first, else the first that asks one (review-chats F3: « annuler » then « Merci ») */
export function handOffOfAll<M extends { dir: 'in' | 'out'; body?: string | null; files?: readonly unknown[] | null }>(messages: readonly M[]): HandOff | null {
  const out = messages.map((m) => m.dir).lastIndexOf('out');
  const open = messages.slice(out + 1).filter((m) => m.dir === 'in');
  const each = open.map((m) => handOffOf(m.body ?? '', (m.files ?? []).length));
  return each.includes('stop') ? 'stop' : each.find((x) => x != null) ?? null;
}

/** the pilot's hours (`settings.muse.chat.auto.hours`): « HH:MM », days 0 = Sunday … 6 = Saturday */
export interface Hours { from: string; to: string; days: number[] }
const minuteOf = (hhmm: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? '')); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
/** is `now` inside the pilot's hours and days, in Montréal */
export function inHours(now: Date, h: Hours): boolean {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  const min = (Number(get('hour')) % 24) * 60 + Number(get('minute'));
  const from = minuteOf(h.from), to = minuteOf(h.to);
  return Array.isArray(h.days) && h.days.includes(day) && Number.isFinite(from) && Number.isFinite(to) && min >= from && min < to;
}

/** the caps (`settings.muse.chat.auto.caps`, §13) */
export interface Caps { per_number_day: number; per_day: number; bookings_day: number; booking_per_customer_days: number }
/** what the pilot did already: replies to this number in 24 h, replies today, bookings today, a booking of this customer
    in the last `booking_per_customer_days` days */
export interface Done { number_day: number; day: number; bookings_day: number; customer_booked: boolean }
/** no reply at all past these (`capped`) */
export function repliesCapped(d: Done, c: Caps): boolean {
  return d.number_day >= c.per_number_day || d.day >= c.per_day;
}
/** may it book alone once more (the reply may still go, without the booking) */
export function mayBookMore(d: Done, c: Caps): boolean {
  return d.bookings_day < c.bookings_day && !d.customer_booked;
}

/* ———— what it answers ———— */

/** it answers only an inbound of the last 30 min */
export const FRESH_MS = 30 * 60_000;
/** GoHighLevel's latest inbound, newer than the last outbound and < 30 min old (the conversation oldest first); null =
    nothing to answer (`unverified`: a webhook GoHighLevel does not back up, an answer already given, an old text) */
export function latestInbound<M extends { dir: 'in' | 'out'; at: string | null }>(messages: readonly M[], now = Date.now()): M | null {
  const last = messages[messages.length - 1];
  if (!last || last.dir !== 'in' || !last.at || now - Date.parse(last.at) > FRESH_MS) return null;
  return last;
}

/* ———— the time of one run (§13, §21.5): ≤ 140 s from the wake, under the platform's 150 s kill ———— */
export const RUN_MS = 140_000;
/** the model never gets more than this */
export const MODEL_MAX_MS = 60_000;
/** less than this left is not worth a model call */
export const MODEL_MIN_MS = 5_000;
/** a text is started only with this much left (GoHighLevel's own SEND_MS, `_shared/ghl.ts`) */
export const SEND_MS = 10_000;

/** the model's time: min(60 s, 140 s − elapsed); 0 = no model call (nothing will be sent) */
export function modelMs(elapsedMs: number): number {
  const left = Math.min(MODEL_MAX_MS, RUN_MS - elapsedMs);
  return left >= MODEL_MIN_MS ? left : 0;
}
/** may a text start now (it must end before the run's 140 s) */
export function maySend(elapsedMs: number): boolean {
  return RUN_MS - elapsedMs >= SEND_MS;
}

/* ———— `settings.muse.chat` (§14.1), every key with its default ———— */

export type PilotMode = 'off' | 'shadow' | 'on';
export interface AutoCfg {
  mode: PilotMode; shadow_since: string | null; hours: Hours; wait_s: number; caps: Caps; budget_usd: number;
  /** « Réserver seul » */
  book: boolean;
  /** the services it may book alone (ids); null = every service with a fixed price */
  services: string[] | null;
  sign: string;
}
export interface ChatCfg { draft_open: boolean; bot_staff: string | null; auto: AutoCfg }

export const SIGN = '— Muse, l’assistant de H.I.S. Écrivez HUMAIN pour parler à quelqu’un.';
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const num = (v: unknown, d: number, min: number, max: number) => { const n = Number(v); return v != null && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };

/** the chats' settings as stored, each missing or wrong key at its default (wait 0–60 s, the caps, 20 $ US…) */
export function chatCfg(raw: unknown): ChatCfg {
  const c = obj(raw), a = obj(c.auto), h = obj(a.hours), k = obj(a.caps);
  const mode = a.mode === 'shadow' || a.mode === 'on' ? a.mode : 'off';
  const days = Array.isArray(h.days) ? h.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [1, 2, 3, 4, 5, 6];
  return {
    draft_open: c.draft_open !== false,
    bot_staff: typeof c.bot_staff === 'string' && c.bot_staff ? c.bot_staff : null,
    auto: {
      mode, shadow_since: typeof a.shadow_since === 'string' ? a.shadow_since : null,
      hours: { from: typeof h.from === 'string' ? h.from : '08:00', to: typeof h.to === 'string' ? h.to : '20:00', days },
      wait_s: num(a.wait_s, 60, 0, 60),
      caps: {
        per_number_day: num(k.per_number_day, 3, 0, 50), per_day: num(k.per_day, 30, 0, 500),
        bookings_day: num(k.bookings_day, 6, 0, 50), booking_per_customer_days: num(k.booking_per_customer_days, 7, 0, 60)
      },
      budget_usd: num(a.budget_usd, 20, 0, 10000),
      book: a.book !== false,
      services: Array.isArray(a.services) ? a.services.filter((x): x is string => typeof x === 'string') : null,
      sign: typeof a.sign === 'string' && a.sign.trim() ? a.sign.trim().slice(0, 200) : SIGN
    }
  };
}
