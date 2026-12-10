/* « Pilote automatique » (contract §21.5, errata 11), in « Questions de l'équipe » (TeamLog, the owners): what the pilot
   did with every customer text, newest first — the time, the customer (a tap opens his conversation), his words (as
   GoHighLevel has them), the outcome in words (all 16), the exact words sent or that would have been, the job it booked.
   At the top: the mode (« En essai depuis {n} jours »), « Arrêter le pilote » while it is on (the settings' own write,
   an owner's), the STOP cards waiting for this owner; « Essai seulement » keeps the trial's runs. 100 at a time; without
   signal the list says so. Owner: E7. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { t, tMaybe, lang } from '../../../lib/i18n';
import { stamp } from '../../../lib/dates';
import { errorMessage } from '../../../lib/errors';
import { settings } from '../../../data/select';
import { saveSettings } from '../../../data/api';
import type { MuseSettings } from '../../../data/types';
import { Banner, Button, Check, Pill, Skeleton, attempt, type Tone } from '../../../ui';
import { MuseCard } from '../../../shared/muse/cards/MuseCard';
import { pilotRuns, trialDays, type PilotList, type PilotRun } from '../../../shared/muse/chat/api';

/** the words of a reason (`lint:url,amount` = the lint's flags; a code it does not know: the server's problem) */
export function whyWords(reason: string | null): string {
  const code = String(reason ?? '').split(':')[0];
  return (/^[a-z_]+$/.test(code) ? tMaybe(`museChat.why.${code}`) : undefined) ?? t('museChat.why.other');
}
/** the outcome's chip (§21.5): its words and its tone */
export function outcomeOf(r: Pick<PilotRun, 'outcome' | 'reason' | 'running'>): { words: string; tone: Tone } {
  if (r.running || !r.outcome) return { words: t('museChat.log.running'), tone: 'muted' };
  switch (r.outcome) {
    case 'replied': case 'booked': return { words: t(`museChat.outcome.${r.outcome}`), tone: 'ok' };
    case 'shadow': return { words: t(r.reason === 'book' ? 'museChat.outcome.shadowBook' : 'museChat.outcome.shadow'), tone: 'muted' };
    case 'handoff': return { words: t('museChat.outcome.handoff', { why: whyWords(r.reason) }), tone: 'warn' };
    case 'second_read': return { words: t('museChat.outcome.second_read', { why: whyWords(r.reason) }), tone: 'warn' };
    case 'error': return { words: t('museChat.outcome.error', { why: whyWords(r.reason) }), tone: 'bad' };
    case 'bot_off': return { words: t('museChat.outcome.bot_off'), tone: 'bad' };
    default: return { words: t(`museChat.outcome.${r.outcome}`), tone: 'muted' };
  }
}
/** what « the words » of a run are: sent, would have been, or kept (nothing went) */
const sentLabel = (r: PilotRun) => t(r.outcome === 'replied' || r.outcome === 'booked' ? 'museChat.log.sent' : r.outcome === 'shadow' ? 'museChat.log.would' : 'museChat.log.kept');

export default function PilotLog() {
  const [list, setList] = useState<PilotList | null>(null);
  const [runs, setRuns] = useState<PilotRun[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [trial, setTrial] = useState(false);
  const turn = useRef(0);
  async function load(reset: boolean) {
    const mine = ++turn.current;
    const before = !reset && runs?.length ? runs[runs.length - 1].at : undefined;
    try {
      const r = await pilotRuns(before);
      if (mine !== turn.current) return;
      if (!r.ok) { setErr(errorMessage({ ...r, at: 'muse' })); if (reset) setRuns([]); return; }
      setErr(null);
      setList(r);
      setRuns(reset ? r.runs : [...(runs ?? []), ...r.runs]);
    } catch (e) {
      if (mine === turn.current) { setErr(errorMessage(e)); if (reset) setRuns([]); }
    }
  }
  useEffect(() => { void load(true); return () => { turn.current++; }; }, []);
  /** « Arrêter le pilote »: the mode « Éteint », the same write as Réglages → Muse */
  const stop = () => attempt(async () => {
    const m = settings.value.muse as MuseSettings;
    await saveSettings('muse', { ...m, chat: { ...m.chat, auto: { ...m.chat.auto, mode: 'off' } } });
    setList((l) => (l ? { ...l, mode: 'off' } : l));
  }, { ok: t('museChat.log.stopped') });

  const shown = (runs ?? []).filter((r) => !trial || r.outcome === 'shadow');
  const mode = list?.mode ?? 'off';
  return (
    <div class="muse-pilot" data-testid="muse-pilot">
      {list && (
        <div class="muse-pilot-mode row-wrap">
          <span class="grow" data-testid="muse-pilot-mode">{t(`museChat.log.mode.${mode}`, { n: trialDays(list.shadow_since) })}</span>
          {mode !== 'off' && <Button size="sm" variant="danger" onClick={stop} data-testid="muse-pilot-stop">{t('museChat.log.stop')}</Button>}
        </div>
      )}
      {list && list.stops.length > 0 && (
        <section class="muse-pilot-stops" aria-label={t('museChat.log.stops')}>
          {list.stops.map((c) => <MuseCard key={c.id} card={c} />)}
        </section>
      )}
      <Check checked={trial} onChange={setTrial} label={t('museChat.log.onlyTrial')} data-testid="muse-pilot-trial" />
      {err && <Banner kind="bad" action={<Button size="sm" variant="ghost" onClick={() => load(true)}>{t('museChat.retry')}</Button>}>{err}</Banner>}
      {runs == null && <Skeleton h={44} lines={4} />}
      {runs && !shown.length && !err && <p class="muted" data-testid="muse-pilot-empty">{t('museChat.log.empty')}</p>}
      {shown.length > 0 && (
        <ul class="muse-pilot-list" data-testid="muse-pilot-list">
          {shown.map((r) => {
            const o = outcomeOf(r);
            return (
              <li key={r.id} class="muse-pilot-run" data-testid="muse-pilot-run" data-outcome={r.outcome ?? ''}>
                <div class="row-wrap">
                  <span class="small muted">{stamp(r.at, lang.value)}</span>
                  {r.customer_id ? <a href={`#/customer/${r.customer_id}?do=text`} title={t('museChat.log.customer')}>{r.name || t('museChat.log.noName')}</a>
                    : <span>{t('museChat.log.noName')}</span>}
                  <Pill tone={o.tone} data-testid="muse-pilot-outcome">{o.words}</Pill>
                  {r.job_id && <a class="small" href={`#/job/${r.job_id}`}>{t('museChat.log.job')}</a>}
                </div>
                <p class="small muse-pilot-words"><span class="muted">{t('museChat.log.said')}</span> {r.words}</p>
                {r.sent && <p class="small muse-pilot-words" data-testid="muse-pilot-sent"><span class="muted">{sentLabel(r)}</span> {r.sent}</p>}
              </li>
            );
          })}
        </ul>
      )}
      {list?.more && !trial && <Button size="sm" variant="ghost" onClick={() => load(false)}>{t('museChat.log.more')}</Button>}
    </div>
  );
}
