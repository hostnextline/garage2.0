/* The real map of a card (contract §3.3, §8.3): the day with the new stop (RouteInline: every vehicle's road, the new
   stop in black, nothing between two stops before a real road comes), or an area's point (the day's routes and a pin
   « Laval (environ) », no « + N min »). A phone: the card's width × about 200 px + « Plein écran » (the app's own
   RoutePreview sheet). A computer: the same, and the mouse resting on it opens RouteHover (640 × 460) beside the card.
   No « Carte » right: no map (« Carte : pas d'accès »); a mechanic's phone holds only his truck's stops: said. */
import { useState } from 'preact/hooks';
import { Maximize2 } from 'lucide-preact';
import { t } from '../../../lib/i18n';
import { can, hasRole, isOwner } from '../../../data/auth';
import { Button, Sheet } from '../../../ui';
import { RouteInline, RouteHover, RoutePreview, type PreviewAsk } from '../../moment/RoutePreview';
import { RouteListsInline } from '../../moment/RouteListsInline';
import { useHover, useFinePointer, HOVER_MS } from '../../moment/hooks';
import type { CardArea, CardAsk } from '../cardTypes';

/** the server's ask, with the stop's name and address from the phone's copy (§8.3) */
export function previewAsk(a: CardAsk, name: string, address: string, label?: string, asOf?: string | null): PreviewAsk {
  return { day: a.day, block: a.block, truckId: a.truckId, lat: a.lat, lng: a.lng, name, address, when: a.when,
    eta: a.eta ?? null, exact: !!a.exact, exclude: a.exclude ?? null, row: a.row ?? null, ...(label ? { label } : {}), ...(asOf ? { asOf } : {}) };
}

/** may this person see a card's map, and is it only his truck's */
export function mapAccess(): 'none' | 'own' | 'all' {
  if (!can('map')) return 'none';
  return hasRole('mechanic') && !isOwner() && !hasRole('office') ? 'own' : 'all';
}

/** `day`: the day of an area's moment (its map is that day's routes with the area's pin) */
/** `label`: the stop's own words on the map (a move: the customer), else « Nouveau rendez-vous » */
/** `noAdds`: the card says the planner's drive itself (a booking: « + 26 min de route »): the map does not say another
    figure that could disagree (ERRATA 57 a) */
/** `asOf`: a card that no longer waits (ended, or « Fait »): the day as it was when the card was made — its own stop as it
    was proposed, never the day re-planned with an appointment booked after it (ERRATA 102) */
export function CardMap(p: { ask: CardAsk | null; area?: CardArea | null; day?: string | null; name?: string; label?: string; address?: string; height?: number; noAdds?: boolean; asOf?: string | null }) {
  const [full, setFull] = useState(false);
  const fine = useFinePointer();
  const hov = useHover<true>(HOVER_MS, fine && !!p.ask && !p.area);
  const access = mapAccess();
  if (!p.ask && !(p.area && p.day)) return null;
  if (access === 'none') return <p class="small muted" style={{ margin: 0 }} data-testid="muse-map-none">{t('museCards.map.noAccess')}</p>;
  const ask = p.ask ? previewAsk(p.ask, p.name || '', p.address || '', p.label, p.asOf) : null;
  const pin = p.area ? { label: t('museCards.map.area', { label: p.area.label }), lat: p.area.lat, lng: p.area.lng } : null;
  const day = p.ask?.day ?? p.day ?? null;
  return (
    <div class="muse-card-map stack" data-testid="muse-map">
      <div {...hov.props('map', true)}>
        {pin && day ? <RouteListsInline day={day} lists={null} pin={pin} height={p.height ?? 200} />
          : ask ? <RouteInline ask={ask} height={p.height ?? 200} noAdds={p.noAdds} /> : null}
      </div>
      {access === 'own' && <p class="faint small" style={{ margin: 0 }} data-testid="muse-map-own">{t('museCards.map.ownTruck')}</p>}
      <div class="row">
        <Button size="sm" variant="ghost" icon={<Maximize2 size={16} />} onClick={() => setFull(true)} data-testid="muse-map-full">{t('museCards.map.full')}</Button>
      </div>
      {hov.hover && ask && !full && <RouteHover ask={ask} at={hov.hover.at} group={hov.hover.group} noAdds={p.noAdds} />}
      {full && ask && !pin && <RoutePreview ask={ask} onClose={() => setFull(false)} noAdds={p.noAdds} />}
      {full && pin && day && (
        <Sheet open onClose={() => setFull(false)} title={t('museCards.map.title')} sub={p.ask?.when} data-testid="muse-map-sheet"
          footer={<Button onClick={() => setFull(false)}>{t('common.close')}</Button>}>
          <RouteListsInline day={day} lists={null} pin={pin} height={400} />
        </Sheet>
      )}
    </div>
  );
}
