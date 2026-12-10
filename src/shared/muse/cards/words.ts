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
