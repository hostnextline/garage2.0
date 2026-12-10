// Reading the team, its hours and the garage's settings (contract §7.1): `team`, `hours`, `settings`. Never a team
// member's e-mail or phone, never `settings.maps`, the start's address (`booking.home`) nor the return number (§7.0).
// Owner: E2.
import { whoOf, type Ctx, type Tool, type ToolResult } from '../registry.ts';
import { modelOf } from '../../columns.ts';
import { can } from '../gates.ts';
import { addDays, badArgs, clockWord, cols, dayStartIso, isDay, isUuid, refuse, today } from './common.ts';

type Row = Record<string, unknown>;
async function rows(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<Row[]> {
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as Row[];
}

/** `team`: names, roles, the vehicle each drives, who started the day */
export async function team(ctx: Ctx): Promise<ToolResult> {
  const db = ctx.me.db;
  const [staff, trucks, shifts] = await Promise.all([
    rows(db.from('staff').select(cols('staff', ['id', 'full_name', 'short_name', 'roles', 'active'])).is('deleted_at', null).order('full_name')),
    rows(db.from('trucks').select(cols('trucks', ['id', 'name', 'driver_id', 'active'])).is('deleted_at', null)),
    rows(db.from('shifts').select(cols('shifts', ['id', 'staff_id', 'started_at', 'ended_at'])).gte('started_at', dayStartIso(today())).is('deleted_at', null))
  ]);
  return {
    model: {
      ok: true,
      people: staff.map((s) => {
        const day = shifts.find((x) => x.staff_id === s.id);
        return {
          id: s.id, name: s.full_name, short_name: s.short_name, roles: s.roles, active: s.active,
          vehicle: (trucks.find((t) => t.driver_id === s.id)?.name as string) ?? null,
          day: day ? (day.ended_at ? 'ended' : 'started') : null
        };
      }),
      vehicles: trucks.map((t) => ({ id: t.id, name: t.name, active: t.active }))
    }
  };
}

/** the Monday of a day's week (« Heures travaillées » counts Monday to Sunday) */
export function mondayOf(day: string): string {
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
  return addDays(day, -((dow + 6) % 7));
}
/** the day (Montréal) a moment falls on */
const dayOfIso = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
/** a shift's minutes (an open one counts until now) */
const minutesOf = (s: Row, now: number) => Math.max(0, Math.round(((s.ended_at ? Date.parse(String(s.ended_at)) : now) - Date.parse(String(s.started_at))) / 60000));
/** « À vérifier » (src/features/timesheet/logic.ts toCheck): closed by the night, 16 hours or more, nobody corrected it */
export const toCheck = (s: Row, now: number) => !!s.ended_at && !s.fixed_at && minutesOf(s, now) >= 16 * 60;

/** `hours {week, staff_id?}`: hours per day and the week's total per person, « À vérifier »; what the person may see is
    RLS's (`hours_all()`: the owners and the treasurer see everyone, a mechanic his own days) */
export async function hours(ctx: Ctx, a: Row): Promise<ToolResult> {
  const anyDay = a.week == null || a.week === '' ? today() : a.week;
  if (!isDay(anyDay)) return badArgs('week: a day of that week, YYYY-MM-DD');
  if (a.staff_id != null && !isUuid(a.staff_id)) return badArgs('staff_id: a uuid');
  const monday = mondayOf(anyDay), sunday = addDays(monday, 6);
  let q = ctx.me.db.from('shifts').select(cols('shifts', ['id', 'staff_id', 'started_at', 'ended_at', 'fixed_by', 'fixed_at']))
    .gte('started_at', dayStartIso(monday)).lt('started_at', dayStartIso(addDays(sunday, 1))).is('deleted_at', null);
  if (a.staff_id) q = q.eq('staff_id', a.staff_id as string);
  const [shifts, staff] = await Promise.all([
    rows(q.order('started_at')),
    rows(ctx.me.db.from('staff').select(cols('staff', ['id', 'full_name', 'short_name'])).is('deleted_at', null))
  ]);
  const now = Date.now();
  const people = [...new Set(shifts.map((s) => String(s.staff_id)))];
  return {
    model: {
      ok: true, from: monday, to: sunday,
      people: people.map((id) => {
        const mine = shifts.filter((s) => s.staff_id === id);
        const who = staff.find((s) => s.id === id);
        const days: Record<string, number> = {};
        for (const s of mine) days[dayOfIso(String(s.started_at))] = (days[dayOfIso(String(s.started_at))] ?? 0) + minutesOf(s, now);
        return {
          staff_id: id, name: who?.short_name ?? who?.full_name ?? null, minutes_by_day: days,
          total_minutes: Object.values(days).reduce((n, m) => n + m, 0),
          open: mine.some((s) => !s.ended_at),
          to_check: mine.filter((s) => toCheck(s, now)).map((s) => dayOfIso(String(s.started_at)))
        };
      })
    }
  };
}

const PARTS = ['services', 'booking', 'hours', 'texts', 'company', 'rights'] as const;
/** what of `settings.booking` Muse reads: the rules of the bookings, never the start's place nor the return number */
const BOOKING_KEYS = ['blocks', 'horizon_days', 'speed_kmh', 'detour', 'stop_min', 'unknown_min', 'min_block_min', 'near_km', 'max_hop_min',
  'max_day_drive_min', 'windows_on', 'win_before_min', 'win_after_min', 'win_round_min', 'shared_routes', 'roads_on', 'roads_rush', 'near_min',
  'roads_month_tx', 'roads_web_tx'] as const;
const COMPANY_KEYS = ['name', 'legal_name', 'website', 'tps_no', 'tvq_no', 'neq'] as const;

/** `settings {part}`: the price list, the booking rules, the vehicles' weeks, the texts, the company, the rights */
export async function settings(ctx: Ctx, a: Row): Promise<ToolResult> {
  const part = PARTS.find((p) => p === a.part);
  if (!part) return badArgs(`part: ${PARTS.join(', ')}`);
  const w = whoOf(ctx);
  if ((part === 'texts' || part === 'company') && !can(w, 'settings')) return refuse('not_allowed', 'The texts and the company\'s settings need « Réglages ».');
  if (part === 'rights' && !w.owner) return refuse('not_allowed', 'The rights are the owner\'s.');
  const db = ctx.me.db;
  if (part === 'services') {
    const list = await rows(db.from('services').select(cols('services', ['id', 'name_fr', 'name_en', 'category', 'price_cents', 'duration_min', 'taxable',
      'is_promo', 'promo_until', 'active', 'sort'])).is('deleted_at', null).order('sort'));
    return { model: { ok: true, part, services: list.map((s) => modelOf('services', s)) } };
  }
  if (part === 'hours') {
    const [trucks, week, days] = await Promise.all([
      rows(db.from('trucks').select(cols('trucks', ['id', 'name', 'active'])).is('deleted_at', null)),
      rows(db.from('truck_week').select('truck_id, dow, ranges').is('deleted_at', null)),
      rows(db.from('truck_days').select('truck_id, day, ranges, note').gte('day', today()).lte('day', addDays(today(), 30)).is('deleted_at', null).order('day'))
    ]);
    const said = (r: unknown) => (Array.isArray(r) && r.length ? (r as [number, number][]).map(([s, e]) => `${clockWord(s, ctx.lang)} – ${clockWord(e, ctx.lang)}`).join(', ') : (ctx.lang === 'en' ? 'off' : 'fermé'));
    return {
      model: {
        ok: true, part,
        vehicles: trucks.map((t) => ({
          id: t.id, name: t.name, active: t.active,
          week: Object.fromEntries(week.filter((x) => x.truck_id === t.id).map((x) => [String(x.dow), said(x.ranges)])),
          days: days.filter((x) => x.truck_id === t.id).map((x) => ({ day: x.day, hours: said(x.ranges) }))
        }))
      }
    };
  }
  const col = part === 'texts' ? 'messages' : part === 'rights' ? 'role_rights' : part;
  const { data, error } = await db.from('settings').select(cols('settings', [col])).eq('id', 1).single();
  if (error) throw error;
  const v = ((data as unknown as Row)[col] ?? {}) as Row;
  const only = (keys: readonly string[]) => Object.fromEntries(keys.filter((k) => Object.hasOwn(v, k)).map((k) => [k, v[k]]));
  if (part === 'booking') return { model: { ok: true, part, ...only(BOOKING_KEYS), web_on: (v.web as { on?: boolean } | undefined)?.on === true } };
  if (part === 'company') return { model: { ok: true, part, ...only(COMPANY_KEYS) } };
  return { model: { ok: true, part, [col]: v } };
}

export const TOOLS: Tool[] = [
  {
    name: 'team', pack: ['jour'],
    description: 'The team: names, roles, the vehicle each drives, who started the day.',
    params: { type: 'object', properties: {} },
    offered: () => true, run: (ctx) => team(ctx)
  },
  {
    name: 'hours', pack: ['jour'],
    description: 'Hours worked in a week (Monday to Sunday): per person and day, the total, the days « à vérifier ».',
    params: { type: 'object', properties: { week: { type: 'string', description: 'a day of the week, YYYY-MM-DD (default today)' }, staff_id: { type: 'string' } } },
    offered: () => true, run: hours
  },
  {
    name: 'settings', pack: ['core'],
    description: 'The garage\'s settings: services (price list), booking (blocks, windows, rules), hours (each vehicle\'s week), texts (to customers), company, rights.',
    params: { type: 'object', properties: { part: { type: 'string', enum: [...PARTS] } }, required: ['part'] },
    offered: () => true, run: settings
  }
];
