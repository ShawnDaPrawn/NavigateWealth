/**
 * The database decides which delivered emails become a push
 * (`private.push_kind_for_email`, in the newest migration that defines it).
 * This keeps that mapping in step with the catalogue the words come from:
 * every push kind it names must exist, be for clients, and open a portal
 * path; and no email kind that is not about the client's own business may
 * ever be mapped.
 *
 * Run: npx vitest run src/supabase/functions/notifications
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  isPushKind,
  isSafePortalLink,
  PUSH_KINDS,
} from '../../../../shared/notifications/pushKinds';

const MIGRATIONS = join(__dirname, '../../../../../supabase/migrations');

function latestMapping(): Map<string, string> {
  const files = readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .filter((name) =>
      readFileSync(join(MIGRATIONS, name), 'utf8').includes(
        'create or replace function private.push_kind_for_email',
      ),
    );
  expect(files.length).toBeGreaterThan(0);
  const sql = readFileSync(join(MIGRATIONS, files[files.length - 1]), 'utf8');
  const body = sql.slice(sql.indexOf('create or replace function private.push_kind_for_email'));
  const fn = body.slice(0, body.indexOf('$$;'));
  const mapping = new Map<string, string>();
  for (const match of fn.matchAll(/when '([a-z_]+)' then '([a-z_]+)'/g)) {
    mapping.set(match[1], match[2]);
  }
  return mapping;
}

/** Email kinds that must never become a push: bulk, codes, or staff mail. */
const NEVER_PUSHED = [
  'newsletter',
  'campaign',
  'publication_notification',
  'esign_code',
  'calendar_digest',
  'tasks_digest',
  'compliance_digest',
  'birthday_digest',
  'newsletter_review',
  'client_birthday',
];

describe('push_kind_for_email', () => {
  it('maps the e-sign, message, documents and form emails', () => {
    expect(Object.fromEntries(latestMapping())).toEqual({
      esign_invitation: 'esign_request',
      esign_reminder: 'esign_reminder',
      direct_message: 'adviser_message',
      documents_sent: 'documents_sent',
      request_invitation: 'form_request',
    });
  });

  it('names only catalogued client kinds with a portal link', () => {
    for (const [, pushKind] of latestMapping()) {
      expect(isPushKind(pushKind), pushKind).toBe(true);
      if (!isPushKind(pushKind)) continue;
      expect(PUSH_KINDS[pushKind].audience).toBe('client');
      expect(isSafePortalLink(PUSH_KINDS[pushKind].link)).toBe(true);
    }
  });

  it('never maps bulk mail, sign-in codes or staff mail', () => {
    const mapping = latestMapping();
    for (const kind of NEVER_PUSHED) expect(mapping.has(kind), kind).toBe(false);
  });
});
