/* A moment of the planner, in the card's words (contract §3.4, §7.5): « Jeu. 17 déc. », « 13 h – 17 h », « Avec le
   camion », « + 12 min de route », « Meilleur ». Never a mechanic's name nor a vehicle's: only the car or the truck. An
   area's moment carries no minutes until the address is picked. Pure (tested in words.test.ts). */
import { t } from '../../../lib/i18n';
import { clock, duration } from '../../../lib/dates';
import { blockOfKey } from '../../../data/select';
import type { CardAppointment, CardMoment } from '../cardTypes';
import type { Lang } from '../../../data/types';

export interface MomentWords { day: string; hours: string; kind: string | null; road: string | null; best: boolean }

/** « Jeu. 17 déc. » */
export function dayShort(day: string, l: Lang): string {
  const d = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  const s = new Intl.DateTimeFormat(l === 'en' ? 'en-CA' : 'fr-CA', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(d);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** `area`: the moments of an area (no minutes said) */
export function momentWords(m: CardMoment, l: Lang, area = false): MomentWords {
  let hours: string;
  if (m.block === 'day' || m.block == null) {
    hours = m.win_start != null && m.win_end != null ? t('museCards.moments.hours', { from: clock(m.win_start, l), to: clock(m.win_end, l) }, l) : t('museCards.moments.flex', undefined, l);
  } else {
    const b = blockOfKey(m.block as 'am' | 'pm' | 'eve');
    hours = t('museCards.moments.hours', { from: clock(b.start, l), to: clock(b.end, l) }, l);
  }
  // « avec le camion » never breaks inside (ERRATA 81: « avec le » at a line's end, « camion » on the next)
  const kind = m.kind === 'car' ? unbroken(t('museCards.moments.withCar', undefined, l)) : m.kind === 'truck' ? unbroken(t('museCards.moments.withTruck', undefined, l)) : null;
  let road: string | null = null;
  if (!area) {
    if (m.unmeasured) road = t('museCards.moments.unmeasured', undefined, l);
    // never broken inside (ERRATA 70: « + » alone at the end of a line, « route » alone on the next)
    else if (m.add_min != null) road = unbroken(t('museCards.moments.road', { d: duration(m.add_min, l) }, l));
  }
  // a clock's hours never break (« 8 h – 12 h »); « Dans la journée » is words
  const timed = m.block !== 'day' && m.block != null || (m.win_start != null && m.win_end != null);
  return { day: dayShort(m.day, l), hours: timed ? unbroken(hours) : hours, kind, road, best: m.best && !m.unmeasured && !area };
}

/** the server's French words as a French reader expects them on screen (ERRATA 76, verify11's W6 reader): no-break spaces
    between a number and its unit (« 8 h – 12 h », « 8 h 15 », « 45 min », « 94,99 $ », « 30 % »), inside « », before « : »
    (a narrow one before « ; ? ! »), before the « · » separator. Display only: what was sent or kept never changes */
export function frSpaces(s: string, l: string = 'fr'): string {
  if (l !== 'fr' || !s) return s;
  return s
    .replace(/(\d) (?=(?:h|min|\$|km|%)(?![\p{L}]))/gu, '$1\u00a0')
    .replace(/(\d\u00a0h) (?=\d\d(?!\d))/g, '$1\u00a0')
    .replace(/« /g, '«\u00a0').replace(/ »/g, '\u00a0»')
    .replace(/([\p{L}\d»)]) :/gu, '$1\u00a0:')
    .replace(/([\p{L}\d»)]) ([;?!])/gu, '$1\u202f$2')
    .replace(/ ·/g, '\u00a0·');
}
/** ERRATA 89: Muse's own words as the screen shows them (an answer in the panel, the words of a draft flagged in a
    conversation) — the cards' typography, display only (what is kept or sent stays as written): a number never leaves its
    word (« 3 rendez-vous », « 3 arrêts »: a no-break space, the markdown marks between them seen through), and in French
    `frSpaces` (no-break spaces before « : », narrow ones before « ; ? ! », inside « », a unit after its number) — a mark
    of bold or italics just before the « : » counts as the word's end. A rule, not a list of words: the real model's
    words too. ERRATA 94: « rendez-vous » never breaks at its hyphen (a word joiner after it: the hyphen as written) */
export function screenWords(s: string, l: string): string {
  if (!s) return s;
  const out = s.replace(/(\d)((?:\*\*|__|\*|_)?) (?=(?:\*\*|__|\*|_)?\p{L})/gu, '$1$2\u00a0').replace(/\b([Rr]endez|RENDEZ)-(?=(?:vous|VOUS)\b)/g, '$1-\u2060');
  if (l !== 'fr') return out;
  return frSpaces(out, 'fr').replace(/([\p{L}\d»)*_]) :/gu, '$1\u00a0:').replace(/([\p{L}\d»)*_]) ([;?!])/gu, '$1\u202f$2');
}
/** the moment line's separator (ERRATA 70, 76): « Jeu. 17 déc. · 8 h – 12 h · avec le camion »; a no-break space before
    « · » so it may end a line, never start one (it started the phone's second line: « · + 26 min de route ») */
export const SEP = '\u00a0· ';
/** words that never break across two lines (ERRATA 70: « 45 » then « min », « + » then « 26 min de route »): every space a
    no-break space */
export const unbroken = (s: string): string => s.replace(/ /g, '\u00a0');
/** « Avec le camion » in the middle of a line: « avec le camion » (ERRATA 70) */
export const midLine = (s: string): string => s.charAt(0).toLocaleLowerCase() + s.slice(1);
/** two moments overlap: the same day, the same vehicle kind (or one not said), overlapping hours (a block's, a window's, or
    the whole day) */
export function overlaps(a: CardMoment, b: CardMoment): boolean {
  const span = (m: CardMoment): [number, number] => {
    if (m.block && m.block !== 'day') { const k = blockOfKey(m.block as 'am' | 'pm' | 'eve'); return [k.start, k.end]; }
    return m.win_start != null && m.win_end != null ? [m.win_start, m.win_end] : [0, 1440];
  };
  if (a.day !== b.day || !(a.kind === b.kind || a.kind == null || b.kind == null)) return false;
  const [x, y] = span(a), [c, d] = span(b);
  return x < d && c < y;
}
/** how many places the « Places possibles » card shows first (ERRATA 57 c: at most 4, « Voir plus » for the rest) */
export const FIRST_MOMENTS = 4;
/** the places shown first: in the server's order (the best first), each one that does not overlap a place already kept
    on the same day with the same vehicle kind — a window (« 8 h – 12 h » and « 9 h – 13 h » overlap; « 8 h – 12 h » and « 12 h – 16 h » do not), a block
    (the same block twice), « dans la journée » (the whole day) — at most `max`; `rest` = every other place, in order
    (ERRATA 57 c: ten 4-hour windows of one day were ten lines on the phone) */
export function distinctMoments(list: readonly CardMoment[], max = FIRST_MOMENTS): { first: CardMoment[]; rest: CardMoment[] } {
  const span = (m: CardMoment): [number, number] => {
    if (m.block && m.block !== 'day') { const b = blockOfKey(m.block as 'am' | 'pm' | 'eve'); return [b.start, b.end]; }
    return m.win_start != null && m.win_end != null ? [m.win_start, m.win_end] : [0, 1440];
  };
  const first: CardMoment[] = [];
  for (const m of list) {
    if (first.length >= max) break;
    const [a, b] = span(m);
    // the same day, the same vehicle kind (the car and the truck in one block are two real choices), overlapping hours
    if (first.some((k) => k.day === m.day && (k.kind === m.kind || k.kind == null || m.kind == null) && (() => { const [c, d] = span(k); return a < d && c < b; })())) continue;
    first.push(m);
  }
  return { first, rest: list.filter((m) => !first.includes(m)) };
}

/** an appointment the customer already has (ERRATA 78), mid-sentence and in one piece: « jeu. 17 déc., 8 h – 12 h » */
export function appointmentWhen(a: Pick<CardAppointment, 'day' | 'from' | 'to'>, l: Lang): string {
  const day = dayShort(a.day, l);
  const hours = a.from != null && a.to != null ? t('museCards.moments.hours', { from: clock(a.from, l), to: clock(a.to, l) }, l) : t('museCards.booking.allDay', undefined, l);
  // French writes the day small in a sentence (« a déjà un rendez-vous jeu. 17 déc. »); English keeps “Thu”
  // in one piece: no-break spaces, and word joiners around the dash (a line broke after « 8 h – », fix13's own picture)
  return unbroken(t('museCards.booking.when', { day: l === 'en' ? day : day.charAt(0).toLocaleLowerCase() + day.slice(1), hours }, l)).replace(/–/g, '\u2060–\u2060');
}
/** a sentence that ends on an abbreviation (“12 p.m.”) gets one final period, not two */
export const oneDot = (s: string): string => s.replace(/\.\.$/, '.');
