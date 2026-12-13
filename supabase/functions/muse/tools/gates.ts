// Which tools a person may be OFFERED (contract §7.0, §7.1–§7.5, §11, §22.1): the app's own rules written again
// (src/domain/rights.ts `may.*`, src/data/auth.ts `can()`, src/domain/jobs/rights.ts `jobRights`), one line per tool,
// Muse stricter on money (§11.3, the `prices` rule kept from before). The database decides in the end (RLS, the RPCs'
// own checks): a gate only keeps Meta from choosing a tool the person cannot use. A tool with no line is never offered.
// Tested in src/features/muse/muse-server.test.ts against the app's `may.*` on the same people.
// Owner: E1. No import: the app's unit tests read this file.

/** the person, as `my_access()` gives them (`Caller.access`), and the admin (`muse_is_admin()`, §22.1) */
export interface Who {
  owner: boolean; roles: readonly string[]; rights: Readonly<Record<string, boolean>>; trucks: readonly string[];
  admin: boolean;
  /** an owner who takes the calls / the texts in their own account (« Recevoir les appels / textos ») */
  calls?: boolean; texts?: boolean;
}

/** the app's can(): the owner has every right */
export const can = (w: Who, right: string): boolean => w.owner || w.rights[right] === true;
export const hasRole = (w: Who, role: string): boolean => w.roles.includes(role);
/** owner, office or mechanic (`isField`) */
export const isField = (w: Who): boolean => hasRole(w, 'owner') || hasRole(w, 'office') || hasRole(w, 'mechanic');
/** a person whose only field role is mechanic (§11.3) */
export const onlyMechanic = (w: Who): boolean => hasRole(w, 'mechanic') && !w.owner && !hasRole(w, 'office');
/** a mechanic who drives a vehicle (books, moves, orders on his own truck: the server checks the truck) */
const mechanicWithTruck = (w: Who): boolean => hasRole(w, 'mechanic') && w.trucks.length > 0;

/** the app's `may.*` (src/domain/rights.ts) that the tools follow */
export const may = {
  customers: (w: Who) => can(w, 'clients') || isField(w),
  invoices: (w: Who) => can(w, 'invoices'),
  quotes: (w: Who) => isField(w) || can(w, 'invoices'),
  map: (w: Who) => can(w, 'map'),
  timesheet: (w: Who) => hasRole(w, 'mechanic') || w.owner || hasRole(w, 'treasurer'),
  treasury: (w: Who) => can(w, 'treasury'),
  coffre: (w: Who) => w.owner || can(w, 'treasury'),
  inventory: (w: Who) => can(w, 'inventory'),
  dashboard: (w: Who) => can(w, 'money'),
  book: (w: Who) => can(w, 'book'),
  walkIn: (w: Who) => can(w, 'book') || hasRole(w, 'mechanic'),
  newCustomer: (w: Who) => isField(w) && (can(w, 'clients') || can(w, 'book')),
  newQuote: (w: Who) => isField(w)
};

/** Muse's own money rule (§7.0 « prices »): « Argent » or « Factures »; or the job's own mechanic on his job's invoice
    (`job` = the job being read: its truck is one he drives) */
export function prices(w: Who, job?: { truck_id?: string | null } | null): boolean {
  if (can(w, 'money') || can(w, 'invoices')) return true;
  return !!job?.truck_id && hasRole(w, 'mechanic') && w.trucks.includes(job.truck_id);
}
/** the garage's invoices and figures (§11.3): « Factures », and a person whose only field role is mechanic also needs
    « Argent » */
export const seesInvoices = (w: Who): boolean => can(w, 'invoices') && (!onlyMechanic(w) || can(w, 'money'));

/** who acts on a job at all (`jobRights`: the owner, « Réserver », the job's truck, its author on the team) */
const actor = (w: Who): boolean => w.owner || can(w, 'book') || isField(w);
/** booking: « Réserver », or a mechanic for his own truck (§7.5) */
const books = (w: Who): boolean => can(w, 'book') || mechanicWithTruck(w);
/** a day's order (`jobRights.order`: owner, « Réserver », the truck's driver) */
const orders = (w: Who): boolean => w.owner || can(w, 'book') || w.trucks.length > 0;
/** what may change an invoice (`invoice_editable`, `jobRights.invoice`) */
const invoiceEditor = (w: Who): boolean => w.owner || can(w, 'edit_invoices') || can(w, 'book') || hasRole(w, 'mechanic');
const everyone = (): boolean => true;
const admin = (w: Who): boolean => w.admin;

/** one line per tool */
export const GATES: Readonly<Record<string, (w: Who) => boolean>> = {
  // the core (§7.0)
  find_customer: may.customers,
  agenda: everyone,
  job: everyone,
  settings: everyone,
  open_screen: everyone,
  more_tools: everyone,
  // reading (§7.1)
  day_plan: may.map,
  customer: may.customers,
  vehicle: everyone,
  invoices: seesInvoices,
  invoice: seesInvoices,
  quotes: may.quotes,
  money: may.dashboard,
  treasury: may.treasury,
  coffre: may.coffre,
  stock: may.inventory,
  team: everyone,
  hours: may.timesheet,
  trucks_now: may.map,
  texts: may.customers,
  incoming: (w) => w.owner && (!!w.calls || !!w.texts),
  health: admin,
  my_requests: admin,
  // the app's own (§7.2)
  show: everyone,
  // booking (§7.5)
  suggest_moments: books,
  propose_booking: books,
  propose_walk_in: may.walkIn,
  // changing (§7.3)
  propose_move: may.book,
  propose_moves: orders,
  propose_day_order: orders,
  propose_cancel: actor,
  propose_job_change: actor,
  propose_work: actor,
  propose_invoice: invoiceEditor,
  propose_payment: invoiceEditor,
  propose_text: actor,
  propose_day_texts: (w) => w.owner || can(w, 'book'),
  propose_told: (w) => w.owner || can(w, 'book') || hasRole(w, 'mechanic'),
  propose_customer: isField,
  propose_vehicle: isField,
  propose_note: isField,
  propose_quote: may.newQuote,
  propose_stock: may.inventory,
  propose_expense: may.treasury,
  // the admin's back office (§22)
  propose_setting: admin,
  propose_request: admin
};

/** may this person be offered this tool (a tool with no line: never) */
export function gate(name: string, w: Who): boolean {
  return Object.hasOwn(GATES, name) && GATES[name](w);
}
