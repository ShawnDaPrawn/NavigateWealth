-- ============================================================================
-- limits on the public forms, on Ask Vasco and on saving drafts
-- ============================================================================
--
-- WHY: the server read how often someone had sent a form, and then wrote that
-- number plus one. Requests that arrived together all read the same number, so
-- a script that sends a hundred at once got all of them through. On Ask Vasco
-- each of them is a paid question to the model.
--
-- WHAT IT ADDS
--   take_from_limits_91ed8379(p_limits) counts one request against every limit
--   it is given, or against none of them when one is full. `p_limits` is a list:
--     { "key": "rate_limit:contact:ip:…", "most": 15, "windowMs": 3600000, "amount": 1 }
--   It answers { "full": 2, "used": [1, 15] }: the place of the first limit that
--   is full (null when the request was counted), and what each had used before.
--
--   A row holds its uses as [when, how much] and drops those outside its window,
--   so a limit is always over the last hour or the last day.
--
-- ACCESS: the server's own role only. It runs with that role's rights.
-- Safe to re-run.
-- ============================================================================

create or replace function public.take_from_limits_91ed8379(p_limits jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_key text;
  v_limit record;
  v_now bigint;
  v_uses jsonb;
  v_sum bigint;
  v_kept jsonb := '[]';
  v_used jsonb := '[]';
  v_full integer;
begin
  -- Held until the transaction ends. Always taken in the same order, so two
  -- requests that share limits wait for each other and never get stuck.
  for v_key in select l ->> 'key' from jsonb_array_elements(p_limits) l order by 1 loop
    perform pg_advisory_xact_lock(hashtextextended(v_key, 0));
  end loop;
  v_now := floor(extract(epoch from clock_timestamp()) * 1000);

  for v_limit in
    select l ->> 'key' as key,
           (l ->> 'most')::bigint as most,
           (l ->> 'windowMs')::bigint as window_ms,
           (l ->> 'amount')::bigint as amount,
           place
    from jsonb_array_elements(p_limits) with ordinality as given(l, place)
    order by place
  loop
    -- "is not true", so that a part left out is refused too.
    if (v_limit.key is not null and v_limit.most > 0 and v_limit.window_ms > 0
        and v_limit.amount > 0) is not true then
      raise exception 'Invalid limit %', v_limit.place;
    end if;
    select coalesce(jsonb_agg(u), '[]'), coalesce(sum((u ->> 1)::bigint), 0)
      into v_uses, v_sum
      from public.kv_store_91ed8379 store
      cross join lateral jsonb_array_elements(store.value -> 'uses') u
      where store.key = v_limit.key
        and (u ->> 0)::bigint > v_now - v_limit.window_ms;
    if v_full is null and v_sum + v_limit.amount > v_limit.most then
      v_full := v_limit.place;
    end if;
    v_used := v_used || to_jsonb(v_sum);
    v_kept := v_kept || jsonb_build_array(
      v_uses || jsonb_build_array(jsonb_build_array(v_now, v_limit.amount))
    );
  end loop;

  if v_full is null then
    insert into public.kv_store_91ed8379 (key, value)
    select l ->> 'key', jsonb_build_object('uses', v_kept -> (place::integer - 1))
    from jsonb_array_elements(p_limits) with ordinality as given(l, place)
    on conflict (key) do update set value = excluded.value;
  end if;
  return jsonb_build_object('full', v_full, 'used', v_used);
end;
$$;

revoke all on function public.take_from_limits_91ed8379(jsonb) from public, anon, authenticated;
grant execute on function public.take_from_limits_91ed8379(jsonb) to service_role;
