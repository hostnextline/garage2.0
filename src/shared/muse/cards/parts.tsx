/* The pieces every card of Muse shares (contract §3.4): its frame, its state line, the tainted line, the server's
   « before → after » lines and warnings, the row of buttons. The words are the app's (museCards) except the lines and
   warnings of an `action` / `setting` card, which the server writes in the person's language. */
import { toChildArray, type ComponentChildren } from 'preact';
import { t, lang } from '../../../lib/i18n';
import { frSpaces } from './words';
import { codeWords } from '../../../lib/errors';
import { Banner } from '../../../ui';
import type { CardLine, CardTaint, CardWarning, ProposalBase } from '../cardTypes';
import { stepsWent, type Local, type Phase } from './state';

/** a card in the thread (`muse-cv`: the card's own view; the thread's wrapper is the panel's `muse-card`): a panel;
    `data-pop-group` puts a map window that follows the mouse beside the card */
export function CardShell(p: { type: string; id?: string; title?: ComponentChildren; children?: ComponentChildren; 'data-testid'?: string; ended?: boolean }) {
  // a card that no longer waits (ERRATA 72 d): greyed, its state line says why; nothing on it can be confirmed
  return (
    <section class={`muse-cv muse-cv-${p.type}${p.ended ? ' muse-cv-ended' : ''}`} data-testid={p['data-testid'] || 'muse-cv'} data-card={p.type} data-id={p.id}
      data-ended={p.ended ? 'true' : undefined} data-pop-group>
      {p.title && <h3 class="muse-cv-title">{typeof p.title === 'string' ? frSpaces(p.title, lang.value) : p.title}</h3>}
      {p.children}
    </section>
  );
}

/** the words of a refusal: the server's, else the words the app has for its code */
export const refusalWords = (r: { code: string; error: string } | null): string => (r ? frSpaces(r.error || codeWords(r.code) || r.code, lang.value) : '');

/** the state line (§3.4): « En attente de ta confirmation » → « J'applique… » → « Fait ✓ » | « Refusé : … » | « Ça a
    changé depuis : … » | « Déjà en cours sur ton autre appareil » | « Annulé » | « Expirée : redemande à Muse » */
export function StateLine(p: { phase: Phase; card: Pick<ProposalBase, 'changed' | 'refused' | 'steps'> & { ended?: ProposalBase['ended'] }; local: Local; words?: string | null }) {
  const { phase, card } = p;
  // a card's own words for its state (a booking ended by an appointment made elsewhere, ERRATA 78) win; null = nothing to
  // say (a booking blocked by a coming appointment does not wait for a confirmation it can never get, ERRATA 87)
  const words = p.words === null ? '' : p.words ? p.words
    : phase === 'waiting' ? t('museCards.state.waiting')
      : phase === 'changed' ? t('museCards.state.changed', { what: card.changed || '' })
        : phase === 'running' ? t('museCards.state.running')
          : phase === 'pending' ? t('museCards.state.pending')
            : phase === 'done' ? t('museCards.state.done')
              : phase === 'refused' ? t('museCards.state.refused', { why: refusalWords(card.refused) })
                : phase === 'cancelled' ? t(card.ended === 'replaced' ? 'museCards.state.replaced' : card.ended === 'booked' ? 'museCards.state.booked' : card.ended === 'sibling' ? 'museCards.state.sibling' : 'museCards.state.cancelled')
                  : phase === 'expired' ? t('museCards.state.expired')
                    : phase === 'continued' ? t('museCards.state.continued')
                      : phase === 'shadow' ? t('museCards.state.shadow') : '';
  const went = phase === 'refused' ? stepsWent(card.steps).map((s) => t(`museCards.steps.${s}`)) : [];
  const tone = phase === 'done' ? 'ok' : phase === 'refused' ? 'bad' : phase === 'changed' ? 'warn' : 'muted';
  return (
    <div class="muse-card-state" data-testid="muse-card-state" data-phase={phase} aria-live="polite">
      {words ? <p class={`muse-state muse-state-${tone}`} style={{ margin: 0 }}>{words}</p> : null}
      {went.length > 0 && <p class="small muted" style={{ margin: 0 }} data-testid="muse-card-went">{t('museCards.state.went', { steps: went.join(', ') })}</p>}
      {p.local.offline && <p class="small" style={{ margin: 0 }} data-testid="muse-card-offline">{t('museCards.state.offline')}</p>}
    </div>
  );
}

/** made after reading words the person did not write (§10.4, §21.2): the sentence and the text quoted */
export function TaintLine(p: { tainted: CardTaint | null }) {
  if (!p.tainted) return null;
  return (
    <div class="muse-card-taint" data-testid="muse-card-taint">
      <p style={{ margin: 0 }}>{t(p.tainted.via === 'chat' ? 'museCards.taint.chat' : 'museCards.taint.read')}</p>
      {p.tainted.quote && <blockquote class="muse-card-quote">{p.tainted.quote}</blockquote>}
    </div>
  );
}

/** the server's « before → after » lines (before null = new, after null = gone) */
export function LineList(p: { lines: CardLine[] }) {
  if (!p.lines.length) return null;
  return (
    <dl class="muse-card-lines" data-testid="muse-card-lines">
      {p.lines.map((x, i) => (
        <div key={i} class="muse-card-line">
          <dt>{frSpaces(x.label, lang.value)}</dt>
          {/* each side whole: a line may break before « → », never inside a date (« → dim. 13 déc. · 15 h » on one line:
              ERRATA 57 b); a long value still wraps inside its own side */}
          <dd>
            {x.before != null && <span class={x.after != null ? 'muse-before' : 'muse-gone'}>{frSpaces(x.before, lang.value)}</span>}
            {x.before != null && x.after != null && ' '}
            {x.after != null && <span class="muse-after-side">{x.before != null && <span class="muse-arrow" aria-hidden="true">→ </span>}<span class="muse-after">{frSpaces(x.after, lang.value)}</span></span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** amber « Denis sera en retard de 25 min »; red a refusal the preview foresees */
export function WarningList(p: { warnings: CardWarning[] }) {
  if (!p.warnings.length) return null;
  return <div class="stack" data-testid="muse-card-warnings">{p.warnings.map((w, i) => <Banner key={i} kind={w.level === 'red' ? 'bad' : 'warn'}>{frSpaces(w.words, lang.value)}</Banner>)}</div>;
}

/** the card's buttons, on one line that wraps */
/** the card's buttons in a row that wraps; `lead`: the first one (« Confirmer ») takes the whole row, the others share the
    row under it (ERRATA 75: the move card's « Annuler » hung alone on a second row) */
export function Actions(p: { children: ComponentChildren; lead?: boolean; fit?: boolean }) {
  if (p.lead) {
    const [first, ...rest] = toChildArray(p.children);
    return (
      <div class="muse-card-actions is-lead" data-testid="muse-card-actions">
        {first}
        {rest.length > 0 && <div class="muse-card-actions-rest">{rest}</div>}
      </div>
    );
  }
  return <div class={`muse-card-actions row-wrap${p.fit ? ' is-fit' : ''}`} data-testid="muse-card-actions">{p.children}</div>;
}
