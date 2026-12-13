// The app's own tools (contract §7.2): `open_screen` (Muse opens a screen of the app) and `show` (a card the app draws
// from its own copy). Nothing changes on the server. The SERVER builds the address from the app's routes
// (src/app/routes.ts; src/features/muse/admin/admin-server.test.ts checks every pattern below is one of them) with ids the
// person may read; the app checks it again (src/features/muse/nav.ts). Owner: E2.
import { whoOf, type Ctx, type Tool, type ToolResult } from './registry.ts';
import type { MuseLang } from '../events.ts';
import { longDay } from '../../_shared/texts.ts';
import { can, hasRole, may, type Who } from './gates.ts';
import { isDay, isUuid, today, badArgs, refuse } from './read/common.ts';

/** the screens' rules of src/domain/rights.ts that gates.ts has no tool for */
const screens = {
  agenda: (w: Who) => can(w, 'agenda') || hasRole(w, 'mechanic'),
  oil: (w: Who) => w.owner || (hasRole(w, 'office') && can(w, 'agenda') && can(w, 'clients')),
  overview: (w: Who) => can(w, 'map') && (can(w, 'agenda') || w.owner),
  hours: (w: Who) => can(w, 'hours') || w.trucks.length > 0,
  book: (w: Who) => may.book(w) || may.walkIn(w)
};

type Table = 'jobs' | 'customers' | 'vehicles' | 'invoices' | 'quotes' | 'trucks';
/** one screen Muse may open: its app address (`:id` / `:day` filled by the server), who may open it (the app's
    `may.*`), the table its id must be readable in, and its words in the banner « Muse a ouvert : … » */
interface Screen {
  path: string; allow: (w: Who) => boolean;
  /** the table the id is read in; `need` = the screen has no address without one */
  id?: { table: Table; need: boolean };
  /** `need` = today when none is said */
  day?: 'need' | 'may';
  words: Record<MuseLang, string>;
}

/** §7.2's screens. `agenda_day` → `#/agenda/<day>?view=day`, `agenda_week` → `#/agenda/<day>` */
export const SCREENS: Record<string, Screen> = {
  today: { path: '/', allow: () => true, words: { fr: 'Aujourd’hui', en: 'Today' } },
  agenda_day: { path: '/agenda/:day?view=day', allow: screens.agenda, day: 'need', words: { fr: 'l’agenda', en: 'the agenda' } },
  agenda_week: { path: '/agenda/:day', allow: screens.agenda, day: 'need', words: { fr: 'la semaine', en: 'the week' } },
  job: { path: '/job/:id', allow: () => true, id: { table: 'jobs', need: true }, words: { fr: 'le rendez-vous', en: 'the appointment' } },
  customer: { path: '/customer/:id', allow: may.customers, id: { table: 'customers', need: true }, words: { fr: 'la fiche du client', en: 'the customer’s file' } },
  vehicle: { path: '/vehicle/:id', allow: may.customers, id: { table: 'vehicles', need: true }, words: { fr: 'la fiche de l’auto', en: 'the car’s file' } },
  invoice: { path: '/invoice/:id', allow: () => true, id: { table: 'invoices', need: true }, words: { fr: 'la facture', en: 'the invoice' } },
  invoices: { path: '/invoices', allow: may.invoices, words: { fr: 'les factures', en: 'the invoices' } },
  quote: { path: '/quote/:id', allow: may.quotes, id: { table: 'quotes', need: true }, words: { fr: 'l’estimation', en: 'the estimate' } },
  quotes: { path: '/quotes', allow: may.quotes, words: { fr: 'les estimations', en: 'the estimates' } },
  map: { path: '/map?day=:day', allow: may.map, day: 'may', words: { fr: 'la carte', en: 'the map' } },
  overview: { path: '/overview', allow: screens.overview, words: { fr: 'la vue d’ensemble', en: 'the overview' } },
  book: { path: '/book', allow: screens.book, words: { fr: 'Réserver', en: 'Book' } },
  needs: { path: '/needs', allow: may.inventory, words: { fr: 'les besoins de la semaine', en: 'the week’s needs' } },
  oil: { path: '/oil', allow: screens.oil, words: { fr: 'les rappels d’huile', en: 'the oil reminders' } },
  treasury: { path: '/treasury', allow: may.treasury, words: { fr: 'la trésorerie', en: 'the treasury' } },
  inventory: { path: '/inventory', allow: may.inventory, words: { fr: 'l’inventaire', en: 'the inventory' } },
  timesheet: { path: '/timesheet', allow: may.timesheet, words: { fr: 'les heures travaillées', en: 'the hours worked' } },
  hours: { path: '/hours/:id', allow: screens.hours, id: { table: 'trucks', need: false }, words: { fr: 'les horaires', en: 'the vehicles’ hours' } },
  coffre: { path: '/coffre', allow: may.coffre, words: { fr: 'le Coffre', en: 'the Coffre' } },
  dashboard: { path: '/dashboard', allow: may.dashboard, words: { fr: 'le tableau de bord', en: 'the dashboard' } },
  settings: { path: '/settings', allow: () => true, words: { fr: 'les réglages', en: 'the settings' } }
};

/** the address of a screen, `#/…`: `:id` and `:day` filled; an optional part with nothing to fill is left out */
export function hrefOf(path: string, fill: { id?: string | null; day?: string | null }): string {
  let p = path;
  p = fill.id ? p.replace(':id', fill.id) : p.replace(/\/:id$/, '');
  p = fill.day ? p.replace(':day', fill.day) : p.replace(/\?day=:day$/, '');
  return `#${p}`;
}

/** may the person read this row (RLS decides: the row comes back or not) */
async function readable(ctx: Ctx, table: Table, id: string): Promise<boolean> {
  const { data, error } = await ctx.me.db.from(table).select('id').eq('id', id).is('deleted_at', null).maybeSingle();
  if (error) throw error;
  return !!data;
}

const notAllowed = (lang: MuseLang) =>
  refuse('not_allowed', lang === 'en' ? 'This person cannot open that screen.' : 'Cette personne n’a pas accès à cet écran.');
const notFound = (lang: MuseLang) =>
  refuse('not_found', lang === 'en' ? 'Not found, or not readable by this person.' : 'Introuvable, ou pas lisible par cette personne.');

/** `open_screen {screen, id?, day?}` → the `open` event (the app navigates; the phone folds its sheet) */
export async function openScreen(ctx: Ctx, args: Record<string, unknown>): Promise<ToolResult> {
  const name = typeof args.screen === 'string' ? args.screen : '';
  const s = Object.hasOwn(SCREENS, name) ? SCREENS[name] : null;
  if (!s) return badArgs(`screen: ${Object.keys(SCREENS).join(', ')}`);
  if (!s.allow(whoOf(ctx))) return notAllowed(ctx.lang);
  const id = args.id == null || args.id === '' ? null : args.id;
  if (id != null && !isUuid(id)) return badArgs('id: a uuid');
  if (s.id?.need && !id) return badArgs('id is needed for this screen');
  if (id && s.id && !(await readable(ctx, s.id.table, id))) return notFound(ctx.lang);
  const asked = args.day == null || args.day === '' ? null : args.day;
  if (asked != null && !isDay(asked)) return badArgs('day: YYYY-MM-DD');
  const day = s.day === 'need' ? (asked ?? today()) : s.day === 'may' ? asked : null;
  const href = hrefOf(s.path, { id: s.id ? id : null, day });
  const words = day ? `${s.words[ctx.lang]} · ${longDay(day, ctx.lang)}` : s.words[ctx.lang];
  return { model: { ok: true, opened: name, ...(day ? { day } : {}) }, open: { href, words } };
}

const SHOWN = ['job', 'customer', 'invoice', 'day_map'] as const;
type Shown = (typeof SHOWN)[number];
const SHOWN_TABLE: Record<Exclude<Shown, 'day_map'>, Table> = { job: 'jobs', customer: 'customers', invoice: 'invoices' };

/** `show {kind, id?, day?}` → a card the app draws from its own copy (its ticket, the day's map) */
export async function show(ctx: Ctx, args: Record<string, unknown>): Promise<ToolResult> {
  const kind = SHOWN.find((k) => k === args.kind);
  if (!kind) return badArgs(`kind: ${SHOWN.join(', ')}`);
  if (kind === 'day_map') {
    const day = args.day == null || args.day === '' ? today() : args.day;
    if (!isDay(day)) return badArgs('day: YYYY-MM-DD');
    // the day's routes: « Carte », or a mechanic's own vehicle (the app then draws only his truck, §8.3)
    const w = whoOf(ctx);
    if (!may.map(w) && !w.trucks.length) return notAllowed(ctx.lang);
    return { model: { ok: true, shown: kind, day }, card: { type: 'day_map', day } };
  }
  if (kind === 'customer' && !may.customers(whoOf(ctx))) return notAllowed(ctx.lang);
  if (!isUuid(args.id)) return badArgs('id: a uuid');
  if (!(await readable(ctx, SHOWN_TABLE[kind], args.id))) return notFound(ctx.lang);
  return { model: { ok: true, shown: kind }, card: { type: kind, id: args.id } };
}

export const TOOLS: Tool[] = [
  {
    name: 'open_screen', pack: ['core'],
    description: 'Opens a screen of the app for the person (the agenda of a day, a job, a customer, an invoice, the map…).',
    params: {
      type: 'object',
      properties: {
        screen: { type: 'string', enum: Object.keys(SCREENS) },
        id: { type: 'string', description: 'uuid of the job / customer / vehicle / invoice / quote / vehicle of « hours »' },
        day: { type: 'string', description: 'YYYY-MM-DD (agenda, map)' }
      },
      required: ['screen']
    },
    offered: () => true,
    run: openScreen,
    status: (_a, lang) => (lang === 'en' ? 'Opening the screen…' : 'J’ouvre l’écran…')
  },
  {
    name: 'show', pack: ['jour', 'client'],
    description: 'Shows a card in the conversation: a job, a customer, an invoice (its ticket), or a day\'s map.',
    params: {
      type: 'object',
      properties: { kind: { type: 'string', enum: [...SHOWN] }, id: { type: 'string' }, day: { type: 'string', description: 'YYYY-MM-DD (day_map)' } },
      required: ['kind']
    },
    offered: () => true,
    run: show
  }
];
