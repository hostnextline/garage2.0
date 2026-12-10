/* « Adresse du rendez-vous » on a card (contract §7.3, §7.5): the app's own AddressField, prefilled with the address
   WORDS the server found in the person's question or the customer's texts (never sent to Meta). A sure place picked (a
   position) = `revise {place}`, once per place: the server previews again at that very door. The card's main button
   stays off while the field is required and nothing sure is picked (placeMissing). */
import { useRef, useState } from 'preact/hooks';
import { t } from '../../../lib/i18n';
import { AddressField, EMPTY_PLACE, placeFields, type PlaceValue } from '../../places/AddressField';
import type { CardPlace, CardPlaceField } from '../cardTypes';

/** the place picked on the card, as the server takes it; null while it is not a sure place (no position) */
export function cardPlaceOf(v: PlaceValue): CardPlace | null {
  if (v.lat == null || v.lng == null || !v.address.trim()) return null;
  const f = placeFields(v);
  return { address: f.address || v.address.trim(), unit: f.unit, postal_code: f.postal_code, city: f.city, lat: v.lat, lng: v.lng };
}
const keyOf = (p: CardPlace | null) => (p ? `${p.address}|${p.lat}|${p.lng}` : '');
/** the card's place is required and nothing sure is picked yet */
export const placeMissing = (f: CardPlaceField | null): boolean => !!f && f.required && !f.picked;

export function PlaceField(p: { field: CardPlaceField; open: boolean; onPlace: (place: CardPlace) => void }) {
  const picked = p.field.picked;
  const [place, setPlace] = useState<PlaceValue>(() => (picked ? { ...EMPTY_PLACE, ...picked } : { ...EMPTY_PLACE, address: p.field.prefill || '' }));
  const sent = useRef(keyOf(picked));
  const onValue = (v: PlaceValue) => {
    setPlace(v);
    const cp = cardPlaceOf(v);
    if (!cp || keyOf(cp) === sent.current || !p.open) return;
    sent.current = keyOf(cp);
    p.onPlace(cp);
  };
  return (
    <div class="stack" data-testid="muse-place">
      <AddressField label={t('museCards.booking.place')} value={place} onValue={onValue} data-testid="muse-booking-address" />
      {placeMissing(p.field) && <p class="small muted" style={{ margin: 0 }}>{t('museCards.booking.placeNeeded')}</p>}
    </div>
  );
}
