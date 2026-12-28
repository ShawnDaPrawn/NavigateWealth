/**
 * Staff identity fields: who the personnel list hands them to
 * ==========================================================
 *
 * A staff record can hold an ID number, passport number, date of birth and
 * nationality, kept for FIC Directive 8 staff screening. The list endpoint is
 * read all over the admin app (adviser pickers, global search), so it must not
 * hand those fields to every admin: only to someone who can open staff
 * profiles (Personnel module) or screens staff (Compliance module), to the
 * super admin, and to each person for their own row.
 *
 * Real collaborators: PersonnelService and PermissionsService against the
 * in-memory KV. Only the Supabase auth client is stubbed.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { authUsers } = vi.hoisted(() => {
  (globalThis as unknown as { Deno?: unknown }).Deno = {
    env: { get: (key: string) => (key === 'SUPER_ADMIN_EMAILS' ? '' : `test-${key}`) },
  };
  return { authUsers: new Map<string, Record<string, unknown>>() };
});

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../supabase-sdk.ts', () => ({
  createClient: () => ({
    auth: {
      getUser: async (token: string) => {
        const user = authUsers.get(token);
        return user
          ? { data: { user }, error: null }
          : { data: { user: null }, error: { message: 'invalid token' } };
      },
      admin: {
        listUsers: async () => ({ data: { users: [] }, error: null }),
        updateUserById: async () => ({ data: { user: null }, error: null }),
      },
    },
  }),
}));
vi.mock('../email-service.ts', () => ({
  sendEmail: vi.fn(async () => true),
  createEmailTemplate: () => '<html></html>',
  getFooterSettings: vi.fn(async () => ({})),
}));

import { kvStore } from './helpers/contract-harness.ts';
import { PermissionsService } from '../personnel-permissions-service.ts';
import { withoutStaffIdentity } from '../client-management-personnel-service.ts';
import type { PersonnelProfile } from '../client-management-personnel-types.ts';
import app from '../client-management-personnel-routes.ts';

/** From the real allowlist in constants.ts. */
const SUPER_ADMIN_EMAIL = 'shawn@navigatewealth.co';
const VALID_ID = '8001015009087';

const asUser = (id: string, role: string, email = `${id}@example.co.za`) => {
  const token = `token-${id}`;
  authUsers.set(token, { id, email, app_metadata: { role }, user_metadata: {} });
  return `Bearer ${token}`;
};

const call = (path: string, init: RequestInit & { auth?: string } = {}) => {
  const { auth, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (auth) headers.set('Authorization', auth);
  if (rest.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return app.request(path, { ...rest, headers });
};

type Row = Partial<PersonnelProfile> & { id: string };
const list = async (auth: string): Promise<Row[]> => {
  const res = await call('/list', { auth });
  expect(res.status).toBe(200);
  return ((await res.json()) as { data: Row[] }).data;
};
const rowFor = (rows: Row[], id: string) => rows.find((r) => r.id === id);

const seed = (id: string, role: PersonnelProfile['role'], identity = true) => {
  kvStore.set(`personnel:profile:${id}`, {
    id,
    email: `${id}@example.co.za`,
    firstName: id,
    lastName: 'Staff',
    role,
    status: 'active',
    commissionSplit: 0.7,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...(identity
      ? {
          idNumber: VALID_ID,
          passportNumber: 'A1234567',
          dateOfBirth: '1980-01-01',
          nationality: 'South African',
        }
      : {}),
  } satisfies PersonnelProfile);
};

const grant = (id: string, module: string) =>
  PermissionsService.setPermissions(id, { [module]: { access: true } }, 'seed');

const expectNoIdentity = (row: Row | undefined) => {
  expect(row).toBeDefined();
  expect(row).not.toHaveProperty('idNumber');
  expect(row).not.toHaveProperty('passportNumber');
  expect(row).not.toHaveProperty('dateOfBirth');
  expect(row).not.toHaveProperty('nationality');
  // The rest of the record is untouched.
  expect(row?.firstName).toBeTruthy();
};

beforeEach(() => {
  kvStore.clear();
  authUsers.clear();
  seed('adviser-1', 'adviser');
  seed('admin-1', 'admin');
  seed('admin-2', 'admin');
  seed('comp-1', 'compliance');
});

describe('GET /list and staff identity fields', () => {
  it('leaves them out for an admin with neither Personnel nor Compliance access', async () => {
    await grant('admin-1', 'tasks');
    const rows = await list(asUser('admin-1', 'admin'));
    expect(rows).toHaveLength(4);
    expectNoIdentity(rowFor(rows, 'adviser-1'));
    expectNoIdentity(rowFor(rows, 'admin-2'));
  });

  it('leaves them out for an admin who was never granted anything', async () => {
    const rows = await list(asUser('admin-1', 'admin'));
    expectNoIdentity(rowFor(rows, 'adviser-1'));
  });

  it('still gives a caller their own', async () => {
    const rows = await list(asUser('admin-1', 'admin'));
    expect(rowFor(rows, 'admin-1')?.idNumber).toBe(VALID_ID);
    expect(rowFor(rows, 'admin-1')?.dateOfBirth).toBe('1980-01-01');
  });

  it('includes them for an admin who can open staff profiles (Personnel access)', async () => {
    await grant('admin-1', 'personnel');
    const rows = await list(asUser('admin-1', 'admin'));
    expect(rowFor(rows, 'adviser-1')).toMatchObject({
      idNumber: VALID_ID,
      passportNumber: 'A1234567',
      dateOfBirth: '1980-01-01',
      nationality: 'South African',
    });
  });

  it('includes them for a compliance user who screens staff (Compliance access)', async () => {
    await grant('comp-1', 'compliance');
    const rows = await list(asUser('comp-1', 'compliance'));
    expect(rowFor(rows, 'adviser-1')?.idNumber).toBe(VALID_ID);
  });

  it('includes them for the super admin without any stored permission', async () => {
    const rows = await list(asUser('owner', 'super_admin', SUPER_ADMIN_EMAIL));
    expect(rowFor(rows, 'adviser-1')?.idNumber).toBe(VALID_ID);
  });

  it('an adviser sees only their own row, whole, even with Compliance access', async () => {
    await grant('adviser-1', 'compliance');
    const rows = await list(asUser('adviser-1', 'adviser'));
    expect(rows.map((r) => r.id)).toEqual(['adviser-1']);
    expect(rows[0].idNumber).toBe(VALID_ID);
  });

  it('a client gets nothing', async () => {
    expect(await list(asUser('client-1', 'client'))).toEqual([]);
  });
});

describe('PUT /:id identity fields', () => {
  const put = (id: string, body: unknown, auth: string) =>
    call(`/${id}`, { method: 'PUT', body: JSON.stringify(body), auth });

  it('saves them for an admin with the edit capability', async () => {
    seed('adviser-2', 'adviser', false);
    await grant('admin-1', 'personnel');
    const res = await put(
      'adviser-2',
      { idNumber: VALID_ID, dateOfBirth: '1980-01-01', nationality: 'South African' },
      asUser('admin-1', 'admin'),
    );
    expect(res.status).toBe(200);
    expect(kvStore.get('personnel:profile:adviser-2')).toMatchObject({
      idNumber: VALID_ID,
      dateOfBirth: '1980-01-01',
      nationality: 'South African',
    });
  });

  it('clears a field sent empty rather than storing an empty string', async () => {
    await grant('admin-1', 'personnel');
    const res = await put(
      'adviser-1',
      { idNumber: '', passportNumber: 'ZP998877' },
      asUser('admin-1', 'admin'),
    );
    expect(res.status).toBe(200);
    const stored = kvStore.get('personnel:profile:adviser-1') as PersonnelProfile;
    expect(stored).not.toHaveProperty('idNumber');
    expect(stored.passportNumber).toBe('ZP998877');
    expect(stored.dateOfBirth).toBe('1980-01-01');
  });

  it('refuses an ID number that fails the check digit, without echoing it', async () => {
    await grant('admin-1', 'personnel');
    const res = await put('adviser-1', { idNumber: '8001015009086' }, asUser('admin-1', 'admin'));
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain('8001015009086');
    expect((kvStore.get('personnel:profile:adviser-1') as PersonnelProfile).idNumber).toBe(
      VALID_ID,
    );
  });

  it('refuses an admin without the edit capability, and an adviser editing someone else', async () => {
    await PermissionsService.setPermissions(
      'admin-2',
      { personnel: { access: true, capabilities: ['view'] } },
      'seed',
    );
    const body = { nationality: 'Zimbabwean' };
    expect((await put('adviser-1', body, asUser('admin-2', 'admin'))).status).toBe(403);
    expect((await put('admin-1', body, asUser('adviser-1', 'adviser'))).status).toBe(403);
    expect((kvStore.get('personnel:profile:adviser-1') as PersonnelProfile).nationality).toBe(
      'South African',
    );
  });
});

describe('withoutStaffIdentity', () => {
  it('returns a copy and leaves the stored record alone', () => {
    const original = kvStore.get('personnel:profile:adviser-1') as PersonnelProfile;
    const stripped = withoutStaffIdentity(original);
    expect(stripped).not.toHaveProperty('idNumber');
    expect(original.idNumber).toBe(VALID_ID);
  });
});

describe('the terms a person works on', () => {
  it.each(['compliance', 'admin'] as const)(
    'are not theirs to change without the right to edit staff (%s)',
    async (role) => {
      seed('staff-1', role);
      await grant('staff-1', 'compliance');
      const auth = asUser('staff-1', role);
      const change = async (body: Partial<PersonnelProfile>) =>
        (await call('/staff-1', { method: 'PUT', auth, body: JSON.stringify(body) })).status;

      expect(await change({ commissionSplit: 1 })).toBe(403);
      expect(await change({ commissionEntity: 'company' })).toBe(403);
      expect(await change({ status: 'suspended' })).toBe(403);
      expect(await change({ fscaStatus: 'active' })).toBe(403);
      expect(await change({ qualifications: { re5: true, cfp: true, cob: true } })).toBe(403);
      // Their own details are, also when a form sends the terms along unchanged.
      expect(await change({ jobTitle: 'Officer', commissionSplit: 0.7, status: 'active' })).toBe(
        200,
      );
      expect(kvStore.get('personnel:profile:staff-1')).toMatchObject({
        commissionSplit: 0.7,
        status: 'active',
        jobTitle: 'Officer',
      });
    },
  );
});
