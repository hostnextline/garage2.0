/* The `moments` card (contract §3.4, §7.5): the planner's places, in words (« Jeu. 17 déc. », « 13 h – 17 h », « Avec le
   camion », « + 12 min de route », « Meilleur » on the first measured one; never a mechanic's name). An area's moments
   carry no minutes: « près de Laval », « l'heure exacte avec l'adresse ». A tap chooses the moment (`pick`: the server
   asks that day again and the booking card takes this card's place, no model round); « Voir sur la carte » shows that
   moment's day. A moment taken meanwhile: « Ce moment n'est plus libre » above that day's other places. At most 4 places
   first, none overlapping another of the same day, « Voir plus » for the rest (ERRATA 57 c); the map of a place does not
   say a second drive time (the line says the planner's: ERRATA 57 a). */
import { useState } from 'preact/hooks';
import { MapPin } from 'lucide-preact';
import { t, lang } from '../../../lib/i18n';
import { Banner, Button, Pill, Sheet } from '../../../ui';
import { RoutePreview } from '../../moment/RoutePreview';
import { RouteListsInline } from '../../moment/RouteListsInline';
import type { CardMoment, MomentsCard as MomentsCardT } from '../cardTypes';
import { isEnded } from './state';
import { CardShell, StateLine, TaintLine } from './parts';
import { previewAsk, mapAccess } from './CardMap';
import { momentWords, distinctMoments, midLine, SEP } from './words';
import type { CardFlow } from './useCard';

export function MomentsCardView(p: { flow: CardFlow }) {
  const f = p.flow;
  const c = f.card as MomentsCardT;
  const l = lang.value;
  const [seeing, setSeeing] = useState<CardMoment | null>(null);
  const [more, setMore] = useState(false);
  const { first, rest } = distinctMoments(c.offers);
  const shown = more ? [...first, ...rest] : first;
  const area = c.area;
  const open = f.phase === 'draft' || f.phase === 'waiting';
  const maps = mapAccess() !== 'none';
  return (
    <CardShell type="moments" id={c.id} ended={isEnded(f.phase)} title={t('museCards.moments.title')}>
      {area && (
        <p class="small muted" style={{ margin: 0 }} data-testid="muse-moments-area">
          <span>{t('museCards.moments.near', { label: area.label })}</span>{' '}<span class="faint">({t('museCards.moments.exactLater')})</span>
        </p>
      )}
      {c.taken && <Banner kind="warn" data-testid="muse-moments-taken">{t('museCards.moments.taken')}</Banner>}
      {c.offers.length === 0 && <p class="small muted" style={{ margin: 0 }}>{t('museCards.moments.none')}</p>}
      <ul class="muse-moments" data-testid="muse-moments">
        {shown.map((m) => {
          const w = momentWords(m, l, !!area);
          return (
            <li key={m.n} class="muse-moment">
              <button type="button" class="muse-moment-pick" disabled={!open || f.local.busy} onClick={() => f.pick(m.n)} data-testid={`muse-moment-${m.n}`}>
                {/* the booking card's moment line, with its « · » (ERRATA 76) */}
                <span class="muse-moment-line">
                  <b class="muse-moment-day">{w.day}</b>{SEP}<span class="muse-moment-hours num">{w.hours}</span>
                  {w.kind && <>{SEP}<span class="muse-moment-kind">{midLine(w.kind)}</span></>}
                  {w.road && <>{SEP}<span class="muse-moment-road" data-testid="muse-moment-road">{w.road}</span></>}
                </span>
                {w.best && <Pill tone="ok">{t('museCards.moments.best')}</Pill>}
              </button>
              {maps && (m.ask || area) && (
                <Button size="sm" variant="ghost" icon={<MapPin size={16} />} onClick={() => setSeeing(m)} data-testid={`muse-moment-map-${m.n}`}>{t('museCards.moments.see')}</Button>
              )}
            </li>
          );
        })}
      </ul>
      {!more && rest.length > 0 && (
        <div class="row">
          <Button size="sm" onClick={() => setMore(true)} data-testid="muse-moments-more">{t('museCards.moments.more', { n: rest.length })}</Button>
        </div>
      )}
      <TaintLine tainted={c.tainted} />
      {(!open || f.local.offline) && <StateLine phase={f.phase} card={{ changed: null, refused: null, steps: [], ended: c.ended ?? null }} local={f.local} />}
      {seeing && !area && seeing.ask && (
        <RoutePreview ask={previewAsk(seeing.ask, t('booking.preview.newLabel'), '')} onClose={() => setSeeing(null)} onPick={open ? () => f.pick(seeing.n) : undefined} noAdds />
      )}
      {seeing && area && (
        <Sheet open onClose={() => setSeeing(null)} title={t('museCards.map.title')} sub={`${momentWords(seeing, l, true).day}, ${momentWords(seeing, l, true).hours}`} data-testid="muse-map-sheet"
          footer={<><Button onClick={() => setSeeing(null)}>{t('common.close')}</Button>{open && <Button variant="primary" onClick={() => { setSeeing(null); void f.pick(seeing.n); }}>{t('booking.preview.pick')}</Button>}</>}>
          <RouteListsInline day={seeing.day} lists={null} pin={{ label: t('museCards.map.area', { label: area.label }), lat: area.lat, lng: area.lng }} height={400} />
        </Sheet>
      )}
    </CardShell>
  );
}
