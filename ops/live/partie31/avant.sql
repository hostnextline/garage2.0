-- Part 31 (Muse), BEFORE (read only; ONE answer, JSON): where live stands before anything of Part 31 is done.
--   migrations        the three newest versions (expected: 20261122000200 first — Part 29 —, nothing of 20261210…)
--   partie29_la / partie31_la / partie31bis_la
--   tables_muse       the muse_* tables already there (expected: none)
--   colonnes          activity.via / via_ref, jobs.via, settings.muse, ops_backup_runs.source already there (expected: none)
--   questions_hermes  how many questions Hermes kept (they stay in the backups; its table goes at step 9, with Hassan's go)
--   cles_hermes       the rows of « secrets » Hermes used: their NAMES only, never a value (they go at step 9 too)
--   sauvegardes       the three newest backups (at, ok, tables, rows, commit): step 1's manual one must be the newest
select jsonb_build_object(
  'migrations', (select coalesce(jsonb_agg(m.version order by m.version desc), '[]'::jsonb)
                   from (select version from supabase_migrations.schema_migrations order by version desc limit 3) m),
  'partie29_la', exists (select 1 from supabase_migrations.schema_migrations where version = '20261122000200'),
  'partie31_la', exists (select 1 from supabase_migrations.schema_migrations where version = '20261210000100'),
  'partie31bis_la', exists (select 1 from supabase_migrations.schema_migrations where version = '20261210000200'),
  'tables_muse', (select coalesce(jsonb_agg(c.relname::text order by c.relname), '[]'::jsonb)
                    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname like 'muse\_%'),
  'colonnes', (select coalesce(jsonb_agg(c.table_name || '.' || c.column_name order by c.table_name, c.column_name), '[]'::jsonb)
                 from information_schema.columns c
                where c.table_schema = 'public'
                  and ((c.table_name in ('activity', 'jobs') and c.column_name in ('via', 'via_ref'))
                    or (c.table_name = 'settings' and c.column_name = 'muse')
                    or (c.table_name = 'ops_backup_runs' and c.column_name = 'source'))),
  -- counted by its text: this file still reads (null) once the table is gone
  'questions_hermes', case when to_regclass('public.hermes_questions') is not null
                        then (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.hermes_questions', false, true, '')))[1]::text::int end,
  'cles_hermes', (select coalesce(jsonb_agg(s.key order by s.key), '[]'::jsonb) from public.secrets s where s.key like 'hermes%'),
  'sauvegardes', (select coalesce(jsonb_agg(jsonb_build_object('at', b.at, 'ok', b.ok, 'tables', b.tables, 'rows', b.rows, 'commit', b.commit) order by b.at desc), '[]'::jsonb)
                    from (select * from public.ops_backup_runs order by at desc limit 3) b)
) as avant;
