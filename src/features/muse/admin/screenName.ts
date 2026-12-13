/* « Demandes de changement »: the screen a request was made on, by its name as the app says it (« Agenda », « Réglages →
   Muse », « La fiche d'un client »), never its address (« /agenda »: ERRATA 57 e). Pure (tested in screenName.test.ts). */
import { t, tMaybe } from '../../../lib/i18n';

/** the first part of an address → the words of the app's own menu */
const MENU: Record<string, string> = {
  '': 'shell.nav.today', agenda: 'shell.nav.agenda', customers: 'shell.nav.customers', invoices: 'shell.nav.invoices', quotes: 'shell.nav.quotes',
  map: 'shell.nav.map', overview: 'shell.nav.overview', hours: 'shell.nav.hours', timesheet: 'shell.nav.timesheet', treasury: 'shell.nav.treasury',
  inventory: 'shell.nav.inventory', dashboard: 'shell.nav.dashboard', team: 'shell.nav.team', oil: 'shell.nav.oil', guide: 'shell.nav.guide',
  info: 'shell.nav.info', account: 'shell.nav.account', book: 'shell.book'
};
/** a screen of ONE thing (« /job/<id> »): its own words */
const ONE: Record<string, string> = {
  job: 'museAdmin.screens.job', customer: 'museAdmin.screens.customer', vehicle: 'museAdmin.screens.vehicle', invoice: 'museAdmin.screens.invoice',
  quote: 'museAdmin.screens.quote', call: 'museAdmin.screens.call', coffre: 'museAdmin.screens.coffre', needs: 'museAdmin.screens.needs'
};

/** the screen's name, or null when the address is none the app knows (then nothing is said: never the address itself) */
export function screenName(path: string | null | undefined): string | null {
  if (typeof path !== 'string') return null;
  const parts = path.replace(/^#/, '').split('?')[0].split('/').filter(Boolean);
  const head = parts[0] ?? '';
  if (head === 'settings') {
    const section = parts[1] ? tMaybe(`settings.sections.${parts[1]}.title`) : undefined;
    return section ? `${t('settings.title')} → ${section}` : t('settings.title');
  }
  if (ONE[head]) return t(ONE[head]);
  if (MENU[head] != null) return t(MENU[head]);
  return null;
}
