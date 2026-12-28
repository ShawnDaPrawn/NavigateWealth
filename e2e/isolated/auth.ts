import { randomInt, randomUUID } from 'node:crypto';
import type { Call, Reply } from './service';

function seed() {
  return {
    cedar: { id: 'client-cedar', email: 'cedar@example.invalid', role: 'client' },
    maple: { id: 'client-maple', email: 'maple@example.invalid', role: 'client' },
    adviser: { id: 'staff-adviser', email: 'adviser@example.invalid', role: 'adviser' },
    admin: { id: 'staff-admin', email: 'admin@example.invalid', role: 'admin' },
  } as const;
}

export type Identity = keyof ReturnType<typeof seed>;
// SDK setSession decodes the expiry before asking the identity provider for the
// user. These unsigned fixture values are accepted only by this in-memory map.
function sessionValue(id: string) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  return [
    encode({ alg: 'none' }),
    encode({ sub: id, iat: now, exp: now + 3600, session_id: randomUUID() }),
    'bG9jYWw',
  ].join('.');
}

export class LocalAuth {
  readonly people = seed();
  readonly sessions = new Map<string, Identity>();
  readonly password = randomUUID();
  readonly suspended = new Set<Identity>();
  readonly events: string[] = [];
  expireOnDashboard = false;
  private readonly challenges = new Map<string, string>();
  private readonly verified = new Set<string>();

  codeFor(person: Identity) {
    for (const [session, code] of this.challenges)
      if (this.sessions.get(session) === person) return code;
    throw new Error('No outstanding local verification');
  }

  private login(body: unknown): Reply {
    if (
      body &&
      typeof body === 'object' &&
      'email' in body &&
      'password' in body &&
      body.password === this.password
    ) {
      const alias = (Object.keys(this.people) as Identity[]).find(
        (name) => this.people[name].email === body.email,
      );
      if (alias) {
        const { id } = this.people[alias];
        const token = sessionValue(id);
        this.sessions.set(token, alias);
        this.events.push('password accepted');
        return {
          status: 200,
          json: { user: { id }, session: { access_token: token, refresh_token: randomUUID() } },
        };
      }
    }
    return { status: 401, json: { error: 'Invalid credentials' } };
  }

  handle(path: string, { method, authorization, body, url }: Call): Reply | undefined {
    if (method === 'POST' && path === '/auth/login') return this.login(body);
    if (method === 'POST' && path === '/auth/v1/token' && this.expireOnDashboard) {
      this.events.push('refresh refused');
      return { status: 400, json: { error: 'invalid_grant', message: 'Session expired' } };
    }
    const token = authorization?.replace(/^Bearer /, '') ?? '';
    const alias = this.sessions.get(token);
    if (!alias) {
      if (this.expireOnDashboard && token) return { status: 401, json: { code: 'AUTH_INVALID' } };
      return;
    }
    const { id, role, email } = this.people[alias];
    const security = '/security/' + id;
    if (method === 'POST' && path === '/auth/v1/logout') {
      this.sessions.delete(token);
      this.challenges.delete(token);
      this.verified.delete(token);
      this.events.push('session ended');
      return { status: 204 };
    }
    if (method === 'GET' && path === security + '/status') {
      return {
        status: 200,
        json: {
          success: true,
          status: {
            suspended: this.suspended.has(alias),
            twoFactorEnabled: role === 'client',
            twoFactorRequiredByRole: role !== 'client',
            sessionTwoFactorVerified: this.verified.has(token),
          },
        },
      };
    }
    if (this.suspended.has(alias)) return { status: 403, json: { code: 'ACCOUNT_SUSPENDED' } };
    if (method === 'POST' && path === security + '/2fa/send-code') {
      this.challenges.set(token, String(randomInt(100000, 1000000)));
      this.events.push('challenge issued');
      return { status: 200, json: { success: true } };
    }
    if (method === 'POST' && path === security + '/2fa/verify-code') {
      if (
        !body ||
        typeof body !== 'object' ||
        !('code' in body) ||
        !this.challenges.has(token) ||
        body.code !== this.challenges.get(token)
      ) {
        this.events.push('challenge refused');
        return { status: 400, json: { success: false, error: 'Incorrect verification code' } };
      }
      this.challenges.delete(token);
      this.verified.add(token);
      this.events.push('challenge verified');
      return { status: 200, json: { success: true } };
    }
    if (!this.verified.has(token)) {
      this.events.push('premature session use');
      return { status: 403, json: { code: 'TWO_FACTOR_REQUIRED' } };
    }
    if (method === 'GET' && path === '/admin/stats' && this.expireOnDashboard) {
      this.sessions.delete(token);
      this.verified.delete(token);
      this.events.push('session expired');
      return { status: 401, json: { code: 'AUTH_INVALID' } };
    }
    if (method === 'GET' && path === '/auth/v1/user') {
      this.events.push('identity loaded');
      return {
        status: 200,
        json: {
          id,
          email,
          role: 'authenticated',
          app_metadata: { role },
          user_metadata: { accountStatus: 'approved' },
        },
      };
    }
    if (method === 'GET' && path === '/applications/' + id)
      return { status: 200, json: { success: true, data: { status: 'approved' } } };
    if (
      method === 'GET' &&
      path === '/integrations/policies' &&
      url.searchParams.get('clientId') === id
    )
      return { status: 200, json: { policies: [] } };
    if (method === 'GET' && path === '/integrations/schemas/batch')
      return { status: 200, json: { schemas: {} } };
    if (method === 'GET' && path === '/fna/batch-status/client/' + id) {
      const areas = ['risk', 'medical', 'retirement', 'investment', 'tax', 'estate'];
      const data = areas.map((key) => ({ key, status: 'not_started', data: null }));
      return { status: 200, json: { success: true, data } };
    }
    if (method === 'GET' && path === '/profile/personal-info') {
      if (url.searchParams.get('key') !== 'user_profile:' + id + ':personal_info')
        return { status: 403 };
      this.events.push('profile loaded');
      return {
        status: 200,
        json: {
          success: true,
          data: {
            role,
            accountStatus: 'approved',
            applicationStatus: 'approved',
            adviserAssigned: true,
            personalInformation: { firstName: alias, lastName: 'Example' },
          },
        },
      };
    }
    if (method === 'POST' && path === '/auth/logout')
      return { status: 200, json: { success: true } };
  }
}
