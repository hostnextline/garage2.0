/* The `day_map` card (contract §3.4, §7.2 `show`): that day's routes from the phone's copy (every vehicle's real road),
   « Plein écran » (the app's own DayRoute sheet), « Ouvrir la carte » (the Carte on that day). */
import { useState } from 'preact/hooks';
import { Maximize2 } from 'lucide-preact';
import { t, lang } from '../../../lib/i18n';
import { longDay } from '../../../lib/dates';
import { Button } from '../../../ui';
import { DayRoute } from '../../moment/DayRoute';
import { RouteListsInline } from '../../moment/RouteListsInline';
import type { DayMapCard as DayMapCardT } from '../cardTypes';
import { CardShell, Actions } from './parts';
import { mapAccess } from './CardMap';

export function DayMapCardView(p: { card: DayMapCardT }) {
  const [full, setFull] = useState(false);
  const access = mapAccess();
  const day = longDay(p.card.day, lang.value);
  return (
    <CardShell type="day_map" title={day.charAt(0).toUpperCase() + day.slice(1)}>
      {access === 'none' ? <p class="small muted" style={{ margin: 0 }} data-testid="muse-map-none">{t('museCards.map.noAccess')}</p> : (
        <>
          <RouteListsInline day={p.card.day} lists={null} before height={200} />
          {access === 'own' && <p class="faint small" style={{ margin: 0 }}>{t('museCards.map.ownTruck')}</p>}
          <Actions>
            <Button size="sm" variant="ghost" icon={<Maximize2 size={16} />} onClick={() => setFull(true)} data-testid="muse-map-full">{t('museCards.map.full')}</Button>
            <Button size="sm" href={`#/map?day=${p.card.day}`} data-testid="muse-daymap-open">{t('museCards.dayMap.open')}</Button>
          </Actions>
          {full && <DayRoute day={p.card.day} onClose={() => setFull(false)} />}
        </>
      )}
    </CardShell>
  );
}
