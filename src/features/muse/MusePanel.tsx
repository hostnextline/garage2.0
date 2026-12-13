/* ✨ Muse: the panel (contract §3.2, §3.3, §3.5, §12.3), loaded the first time the button is opened. A phone: a full-screen
   sheet of glass; a computer: docked on the right (420 px), the screen beside it still used. The top bar: « Muse » ·
   « Nouvelle conversation » · ⋯ (« Lire les réponses à voix haute », « Langue de la dictée », « Questions de l'équipe »
   for the owners, « Demandes de changement » for Hassan's account, « Fermer ») · ✕. Then the conversation (Thread.tsx) or,
   from ⋯, « Questions de l'équipe » (TeamLog.tsx) / « Demandes de changement » (E2's Requests), and the box (AskBox.tsx).
   The conversation itself lives in session.ts: closing the panel keeps it. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { Sparkles, SquarePen, MoreHorizontal, X, Volume2, VolumeX, Languages, Users, Inbox, ArrowLeft } from 'lucide-preact';
import { isOwner, hasRole, can } from '../../data/auth';
import { net } from '../../data/sync';
import { t } from '../../lib/i18n';
import { isMuseAdmin, museBudget, museState } from '../../services/bubbles';
import { openMenuAt, type MenuAction } from '../../ui/ContextMenu';
import { Banner, IconButton, Skeleton } from '../../ui';
import Requests from './admin/Requests';
import { turns, busy, restoring, restart, restore, send } from './session';
import { recognition, dictLang, setDictLang, voiceOn, setVoiceOn, stopSpeaking } from './speech';
import { Thread } from './Thread';
import { AskBox } from './AskBox';
import { TeamLog } from './TeamLog';

type View = 'chat' | 'team' | 'requests';

/** the three questions offered before the first one, by what this person does (§3.2) */
export function starterKeys(who: { ownerOrOffice: boolean; treasurer: boolean }): string[] {
  const k = who.ownerOrOffice ? 'office' : who.treasurer ? 'tres' : 'meca';
  return [1, 2, 3].map((n) => `muse.start.${k}${n}`);
}
const starters = () => starterKeys({ ownerOrOffice: isOwner() || hasRole('office'), treasurer: hasRole('treasurer') || (can('treasury') && !hasRole('mechanic')) });

function Empty(p: { owner: boolean; off: boolean }) {
  const online = net.value.online;
  return (
    <div class="muse-empty" data-testid="muse-empty">
      <p class="muse-lead">{t('muse.lead')}</p>
      <div class="muse-starters">
        {starters().map((k) => (
          <button key={k} type="button" class="muse-starter" disabled={p.off || !online || busy.value} onClick={() => void send(t(k), [])} data-testid="muse-starter">{t(k)}</button>
        ))}
      </div>
      <p class="faint small" data-testid="muse-privacy">{t('muse.privacy')}</p>
      {!p.owner && <p class="faint small" data-testid="muse-private">{t('muse.private')}</p>}
    </div>
  );
}

export function MusePanel(p: { docked: boolean; onClose: () => void }) {
  const [view, setView] = useState<View>('chat');
  const [voice, setVoice] = useState(voiceOn);
  const [dict, setDict] = useState(dictLang);
  const more = useRef<HTMLDivElement>(null);
  const owner = isOwner(), admin = isMuseAdmin();
  const off = museState() === 'off';
  useEffect(() => { void restore(); }, []);
  // the account changed while a list was open: back to the conversation
  useEffect(() => { if ((view === 'team' && !owner) || (view === 'requests' && !admin)) setView('chat'); }, [owner, admin, view]);

  function menu() {
    const box = more.current?.getBoundingClientRect();
    const actions: MenuAction[] = [
      { key: 'voice', label: voice ? t('muse.voiceOff') : t('muse.voiceOn'), icon: voice ? <VolumeX size={18} /> : <Volume2 size={18} />,
        run: () => { const v = !voice; setVoice(v); setVoiceOn(v); if (!v) stopSpeaking(); }, testid: 'muse-menu-voice' }
    ];
    if (recognition()) {
      actions.push({ key: 'dict', label: t('muse.dictLang', { lang: dict === 'fr-CA' ? t('muse.dictFr') : t('muse.dictEn') }), icon: <Languages size={18} />,
        run: () => { const v = dict === 'fr-CA' ? 'en-CA' : 'fr-CA'; setDict(v); setDictLang(v); }, testid: 'muse-menu-dict' });
    }
    if (owner) actions.push({ key: 'team', label: t('muse.team'), icon: <Users size={18} />, run: () => setView('team'), testid: 'muse-menu-team', sep: true });
    if (admin) actions.push({ key: 'requests', label: t('muse.requests'), icon: <Inbox size={18} />, run: () => setView('requests'), testid: 'muse-menu-requests', sep: !owner });
    actions.push({ key: 'close', label: t('muse.close'), icon: <X size={18} />, run: p.onClose, testid: 'muse-menu-close', sep: true });
    openMenuAt(box ? box.right - 8 : window.innerWidth - 24, box ? box.bottom : 64, actions, undefined, more.current?.querySelector('button'));
  }

  // « Demandes de changement » (the menu's words) took two lines as the panel's title: « Mes demandes » (ERRATA 89)
  const title = view === 'team' ? t('muse.team') : view === 'requests' ? t('muse.requestsTitle') : t('muse.title');
  return (
    <section class={`muse-panel glass-read${p.docked ? ' is-docked' : ' is-sheet'}`} role={p.docked ? 'complementary' : 'dialog'} aria-label={t('muse.title')}
      aria-modal={p.docked ? undefined : true} data-testid="muse-panel">
      <header class="muse-head">
        {view === 'chat'
          ? <span class="muse-mark" aria-hidden="true"><Sparkles size={20} /></span>
          : <IconButton icon={<ArrowLeft size={20} />} label={t('muse.back')} onClick={() => setView('chat')} data-testid="muse-back" />}
        <h2 class="muse-title grow">{title}</h2>
        {view === 'chat' && turns.value.length > 0 && <IconButton icon={<SquarePen size={20} />} label={t('muse.newChat')} onClick={restart} data-testid="muse-new" />}
        <div ref={more}><IconButton icon={<MoreHorizontal size={20} />} label={t('muse.more')} onClick={menu} data-testid="muse-more" /></div>
        <IconButton icon={<X size={22} />} label={t('muse.close')} onClick={p.onClose} data-testid="muse-close" />
      </header>
      {view === 'chat' && (
        <>
          <div class="muse-body" data-testid="muse-body">
            {!net.value.online && <Banner kind="warn" data-testid="muse-offline">{t('muse.offline')}</Banner>}
            {off && <Banner kind="warn" data-testid="muse-off">{t('muse.off')}</Banner>}
            {restoring.value && !turns.value.length && <Skeleton h={18} lines={3} />}
            {!restoring.value && !turns.value.length && <Empty owner={owner} off={off} />}
            <Thread who={{ owner, budget: museBudget() }} />
          </div>
          <AskBox off={off} />
        </>
      )}
      {view === 'team' && <div class="muse-body"><TeamLog /></div>}
      {view === 'requests' && <div class="muse-body"><Requests /></div>}
    </section>
  );
}
