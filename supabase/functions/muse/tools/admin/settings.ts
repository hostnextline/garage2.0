// Settings by card, Hassan's account only (contract §22.2): `propose_setting {part, …}` → a `setting` card « Avant →
// Après » → « Confirmer » → the SAME write the Réglages screens make, as him (his token, Muse's audit headers), step op
// `opOf(id, part)`. Columns of `settings` the app may update (grant): company, taxes, booking, billing, messages,
// role_rights, waiver, appearance, maps, expense_categories + muse; Muse writes only `messages`, `booking`, `muse`.
// Never: `booking.home` / `return_phone` (addresses and numbers stay on the screen), `muse.admin_staff`,
// `muse.chat.bot_staff` (only SQL by the database's administrator, the guard of §14.1), roles, `active`.
// The limits are the screens' own, copied (src/features/muse/admin/admin-server.test.ts compares them). Owner: E2.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';
import { refusalOf } from '../../../_shared/http.ts';
import { clock, longDay, money } from '../../../_shared/texts.ts';
import type { Ctx, Tool, ToolResult } from '../registry.ts';
import type { MuseLang } from '../../events.ts';
import type { CardLine, SettingCard, SettingPart } from '../../cards.ts';
import { baseOf, defineKind, propose, type Proposal, type StepOutcome } from '../../actions.ts';
import { glue } from '../../scrub.ts';
import { addDays, badArgs, isDay, isUuid, str, today } from '../read/common.ts';

/* ———————————— the screens' limits, copied ———————————— */

/** Réglages → Réservations's numbers (`NUMS` and `ROAD_NUMS` of src/features/settings/booking/model.ts; `detour_pct` is
    stored as `detour` = 1 + pct / 100), the stored key, its limits, whether 0 switches it off and whether it is rounded */
export interface Num { k: string; min: number; max: number; zeroOff?: boolean; decimals?: boolean }
export const NUMS: Num[] = [
  { k: 'horizon_days', min: 7, max: 365 },
  { k: 'speed_kmh', min: 10, max: 110 },
  { k: 'detour_pct', min: 0, max: 100 },
  { k: 'stop_min', min: 0, max: 60 },
  { k: 'unknown_min', min: 5, max: 120 },
  { k: 'min_block_min', min: 15, max: 240 },
  { k: 'near_km', min: 1, max: 50, decimals: true },
  { k: 'max_hop_min', min: 10, max: 120, zeroOff: true },
  { k: 'max_day_drive_min', min: 30, max: 480, zeroOff: true }
];
export const ROAD_NUMS: Num[] = [
  { k: 'roads_month_tx', min: 0, max: 1000000 },
  { k: 'roads_web_tx', min: 0, max: 1000000 },
  { k: 'near_min', min: 1, max: 60 }
];
/** « Plages d'arrivée » (src/features/settings/booking/windows.ts WIN_LIMITS and the rounding choices): written only
    while the garage books by windows, as patchOf does */
export const WIN_LIMITS = { win_before_min: [0, 180], win_after_min: [30, 360] } as const;
export const WIN_ROUNDS = [60, 30, 15] as const;
const BLOCK_KEYS = ['am', 'pm', 'eve'] as const;

/** the texts' kinds and the switch each follows (src/features/settings/messages.ts MSG_KINDS, SWITCH_OF) */
export const MSG_KINDS = ['booking', 'moved', 'en_route', 'en_route_no_eta', 'arrived', 'arrived_no_pay', 'extras', 'invoice', 'payment_reminder', 'reminder', 'window', 'return_trip'] as const;
export const SWITCH_OF: Record<string, string> = {
  booking: 'booking', moved: 'moved', en_route: 'en_route', en_route_no_eta: 'en_route', arrived: 'arrived', arrived_no_pay: 'arrived',
  invoice: 'invoice', extras: 'extras', reminder: 'reminder', payment_reminder: 'payment_reminder', return_trip: 'return_trip', window: 'window'
};
/** the rights (src/data/types.ts RIGHTS) and the roles whose rights the owner sets (`set_role_rights`) */
export const RIGHTS = ['agenda', 'book', 'clients', 'invoices', 'edit_invoices', 'money', 'treasury', 'inventory', 'map', 'hours', 'settings'] as const;
const ROLES = ['office', 'mechanic', 'treasurer'] as const;

/* ———————————— a change of keys inside one json column (messages, booking, muse) ———————————— */

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
/** one key of a json column: its path, the value read at the card (`had` false = absent) and the value wanted (`drop` =
    take the key away: back to the default) */
export interface KeyChange { path: string[]; had: boolean; before: Json; drop: boolean; after: Json }

/** a value of the column at a path (`undefined` = absent) */
export function getAt(obj: unknown, path: string[]): unknown {
  let o: unknown = obj;
  for (const k of path) { if (!o || typeof o !== 'object' || Array.isArray(o) || !Object.hasOwn(o, k)) return undefined; o = (o as Record<string, unknown>)[k]; }
  return o;
}
/** the column with each change set on the value read NOW (the other keys stay as they are: another device's change to
    another key is kept, as `patchOf` and the outbox's merge3 do) */
export function setKeys(obj: unknown, changes: KeyChange[], value: (c: KeyChange) => { drop: boolean; v: Json }): Record<string, unknown> {
  const root = structuredClone((obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {}) as Record<string, unknown>);
  for (const c of changes) {
    const { drop, v } = value(c);
    let o = root;
    for (const k of c.path.slice(0, -1)) {
      if (!o[k] || typeof o[k] !== 'object' || Array.isArray(o[k])) o[k] = {};
      o = o[k] as Record<string, unknown>;
    }
    const last = c.path[c.path.length - 1];
    if (drop) delete o[last]; else o[last] = v;
  }
  return root;
}
/** the same JSON value (keys in any order) */
export function same(a: unknown, b: unknown): boolean {
  const canon = (x: unknown): unknown => (Array.isArray(x) ? x.map(canon) : x && typeof x === 'object'
    ? Object.fromEntries(Object.keys(x as object).sort().map((k) => [k, canon((x as Record<string, unknown>)[k])])) : x);
  return JSON.stringify(canon(a)) === JSON.stringify(canon(b));
}
const isNow = (cur: unknown, had: boolean, v: Json) => (had ? cur !== undefined && same(cur, v) : cur === undefined);
/** the changes read on the column now: `before` = what the card showed */
export function keyChanges(col: unknown, wanted: { path: string[]; drop: boolean; after: Json }[]): KeyChange[] {
  return wanted.map((w) => {
    const cur = getAt(col, w.path);
    return { path: w.path, had: cur !== undefined, before: (cur === undefined ? null : cur) as Json, drop: w.drop, after: w.after };
  });
}
/** what a re-read says (§8.2.3): every key as the card showed it → null; a key someone changed since → its path */
export function keysMoved(col: unknown, changes: KeyChange[]): string | null {
  const moved = changes.find((c) => !isNow(getAt(col, c.path), c.had, c.before));
  return moved ? moved.path.join('.') : null;
}
/** every key already as wanted (a first try that went through, its answer lost) */
export const keysDone = (col: unknown, changes: KeyChange[]) => changes.every((c) => isNow(getAt(col, c.path), !c.drop, c.after));

type Column = 'messages' | 'booking' | 'muse';
/** the write of a json column as the screens make it: the keys set on the server's CURRENT value, the update only if the
    row was not changed since that read (`updated_at`); another key changed meanwhile → read and set again (≤ 3 times);
    one of OUR keys changed since the card → `changed` */
export async function writeKeys(db: SupabaseClient, col: Column, changes: KeyChange[]): Promise<StepOutcome> {
  for (let i = 0; i < 3; i++) {
    const { data, error } = await db.from('settings').select(`${col}, updated_at`).eq('id', 1).single();
    if (error) throw error;
    const row = data as Record<string, unknown>;
    if (keysDone(row[col], changes)) return { ok: true };
    const moved = keysMoved(row[col], changes);
    if (moved) return { ok: false, code: 'changed', error: `Changé depuis la carte : ${moved}` };
    const next = setKeys(row[col], changes, (c) => ({ drop: c.drop, v: c.after }));
    const up = await db.from('settings').update({ [col]: next }).eq('id', 1).eq('updated_at', row.updated_at as string).select('*');
    if (up.error) return refused(up.error);
    if (up.data?.length === 1) return { ok: true, rows: { settings: up.data as Record<string, unknown>[] } };
  }
  return { ok: false, code: 'changed', error: 'Les réglages changent en ce moment : réessaie.' };
}

/** a refusal of the database (its code and words), else a server problem (thrown) */
function refused(e: unknown): StepOutcome {
  const code = refusalOf(e);
  if (code) return { ok: false, code, error: String((e as { message?: string }).message ?? code) };
  throw e;
}
/** an RPC of the screens, with the step's op; its rows for the phone's copy */
async function rpc(db: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<StepOutcome> {
  const { data, error } = await db.rpc(fn, args);
  if (error) return refused(error);
  const rows = (data as { rows?: Record<string, Record<string, unknown>[]> } | null)?.rows;
  return rows ? { ok: true, rows } : { ok: true };
}

/* ———————————— the parts ———————————— */

type Range = [number, number];
export interface ServiceValues { name_fr?: string; name_en?: string | null; category?: string; price_cents?: number | null; duration_min?: number; taxable?: boolean; active?: boolean }
export type SettingArgs =
  | { part: 'services'; service_id: string | null; values: ServiceValues; remove: boolean; restore: boolean }
  | { part: 'texts'; kind: string; wanted: { path: string[]; drop: boolean; after: Json }[] }
  | { part: 'booking'; wanted: { path: string[]; drop: boolean; after: Json }[] }
  | { part: 'muse'; wanted: { path: string[]; drop: boolean; after: Json }[] }
  | { part: 'windows' | 'roads' | 'web'; on: boolean }
  | { part: 'hours'; truck_id: string; mode: 'day' | 'weeks' | 'always'; week: Record<string, Range[]>; from: string; weeks: number }
  | { part: 'role_rights'; role: string; right: string; on: boolean }
  | { part: 'member_rights'; staff_id: string; rights: Record<string, boolean | null> };

/** the card's preview and what « Confirmer » and « Remettre comme avant » need */
export interface SettingPreview {
  title: string; lines: CardLine[]; follows: string[]; jobs: { job_id: string; words: string }[];
  /** keys of a json column as read at the card */
  keys?: KeyChange[];
  /** services: the row as read (null = a new one) */
  service?: Record<string, unknown> | null;
  /** hours: the usual week as read, for « Remettre comme avant » */
  week_before?: Record<string, Range[]>;
  /** member_rights: the person's rights as read, and the whole object sent (member_update replaces it) */
  rights_before?: Record<string, boolean>; rights_after?: Record<string, boolean>;
  /** a switch, a role's right: the value as read */
  was?: boolean | null;
  /** a vehicle's or a member's name glued into the title: it reaches Meta as a name (ERRATA 65) */
  said?: { names?: string[] };
}

/* ——— the words of the card (the server's, in the person's language: they differ by part) ——— */

const T = {
  fr: {
    yes: 'oui', no: 'non', none: '—', byDefault: 'par défaut', hourly: 'à l’heure', off: 'fermé', minutes: 'min',
    titles: {
      services: 'Liste de prix', texts: 'Textos aux clients', booking: 'Réservations', windows: 'Plages d’arrivée', roads: 'Vraies routes',
      web: 'Réservation en ligne', hours: 'Horaires', role_rights: 'Droits d’un rôle', member_rights: 'Droits d’une personne', muse: 'Muse'
    } as Record<SettingPart, string>,
    keepPrice: 'Les rendez-vous déjà pris gardent leur prix.',
    replan: 'Les rendez-vous à venir seront replacés.',
    outside: (n: number) => `${n} rendez-vous hors des nouvelles heures (liste).`,
    gone: 'Retiré de la liste de prix', back: 'Remis dans la liste de prix', newService: 'Nouveau service',
    roadsCold: 'S’il reste des trajets à mesurer, le serveur refusera : « Il reste … trajets à mesurer ».',
    roles: { office: 'Bureau', mechanic: 'Mécano', treasurer: 'Trésorier' } as Record<string, string>
  },
  en: {
    yes: 'yes', no: 'no', none: '—', byDefault: 'by default', hourly: 'by the hour', off: 'off', minutes: 'min',
    titles: {
      services: 'Price list', texts: 'Texts to customers', booking: 'Bookings', windows: 'Arrival windows', roads: 'Real roads',
      web: 'Online booking', hours: 'Hours', role_rights: 'A role\'s rights', member_rights: 'A person\'s rights', muse: 'Muse'
    } as Record<SettingPart, string>,
    keepPrice: 'Appointments already booked keep their price.',
    replan: 'The coming appointments will be planned again.',
    outside: (n: number) => `${n} appointment(s) outside the new hours (list).`,
    gone: 'Removed from the price list', back: 'Back in the price list', newService: 'New service',
    roadsCold: 'If trips are still to be measured, the server will refuse: “… trips left to measure”.',
    roles: { office: 'Office', mechanic: 'Mechanic', treasurer: 'Treasurer' } as Record<string, string>
  }
} as const;

/* ——— the label of each line: the setting's name as its Réglages screen says it, never a column name (ERRATA 57 d:
   « Prix », never `price_cents`); an unknown key keeps its own words, last resort ——— */

const LABELS: Record<MuseLang, Record<string, string>> = {
  fr: {
    // Réglages → Services
    name_fr: 'Nom', name_en: 'Nom en anglais', price_cents: 'Prix', duration_min: 'Durée', category: 'Catégorie', taxable: 'Taxable', active: 'Dans la liste',
    // Réglages → Réservations
    horizon_days: 'Réserver jusqu’à (jours)', speed_kmh: 'Vitesse moyenne en ville (km/h)', detour: 'Détour des rues', stop_min: 'Minutes par arrêt',
    unknown_min: 'Trajet inconnu (min)', min_block_min: 'Temps libre minimum (min)', near_km: 'Distance « proche » (km)', near_min: 'Distance « proche » en minutes',
    max_hop_min: 'Trajet maximum entre deux clients (min)', max_day_drive_min: 'Route maximum dans une journée (min)', roads_month_tx: 'Plafond du mois chez TomTom',
    roads_web_tx: 'Enveloppe du mois pour la réservation en ligne', roads_rush: 'Heures de pointe', shared_routes: 'Routes partagées', blocks: 'Les blocs de la journée',
    win_before_min: 'Avant l’heure estimée (min)', win_after_min: 'Après l’heure estimée (min)', win_round_min: 'Arrondi des plages (min)',
    // Réglages → Muse
    on: 'Muse pour l’équipe', 'roles.office': 'Muse : le bureau', 'roles.mechanic': 'Muse : les mécanos', 'roles.treasurer': 'Muse : le trésorier',
    budget_usd: 'Budget par mois ($ US)', effort: 'Réfléchir plus', addresses: 'Muse voit les adresses', skip: 'Sans confirmation',
    'chat.draft_open': 'Préparer la réponse quand j’ouvre un texto', 'chat.auto.mode': 'Pilote automatique', 'chat.auto.hours.from': 'Pilote : de',
    'chat.auto.hours.to': 'Pilote : à', 'chat.auto.hours.days': 'Pilote : les jours', 'chat.auto.wait_s': 'Pilote : attendre (secondes)',
    'chat.auto.caps.per_number_day': 'Pilote : textos par numéro par jour', 'chat.auto.caps.per_day': 'Pilote : textos par jour',
    'chat.auto.caps.bookings_day': 'Pilote : réservations par jour', 'chat.auto.caps.booking_per_customer_days': 'Pilote : jours entre deux réservations d’un client',
    'chat.auto.budget_usd': 'Pilote : budget ($ US)', 'chat.auto.book': 'Pilote : réserver seul', 'chat.auto.services': 'Pilote : ses services', 'chat.auto.sign': 'Pilote : sa signature',
    // les droits (Équipe)
    agenda: 'Voir l’agenda de tous', book: 'Réserver et déplacer', clients: 'Voir tous les clients', invoices: 'Voir les factures', edit_invoices: 'Modifier les factures',
    money: 'Voir les chiffres', treasury: 'Trésorerie', inventory: 'Inventaire', map: 'Carte de l’équipe', hours: 'Horaires des camions', settings: 'Réglages'
  },
  en: {
    name_fr: 'Name', name_en: 'Name in English', price_cents: 'Price', duration_min: 'Length', category: 'Category', taxable: 'Taxable', active: 'In the list',
    horizon_days: 'Book up to (days)', speed_kmh: 'Average speed in town (km/h)', detour: 'Street detour', stop_min: 'Minutes per stop',
    unknown_min: 'Unknown trip (min)', min_block_min: 'Minimum free time (min)', near_km: '« Near » distance (km)', near_min: '« Near » distance in minutes',
    max_hop_min: 'Longest drive between two customers (min)', max_day_drive_min: 'Longest driving in a day (min)', roads_month_tx: 'TomTom monthly ceiling',
    roads_web_tx: 'Monthly allowance for online booking', roads_rush: 'Rush hours', shared_routes: 'Shared routes', blocks: 'The day\'s blocks',
    win_before_min: 'Before the estimated time (min)', win_after_min: 'After the estimated time (min)', win_round_min: 'Window rounding (min)',
    on: 'Muse for the team', 'roles.office': 'Muse: the office', 'roles.mechanic': 'Muse: the mechanics', 'roles.treasurer': 'Muse: the treasurer',
    budget_usd: 'Budget per month (US $)', effort: 'Think more', addresses: 'Muse sees the addresses', skip: 'Without confirmation',
    'chat.draft_open': 'Prepare the reply when I open a text', 'chat.auto.mode': 'Autopilot', 'chat.auto.hours.from': 'Autopilot: from',
    'chat.auto.hours.to': 'Autopilot: to', 'chat.auto.hours.days': 'Autopilot: the days', 'chat.auto.wait_s': 'Autopilot: wait (seconds)',
    'chat.auto.caps.per_number_day': 'Autopilot: texts per number per day', 'chat.auto.caps.per_day': 'Autopilot: texts per day',
    'chat.auto.caps.bookings_day': 'Autopilot: bookings per day', 'chat.auto.caps.booking_per_customer_days': 'Autopilot: days between two bookings of a customer',
    'chat.auto.budget_usd': 'Autopilot: budget (US $)', 'chat.auto.book': 'Autopilot: book alone', 'chat.auto.services': 'Autopilot: its services', 'chat.auto.sign': 'Autopilot: its signature',
    agenda: 'See everyone\'s agenda', book: 'Book and move', clients: 'See every customer', invoices: 'See the invoices', edit_invoices: 'Change the invoices',
    money: 'See the figures', treasury: 'Treasury', inventory: 'Inventory', map: 'Team map', hours: 'Trucks\' hours', settings: 'Settings'
  }
};
/** the texts' kinds as Réglages → Textos names them (a switch is named by the text it sends) */
const TEXT_KINDS: Record<MuseLang, Record<string, string>> = {
  fr: { booking: 'Rendez-vous confirmé', moved: 'Rendez-vous changé', en_route: 'En route', en_route_no_eta: 'En route, sans heure', arrived: 'Mécano arrivé (facture à payer)',
    arrived_no_pay: 'Mécano arrivé, sans paiement en ligne', extras: 'Travaux à approuver', invoice: 'Facture', payment_reminder: 'Rappel de paiement', reminder: 'Rappel',
    return_trip: 'Retour au point de départ', window: 'Plage confirmée' },
  en: { booking: 'Appointment confirmed', moved: 'Appointment changed', en_route: 'On the way', en_route_no_eta: 'On the way, no time', arrived: 'Mechanic arrived (invoice to pay)',
    arrived_no_pay: 'Mechanic arrived, no online payment', extras: 'Work to approve', invoice: 'Invoice', payment_reminder: 'Payment reminder', reminder: 'Reminder',
    return_trip: 'Back to the start', window: 'Window confirmed' }
};
/** a line's label: a key (`price_cents`) or a path (`['on', 'booking']`, `['chat', 'auto', 'mode']`) in the screen's words */
export function labelOf(key: string | readonly string[], lang: MuseLang): string {
  const path = typeof key === 'string' ? key.split('.') : [...key];
  const dotted = path.join('.');
  if (LABELS[lang][dotted]) return LABELS[lang][dotted];
  // a text: its switch, its French or English words
  if (path.length === 2 && TEXT_KINDS[lang][path[1]]) {
    const kind = `« ${TEXT_KINDS[lang][path[1]]} »`;
    if (path[0] === 'on') return lang === 'en' ? `Send ${kind}` : `Envoyer ${kind}`;
    if (path[0] === 'fr') return lang === 'en' ? `${kind} (French)` : `${kind} (français)`;
    if (path[0] === 'en') return lang === 'en' ? `${kind} (English)` : `${kind} (anglais)`;
  }
  return dotted;
}

/** the words of a few values as the screens say them (ERRATA 70: « medium → high », « 1, 2, 3 », « note » were raw) */
const EFFORT: Record<MuseLang, Record<string, string>> = { fr: { low: 'Bas', medium: 'Moyen', high: 'Élevé' }, en: { low: 'Low', medium: 'Medium', high: 'High' } };
const SKIP_WORDS: Record<MuseLang, Record<string, string>> = { fr: { note: 'Note au dossier', job_change: 'Notes d’un rendez-vous' }, en: { note: 'Note on a file', job_change: 'Notes of an appointment' } };
/** a value in words on a line: by its key (`path`), as the screens show it — the blocks « 8 h – 12 h », the detour « 30 % »
    (stored 1.3), the effort « Moyen », the pilot's days by name, the skip in words, a decimal « 4,5 » in French — else
    yes / no, a list, the value (ERRATA 70: blocks were JSON, « medium → high », days « 1, 2, 3 », the detour « 1.3 ») */
function said(v: unknown, lang: MuseLang, path: string | readonly string[] = ''): string {
  const w = T[lang];
  const key = (typeof path === 'string' ? path.split('.') : [...path]).pop() ?? '';
  if (v === undefined || v === null) return w.none;
  if (typeof v === 'boolean') return v ? w.yes : w.no;
  if (key === 'effort' && typeof v === 'string') return EFFORT[lang][v] ?? v;
  if (key === 'detour' && typeof v === 'number') return `${Math.round((v - 1) * 100)}\u00a0%`;
  if (key === 'days' && Array.isArray(v) && v.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return v.length ? v.map((d) => DOW[lang][d as number]).join(', ') : w.none;
  if (key === 'skip' && Array.isArray(v)) return v.length ? v.map((x) => SKIP_WORDS[lang][String(x)] ?? String(x)).join(', ') : w.none;
  if (key === 'blocks' && Array.isArray(v) && v.every((b) => b && typeof b === 'object' && typeof (b as { start?: unknown }).start === 'number')) {
    return v.map((b) => { const x = b as { start: number; end: number }; return `${clock(x.start, lang)} – ${clock(x.end, lang)}`; }).join(', ');
  }
  if (Array.isArray(v)) return v.length ? v.map((x) => said(x, lang)).join(', ') : w.none;
  if (typeof v === 'object') return JSON.stringify(v);
  if (typeof v === 'number' && lang === 'fr') return String(v).replace('.', ',');
  return String(v);
}
const rangesSaid = (r: Range[] | undefined | null, lang: MuseLang) =>
  !r || !r.length ? T[lang].off : r.map(([a, b]) => `${clock(a, lang)} – ${clock(b, lang)}`).join(', ');
const DOW: Record<MuseLang, string[]> = {
  fr: ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
};

/* ——— reading the arguments (`strict` off: our code checks them, §7.0) ——— */

type Parsed = { ok: true; args: SettingArgs } | { ok: false; error: string };
const no = (error: string): Parsed => ({ ok: false, error });
const bool = (v: unknown) => (typeof v === 'boolean' ? v : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);

/** one number of Réservations, checked as the screen checks it (`rangeError` / `limitError`) and stored as `patchOf` stores it */
export function bookingNum(n: Num, v: unknown): { ok: true; key: string; value: number } | { ok: false; error: string } {
  const x = num(v);
  if (x == null) return { ok: false, error: `${n.k}: a number` };
  if (!(n.zeroOff && x === 0) && (x < n.min || x > n.max)) return { ok: false, error: `${n.k}: ${n.zeroOff ? '0 or ' : ''}${n.min}–${n.max}` };
  if (n.k === 'detour_pct') return { ok: true, key: 'detour', value: Math.round(100 + x) / 100 };
  return { ok: true, key: n.k, value: n.decimals || n.k === 'speed_kmh' ? x : Math.round(x) };
}
/** the three blocks' hours: am, pm, eve, each start before its end, none over the one before */
export function blocksOf(v: unknown): { key: string; start: number; end: number }[] | null {
  if (!Array.isArray(v) || v.length !== 3) return null;
  const out = BLOCK_KEYS.map((k) => v.find((b) => b && b.key === k)).map((b) => (b ? { key: String(b.key), start: num(b.start), end: num(b.end) } : null));
  if (out.some((b) => !b || b.start == null || b.end == null || b.start < 0 || b.end > 1440 || b.end <= b.start)) return null;
  const ok = out as { key: string; start: number; end: number }[];
  return ok.every((b, i) => i === 0 || b.start >= ok[i - 1].end) ? ok.map((b) => ({ ...b, start: Math.round(b.start), end: Math.round(b.end) })) : null;
}
/** a day's hours: [[start, end], …] in minutes, in order, none over another */
export function rangesOf(v: unknown): Range[] | null {
  if (!Array.isArray(v)) return null;
  const r = v.map((x) => (Array.isArray(x) && x.length === 2 ? [num(x[0]), num(x[1])] : [null, null]));
  if (r.some(([a, b]) => a == null || b == null || a < 0 || b > 1440 || b <= a)) return null;
  const ok = r.map(([a, b]) => [Math.round(a!), Math.round(b!)] as Range);
  return ok.every((x, i) => i === 0 || x[0] >= ok[i - 1][1]) ? ok : null;
}

/** the keys of `settings.muse` Muse may set (§22.2: any but `admin_staff` / `chat.bot_staff`; `shadow_since` is the
    guard's), each with its check */
const MUSE_KEYS: Record<string, (v: unknown) => boolean> = {
  'on': (v) => typeof v === 'boolean',
  'roles.office': (v) => typeof v === 'boolean', 'roles.mechanic': (v) => typeof v === 'boolean', 'roles.treasurer': (v) => typeof v === 'boolean',
  'budget_usd': (v) => typeof v === 'number' && v >= 1 && v <= 10000,
  'effort': (v) => v === 'medium' || v === 'high',
  'addresses': (v) => typeof v === 'boolean',
  'skip': (v) => Array.isArray(v) && v.every((x) => x === 'note' || x === 'job_change'),
  'chat.draft_open': (v) => typeof v === 'boolean',
  'chat.auto.mode': (v) => v === 'off' || v === 'shadow' || v === 'on',
  'chat.auto.hours.from': (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v),
  'chat.auto.hours.to': (v) => typeof v === 'string' && /^([01]\d|2[0-4]):[0-5]\d$/.test(v),
  'chat.auto.hours.days': (v) => Array.isArray(v) && v.every((d) => Number.isInteger(d) && d >= 0 && d <= 6),
  'chat.auto.wait_s': (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 60,
  'chat.auto.caps.per_number_day': (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100,
  'chat.auto.caps.per_day': (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 1000,
  'chat.auto.caps.bookings_day': (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100,
  'chat.auto.caps.booking_per_customer_days': (v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 365,
  'chat.auto.budget_usd': (v) => typeof v === 'number' && v >= 0 && v <= 10000,
  'chat.auto.book': (v) => typeof v === 'boolean',
  'chat.auto.services': (v) => v === null || (Array.isArray(v) && v.every(isUuid)),
  'chat.auto.sign': (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 200
};

/** `propose_setting`'s arguments, as the model wrote them → a part's change, or what is wrong */
export function parseSetting(a: Record<string, unknown>, o: { windowsOn: boolean }): Parsed {
  const part = a.part;
  if (part === 'services') {
    const service_id = a.service_id == null || a.service_id === '' ? null : a.service_id;
    if (service_id != null && !isUuid(service_id)) return no('service_id: a uuid');
    const remove = a.remove === true, restore = a.restore === true;
    if ((remove || restore) && !service_id) return no('remove / restore need service_id');
    const values: ServiceValues = {};
    if (a.name_fr !== undefined) { const s = str(a.name_fr, 120); if (!s) return no('name_fr: the French name'); values.name_fr = s; }
    if (a.name_en !== undefined) values.name_en = str(a.name_en, 120);
    if (a.category !== undefined) values.category = (str(a.category, 60) || 'autre').toLowerCase();
    if (a.price_cents !== undefined) {
      const p = a.price_cents === null ? null : num(a.price_cents);
      if (a.price_cents !== null && (p == null || p < 0 || p > 10000000 || !Number.isInteger(p))) return no('price_cents: cents (null = by the hour)');
      values.price_cents = p;
    }
    if (a.duration_min !== undefined) {
      const d = num(a.duration_min);
      if (d == null) return no('duration_min: minutes');
      values.duration_min = Math.min(720, Math.max(5, Math.round(d)));
    }
    for (const k of ['taxable', 'active'] as const) if (a[k] !== undefined) { const b = bool(a[k]); if (b == null) return no(`${k}: true or false`); values[k] = b; }
    if (!service_id && !values.name_fr) return no('name_fr: a new service needs its French name');
    if (!service_id && values.price_cents === undefined) return no('price_cents: a new service needs its price (null = by the hour)');
    if (!remove && !restore && !Object.keys(values).length) return no('nothing to change');
    return { ok: true, args: { part, service_id, values, remove, restore } };
  }
  if (part === 'texts') {
    const kind = MSG_KINDS.find((k) => k === a.kind);
    if (!kind) return no(`kind: ${MSG_KINDS.join(', ')}`);
    const wanted: { path: string[]; drop: boolean; after: Json }[] = [];
    if (a.on !== undefined) { const b = a.on === null ? null : bool(a.on); if (a.on !== null && b == null) return no('on: true or false'); wanted.push({ path: ['on', SWITCH_OF[kind]], drop: b === null, after: b }); }
    for (const l of ['fr', 'en'] as const) if (a[l] !== undefined) {
      if (a[l] === null) { wanted.push({ path: [l, kind], drop: true, after: null }); continue; }
      const s = str(a[l], 1000);
      if (!s) return no(`${l}: the words (null = back to the starting text)`);
      wanted.push({ path: [l, kind], drop: false, after: s });
    }
    return wanted.length ? { ok: true, args: { part, kind, wanted } } : no('on, fr or en');
  }
  if (part === 'booking') {
    const v = a.values;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return no('values: { key: value }');
    const wanted: { path: string[]; drop: boolean; after: Json }[] = [];
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const n = [...NUMS, ...ROAD_NUMS].find((d) => d.k === k);
      if (n) { const r = bookingNum(n, x); if (!r.ok) return no(r.error); wanted.push({ path: [r.key], drop: false, after: r.value }); continue; }
      if (k === 'blocks') { const b = blocksOf(x); if (!b) return no('blocks: am, pm, eve {key, start, end} in minutes, in order'); wanted.push({ path: ['blocks'], drop: false, after: b }); continue; }
      if (k === 'shared_routes' || k === 'roads_rush') { const b = bool(x); if (b == null) return no(`${k}: true or false`); wanted.push({ path: [k], drop: false, after: b }); continue; }
      if (k === 'win_before_min' || k === 'win_after_min') {
        if (!o.windowsOn) return no(`${k}: the arrival windows are off`);
        const [lo, hi] = WIN_LIMITS[k], y = num(x);
        if (y == null || y < lo || y > hi) return no(`${k}: ${lo}–${hi}`);
        wanted.push({ path: [k], drop: false, after: Math.round(y) }); continue;
      }
      if (k === 'win_round_min') {
        if (!o.windowsOn) return no(`${k}: the arrival windows are off`);
        if (!(WIN_ROUNDS as readonly unknown[]).includes(x)) return no(`${k}: 60, 30 or 15`);
        wanted.push({ path: [k], drop: false, after: x as number }); continue;
      }
      return no(`${k}: not a key Muse may set (the start's address, the return number and the switches stay on the screen)`);
    }
    return wanted.length ? { ok: true, args: { part, wanted } } : no('values: at least one key');
  }
  if (part === 'muse') {
    const v = a.values;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return no('values: { "dotted.key": value }');
    const wanted: { path: string[]; drop: boolean; after: Json }[] = [];
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      if (!Object.hasOwn(MUSE_KEYS, k)) return no(`${k}: not a key Muse may set (${Object.keys(MUSE_KEYS).join(', ')})`);
      if (!MUSE_KEYS[k](x)) return no(`${k}: not a value it takes`);
      wanted.push({ path: k.split('.'), drop: false, after: x as Json });
    }
    return wanted.length ? { ok: true, args: { part, wanted } } : no('values: at least one key');
  }
  if (part === 'windows' || part === 'roads' || part === 'web') {
    const on = bool(a.on);
    return on == null ? no('on: true or false') : { ok: true, args: { part, on } };
  }
  if (part === 'hours') {
    if (!isUuid(a.truck_id)) return no('truck_id: a uuid');
    const mode = (['day', 'weeks', 'always'] as const).find((m) => m === a.mode);
    if (!mode) return no('mode: day, weeks or always');
    if (!a.week || typeof a.week !== 'object' || Array.isArray(a.week)) return no('week: { "0".."6": [[start, end], …] } (0 = Sunday)');
    const week: Record<string, Range[]> = {};
    for (const [d, r] of Object.entries(a.week as Record<string, unknown>)) {
      if (!/^[0-6]$/.test(d)) return no('week: days 0..6 (0 = Sunday)');
      const ranges = rangesOf(r);
      if (!ranges) return no(`week.${d}: [[start, end], …] in minutes, in order ([] = closed)`);
      week[d] = ranges;
    }
    if (!Object.keys(week).length) return no('week: at least one day');
    const from = a.from == null || a.from === '' ? today() : a.from;
    if (!isDay(from) || from < today()) return no('from: YYYY-MM-DD, today or later');
    const weeks = num(a.weeks) ?? 1;
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52) return no('weeks: 1–52');
    return { ok: true, args: { part, truck_id: a.truck_id, mode, week, from, weeks } };
  }
  if (part === 'role_rights') {
    const role = ROLES.find((r) => r === a.role), right = RIGHTS.find((r) => r === a.right), on = bool(a.on);
    if (!role) return no(`role: ${ROLES.join(', ')}`);
    if (!right) return no(`right: ${RIGHTS.join(', ')}`);
    return on == null ? no('on: true or false') : { ok: true, args: { part, role, right, on } };
  }
  if (part === 'member_rights') {
    if (!isUuid(a.staff_id)) return no('staff_id: a uuid');
    const r = a.rights;
    if (!r || typeof r !== 'object' || Array.isArray(r)) return no('rights: { right: true | false | null }');
    const rights: Record<string, boolean | null> = {};
    for (const [k, x] of Object.entries(r as Record<string, unknown>)) {
      if (!(RIGHTS as readonly string[]).includes(k)) return no(`rights.${k}: ${RIGHTS.join(', ')}`);
      if (x !== null && typeof x !== 'boolean') return no(`rights.${k}: true, false or null (by the role)`);
      rights[k] = x as boolean | null;
    }
    return Object.keys(rights).length ? { ok: true, args: { part, staff_id: a.staff_id, rights } } : no('rights: at least one');
  }
  return no('part: services, texts, booking, windows, roads, web, hours, role_rights, member_rights, muse');
}

/* ——— the preview, as him (nothing written) ——— */

const SERVICE_COLS = 'id, name_fr, name_en, category, price_cents, duration_min, taxable, active, deleted_at, updated_at';
/** a service's lines on the card, in the order of its sheet */
const SERVICE_KEYS = ['name_fr', 'name_en', 'price_cents', 'duration_min', 'category', 'taxable', 'active'] as const;
const PLANNED = ['blocks', 'speed_kmh', 'detour', 'stop_min', 'unknown_min', 'min_block_min', 'roads_rush'];

async function readCol(db: SupabaseClient, cols: string): Promise<Record<string, unknown>> {
  const { data, error } = await db.from('settings').select(cols).eq('id', 1).single();
  if (error) throw error;
  return data as unknown as Record<string, unknown>;
}
/** the lines of a key change */
const keyLines = (keys: KeyChange[], lang: MuseLang): CardLine[] =>
  keys.map((c) => ({ label: labelOf(c.path, lang), before: c.had ? said(c.before, lang, c.path) : T[lang].byDefault, after: c.drop ? T[lang].byDefault : said(c.after, lang, c.path) }));

/** the jobs of the vehicle booked on the days the new hours cover, whose arrival falls outside them (read as him) */
async function jobsOutside(db: SupabaseClient, a: Extract<SettingArgs, { part: 'hours' }>, lang: MuseLang) {
  const last = a.mode === 'day' ? a.from : a.mode === 'weeks' ? addDays(a.from, a.weeks * 7 - 1) : addDays(a.from, 120);
  const { data, error } = await db.from('jobs').select('id, number, day, eta_min')
    .eq('truck_id', a.truck_id).eq('status', 'booked').is('deleted_at', null).gte('day', a.from).lte('day', last).order('day').limit(500);
  if (error) throw error;
  const out: { job_id: string; words: string }[] = [];
  for (const j of (data || []) as { id: string; number: number; day: string; eta_min: number | null }[]) {
    const dow = String(new Date(`${j.day}T12:00:00Z`).getUTCDay());
    if (!Object.hasOwn(a.week, dow) || j.eta_min == null) continue;
    if (a.week[dow].some(([s, e]) => j.eta_min! >= s && j.eta_min! < e)) continue;
    out.push({ job_id: j.id, words: `#${j.number} · ${longDay(j.day, lang)} · ${clock(j.eta_min, lang)}` });
  }
  return out.slice(0, 30);
}

export async function previewSetting(a: SettingArgs, db: SupabaseClient, lang: MuseLang): Promise<{ preview: SettingPreview; basis: unknown }> {
  const w = T[lang], title = w.titles[a.part];
  const base = { title, lines: [] as CardLine[], follows: [] as string[], jobs: [] as { job_id: string; words: string }[] };
  if (a.part === 'services') {
    let row: Record<string, unknown> | null = null;
    if (a.service_id) {
      const { data, error } = await db.from('services').select(SERVICE_COLS).eq('id', a.service_id).maybeSingle();
      if (error) throw error;
      if (!data) throw new NotFound();
      row = data as Record<string, unknown>;
    }
    const show = (k: string, v: unknown) => (k === 'price_cents' ? (v == null ? w.hourly : money(Number(v), lang))
      : k === 'duration_min' && typeof v === 'number' ? `${v} ${w.minutes}` : said(v, lang));
    const lines: CardLine[] = a.remove ? [{ label: String(row?.name_fr ?? ''), before: String(row?.name_fr ?? ''), after: null }]
      : a.restore ? [{ label: w.back, before: null, after: String(row?.name_fr ?? '') }]
      : SERVICE_KEYS.filter((k) => k in a.values).map((k) => ({ label: labelOf(k, lang), before: row ? show(k, row[k]) : null, after: show(k, a.values[k]) }));
    const follows = row && 'price_cents' in a.values && a.values.price_cents !== row.price_cents ? [w.keepPrice] : [];
    return { preview: { ...base, title: row ? `${title} : ${row.name_fr}` : `${title} : ${w.newService}`, lines, follows, service: row }, basis: row?.updated_at ?? null };
  }
  if (a.part === 'texts' || a.part === 'booking' || a.part === 'muse') {
    const col: Column = a.part === 'texts' ? 'messages' : a.part;
    const read = await readCol(db, col);
    const keys = keyChanges(read[col], a.wanted);
    const follows = a.part === 'booking' && keys.some((k) => PLANNED.includes(k.path[0])) ? [w.replan] : [];
    return { preview: { ...base, lines: keyLines(keys, lang), follows, keys }, basis: keys.map((k) => k.before) };
  }
  if (a.part === 'windows' || a.part === 'roads' || a.part === 'web') {
    const { booking } = await readCol(db, 'booking') as { booking: Record<string, unknown> | null };
    const was = a.part === 'web' ? (booking?.web as { on?: boolean } | undefined)?.on === true : booking?.[`${a.part}_on`] === true;
    const follows = a.part === 'roads' && a.on ? [w.roadsCold] : a.part === 'windows' ? [w.replan] : [];
    return { preview: { ...base, lines: [{ label: title, before: said(was, lang), after: said(a.on, lang) }], follows, was }, basis: was };
  }
  if (a.part === 'hours') {
    const [tr, wk] = await Promise.all([
      db.from('trucks').select('name').eq('id', a.truck_id).is('deleted_at', null).maybeSingle(),
      db.from('truck_week').select('dow, ranges').eq('truck_id', a.truck_id).is('deleted_at', null)
    ]);
    if (tr.error) throw tr.error;
    if (wk.error) throw wk.error;
    if (!tr.data) throw new NotFound();
    const before: Record<string, Range[]> = {};
    for (const r of (wk.data || []) as { dow: number; ranges: Range[] }[]) before[String(r.dow)] = r.ranges;
    const lines = Object.keys(a.week).sort().map((d) => ({ label: DOW[lang][Number(d)], before: rangesSaid(before[d], lang), after: rangesSaid(a.week[d], lang) }));
    const jobs = await jobsOutside(db, a, lang);
    const when = a.mode === 'always' ? '' : ` (${longDay(a.from, lang)}${a.mode === 'weeks' ? `, ${a.weeks} sem.` : ''})`;
    return {
      preview: { ...base, title: `${title} : ${(tr.data as { name: string }).name}${when}`, lines, jobs, follows: jobs.length ? [w.outside(jobs.length)] : [], week_before: before,
        // the vehicle's name reaches Meta as a name (ERRATA 65)
        said: { names: [(tr.data as { name: string }).name] } },
      basis: Object.fromEntries(Object.keys(a.week).map((d) => [d, before[d] ?? null]))
    };
  }
  if (a.part === 'role_rights') {
    const { role_rights } = await readCol(db, 'role_rights') as { role_rights: Record<string, Record<string, boolean>> | null };
    const was = role_rights?.[a.role]?.[a.right];
    return {
      preview: { ...base, title: `${title} : ${w.roles[a.role]}`, lines: [{ label: labelOf(a.right, lang), before: was === undefined ? w.byDefault : said(was, lang), after: said(a.on, lang) }], was: was ?? null },
      basis: was ?? null
    };
  }
  if (a.part === 'member_rights') {
    const { data, error } = await db.from('staff').select('full_name, rights').eq('id', a.staff_id).is('deleted_at', null).maybeSingle();
    if (error) throw error;
    if (!data) throw new NotFound();
    const s = data as { full_name: string; rights: Record<string, boolean> | null };
    const before = { ...(s.rights || {}) };
    const after = { ...before };
    for (const [k, v] of Object.entries(a.rights)) { if (v === null) delete after[k]; else after[k] = v; }
    const lines = Object.keys(a.rights).map((k) => ({ label: labelOf(k, lang), before: k in before ? said(before[k], lang) : w.byDefault, after: k in after ? said(after[k], lang) : w.byDefault }));
    return { preview: { ...base, title: `${title} : ${s.full_name}`, lines, rights_before: before, rights_after: after, said: { names: [s.full_name] } }, basis: before };
  }
  throw new Error('muse: a setting part without a preview');
}
/** the row or the person the card is about is gone, or not readable by him: a refusal the engine gives the model as it
    gives the database's own (`public.fail`: code P0001, its code in the hint) */
export class NotFound extends Error {
  code = 'P0001'; hint = 'not_found';
  constructor() { super('Not found, or not readable by this person.'); }
}

/* ——— what « Confirmer » re-reads (§8.2.3) ——— */

async function moved(p: Proposal<SettingArgs, SettingPreview>, db: SupabaseClient, lang: MuseLang): Promise<string | null> {
  const a = p.args;
  if (a.part === 'texts' || a.part === 'booking' || a.part === 'muse') {
    const col: Column = a.part === 'texts' ? 'messages' : a.part;
    const read = await readCol(db, col);
    if (keysDone(read[col], p.preview.keys ?? [])) return null;
    return keysMoved(read[col], p.preview.keys ?? []);
  }
  try {
    const { basis } = await previewSetting(a, db, lang);
    return same(basis, p.basis) ? null : T[lang].titles[a.part];
  } catch (e) {
    if (e instanceof NotFound) return T[lang].titles[a.part];
    throw e;
  }
}

/* ——— « Confirmer »: the screens' own writes, as him ——— */

/** the services row the screen saves (`saveService`): a new one with the screen's defaults, at the step's op as its id */
async function serviceStep(db: SupabaseClient, p: Proposal<SettingArgs, SettingPreview>, op: string): Promise<StepOutcome> {
  const a = p.args as Extract<SettingArgs, { part: 'services' }>;
  if (!a.service_id) {
    const row = { active: true, taxable: true, is_promo: false, includes: [], category: 'autre', duration_min: 60, sort: 0, ...a.values, id: op };
    const ins = await db.from('services').upsert(row, { onConflict: 'id', ignoreDuplicates: true });
    if (ins.error) return refused(ins.error);
    const back = await db.from('services').select('*').eq('id', op).maybeSingle();
    if (back.error) throw back.error;
    return back.data ? { ok: true, rows: { services: [back.data as Record<string, unknown>] } } : { ok: false, code: 'not_allowed', error: 'Refusé par le serveur.' };
  }
  const patch: Record<string, unknown> = a.remove ? { deleted_at: new Date().toISOString() } : a.restore ? { deleted_at: null } : { ...a.values };
  const up = await db.from('services').update(patch).eq('id', a.service_id).eq('updated_at', p.basis as string).select('*');
  if (up.error) return refused(up.error);
  if (up.data?.length === 1) return { ok: true, rows: { services: up.data as Record<string, unknown>[] } };
  // no row: a first try went through (its answer lost), or the service changed since the card
  const now = await db.from('services').select(SERVICE_COLS).eq('id', a.service_id).maybeSingle();
  if (now.error) throw now.error;
  const r = now.data as Record<string, unknown> | null;
  const done = !!r && (a.remove ? r.deleted_at != null : a.restore ? r.deleted_at == null : Object.entries(a.values).every(([k, v]) => same(r[k], v)));
  return done ? { ok: true } : { ok: false, code: 'changed', error: 'Ce service a changé depuis la carte.' };
}

export function settingSteps(p: Proposal<SettingArgs, SettingPreview>, db: SupabaseClient) {
  const a = p.args;
  const work = (op: string): Promise<StepOutcome> => {
    switch (a.part) {
      case 'services': return serviceStep(db, p, op);
      case 'texts': return writeKeys(db, 'messages', p.preview.keys ?? []);
      case 'booking': case 'muse': return writeKeys(db, a.part, p.preview.keys ?? []);
      case 'windows': case 'roads': case 'web': return rpc(db, `${a.part}_switch`, { p_op: op, p_on: a.on });
      case 'hours': return rpc(db, 'apply_hours', { p_op: op, p_truck: a.truck_id, p_mode: a.mode, p_week: a.week, p_from: a.from, p_weeks: a.weeks });
      case 'role_rights': return rpc(db, 'set_role_rights', { p_op: op, p_role: a.role, p_right: a.right, p_on: a.on });
      case 'member_rights': return rpc(db, 'member_update', { p_op: op, p_staff: a.staff_id, p_patch: { rights: p.preview.rights_after ?? {} } });
    }
  };
  return [{ name: a.part, run: work }];
}

/** « Remettre comme avant » (§22.2's « Undo »): the NEW proposal that puts it back */
export function settingUndo(p: Proposal<SettingArgs, SettingPreview>): { kind: 'setting'; args: Record<string, unknown> } | null {
  const a = p.args, pv = p.preview;
  const back = (keys: KeyChange[] | undefined) => (keys ?? []).map((k) => ({ path: k.path, drop: !k.had, after: k.before }));
  switch (a.part) {
    case 'services': {
      // a new one: its id is its step's op (§8.2.4), recorded in the proposal's steps
      if (!a.service_id) {
        const made = (p.steps || []).find((s) => s.step === 'services' && s.ok)?.op;
        return made ? { kind: 'setting', args: { part: 'services', service_id: made, values: {}, remove: true, restore: false } } : null;
      }
      if (a.remove || a.restore) return { kind: 'setting', args: { ...a, remove: a.restore, restore: a.remove } };
      const old = Object.fromEntries(Object.keys(a.values).map((k) => [k, pv.service?.[k] ?? null]));
      return { kind: 'setting', args: { ...a, values: old } };
    }
    case 'texts': return { kind: 'setting', args: { ...a, wanted: back(pv.keys) } };
    case 'booking': case 'muse': return { kind: 'setting', args: { ...a, wanted: back(pv.keys) } };
    case 'windows': case 'roads': case 'web': return { kind: 'setting', args: { part: a.part, on: !a.on } };
    case 'hours': {
      const before = pv.week_before ?? {};
      return { kind: 'setting', args: { ...a, week: Object.fromEntries(Object.keys(a.week).map((d) => [d, before[d] ?? []])) } };
    }
    case 'role_rights': return { kind: 'setting', args: { ...a, on: pv.was ?? !a.on } };
    case 'member_rights': {
      const was = pv.rights_before ?? {};
      return { kind: 'setting', args: { ...a, rights: Object.fromEntries(Object.keys(a.rights).map((k) => [k, k in was ? was[k] : null])) } };
    }
  }
}

/* ——— the card ——— */

/** where « Ouvrir » goes once done: the Réglages section of the part */
const SECTION: Record<SettingPart, string> = {
  services: 'services', texts: 'texts', booking: 'booking', windows: 'booking', roads: 'booking', web: 'booking',
  hours: '', role_rights: 'team', member_rights: 'team', muse: 'muse'
};
export function settingCard(p: Proposal<SettingArgs, SettingPreview>): SettingCard {
  const a = p.args;
  const base = baseOf(p);
  // « Ouvrir » goes to the Réglages section of the part (or the vehicle's hours)
  const href = a.part === 'hours' ? `#/hours/${a.truck_id}` : `#/settings/${SECTION[a.part]}`;
  return {
    ...base, done: base.done && { ...base.done, href }, type: 'setting', part: a.part,
    title: p.preview.title, lines: p.preview.lines, follows: p.preview.follows, jobs: p.preview.jobs
  };
}

const kind = defineKind<SettingArgs, SettingPreview>({
  kind: 'setting',
  preview: (args, x) => previewSetting(args, x.me.db, x.lang),
  basis: (p, x) => moved(p, x.me.db, x.lang),
  steps: (p, x) => settingSteps(p, x.db),
  undo: settingUndo,
  never_tainted: true,
  card: settingCard
});

/** `propose_setting {part, …}` (§22.2) */
export async function proposeSetting(ctx: Ctx, raw: Record<string, unknown>): Promise<ToolResult> {
  const { booking } = await readCol(ctx.me.db, 'booking') as { booking: Record<string, unknown> | null };
  const parsed = parseSetting(raw, { windowsOn: booking?.windows_on === true });
  if (!parsed.ok) return badArgs(parsed.error);
  // the engine's one path (E3): a question that read words its asker did not write proposes no setting (§10.4, §22.5),
  // 5 proposals at most, the preview as him, the row, the card
  const r = await propose(ctx, kind, parsed.args, {});
  const card = r.card as SettingCard | undefined;
  if (!card) return r;
  // the model reads what the card says will change, line by line
  // (the title as `propose` marked it: a vehicle's or a member's name stays a name, ERRATA 65)
  const title = (r.model as { summary?: string }).summary ?? card.title;
  return { ...r, model: { ...(r.model as object), summary: glue(title, `: ${card.lines.map((l) => `${l.label} ${l.before ?? '∅'} → ${l.after ?? '∅'}`).join('; ')}`), warnings: card.follows } };
}

export const TOOLS: Tool[] = [{
  name: 'propose_setting', pack: ['admin'],
  description: 'Proposes a change of the garage\'s settings (the owner\'s account only); he confirms it on a card. Parts: services (price list), texts (texts to customers), booking (Réservations numbers / blocks), windows / roads / web (switches), hours (a vehicle\'s hours), role_rights, member_rights, muse.',
  params: {
    type: 'object',
    properties: {
      part: { type: 'string', enum: ['services', 'texts', 'booking', 'windows', 'roads', 'web', 'hours', 'role_rights', 'member_rights', 'muse'] },
      service_id: { type: 'string' }, name_fr: { type: 'string' }, name_en: { type: 'string' }, price_cents: { type: ['integer', 'null'] },
      duration_min: { type: 'integer' }, taxable: { type: 'boolean' }, category: { type: 'string' }, active: { type: 'boolean' },
      remove: { type: 'boolean' }, restore: { type: 'boolean' },
      kind: { type: 'string', enum: [...MSG_KINDS], description: 'texts: which text' }, fr: { type: ['string', 'null'] }, en: { type: ['string', 'null'] },
      on: { type: 'boolean', description: 'texts: its switch; windows / roads / web; role_rights' },
      values: { type: 'object', description: 'booking: { stored key: value } (horizon_days, detour_pct, blocks…); muse: { "dotted.key": value }' },
      truck_id: { type: 'string' }, mode: { type: 'string', enum: ['day', 'weeks', 'always'] },
      week: { type: 'object', description: '{ "0".."6" (0 = Sunday): [[start, end], …] minutes of the day; [] = closed }' },
      from: { type: 'string', description: 'YYYY-MM-DD' }, weeks: { type: 'integer' },
      role: { type: 'string', enum: [...ROLES] }, right: { type: 'string', enum: [...RIGHTS] },
      staff_id: { type: 'string' }, rights: { type: 'object', description: '{ right: true | false | null (by the role) }' }
    },
    required: ['part']
  },
  offered: () => true,
  run: proposeSetting,
  status: (_a, lang) => (lang === 'en' ? 'Preparing the change…' : 'Je prépare le changement…')
}];
