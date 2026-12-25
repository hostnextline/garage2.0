/* A job as a ticket (a work order with its stub). Stub: the stop number (big) and the block (small; a job booked by arrival
   window: its window, « 14 h–18 h »), in the truck's
   colour. Body: the customer, the car and the work, when (and which truck), the status in words.
   Used by Aujourd'hui, the agenda and the customer's file. */
import type { Job } from '../../data/types';
import { Ticket, StatusPill } from '../../ui';
import { t, lang } from '../../lib/i18n';
import { truckColor, truckLabel, vehicle, vehicleLabel, invoiceOf, activeTrip } from '../../data/select';
import { notedAfter } from '../../domain/jobs/after';
import { enRouteTicket } from '../../domain/jobs/when';
import { jobName, servicesText, shortDayWord, etaWord, clockOf, proposedOf, seen, momentShort, outsideWindow, isWindowJob, blockRange } from './select';
import './jobs.css';

export interface JobTicketProps { job: Job; showDay?: boolean; showTruck?: boolean }

/** when, in a few words: « vers 12 h 15 », « arrivé à 9 h 44 », « fini à 10 h 50 ». A stop on the way (as this phone sees
    it) says the trip's REAL arrival (the server's TomTom / OSRM time) or no time, never the plan's time said as an arrival:
    the same rule as the map legend and the truck card (enRouteTicket; review-trip F1, task point L4 / F10). */
function timeWord(job: Job, l: string): string {
  const j = enRouteTicket(job, job.status, activeTrip(job.id)?.eta_at);
  if ((j.status === 'booked' || j.status === 'en_route') && j.eta_min != null) return etaWord(j.eta_min, l as 'fr' | 'en');
  // « Vraies routes » on, a trip before this stop not measured yet: the plan's time is not said (final-guess G1)
  if (j.status === 'booked' && j.eta_measured === false) return t('jobs.order.etaUnmeasured');
  // written down after its day: the hour of the visit, never the clock of the day it was typed
  if (notedAfter(job)) return job.eta_min != null ? etaWord(job.eta_min, l as 'fr' | 'en') : '';
  if (j.status === 'on_site' && j.arrived_at) return t('jobs.arrivedAt', { time: clockOf(j.arrived_at, l as 'fr' | 'en') });
  if (j.status === 'done' && j.finished_at) return t('jobs.finishedAt', { time: clockOf(j.finished_at, l as 'fr' | 'en') });
  return '';
}

export function JobTicket({ job, showDay, showTruck }: JobTicketProps) {
  const j = seen(job);
  const l = lang.value;
  const off = j.status === 'cancelled' || j.status === 'no_show';
  const car = vehicleLabel(vehicle(j.vehicle_id));
  const work = servicesText(j);
  const inv = invoiceOf(j.id);
  // one quiet flag at most: money to collect, or an answer the customer still owes
  const flag = j.status === 'done' && inv && inv.status === 'issued' ? t('jobs.ticket.toCollect')
    : !off && j.status !== 'done' && proposedOf(j.id).length ? t('jobs.ticket.waitingAnswer') : '';
  // « Hors plage »: the planned arrival is outside the window told to the customer
  const late = outsideWindow(j) ? t('common.window.late') : '';
  // the window told to the customer, in words beside the planned arrival, while the stop is still to come
  const told = isWindowJob(j) && (j.status === 'booked' || j.status === 'en_route') ? blockRange(j, l) : '';
  const bits = [showDay ? shortDayWord(j.day, l) : '', off ? '' : timeWord(j, l), off ? '' : told, showTruck ? (truckLabel(j.truck_id) || t('jobs.ticket.noTruck')) : '', late, flag].filter(Boolean);
  const meta = bits.length ? bits.map((b, i) => (i === 0 ? b.charAt(0).toUpperCase() + b.slice(1) : b)).join(', ') : undefined;
  return (
    <Ticket
      big={j.stop_order != null && !off ? j.stop_order : '—'}
      small={momentShort(j, l)}
      color={j.truck_id ? truckColor(j.truck_id) : null}
      title={jobName(j)}
      sub={[car, work].filter(Boolean).join(', ') || undefined}
      meta={meta}
      status={<StatusPill status={j.status} />}
      off={off}
      href={`#/job/${j.id}`}
      class={`jobs-ticket${flag || late ? ' has-flag' : ''}${late ? ' is-late' : ''}`}
      data-testid="job-ticket"
    />
  );
}
