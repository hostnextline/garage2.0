/* « Demandes de changement » (contract §22.4): the admin's change requests, from the Muse panel's ⋯ (E5's MusePanel
   mounts it for the admin only; the server refuses anyone else: `not_admin`). Each request: its title and status (the
   developer sets « En cours », « Faite », « Refusée »), his own words, Muse's summary, the developer's note, and his
   notes, which he edits here (`{action:'request_note', id, notes}`). Owner: E2. */
import { useEffect, useState } from 'preact/hooks';
import { t, lang } from '../../../lib/i18n';
import { dayOf, talkStamp, today } from '../../../lib/dates';
import { SEP } from '../../../shared/muse/cards/words';
import { callFn } from '../../../data/auth';
import { errorMessage } from '../../../lib/errors';
import { Banner, Button, Empty, Field, Panel, Pill, Spinner, Textarea, toast, type Tone } from '../../../ui';
import { screenName } from './screenName';

export type RequestStatus = 'nouvelle' | 'en_cours' | 'faite' | 'refusee';
export interface ChangeRequest {
  id: string; title: string; status: RequestStatus; words: string; summary: string | null; screen: string | null;
  owner_notes: string | null; dev_notes: string | null; created_at: string; updated_at: string; done_at: string | null; shots: number;
}
type Answer<T> = T & { ok: boolean; code?: string; error?: string };

const TONE: Record<RequestStatus, Tone> = { nouvelle: 'booked', en_cours: 'warn', faite: 'ok', refusee: 'muted' };
/** when, as the conversations say it (ERRATA 76): today « Aujourd’hui, 6 h 11 », this year « 3 déc., 14 h 05 », another
    year with it */
const isToday = (iso: string) => dayOf(new Date(iso)) === today();
/** his words and the notes keep their lines */
const KEEP_LINES = { whiteSpace: 'pre-wrap', margin: 0 } as const;

/** one request, his notes editable */
export function RequestItem(p: { r: ChangeRequest; onSaved: (r: ChangeRequest) => void }) {
  const { r } = p;
  const [notes, setNotes] = useState(r.owner_notes ?? '');
  const [busy, setBusy] = useState(false);
  const dirty = notes.trim() !== (r.owner_notes ?? '').trim();
  const save = async () => {
    setBusy(true);
    try {
      const a = await callFn<Answer<{ request?: Omit<ChangeRequest, 'shots'> }>>('muse', { action: 'request_note', id: r.id, notes });
      if (!a.ok || !a.request) { toast(a.error || t('museAdmin.failed'), { kind: 'bad' }); return; }
      p.onSaved({ ...a.request, shots: r.shots });
      toast(t('museAdmin.saved'), { kind: 'ok' });
    } catch (e) { toast(errorMessage(e), { kind: 'bad' }); }
    finally { setBusy(false); }
  };
  const when = (iso: string, key: 'sent' | 'done') => isToday(iso)
    ? t(`museAdmin.${key}Today`, { time: talkStamp(iso, lang.value) }) : t(`museAdmin.${key}`, { date: talkStamp(iso, lang.value) });
  const sub = [
    when(r.created_at, 'sent'),
    r.done_at && when(r.done_at, 'done'),
    screenName(r.screen) && t('museAdmin.screen', { screen: screenName(r.screen) }),
    r.shots > 0 && t('museAdmin.shots', { n: r.shots })
  ].filter(Boolean).join(SEP);
  return (
    <Panel title={r.title} sub={sub} action={<Pill tone={TONE[r.status]} data-testid="muse-request-status">{t(`museAdmin.status.${r.status}`)}</Pill>}
      data-testid={`muse-request-${r.id}`}>
      <div class="stack">
        <details>
          <summary>{t('museAdmin.words')}</summary>
          <p style={KEEP_LINES}>{r.words}</p>
        </details>
        {r.summary && <Field label={t('museAdmin.summary')}><p style={KEEP_LINES}>{r.summary}</p></Field>}
        {r.dev_notes && <Banner kind="info" title={t('museAdmin.devNotes')}><p style={KEEP_LINES}>{r.dev_notes}</p></Banner>}
        <Field label={t('museAdmin.myNotes')} help={t('museAdmin.myNotesHelp')} optional>
          <Textarea value={notes} onValue={setNotes} rows={2} data-testid="muse-request-notes" />
        </Field>
        {dirty && <Button variant="primary" onClick={save} disabled={busy} data-testid="muse-request-save">{t('museAdmin.saveNotes')}</Button>}
      </div>
    </Panel>
  );
}

/** the list, newest first */
export default function Requests() {
  const [list, setList] = useState<ChangeRequest[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const load = async () => {
    setFailed(null);
    try {
      const a = await callFn<Answer<{ requests?: ChangeRequest[] }>>('muse', { action: 'requests' });
      if (!a.ok) { setFailed(a.error || t('museAdmin.failed')); return; }
      setList(a.requests ?? []);
    } catch (e) { setFailed(errorMessage(e)); }
  };
  useEffect(() => { void load(); }, []);

  if (failed) {
    return <Banner kind="bad" title={t('museAdmin.failed')} action={<Button onClick={() => void load()}>{t('museAdmin.retry')}</Button>} data-testid="muse-requests-failed">{failed}</Banner>;
  }
  if (!list) return <Spinner label={t('museAdmin.loading')} />;
  return (
    <section class="stack" data-testid="muse-requests">
      <p class="muted">{t('museAdmin.intro')}</p>
      {list.length === 0
        ? <Empty title={t('museAdmin.empty')} text={t('museAdmin.emptyHow')} />
        : list.map((r) => <RequestItem key={r.id} r={r} onSaved={(n) => setList((l) => (l ?? []).map((x) => (x.id === n.id ? n : x)))} />)}
    </section>
  );
}
