-- Part 31 (Muse) on today's live database: THE TRY (everything is undone; the expected answer is the error « ESSAI OK … »).
-- Replace <C> (the pushed release commit, C31) and <SHA256> (shasum -a 256 of 20261210000100_muse.sql at <C>).
-- Before: Part 29 is there (20261122000200), Part 31 is not. Then, in ONE transaction always undone: the file downloaded and
-- checked, lock_timeout 5 s, the counts of customers, appointments, invoices, payments and history taken, the migration
-- applied, the same counts again (it writes no row: they must be the same), the six muse_* tables there with their row
-- security on and closed to the app and to the public key, the three triggers there, Muse OFF with no admin and no pilot
-- account, the server's own operations closed to the app, and the guard tried once: the pilot's mode « off » → « on » is
-- stored « shadow ». « ARRÊT : … » or any other error: stop, nothing changed.
do $do$
declare r record; body text; sha text; v_c0 jsonb; v_c1 jsonb; v_m jsonb; v_n int; v_open jsonb;
begin
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261122000200') then
    raise exception 'ARRÊT : la Partie 29 (20261122000200) n''est pas en ligne : elle passe avant';
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261210000100') then
    raise exception 'ARRÊT : la Partie 31 (20261210000100) est déjà en ligne';
  end if;
  select * into r from extensions.http_get('https://raw.githubusercontent.com/hostnextline/garage2.0/<C>/supabase/migrations/20261210000100_muse.sql');
  if r.status <> 200 then raise exception 'téléchargement : %', r.status; end if;
  body := r.content;
  sha := encode(extensions.digest(convert_to(body, 'UTF8'), 'sha256'), 'hex');
  if sha <> '<SHA256>' then raise exception 'sha différent : %', sha; end if;
  perform set_config('lock_timeout', '5s', true);
  v_c0 := jsonb_build_object('clients', (select count(*) from public.customers), 'rendez_vous', (select count(*) from public.jobs),
    'factures', (select count(*) from public.invoices), 'paiements', (select count(*) from public.payments),
    'historique', (select count(*) from public.activity));
  execute body;
  v_c1 := jsonb_build_object('clients', (select count(*) from public.customers), 'rendez_vous', (select count(*) from public.jobs),
    'factures', (select count(*) from public.invoices), 'paiements', (select count(*) from public.payments),
    'historique', (select count(*) from public.activity));
  if v_c1 is distinct from v_c0 then raise exception 'ARRÊT : les nombres ont changé : % → %', v_c0, v_c1; end if;
  -- the six tables: row security on, no policy, closed to the app and to the public key
  select count(*)::int into v_n from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relrowsecurity
     and c.relname in ('muse_questions', 'muse_actions', 'muse_leases', 'muse_areas', 'muse_requests', 'muse_request_shots')
     and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname);
  if v_n <> 6 then raise exception 'ARRÊT : % tables muse_* sur 6 ont leur sécurité par ligne sans règle', v_n; end if;
  select coalesce(jsonb_agg(c.relname::text order by c.relname), '[]'::jsonb) into v_open from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'muse\_%'
     and (has_table_privilege('authenticated', c.oid, 'select') or has_table_privilege('anon', c.oid, 'select')
       or has_table_privilege('authenticated', c.oid, 'insert') or has_table_privilege('anon', c.oid, 'insert'));
  if jsonb_array_length(v_open) > 0 then raise exception 'ARRÊT : ouvertes à l''app : %', v_open; end if;
  -- the three triggers
  select count(*)::int into v_n from pg_trigger t join pg_class c on c.oid = t.tgrelid
   where not t.tgisinternal and c.relnamespace = 'public'::regnamespace and t.tgenabled = 'O'
     and (c.relname, t.tgname) in (('activity', 'activity_via'), ('jobs', 'jobs_via'), ('settings', 'settings_muse_guard'));
  if v_n <> 3 then raise exception 'ARRÊT : % déclencheurs de la Partie 31 sur 3', v_n; end if;
  -- inert: Muse off, nobody is its admin, no pilot account, the pilot off
  v_m := (select s.muse from public.settings s where s.id = 1);
  if coalesce((v_m->>'on')::boolean, true) or (v_m->>'admin_staff') is not null or (v_m #>> '{chat,bot_staff}') is not null
     or (v_m #>> '{chat,auto,mode}') is distinct from 'off' then
    raise exception 'ARRÊT : Muse n''est pas éteinte et vide : %', v_m;
  end if;
  -- the server's own operations: never the app's
  if has_function_privilege('authenticated', 'public.muse_claim(uuid, uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.muse_take(text, uuid, integer)', 'execute')
     or has_function_privilege('authenticated', 'public.muse_free(text, uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.muse_request_status(uuid, text, text)', 'execute')
     or has_function_privilege('anon', 'public.muse_is_admin()', 'execute') then
    raise exception 'ARRÊT : une opération du serveur est ouverte à l''app';
  end if;
  -- the guard, once: the pilot's first switch-on is « Essai »
  update public.settings set muse = jsonb_set(muse, '{chat,auto,mode}', '"on"') where id = 1;
  if (select s.muse #>> '{chat,auto,mode}' from public.settings s where s.id = 1) is distinct from 'shadow' then
    raise exception 'ARRÊT : le garde ne met pas « Essai » d''abord';
  end if;
  raise exception 'ESSAI OK : muse (rien n''est gardé) ; 6 tables fermées à l''app, 3 déclencheurs, Muse éteinte sans admin ni pilote, le pilote passe par « Essai » ; nombres inchangés : %', v_c1;
end $do$;
