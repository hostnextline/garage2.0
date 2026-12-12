/* A moment of the planner, in the card's words (contract §3.4, §7.5): « Jeu. 17 déc. », « 13 h – 17 h », « Avec le
   camion », « + 12 min de route », « Meilleur ». Never a mechanic's name nor a vehicle's: only the car or the truck. An
   area's moment carries no minutes until the address is picked. Pure (tested in words.test.ts). */
import { t } from '../../../lib/i18n';
import { clock, duration } from '../../../lib/dates';
import { blockOfKey } from '../../../data/select';
import type { CardMoment } from '../cardTypes';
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
  const kind = m.kind === 'car' ? t('museCards.moments.withCar', undefined, l) : m.kind === 'truck' ? t('museCards.moments.withTruck', undefined, l) : null;
  let road: string | null = null;
  if (!area) {
    if (m.unmeasured) road = t('museCards.moments.unmeasured', undefined, l);
    else if (m.add_min != null) road = t('museCards.moments.road', { d: duration(m.add_min, l) }, l);
  }
  return { day: dayShort(m.day, l), hours, kind, road, best: m.best && !m.unmeasured && !area };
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
