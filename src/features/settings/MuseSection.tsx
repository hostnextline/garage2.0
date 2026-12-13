/* Réglages → « Muse » (owner; contract §13, §8.6, §21.2, §21.5): « Muse pour l'équipe », a switch per role, « Budget par
   mois ($ US) », « Dépensé ce mois » (questions, textos, pilote: the function's own count, `{action:'usage'}`),
   « Réfléchir plus », « Muse voit les adresses », « Sans confirmation » (only the notes), « Préparer la réponse quand
   j'ouvre un texto »; the « Pilote automatique » block (E7's PilotSettings, part of this form: one bar, the dot, the
   draft kept) for Hassan's account only (the admin, `settings.muse.admin_staff`, errata 2). The SAME write as every section: the `muse` column of the settings, the
   server's guard keeps what only SQL sets (admin_staff, chat.bot_staff) and stores a first « on » of the pilot as
   « Essai ». A server of before Part 31 has no `muse`: the section says so and writes nothing. */
import { useEffect, useState } from 'preact/hooks';
import { t, lang } from '../../lib/i18n';
import { money } from '../../lib/money';
import { settings } from '../../data/select';
import { access } from '../../data/auth';
import { net } from '../../data/sync';
import type { MuseSettings } from '../../data/types';
import { Panel, Banner, Field, Input, Switch, Check, attempt } from '../../ui';
import { museUsage, isRefusal, type MuseUsageAnswer } from '../../shared/muse/api';
import PilotSettings, { autoOf, autoOk, autoValue, type Auto } from '../../shared/muse/chat/PilotSettings';
import { sameValue } from './draft';
import { saveSection } from './save';
import { useSectionDraft, useSectionAnchor, SaveBar, Section } from './SectionFrame';

/** the defaults of the migration (contract §14.1): what the section shows for a key the server does not hold yet */
export const MUSE_DEFAULTS: MuseSettings = {
  on: false, roles: { office: true, mechanic: true, treasurer: true }, budget_usd: 100, effort: 'medium', addresses: false, skip: [], admin_staff: null,
  chat: { draft_open: true, bot_staff: null, auto: { mode: 'off', shadow_since: null, hours: { from: '08:00', to: '20:00', days: [1, 2, 3, 4, 5, 6] }, wait_s: 60,
    caps: { per_number_day: 3, per_day: 30, bookings_day: 6, booking_per_customer_days: 7 }, budget_usd: 20, book: true, services: null,
    sign: '— Muse, l’assistant de H.I.S. Écrivez HUMAIN pour parler à quelqu’un.' } }
};
/** the kinds « Sans confirmation » may hold (§8.6): a note on a file, a job's notes */
export const SKIPPABLE = ['note', 'job_change'] as const;
/** the budget a person may type, in US dollars */
export const BUDGET = { min: 1, max: 10000 };

/** the form: one field per switch, the budget as typed. « Muse voit les adresses » (`addresses`, §12) is not shown: no
    tool sends an address or a number to Meta yet (phase 2); the key stays as the server holds it (off) */
export interface MuseForm {
  on: boolean; office: boolean; mechanic: boolean; treasurer: boolean; budget: string; think: boolean;
  skip_note: boolean; skip_job: boolean; draft_open: boolean;
  /** « Pilote automatique » (the admin's): part of the form, so leaving the section keeps it and says it is not saved */
  pilot: Auto;
}
const mine = (): MuseSettings => ({ ...MUSE_DEFAULTS, ...(settings.value.muse || {}) });
/** the section's fields as stored now (also what the dot of the list compares the draft with) */
export function museSaved(): MuseForm {
  const m = mine();
  const r = { ...MUSE_DEFAULTS.roles, ...(m.roles || {}) };
  return {
    on: m.on === true, office: r.office !== false, mechanic: r.mechanic !== false, treasurer: r.treasurer !== false, budget: String(m.budget_usd ?? 100),
    think: m.effort === 'high', skip_note: (m.skip || []).includes('note'), skip_job: (m.skip || []).includes('job_change'),
    draft_open: m.chat?.draft_open !== false, pilot: autoOf(m)
  };
}
/** the budget typed, in dollars; null when it is not one */
export function budgetOf(s: string): number | null {
  const n = Number(String(s).replace(',', '.').trim());
  return Number.isFinite(n) && n >= BUDGET.min && n <= BUDGET.max ? Math.round(n * 100) / 100 : null;
}
/** the `muse` column to write: the server's current value with the form's keys put in (the pilot's keys only when they
    were changed here; admin_staff and chat.bot_staff are left as they are: the guard keeps them anyway) */
export function museValue(cur: MuseSettings, f: MuseForm): MuseSettings {
  return {
    ...cur,
    on: f.on,
    roles: { ...cur.roles, office: f.office, mechanic: f.mechanic, treasurer: f.treasurer },
    budget_usd: budgetOf(f.budget) ?? cur.budget_usd,
    effort: f.think ? 'high' : 'medium',
    skip: SKIPPABLE.filter((k) => (k === 'note' ? f.skip_note : f.skip_job)),
    chat: { ...cur.chat, draft_open: f.draft_open, ...(sameValue(f.pilot, autoOf(cur)) ? {} : { auto: autoValue(cur, f.pilot) }) }
  };
}
/** Hassan's account (the admin, §22.1): the only one with the pilot's settings here */
export const isMuseAdmin = (): boolean => !!access.value && settings.value.muse?.admin_staff === access.value.id;

/** « Dépensé ce mois : 12,40 $ sur 100 $ » and what made it; null while asked or offline */
function useUsage(): MuseUsageAnswer | 'none' | null {
  const [u, setU] = useState<MuseUsageAnswer | 'none' | null>(null);
  const online = net.value.online;
  useEffect(() => {
    if (!online) { setU('none'); return; }
    let alive = true;
    museUsage().then((a) => { if (alive) setU(isRefusal(a) ? 'none' : a); }, () => { if (alive) setU('none'); });
    return () => { alive = false; };
  }, [online]);
  return u;
}

const usd = (n: number, l: string) => money(Math.round(n * 100), l);

export function MuseSection() {
  const saved = museSaved();
  const { draft: d, set, dirty, changes, reset } = useSectionDraft<MuseForm>('muse', saved);
  const anchor = useSectionAnchor();
  const usage = useUsage();
  const l = lang.value;
  const here = settings.value.muse !== undefined;
  const bad = budgetOf(d.budget) == null || !autoOk(d.pilot);
  const field = (k: keyof MuseForm) => (v: boolean) => set((x) => ({ ...x, [k]: v }));
  const save = async () => {
    if (bad) return;
    if (await attempt(() => saveSection('muse', museValue(mine(), { ...saved, ...changes })), { ok: t('settings.saved') })) reset();
  };
  if (!here) return <Section testid="settings-muse"><Banner kind="info" data-testid="muse-settings-missing">{t('settings.muse.missing')}</Banner></Section>;
  const used = usage && usage !== 'none' ? usage : null;
  const pct = used && used.budget_usd > 0 ? Math.round((used.spent_usd / used.budget_usd) * 100) : 0;
  return (
    <Section testid="settings-muse" bar={<SaveBar dirty={dirty && !bad} onSave={save} onReset={reset} />}>
      <p class="muted" style={{ margin: 0 }} data-tour={anchor}>{t('settings.muse.lead')}</p>
      <Panel title={t('settings.muse.team')}>
        <div class="stack">
          <Switch checked={d.on} onChange={field('on')} label={t('settings.muse.on')} hint={t('settings.muse.onHint')} data-testid="muse-set-on" />
          <Switch checked={d.office} onChange={field('office')} disabled={!d.on} label={t('settings.muse.roles.office')} data-testid="muse-set-office" />
          <Switch checked={d.mechanic} onChange={field('mechanic')} disabled={!d.on} label={t('settings.muse.roles.mechanic')} data-testid="muse-set-mechanic" />
          <Switch checked={d.treasurer} onChange={field('treasurer')} disabled={!d.on} label={t('settings.muse.roles.treasurer')} data-testid="muse-set-treasurer" />
        </div>
      </Panel>
      <Panel title={t('settings.muse.money')} help={t('settings.muse.moneyHelp')}>
        <div class="stack">
          <Field label={t('settings.muse.budget')} error={bad ? t('settings.muse.budgetBad', { min: BUDGET.min, max: BUDGET.max }) : null}>
            <Input value={d.budget} onValue={(v) => set((x) => ({ ...x, budget: v }))} inputMode="decimal" invalid={bad} data-testid="muse-set-budget" />
          </Field>
          <div class="small" data-testid="muse-set-spent">
            {usage == null ? <span class="muted">{t('common.loading')}</span>
              : usage === 'none' ? <span class="muted">{t('settings.muse.spentNone')}</span>
                : (
                  <>
                    <p style={{ margin: 0 }}><b>{t('settings.muse.spent', { spent: usd(usage.spent_usd, l), budget: usd(usage.budget_usd, l) })}</b></p>
                    <p class="muted" style={{ margin: 0 }}>{t('settings.muse.spentParts', {
                      questions: usd(Math.max(0, usage.spent_usd - (usage.drafts_usd ?? 0) - (usage.pilot_usd ?? 0)), l), drafts: usd(usage.drafts_usd ?? 0, l), pilot: usd(usage.pilot_usd ?? 0, l)
                    })}</p>
                  </>
                )}
          </div>
          {used && pct >= 80 && <Banner kind="warn" data-testid="muse-set-warn">{t(pct >= 100 ? 'settings.muse.reached' : 'settings.muse.near', { pct })}</Banner>}
        </div>
      </Panel>
      <Panel title={t('settings.muse.how')}>
        <div class="stack">
          <Switch checked={d.think} onChange={field('think')} label={t('settings.muse.think')} hint={t('settings.muse.thinkHint')} data-testid="muse-set-think" />
          <Field label={t('settings.muse.skip')} help={t('settings.muse.skipHelp')} group>
            <Check checked={d.skip_note} onChange={field('skip_note')} label={t('settings.muse.skipNote')} data-testid="muse-set-skip-note" />
            <Check checked={d.skip_job} onChange={field('skip_job')} label={t('settings.muse.skipJob')} data-testid="muse-set-skip-job" />
          </Field>
          <Switch checked={d.draft_open} onChange={field('draft_open')} label={t('settings.muse.draftOpen')} hint={t('settings.muse.draftOpenHint')} data-testid="muse-set-draft-open" />
        </div>
      </Panel>
      {isMuseAdmin() && (
        <Panel title={t('settings.muse.pilot')} data-testid="muse-set-pilot">
          <PilotSettings value={d.pilot} onValue={(a) => set((x) => ({ ...x, pilot: a }))} />
        </Panel>
      )}
    </Section>
  );
}
