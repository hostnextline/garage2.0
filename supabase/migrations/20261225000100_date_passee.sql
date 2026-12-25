-- Part 32 « N'importe quelle date » (Hassan, 2026-12-25: « make it able to take an apt any date (including past dates) »).
-- 1. book_past(op, job, items): an appointment on a day already gone, written down after the fact. It is a record, not a
--    plan: no route is counted, no other appointment moves, no truck's hours are asked (a closed day is fine) and nothing
--    is owed to the customer (tell_state is null for a past day; the app sends no text). `job.at` = the minute he came
--    (0 to 1439). The rights are book_job's. Today and the coming days stay book_job's: refused here (not_past).
--    The row says by itself it was written after: created_at is later than its day (the app: domain/jobs/after.ts).
-- 2. The coming days: « Réserver jusqu'à » goes from the default 120 days to a year (the most the setting allows;
--    changed as before in Réglages → Réservations). A garage already further stays as it is.
-- No function of before is changed: a phone still on yesterday's app works the same.

create or replace function public.book_past(p_op uuid, p_job jsonb, p_items jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_done jsonb; v_res jsonb; it jsonb; k int := 0;
  v_id uuid := coalesce(nullif(p_job->>'id', '')::uuid, gen_random_uuid());
  v_day date := nullif(p_job->>'day', '')::date;
  v_at int := nullif(p_job->>'at', '')::int;
  v_truck uuid := nullif(p_job->>'truck_id', '')::uuid;
  v_cust uuid := nullif(p_job->>'customer_id', '')::uuid;
  v_quote uuid := nullif(p_job->>'quote_id', '')::uuid;
  v_block text; v_ws int; v_we int; v_dur int; v_wm boolean;
begin
  v_done := public.op_begin(p_op, 'book_past');
  if v_done is not null then return v_done; end if;
  -- never in the middle of the switch between blocks and windows (as every booking)
  perform pg_advisory_xact_lock_shared(hashtext('windows_switch'));
  v_wm := public.windows_on();
  if not public.is_staff() then perform public.fail('not_allowed', 'Connecte-toi pour réserver.'); end if;
  if not (public.can('book') or (public.has_role('mechanic') and v_truck is not null and coalesce(v_truck = any(public.my_truck_ids()), false))) then
    perform public.fail('not_allowed', 'Tu ne peux pas prendre de rendez-vous. Parle au propriétaire.');
  end if;
  if exists (select 1 from public.jobs where id = v_id) then perform public.fail('exists', 'Ce rendez-vous existe déjà.'); end if;
  if v_day is null or v_day < (public.local_today() - interval '10 years')::date then
    perform public.fail('past_day', 'Vérifie la date : elle est trop loin en arrière.');
  end if;
  if v_day >= public.local_today() then
    perform public.fail('not_past', 'Cette date n’est pas passée : choisis le moment dans le calendrier.');
  end if;
  if v_at is null or v_at < 0 or v_at > 1439 then perform public.fail('past_time', 'Écris l’heure du rendez-vous.'); end if;
  if v_cust is null or not exists (select 1 from public.customers c where c.id = v_cust and c.deleted_at is null) then
    perform public.fail('no_customer', 'Choisis le client avant de réserver.');
  end if;
  if not public.customer_visible(v_cust) then perform public.fail('not_allowed', 'Tu n’as pas accès à ce client.'); end if;
  -- the vehicle that went there: said, or the garage's only one (never one guessed among several)
  if v_truck is null and (select count(*) from public.trucks t where t.active and t.deleted_at is null) = 1 then
    select t.id into v_truck from public.trucks t where t.active and t.deleted_at is null;
  end if;
  if v_truck is null or not exists (select 1 from public.trucks t where t.id = v_truck and t.deleted_at is null) then
    perform public.fail('no_truck', 'Choisis le véhicule : la voiture ou le camion.');
  end if;
  -- an estimate already booked (its appointment still on the agenda) is not booked again
  if v_quote is not null then
    perform 1 from public.quotes q where q.id = v_quote for update;
    if exists (select 1 from public.quotes q join public.jobs jq on jq.id = q.job_id
               where q.id = v_quote and jq.deleted_at is null and jq.status not in ('cancelled', 'no_show')) then
      perform public.fail('quote_done', 'Ce devis est déjà réservé : ouvre son rendez-vous.');
    end if;
  end if;
  v_dur := coalesce(nullif(p_job->>'duration_min', '')::int,
    (select sum(coalesce((e->>'duration_min')::int, 0)) from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e where coalesce(e->>'status', 'planned') = 'planned'), 60);
  v_dur := greatest(15, least(720, coalesce(nullif(v_dur, 0), 60)));
  if v_wm then
    v_block := 'day';
    select w.win_start, w.win_end into v_ws, v_we from public.win_for(v_at) w;
  else
    select x.key into v_block from public.blocks() x where v_at >= x.start_min and v_at < x.end_min order by x.pos limit 1;
    v_block := coalesce(v_block, case when v_at < 720 then 'am' when v_at < 960 then 'pm' else 'eve' end);
  end if;

  perform set_config('garage.rpc', 'on', true);
  insert into public.jobs (id, customer_id, vehicle_id, day, block, truck_id, truck_pinned, duration_min, status, problem, notes,
    address, unit, postal_code, lat, lng, card_on_file, source, quote_id, created_by, eta_min, win_start, win_end)
  values (v_id, v_cust, nullif(p_job->>'vehicle_id', '')::uuid, v_day, v_block, v_truck, true, v_dur, 'booked',
    nullif(p_job->>'problem', ''), nullif(p_job->>'notes', ''), nullif(p_job->>'address', ''), nullif(p_job->>'unit', ''),
    nullif(p_job->>'postal_code', ''), nullif(p_job->>'lat', '')::double precision, nullif(p_job->>'lng', '')::double precision,
    coalesce((p_job->>'card_on_file')::boolean, false), case when v_quote is null then 'phone' else 'quote' end, v_quote, auth.uid(), v_at, v_ws, v_we);
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    k := k + 1;
    insert into public.job_items (id, job_id, kind, service_id, item_id, description, qty, unit_cents, taxable, duration_min, status, note, sort)
    values (coalesce(nullif(it->>'id', '')::uuid, gen_random_uuid()), v_id, coalesce(nullif(it->>'kind', ''), 'service'), nullif(it->>'service_id', '')::uuid,
      nullif(it->>'item_id', '')::uuid, it->>'description', coalesce((it->>'qty')::numeric, 1), coalesce((it->>'unit_cents')::int, 0),
      coalesce((it->>'taxable')::boolean, true), nullif(it->>'duration_min', '')::int, coalesce(nullif(it->>'status', ''), 'planned'), nullif(it->>'note', ''), k);
  end loop;
  if coalesce((p_job->>'card_on_file')::boolean, false) then
    update public.customers set card_on_file = true where id = v_cust and not card_on_file;
  end if;
  if v_quote is not null then
    update public.quotes set status = 'converted', job_id = v_id where id = v_quote;
  end if;
  v_res := jsonb_build_object('ok', true, 'job_id', v_id, 'truck_id', v_truck, 'rows', public.job_payload(v_id));
  return public.op_save(p_op, 'book_past', v_res);
end $$;
revoke all on function public.book_past(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.book_past(uuid, jsonb, jsonb) to authenticated, service_role;

update public.settings set booking = booking || jsonb_build_object('horizon_days', 365)
 where id = 1 and public.bset('horizon_days', 120)::int < 365;
