/* ✨ Muse: the conversation drawn (contract §3.2, §3.4, §3.5). The person on the right (their words, their photos), Muse on
   the left: its words (markdown.tsx), its cards in place (drawn by the app from ids and the server's preview: E6's
   MuseCard), the status line while it works (« Je regarde l'agenda de mardi… », « Je cherche encore… », « C'est long. Tu
   peux arrêter. »), then how it ended in the person's words, « Lire » · « Copier », « Réessayer » when trying again can
   help. The words of each end are pure (faultWords, endOf, statusWords): tested in MusePanel.test.tsx. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { Volume2, Copy, RotateCcw, Camera } from 'lucide-preact';
import type { MuseFault } from '../../shared/muse/events';
import type { Card } from '../../shared/muse/cardTypes';
import { MuseCard } from '../../shared/muse/cards/MuseCard';
import { t, lang } from '../../lib/i18n';
import { clock, minuteOf } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { Button, ErrorBoundary, toast } from '../../ui';
import { Markdown } from './markdown';
import { turns, live, busy, retry, cardChanged, cardFollows, type Turn } from './session';
import { speak, canSpeak } from './speech';

/** who reads: the owner gets the words that say what to fix (§3.5); `budget` = the month's ceiling ($ US) */
export interface Reader { owner: boolean; budget?: number | null; now?: number }

/** a refusal in the person's words (§3.5). `busy` says three things by its wait: a few seconds (Meta, the other question
    finishing) → « Réessaie dans {n} s »; longer (this person's hourly brake) → « Réessaie vers {heure} »; none (the
    garage's brake) → « un peu plus tard » */
export function faultWords(f: MuseFault, who: Reader): string {
  const now = who.now ?? Date.now();
  switch (f.code) {
    case 'muse_off': return who.owner ? t('muse.off') : t('errors.muse_off');
    case 'muse_key': return t(who.owner ? 'muse.fault.keyOwner' : 'errors.muse_key');
    case 'muse_billing': return t(who.owner ? 'muse.fault.billingOwner' : 'errors.muse_billing');
    case 'muse_budget': return who.owner && who.budget != null ? t('muse.fault.budgetOwner', { n: who.budget }) : t('errors.muse_budget');
    case 'busy': {
      const s = f.retry_after;
      if (s == null || !(s > 0)) return t('muse.fault.busyAll');
      if (s <= 60) return t('muse.fault.busyIn', { n: Math.ceil(s) });
      return t('muse.fault.busyMine', { heure: clock(Math.ceil(minuteOf(new Date(now + s * 1000)) / 5) * 5 % 1440, lang.value) });
    }
    case 'server': return f.ref ? t('muse.fault.serverRef', { ref: f.ref }) : t('muse.fault.server');
    case 'timeout': return t('muse.cut');
    case 'empty': case 'too_long': return t(`errors.at.muse.${f.code}`);
    default: return errorMessage({ code: f.code, error: f.error, at: 'muse' });
  }
}

/** a refusal worth trying again in a moment (« Réessayer ») */
const AGAIN = new Set(['busy', 'busy_other', 'muse_down', 'server', 'timeout']);

/** how a turn ended, in words, and whether « Réessayer » is offered */
export function endOf(turn: Turn, who: Reader): { words: string | null; retry: boolean } {
  switch (turn.state) {
    case 'asking': case 'running': return { words: null, retry: false };
    case 'stopped': return { words: t('muse.stopped'), retry: false };
    case 'lost': return { words: t('muse.lost'), retry: true };
    default: break;
  }
  if (turn.fault) return { words: faultWords(turn.fault, who), retry: AGAIN.has(turn.fault.code) };
  if (turn.finish === 'cut' || turn.finish === 'length') return { words: t('muse.cut'), retry: false };
  if (turn.finish === 'filter') return { words: t('muse.filter'), retry: false };
  return { words: null, retry: false };
}

export const SLOW_MS = 8000, LONG_MS = 60000;
/** the status line while Muse works: 60 s after the question « C'est long. Tu peux arrêter. »; 8 s with nothing new
    « Je cherche encore… »; else the server's words (the tool running), « Je réfléchis… » before any word, nothing while
    the words stream */
export function statusWords(now: number, turn: Pick<Turn, 'at' | 'answer'>, l: { words: string | null; heard: number } | null): string | null {
  if (now - turn.at >= LONG_MS) return t('muse.slowLong');
  if (l && now - l.heard >= SLOW_MS) return t('muse.slowStill');
  if (l?.words) return l.words;
  return turn.answer ? null : t('muse.thinking');
}

async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); toast(t('muse.copied'), { kind: 'ok' }); }
  catch { toast(t('muse.copyFail'), { kind: 'bad' }); }
}
const cardKey = (c: Card, i: number) => ('id' in c ? `${c.type}:${c.id}` : `${c.type}:${'day' in c ? c.day : i}`);

function Asked(p: { turn: Turn }) {
  const { turn } = p;
  return (
    <div class="muse-q" data-testid="muse-question">
      {turn.photos.length > 0
        ? <div class="muse-q-photos">{turn.photos.map((src, i) => <img key={i} src={src} alt={t('muse.photoN', { n: i + 1 })} />)}</div>
        : turn.photoCount > 0 && <span class="muse-q-count"><Camera size={14} aria-hidden="true" /> {t('muse.photos', { n: turn.photoCount })}</span>}
      <span class="muse-q-text">{turn.question}</span>
    </div>
  );
}

function Answer(p: { turn: Turn; who: Reader; now: number; last: boolean }) {
  const { turn, who } = p;
  const asking = turn.state === 'asking';
  const status = asking && p.last ? statusWords(p.now, turn, live.value) : turn.state === 'running' ? t('muse.running') : null;
  const end = endOf(turn, who);
  const done = !asking && turn.state !== 'running';
  return (
    <div class="muse-a" data-testid="muse-answer" aria-busy={asking || undefined}>
      {turn.answer && <Markdown text={turn.answer} />}
      {turn.cards.map((c, i) => (
        <div key={cardKey(c, i)} class="muse-card" data-testid="muse-card">
          {/* a card the app cannot draw says so; it never takes the panel and ✨ away (review-app F9) */}
          <ErrorBoundary name="muse:card" fallback={() => <p class="small muted" data-testid="muse-part-broken">{t('muse.partBroken')}</p>}>
            <MuseCard card={c} onCard={cardChanged} onFollow={(f) => cardFollows(c, f)} />
          </ErrorBoundary>
        </div>
      ))}
      {status && <p class="muse-status" role="status" data-testid="muse-status">{status}</p>}
      {end.words && <p class={`muse-end${turn.state === 'stopped' ? '' : ' is-bad'}`} data-testid="muse-end">{end.words}</p>}
      {done && (turn.answer || end.retry) && (
        <div class="muse-tools">
          {turn.answer && canSpeak() && <Button size="sm" variant="ghost" icon={<Volume2 size={15} />} onClick={() => speak(turn.answer, lang.value === 'en' ? 'en-CA' : 'fr-CA')} data-testid="muse-read">{t('muse.read')}</Button>}
          {turn.answer && <Button size="sm" variant="ghost" icon={<Copy size={15} />} onClick={() => copy(turn.answer)} data-testid="muse-copy">{t('muse.copy')}</Button>}
          {end.retry && <Button size="sm" variant="secondary" icon={<RotateCcw size={15} />} disabled={busy.value} onClick={() => retry(turn.key)} data-testid="muse-retry">{t('muse.retry')}</Button>}
        </div>
      )}
    </div>
  );
}

/** the turns, newest at the bottom; the newest kept in view while it grows, unless the person scrolled up to read */
export function Thread(p: { who: Reader }) {
  const list = turns.value;
  const end = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(Date.now());
  const working = busy.value;
  // the status line's clock (« Je cherche encore… » after 8 s), only while a question is on its way
  useEffect(() => {
    if (!working) return;
    const tm = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tm);
  }, [working]);
  const last = list[list.length - 1];
  const grow = `${list.length}:${last?.answer.length ?? 0}:${last?.cards.length ?? 0}:${last?.state ?? ''}`;
  const count = useRef(0);
  useEffect(() => {
    const box = end.current?.parentElement;
    const asked = list.length !== count.current;
    count.current = list.length;
    if (!box || !end.current) return;
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < 160;
    if (asked || near) end.current.scrollIntoView({ block: 'end' });
  }, [grow]);
  return (
    <>
      {list.map((turn) => (
        <div key={turn.key} class="muse-turn" data-testid="muse-turn">
          <Asked turn={turn} />
          {(turn.answer || turn.cards.length > 0 || turn.state !== 'done' || turn.fault || turn.finish !== 'stop')
            && <Answer turn={turn} who={{ ...p.who, now }} now={now} last={turn === last} />}
        </div>
      ))}
      <div ref={end} class="muse-end-mark" />
    </>
  );
}
