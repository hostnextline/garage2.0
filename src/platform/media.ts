/* The width of the screen, for the few things that change between phone and computer (week vs day…).
   Layout itself is done in CSS. */
import { signal } from '@preact/signals';

const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(min-width: 960px)') : null;
/** a computer or a large tablet (≥ 960 px) */
export const wide = signal<boolean>(!!mq?.matches);
mq?.addEventListener?.('change', (e) => { wide.value = e.matches; });

const coarse = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(pointer: coarse)') : null;
/** a finger rather than a mouse */
export const touch = signal<boolean>(!!coarse?.matches);
coarse?.addEventListener?.('change', (e) => { touch.value = e.matches; });

/* Muse's panel docks beside the screen only from 1 280 px of window (errata 14): narrower, it opens OVER the page as a
   sheet (one tap folds it) and nothing of the screen moves under it. */
const mqDockWide = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(min-width: 1280px)') : null;
/** wide enough for Muse's panel to dock beside a screen (≥ 1280 px) */
export const dockWide = signal<boolean>(!!mqDockWide?.matches);
mqDockWide?.addEventListener?.('change', (e) => { dockWide.value = e.matches; });

/* Muse's docked panel (420 px and its margins) BESIDE a screen that keeps its computer layout: the sidebar (248 px) and
   the screens' widest layout (about 1 000 px) need 1 680 px. Narrower, the panel floats over the page's right side and
   the page keeps its own width (review-app F3: squeezed to 600 px, the screens' two columns overlapped). */
const mqDock = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(min-width: 1680px)') : null;
/** wide enough for Muse's panel beside a screen (≥ 1680 px) */
export const dockRoom = signal<boolean>(!!mqDock?.matches);
mqDock?.addEventListener?.('change', (e) => { dockRoom.value = e.matches; });

/* The agenda's own width rule: the time grid (15-minute units) needs room, so it is drawn from 760 px; under that
   (phones) the day stays a list per truck. */
const mqRoomy = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(min-width: 760px)') : null;
/** wide enough for the time grid (≥ 760 px) */
export const roomy = signal<boolean>(!!mqRoomy?.matches);
mqRoomy?.addEventListener?.('change', (e) => { roomy.value = e.matches; });

/* What the phone itself says about the network: the 'offline' event comes at once, long before a request fails (the
   sync chip used to wait for the next failed pull, up to 3 minutes). */
const nav = typeof navigator !== 'undefined' ? navigator : undefined;
/** the phone says it has a network (false: certainly offline; true: maybe online) */
export const browserOnline = signal<boolean>(nav?.onLine !== false);
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { browserOnline.value = true; });
  window.addEventListener('offline', () => { browserOnline.value = false; });
}
