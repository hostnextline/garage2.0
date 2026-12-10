/* ✨ Muse, the owners only: « Questions de l'équipe » (contract §9, §21.5, §22.4). Three tabs: « Questions » (every
   question asked to Muse, newest first, with its answer: a tap reads it all), « Actions » (every proposal and what became
   of it: confirmed, refused, cancelled…), « Pilote automatique » (E7's PilotLog). Read through the function (the tables
   have no access from the app), 100 at a time; the admin's own private rows (his change requests, settings and health
   questions) never reach another owner: the server leaves them out. Without signal the list says so; choosing another
   person quickly never shows the last one's rows. */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { MuseActionRow, MuseActor, MuseLogRow } from '../../shared/muse/events';
import type { Card } from '../../shared/muse/cardTypes';
import { staffList, staffName } from '../../data/select';
import { errorMessage } from '../../lib/errors';
import { stamp } from '../../lib/dates';
import { t, lang } from '../../lib/i18n';
import { Button, Banner, ErrorBoundary, Skeleton, Tabs, Pill } from '../../ui';
import { Plain } from './markdown';
import PilotLog from './pilot/PilotLog';
import { io } from './session';

/** a row of `{action:'log'}` (the server's type, events.ts): `error` = our code, never Meta's words */
export type LogQuestion = MuseLogRow;
/** a row of `{action:'actions'}`: its card drawn again from the row (null: a kind no longer known) */
export type LogAction = MuseActionRow<Card>;
/** the card's own title (the server's words) when its type has one */
export const titleOf = (c: Card | null): string | null => (c && 'title' in c && typeof c.title === 'string' ? c.title : null);
export const PAGE = 100;
type Tab = 'questions' | 'actions' | 'pilot';
type Page<R> = { ok: true; rows: R[] } | { ok: false; error: string };

/** one page of a list (`log` or `actions`), for one person or everyone, before a time */
export async function readPage<R>(action: 'log' | 'actions', who: string, before?: string): Promise<Page<R>> {
  try {
    const r = await io.call<{ questions?: R[]; actions?: R[] }>({ action, ...(who ? { staff_id: who } : {}), ...(before ? { before } : {}) }, 20000);
    if (!r.ok) return { ok: false, error: r.code ? errorMessage({ code: r.code, error: r.error, at: 'muse' }) : r.error || t('errors.server') };
    return { ok: true, rows: (action === 'log' ? r.questions : r.actions) || [] };
  } catch (e) { return { ok: false, error: errorMessage(e) }; }
}

/** a list read page by page; a newer read (another person chosen) wins over an older one still on its way */
function useList<R extends { id: string; at: string }>(action: 'log' | 'actions', who: string, read: typeof readPage) {
  const [rows, setRows] = useState<R[] | null>(null);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const turn = useRef(0);
  async function load(reset: boolean) {
    const mine = ++turn.current;
    const before = !reset && rows?.length ? rows[rows.length - 1].at : undefined;
    const r = await read<R>(action, who, before);
    if (mine !== turn.current) return;
    if (!r.ok) { setErr(r.error); if (reset) setRows([]); return; }
    setErr(null);
    setMore(r.rows.length >= PAGE);
    setRows(reset ? r.rows : [...(rows || []), ...r.rows]);
  }
  useEffect(() => { setRows(null); void load(true); return () => { turn.current++; }; }, [who]);
  return { rows, more, err, load };
}

function Who(p: { id: string; name: string; at: string; actor: MuseActor }) {
  return (
    <span class="faint small">
      {p.name || staffName(p.id) || '?'} · {stamp(p.at, lang.value)}{p.actor !== 'person' && <> · {t(`muse.actor.${p.actor}`)}</>}
    </span>
  );
}

function Questions(p: { who: string; read: typeof readPage }) {
  const { rows, more, err, load } = useList<LogQuestion>('log', p.who, p.read);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      {err && <Banner kind="bad" action={<Button size="sm" variant="ghost" onClick={() => load(true)}>{t('muse.retry')}</Button>}>{err}</Banner>}
      {rows === null && <Skeleton h={18} lines={4} />}
      {rows && !rows.length && !err && <p class="muted small">{t('muse.log.empty')}</p>}
      {rows?.map((q) => (
        <button key={q.id} type="button" class="muse-log-row" onClick={() => setOpen(open === q.id ? null : q.id)} aria-expanded={open === q.id} data-testid="muse-log-row">
          <Who id={q.staff_id} name={q.staff_name} at={q.at} actor={q.actor} />
          <b class="muse-log-q">{q.question}{q.photos > 0 && <span class="faint"> · {t('muse.photos', { n: q.photos })}</span>}</b>
          {q.answer ? <span class={`small muse-log-a${open === q.id ? ' is-open' : ''}`}><Plain text={q.answer} /></span> : null}
          {(q.error || (q.finish && q.finish !== 'stop')) && (
            <span class="small faint">{q.error ? errorMessage({ code: q.error, error: '', at: 'muse' }) : t(`muse.finish.${q.finish}`)}</span>
          )}
        </button>
      ))}
      {more && <Button size="sm" variant="ghost" onClick={() => load(false)}>{t('muse.log.more')}</Button>}
    </>
  );
}

const TONE: Readonly<Record<string, 'ok' | 'warn' | 'bad' | 'muted'>> = {
  done: 'ok', proposed: 'warn', draft: 'warn', running: 'warn', refused: 'bad', cancelled: 'muted', expired: 'muted', shadow: 'muted'
};
function Actions(p: { who: string; read: typeof readPage }) {
  const { rows, more, err, load } = useList<LogAction>('actions', p.who, p.read);
  return (
    <>
      {err && <Banner kind="bad" action={<Button size="sm" variant="ghost" onClick={() => load(true)}>{t('muse.retry')}</Button>}>{err}</Banner>}
      {rows === null && <Skeleton h={18} lines={4} />}
      {rows && !rows.length && !err && <p class="muted small">{t('muse.log.noActions')}</p>}
      {rows?.map((a) => (
        <div key={a.id} class="muse-log-row" data-testid="muse-action-row">
          <Who id={a.staff_id} name={a.staff_name} at={a.at} actor={a.actor} />
          <span class="muse-log-kind">
            <b>{t(`muse.kind.${a.kind}`)}</b>
            <Pill tone={TONE[a.status] ?? 'muted'}>{t(`muse.status.${a.status}`)}</Pill>
          </span>
          {titleOf(a.card) && <span class="small">{titleOf(a.card)}</span>}
          {a.tainted && <span class="small faint">{t('muse.log.tainted')}</span>}
          {a.error && <span class="small faint">{errorMessage({ code: a.error, error: '', at: 'muse' })}</span>}
        </div>
      ))}
      {more && <Button size="sm" variant="ghost" onClick={() => load(false)}>{t('muse.log.more')}</Button>}
    </>
  );
}

export function TeamLog(p: { read?: typeof readPage }) {
  const read = p.read || readPage;
  const [tab, setTab] = useState<Tab>('questions');
  const [who, setWho] = useState('');
  return (
    <div class="stack muse-log" data-testid="muse-team">
      <p class="muted small" style={{ margin: 0 }}>{t('muse.log.lead')}</p>
      <Tabs value={tab} onValue={setTab} label={t('muse.team')}
        tabs={[{ value: 'questions', label: t('muse.log.questions') }, { value: 'actions', label: t('muse.log.actions') }, { value: 'pilot', label: t('muse.log.pilot') }]} />
      {tab !== 'pilot' && (
        <select class="select" value={who} onChange={(e) => setWho((e.target as HTMLSelectElement).value)} aria-label={t('muse.log.who')} data-testid="muse-team-who">
          <option value="">{t('muse.log.everyone')}</option>
          {staffList.value.map((s) => <option key={s.id} value={s.id}>{s.short_name || s.full_name}</option>)}
        </select>
      )}
      {tab === 'questions' && <Questions key={`q${who}`} who={who} read={read} />}
      {tab === 'actions' && <Actions key={`a${who}`} who={who} read={read} />}
      {tab === 'pilot' && (
        <ErrorBoundary name="muse:pilot" fallback={() => <p class="small muted" data-testid="muse-part-broken">{t('muse.partBroken')}</p>}>
          <PilotLog />
        </ErrorBoundary>
      )}
    </div>
  );
}
