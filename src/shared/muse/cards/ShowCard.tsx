/* `job` / `customer` / `invoice` cards (contract §3.4, §7.2 `show`): drawn by the app from its OWN copy (the server sends
   only the id): the app's ticket, the address, the full phone, « Appeler », « Itinéraire », « Ouvrir ». A row this
   phone does not hold (another truck's job for a mechanic): « Pas sur ce téléphone. ». */
import { Phone, Navigation } from 'lucide-preact';
import { t, lang } from '../../../lib/i18n';
import { e164, formatPhone } from '../../../lib/text';
import { money } from '../../../lib/money';
import { job as jobRow, customer as customerRow, customerName, invoiceNumber } from '../../../data/select';
import { getRow } from '../../../data/store';
import type { Invoice } from '../../../data/types';
import { may } from '../../../domain/rights';
import { Button, InvoicePill } from '../../../ui';
import { JobTicket } from '../../jobs/JobTicket';
import { directionsUrl, oneLine } from '../../places/address';
import type { ShowCard as ShowCardT } from '../cardTypes';
import { CardShell, Actions } from './parts';

type Place = { address?: string | null; unit?: string | null; postal_code?: string | null; lat?: number | null; lng?: number | null };
/** « Appeler » and « Itinéraire » from the phone's data */
function Reach(p: { phone: string | null | undefined; place: Place; open: string | null }) {
  const tel = e164(p.phone);
  const dir = directionsUrl(p.place);
  return (
    <Actions>
      {tel && <Button size="sm" icon={<Phone size={16} />} href={`tel:${tel}`} data-testid="muse-show-call">{t('museCards.show.call')}</Button>}
      {dir && <Button size="sm" icon={<Navigation size={16} />} href={dir} target="_blank" data-testid="muse-show-route">{t('museCards.show.route')}</Button>}
      {p.open && <Button size="sm" variant="primary" href={p.open} data-testid="muse-show-open">{t('museCards.open')}</Button>}
    </Actions>
  );
}

export function ShowCardView(p: { card: ShowCardT }) {
  const c = p.card;
  const l = lang.value;
  const gone = <CardShell type={c.type}><p class="small muted" style={{ margin: 0 }} data-testid="muse-show-gone">{t('museCards.show.gone')}</p></CardShell>;
  if (c.type === 'job') {
    const j = jobRow(c.id);
    if (!j) return gone;
    const cust = customerRow(j.customer_id);
    const place: Place = j.address ? j : cust || {};
    return (
      <CardShell type="job" id={c.id}>
        <JobTicket job={j} showDay showTruck />
        {oneLine(place) && <p class="small" style={{ margin: 0 }} data-testid="muse-show-address">{oneLine(place)}</p>}
        {cust?.phone && <p class="small num" style={{ margin: 0 }}>{formatPhone(cust.phone)}</p>}
        <Reach phone={cust?.phone} place={place} open={`#/job/${j.id}`} />
      </CardShell>
    );
  }
  if (c.type === 'customer') {
    const cust = customerRow(c.id);
    if (!cust) return gone;
    return (
      <CardShell type="customer" id={c.id} title={customerName(cust)}>
        {oneLine(cust) && <p class="small" style={{ margin: 0 }} data-testid="muse-show-address">{oneLine(cust)}</p>}
        {cust.phone && <p class="small num" style={{ margin: 0 }}>{formatPhone(cust.phone)}</p>}
        <Reach phone={cust.phone} place={cust} open={may.customers() ? `#/customer/${cust.id}` : null} />
      </CardShell>
    );
  }
  const inv = getRow<Invoice>('invoices', c.id);
  if (!inv) return gone;
  return (
    <CardShell type="invoice" id={c.id} title={invoiceNumber(inv)}>
      <p class="row between" style={{ margin: 0 }}>
        <span>{customerName(customerRow(inv.customer_id))}</span>
        <span class="num">{money(inv.total_cents, l)}</span>
      </p>
      <InvoicePill status={inv.status} paidCents={inv.paid_cents} />
      <Actions><Button size="sm" variant="primary" href={`#/invoice/${inv.id}`} data-testid="muse-show-open">{t('museCards.open')}</Button></Actions>
    </CardShell>
  );
}
