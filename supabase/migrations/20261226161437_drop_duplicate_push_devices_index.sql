-- push_devices had two identical partial indexes on (last_seen_at) where
-- revoked_at is null: 20261212002215 created push_devices_last_seen_active_idx
-- and 20261212071214 created push_devices_active_last_seen_idx. Every write
-- maintained both. Keep the second, which the planner was using.
drop index if exists public.push_devices_last_seen_active_idx;
