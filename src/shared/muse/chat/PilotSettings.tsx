/* Réglages → Muse → « Pilote automatique » (contract §21.5, errata 2), Hassan's account (Réglages → Muse mounts it for the
   admin only): the mode « Éteint » · « Essai » · « En vrai » — the first switch-on is always « Essai » (the server's guard
   stores « on » from « off » as « shadow »), and « En vrai » before 7 days of trial asks « Seulement {n} jours d'essai sur
   7 conseillés. Passer en vrai quand même ? » —, « Seulement de {de} à {à} » and the days, « Attendre {n} s qu'on
   réponde », « Réserver seul » and its services, the signature. Part of the section's own form (Réglages → Muse): its
   changes are the section's draft — the dot in the list, the one « Enregistrer » bar, kept while the app is open —
   and saved with the section's write (review-app F6: its own button lost them silently when the person left). In
   src/shared (rank 9) so that Réglages (features/settings) may mount it (errata 2 named src/features/muse/pilot: the
   layers refuse a feature importing another). Owner: E7. */
import { t, lang } from '../../../lib/i18n';
import { clock } from '../../../lib/dates';
import { settings, activeServices } from '../../../data/select';
import type { MuseSettings } from '../../../data/types';
import { Check, Chips, Field, Input, Seg, Switch, Textarea, ask } from '../../../ui';
import { trialDays } from './api';

export type Auto = MuseSettings['chat']['auto'];
type Mode = Auto['mode'];
const DEFAULTS: Auto = {
  mode: 'off', shadow_since: null, hours: { from: '08:00', to: '20:00', days: [1, 2, 3, 4, 5, 6] }, wait_s: 60,
  caps: { per_number_day: 3, per_day: 30, bookings_day: 6, booking_per_customer_days: 7 }, budget_usd: 20, book: true, services: null,
  sign: "— Muse, l'assistant de H.I.S. Écrivez HUMAIN pour parler à quelqu'un."
};
/** a week from Sunday (0) to Saturday (6), in the person's language */
const DAY_NAMES = (l: string) => [0, 1, 2, 3, 4, 5, 6].map((d) => new Intl.DateTimeFormat(l === 'en' ? 'en-CA' : 'fr-CA', { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 11, 13 + d, 12))));
/** the days a trial is advised (« une semaine ») */
export const TRIAL_DAYS = 7;

/** the settings as stored, with every key (an old row may miss some) */
export function autoOf(m: MuseSettings | undefined): Auto {
  const a = (m?.chat?.auto ?? {}) as Partial<Auto>;
  return { ...DEFAULTS, ...a, hours: { ...DEFAULTS.hours, ...(a.hours ?? {}) }, caps: { ...DEFAULTS.caps, ...(a.caps ?? {}) } };
}
/** « 08:00 » in the app's words (« 8 h »); a time not typed in full stays as it is */
const hourWords = (hhmm: string, l: string): string => { const m = /^(\d{2}):(\d{2})$/.exec(hhmm); return m ? clock(Number(m[1]) * 60 + Number(m[2]), l) : hhmm; };

/** the pilot's settings as they are written: the stored ones with the form's on top, an empty signature = the default */
export function autoValue(cur: MuseSettings | undefined, a: Auto): Auto {
  return { ...autoOf(cur), ...a, sign: a.sign.trim() || DEFAULTS.sign };
}
/** can be saved: the end after the start, at least one day, a wait of 0 to 60 s */
export function autoOk(a: Auto): boolean {
  return /^\d{2}:\d{2}$/.test(a.hours.from) && /^\d{2}:\d{2}$/.test(a.hours.to) && a.hours.from < a.hours.to && a.hours.days.length > 0
    && Number.isInteger(a.wait_s) && a.wait_s >= 0 && a.wait_s <= 60;
}

/** `value`: the section's draft of the pilot; `onValue`: a change (the section keeps it until its « Enregistrer ») */
export default function PilotSettings(p: { value: Auto; onValue: (a: Auto) => void }) {
  const saved = autoOf(settings.value.muse);
  const a = p.value;
  const set = (patch: Partial<Auto>) => p.onValue({ ...a, ...patch });
  const days = DAY_NAMES(lang.value);

  /** « En vrai » before a week of trial asks first; from « Éteint » it is a trial first (as the server keeps it) */
  const pick = async (m: Mode) => {
    if (m !== 'on') { set({ mode: m }); return; }
    if (saved.mode === 'off') { set({ mode: 'shadow' }); return; }
    const n = trialDays(saved.shadow_since);
    if (saved.mode === 'shadow' && n < TRIAL_DAYS && !(await ask({ title: t('museChat.settings.early', { n }), ok: t('museChat.settings.earlyOk') }))) return;
    set({ mode: 'on' });
  };
  const fixed = activeServices.value.filter((s) => s.price_cents != null);
  return (
    <div class="muse-pilot-settings" data-testid="muse-pilot-settings">
      <p class="small muted">{t('museChat.settings.help')}</p>
      <Field label={t('museChat.settings.mode')} group hint={t(`museChat.settings.modeHelp.${a.mode}`)}>
        <Seg<Mode> value={a.mode} onValue={(m) => void pick(m)} data-testid="muse-pilot-mode"
          options={(['off', 'shadow', 'on'] as Mode[]).map((m) => ({ value: m, label: t(`museChat.settings.modes.${m}`) }))} />
      </Field>
      {saved.mode === 'shadow' && <p class="small" data-testid="muse-pilot-trial-days">{t('museChat.settings.trialDays', { n: trialDays(saved.shadow_since) })}</p>}
      <Field label={t('museChat.settings.hours', { from: hourWords(a.hours.from, lang.value), to: hourWords(a.hours.to, lang.value) })} group error={autoOk(a) ? null : t('museChat.settings.bad')}>
        <div class="row-wrap">
          <label class="small">{t('museChat.settings.from')} <input class="input" type="time" step={900} value={a.hours.from} data-testid="muse-pilot-from"
            onInput={(e) => set({ hours: { ...a.hours, from: (e.currentTarget as HTMLInputElement).value } })} /></label>
          <label class="small">{t('museChat.settings.to')} <input class="input" type="time" step={900} value={a.hours.to} data-testid="muse-pilot-to"
            onInput={(e) => set({ hours: { ...a.hours, to: (e.currentTarget as HTMLInputElement).value } })} /></label>
        </div>
      </Field>
      <Field label={t('museChat.settings.days')} group>
        <Chips<string> multiple value={a.hours.days.map(String)} data-testid="muse-pilot-days"
          onValue={(v) => set({ hours: { ...a.hours, days: v.map(Number).sort() } })}
          options={[1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: String(d), label: days[d] }))} />
      </Field>
      <Field label={t('museChat.settings.wait', { n: a.wait_s })}>
        <Input type="number" min={0} max={60} value={String(a.wait_s)} aria-label={t('museChat.settings.waitLabel')} data-testid="muse-pilot-wait"
          onValue={(v) => set({ wait_s: Math.max(0, Math.min(60, Math.round(Number(v) || 0))) })} />
      </Field>
      <Switch checked={a.book} onChange={(v) => set({ book: v })} label={t('museChat.settings.book')} hint={t('museChat.settings.bookHelp')} data-testid="muse-pilot-book" />
      {a.book && (
        <Field label={t('museChat.settings.services')} group>
          <Check checked={a.services == null} onChange={(v) => set({ services: v ? null : fixed.map((s) => s.id) })} label={t('museChat.settings.servicesAll')} data-testid="muse-pilot-services-all" />
          {a.services != null && (
            <Chips<string> multiple value={a.services} onValue={(v) => set({ services: v })} data-testid="muse-pilot-services"
              options={fixed.map((s) => ({ value: s.id, label: (lang.value === 'en' && s.name_en) || s.name_fr }))} />
          )}
        </Field>
      )}
      <Field label={t('museChat.settings.sign')}>
        <Textarea value={a.sign} onValue={(v) => set({ sign: v.slice(0, 200) })} rows={2} maxLength={200} data-testid="muse-pilot-sign" />
      </Field>
    </div>
  );
}
