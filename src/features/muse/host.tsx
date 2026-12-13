/* ✨ Muse: the round button at the bottom right of every screen (contract §3.1), for everyone whose role has Muse on (an
   owner also while it is off for the team: the panel says where to switch it on), never while « Voir l'app comme… ».
   A dot when an answer finished while it was closed; a red number when a card waits for the person. The panel's code
   comes the first time it opens; the conversation (session.ts) comes with the button, so a change of account empties it
   even if the panel never opened.
   - A computer from 1 280 px of window (errata 14): the panel is docked on the right (`muse-docked` on <html>: the « Texto
     entrant » window sits left of it, errata 5) and the page makes room beside it, so nothing of the screen sits under it
     (muse.css; fix2 B). From 1 680 px the screen keeps its whole computer layout there (`muse-push`); narrower, its two
     columns go one under the other as on a narrower computer (container queries on #main), and when Muse opens a screen
     (or a card's « Modifier » does) the panel folds into ✨ with « Muse a ouvert : … · Revenir à Muse ». The classes are
     set before the browser paints (a layout effect: no frame where the « Texto entrant » window is under the panel).
     Échap closes it.
   - A computer under 1 280 px (960–1 279: an iPad in landscape, a small laptop; errata 14): the same panel opens OVER the
     page as a sheet (`muse-over`): a scrim covers the screen, one tap on it folds the panel, and nothing of the screen
     moves or re-flows under it; a screen Muse opens folds it with the line « Muse a ouvert : … ».
   « Muse a ouvert : … · Revenir à Muse » is in the page's own flow (MuseBack, among the shell's banners): it never covers
   a control of the screen it opened; it goes with ✕, « Revenir à Muse », or another screen.
   - A phone: a full-screen sheet with its own step in the history (the back button closes it). When Muse opens a screen
     (or a card's « Modifier » does), the sheet folds and a banner says « Muse a ouvert : … » with « Revenir à Muse ».
     ✨ itself sits at the right end of the phone's top bar (ERRATA 62: a floating button over a 390 px screen covered a
     pill, a switch, a field at every scroll; the top bar is on every screen and holds nothing at its right): the same
     button, icon, label, dot and count, drawn into the bar's slot (`museSlot`, a root of its own: the bar is the frame's,
     this code comes later). A computer keeps the round button floating in its lane (ERRATA 58). */
import { render, type ComponentChildren, type ComponentType } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Sparkles } from 'lucide-preact';
import { t } from '../../lib/i18n';
import { wide, dockWide, dockRoom } from '../../platform/media';
import { route } from '../../platform/router';
import { openLayer } from '../../platform/history';
import { onEscape } from '../../platform/escape';
import { museOpen, setMuseOpen, museState, museFolded, museBack, museSlot } from '../../services/bubbles';
import { busy, unseen, waiting, opened } from './session';
import './muse.css';

type Panel = ComponentType<{ docked: boolean; onClose: () => void }>;
/** a route change this long after the sheet folded is the person going elsewhere: the banner goes */
const SETTLE_MS = 1500;

export function MuseHost() {
  const shown = museState() !== 'hidden';
  const open = shown && museOpen.value;
  // from 1 280 px docked beside the screen; a computer under it: over the page (errata 14); a phone: the full sheet
  const docked = open && wide.value && dockWide.value, over = open && wide.value && !dockWide.value, sheet = open && !wide.value;
  const push = docked && dockRoom.value;
  const [Panel, setPanel] = useState<Panel | null>(null);
  const back = museBack.value;
  const setBack = (v: { words: string | null; at: number } | null) => { museBack.value = v; };
  const close = () => setMuseOpen(false);

  useLayoutEffect(() => {
    const h = document.documentElement.classList;
    h.toggle('has-muse', shown); h.toggle('muse-docked', docked); h.toggle('muse-over', over); h.toggle('muse-push', push); h.toggle('muse-sheet', sheet);
  }, [shown, docked, over, push, sheet]);
  useEffect(() => () => { document.documentElement.classList.remove('has-muse', 'muse-docked', 'muse-over', 'muse-push', 'muse-sheet'); museBack.value = null; }, []);
  useEffect(() => {
    if (!open || Panel) return;
    let alive = true;
    // a failed load (no signal on a first open) leaves the button as it was: the next tap tries again
    import('./MusePanel').then((m) => { if (alive) setPanel(() => m.MusePanel); }, () => { if (alive) close(); });
    return () => { alive = false; };
  }, [open]);
  useEffect(() => { if (open) { unseen.value = false; setBack(null); } }, [open]);
  // Échap closes it and gives the focus back to ✨ (review-app F12: it fell to the page)
  useEffect(() => (open ? onEscape(() => { close(); setTimeout(() => document.querySelector<HTMLElement>('[data-testid="muse-bubble"]')?.focus(), 0); }) : undefined), [open]);
  // the phone's sheet: its own history step; back closes it, a navigation folds it with the banner
  useEffect(() => {
    if (!sheet) return;
    const layer = openLayer((why) => {
      close();
      if (why !== 'navigate') return;
      // « Muse a ouvert : … » when Muse itself opened the screen (said once), else the plain way back
      setBack({ words: opened.peek()?.words ?? null, at: Date.now() });
      opened.value = null;
    });
    return () => layer.release();
  }, [sheet]);
  // a computer narrower than 1 680 px (docked, or over the page under 1 280): a screen Muse opens folds the panel, with the
  // banner (as the phone's sheet does)
  const shownScreen = opened.value;
  useEffect(() => {
    if (!shownScreen || !(over || (docked && !dockRoom.value))) return;
    opened.value = null;
    close();
    setBack({ words: shownScreen.words, at: Date.now() });
  }, [shownScreen, docked, over]);
  // folded by a card's « Modifier » (useCard) or above: the banner
  const folded = museFolded.value;
  useEffect(() => {
    if (!folded) return;
    museFolded.value = null;
    setBack(folded);
  }, [folded]);
  const path = route.value.path;
  const seen = useRef(path);
  useEffect(() => {
    if (seen.current === path) return;
    seen.current = path;
    if (back && Date.now() - back.at > SETTLE_MS) setBack(null);
  }, [path]);

  // a phone: ✨ in the top bar's slot (ERRATA 62); a computer (or no top bar): the floating round button in its lane
  const slot = !wide.value ? museSlot.value : null;
  if (!shown) return <InSlot into={slot} />;
  return (
    <>
      {over && <div class="muse-scrim" onClick={close} aria-hidden="true" data-testid="muse-scrim" />}
      {open && Panel && <Panel docked={docked || over} onClose={close} />}
      {!open && !slot && <MuseButton />}
      <InSlot into={slot}>{!open ? <MuseButton inBar /> : null}</InSlot>
    </>
  );
}

/** ✨: the dot when an answer finished while it was closed, the red number when cards wait (the same in the bar and floating) */
function MuseButton(p: { inBar?: boolean }) {
  const n = waiting.value;
  return (
    <button type="button" class={`muse-bubble${p.inBar ? ' in-bar' : ''}${busy.value ? ' is-working' : ''}`} onClick={() => setMuseOpen(true)} aria-expanded={false}
      aria-label={n ? `${t('muse.open')}, ${t('muse.waiting', { n })}` : t('muse.open')} title={t('muse.title')} data-testid="muse-bubble">
      <Sparkles size={p.inBar ? 22 : 26} />
      {n > 0
        ? <span class="muse-count" data-testid="muse-count">{n > 9 ? '9+' : n}</span>
        : unseen.value && <span class="muse-dot" data-testid="muse-dot" aria-hidden="true" />}
    </button>
  );
}

/** draws its children into an element of the frame (the top bar's slot) as a root of its own, and empties it when they go
    or the element changes (the bar is drawn again on a rotation to a phone width) */
function InSlot(p: { into: HTMLElement | null; children?: ComponentChildren }) {
  const into = p.into;
  useLayoutEffect(() => { if (into) render(p.children ?? null, into); });
  useLayoutEffect(() => () => { if (into) render(null, into); }, [into]);
  return null;
}
