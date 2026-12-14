-- How many active policies hold each fund in the fund library, for the
-- library's "Policies" column (policy redesign, slice 4b-2).
--
-- Policies are stored in the KV table under `policies:client:<clientId>`, one
-- JSON array per client. A policy holds funds through a `fund_table` field:
-- `data.<fieldId> = { asAt, holdings: [{ fundId, name, value, contribution }] }`.
-- This counts each policy once per fund, however many of its fields name it,
-- and leaves out archived policies and funds typed in without a library id.
--
-- Reading every client's policies is admin information, so the function runs
-- for the service role only; the `funds` Edge Function calls it behind
-- `requireAdmin`.

create or replace function public.fund_policy_counts()
returns table (fund_id text, policies bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select h.fund_id, count(distinct (kv.key, p.ordinality))
  from public.kv_store_91ed8379 kv
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(kv.value) = 'array' then kv.value else '[]'::jsonb end
  ) with ordinality as p(policy, ordinality)
  cross join lateral jsonb_each(
    case when jsonb_typeof(p.policy -> 'data') = 'object' then p.policy -> 'data' else '{}'::jsonb end
  ) as d(field_id, field_value)
  cross join lateral (
    select e ->> 'fundId' as fund_id
    from jsonb_array_elements(
      case
        when jsonb_typeof(d.field_value) = 'object'
          and jsonb_typeof(d.field_value -> 'holdings') = 'array'
        then d.field_value -> 'holdings'
        else '[]'::jsonb
      end
    ) as e
  ) as h
  where kv.key like 'policies:client:%'
    and coalesce(p.policy ->> 'archived', 'false') <> 'true'
    and coalesce(h.fund_id, '') <> ''
  group by h.fund_id;
$$;

revoke all on function public.fund_policy_counts() from public, anon, authenticated;
grant execute on function public.fund_policy_counts() to service_role;
