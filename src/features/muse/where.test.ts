/* ✨ Muse: « where » the person is (contract §5.3.3): ids only, read from the screen's address; never a name or a number. */
import { describe, it, expect } from 'vitest';
import { parseHash } from '../../platform/router';
import { whereOf } from './where';

const ID = '0B3C6A1E-2F4D-4C8A-9E7B-5A6D7C8E9F01', id = ID.toLowerCase();
const at = (hash: string, text: string | null = null) => whereOf(parseHash(hash), text);

describe('where the person is', () => {
  it('the screen and the id it names', () => {
    expect(at(`#/job/${ID}`)).toEqual({ path: `#/job/${ID}`, job_id: id });
    expect(at(`#/customer/${id}`)).toEqual({ path: `#/customer/${id}`, customer_id: id });
    expect(at(`#/vehicle/${id}`)).toEqual({ path: `#/vehicle/${id}`, vehicle_id: id });
    expect(at(`#/invoice/${id}`)).toEqual({ path: `#/invoice/${id}`, invoice_id: id });
    expect(at(`#/hours/${id}`)).toEqual({ path: `#/hours/${id}`, truck_id: id });
  });
  it('the day of the agenda (its address) and of the map (its ?day=); the path never carries the query', () => {
    expect(at('#/agenda/2026-12-15?view=day')).toEqual({ path: '#/agenda/2026-12-15', day: '2026-12-15' });
    expect(at('#/map?day=2026-12-16')).toEqual({ path: '#/map', day: '2026-12-16' });
    expect(at('#/agenda')).toEqual({ path: '#/agenda' });
  });
  it('what is not an id is left out (a demo id, a word); a screen with no id gives its path only', () => {
    expect(at('#/job/j-3')).toEqual({ path: '#/job/j-3' });
    expect(at('#/agenda/demain')).toEqual({ path: '#/agenda/demain' });
    expect(at('#/settings/services')).toEqual({ path: '#/settings/services' });
    expect(at('')).toEqual({ path: '#/' });
  });
  it('the customer’s text in the window beside the panel (its id only)', () => {
    expect(at('#/', ID)).toEqual({ path: '#/', text_id: id });
    expect(at('#/', '5145550100')).toEqual({ path: '#/' });
  });
});
