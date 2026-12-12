-- ============================================================================
-- push_outbox.delivered_device_ids — retry only the devices a push missed
-- ============================================================================
--
-- A person can have several devices. When one takes a push and another
-- fails for a reason that may pass (Firebase busy, the network), the row is
-- tried again, and this column holds the devices that already have it, so
-- the retry goes to the others only and nobody is sent the same notification
-- twice. The notifications function reads it through claim_push_outbox,
-- which returns the whole row, and writes it when it finishes an attempt.
--
-- See docs/architecture/push-notifications.md.
-- ============================================================================

alter table public.push_outbox
  add column if not exists delivered_device_ids uuid[] not null default '{}';

comment on column public.push_outbox.delivered_device_ids is
  'Devices an earlier attempt reached. A retry sends only to the person''s other devices, so nobody gets the same notification twice.';
