// What every reading tool of Muse shares (contract §7.0, §7.1): the columns it may select, the checks of an argument, a
// refusal the model reads, the day in Montréal, a few words. Who may be offered a tool is gates.ts's (E1, applied by the
// registry's `offeredTo`); the rows' words are marked by the registry's `seen`. Owner: E2. No database here.

import { COLUMNS, type Entity } from '../../columns.ts';
import * as gates from '../gates.ts';

/** a person as `my_access()` gives them (`Caller.access`): the rights helpers below read it (E3's tools call them) */
export interface Access { owner: boolean; roles: readonly string[]; rights: Readonly<Record<string, boolean>>; trucks: readonly string[] }
/** gates.ts's rules (E1, the one place they are written) for a person read from `my_access()` (no admin pack here) */
const who = (a: Access): gates.Who => ({ owner: !!a.owner, roles: a.roles || [], rights: a.rights || {}, trucks: a.trucks || [], admin: false });
export const can = (a: Access, right: string): boolean => gates.can(who(a), right);
export const hasRole = (a: Access, role: string): boolean => gates.hasRole(who(a), role);
export const isField = (a: Access): boolean => gates.isField(who(a));
export const may = { walkIn: (a: Access): boolean => gates.may.walkIn(who(a)) };
/** Muse's own money rule (§7.0 « prices »): « Argent » or « Factures » */
export const seesPrices = (a: Access): boolean => gates.prices(who(a));

/** a PostgREST `select` of columns.ts's lists (E1): `model` columns, then `card` ones read only to compute something
    that may go (the last 4 digits, the « secteur ») or to give the app's card; a column in neither list throws at load */
export function cols(entity: Entity, model: readonly string[], card: readonly string[] = []): string {
  const c = COLUMNS[entity];
  const bad = [...model.filter((k) => !c.model.includes(k)), ...card.filter((k) => !c.card.includes(k))];
  if (bad.length) throw new Error(`muse: ${entity}.${bad.join(', ')} is not in columns.ts`);
  return [...model, ...card].join(',');
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** a real calendar day `YYYY-MM-DD` */
export function isDay(v: unknown): v is string {
  if (typeof v !== 'string' || !DAY.test(v)) return false;
  const d = new Date(`${v}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
/** days between two `YYYY-MM-DD` (to - from) */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86400000);
export const addDays = (day: string, n: number): string =>
  new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** today in Montréal (`YYYY-MM-DD`) */
export function today(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
/** the instant a Montréal day starts, as an ISO time with its offset (`2026-12-01T00:00:00-05:00`): its offset is read at
    5 h UTC that day, the local midnight or within the hour of it */
export function dayStartIso(day: string): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', timeZoneName: 'longOffset' }).formatToParts(new Date(`${day}T05:00:00Z`));
  const off = (p.find((x) => x.type === 'timeZoneName')?.value ?? 'GMT-05:00').replace('GMT', '') || '+00:00';
  return `${day}T00:00:00${off}`;
}
/** the first day of the month (`YYYY-MM-01`) of a day */
export const monthOf = (day: string): string => `${day.slice(0, 7)}-01`;

/** a tool's refusal, as the model reads it (§7.0): `bad_args`, `not_allowed`, `not_found`… */
export interface Refusal { ok: false; code: string; error: string }
export const refuse = (code: string, error: string): { model: Refusal } => ({ model: { ok: false, code, error } });
export const badArgs = (error: string) => refuse('bad_args', error);

/** an argument read as a trimmed string, or null */
export function str(v: unknown, max = 200): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s ? s.slice(0, max) : null;
}
/** an argument read as a whole number, or null */
export function int(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) ? n : null;
}
/** a list cap (§7.0: agenda 200 rows, searches 20): the rows kept and `more` when there were more */
export function capped<T>(rows: T[], cap: number): { rows: T[]; more: boolean } {
  return rows.length > cap ? { rows: rows.slice(0, cap), more: true } : { rows, more: false };
}

/** the last 4 digits of a number (§7.0, computed on the server; the number itself never goes to Meta) */
export function last4(digits: unknown): string | null {
  const d = String(digits ?? '').replace(/\D/g, '');
  return d.length >= 4 ? d.slice(-4) : null;
}
/** the « secteur » of a postal code: its 3 first characters (§7.0) */
export function sector(postal: unknown): string | null {
  const p = String(postal ?? '').replace(/\s/g, '').toUpperCase();
  return /^[A-Z]\d[A-Z]/.test(p) ? p.slice(0, 3) : null;
}
/** a person's or a company's name, as the app writes it */
export function nameOf(c: { first_name?: string | null; last_name?: string | null; company?: string | null } | null | undefined): string {
  if (!c) return '';
  const n = [c.first_name, c.last_name].map((x) => String(x ?? '').trim()).filter(Boolean).join(' ');
  return n || String(c.company ?? '').trim();
}
/** what of some rows goes to Meta, for the registry's `seen` (taint, §10.3): the id, the author and exactly the texts sent */
export function sentOf(rows: Iterable<Record<string, unknown>>, texts: readonly string[], author = 'created_by'): Record<string, unknown>[] {
  return [...rows].map((r) => Object.fromEntries(['id', author, ...texts].map((k) => [k, r[k]])));
}
/** the name columns of a customer's file */
export const NAME = ['first_name', 'last_name', 'company'] as const;

/** a block in words: « matin » / “morning” */
export function blockWord(block: string | null | undefined, lang: 'fr' | 'en'): string {
  const fr: Record<string, string> = { am: 'matin', pm: 'après-midi', eve: 'soir', day: 'journée' };
  const en: Record<string, string> = { am: 'morning', pm: 'afternoon', eve: 'evening', day: 'day' };
  return (lang === 'en' ? en : fr)[String(block)] ?? String(block ?? '');
}
/** minutes of the day in words: « 9 h 30 » / “9:30 a.m.” */
export function clockWord(min: number, lang: 'fr' | 'en'): string {
  const h = Math.floor(min / 60) % 24, m = Math.round(min % 60);
  if (lang === 'en') { const h12 = h % 12 === 0 ? 12 : h % 12; return `${h12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'a.m.' : 'p.m.'}`; }
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}
/** when a stop is, in words (§7.1, §7.5): its block or its window (« plage 13 h – 17 h », « flexible »), and its arrival —
    never a time that counts a trip not measured (« Vraies routes » on: `eta_measured` false) */
export function whenWords(j: { block?: string | null; win_start?: number | null; win_end?: number | null; win_flex?: boolean | null; eta_min?: number | null; eta_measured?: boolean | null }, lang: 'fr' | 'en'): string {
  const fr = lang !== 'en';
  const part = j.block === 'day'
    ? (j.win_start != null && j.win_end != null ? `${fr ? 'plage' : 'window'} ${clockWord(j.win_start, lang)} – ${clockWord(j.win_end, lang)}`
      : j.win_flex ? (fr ? 'flexible (plage fixée la veille)' : 'flexible (window set the day before)') : blockWord('day', lang))
    : blockWord(j.block, lang);
  const eta = j.eta_min == null ? null
    : j.eta_measured === false ? (fr ? 'heure : trajets pas encore mesurés' : 'time: trips not measured yet')
    : `${fr ? 'arrivée vers' : 'arrival around'} ${clockWord(j.eta_min, lang)}`;
  return eta ? `${part} · ${eta}` : part;
}
/** a car in words: « Honda Civic 2012 » */
export function carOf(v: { year?: number | null; make?: string | null; model?: string | null } | null | undefined): string {
  if (!v) return '';
  return [v.make, v.model, v.year].map((x) => String(x ?? '').trim()).filter(Boolean).join(' ');
}
