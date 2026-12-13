-- Part 31 — Muse, the assistant of the app (Hassan, 2026-12-10: « i want an assistant to the application, access to
-- everything, can do everything, can help, can book, can edit appointements, can suggest places », « i also want muse to
-- be able to answer the chats and book clients », « only my account » for the back end). It replaces Hermes completely
-- (Hermes leaves in Part 31 bis, 20261210000200_sans_hermes.sql).
--
-- The law: muse/CONTRACT.md v2 §14.1 (+ ERRATA-v2) of the work folder. What this file makes:
--   six tables, Muse's own (questions, proposals and their steps, the leases « one at a time », the areas Photon found,
--   the owner's change requests and their screenshots): row level security on, no policy, closed to the app and to the
--   public key, open to the server functions only (service role);
--   activity.via / via_ref and jobs.via: « done with Muse », set by a trigger from the request's own headers, only for a
--   signed-in person confirming one of HIS proposals that is running (a person can never point at someone else's);
--   settings.muse (off at the start: the whole of Muse is INERT until the owner switches it on in Réglages) and its guard
--   (only the owner changes it; admin_staff and chat.bot_staff only by the database's administrator; the pilot's first
--   switch-on is always « Essai »);
--   muse_claim / muse_take / muse_free / muse_request_status (server only), muse_is_admin, the four health questions
--   (the admin only), muse_area_point (as the person: his own customers), muse_in_area (the garage's area);
--   ops_backup_runs.source (« schedule » = the nightly schedule, « workflow_dispatch » = run by hand).
-- No DROP, DELETE or TRUNCATE (the owner's rule S120; the foreign keys' « on delete » clauses aside); applied twice, the
-- same result: « if not exists », « or replace », « create or replace trigger ».

-- ───────────────────────────── the tables (server only) ─────────────────────────────
create table if not exists public.muse_questions (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id),         -- the person; a pilot run: the « Muse (auto) » account
  actor text not null default 'person' check (actor in ('person','draft','pilot')),
  session uuid, customer_id uuid references public.customers(id) on delete set null,   -- session: person; customer: draft / pilot
  question text not null check (length(question) between 1 and 4000), -- draft / pilot: GoHighLevel's last inbound words,
                       -- « [photo] » when it has none; a pilot run starts as « [texto reçu] » (replaced after its read)
  photos smallint not null default 0 check (photos between 0 and 3), place jsonb, answer text,
  finish text check (finish in ('stop','length','cut','stopped','filter','error')),   -- filter = Meta's content_filter
  private boolean not null default false,        -- the admin's question that offered the `admin` pack (§22.4)
  outcome text, reason text, error text,         -- outcome: draft|who|none, or §21.5's; error: our code, never Meta's words
  tools jsonb not null default '[]', model text, effort text,
  taint jsonb,                                   -- what its tools read that the person did not write {customer, others, quote}:
                                                 -- the next turns of the conversation inherit it (§10.3; review F4)
  tokens_in int, tokens_cached int, tokens_out int, tokens_reasoning int, cost_micros int not null default 0,
  stop_at timestamptz, created_at timestamptz not null default now(), ended_at timestamptz);
create index if not exists muse_questions_at on public.muse_questions (created_at desc);
create index if not exists muse_questions_thread on public.muse_questions (staff_id, session, created_at);

create table if not exists public.muse_actions (
  id uuid primary key,                                          -- the steps' ops derive from it (§8.2)
  question_id uuid references public.muse_questions(id) on delete set null,
  staff_id uuid not null references public.staff(id),
  actor text not null default 'person' check (actor in ('person','draft','pilot')), session uuid,
  kind text not null,  -- booking walk_in move moves day_order cancel job_change work invoice payment text day_texts told customer
                       -- vehicle note quote stock expense setting request chat_reply chat_booking auto_reply auto_booking auto_handoff
  target jsonb not null default '{}',                           -- { job_id, customer_id, invoice_id, day, digits, request_id }
  args jsonb not null, preview jsonb, basis jsonb, steps jsonb not null default '[]', tainted boolean not null default false,
  private boolean not null default false,                       -- kinds setting / request, and any action of a private question
  status text not null default 'proposed'
    check (status in ('draft','proposed','running','done','refused','cancelled','expired','shadow')),
  result jsonb, error text, undo_of uuid references public.muse_actions(id) on delete set null, tries int not null default 0,
  created_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '15 minutes',
  claimed_at timestamptz, decided_at timestamptz);
create index if not exists muse_actions_at on public.muse_actions (created_at desc);
create index if not exists muse_actions_staff on public.muse_actions (staff_id, created_at desc);
create index if not exists muse_actions_chat on public.muse_actions ((target->>'digits'), created_at desc);

create table if not exists public.muse_leases (key text primary key, holder uuid not null, until timestamptz not null);
create table if not exists public.muse_areas (key text primary key, label text not null, lat double precision not null,
  lng double precision not null, at timestamptz not null default now());          -- Photon answers, 90 days

create table if not exists public.muse_requests (
  id uuid primary key,                                          -- opOf(proposal, 'request')
  staff_id uuid not null references public.staff(id), action_id uuid references public.muse_actions(id) on delete set null,
  title text not null check (length(title) between 1 and 140),
  words text not null check (length(words) between 1 and 8000),   -- his own words, verbatim
  summary text check (length(summary) <= 4000),                    -- Muse's write-up, as he confirmed it
  screen text, place jsonb,                                        -- the screen (path without ids), « where » ids
  status text not null default 'nouvelle' check (status in ('nouvelle','en_cours','faite','refusee')),
  owner_notes text, dev_notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), done_at timestamptz);
create table if not exists public.muse_request_shots (
  id uuid primary key default gen_random_uuid(),
  action_id uuid not null references public.muse_actions(id) on delete cascade,
  request_id uuid references public.muse_requests(id) on delete cascade,     -- set at « Envoyer »
  mime text not null check (mime = 'image/jpeg'), data text not null check (length(data) <= 2100000),
  created_at timestamptz not null default now());

-- the six tables: RLS on, no policy; revoke all from public, anon, authenticated; grant all to service_role
alter table public.muse_questions enable row level security;
alter table public.muse_actions enable row level security;
alter table public.muse_leases enable row level security;
alter table public.muse_areas enable row level security;
alter table public.muse_requests enable row level security;
alter table public.muse_request_shots enable row level security;
revoke all on public.muse_questions, public.muse_actions, public.muse_leases, public.muse_areas, public.muse_requests,
  public.muse_request_shots from public, anon, authenticated;
grant all on public.muse_questions, public.muse_actions, public.muse_leases, public.muse_areas, public.muse_requests,
  public.muse_request_shots to service_role;

-- ───────────────────────────── « done with Muse »: activity.via / via_ref, jobs.via ─────────────────────────────
alter table public.activity add column if not exists via text check (via = 'muse');
alter table public.activity add column if not exists via_ref uuid;
alter table public.jobs add column if not exists via text check (via = 'muse');

-- The proposal a request carries, or null: only a signed-in person (role authenticated), only with the headers the function
-- `muse` adds during a « Confirmer » (x-his-via: muse, x-his-muse-action: <the proposal's id>), only a proposal of THAT
-- person (auth.uid()) that is running. PostgREST v12 gives the request's headers (lower case) in request.headers.
create or replace function public.muse_via_ref() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_h jsonb; v_id text; v_ref uuid;
begin
  if coalesce(current_setting('role', true), '') <> 'authenticated' or auth.uid() is null then return null; end if;
  begin
    v_h := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    return null;                                    -- headers that are not JSON: no Muse
  end;
  if v_h is null or jsonb_typeof(v_h) <> 'object' or (v_h->>'x-his-via') is distinct from 'muse' then return null; end if;
  v_id := v_h->>'x-his-muse-action';
  if v_id is null or v_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return null; end if;
  select a.id into v_ref from public.muse_actions a where a.id = v_id::uuid and a.staff_id = auth.uid() and a.status = 'running';
  return v_ref;
end $$;
revoke all on function public.muse_via_ref() from public, anon, authenticated;

-- A person's (or the public key's) row: via / via_ref are the server's, whatever the row says. Anybody else (the server
-- functions' own key, the database's administrator: a restore puts back what the backup holds) is kept as written.
create or replace function public.activity_via() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_ref uuid;
begin
  if coalesce(current_setting('role', true), '') in ('authenticated', 'anon') then
    v_ref := public.muse_via_ref();
    new.via := case when v_ref is not null then 'muse' end;
    new.via_ref := v_ref;
  end if;
  return new;
end $$;
revoke all on function public.activity_via() from public, anon, authenticated;
create or replace trigger activity_via before insert on public.activity for each row execute function public.activity_via();

create or replace function public.jobs_via() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_ref uuid;
begin
  if coalesce(current_setting('role', true), '') in ('authenticated', 'anon') then
    if tg_op = 'UPDATE' then
      -- ERRATA 96: an appointment made live again (« Remettre comme avant », job_step reopen) or put in another customer's
      -- name (job_customer) is written under the same locks, a Muse one checked once more (public.muse_job_guard, below)
      if new.deleted_at is null and new.customer_id is not null and new.status in ('booked', 'en_route', 'on_site')
         and (old.status in ('cancelled', 'no_show') or new.customer_id is distinct from old.customer_id) then
        perform public.muse_job_guard(new.id, new.customer_id, new.vehicle_id);
      end if;
      return new;
    end if;
    v_ref := public.muse_via_ref();
    new.via := case when v_ref is not null then 'muse' end;
    -- ERRATA 78: a Muse booking checked once more right before its job is written; every person's job of a customer one
    -- at a time with it (public.muse_book_guard, below)
    perform public.muse_book_guard(new.customer_id, v_ref);
  end if;
  return new;
end $$;
revoke all on function public.jobs_via() from public, anon, authenticated;
create or replace trigger jobs_via before insert or update of status, customer_id on public.jobs for each row execute function public.jobs_via();

-- ───────────────────────────── settings.muse and its guard ─────────────────────────────
alter table public.settings add column if not exists muse jsonb not null default
  '{ "on": false, "roles": { "office": true, "mechanic": true, "treasurer": true }, "budget_usd": 100, "effort": "medium",
     "addresses": false, "skip": [], "admin_staff": null,
     "chat": { "draft_open": true, "bot_staff": null,
       "auto": { "mode": "off", "shadow_since": null, "hours": { "from": "08:00", "to": "20:00", "days": [1,2,3,4,5,6] },
         "wait_s": 60, "caps": { "per_number_day": 3, "per_day": 30, "bookings_day": 6, "booking_per_customer_days": 7 },
         "budget_usd": 20, "book": true, "services": null, "sign": "— Muse, l’assistant de H.I.S. Écrivez HUMAIN pour parler à quelqu’un." } } }'::jsonb
  check (jsonb_typeof(muse) = 'object');
grant update (muse) on public.settings to authenticated;

-- (1) a person who is not an owner never changes Muse's settings (the office's « Réglages » right included);
-- (2) through the API (a person, the server functions' key: session_user « authenticator »), admin_staff and
--     chat.bot_staff keep their values: only the database's administrator sets them (the release, §16 steps 5 and 6);
-- (3) the pilot's mode from « off » straight to « on » is stored « shadow » (« Essai » first); entering « shadow » writes
--     chat.auto.shadow_since (the screen counts the days of trial from it).
create or replace function public.settings_muse_guard() returns trigger
language plpgsql set search_path = public as $$
declare v_old text; v_new text; v_chat jsonb;
begin
  if new.muse is not distinct from old.muse then return new; end if;
  if public.by_person() and not public.is_owner() then
    perform public.fail('owner_only', 'Seul le propriétaire règle Muse.');
  end if;
  if session_user = 'authenticator' then
    if (new.muse->'admin_staff') is distinct from (old.muse->'admin_staff') then
      new.muse := case when old.muse ? 'admin_staff' then jsonb_set(new.muse, '{admin_staff}', old.muse->'admin_staff')
                       else new.muse - 'admin_staff' end;
    end if;
    if (new.muse #> '{chat,bot_staff}') is distinct from (old.muse #> '{chat,bot_staff}') then
      v_chat := case when jsonb_typeof(new.muse->'chat') = 'object' then new.muse->'chat' else '{}'::jsonb end;
      v_chat := case when jsonb_typeof(old.muse->'chat') = 'object' and old.muse->'chat' ? 'bot_staff'
                     then v_chat || jsonb_build_object('bot_staff', old.muse #> '{chat,bot_staff}') else v_chat - 'bot_staff' end;
      new.muse := jsonb_set(new.muse, '{chat}', v_chat);
    end if;
  end if;
  v_old := coalesce(old.muse #>> '{chat,auto,mode}', 'off');
  v_new := new.muse #>> '{chat,auto,mode}';
  if v_new = 'on' and v_old = 'off' then
    new.muse := jsonb_set(new.muse, '{chat,auto,mode}', '"shadow"');
    v_new := 'shadow';
  end if;
  if v_new = 'shadow' and v_old <> 'shadow' then
    new.muse := jsonb_set(new.muse, '{chat,auto,shadow_since}', to_jsonb(now()));
  end if;
  return new;
end $$;
revoke all on function public.settings_muse_guard() from public, anon, authenticated;
create or replace trigger settings_muse_guard before update of muse on public.settings
  for each row execute function public.settings_muse_guard();

-- ───────────────────────────── the server's own operations (service role only) ─────────────────────────────
-- « Confirmer » takes its proposal (§8.2): one statement, so two taps or two devices get it once. A proposal of that person,
-- proposed and not expired, or running and taken more than 2 minutes ago (each step is idempotent: a stuck claim may be
-- taken again). Null: not taken (the function reads the row to say why: pending, done, expired, not_yours…).
-- ERRATA 72 (c), 78, 79: a booking card (a conversation's, chat_booking / auto_booking, or a question's, booking) is
-- claimed one at a time per customer (a number with no file: per number; an advisory lock until the claim's end: two
-- cards confirmed at the same instant on two phones go one after the other), and never:
--   * once ANOTHER booking card of the same customer (a number with no file: of that number) was confirmed after this one
--     was made — `refused` (`superseded`, « Ce client vient d'être réservé par une carte plus récente. »); two cards of ONE
--     answer are alternatives (« jeudi ou vendredi », ERRATA 79): `cancelled` (`sibling`, « … par l'autre carte »);
--   * once the customer has an appointment in the jobs table (ERRATA 78: ANY source — the booking screen, the agenda, a
--     phone call, another card, the pilot) that is the same car or names none: one made after the card → `cancelled`
--     (`booked`, « Ce client a déjà été réservé (jeu. 17 déc., 8 h – 12 h) après cette carte. »); a coming one made before
--     it → `refused` (`has_job`, « Marc a déjà un rendez-vous jeu. 17 déc., 8 h – 12 h. »). The appointment is kept in
--     `result.appointment` (the card and the server's words say it).
-- Only two DIFFERENT named cars may both book. An old window, a second phone, a cached card or a booking made elsewhere can
-- never make a second job through Muse.

-- the lock of a booking card's customer: his file, else the conversation's number (a chat) or the new customer's number
-- (a question's « Nouveau client »); null = nobody to lock (an area's places, no one named yet)
create or replace function public.muse_book_key(p_kind text, p_target jsonb, p_args jsonb) returns text
language sql immutable set search_path = public as $$
  select case when coalesce(p_target->>'customer_id', p_args->>'customer_id') is not null
              then 'muse:book:' || coalesce(p_target->>'customer_id', p_args->>'customer_id')
              when nullif(right(regexp_replace(coalesce(case when p_kind <> 'booking' then p_target->>'digits' end,
                     p_args #>> '{new_customer,phone}', ''), '\D', '', 'g'), 10), '') is not null
              then 'muse:book:n:' || right(regexp_replace(coalesce(case when p_kind <> 'booking' then p_target->>'digits' end,
                     p_args #>> '{new_customer,phone}', ''), '\D', '', 'g'), 10) end
$$;

-- ERRATA 84 (b): the lock of a customer file's number (`muse:book:n:<last 10 digits>`), taken after the file's own lock,
-- the order every person's job insert takes them (muse_book_guard): a Muse booking of file A and the app's booking of a
-- file B with the same number go one after the other. Nothing for a customer with no number, or no file named.
create or replace function public.muse_number_lock(p_customer text) returns void
language plpgsql volatile set search_path = public as $$
declare d text;
begin
  if p_customer is null or p_customer !~* '^[0-9a-f-]{36}$' then return; end if;
  select c.phone_digits into d from public.customers c where c.id = p_customer::uuid;
  if d is not null then perform pg_advisory_xact_lock(hashtextextended('muse:book:n:' || d, 0)); end if;
end $$;

-- ERRATA 78: the customer's appointment that counts for a booking card, read from the jobs table (any source). A job of
-- the customer — ERRATA 84 (b): of every file with his number too (a duplicate file: the same `phone_digits`, the last 10
-- digits as the app keeps them; a number with no file: the files with that number) —, not cancelled, not the one the card
-- made itself:
--   made AFTER the card, the same car or none named (either side)            → after, blocks (the card can no longer book);
--   a coming appointment (booked, on the way, on site; today or later):
--     the same car or none named                                              → blocks (« Réserver » is not offered);
--     another named car                                                       → said on the card, the card still books.
-- « The same car » on another file of the number (its own row of that car): the same make and model (and year, and VIN,
-- when both have one).
-- The most decisive first (blocking, made after, the nearest day). Its moment in minutes: the window, else the block's
-- hours (`from`, `to`; null for « dans la journée »), the car's words for another car. Null = nothing to say.
create or replace function public.muse_book_seen(p_id uuid) returns jsonb
language plpgsql stable set search_path = public as $$
declare a record; v_who uuid; v_num text; v jsonb; v_car public.vehicles;
begin
  select m.id, m.kind, m.target, m.args, m.created_at into a from public.muse_actions m where m.id = p_id;
  if not found or a.kind not in ('booking', 'chat_booking', 'auto_booking') then return null; end if;
  v_who := case when coalesce(a.target->>'customer_id', a.args->>'customer_id') ~* '^[0-9a-f-]{36}$'
                then coalesce(a.target->>'customer_id', a.args->>'customer_id')::uuid end;
  v_num := nullif(right(regexp_replace(coalesce(case when a.kind <> 'booking' then a.target->>'digits' end,
             a.args #>> '{new_customer,phone}', ''), '\D', '', 'g'), 10), '');
  -- ERRATA 84 (b): a file's own number (its other files with that number count too)
  if v_who is not null then select c.phone_digits into v_num from public.customers c where c.id = v_who; end if;
  if v_who is null and v_num is null then return null; end if;
  if a.args->>'vehicle_id' ~* '^[0-9a-f-]{36}$' then select * into v_car from public.vehicles where id = (a.args->>'vehicle_id')::uuid; end if;
  select jsonb_build_object('job_id', j.id, 'day', j.day, 'block', j.block, 'win_start', j.win_start, 'win_end', j.win_end,
           'flex', j.win_flex, 'from', j.f, 'to', j.t, 'after', j.aft, 'blocks', j.same,
           'car', case when j.same or j.vehicle_id is null then null
                       else (select jsonb_build_object('year', v.year, 'make', v.make, 'model', v.model) from public.vehicles v where v.id = j.vehicle_id) end)
    into v
    from (select x.id, x.day, x.block, x.win_start, x.win_end, x.win_flex, x.vehicle_id, x.created_at,
                 (a.args->>'vehicle_id' is null or x.vehicle_id is null or x.vehicle_id::text = a.args->>'vehicle_id'
                  or (x.customer_id is distinct from v_who and v_car.id is not null and btrim(coalesce(v_car.make, '')) <> '' and exists (
                        select 1 from public.vehicles w where w.id = x.vehicle_id
                           and lower(btrim(coalesce(w.make, ''))) = lower(btrim(coalesce(v_car.make, '')))
                           and lower(btrim(coalesce(w.model, ''))) = lower(btrim(coalesce(v_car.model, '')))
                           and (w.year is null or v_car.year is null or w.year = v_car.year)
                           and (w.vin is null or v_car.vin is null or upper(w.vin) = upper(v_car.vin))))) as same,
                 (x.created_at > a.created_at) as made_after,
                 case when x.win_start is not null and x.win_end is not null and not x.win_flex then x.win_start
                      else (select b.start_min from public.blocks_set() b where b.key = x.block) end as f,
                 case when x.win_start is not null and x.win_end is not null and not x.win_flex then x.win_end
                      else (select b.end_min from public.blocks_set() b where b.key = x.block) end as t,
                 x.status in ('booked', 'en_route', 'on_site') and x.day >= public.local_today() as coming
            from public.jobs x
           where x.deleted_at is null and x.status <> 'cancelled'
             and x.id::text is distinct from a.target->>'job_id'
             and ((v_who is not null and x.customer_id = v_who)
               or (v_num is not null and x.customer_id in (select c.id from public.customers c where c.phone_digits = v_num and c.deleted_at is null)))
         ) j0
         cross join lateral (select j0.*, j0.made_after and j0.same as aft) j
   where j.aft or j.coming
   order by j.same desc, j.aft desc, j.day, j.created_at
   limit 1;
  return v;
end $$;

-- the card's appointment, and a live card (draft, proposed) ended once a job of its customer was made after it, the same
-- car or none named: `cancelled` / `booked` (or `sibling` when the card that booked is of the same answer, `p_by`), the
-- appointment in `result.appointment` — written once, so every later read, `lastMoments` and the claim agree. Asked by the
-- card's own read, `lastMoments`, the thread, every answer that draws a booking card, and after a booking (actions.ts).
create or replace function public.muse_book_check(p_id uuid, p_by uuid default null) returns jsonb
language plpgsql volatile set search_path = public as $$
declare v jsonb; v_q uuid; v_by uuid;
begin
  v := public.muse_book_seen(p_id);
  if v is null or not coalesce((v->>'after')::boolean, false) then return v; end if;
  select question_id into v_q from public.muse_actions where id = p_id;
  if p_by is not null then select question_id into v_by from public.muse_actions where id = p_by; end if;
  update public.muse_actions set status = 'cancelled', decided_at = now(),
         error = case when v_by is not null and v_q = v_by then 'sibling' else 'booked' end,
         result = coalesce(result, '{}'::jsonb) - 'changed' || jsonb_build_object('appointment', v)
   where id = p_id and status in ('draft', 'proposed');
  return v || jsonb_build_object('ended', found);
end $$;

-- ERRATA 78, the same class elsewhere: the coming appointment of a customer that another change made with Muse would
-- double — a walk-in (`p_today`: only today's), « Remettre comme avant » of a cancel (the job back), a job put in another
-- customer's name: one of his appointments (booked, on the way, on site; today or later), the same car or none named on
-- either side, not `p_except`. Said the way a booking card says it (muse_book_seen's fields); null = none.
-- ERRATA 92 (round 15): one number, two files = one customer, as muse_book_seen reads it — the jobs of every file with his
-- number (the same `phone_digits`) count too; « the same car » on another file (its own row of that car): the same make and
-- model (and year, and VIN, when both have one).
create or replace function public.muse_coming_job(p_customer uuid, p_vehicle uuid, p_except uuid, p_today boolean default false) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object('job_id', x.id, 'day', x.day, 'block', x.block, 'win_start', x.win_start, 'win_end', x.win_end,
           'flex', x.win_flex, 'after', false, 'blocks', true, 'car', null,
           'from', case when x.win_start is not null and x.win_end is not null and not x.win_flex then x.win_start
                        else (select b.start_min from public.blocks_set() b where b.key = x.block) end,
           'to', case when x.win_start is not null and x.win_end is not null and not x.win_flex then x.win_end
                      else (select b.end_min from public.blocks_set() b where b.key = x.block) end)
    from public.jobs x
   where (x.customer_id = p_customer
          or x.customer_id in (select c.id from public.customers c join public.customers me on me.id = p_customer
                                where me.phone_digits is not null and c.phone_digits = me.phone_digits and c.deleted_at is null))
     and x.deleted_at is null and x.status in ('booked', 'en_route', 'on_site')
     and x.id is distinct from p_except
     and (case when p_today then x.day = public.local_today() else x.day >= public.local_today() end)
     and (p_vehicle is null or x.vehicle_id is null or x.vehicle_id = p_vehicle
          or (x.customer_id <> p_customer and exists (
                select 1 from public.vehicles v join public.vehicles w on w.id = x.vehicle_id
                 where v.id = p_vehicle and btrim(coalesce(v.make, '')) <> ''
                   and lower(btrim(coalesce(w.make, ''))) = lower(btrim(coalesce(v.make, '')))
                   and lower(btrim(coalesce(w.model, ''))) = lower(btrim(coalesce(v.model, '')))
                   and (w.year is null or v.year is null or w.year = v.year)
                   and (w.vin is null or v.vin is null or upper(w.vin) = upper(v.vin)))))
   order by x.day, x.created_at
   limit 1
$$;

create or replace function public.muse_claim(p_id uuid, p_staff uuid) returns jsonb
language plpgsql volatile set search_path = public as $$
declare a public.muse_actions; v jsonb; who text; num text; k text; o record; seen jsonb;
begin
  select * into a from public.muse_actions where id = p_id and staff_id = p_staff;
  if not found then return null; end if;
  if a.kind in ('booking', 'chat_booking', 'auto_booking') then
    who := coalesce(a.target->>'customer_id', a.args->>'customer_id');
    num := case when a.kind <> 'booking' then nullif(a.target->>'digits', '') end;
    k := public.muse_book_key(a.kind, a.target, a.args);
    if k is not null then
      perform pg_advisory_xact_lock(hashtextextended(k, 0));
      -- ERRATA 84 (b): the file's number too (its other files count: a person's booking of one of them waits on it)
      perform public.muse_number_lock(who);
      select x.id, x.question_id into o from public.muse_actions x
       where x.id <> a.id and x.kind in ('booking', 'chat_booking', 'auto_booking') and x.status in ('running', 'done')
         and coalesce(x.claimed_at, x.decided_at, x.created_at) > a.created_at
         and ((who is not null and coalesce(x.target->>'customer_id', x.args->>'customer_id') = who)
           or (who is null and num is not null and x.kind <> 'booking' and x.target->>'digits' = num))
         and not (a.args->>'vehicle_id' is not null and x.args->>'vehicle_id' is not null
                  and a.args->>'vehicle_id' <> x.args->>'vehicle_id')
       order by (x.question_id is not distinct from a.question_id and x.question_id is not null) desc
       limit 1;
      if found then
        if o.question_id is not null and o.question_id = a.question_id then
          update public.muse_actions set status = 'cancelled', error = 'sibling', decided_at = now()
           where id = a.id and status = 'proposed' and expires_at > now();
        else
          update public.muse_actions set status = 'refused', error = 'superseded', decided_at = now(),
                 result = jsonb_build_object('error', 'Ce client vient d’être réservé par une carte plus récente.')
           where id = a.id and status = 'proposed' and expires_at > now();
        end if;
        return null;
      end if;
      -- ERRATA 78: the real appointments (a stuck claim taken again skips it: its own job may be there already)
      if a.status = 'proposed' and a.expires_at > now() then
        seen := public.muse_book_seen(a.id);
        if coalesce((seen->>'blocks')::boolean, false) then
          if (seen->>'after')::boolean then
            update public.muse_actions set status = 'cancelled', error = 'booked', decided_at = now(),
                   result = coalesce(result, '{}'::jsonb) - 'changed' || jsonb_build_object('appointment', seen)
             where id = a.id and status = 'proposed';
          else
            update public.muse_actions set status = 'refused', error = 'has_job', decided_at = now(),
                   result = jsonb_build_object('appointment', seen)
             where id = a.id and status = 'proposed';
          end if;
          return null;
        end if;
      end if;
    end if;
  end if;
  update public.muse_actions m set status = 'running', claimed_at = now(), tries = m.tries + 1
   where m.id = p_id and m.staff_id = p_staff
     and ((m.status = 'proposed' and m.expires_at > now())
       or (m.status = 'running' and m.claimed_at < now() - interval '2 minutes'))
  returning to_jsonb(m) into v;
  return v;
end $$;

-- ERRATA 78 (a), the last instant: a job a Muse booking card makes (its « Réserver »: `book_job` as the person, with
-- Muse's headers) is checked once more right before it is written, under the claim's lock of that customer: a job of that
-- customer made by anyone since the claim (the same car or none named) refuses it (`booked`), nothing is made. Every
-- other job of a customer written by a person takes the same locks (his file's, his number's): one at a time with a Muse
-- booking of that customer; nothing else changes for it. The server's own writes (a restore…) take none.
create or replace function public.muse_book_guard(p_customer uuid, p_ref uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare a record; k text; d text; seen jsonb;
begin
  if p_customer is null then return; end if;
  if p_ref is not null then
    select m.id, m.kind, m.target, m.args into a from public.muse_actions m where m.id = p_ref;
    if found and a.kind in ('booking', 'chat_booking', 'auto_booking') then
      k := public.muse_book_key(a.kind, a.target, a.args);
      if k is not null then perform pg_advisory_xact_lock(hashtextextended(k, 0)); end if;
      perform public.muse_number_lock(coalesce(a.target->>'customer_id', a.args->>'customer_id'));
      seen := public.muse_book_seen(a.id);
      if coalesce((seen->>'blocks')::boolean, false) then
        perform public.fail('booked', 'Ce client a déjà été réservé après cette carte.');
      end if;
      return;
    end if;
    -- a walk-in (the customer is here now): never a second job of his today, the same car or none named — ERRATA 92: of
    -- any file with his number, so his number's lock too, after the file's (muse_claim's order)
    if found and a.kind = 'walk_in' then
      perform pg_advisory_xact_lock(hashtextextended('muse:book:' || p_customer::text, 0));
      perform public.muse_number_lock(p_customer::text);
      if public.muse_coming_job(p_customer, case when a.args->>'vehicle_id' ~* '^[0-9a-f-]{36}$' then (a.args->>'vehicle_id')::uuid end, null, true) is not null then
        perform public.fail('has_job', 'Ce client a déjà un rendez-vous aujourd’hui.');
      end if;
      return;
    end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('muse:book:' || p_customer::text, 0));
  select c.phone_digits into d from public.customers c where c.id = p_customer;
  if d is not null then perform pg_advisory_xact_lock(hashtextextended('muse:book:n:' || d, 0)); end if;
end $$;

-- ERRATA 96 (round 16), the last instant of the two UPDATEs that give a customer an appointment: « Remettre comme avant »
-- (job_step reopen: a cancelled or no-show job booked again) and a job put in another customer's name (job_customer). The
-- appointment's block, then the customer's file, then his number (book_job's order, and muse_claim's: the file, then the
-- number); then a Muse change (a `cancel` card putting the job back, a `job_change` card) is checked once more under them,
-- as the walk-in is: another coming appointment of his — of any file with his number, the same car or none named
-- (muse_coming_job; for a `job_change` the car its card named, as its step reads it) — refuses it (`has_job`). A person's
-- own change takes the same locks and is never refused: one at a time with a Muse booking of that customer, which then sees
-- it. The server's own writes take none. job_customer asks it BEFORE it takes the appointment's row (a booking of that
-- number that re-plans the rest of the day may be waiting on that row: never the other way round); jobs_via asks it at the
-- write (job_step's reopen already holds the block, taken before the row since ERRATA 100, job_locks below, and the row: a
-- cancelled job's, which nobody holding a file or a number waits on).
create or replace function public.muse_job_guard(p_job uuid, p_customer uuid, p_vehicle uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_day date; v_block text; v_ref uuid; a record; v_car uuid;
begin
  if p_customer is null or coalesce(current_setting('role', true), '') not in ('authenticated', 'anon') then return; end if;
  select x.day, x.block into v_day, v_block from public.jobs x where x.id = p_job;
  if v_day is not null and v_block is not null then perform public.lock_block(v_day, v_block); end if;
  perform pg_advisory_xact_lock(hashtextextended('muse:book:' || p_customer::text, 0));
  perform public.muse_number_lock(p_customer::text);
  v_ref := public.muse_via_ref();
  if v_ref is null then return; end if;
  select m.kind, m.args into a from public.muse_actions m where m.id = v_ref;
  if not found or a.kind not in ('cancel', 'job_change') then return; end if;
  v_car := case when a.kind = 'job_change'
                then case when a.args->>'vehicle_id' ~* '^[0-9a-f-]{36}$' then (a.args->>'vehicle_id')::uuid end
                else p_vehicle end;
  if public.muse_coming_job(p_customer, v_car, p_job, false) is not null then
    perform public.fail('has_job', 'Ce client a déjà un rendez-vous à venir.');
  end if;
end $$;

-- job_customer (Part 24 nonies, 20261110000200_job_customer.sql) as it was, with ERRATA 96's locks first: the appointment's
-- block, the new customer's file and number, a Muse change checked under them (muse_job_guard), before the row is taken.
create or replace function public.job_customer(p_op uuid, p_job uuid, p_customer uuid, p_vehicle uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_done jsonb := public.op_done(p_op); j record; c record; v_car uuid := p_vehicle; v_links int;
begin
  if v_done is not null then return v_done; end if;
  if not public.is_staff() then perform public.fail('not_allowed', 'Connecte-toi avec ton compte de l’équipe.'); end if;
  -- ERRATA 100: the switch's lock and the appointment's block first (job_locks: a move meanwhile → `changed`), as every
  -- path that touches an appointment
  perform public.job_locks(p_job, 'customer');
  -- ERRATA 96: one at a time with every booking of the new customer (his file, his number), BEFORE the appointment's row
  perform public.muse_job_guard(p_job, p_customer, p_vehicle);
  select * into j from public.jobs where id = p_job and deleted_at is null for update;
  if not found or not public.job_id_visible(j.id) then perform public.fail('not_found', 'Ce rendez-vous n’existe plus (ou tu n’y as pas accès).'); end if;
  if not (public.can('book') or (public.has_role('mechanic') and j.truck_id is not null and j.truck_id = any(public.my_truck_ids()))) then
    perform public.fail('not_allowed', 'Tu ne peux pas changer ce rendez-vous. Parle au propriétaire.');
  end if;
  if j.status <> 'booked' then perform public.fail('started', 'Le client ne change plus une fois le camion parti : annule et réserve pour le bon client.'); end if;
  if exists (select 1 from public.invoices v where v.job_id = j.id and v.deleted_at is null and v.status not in ('draft', 'void')) then
    perform public.fail('invoice_done', 'La facture est déjà terminée : annule-la d’abord.');
  end if;
  select * into c from public.customers where id = p_customer and deleted_at is null;
  if not found or not public.customer_visible(p_customer) then perform public.fail('no_customer', 'Choisis le client.'); end if;
  if p_customer = j.customer_id then perform public.fail('same', 'C’est déjà le client de ce rendez-vous.'); end if;
  if v_car is not null and not exists (select 1 from public.vehicles v where v.id = v_car and v.customer_id = p_customer and v.deleted_at is null) then
    perform public.fail('bad_vehicle', 'Ce véhicule n’est pas à ce client.');
  end if;
  if v_car is null and (select count(*) from public.vehicles v where v.customer_id = p_customer and v.deleted_at is null) = 1 then
    select v.id into v_car from public.vehicles v where v.customer_id = p_customer and v.deleted_at is null;
  end if;

  update public.jobs set customer_id = p_customer, vehicle_id = v_car,
    address = c.address, unit = c.unit, postal_code = c.postal_code, lat = c.lat, lng = c.lng,
    confirm_sent_at = null,
    waiver_signed_at = null, waiver_signer = null, waiver_version = null, waiver_attachment = null,
    estimate_signed_at = null, estimate_signer = null, estimate_attachment = null, estimate_cents = null
  where id = j.id;
  update public.invoices set customer_id = p_customer where job_id = j.id and status = 'draft' and deleted_at is null;
  update public.public_links set revoked_at = now() where job_id = j.id and revoked_at is null;
  get diagnostics v_links = row_count;
  insert into public.activity (actor, entity, entity_id, action, data)
  values (auth.uid(), 'job', j.id, 'customer_changed', jsonb_build_object('from', j.customer_id, 'to', p_customer,
    'vehicle_from', j.vehicle_id, 'vehicle_to', v_car, 'links_closed', v_links, 'signature_removed', j.waiver_signed_at is not null or j.estimate_signed_at is not null));
  return public.op_save(p_op, 'job_customer', jsonb_build_object('ok', true, 'vehicle_id', v_car, 'rows', jsonb_build_object(
    'jobs', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.jobs x where x.id = j.id),
    'invoices', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.invoices x where x.job_id = j.id))));
end $$;

-- ERRATA 100 (round 17): ONE order of the locks for every path that touches an appointment — the switch between blocks and
-- windows (shared, as every planner takes it first), the appointment's block (and the blocks after it that its re-plan
-- takes, morning → evening), the customer's file, his number, THEN the appointment's row. book_job, web_book, move_job
-- (lock_two), set_stop_order, day_order_core, set_job_duration, lock_windows_core and job_customer (ERRATA 96) already went
-- that way; job_step's « Annuler », « Client absent » and « Remettre à l'agenda » took the row first and the block after
-- (replan_block_safe, lock_block), while a booking, a move or a change of customer of that block holds the block and
-- re-plans that row: each waited on the other until PostgreSQL stopped one (verify16 V16-6, V16-8: « Annuler » 500 40P01).
-- They now ask job_locks before the row: the switch, the block(s). The block is the one the appointment has once its lock
-- is held (every move takes it first); moved meanwhile → `changed`, the words of set_job_duration and move_job. The one
-- place where a file and a number come after a row: « Remettre à l'agenda » (its row is a cancelled job's, which no plan
-- and no booking ever waits on; below).
-- What cannot take this order: an UPDATE statement of an appointment's position (the app's « Modifier » of its address, a
-- position found, Muse's address card) locks its row before its trigger re-plans the block, and so does a work line for the
-- tire machine (its foreign key holds the job's row): ERRATA 105 below makes such a deadlock harmless.
create or replace function public.job_locks(p_job uuid, p_what text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare v_day date; v_block text; d2 date; b2 text; x record;
begin
  perform pg_advisory_xact_lock_shared(hashtext('windows_switch'));
  select j.day, j.block into v_day, v_block from public.jobs j where j.id = p_job and j.deleted_at is null;
  if not found or v_day is null or v_block is null then return; end if;   -- the step says it is gone
  perform public.lock_block(v_day, v_block);
  -- « Annuler », « Client absent »: the blocks after it are planned again from where the truck now ends (job_step)
  if p_what in ('cancel', 'no_show') then
    for x in select b.key from public.blocks() b where b.pos > public.block_pos(v_block) order by b.pos loop
      if public.block_open(v_day, x.key) then perform public.lock_block(v_day, x.key); end if;
    end loop;
  end if;
  -- « Remettre à l'agenda »: its file and its number stay at the write (muse_job_guard, round 16): the job is cancelled,
  -- in no plan, so nobody holding a file or a number ever waits on its row (V15-6: a booking of that number made while the
  -- reopen waits on the row is never held up by it, and the reopen is then refused `has_job`)
  select j.day, j.block into d2, b2 from public.jobs j where j.id = p_job;
  if (d2, b2) is distinct from (v_day, v_block) then
    perform public.fail('changed', 'Ce rendez-vous vient d’être déplacé par quelqu’un d’autre. Rouvre-le et recommence.');
  end if;
end $$;
revoke all on function public.job_locks(uuid, text) from public, anon, authenticated;

-- job_step (its live text, Part 26's): the steps that plan the day again take job_locks before the appointment's row
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.job_step(uuid, uuid, text, jsonb)'::regprocedure);
  if position('public.job_locks(' in d) > 0 then return; end if;   -- already so (the file run again on a test copy)
  n := replace(d, '  select * into j from public.jobs where id = p_job and deleted_at is null for update;',
    '  -- ERRATA 100: « Annuler », « Client absent », « Remettre à l''agenda »: the switch and the block(s) THEN the row
  -- (job_locks), as book_job, move_job and job_customer — never the row first
  if p_action in (''cancel'', ''no_show'', ''reopen'') then perform public.job_locks(p_job, p_action); end if;
  select * into j from public.jobs where id = p_job and deleted_at is null for update;');
  if n = d then raise exception 'job_step: the line to change was not found'; end if;
  execute n;
end $$;

-- job_items_machine (Part 24 terdecies, its live text): work for the tire machine on an appointment booked on the car plans
-- its block again — the block's lock is taken BEFORE the appointment's row is written (ERRATA 100), not after
create or replace function public.job_items_machine() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_job uuid := coalesce(new.job_id, old.job_id); v_need boolean; j record;
begin
  select exists (select 1 from public.job_items i left join public.services s on s.id = i.service_id
    where i.job_id = v_job and i.deleted_at is null and i.status not in ('declined', 'removed')
      and (public.words_need_machine(i.description) or coalesce(s.needs_machine, false))) into v_need;
  select * into j from public.jobs where id = v_job;
  if found and j.needs_machine is distinct from v_need then
    if v_need and j.status = 'booked' and j.deleted_at is null and public.block_open(j.day, j.block)
       and exists (select 1 from public.trucks tr where tr.id = j.truck_id and not tr.tire_machine) then
      perform public.lock_block(j.day, j.block);
    end if;
    update public.jobs set needs_machine = v_need where id = v_job;
    -- booked on the car and now it needs the machine: the block is planned again (a started block is left alone)
    if v_need and j.status = 'booked' and j.deleted_at is null
       and exists (select 1 from public.trucks tr where tr.id = j.truck_id and not tr.tire_machine) then
      update public.jobs set truck_pinned = false where id = v_job;
      perform public.replan_block(j.day, j.block);
    end if;
  end if;
  return null;
end $$;
revoke all on function public.job_items_machine() from public, anon, authenticated;

-- ERRATA 105 (round 18): a deadlock never reaches a person nor Muse. One order of the locks (round 17) cannot cover the
-- writes that lock an appointment's row BEFORE their trigger asks its block — an UPDATE of its position (the app's
-- « Modifier » of the address, Muse's address card, a customer's new address: jobs_replan_on_position,
-- customers_replan_on_position) and a work line for the tire machine (its foreign key holds the job's row, then
-- job_items_machine asks the block): PostgreSQL then stops one side of the cycle (40P01). So every write that can meet
-- another on one block is made harmless instead, in two ways:
--   1. the person's job writes — book_job, job_step (« Annuler », « Client absent », « Remettre à l'agenda »…), move_job
--      (« Déplacer », both versions), job_customer, set_job_duration, set_stop_order, day_order_save (« Réorganiser »),
--      lock_windows — and the online booking (web_book) try their whole work again when PostgreSQL stops them (40P01, or
--      40001), at most twice, after a short random wait (20 to 100 ms); everything the stopped try did is undone first
--      (a sub-block: its writes, its locks — the block is let go — and its op claim), so nothing is ever made twice. Still
--      stopped the third time: the same error as before, the caller's usual « réessaie »;
--   2. the three triggers that hold a row before they ask a block (jobs_replan_on_position, customers_replan_on_position,
--      job_items_machine) ask it PATIENTLY (`garage.patient`, lock_block below): while the block is taken they look again
--      every 5 ms, never waiting in line for it, and once someone waits on their row they wait for the block the usual
--      way, 30 ms later. PostgreSQL looks for a deadlock once per wait, 1 s after it starts, and stops the one that looks:
--      the other side, waiting first, is the one stopped — a write of (1), which tries again by itself — and the
--      row-first write (a PATCH the server cannot try again) goes through. Still taken after 5 s with nobody waiting on
--      its row: the usual wait. Stopped all the same: asked again AT ONCE, twice at most.
-- The functions keep their text: it runs as a block of its own inside the retry (its variables new at each try). Muse's
-- server and the app also send a write stopped this way again, twice at most (muse/again.ts, src/data/client.ts `ask`).
create or replace function public.lock_block(p_day date, p_block text) returns void
language plpgsql set search_path = public, extensions as $$
declare k int := hashtext('block:' || p_day::text || ':' || p_block); t0 timestamptz; v_ctx text;
begin
  -- the usual way (every planner): wait for the block
  if coalesce(current_setting('garage.patient', true), '') <> 'on' then perform pg_advisory_xact_lock(k); return; end if;
  -- ERRATA 108: « on » counts only while one of the three row-first triggers is running (it sets it at its start, as a
  -- function's own SET did: a database without the right to store a setting on a function — live — cannot do that)
  get diagnostics v_ctx = pg_context;
  if v_ctx !~ '(jobs_replan_on_position|customers_replan_on_position|job_items_machine)\(\)' then
    perform pg_advisory_xact_lock(k); return;
  end if;
  -- ERRATA 105, patiently (a write that already holds a row): see above
  t0 := clock_timestamp();
  loop
    if pg_try_advisory_xact_lock(k) then return; end if;
    if exists (select 1 from pg_locks w join pg_locks m on m.locktype = 'transactionid' and m.transactionid = w.transactionid
               where m.pid = pg_backend_pid() and m.granted and w.locktype = 'transactionid' and not w.granted)
       or clock_timestamp() - t0 > interval '5 seconds' then
      if clock_timestamp() - t0 <= interval '5 seconds' then perform pg_sleep(0.03); end if;
      perform pg_advisory_xact_lock(k);
      return;
    end if;
    perform pg_sleep(0.005);
  end loop;
end $$;
do $$
declare
  f regprocedure; src text; d text; n text; wait boolean;
  person text[] := array['public.book_job(uuid,jsonb,jsonb)', 'public.job_step(uuid,uuid,text,jsonb)',
    'public.move_job(uuid,uuid,date,text,uuid,integer,boolean)', 'public.move_job(uuid,uuid,date,text,uuid,integer,boolean,jsonb)',
    'public.job_customer(uuid,uuid,uuid,uuid)', 'public.set_job_duration(uuid,uuid,integer)',
    'public.set_stop_order(uuid,uuid,date,text,uuid[])', 'public.day_order_save(uuid,date,jsonb,uuid[],jsonb,boolean,jsonb)',
    'public.lock_windows(uuid,date)', 'public.web_book(jsonb)'];
  rowfirst text[] := array['public.jobs_replan_on_position()', 'public.customers_replan_on_position()', 'public.job_items_machine()'];
begin
  foreach f in array (person || rowfirst)::regprocedure[] loop
    select p.prosrc into src from pg_proc p where p.oid = f;
    if position('ERRATA 105' in src) > 0 then continue; end if;   -- already so (the file run again on a test copy)
    if src !~ '^\s*declare\s' and src !~ '^\s*begin\s' then raise exception '%: a body this file cannot wrap', f; end if;
    wait := f = any(person::regprocedure[]);
    n := E'\ndeclare v_tries_105 int := 0;\nbegin\n'
      || case when wait
           then E'  -- ERRATA 105: stopped by PostgreSQL in a deadlock (40P01) or a conflict (40001), the whole work is tried again\n'
             || E'  -- (what the stopped try did undone first), at most twice, after 20 to 100 ms; the third time, the error as before\n'
           else E'  perform set_config(''garage.patient'', ''on'', true);   -- ERRATA 108: patient from its start (lock_block)\n'
             || E'  -- ERRATA 105: this write holds its row before it asks the block, so it asks it patiently (garage.patient,\n'
             || E'  -- lock_block: the other side is the one PostgreSQL stops, and it tries again by itself); stopped all the same\n'
             || E'  -- (40P01), it asks again at once, at most twice\n' end
      || E'  loop\n    begin\n'
      || rtrim(src) || E';\n'
      || E'      exit;\n'
      || case when wait
           then E'    exception when deadlock_detected or serialization_failure then\n'
             || E'      v_tries_105 := v_tries_105 + 1;\n      if v_tries_105 > 2 then raise; end if;\n'
             || E'      perform pg_sleep(0.02 + random() * 0.08);\n'
           else E'    exception when deadlock_detected then\n'
             || E'      v_tries_105 := v_tries_105 + 1;\n      if v_tries_105 > 2 then raise; end if;\n'
             || E'      perform set_config(''garage.patient'', ''now'', true);   -- asked again at once\n' end
      || E'    end;\n  end loop;\n'
      || case when f::text like '%()' then E'  return null;\n' else '' end
      || E'end ';
    d := pg_get_functiondef(f);
    if (length(d) - length(replace(d, src, ''))) <> length(src) then raise exception '%: its text found % times', f, (length(d) - length(replace(d, src, ''))) / length(src); end if;
    execute replace(d, src, n);
  end loop;
  -- ERRATA 108: no « alter function … set garage.patient »: live's database refuses to store a custom setting on a
  -- function (42501, its trial of 2026-12-13); each of the three sets it itself at its start (above)
end $$;

-- One at a time (§13): the lease of a key for p_sec seconds (1 s to 1 day). Taken when nobody holds it, when its time is
-- over (« until » reached: muse_free sets it to now), or by the same holder again (renewed). True = taken.
create or replace function public.muse_take(p_key text, p_holder uuid, p_sec int) returns boolean
language plpgsql volatile set search_path = public as $$
begin
  if coalesce(p_key, '') = '' or p_holder is null then return false; end if;
  insert into public.muse_leases (key, holder, until)
  values (p_key, p_holder, now() + make_interval(secs => least(greatest(coalesce(p_sec, 1), 1), 86400)))
  on conflict (key) do update set holder = excluded.holder, until = excluded.until
   where public.muse_leases.until <= now() or public.muse_leases.holder = excluded.holder;
  return found;
end $$;

-- the lease given back, by its holder only. True = it was his and still running.
create or replace function public.muse_free(p_key text, p_holder uuid) returns boolean
language plpgsql volatile set search_path = public as $$
begin
  update public.muse_leases set until = now() where key = p_key and holder = p_holder and until > now();
  return found;
end $$;

-- a change request's state, set by the developer (Claude Code sessions, through the database: §22.4, open question 8)
create or replace function public.muse_request_status(p_id uuid, p_status text, p_dev_notes text) returns jsonb
language plpgsql volatile set search_path = public as $$
declare v jsonb;
begin
  if p_status is null or p_status not in ('nouvelle', 'en_cours', 'faite', 'refusee') then
    perform public.fail('bad_args', 'Statut inconnu : nouvelle, en_cours, faite ou refusee.');
  end if;
  update public.muse_requests r set status = p_status, dev_notes = coalesce(p_dev_notes, r.dev_notes), updated_at = now(),
         done_at = case when p_status in ('faite', 'refusee') then now() end
   where r.id = p_id
  returning to_jsonb(r) into v;
  if v is null then perform public.fail('not_found', 'Cette demande de changement n’existe pas.'); end if;
  return v;
end $$;

revoke all on function public.muse_claim(uuid, uuid), public.muse_take(text, uuid, int), public.muse_free(text, uuid),
  public.muse_request_status(uuid, text, text), public.muse_book_key(text, jsonb, jsonb), public.muse_book_seen(uuid),
  public.muse_book_check(uuid, uuid), public.muse_book_guard(uuid, uuid), public.muse_coming_job(uuid, uuid, uuid, boolean),
  public.muse_number_lock(text), public.muse_job_guard(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.muse_claim(uuid, uuid), public.muse_take(text, uuid, int), public.muse_free(text, uuid),
  public.muse_request_status(uuid, text, text), public.muse_book_key(text, jsonb, jsonb), public.muse_book_seen(uuid),
  public.muse_book_check(uuid, uuid), public.muse_coming_job(uuid, uuid, uuid, boolean), public.muse_number_lock(text) to service_role;

-- ───────────────────────────── the admin (Hassan's account only, §22.1) ─────────────────────────────
create or replace function public.muse_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.uid() is not null and public.is_owner()
    and auth.uid()::text = (select s.muse->>'admin_staff' from public.settings s where s.id = 1), false)
$$;

-- health, read only (§22.3): each answers { available, … }; the admin only
create or replace function public.muse_health_backups() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.muse_is_admin() then perform public.fail('not_admin', 'Seul le compte de Hassan voit la santé de l’app avec Muse.'); end if;
  return jsonb_build_object('available', true, 'runs', coalesce((
    select jsonb_agg(jsonb_build_object('at', r.at, 'ok', r.ok, 'tables', r.tables, 'rows', r.rows, 'commit', r.commit, 'source', r.source)
                     order by r.at desc)
      from (select * from public.ops_backup_runs order by at desc limit 14) r), '[]'::jsonb));
end $$;

create or replace function public.muse_health_cron() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.muse_is_admin() then perform public.fail('not_admin', 'Seul le compte de Hassan voit la santé de l’app avec Muse.'); end if;
  if to_regclass('cron.job') is null or to_regclass('cron.job_run_details') is null then
    return jsonb_build_object('available', false);
  end if;
  begin
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object('name', j.jobname, 'schedule', j.schedule, 'active', j.active,
        'runs', coalesce((select jsonb_agg(jsonb_build_object('status', d.status, 'start', d.start_time, 'end', d.end_time,
                                   'message', left(d.return_message, 200)) order by d.start_time desc nulls last)
                            from (select * from cron.job_run_details x where x.jobid = j.jobid
                                   order by x.start_time desc nulls last limit 3) d), '[]'::jsonb))
        order by j.jobname), '[]'::jsonb)
      from cron.job j $q$ into v;
  exception when insufficient_privilege or undefined_table or undefined_column then
    return jsonb_build_object('available', false);
  end;
  return jsonb_build_object('available', true, 'jobs', v);
end $$;

create or replace function public.muse_health_recon() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.muse_is_admin() then perform public.fail('not_admin', 'Seul le compte de Hassan voit la santé de l’app avec Muse.'); end if;
  return jsonb_build_object('available', true,
    'runs', coalesce((select jsonb_agg(jsonb_build_object('day', r.day, 'status', r.status, 'counts', r.counts) order by r.day desc)
                        from (select * from public.ops_recon_runs order by day desc limit 7) r), '[]'::jsonb),
    'findings', coalesce((select jsonb_agg(jsonb_build_object('check', f.check_id, 'severity', f.severity, 'message_fr', f.message_fr,
                                  'last_day', f.last_day) order by f.severity, f.last_day desc)
                            from (select * from public.ops_recon_findings where state = 'open' and severity in ('bad', 'warn')
                                   order by severity, last_day desc limit 30) f), '[]'::jsonb));
end $$;

create or replace function public.muse_health_migrations() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.muse_is_admin() then perform public.fail('not_admin', 'Seul le compte de Hassan voit la santé de l’app avec Muse.'); end if;
  if to_regclass('supabase_migrations.schema_migrations') is null then return jsonb_build_object('available', false); end if;
  begin
    -- to_jsonb: an older table without « name » still answers (the name is then null)
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object('version', m->>'version', 'name', m->>'name') order by m->>'version' desc), '[]'::jsonb)
        from (select to_jsonb(s) m from supabase_migrations.schema_migrations s order by s.version desc limit 30) x $q$ into v;
  exception when insufficient_privilege or undefined_table or undefined_column then
    return jsonb_build_object('available', false);
  end;
  return jsonb_build_object('available', true, 'migrations', v);
end $$;

-- ───────────────────────────── an area's point (§7.5) ─────────────────────────────
-- The median position of OUR customers in that city (its name folded: case, accents, dashes) or that postal area (the 3
-- first characters), among those the person may see (security INVOKER: his own row rules), { lat, lng, n }; null under 3.
create or replace function public.muse_area_point(p_city text, p_fsa text) returns jsonb
language sql stable set search_path = public as $$
  with w as (
    select nullif(trim(regexp_replace(lower(translate(coalesce(p_city, ''),
             'ÀÂÄÁÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝàâäáãåçéèêëíìîïñóòôöõúùûüýÿ', 'AAAAAACEEEEIIIINOOOOOUUUUYaaaaaaceeeeiiiinooooouuuuyy')),
             '[^a-z0-9]+', ' ', 'g')), '') as city,
           case when upper(regexp_replace(coalesce(p_fsa, ''), '\s', '', 'g')) ~ '^[A-Z][0-9][A-Z]$'
                then upper(regexp_replace(p_fsa, '\s', '', 'g')) end as fsa
  ), c as (
    select cu.lat, cu.lng
      from public.customers cu, w
     where cu.deleted_at is null and cu.lat is not null and cu.lng is not null
       and ((w.city is not null and trim(regexp_replace(lower(translate(coalesce(cu.city, ''),
               'ÀÂÄÁÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝàâäáãåçéèêëíìîïñóòôöõúùûüýÿ', 'AAAAAACEEEEIIIINOOOOOUUUUYaaaaaaceeeeiiiinooooouuuuyy')),
               '[^a-z0-9]+', ' ', 'g')) = w.city)
         or (w.fsa is not null and upper(left(regexp_replace(coalesce(cu.postal_code, ''), '[^A-Za-z0-9]', '', 'g'), 3)) = w.fsa))
  )
  select case when count(*) >= 3 then jsonb_build_object(
           'lat', percentile_cont(0.5) within group (order by c.lat),
           'lng', percentile_cont(0.5) within group (order by c.lng),
           'n', count(*)) end
    from c
$$;

-- a point Photon gave: inside the garage's area (web_in_area, the server's own: max_km from « Départ des camions »)
create or replace function public.muse_in_area(p_lat double precision, p_lng double precision) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.web_in_area(p_lat, p_lng), false)
$$;

revoke all on function public.muse_is_admin(), public.muse_health_backups(), public.muse_health_cron(), public.muse_health_recon(),
  public.muse_health_migrations(), public.muse_area_point(text, text), public.muse_in_area(double precision, double precision)
  from public, anon;
grant execute on function public.muse_is_admin(), public.muse_health_backups(), public.muse_health_cron(), public.muse_health_recon(),
  public.muse_health_migrations(), public.muse_area_point(text, text), public.muse_in_area(double precision, double precision)
  to authenticated, service_role;

-- ───────────────────────────── the nightly backup says where it comes from ─────────────────────────────
-- the GitHub ticket's event_name: « schedule » = the nightly schedule, « workflow_dispatch » = run by hand; null = before Part 31
alter table public.ops_backup_runs add column if not exists source text check (source is null or length(source) <= 40);
