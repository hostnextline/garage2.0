/* ✨ Muse: « where » the person is when they ask (contract §5.3.3): ids only, never a name, a number or an address. The
   server reads each id again AS the person (one it may not read is dropped) and tells Muse in one line; the screen also
   chooses the first tools offered (a job → « changer », a customer → « client »…). `text_id`: the customer's text in the
   conversation window open beside the panel (computer). Pure: tested in where.test.ts. */
import type { MuseWhere } from '../../shared/muse/events';
import { route, type Route } from '../../platform/router';
import { textInView } from '../../services/bubbles';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** the screen's first part → the id it names */
const IDS: Record<string, 'job_id' | 'customer_id' | 'vehicle_id' | 'invoice_id' | 'truck_id'> = {
  job: 'job_id', customer: 'customer_id', vehicle: 'vehicle_id', invoice: 'invoice_id', hours: 'truck_id'
};

export function whereOf(r: Route, textId: string | null = null): MuseWhere {
  const [head, second] = r.parts;
  const w: MuseWhere = { path: '#' + r.path };
  const key = head ? IDS[head] : undefined;
  if (key && second && UUID.test(second)) w[key] = second.toLowerCase();
  const day = head === 'agenda' ? second : head === 'map' ? r.query.get('day') : null;
  if (day && DAY.test(day)) w.day = day;
  if (textId && UUID.test(textId)) w.text_id = textId.toLowerCase();
  return w;
}

/** where the person is right now */
export function whereNow(): MuseWhere { return whereOf(route.value, textInView.value); }
