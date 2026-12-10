/* ✨ Muse: the round button at the bottom right of every screen (contract §3.1), for everyone whose role has Muse on (an
   owner also while it is off for the team: the panel says where to switch it on), never while « Voir l'app comme… ».
   A dot when an answer finished while it was closed; a red number when a card waits for the person. The panel's code
   comes the first time it opens; the conversation (session.ts) comes with the button, so a change of account empties it
   even if the panel never opened.
   - A computer (≥ 960 px): the panel is docked on the right (`muse-docked` on <html>: the « Texto entrant » window sits
     left of it, errata 5). From 1 680 px the page makes room beside it (`muse-push`); narrower, the panel floats over
     the page's right side and the screens keep their own layout (review-app F3). Échap closes it.
   - A phone: a full-screen sheet with its own step in the history (the back button closes it). When Muse opens a screen
     (or a card's « Modifier » does), the sheet folds and a banner says « Muse a ouvert : … » with « Revenir à Muse ». */
import type { ComponentType } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Sparkles, X } from 'lucide-preact';
import { t } from '../../lib/i18n';
import { wide, dockRoom } from '../../platform/media';
import { route } from '../../platform/router';
import { openLayer } from '../../platform/history';
import { onEscape } from '../../platform/escape';
import { museOpen, setMuseOpen, museState } from '../../services/bubbles';
import { Button, IconButton } from '../../ui';
import { busy, unseen, waiting, opened } from './session';
import './muse.css';

type Panel = ComponentType<{ docked: boolean; onClose: () => void }>;
/** a route change this long after the sheet folded is the person going elsewhere: the banner goes */
const SETTLE_MS = 1500;
/** the banner « Muse a ouvert : … » stays this long (✨ brings Muse back after) */
const BANNER_MS = 10_000;

export function MuseHost() {
  const shown = museState() !== 'hidden';
  const open = shown && museOpen.value;
  const docked = open && wide.value, sheet = open && !wide.value;
  const push = docked && dockRoom.value;
  const [Panel, setPanel] = useState<Panel | null>(null);
  const [back, setBack] = useState<{ words: string | null; at: number } | null>(null);
  const close = () => setMuseOpen(false);

  useEffect(() => {
    const h = document.documentElement.classList;
    h.toggle('has-muse', shown); h.toggle('muse-docked', docked); h.toggle('muse-push', push); h.toggle('muse-sheet', sheet);
  }, [shown, docked, push, sheet]);
  useEffect(() => () => document.documentElement.classList.remove('has-muse', 'muse-docked', 'muse-push', 'muse-sheet'), []);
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
  // « Muse a ouvert : … » goes by itself after a while: it covers the top of the screen it opened (review-app F12)
  useEffect(() => { if (!back) return; const tm = setTimeout(() => setBack(null), BANNER_MS); return () => clearTimeout(tm); }, [back]);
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
  const path = route.value.path;
  const seen = useRef(path);
  useEffect(() => {
    if (seen.current === path) return;
    seen.current = path;
    if (back && Date.now() - back.at > SETTLE_MS) setBack(null);
  }, [path]);

  if (!shown) return null;
  const n = waiting.value;
  return (
    <>
      {open && Panel && <Panel docked={docked} onClose={close} />}
      {back && !open && (
        <div class="muse-back" role="status" data-testid="muse-opened">
          <span class="grow">{back.words ? t('muse.opened', { words: back.words }) : t('muse.folded')}</span>
          <Button size="sm" variant="primary" onClick={() => setMuseOpen(true)} data-testid="muse-reopen">{t('muse.backToMuse')}</Button>
          <IconButton icon={<X size={18} />} label={t('muse.hideBanner')} onClick={() => setBack(null)} />
        </div>
      )}
      {!open && (
        <button type="button" class={`muse-bubble${busy.value ? ' is-working' : ''}`} onClick={() => setMuseOpen(true)} aria-expanded={false}
          aria-label={n ? `${t('muse.open')}, ${t('muse.waiting', { n })}` : t('muse.open')} title={t('muse.title')} data-testid="muse-bubble">
          <Sparkles size={26} />
          {n > 0
            ? <span class="muse-count" data-testid="muse-count">{n > 9 ? '9+' : n}</span>
            : unseen.value && <span class="muse-dot" data-testid="muse-dot" aria-hidden="true" />}
        </button>
      )}
    </>
  );
}
