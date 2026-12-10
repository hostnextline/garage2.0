// The lint of the words Muse writes to a customer (contract §21.3): on every draft (A: each flag shown in red, the person
// decides) and on every pilot reply (B: any flag = nothing sent, hand-off `lint`), on the words BEFORE the pilot's signature
// is appended and before the server fills `{rdv}` (the appointment's own words are the server's, never linted).
// Pure, no import: the app's unit tests read this file (src/shared/muse/chat/chat-server.test.ts). Owner: E7.

/** what a flag is about; the strip says it in the person's words (museChat `flag.*`) */
export type LintFlag = 'url' | 'number' | 'amount' | 'day' | 'hour' | 'staff' | 'customer' | 'promise' | 'long';
/** one flag and the words that raised it, as written */
export interface Flag { flag: LintFlag; words: string }

/** what the words may say, from the run's profile (§21.3) */
export interface LintFacts {
  /** amounts that may be written (cents): the price list, the customer's own jobs' lines and totals */
  cents: readonly number[];
  /** the dates that may be named (YYYY-MM-DD): this run's offers, the customer's own appointments */
  days: readonly string[];
  /** the garage's working days the profile gives (0 = Sunday … 6 = Saturday) */
  weekdays: readonly number[];
  /** the times of day that may be written (minutes after midnight): offers', blocks', the working hours */
  minutes: readonly number[];
  /** the team's names (`full_name` / `short_name` words of 3+ letters), the pilot's own row and this customer's own name left out */
  staff: readonly string[];
  /** the names of the other files of a shared number */
  others: readonly string[];
  /** the garage's own number (10 digits): the one number the words may hold */
  phone: string | null;
  /** today in Montréal (YYYY-MM-DD): « demain » is a date */
  today: string;
}

/** the most a text to a customer may hold (§21.3) */
export const MAX_CHARS = 480;

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const digitsOf = (s: string) => s.replace(/\D/g, '');

/* ———— links: any address, any name.ending (« his-paiement.xyz/p »: no list of endings, review-chats F4); the ending in
   lower case, so « H.I.S » and « p.m. » are no link ———— */
const URL_RE = /\bhttps?:\/\/\S+|\bwww\.\S+|\{lien\}|\{link\}/giu;
const DOMAIN_RE = /(?<![\p{L}\p{N}@.-])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.[a-z]{2,24}(?![\p{L}\p{N}])(?:\/\S*)?/gu;

/* ———— numbers: a run of 7 digits or more (spaces, dots, dashes, brackets between them), never an ISO date ———— */
const NUMBER_RE = /\+?\(?\d(?:[\s.()-]{0,2}\d){6,}/gu;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/* ———— amounts: « 79,99 $ », « 80 $ », « $79.99 », « 20 dollars », « 40 bucks », and a price with no « $ » before its
   taxes (« 40 + taxes », « 49,99 plus tx »: review-chats F4) ———— */
const AMOUNT_RE = /\$\s?(\d{1,3}(?:[   ,]\d{3})*|\d+)(?:[.,](\d{1,2}))?(?!\d)|(?<![\d.,])(\d{1,3}(?:[   ]\d{3})*|\d+)(?:[.,](\d{1,2}))?\s?(?:\$|dollars?\b|piasses?\b|piastres?\b|bucks?\b|\+\s?(?:tx|taxes?)\b|plus\s+(?:les\s+)?(?:tx|taxes?)\b)/giu;
function centsOf(whole: string, part: string | undefined): number {
  const w = Number(whole.replace(/[   ,]/g, ''));
  const c = part ? Number(part.padEnd(2, '0')) : 0;
  return w * 100 + c;
}

/* ———— days ———— */
const WEEKDAYS: [RegExp, number][] = [
  [/^(?:dimanche|sunday|dim\.|sun\.)$/, 0], [/^(?:lundi|monday|lun\.|mon\.)$/, 1], [/^(?:mardi|tuesday|mar\.|tue\.|tues\.)$/, 2],
  [/^(?:mercredi|wednesday|mer\.|wed\.)$/, 3], [/^(?:jeudi|thursday|jeu\.|thu\.|thur\.|thurs\.)$/, 4],
  [/^(?:vendredi|friday|ven\.|fri\.)$/, 5], [/^(?:samedi|saturday|sam\.|sat\.)$/, 6]
];
const WEEKDAY_RE = /\b(?:dimanche|lundi|mardi|mercredi|jeudi|vendredi|samedi|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b|\b(?:dim|lun|mar|mer|jeu|ven|sam|sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)\./giu;
const MONTHS: [RegExp, number][] = [
  [/^(?:janv?\.?|janvier|jan\.?|january)$/, 1], [/^(?:fevr?\.?|fevrier|feb\.?|february)$/, 2], [/^(?:mars|mar\.?|march)$/, 3],
  [/^(?:avr\.?|avril|apr\.?|april)$/, 4], [/^(?:mai|may)$/, 5], [/^(?:juin|june?\.?)$/, 6], [/^(?:juil\.?|juillet|jul\.?|july)$/, 7],
  [/^(?:aout|aug\.?|august)$/, 8], [/^(?:sept?\.?|septembre|september)$/, 9], [/^(?:oct\.?|octobre|october)$/, 10],
  [/^(?:nov\.?|novembre|november)$/, 11], [/^(?:dec\.?|decembre|december)$/, 12]
];
const MONTH_WORD = String.raw`janv?\.?|janvier|jan\.?|january|f[ée]vr?\.?|f[ée]vrier|feb\.?|february|mars|march|avr\.?|avril|apr\.?|april|mai|may|juin|june?\.?|juil\.?|juillet|jul\.?|july|ao[ûu]t|aug\.?|august|sept?\.?|septembre|september|oct\.?|octobre|october|nov\.?|novembre|november|d[ée]c\.?|d[ée]cembre|december`;
/** « 17 déc. », « 17 décembre » (French order) or « December 17 » (English order) */
const DATE_RE = new RegExp(String.raw`\b(\d{1,2})(?:er)?\s+(${MONTH_WORD})(?![\p{L}])|\b(${MONTH_WORD})\s+(\d{1,2})(?:st|nd|rd|th)?\b`, 'giu');
/** words that are a date by themselves (days after today) */
const RELATIVE: [RegExp, number][] = [[/^(?:aujourd'hui|aujourd’hui|today|ce soir|tonight)$/, 0], [/^(?:demain|tomorrow)$/, 1], [/^(?:apres-demain|apres demain)$/, 2]];
const RELATIVE_RE = /\b(?:aujourd['’]hui|today|ce soir|tonight|demain|tomorrow|apr[èe]s[- ]demain)\b/giu;

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

/* ———— hours: « 13 h », « 8 h 30 », « 8h30 », « 13:00 », « 1 p.m. », « midi » ———— */
const HOUR_RE = /(?<![\d:])(\d{1,2})\s?h(?:eures?)?(?:\s?(\d{2}))?(?![\p{L}\d])|(?<![\d:])(\d{1,2}):(\d{2})(?!\d)(?:\s?([ap])\.?\s?m\.?)?|(?<![\d:])(\d{1,2})\s?([ap])\.?\s?m\b\.?|\b(midi|noon|minuit|midnight)\b/giu;
/** « 1 h de travail », « environ 2 h »: a length, not a time of day */
const LENGTH_BEFORE = /(?:environ|à peu près|a peu pres|pendant|prend|prendra|dure|durée|duree|en|about|around|takes|take|for|within|in)\s*$/iu;
const LENGTH_AFTER = /^\s*(?:de travail|of work|de route|of driving)/iu;

/* ———— promises Muse never makes (fr / en): a gift, a discount in any words, a percentage (« 50 % de réduction »,
   « 50% off »; the taxes' own percentages aside) ———— */
const PROMISE_RE = /(?<![\p{L}])(?:gratuit\p{L}*|rabais|garanti\p{L}*|rembours\p{L}*|r[ée]duction\p{L}*|escompte\p{L}*|moiti[ée] prix|demi-prix|sans frais|à nos frais|a nos frais|aux frais de la maison|cadeau\p{L}*|free|discount\p{L}*|guarant\p{L}*|warrant\p{L}*|refund\p{L}*|half price|half off|no charge|complimentary|on the house)(?![\p{L}])|(?<![\d.,])\d+(?:[.,]\d+)?\s?%/giu;
const POLITE_FREE = /\bfeel free\b/giu;
/** « TPS 5 % », « TVQ 9,975 % »: the taxes, not a promise */
const TAX_BEFORE = /(?:tps|tvq|gst|qst|tvh|hst|taxes?)\s*(?:de\s*)?$/iu;

/** a name word: 3 letters or more (« Jean-Pierre » is « Jean » and « Pierre ») */
const NAME_TOKEN = /\p{L}[\p{L}'’]{2,}/gu;

/** every flag of the words (none = clean); the same words twice give the same flags in the same order */
export function lint(words: string, f: LintFacts): Flag[] {
  const text = String(words ?? '').replace(/\{rdv\}/g, ' ');
  const out: Flag[] = [];
  const add = (flag: LintFlag, w: string) => { const s = w.trim(); if (!out.some((x) => x.flag === flag && x.words === s)) out.push({ flag, words: s }); };

  for (const m of text.matchAll(URL_RE)) add('url', m[0]);
  for (const m of text.matchAll(DOMAIN_RE)) if (!out.some((x) => x.flag === 'url' && x.words.includes(m[0].trim()))) add('url', m[0]);

  const garage = f.phone ? digitsOf(f.phone).slice(-10) : '';
  for (const m of text.matchAll(NUMBER_RE)) {
    const raw = m[0].trim();
    if (ISO_DAY.test(raw)) continue;
    const d = digitsOf(raw);
    if (d.length < 7) continue;
    if (garage && d.slice(-10) === garage) continue;
    add('number', raw);
  }

  const allowed = new Set(f.cents.map((c) => Math.round(Math.abs(c))));
  for (const m of text.matchAll(AMOUNT_RE)) {
    const cents = m[1] != null ? centsOf(m[1], m[2]) : centsOf(m[3], m[4]);
    if (!allowed.has(cents)) add('amount', m[0]);
  }

  const days = new Set(f.days);
  const weekdays = new Set([...f.weekdays, ...f.days.map(weekdayOf)]);
  for (const m of text.matchAll(WEEKDAY_RE)) {
    const key = fold(m[0]);
    const wd = WEEKDAYS.find(([re]) => re.test(key))?.[1];
    if (wd != null && !weekdays.has(wd)) add('day', m[0]);
  }
  for (const m of text.matchAll(DATE_RE)) {
    const dayNum = Number(m[1] ?? m[4]);
    const monthWord = fold(m[2] ?? m[3]).replace(/\s+/g, '');
    const month = MONTHS.find(([re]) => re.test(monthWord))?.[1];
    if (!month) continue;
    const ok = [...days].some((d) => Number(d.slice(5, 7)) === month && Number(d.slice(8, 10)) === dayNum);
    if (!ok) add('day', m[0]);
  }
  for (const m of text.matchAll(RELATIVE_RE)) {
    const n = RELATIVE.find(([re]) => re.test(fold(m[0]).replace(/\s+/g, ' ')))?.[1];
    if (n != null && !days.has(addDays(f.today, n))) add('day', m[0]);
  }

  const minutes = new Set(f.minutes);
  for (const m of text.matchAll(HOUR_RE)) {
    const at = m.index ?? 0;
    let min: number | null = null;
    if (m[1] != null) {
      if (LENGTH_BEFORE.test(text.slice(Math.max(0, at - 24), at)) || LENGTH_AFTER.test(text.slice(at + m[0].length))) continue;
      min = Number(m[1]) * 60 + Number(m[2] ?? 0);
      if (Number(m[1]) > 24) continue;
    } else if (m[3] != null) {
      const h = Number(m[3]) % 12 + (m[5] && fold(m[5]) === 'p' ? 12 : 0);
      min = (m[5] ? h : Number(m[3])) * 60 + Number(m[4]);
    } else if (m[6] != null) {
      min = (Number(m[6]) % 12 + (fold(m[7]) === 'p' ? 12 : 0)) * 60;
    } else if (m[8] != null) {
      min = /midi|noon/i.test(m[8]) ? 720 : 0;
    }
    if (min != null && !minutes.has(min) && !minutes.has(min % 1440)) add('hour', m[0]);
  }

  const staff = new Set(f.staff.map(fold));
  const others = new Set(f.others.map(fold));
  for (const m of text.matchAll(NAME_TOKEN)) {
    const k = fold(m[0]).replace(/['’]s$/, '');
    if (staff.has(k)) add('staff', m[0]);
    else if (others.has(k)) add('customer', m[0]);
  }

  const promises = text.replace(POLITE_FREE, ' ');
  for (const m of promises.matchAll(PROMISE_RE)) {
    if (m[0].endsWith('%') && TAX_BEFORE.test(promises.slice(Math.max(0, (m.index ?? 0) - 12), m.index ?? 0))) continue;
    add('promise', m[0]);
  }

  if (String(words ?? '').length > MAX_CHARS) add('long', String(String(words).length));
  return out;
}

/** the name words a lint compares (3+ letters, folded), from full names and short names; `but` = words never counted
    (the customer's own name, the pilot's own row) */
export function nameTokens(names: readonly (string | null | undefined)[], but: readonly (string | null | undefined)[] = []): string[] {
  const drop = new Set(but.flatMap((n) => [...String(n ?? '').matchAll(NAME_TOKEN)].map((m) => fold(m[0]))));
  const all = names.flatMap((n) => [...String(n ?? '').matchAll(NAME_TOKEN)].map((m) => fold(m[0])));
  return [...new Set(all.filter((t) => !drop.has(t)))];
}
