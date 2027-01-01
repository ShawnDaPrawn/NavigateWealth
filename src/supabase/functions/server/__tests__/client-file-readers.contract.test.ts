// @vitest-environment node
/**
 * Whatever needs a client's ID number or address finds it while their
 * application waits, where an import leaves both: the client list, the nightly
 * screening against the sanctions lists, the prefilled needs analyses and will,
 * the documents for signature and the records of advice.
 *
 * The spreadsheet of clients and the emailed documents ask for the same in
 * suites of their own.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore, request } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import clientList from '../client-management-user-admin-routes.ts';
import { loadScreeningSubjects } from '../compliance-screening-subjects.ts';
import { resolveCanonicalValueForClient } from '../form-prefill-resolver.ts';
import { resolvePrefilledFields } from '../esign-prefill.ts';
import { buildClientContext } from '../advice-engine/advice-engine-roa-service-helpers.ts';
import willRoutes from '../estate-planning-fna-will-routes.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
vi.mock('../auth-mw.ts', async () => {
  const { makeRoleGate } = await import('./helpers/contract-harness.ts');
  return {
    requireAdmin: makeRoleGate(['admin', 'super_admin'], 'ADMIN_REQUIRED'),
    requireSuperAdmin: makeRoleGate(['super_admin'], 'SUPER_ADMIN_REQUIRED'),
  };
});
vi.mock('../fna-auth.ts', async (original) => ({
  ...(await original<object>()),
  authenticateUser: async () => ({ id: 'staff-1', email: 'staff@example.org', role: 'admin' }),
}));
const users = vi.hoisted(() => [] as { id: string; email: string; user_metadata: object }[]);
vi.mock('../auth-admin-list-users.ts', () => ({ listAllAuthUsers: async () => users }));
vi.mock('../client-management-utils.ts', () => ({
  createServiceClient: () => ({
    auth: {
      admin: {
        getUserById: async (id: string) => ({
          data: { user: users.find((user) => user.id === id) ?? null },
          error: null,
        }),
      },
    },
  }),
}));

const clientId = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const otherId = '7a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const idNumber = '0101015000082';

beforeEach(() => {
  vi.clearAllMocks();
  kvStore.clear();
  users.length = 0;
  for (const id of [clientId, otherId]) {
    users.push({ id, email: `${id.slice(0, 4)}@example.org`, user_metadata: {} });
  }
  kvStore.set(`user_profile:${clientId}:personal_info`, {
    applicationId: 'app-1',
    applicationStatus: 'submitted',
    personalInformation: { firstName: 'Sam', lastName: 'Lee' },
  });
  kvStore.set('application:app-1', {
    id: 'app-1',
    user_id: clientId,
    status: 'submitted',
    application_data: {
      firstName: 'Sam',
      lastName: 'Lee',
      idType: 'sa_id',
      idNumber,
      residentialAddressLine1: '1 Oak Road',
      residentialCity: 'Hatfield',
      maritalStatus: 'married',
      spouseFirstName: 'Ash',
      spouseLastName: 'Lee',
    },
  });
  kvStore.set(`user_profile:${otherId}:personal_info`, {
    applicationStatus: 'approved',
    firstName: 'Ash',
    lastName: 'Nel',
    idNumber: 'own number',
  });
});

describe('a client whose application waits', () => {
  it('has the ID number in the client list and in their own record, with few reads', async () => {
    const list = await (await request(clientList, '/all-users', { as: 'super_admin' })).json();
    const [sam, ash] = [clientId, otherId].map((id) =>
      list.users.find((user: { id: string }) => user.id === id),
    );
    expect(sam.profile).toMatchObject({ idNumber, residentialAddressLine1: '1 Oak Road' });
    expect(ash.profile).toMatchObject({ idNumber: 'own number' });
    // Not one read for each client: the list holds them all.
    expect(kv.get).not.toHaveBeenCalled();
    expect(kv.mget).toHaveBeenCalledTimes(3);

    const record = await request(clientList, `/client-record/${clientId}`, { as: 'admin' });
    expect((await record.json()).user).toEqual(sam);
  });

  it('is screened by ID number, not by name alone', async () => {
    expect(await loadScreeningSubjects()).toEqual([
      { id: clientId, name: 'Sam Lee', idNumber },
      { id: otherId, name: 'Ash Nel', idNumber: 'own number' },
    ]);
  });

  it('brings the number and the address to needs analyses and documents for signature', async () => {
    expect(await resolveCanonicalValueForClient(clientId, 'profile_id_number')).toMatchObject({
      value: idNumber,
    });
    const fields = ['client.id_number', 'client.address', 'key:profile_id_number'].map((token) => ({
      id: token,
      signer_id: 's1',
      value: '',
      metadata: { prefill: { token } },
    }));
    const signer = { id: 's1', client_id: clientId, name: 'Sam Lee' };
    const context = { envelope: { id: 'envelope-1' }, signer, signers: [signer] };
    await resolvePrefilledFields(fields as never, context as never);
    expect(fields.map((field) => field.value)).toEqual([
      idNumber,
      '1 Oak Road, Hatfield',
      idNumber,
    ]);
  });

  it('is known in a will, with the spouse', async () => {
    const path = `/wills/client/${clientId}/profile-prefill`;
    const { profile } = await (await willRoutes.request(path)).json();
    expect(profile).toMatchObject({ idNumber, familyMembers: [{ fullName: 'Ash Lee' }] });
  });

  it('is named with the ID number in a record of advice', async () => {
    const adviser = { id: 'adviser-1', email: 'adviser@example.org' };
    const context = await buildClientContext(clientId, adviser as never);
    expect(context.clientSnapshot.personalInformation).toMatchObject({
      firstName: 'Sam',
      idNumber,
    });
  });
});
