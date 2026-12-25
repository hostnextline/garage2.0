import { describe, expect, it } from 'vitest';
import { addDays, today } from '../../lib/dates';
import { isPastDay, notedAfter } from './after';
import { nextStep } from './steps';
import { jobMenu } from './menu';
import { openDayOf, readAddress } from '../../features/booking/address';
import { choicePayload } from '../moment/logic';
import { choiceWords } from '../moment/choice';

const job = (o: object = {}) => ({ id: 'j', status: 'booked', day: '2026-12-01', created_at: '2026-12-25T10:00:00Z', waiver_signed_at: null, pay_later: false, truck_id: 't', coffre_id: null, ...o }) as never;
const rights = { act: true, invoice: true, payLater: true };
const ctx = { today: '2026-12-25', needVin: true };
const line = [{ id: 'i', status: 'planned' }] as never;

describe('an appointment written down after its day (« Date passée »)', () => {
  it('made on a later day than its own, on the garage\'s clock', () => {
    expect(notedAfter({ day: '2026-12-01', created_at: '2026-12-25T10:00:00Z' })).toBe(true);
    // 23 h 30 in Montréal on the 1st is the 2nd in UTC: the same day here
    expect(notedAfter({ day: '2026-12-01', created_at: '2026-12-02T04:30:00Z' })).toBe(false);
    expect(notedAfter({ day: '2026-12-30', created_at: '2026-12-25T10:00:00Z' })).toBe(false);
    expect(notedAfter({ day: '2026-12-01' })).toBe(false);
  });
  it('a past day: yesterday yes, today no, a year half typed no', () => {
    const t = today();
    expect(isPastDay(addDays(t, -1))).toBe(true);
    expect(isPastDay(addDays(t, -800))).toBe(true);
    expect(isPastDay(t)).toBe(false);
    expect(isPastDay('0002-12-22')).toBe(false);
    expect(isPastDay('')).toBe(false);
  });
  it('its steps: noted, then the invoice; no « Je pars », no VIN nor signature asked', () => {
    expect(nextStep(job(), line, null, rights, ctx).kind).toBe('note');
    expect(nextStep(job({ status: 'en_route' }), line, null, rights, ctx).kind).toBe('note');
    expect(nextStep(job({ status: 'on_site' }), line, null, rights, ctx).kind).toBe('invoice');
    expect(nextStep(job(), line, null, { ...rights, act: false }, ctx).kind).toBe('none');
  });
  it('an ordinary appointment forgotten since yesterday keeps its steps', () => {
    const usual = { created_at: '2026-11-20T10:00:00Z' };
    expect(nextStep(job(usual), line, null, rights, ctx).kind).toBe('leave');
    expect(nextStep(job({ ...usual, status: 'on_site' }), line, null, rights, ctx).kind).toBe('vin');
    expect(nextStep(job({ ...usual, status: 'on_site' }), line, null, rights, { ...ctx, needVin: false }).kind).toBe('waiver');
  });
  it('its menu: no text to send again, still moved, cancelled or marked absent', () => {
    const r = { text: true, act: true, order: true, move: true, backFromDone: true, reopen: true };
    const c = { edit: true, link: false, truck: false, coffre: false, invoiceDone: false, invoicePaid: false, arrivalText: true };
    expect(jobMenu(job(), r, c)).toEqual(['edit', 'move', 'noshow', 'cancel']);
    expect(jobMenu(job({ created_at: '2026-11-20T10:00:00Z' }), r, c)).toContain('resend');
  });
  it('sent with its minute, said with its hour; the agenda\'s past day opens in both modes', () => {
    const d = addDays(today(), -30);
    expect(choicePayload({ day: d, block: 'day', at: 570 })).toEqual({ day: d, block: 'day', at: 570 });
    expect(choiceWords({ day: d, block: 'day', at: 570 }, 'fr')).toMatch(/, à 9 h 30$/);
    const a = readAddress(new URLSearchParams({ day: d, block: 'day' }));
    expect(openDayOf(a, true)).toBe(d);
    expect(openDayOf(a, false)).toBe(d);
  });
});
