// The database as Muse uses it (contract §2 « Where tools run », §9, §14.1). Every read and every change of the garage runs
// AS THE PERSON (`asPerson`: their token, so RLS and the RPCs' own checks decide); during a « Confirmer » the same client
// carries Muse's audit headers (`x-his-via: muse`, `x-his-muse-action: <proposal>`: the triggers `activity_via` /
// `jobs_via` then write « avec Muse »; a person cannot point at someone else's proposal, the trigger checks). `adminDb()`
// only for Muse's own tables, `rate_hit`, the lease and the claim (§2). No change to `_shared/db.ts`. Owner: E1.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.118.0';
import { adminDb } from '../_shared/db.ts';
import { env } from '../_shared/http.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** the person's client; with `actionId` (a uuid), the audit headers of a confirm (§9) */
export function asPerson(jwt: string, actionId?: string): SupabaseClient {
  const headers: Record<string, string> = { Authorization: `Bearer ${jwt}` };
  if (actionId && UUID.test(actionId)) { headers['x-his-via'] = 'muse'; headers['x-his-muse-action'] = actionId; }
  return createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { auth: { persistSession: false, autoRefreshToken: false }, global: { headers } });
}

/** `settings.muse` (§14.1), every key there with its default */
export interface MuseSettings {
  on: boolean;
  roles: Record<string, boolean>;
  budget_usd: number;
  effort: 'medium' | 'high';
  addresses: boolean;
  skip: string[];
  admin_staff: string | null;
  chat: Record<string, unknown>;
}
const DEFAULTS: MuseSettings = {
  on: false, roles: { office: true, mechanic: true, treasurer: true }, budget_usd: 100, effort: 'medium', addresses: false, skip: [],
  admin_staff: null, chat: {}
};

/** the settings as stored, the missing keys at their default; a value of the wrong type is its default */
export function museSettingsOf(raw: unknown): MuseSettings {
  const m = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const roles = m.roles && typeof m.roles === 'object' && !Array.isArray(m.roles) ? m.roles as Record<string, unknown> : {};
  const budget = Number(m.budget_usd);
  return {
    on: m.on === true,
    roles: Object.fromEntries(Object.keys(DEFAULTS.roles).map((r) => [r, roles[r] === undefined ? DEFAULTS.roles[r] : roles[r] === true])),
    budget_usd: Number.isFinite(budget) && budget >= 0 ? budget : DEFAULTS.budget_usd,
    effort: m.effort === 'high' ? 'high' : 'medium',
    addresses: m.addresses === true,
    skip: Array.isArray(m.skip) ? m.skip.filter((x): x is string => typeof x === 'string') : [],
    admin_staff: typeof m.admin_staff === 'string' ? m.admin_staff : null,
    chat: m.chat && typeof m.chat === 'object' && !Array.isArray(m.chat) ? m.chat as Record<string, unknown> : {}
  };
}

/** `settings.muse`, read by the server (a database that does not answer is thrown, never « off ») */
export async function museSettings(): Promise<MuseSettings> {
  const { data, error } = await adminDb().from('settings').select('muse').eq('id', 1).single();
  if (error) throw error;
  return museSettingsOf((data as { muse?: unknown } | null)?.muse);
}

/** may this person use Muse: the owner always while Muse is on; anyone else when one of their roles is switched on (§11) */
export function roleOn(s: MuseSettings, a: { owner: boolean; roles: readonly string[] }): boolean {
  return a.owner || a.roles.some((r) => s.roles[r] === true);
}

/** `muse_is_admin()` as the person (§22.1) */
export async function isAdmin(db: SupabaseClient): Promise<boolean> {
  const { data, error } = await db.rpc('muse_is_admin');
  if (error) throw error;
  return data === true;
}
