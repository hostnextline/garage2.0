// The pilot's identity (contract §21.5): ONE staff account « Muse (réponses automatiques) », short name « Muse (auto) »
// (`settings.muse.chat.bot_staff`, set only by SQL at release), role office, rights `agenda`, `book`, `clients` only. It
// signs in with the function secrets `MUSE_BOT_EMAIL` / `MUSE_BOT_PASSWORD` (GoTrue's password grant; the token kept until
// 5 minutes before it expires), then runs EXACTLY like a person: `caller()`, its own client (RLS, every RPC's own
// checks), `conversation` and `notify` with its token. « Bloquer » it in Équipe and the database refuses it at once
// (`my_access` answers nothing): `bot_off`. The secrets never reach a log. Owner: E7.
import { env, Fail } from '../../_shared/http.ts';
import { caller, type Caller } from '../../_shared/db.ts';

/** its token, kept while it is good (one sign-in per hour or so, not one per text) */
let kept: { jwt: string; until: number } | null = null;
/** a token is renewed this long before it expires */
const EARLY_MS = 5 * 60_000;

/** the pilot's token; null when it has no secrets or GoTrue refuses them */
export async function botToken(now = Date.now()): Promise<string | null> {
  if (kept && kept.until > now) return kept.jwt;
  kept = null;
  const email = env('MUSE_BOT_EMAIL'), password = env('MUSE_BOT_PASSWORD');
  if (!email || !password) return null;
  let r: Response;
  try {
    r = await fetch(`${env('SUPABASE_URL').replace(/\/+$/, '')}/auth/v1/token?grant_type=password`, {
      method: 'POST', signal: AbortSignal.timeout(10_000),
      headers: { apikey: env('SUPABASE_ANON_KEY'), 'content-type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
  } catch { return null; }
  const d = await r.json().catch(() => null) as { access_token?: string; expires_in?: number } | null;
  if (!r.ok || !d?.access_token) return null;
  const life = Number(d.expires_in) > 0 ? Number(d.expires_in) * 1000 : 3600_000;
  kept = { jwt: d.access_token, until: now + Math.max(0, life - EARLY_MS) };
  return kept.jwt;
}

/** the pilot as a person, if it is the account the settings name; null = it cannot sign in, it is blocked, or the secrets
    name another account (it never acts as anybody else). A token KEPT from before that no longer works (the pilot's
    account made again, `bot_staff` changed: review-chats F9) is dropped and the pilot signs in again at once, in the same
    run: the first text after a re-made account is not lost (errata 17); a token just made that does not work = null */
export async function botCaller(staff: string | null): Promise<Caller | null> {
  if (!staff) return null;
  for (let tries = 0; tries < 2; tries++) {
    const fresh = !kept || kept.until <= Date.now();
    const jwt = await botToken();
    if (!jwt) return null;
    try {
      const me = await caller(new Request('http://muse.local/', { headers: { authorization: `Bearer ${jwt}` } }));
      if (me.id === staff) return me;
    } catch (e) {
      if (!(e instanceof Fail)) throw e;
    }
    // another account than the settings name, or one the database refuses: never this token again
    kept = null;
    if (fresh) return null;
  }
  return null;
}
