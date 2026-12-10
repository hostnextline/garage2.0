/* Muse's reading tools and the owner's back office, their pure parts read from vitest (contract §15.1, like
   src/shared/map/server-road.test.ts): the limits of « Réglages » copied on the server are the screens' own (errata 8:
   NUMS AND ROAD_NUMS), the nightly backup is told apart from a manual one (§22.3), « open_screen » builds only the app's
   own addresses for the people who may open them (§7.2), a setting by card writes only the keys it shows and never the
   admin's own (§22.2), the words of « where » and of a change request (§22.4). The server modules are Deno code outside
   tsconfig: they are loaded by a path the type checker does not follow; the modules that need the database are replaced
   (nothing here reaches it). Owner: E2. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { NUMS as APP_NUMS, ROAD_NUMS as APP_ROAD_NUMS } from '../../settings/booking/model';
import { WIN_LIMITS as APP_WIN } from '../../settings/booking/windows';
import { MSG_KINDS as APP_KINDS, SWITCH_OF as APP_SWITCH } from '../../settings/messages';
import { RIGHTS as APP_RIGHTS } from '../../../data/types';
import type { Access } from '../../../data/types';
import { access } from '../../../data/auth';
import { findRoute } from '../../../app/routes';
import { matchPath } from '../../../platform/router';

vi.mock('../../../../supabase/functions/_shared/db.ts', () => ({ adminDb: () => null, caller: async () => null, userDb: () => null }));
vi.mock('../../../../supabase/functions/muse/actions.ts', () => ({
  defineKind: (d: unknown) => d, kindOf: () => null, opOf: async () => '00000000-0000-5000-8000-000000000000',
  storeProposal: async () => { throw new Error('no database here'); }
}));

/** a module of supabase/functions/muse, by a name the type checker does not follow */
async function server<T>(path: string): Promise<T> {
  return (await import(/* @vite-ignore */ ['..', '..', '..', '..', 'supabase', 'functions', 'muse', ...path.split('/')].join('/'))) as T;
}

interface Num { k: string; min: number; max: number; zeroOff?: boolean; decimals?: boolean }
interface KeyChange { path: string[]; had: boolean; before: unknown; drop: boolean; after: unknown }
interface SettingsMod {
  NUMS: Num[]; ROAD_NUMS: Num[]; WIN_LIMITS: Record<string, readonly [number, number]>; WIN_ROUNDS: readonly number[];
  MSG_KINDS: readonly string[]; SWITCH_OF: Record<string, string>; RIGHTS: readonly string[];
  parseSetting(a: Record<string, unknown>, o: { windowsOn: boolean }): { ok: true; args: Record<string, unknown> } | { ok: false; error: string };
  keyChanges(col: unknown, wanted: { path: string[]; drop: boolean; after: unknown }[]): KeyChange[];
  setKeys(obj: unknown, changes: KeyChange[], value: (c: KeyChange) => { drop: boolean; v: unknown }): Record<string, unknown>;
  keysMoved(col: unknown, changes: KeyChange[]): string | null;
  keysDone(col: unknown, changes: KeyChange[]): boolean;
  bookingNum(n: Num, v: unknown): { ok: true; key: string; value: number } | { ok: false; error: string };
  settingUndo(p: Record<string, unknown>): { kind: string; args: Record<string, unknown> } | null;
}
interface Run { at: string; ok: boolean; source: string | null }
interface HealthMod {
  backupWords(runs: Run[], now: Date, lang: 'fr' | 'en'): { ok: boolean; nightly: string; manual: string; failed: string | null };
  FUNCTIONS: readonly string[];
  migrationsOf(d: Record<string, unknown>): Record<string, unknown>;
  shortCommit(c: unknown): string | null;
}
interface AppMod {
  SCREENS: Record<string, { path: string; allow: (w: unknown) => boolean; id?: { table: string; need: boolean }; day?: string }>;
  hrefOf(path: string, fill: { id?: string | null; day?: string | null }): string;
}
interface RequestsMod {
  screenOf(path: string | null | undefined): string | null;
  placeOf(w: Record<string, unknown> | null): Record<string, unknown> | null;
  wordsOf(earlier: string[], now: string): string;
  appendNote(notes: string | null, note: string, at: Date): string;
}
interface CommonMod {
  last4(d: unknown): string | null; sector(p: unknown): string | null;
  whenWords(j: Record<string, unknown>, lang: 'fr' | 'en'): string;
  cols(entity: string, model: readonly string[], card?: readonly string[]): string;
}
interface RegistryMod { whoOf(ctx: { me: { access: Record<string, unknown> }; admin: boolean }): Record<string, unknown> }

const strip = (n: Num) => ({ k: n.k, min: n.min, max: n.max, zeroOff: !!n.zeroOff, decimals: !!n.decimals });

describe('the limits of Réglages, copied on the server (§22.2, errata 8)', () => {
  it('NUMS and ROAD_NUMS are the screen\'s own (src/features/settings/booking/model.ts)', async () => {
    const s = await server<SettingsMod>('tools/admin/settings.ts');
    expect(s.NUMS.map(strip)).toEqual(APP_NUMS.map(strip));
    expect(s.ROAD_NUMS.map(strip)).toEqual(APP_ROAD_NUMS.map(strip));
  });
  it('the arrival windows\' limits, the texts\' kinds and switches, the rights are the app\'s', async () => {
    const s = await server<SettingsMod>('tools/admin/settings.ts');
    expect(s.WIN_LIMITS).toEqual({ win_before_min: APP_WIN.before, win_after_min: APP_WIN.after });
    expect([...s.MSG_KINDS].sort()).toEqual([...APP_KINDS].sort());
    expect(s.SWITCH_OF).toEqual(APP_SWITCH);
    expect([...s.RIGHTS]).toEqual([...APP_RIGHTS]);
  });
  it('a number is checked as the screen checks it and stored as patchOf stores it', async () => {
    const s = await server<SettingsMod>('tools/admin/settings.ts');
    const n = (k: string) => [...s.NUMS, ...s.ROAD_NUMS].find((x) => x.k === k)!;
    expect(s.bookingNum(n('horizon_days'), 120.4)).toEqual({ ok: true, key: 'horizon_days', value: 120 });
    expect(s.bookingNum(n('horizon_days'), 6).ok).toBe(false);
    expect(s.bookingNum(n('detour_pct'), 35)).toEqual({ ok: true, key: 'detour', value: 1.35 });
    expect(s.bookingNum(n('near_km'), 7.5)).toEqual({ ok: true, key: 'near_km', value: 7.5 });
    expect(s.bookingNum(n('max_hop_min'), 0)).toEqual({ ok: true, key: 'max_hop_min', value: 0 });
    expect(s.bookingNum(n('stop_min'), 0)).toEqual({ ok: true, key: 'stop_min', value: 0 });
    expect(s.bookingNum(n('unknown_min'), 0).ok).toBe(false);
  });
});

describe('propose_setting\'s arguments (§22.2)', () => {
  it('never the start\'s address, the return number, a switch flipped by a plain save, the admin or the pilot\'s account', async () => {
    const s = await server<SettingsMod>('tools/admin/settings.ts');
    for (const k of ['home', 'return_phone', 'roads_on', 'windows_on', 'web']) {
      expect(s.parseSetting({ part: 'booking', values: { [k]: 1 } }, { windowsOn: true }).ok, k).toBe(false);
    }
    for (const k of ['admin_staff', 'chat.bot_staff', 'chat.auto.shadow_since', 'chat']) {
      expect(s.parseSetting({ part: 'muse', values: { [k]: 'x' } }, { windowsOn: false }).ok, k).toBe(false);
    }
    expect(s.parseSetting({ part: 'muse', values: { on: true, budget_usd: 150, 'chat.auto.mode': 'shadow' } }, { windowsOn: false })).toEqual({
      ok: true, args: { part: 'muse', wanted: [{ path: ['on'], drop: false, after: true }, { path: ['budget_usd'], drop: false, after: 150 }, { path: ['chat', 'auto', 'mode'], drop: false, after: 'shadow' }] }
    });
    expect(s.parseSetting({ part: 'muse', values: { 'chat.auto.wait_s': 90 } }, { windowsOn: false }).ok).toBe(false);
  });
  it('the windows\' minutes only while the garage books by windows (as patchOf)', async () => {
    const s = await server<SettingsMod>('tools/admin/settings.ts');
    expect(s.parseSetting({ part: 'booking', values: { win_before_min: 60 } }, { windowsOn: false }).ok).toBe(false);
    expect(s.parseSetting({ part: 'booking', values: { win_before_min: 60, win_round_min: 30 } }, { windowsOn: true }).ok).toBe(true);
    expect(s.parseSetting({ part: 'booking', values: { win_round_min: 20 } }, { windowsOn: true }).ok).toBe(false);
    expect(s.parseSetting({ part: 'booking', values: { win_after_min: 20 } }, { windowsOn: true }).ok).toBe(false);
  });
  it('the blocks: morning, afternoon, evening, each in order', async () => {
    const s = await server<SettingsMod>('tools/admin/settings.ts');
    const b = [{ key: 'am', start: 480, end: 720 }, { key: 'pm', start: 720, end: 960 }, { key: 'eve', start: 960, end: 1200 }];
    expect(s.parseSetting({ part: 'booking', values: { blocks: b } }, { windowsOn: false }).ok).toBe(true);
    expect(s.parseSetting({ part: 'booking', values: { blocks: [b[0], { key: 'pm', start: 700, end: 960 }, b[2]] } }, { windowsOn: false }).ok).toBe(false);
    expect(s.parseSetting({ part: 'booking', values: { blocks: b.slice(0, 2) } }, { windowsOn: false }).ok).toBe(false);
  });
  it('a text: its switch is the one the kind follows; null = back to the starting text', async () => {
    const s = await server<SettingsMod>('tools/admin/settings.ts');
    expect(s.parseSetting({ part: 'texts', kind: 'en_route_no_eta', on: false, fr: null }, { windowsOn: false })).toEqual({
      ok: true, args: { part: 'texts', kind: 'en_route_no_eta', wanted: [{ path: ['on', 'en_route'], drop: false, after: false }, { path: ['fr', 'en_route_no_eta'], drop: true, after: null }] }
    });
    expect(s.parseSetting({ part: 'texts', kind: 'nope', on: true }, { windowsOn: false }).ok).toBe(false);
  });
  it('a service: a new one needs its name and its price; a price in cents or null (by the hour); a duration of 5 min to 12 h', async () => {
    const s = await server<SettingsMod>('tools/admin/settings.ts');
    expect(s.parseSetting({ part: 'services', name_fr: 'Vidange' }, { windowsOn: false }).ok).toBe(false);
    const ok = s.parseSetting({ part: 'services', name_fr: 'Vidange', price_cents: 9499, duration_min: 2, category: 'Huile' }, { windowsOn: false });
    expect(ok).toEqual({ ok: true, args: { part: 'services', service_id: null, remove: false, restore: false, values: { name_fr: 'Vidange', price_cents: 9499, duration_min: 5, category: 'huile' } } });
    expect(s.parseSetting({ part: 'services', service_id: 'x', price_cents: 1 }, { windowsOn: false }).ok).toBe(false);
    expect(s.parseSetting({ part: 'services', remove: true }, { windowsOn: false }).ok).toBe(false);
  });
  it('rights: a known role and right; a person\'s rights only (never roles nor active)', async () => {
    const s = await server<SettingsMod>('tools/admin/settings.ts');
    expect(s.parseSetting({ part: 'role_rights', role: 'mechanic', right: 'money', on: true }, { windowsOn: false }).ok).toBe(true);
    expect(s.parseSetting({ part: 'role_rights', role: 'owner', right: 'money', on: true }, { windowsOn: false }).ok).toBe(false);
    const id = '0b0c1d2e-0000-4000-8000-000000000001';
    expect(s.parseSetting({ part: 'member_rights', staff_id: id, rights: { money: true, map: null } }, { windowsOn: false }).ok).toBe(true);
    expect(s.parseSetting({ part: 'member_rights', staff_id: id, rights: { roles: ['owner'] } }, { windowsOn: false }).ok).toBe(false);
    expect(s.parseSetting({ part: 'member_rights', staff_id: id, rights: { active: false } }, { windowsOn: false }).ok).toBe(false);
  });
  it('a vehicle\'s hours: days 0..6, ranges in order', async () => {
    const s = await server<SettingsMod>('tools/admin/settings.ts');
    const id = '0b0c1d2e-0000-4000-8000-000000000002';
    expect(s.parseSetting({ part: 'hours', truck_id: id, mode: 'always', week: { 1: [[480, 720], [780, 1020]], 0: [] } }, { windowsOn: false }).ok).toBe(true);
    expect(s.parseSetting({ part: 'hours', truck_id: id, mode: 'always', week: { 7: [[480, 720]] } }, { windowsOn: false }).ok).toBe(false);
    expect(s.parseSetting({ part: 'hours', truck_id: id, mode: 'always', week: { 1: [[780, 1020], [480, 720]] } }, { windowsOn: false }).ok).toBe(false);
    expect(s.parseSetting({ part: 'hours', truck_id: id, mode: 'weeks', week: { 1: [[480, 720]] }, weeks: 60 }, { windowsOn: false }).ok).toBe(false);
  });
});

describe('a json column written as the screens write it (§22.2 « texts », « booking », « muse »)', () => {
  it('only the keys of the card are set on the value read NOW: another device\'s change to another key stays', async () => {
    const s = await server<SettingsMod>('tools/admin/settings.ts');
    const atCard = { on: { booking: true }, fr: { booking: 'A' }, en: {} };
    const keys = s.keyChanges(atCard, [{ path: ['fr', 'booking'], drop: false, after: 'B' }, { path: ['on', 'moved'], drop: false, after: false }]);
    expect(keys.map((k) => [k.had, k.before])).toEqual([[true, 'A'], [false, null]]);
    const now = { on: { booking: true, extras: false }, fr: { booking: 'A', moved: 'other device' }, en: {} };
    expect(s.keysMoved(now, keys)).toBeNull();
    expect(s.setKeys(now, keys, (c) => ({ drop: c.drop, v: c.after }))).toEqual({ on: { booking: true, extras: false, moved: false }, fr: { booking: 'B', moved: 'other device' }, en: {} });
    expect(now.fr.booking).toBe('A');
  });
  it('the same key changed since the card → changed; already as wanted → done (a first try that went through)', async () => {
    const s = await server<SettingsMod>('tools/admin/settings.ts');
    const keys = s.keyChanges({ horizon_days: 90 }, [{ path: ['horizon_days'], drop: false, after: 120 }]);
    expect(s.keysMoved({ horizon_days: 100 }, keys)).toBe('horizon_days');
    expect(s.keysDone({ horizon_days: 120 }, keys)).toBe(true);
    expect(s.keysDone({ horizon_days: 90 }, keys)).toBe(false);
  });
  it('« Remettre comme avant » puts back the values read at the card (a key that was absent is taken away)', async () => {
    const s = await server<SettingsMod>('tools/admin/settings.ts');
    const keys = s.keyChanges({ horizon_days: 90 }, [{ path: ['horizon_days'], drop: false, after: 120 }, { path: ['near_min'], drop: false, after: 12 }]);
    const undo = s.settingUndo({ id: 'p', args: { part: 'booking', wanted: [] }, preview: { keys }, steps: [] });
    expect(undo).toEqual({ kind: 'setting', args: { part: 'booking', wanted: [{ path: ['horizon_days'], drop: false, after: 90 }, { path: ['near_min'], drop: true, after: null }] } });
    expect(s.settingUndo({ id: 'p', args: { part: 'roads', on: true }, preview: {}, steps: [] })).toEqual({ kind: 'setting', args: { part: 'roads', on: false } });
    // a new service is taken away again: its id is its step's op
    const op = '7a1f0000-0000-5000-8000-000000000003';
    expect(s.settingUndo({ id: 'p', args: { part: 'services', service_id: null, values: {}, remove: false, restore: false }, preview: {}, steps: [{ step: 'services', op, ok: true }] }))
      .toEqual({ kind: 'setting', args: { part: 'services', service_id: op, values: {}, remove: true, restore: false } });
  });
});

describe('« backups »: the nightly run told apart from a manual one (§22.3)', () => {
  const now = new Date('2026-12-10T15:00:00Z');
  const ago = (h: number) => new Date(now.getTime() - h * 3600000).toISOString();
  it('a good nightly run 9 h ago: « Sauvegarde de nuit (automatique) : … »', async () => {
    const h = await server<HealthMod>('tools/admin/health.ts');
    const w = h.backupWords([{ at: ago(9), ok: true, source: 'schedule' }], now, 'fr');
    expect(w.ok).toBe(true);
    expect(w.nightly).toBe('Sauvegarde de nuit (automatique) : 10 déc. (1 h)');
    expect(w.manual).toBe('Aucune sauvegarde à la main.');
  });
  it('a nightly run 30 hours old → « n\'a pas roulé depuis »', async () => {
    const h = await server<HealthMod>('tools/admin/health.ts');
    const w = h.backupWords([{ at: ago(30), ok: true, source: 'schedule' }], now, 'fr');
    expect(w.ok).toBe(false);
    expect(w.nightly).toBe('La sauvegarde de nuit (automatique) n’a pas roulé depuis 9 déc.');
  });
  it('only a manual run of 1 h and no nightly → « n\'a jamais roulé » + the manual line, never « de nuit » for it', async () => {
    const h = await server<HealthMod>('tools/admin/health.ts');
    const w = h.backupWords([{ at: ago(1), ok: true, source: 'workflow_dispatch' }], now, 'fr');
    expect(w.ok).toBe(false);
    expect(w.nightly).toBe('La sauvegarde de nuit (automatique) n’a jamais roulé.');
    expect(w.manual).toBe('Dernière sauvegarde à la main : 10 déc. à 9 h 00');
    expect(w.manual).not.toMatch(/nuit/);
  });
  it('a run from before Part 31 (no source) is never counted as nightly; a failed run after the last good one is said', async () => {
    const h = await server<HealthMod>('tools/admin/health.ts');
    const w = h.backupWords([{ at: ago(5), ok: true, source: null }, { at: ago(2), ok: false, source: 'schedule' }], now, 'fr');
    expect(w.nightly).toBe('La sauvegarde de nuit (automatique) n’a jamais roulé.');
    expect(w.manual).toBe('Dernière sauvegarde à la main : 10 déc. à 5 h 00 (origine non notée)');
    expect(w.failed).toBe('Une sauvegarde a échoué : 10 déc. à 8 h 00.');
  });
  it('in English too', async () => {
    const h = await server<HealthMod>('tools/admin/health.ts');
    const w = h.backupWords([{ at: ago(30), ok: true, source: 'schedule' }, { at: ago(1), ok: true, source: 'workflow_dispatch' }], now, 'en');
    expect(w.nightly).toBe('The nightly backup (automatic) has not run since Dec 9.');
    expect(w.manual).toBe('Last backup run by hand: Dec 10 at 9:00 a.m.');
  });
  it('a migration goes as its day and name, a commit as its 8 first characters (never a run of digits or a long hash)', async () => {
    const h = await server<HealthMod>('tools/admin/health.ts');
    expect(h.migrationsOf({ available: true, migrations: [{ version: '20261210000100', name: 'muse' }, { version: '20261122000200', name: 'garder_ordre' }] }))
      .toEqual({ available: true, migrations: [{ order: 2, day: '2026-12-10', name: 'muse' }, { order: 1, day: '2026-11-22', name: 'garder_ordre' }] });
    expect(h.migrationsOf({ available: false })).toEqual({ available: false });
    expect(h.shortCommit('532b47c9d0e1f2a3b4c5d6e7f8091a2b3c4d5e6f')).toBe('532b47c9');
    expect(h.shortCommit(null)).toBeNull();
  });
  it('« versions » asks the 13 functions of Part 31: muse in, hermes gone', async () => {
    const h = await server<HealthMod>('tools/admin/health.ts');
    expect(h.FUNCTIONS).toHaveLength(13);
    expect(h.FUNCTIONS).toContain('muse');
    expect(h.FUNCTIONS).not.toContain('hermes');
  });
});

const person = (roles: string[], rights: string[] = [], o: Partial<Access> = {}): Access => ({
  id: 'u1', full_name: 'T', short_name: 'T', email: null, phone: null, roles, owner: roles.includes('owner'), lang: 'fr', prefs: {}, color: null,
  rights: Object.fromEntries(rights.map((r) => [r, true])), trucks: [], ...o
} as unknown as Access);
afterEach(() => { access.value = null; });

describe('open_screen (§7.2): the app\'s own addresses, for who may open them', () => {
  const ID = '0b0c1d2e-0000-4000-8000-0000000000aa';
  it('every screen is an address of src/app/routes.ts; « agenda_day » → #/agenda/<day>?view=day', async () => {
    const a = await server<AppMod>('tools/app.ts');
    for (const [name, s] of Object.entries(a.SCREENS)) {
      const href = a.hrefOf(s.path, { id: s.id ? ID : null, day: s.day ? '2026-12-15' : null });
      expect(href.startsWith('#/'), name).toBe(true);
      expect(findRoute(href.slice(1).split('?')[0]), name).not.toBeNull();
    }
    expect(a.hrefOf(a.SCREENS.agenda_day.path, { day: '2026-12-15' })).toBe('#/agenda/2026-12-15?view=day');
    expect(a.hrefOf(a.SCREENS.agenda_week.path, { day: '2026-12-15' })).toBe('#/agenda/2026-12-15');
    expect(a.hrefOf(a.SCREENS.map.path, { day: null })).toBe('#/map');
    expect(a.hrefOf(a.SCREENS.map.path, { day: '2026-12-15' })).toBe('#/map?day=2026-12-15');
    expect(a.hrefOf(a.SCREENS.hours.path, { id: null })).toBe('#/hours');
    expect(matchPath('/job/:id', a.hrefOf(a.SCREENS.job.path, { id: ID }).slice(1))).toEqual({ id: ID });
  });
  it('who may open a screen is who the app lets open it (each route\'s allow)', async () => {
    const a = await server<AppMod>('tools/app.ts');
    const reg = await server<RegistryMod>('tools/registry.ts');
    const people = [
      person(['owner'], [], { owner: true }),
      person(['office'], ['agenda', 'book', 'clients', 'map']),
      person(['mechanic'], [], { trucks: ['t1'] }),
      person(['mechanic'], ['map', 'agenda', 'inventory']),
      person(['treasurer'], ['invoices', 'treasury', 'money', 'clients'])
    ];
    for (const p of people) {
      access.value = p;
      const who = reg.whoOf({ me: { access: p as unknown as Record<string, unknown> }, admin: false });
      for (const [name, s] of Object.entries(a.SCREENS)) {
        const href = a.hrefOf(s.path, { id: s.id ? ID : null, day: s.day ? '2026-12-15' : null });
        const route = findRoute(href.slice(1).split('?')[0])!;
        expect(s.allow(who), `${p.roles.join('+')} ${name}`).toBe(route.def.allow ? route.def.allow() : true);
      }
    }
  });
});

describe('the words of a reading tool (§7.0, §7.1)', () => {
  it('a number goes as its last 4 digits, a postal code as its « secteur »', async () => {
    const c = await server<CommonMod>('tools/read/common.ts');
    expect(c.last4('5145551234')).toBe('1234');
    expect(c.last4('12')).toBeNull();
    expect(c.sector('h2x 1y4')).toBe('H2X');
    expect(c.sector('12345')).toBeNull();
  });
  it('an arrival that counts a trip not measured is never said as a time', async () => {
    const c = await server<CommonMod>('tools/read/common.ts');
    expect(c.whenWords({ block: 'am', eta_min: 570, eta_measured: false }, 'fr')).toBe('matin · heure : trajets pas encore mesurés');
    expect(c.whenWords({ block: 'am', eta_min: 570, eta_measured: true }, 'fr')).toBe('matin · arrivée vers 9 h 30');
    expect(c.whenWords({ block: 'pm', eta_min: 750, eta_measured: null }, 'en')).toBe('afternoon · arrival around 12:30 p.m.');
    expect(c.whenWords({ block: 'day', win_start: 780, win_end: 1020 }, 'fr')).toBe('plage 13 h – 17 h');
    expect(c.whenWords({ block: 'day', win_flex: true }, 'fr')).toBe('flexible (plage fixée la veille)');
  });
  it('a select reads only columns.ts\'s lists: a column outside them stops the module at load', async () => {
    const c = await server<CommonMod>('tools/read/common.ts');
    expect(c.cols('customers', ['id', 'first_name'], ['phone_digits'])).toBe('id,first_name,phone_digits');
    expect(() => c.cols('customers', ['phone'])).toThrow(/customers\.phone/);
    expect(() => c.cols('jobs', ['address'])).toThrow(/jobs\.address/);
    expect(() => c.cols('staff', ['email'])).toThrow();
  });
});

describe('« Demandes de changement » (§22.4)', () => {
  it('the screen without its ids nor its days; « where »\'s ids apart', async () => {
    const r = await server<RequestsMod>('tools/admin/requests.ts');
    expect(r.screenOf('#/job/0b0c1d2e-0000-4000-8000-0000000000aa?do=edit')).toBe('/job/:id');
    expect(r.screenOf('#/agenda/2026-12-15')).toBe('/agenda/:day');
    expect(r.screenOf('')).toBeNull();
    expect(r.placeOf({ path: '#/job/x', job_id: 'x' })).toEqual({ job_id: 'x' });
    expect(r.placeOf({ path: '#/' })).toBeNull();
  });
  it('his words verbatim, oldest first; at most 8000 characters, the oldest cut first', async () => {
    const r = await server<RequestsMod>('tools/admin/requests.ts');
    expect(r.wordsOf(['Le bouton Réserver devrait être vert.'], '  Demande de changement : mets-le en vert  ')).toBe('Le bouton Réserver devrait être vert.\n\nDemande de changement : mets-le en vert');
    const long = r.wordsOf(['a'.repeat(5000), 'b'.repeat(5000)], 'c');
    expect(long.length).toBeLessThanOrEqual(8000);
    expect(long.endsWith('c')).toBe(true);
    expect(long.startsWith('b')).toBe(true);
  });
  it('a note added to a request is dated and appended to his notes', async () => {
    const r = await server<RequestsMod>('tools/admin/requests.ts');
    expect(r.appendNote(null, ' plus foncé ', new Date('2026-12-10T15:00:00Z'))).toBe('[2026-12-10] plus foncé');
    expect(r.appendNote('déjà', 'encore', new Date('2026-12-11T04:00:00Z'))).toBe('déjà\n\n[2026-12-10] encore');
  });
});
