/* ✨ Muse opens a screen (contract §7.2, §15.1): known screens and ids only, the person's rights, never a link out. */
import { describe, it, expect, afterEach } from 'vitest';
import { access } from '../../data/auth';
import type { Access } from '../../data/types';
import { openPath } from './nav';

const who = (roles: string[], rights: string[] = []): Access => ({
  id: 'u1', full_name: 'T', short_name: 'T', email: null, phone: null, roles, owner: roles.includes('owner'), lang: 'fr', prefs: {}, color: null,
  rights: Object.fromEntries(rights.map((r) => [r, true])), trucks: []
} as unknown as Access);
const ID = '0b3c6a1e-2f4d-4c8a-9e7b-5a6d7c8e9f01';
afterEach(() => { access.value = null; });

describe('the screens Muse may open', () => {
  it('the owner: every screen of §7.2, with its ids', () => {
    access.value = who(['owner'], ['agenda', 'book', 'clients', 'invoices', 'money', 'treasury', 'inventory', 'map', 'hours', 'settings']);
    expect(openPath('#/')).toBe('/');
    expect(openPath('#/agenda/2026-12-15?view=day')).toBe('/agenda/2026-12-15?view=day');
    expect(openPath('#/agenda/2026-12-15')).toBe('/agenda/2026-12-15');
    expect(openPath(`#/job/${ID}`)).toBe(`/job/${ID}`);
    expect(openPath(`#/customer/${ID}`)).toBe(`/customer/${ID}`);
    expect(openPath(`#/vehicle/${ID}`)).toBe(`/vehicle/${ID}`);
    expect(openPath(`#/invoice/${ID}`)).toBe(`/invoice/${ID}`);
    expect(openPath(`#/quote/${ID}`)).toBe(`/quote/${ID}`);
    for (const p of ['/invoices', '/quotes', '/map', '/overview', '/book', '/needs', '/oil', '/treasury', '/inventory', '/timesheet', '/hours', '/coffre', '/dashboard', '/settings']) {
      expect(openPath('#' + p), p).toBe(p);
    }
    expect(openPath('#/map?day=2026-12-15')).toBe('/map?day=2026-12-15');
    expect(openPath(`#/hours/${ID}`)).toBe(`/hours/${ID}`);
    expect(openPath('#/settings/services')).toBe('/settings/services');
  });
  it('never a link out: javascript:, another site, a protocol-relative address, a bare path', () => {
    access.value = who(['owner'], ['agenda']);
    for (const bad of ['javascript:alert(1)', 'https://evil.example/#/agenda', '//evil.example/#/', '/agenda', 'agenda', '#agenda', '', ' #/agenda', '#/agenda/ 2026-12-15']) {
      expect(openPath(bad), bad).toBeNull();
    }
    expect(openPath(null as unknown as string)).toBeNull();
  });
  it('ids that are ids: a uuid, a real day; anything else is refused', () => {
    access.value = who(['owner'], ['agenda', 'clients']);
    expect(openPath('#/job/1234')).toBeNull();
    expect(openPath('#/job/<img src=x onerror=alert(1)>')).toBeNull();
    expect(openPath('#/agenda/2026-13-01')).toBeNull();
    expect(openPath('#/agenda/demain')).toBeNull();
    expect(openPath(`#/job/${ID}/../../settings`)).toBeNull();
    expect(openPath('#/settings/../../x')).toBeNull();
  });
  it('only the query a screen reads', () => {
    access.value = who(['owner'], ['agenda', 'map']);
    expect(openPath('#/agenda/2026-12-15?view=week')).toBeNull();
    expect(openPath('#/agenda/2026-12-15?view=day&do=move')).toBeNull();
    expect(openPath(`#/job/${ID}?do=edit`)).toBeNull();
    expect(openPath('#/book?muse=x')).toBeNull();
    expect(openPath('#/map?day=hier')).toBeNull();
  });
  it('unknown screens are refused', () => {
    access.value = who(['owner']);
    expect(openPath('#/team')).toBeNull();
    expect(openPath('#/call?phone=5145550100')).toBeNull();
    expect(openPath('#/account')).toBeNull();
  });
  it('the person’s rights: a mechanic without « Argent » never lands on the dashboard, the invoices, the treasury', () => {
    access.value = who(['mechanic'], ['agenda']);
    expect(openPath('#/dashboard')).toBeNull();
    expect(openPath('#/invoices')).toBeNull();
    expect(openPath('#/treasury')).toBeNull();
    expect(openPath('#/coffre')).toBeNull();
    expect(openPath('#/map')).toBeNull();
    expect(openPath('#/agenda/2026-12-15?view=day')).toBe('/agenda/2026-12-15?view=day');
    expect(openPath(`#/job/${ID}`)).toBe(`/job/${ID}`);
    expect(openPath('#/timesheet')).toBe('/timesheet');
  });
});
