/* ✨ Muse opens a screen (contract §7.2 `open_screen`, §6 `open`): the server builds the address from the app's routes, and
   the app checks it again before going there: only an app address (`#/…`, never `javascript:` nor another site), only a
   screen Muse may open, ids that are ids (a uuid, a day), only the query a screen reads (`?view=day` of the agenda, `?day=`
   of the map), and only a screen this person may open (the same `may.*` as the routes table). Pure: tested in nav.test.ts. */
import { matchPath, parseHash } from '../../platform/router';
import { may } from '../../domain/rights';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const SECTION = /^[a-z][a-z-]{0,29}$/;

type Check = (v: string) => boolean;
/** a parameter of the address and the shape it must have */
const PARAM: Record<string, Check> = { id: (v) => UUID.test(v), truck: (v) => UUID.test(v), day: (v) => DAY.test(v), section: (v) => SECTION.test(v) };

interface Screen { pattern: string; allow: () => boolean; query?: Record<string, Check> }
/** the screens of §7.2, with the rule of src/app/routes.ts for each (a feature may not read the routes table itself) */
const SCREENS: Screen[] = [
  { pattern: '/', allow: () => true },
  { pattern: '/agenda/:day?', allow: may.agenda, query: { view: (v) => v === 'day' } },
  { pattern: '/job/:id', allow: () => true },
  { pattern: '/customer/:id', allow: may.customers },
  { pattern: '/vehicle/:id', allow: may.customers },
  { pattern: '/invoice/:id', allow: () => true },
  { pattern: '/invoices', allow: may.invoices },
  { pattern: '/quote/:id', allow: may.quotes },
  { pattern: '/quotes', allow: may.quotes },
  { pattern: '/map', allow: may.map, query: { day: (v) => DAY.test(v) } },
  { pattern: '/overview', allow: may.overview },
  { pattern: '/book', allow: () => may.book() || may.walkIn() },
  { pattern: '/needs', allow: may.inventory },
  { pattern: '/oil', allow: may.oil },
  { pattern: '/treasury', allow: may.treasury },
  { pattern: '/inventory', allow: may.inventory },
  { pattern: '/timesheet', allow: may.timesheet },
  { pattern: '/hours/:truck?', allow: may.hours },
  { pattern: '/coffre', allow: may.coffre },
  { pattern: '/dashboard', allow: may.dashboard },
  { pattern: '/settings/:section?', allow: may.settings }
];

/** the address to go to (`/agenda/2026-12-15?view=day`, for `navigate`), or null when it is not one Muse may open */
export function openPath(href: string): string | null {
  if (typeof href !== 'string' || !href.startsWith('#/') || href.length > 200 || /[\s\\]/.test(href)) return null;
  const r = parseHash(href);
  for (const s of SCREENS) {
    const params = matchPath(s.pattern, r.path);
    if (!params) continue;
    if (!Object.entries(params).every(([k, v]) => v === undefined || v === '' || PARAM[k]?.(v))) return null;
    for (const [k, v] of r.query.entries()) if (!s.query?.[k]?.(v)) return null;
    if (!s.allow()) return null;
    const q = r.query.toString();
    return q ? `${r.path}?${q}` : r.path;
  }
  return null;
}
