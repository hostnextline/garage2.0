/* « Muse a ouvert : … · Revenir à Muse » (contract §3.2, §3.3; errata 14): when Muse opens a screen for the person (its
   `open_screen`, a card's « Modifier ») and its panel folds, this line says so with the way back. It sits in the page's
   OWN flow, among the shell's banners (ShellBanners mounts it), so it never covers a control of the screen it opened, at
   any width; it stays until the person taps « Revenir à Muse » or ✕, or goes to another screen (MuseHost). Owner: E5. */
import { X } from 'lucide-preact';
import { t } from '../../lib/i18n';
import { museBack, setMuseOpen } from '../../services/bubbles';
import { Button, IconButton } from '../../ui';

export function MuseBack() {
  const back = museBack.value;
  if (!back) return null;
  return (
    <div class="muse-back" role="status" data-testid="muse-opened">
      <span class="grow">{back.words ? t('muse.opened', { words: back.words }) : t('muse.folded')}</span>
      <Button size="sm" variant="primary" onClick={() => setMuseOpen(true)} data-testid="muse-reopen">{t('muse.backToMuse')}</Button>
      <IconButton icon={<X size={18} />} label={t('muse.hideBanner')} onClick={() => { museBack.value = null; }} />
    </div>
  );
}
