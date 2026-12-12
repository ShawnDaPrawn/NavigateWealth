-- ============================================================================
-- Push notifications, slice 4: more events, and retiring silent devices
-- ============================================================================
--
-- 1. Three more delivered client emails become a push. The words come from
--    PUSH_KINDS (src/shared/notifications/pushKinds.ts); this only names the
--    kind. push-outbox-mapping.test.ts reads the newest definition of this
--    function and keeps it in step with the catalogue.
--
--      direct_message      -> adviser_message  (the adviser's message, also
--                                               in the portal inbox)
--      documents_sent      -> documents_sent   (documents emailed to them)
--      request_invitation  -> form_request     (a form to complete)
--
--    Still never pushed: newsletters, campaigns, publications, sign-in and
--    signing codes, and staff digests.
--
-- 2. push-devices-stale-sweep: once a day, stop sending to a device that has
--    not checked in for 60 days. The browser refreshes its registration at
--    most daily while the portal is open (webPush.ts), so 60 days unseen is
--    a browser or phone nobody uses. FCM would also start refusing its token.
--
-- See docs/architecture/push-notifications.md.
-- ============================================================================

create or replace function private.push_kind_for_email(p_email_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_email_kind
    when 'esign_invitation' then 'esign_request'
    when 'esign_reminder' then 'esign_reminder'
    when 'direct_message' then 'adviser_message'
    when 'documents_sent' then 'documents_sent'
    when 'request_invitation' then 'form_request'
    else null
  end;
$$;

revoke all on function private.push_kind_for_email(text) from public, anon, authenticated;

create index if not exists push_devices_active_last_seen_idx
  on public.push_devices (last_seen_at)
  where revoked_at is null;

select cron.schedule(
  'push-devices-stale-sweep',
  '41 1 * * *',
  $job$
    update public.push_devices
    set revoked_at = now(), revoked_reason = 'stale'
    where revoked_at is null
      and last_seen_at < now() - interval '60 days';
  $job$
);
