/**
 * Reading the two push secrets, in the shapes an operator is likely to paste.
 *
 * Run: npx vitest run src/supabase/functions/notifications
 */
import { describe, expect, it } from 'vitest';

import {
  readServiceAccount,
  readWebConfig,
  SERVICE_ACCOUNT_ENV,
  WEB_CONFIG_ENV,
} from '../push-config';

const KEY = '-----BEGIN PRIVATE KEY-----\nMIIabc\n-----END PRIVATE KEY-----\n';
const serviceAccount = {
  type: 'service_account',
  project_id: 'navigate-wealth-app',
  client_email: 'push@navigate-wealth-app.iam.gserviceaccount.com',
  private_key: KEY,
};
const webConfig = {
  apiKey: 'AIza-public',
  appId: '1:123:web:abc',
  projectId: 'navigate-wealth-app',
  messagingSenderId: '123',
  vapidKey: 'BPublicVapidKey',
};

const env = (values: Record<string, string>) => (name: string) => values[name];

describe('readServiceAccount', () => {
  it('reads the JSON key as downloaded', () => {
    expect(
      readServiceAccount(env({ [SERVICE_ACCOUNT_ENV]: JSON.stringify(serviceAccount) })),
    ).toEqual({
      projectId: 'navigate-wealth-app',
      clientEmail: serviceAccount.client_email,
      privateKey: KEY.trim(),
    });
  });

  it('reads it base64-encoded', () => {
    const encoded = Buffer.from(JSON.stringify(serviceAccount)).toString('base64');
    expect(readServiceAccount(env({ [SERVICE_ACCOUNT_ENV]: encoded }))?.projectId).toBe(
      'navigate-wealth-app',
    );
  });

  it('turns escaped newlines in the key back into newlines', () => {
    const escaped = JSON.stringify({ ...serviceAccount, private_key: KEY.replace(/\n/g, '\\n') });
    expect(readServiceAccount(env({ [SERVICE_ACCOUNT_ENV]: escaped }))?.privateKey).toBe(
      KEY.trim(),
    );
  });

  it.each([
    ['missing', undefined],
    ['blank', '  '],
    ['not JSON', 'not-a-key'],
    ['without a key', JSON.stringify({ ...serviceAccount, private_key: '' })],
    ['without a project', JSON.stringify({ ...serviceAccount, project_id: '' })],
  ])('is null when %s', (_case, value) => {
    expect(
      readServiceAccount(env(value === undefined ? {} : { [SERVICE_ACCOUNT_ENV]: value })),
    ).toBeNull();
  });
});

describe('readWebConfig', () => {
  it('reads all five public settings', () => {
    expect(readWebConfig(env({ [WEB_CONFIG_ENV]: JSON.stringify(webConfig) }))).toEqual(webConfig);
  });

  it('is null when any one is missing', () => {
    for (const field of Object.keys(webConfig)) {
      const partial = { ...webConfig, [field]: '' };
      expect(readWebConfig(env({ [WEB_CONFIG_ENV]: JSON.stringify(partial) }))).toBeNull();
    }
    expect(readWebConfig(env({}))).toBeNull();
  });
});
