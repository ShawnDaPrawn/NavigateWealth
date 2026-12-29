import { describe, it, expect, vi, beforeEach } from 'vitest';
import { logger } from '../../../../../utils/logger';
import {
  REASSIGN_BATCH_SIZE,
  reassignPersonnelClients,
  fetchPersonnel,
  fetchPersonnelById,
  invitePersonnel,
  createPersonnelAccount,
  resendPersonnelInvite,
  cancelPersonnelInvite,
  updatePersonnel,
  deletePersonnel,
  fetchPersonnelClients,
  addPersonnelDocument,
  fetchSuperAdminProfile,
  updateSuperAdminProfile,
  fetchPermissions,
  updatePermissions,
  fetchMyPermissions,
  fetchAllPermissions,
  fetchPermissionAudit,
  backfillAuthRoles,
  personnelApi,
  suspendPersonnelAccess,
  restorePersonnelAccess,
  sendPersonnelPasswordReset,
} from '../api';

const mockApiGet = vi.fn();
const mockApiPost = vi.fn();
const mockApiPut = vi.fn();
const mockApiDelete = vi.fn();

vi.mock('../../../../../utils/api/client', () => ({
  api: {
    get: (...args: unknown[]) => mockApiGet(...args),
    post: (...args: unknown[]) => mockApiPost(...args),
    put: (...args: unknown[]) => mockApiPut(...args),
    delete: (...args: unknown[]) => mockApiDelete(...args),
  },
}));

vi.mock('../../../../../utils/logger', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

const MOCK_PERSONNEL = {
  id: 'per-001',
  name: 'Alice Adviser',
  firstName: 'Alice',
  lastName: 'Adviser',
  email: 'alice@nw.com',
  phone: '0821234567',
  role: 'adviser',
  status: 'active',
  branch: 'Cape Town',
  commissionSplit: 50,
  updatedAt: '2025-01-01T00:00:00Z',
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('fetchPersonnel', () => {
  it('returns normalised personnel list', async () => {
    mockApiGet.mockResolvedValue({ data: [MOCK_PERSONNEL] });
    const result = await fetchPersonnel();
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('Alice Adviser');
    expect(mockApiGet).toHaveBeenCalledWith('personnel/list');
  });

  it('rethrows an API error so the page can show it (not "No personnel yet")', async () => {
    mockApiGet.mockRejectedValue(new Error('Network error'));
    await expect(fetchPersonnel()).rejects.toThrow('Network error');
  });

  it('filters by role client-side', async () => {
    const adviser = { ...MOCK_PERSONNEL, role: 'adviser' };
    const admin = { ...MOCK_PERSONNEL, id: 'per-002', role: 'admin' };
    mockApiGet.mockResolvedValue({ data: [adviser, admin] });
    const result = await fetchPersonnel({ roles: ['adviser'] });
    expect(result).toHaveLength(1);
    expect(result[0].role).toBe('adviser');
  });

  it('filters by status client-side', async () => {
    const active = { ...MOCK_PERSONNEL, status: 'active' };
    const suspended = { ...MOCK_PERSONNEL, id: 'per-002', status: 'suspended' };
    mockApiGet.mockResolvedValue({ data: [active, suspended] });
    const result = await fetchPersonnel({ statuses: ['active'] });
    expect(result).toHaveLength(1);
    expect(result[0].status).toBe('active');
  });

  it('normalises name from firstName+lastName when name absent', async () => {
    const raw = {
      id: 'p1',
      firstName: 'Bob',
      lastName: 'Smith',
      email: 'bob@nw.com',
      role: 'admin',
      status: 'active',
      commissionSplit: 0,
    };
    mockApiGet.mockResolvedValue({ data: [raw] });
    const result = await fetchPersonnel();
    expect(result[0].name).toBe('Bob Smith');
  });

  it('falls back to email as name when no name fields', async () => {
    const raw = {
      id: 'p1',
      email: 'anon@nw.com',
      role: 'admin',
      status: 'active',
      commissionSplit: 0,
    };
    mockApiGet.mockResolvedValue({ data: [raw] });
    const result = await fetchPersonnel();
    expect(result[0].name).toBe('anon@nw.com');
  });

  it('normalises the identity fields: trimmed, the ID without spaces, the date to a day', async () => {
    mockApiGet.mockResolvedValue({
      data: [
        {
          ...MOCK_PERSONNEL,
          idNumber: ' 800101 5009 087 ',
          passportNumber: ' A1234567 ',
          dateOfBirth: '1980-01-01T00:00:00.000Z',
          nationality: ' South African ',
        },
      ],
    });
    const [person] = await fetchPersonnel();
    expect(person.idNumber).toBe('8001015009087');
    expect(person.passportNumber).toBe('A1234567');
    expect(person.dateOfBirth).toBe('1980-01-01');
    expect(person.nationality).toBe('South African');
  });

  it('leaves identity fields absent when the server withheld them or sent junk', async () => {
    mockApiGet.mockResolvedValue({
      data: [
        MOCK_PERSONNEL,
        {
          ...MOCK_PERSONNEL,
          id: 'per-002',
          idNumber: 123,
          dateOfBirth: 'yesterday',
          nationality: '',
        },
      ],
    });
    const result = await fetchPersonnel();
    for (const person of result) {
      expect(person).not.toHaveProperty('idNumber');
      expect(person).not.toHaveProperty('passportNumber');
      expect(person).not.toHaveProperty('dateOfBirth');
      expect(person).not.toHaveProperty('nationality');
    }
  });
});

describe('fetchPersonnelById', () => {
  it('returns personnel member when found', async () => {
    mockApiGet.mockResolvedValue({ data: [MOCK_PERSONNEL] });
    const result = await fetchPersonnelById('per-001');
    expect(result?.id).toBe('per-001');
  });

  it('returns null when not found', async () => {
    mockApiGet.mockResolvedValue({ data: [MOCK_PERSONNEL] });
    const result = await fetchPersonnelById('nonexistent');
    expect(result).toBeNull();
  });

  it('returns null on API error', async () => {
    mockApiGet.mockRejectedValue(new Error('Network error'));
    const result = await fetchPersonnelById('per-001');
    expect(result).toBeNull();
  });
});

describe('invitePersonnel', () => {
  it('posts invite and returns new personnel', async () => {
    mockApiPost.mockResolvedValue({ data: MOCK_PERSONNEL });
    const result = await invitePersonnel({ email: 'alice@nw.com', role: 'adviser' } as never);
    expect(result).toEqual(MOCK_PERSONNEL);
    expect(mockApiPost).toHaveBeenCalledWith('personnel/invite', expect.any(Object));
  });

  it('throws on API error', async () => {
    mockApiPost.mockRejectedValue(new Error('Invite failed'));
    await expect(invitePersonnel({ email: 'x@nw.com' } as never)).rejects.toThrow('Invite failed');
  });
});

describe('createPersonnelAccount', () => {
  it('posts and returns profile with recoveryLink', async () => {
    const profile = { ...MOCK_PERSONNEL };
    mockApiPost.mockResolvedValue({ data: { profile, recoveryLink: 'https://reset.link' } });
    const result = await createPersonnelAccount({
      email: 'alice@nw.com',
      role: 'adviser',
    } as never);
    expect(result.profile.id).toBe('per-001');
    expect(result.recoveryLink).toBe('https://reset.link');
  });

  it('throws on API error', async () => {
    mockApiPost.mockRejectedValue(new Error('Create failed'));
    await expect(createPersonnelAccount({ email: 'x@nw.com' } as never)).rejects.toThrow(
      'Create failed',
    );
  });
});

describe('resendPersonnelInvite', () => {
  it('posts resend-invite and returns result', async () => {
    mockApiPost.mockResolvedValue({ data: { success: true, email: 'alice@nw.com' } });
    const result = await resendPersonnelInvite('per-001');
    expect(result.success).toBe(true);
    expect(mockApiPost).toHaveBeenCalledWith('personnel/resend-invite/per-001');
  });

  it('throws on API error', async () => {
    mockApiPost.mockRejectedValue(new Error('Failed'));
    await expect(resendPersonnelInvite('per-001')).rejects.toThrow('Failed');
  });
});

describe('cancelPersonnelInvite', () => {
  it('deletes invite and returns result', async () => {
    mockApiDelete.mockResolvedValue({ data: { success: true, email: 'alice@nw.com' } });
    const result = await cancelPersonnelInvite('per-001');
    expect(result.success).toBe(true);
    expect(mockApiDelete).toHaveBeenCalledWith('personnel/invite/per-001');
  });

  it('throws on API error', async () => {
    mockApiDelete.mockRejectedValue(new Error('Failed'));
    await expect(cancelPersonnelInvite('per-001')).rejects.toThrow('Failed');
  });
});

describe('updatePersonnel', () => {
  it('puts update and returns updated personnel', async () => {
    const updated = { ...MOCK_PERSONNEL, phone: '0999999999' };
    mockApiPut.mockResolvedValue({ data: updated });
    const result = await updatePersonnel('per-001', { phone: '0999999999' } as never);
    expect(result.phone).toBe('0999999999');
    expect(mockApiPut).toHaveBeenCalledWith('personnel/per-001', { phone: '0999999999' });
  });

  it('throws on API error', async () => {
    mockApiPut.mockRejectedValue(new Error('Update failed'));
    await expect(updatePersonnel('per-001', {})).rejects.toThrow('Update failed');
  });

  it('logs the field names of a failed update, never an ID number or date of birth', async () => {
    const { logger } = await import('../../../../../utils/logger');
    mockApiPut.mockRejectedValue(new Error('Update failed'));
    await expect(
      updatePersonnel('per-001', { idNumber: '8001015009087', dateOfBirth: '1980-01-01' }),
    ).rejects.toThrow('Update failed');
    const logged = JSON.stringify(vi.mocked(logger.error).mock.calls.at(-1));
    expect(logged).toContain('idNumber');
    expect(logged).not.toContain('8001015009087');
    expect(logged).not.toContain('1980-01-01');
  });
});

describe('deletePersonnel', () => {
  it('puts suspended status as soft delete', async () => {
    mockApiPut.mockResolvedValue(undefined);
    await deletePersonnel('per-001');
    expect(mockApiPut).toHaveBeenCalledWith('personnel/per-001', { status: 'suspended' });
  });

  it('throws on API error', async () => {
    mockApiPut.mockRejectedValue(new Error('Delete failed'));
    await expect(deletePersonnel('per-001')).rejects.toThrow('Delete failed');
  });
});

describe('fetchPersonnelClients', () => {
  it('returns clients for personnel member', async () => {
    const clients = [{ id: 'c1', name: 'Client One' }];
    mockApiGet.mockResolvedValue({ data: clients });
    const result = await fetchPersonnelClients('per-001');
    expect(result).toEqual(clients);
    expect(mockApiGet).toHaveBeenCalledWith('personnel/per-001/clients');
  });

  it('reports a failure: an empty book would read as "no clients"', async () => {
    mockApiGet.mockRejectedValue(new Error('Not found'));
    await expect(fetchPersonnelClients('per-001')).rejects.toThrow('Not found');
  });
});

describe('addPersonnelDocument', () => {
  it('posts document and returns last document in array', async () => {
    const doc = {
      id: 'doc-001',
      name: 'Contract',
      type: 'contract',
      url: 'https://x.com/doc',
      uploadedAt: '2025-01-01',
    };
    mockApiPost.mockResolvedValue({ data: [doc] });
    const result = await addPersonnelDocument({
      personnelId: 'per-001',
      name: 'Contract',
      type: 'contract',
      url: 'https://x.com/doc',
    } as never);
    expect(result.id).toBe('doc-001');
  });

  it('returns generated doc when API returns empty array', async () => {
    mockApiPost.mockResolvedValue({ data: [] });
    const result = await addPersonnelDocument({
      personnelId: 'per-001',
      name: 'Cert',
      type: 'certificate',
      url: 'https://x.com/cert',
    } as never);
    expect(result.name).toBe('Cert');
  });

  it('throws on API error', async () => {
    mockApiPost.mockRejectedValue(new Error('Upload failed'));
    await expect(addPersonnelDocument({ personnelId: 'per-001' } as never)).rejects.toThrow(
      'Upload failed',
    );
  });
});

describe('fetchSuperAdminProfile', () => {
  it('returns super admin profile when found', async () => {
    const superAdmin = { ...MOCK_PERSONNEL, role: 'super_admin' };
    mockApiGet.mockResolvedValue({ data: [superAdmin] });
    const result = await fetchSuperAdminProfile();
    expect(result?.id).toBe('per-001');
    expect(result?.email).toBe('alice@nw.com');
  });

  it('returns null when no super admin exists', async () => {
    mockApiGet.mockResolvedValue({ data: [MOCK_PERSONNEL] });
    const result = await fetchSuperAdminProfile();
    expect(result).toBeNull();
  });

  it('returns null on error', async () => {
    mockApiGet.mockRejectedValue(new Error('Failed'));
    const result = await fetchSuperAdminProfile();
    expect(result).toBeNull();
  });
});

describe('fetchPermissions', () => {
  it('returns permissions for personnel', async () => {
    const perms = {
      personnelId: 'per-001',
      modules: { clients: true },
      updatedAt: '2025-01-01',
      updatedBy: 'admin',
    };
    mockApiGet.mockResolvedValue({ data: perms });
    const result = await fetchPermissions('per-001');
    expect(result.personnelId).toBe('per-001');
    expect(mockApiGet).toHaveBeenCalledWith('personnel/permissions/per-001');
  });

  it('distinguishes a failed read from a member with no access', async () => {
    mockApiGet.mockRejectedValue(new Error('Failed'));
    await expect(fetchPermissions('per-001')).rejects.toThrow('Failed');
  });
});

describe('updatePermissions', () => {
  it('puts permissions and returns updated set', async () => {
    const perms = {
      personnelId: 'per-001',
      modules: { clients: true },
      updatedAt: '2025-01-01',
      updatedBy: 'admin',
    };
    mockApiPut.mockResolvedValue({ data: perms });
    const result = await updatePermissions({
      personnelId: 'per-001',
      expectedUpdatedAt: null,
      modules: { clients: { access: true, capabilities: ['view'] } },
    });
    expect(result.personnelId).toBe('per-001');
    expect(mockApiPut).toHaveBeenCalledWith(
      'personnel/permissions/per-001',
      {
        expectedUpdatedAt: null,
        modules: { clients: { access: true, capabilities: ['view'] } },
      },
      { retryTransientFailures: false },
    );
  });

  it('throws on API error', async () => {
    mockApiPut.mockRejectedValue(new Error('Failed'));
    await expect(
      updatePermissions({ expectedUpdatedAt: null, personnelId: 'per-001', modules: {} }),
    ).rejects.toThrow('Failed');
  });
});

describe('fetchMyPermissions', () => {
  it('returns current user permissions', async () => {
    const perms = {
      personnelId: 'per-001',
      modules: { admin: true },
      updatedAt: '2025-01-01',
      updatedBy: 'system',
      isSuperAdmin: true,
    };
    mockApiGet.mockResolvedValue({ data: perms });
    const result = await fetchMyPermissions();
    expect(result.isSuperAdmin).toBe(true);
    expect(mockApiGet).toHaveBeenCalledWith('personnel/permissions/me');
  });

  it('returns fail-open defaults on error', async () => {
    mockApiGet.mockRejectedValue(new Error('Auth error'));
    const result = await fetchMyPermissions();
    expect(result.isSuperAdmin).toBe(false);
    expect(result.modules).toEqual({});
  });

  // Regression: caching "no modules" for a dropped connection collapsed the
  // sidebar to Dashboard + Notes and kept it collapsed after reconnecting.
  it('rethrows a network failure instead of answering "no access"', async () => {
    const networkError = Object.assign(new Error('Network error. Please check your connection.'), {
      statusCode: 0,
      code: 'NETWORK_ERROR',
    });
    mockApiGet.mockRejectedValue(networkError);
    await expect(fetchMyPermissions()).rejects.toBe(networkError);
  });
});

describe('fetchAllPermissions', () => {
  it('returns all permission sets', async () => {
    const sets = [
      { personnelId: 'per-001', modules: {}, updatedAt: '2025-01-01', updatedBy: 'admin' },
    ];
    mockApiGet.mockResolvedValue({ data: sets });
    const result = await fetchAllPermissions();
    expect(result).toEqual(sets);
    expect(mockApiGet).toHaveBeenCalledWith('personnel/permissions/all');
  });

  it('reports a failure: an empty list would read as "No access" for everyone', async () => {
    mockApiGet.mockRejectedValue(new Error('Failed'));
    await expect(fetchAllPermissions()).rejects.toThrow('Failed');
  });
});

describe('fetchPermissionAudit', () => {
  it('returns permission audit entries', async () => {
    const entries = [
      { id: 'audit-001', action: 'updated', changedBy: 'admin', changedAt: '2025-01-01' },
    ];
    mockApiGet.mockResolvedValue({ data: entries });
    const result = await fetchPermissionAudit('per-001');
    expect(result).toEqual(entries);
    expect(mockApiGet).toHaveBeenCalledWith('personnel/audit/permissions/per-001');
  });

  it('reports a failure: an empty history would read as "no changes"', async () => {
    mockApiGet.mockRejectedValue(new Error('Failed'));
    await expect(fetchPermissionAudit('per-001')).rejects.toThrow('Failed');
  });
});

describe('backfillAuthRoles', () => {
  it('posts dry-run backfill by default', async () => {
    const result = {
      dryRun: true,
      totalPersonnel: 5,
      checked: 5,
      updated: 0,
      skipped: 5,
      errors: 0,
      details: [],
    };
    mockApiPost.mockResolvedValue(result);
    const res = await backfillAuthRoles();
    expect(res.dryRun).toBe(true);
    expect(mockApiPost).toHaveBeenCalledWith('personnel/maintenance/backfill-roles', {
      dryRun: true,
    });
  });

  it('posts live backfill when dryRun is false', async () => {
    const result = {
      dryRun: false,
      totalPersonnel: 5,
      checked: 5,
      updated: 2,
      skipped: 3,
      errors: 0,
      details: [],
    };
    mockApiPost.mockResolvedValue(result);
    const res = await backfillAuthRoles(false);
    expect(res.updated).toBe(2);
  });

  it('throws on API error', async () => {
    mockApiPost.mockRejectedValue(new Error('Maintenance failed'));
    await expect(backfillAuthRoles()).rejects.toThrow('Maintenance failed');
  });
});

describe('personnelApi object', () => {
  it('exposes all expected functions', () => {
    expect(typeof personnelApi.fetch).toBe('function');
    expect(typeof personnelApi.fetchById).toBe('function');
    expect(typeof personnelApi.invite).toBe('function');
    expect(typeof personnelApi.createAccount).toBe('function');
    expect(typeof personnelApi.update).toBe('function');
    expect(typeof personnelApi.delete).toBe('function');
    expect(typeof personnelApi.fetchPermissions).toBe('function');
    expect(typeof personnelApi.fetchMyPermissions).toBe('function');
    expect(typeof personnelApi.backfillAuthRoles).toBe('function');
  });
});

describe('staff account access (shared /security routes)', () => {
  beforeEach(() => {
    mockApiPost.mockReset();
    mockApiPut.mockReset();
  });

  it('suspends sign-in with the reason, then marks the staff record suspended', async () => {
    mockApiPost.mockResolvedValue({ success: true });
    mockApiPut.mockResolvedValue({ data: {} });
    await suspendPersonnelAccess('per-001', '  Left the practice ');
    expect(mockApiPost).toHaveBeenCalledWith('/security/per-001/suspend', {
      suspended: true,
      reason: 'Left the practice',
    });
    expect(mockApiPut).toHaveBeenCalledWith('personnel/per-001', { status: 'suspended' });
  });

  it('does not touch the staff record when the suspension is refused', async () => {
    mockApiPost.mockResolvedValue({ success: false, error: 'Forbidden' });
    await expect(suspendPersonnelAccess('per-001', '')).rejects.toThrow('Forbidden');
    expect(mockApiPut).not.toHaveBeenCalled();
  });

  it('restores sign-in and marks the record active', async () => {
    mockApiPost.mockResolvedValue({ success: true });
    mockApiPut.mockResolvedValue({ data: {} });
    await restorePersonnelAccess('per-001');
    expect(mockApiPost).toHaveBeenCalledWith('/security/per-001/suspend', { suspended: false });
    expect(mockApiPut).toHaveBeenCalledWith('personnel/per-001', { status: 'active' });
  });

  it('sends a reset link through the admin reset with a random password nobody sees', async () => {
    mockApiPost.mockResolvedValue({ success: true });
    await sendPersonnelPasswordReset('per-001');
    const [url, body] = mockApiPost.mock.calls[0];
    expect(url).toBe('/security/per-001/password');
    expect(body.emailPassword).toBe(true);
    expect(body.newPassword.length).toBeGreaterThanOrEqual(8);
    await sendPersonnelPasswordReset('per-001');
    expect(mockApiPost.mock.calls[1][1].newPassword).not.toBe(body.newPassword);
  });

  it('does not count a reset as sent when the email was refused', async () => {
    mockApiPost.mockResolvedValue({ success: true, linkSent: false });
    await expect(sendPersonnelPasswordReset('per-001')).rejects.toThrow(
      'Their old password no longer works, so try again.',
    );
  });
});

describe('reassignPersonnelClients', () => {
  beforeEach(() => {
    mockApiPost.mockReset();
  });

  it('sends a large book in batches the server accepts and merges the results', async () => {
    const ids = Array.from({ length: 450 }, (_, i) => `c${i}`);
    mockApiPost.mockImplementation((_url: string, body: { clientIds: string[] }) =>
      Promise.resolve({ data: { reassigned: body.clientIds, skipped: [] } }),
    );
    const result = await reassignPersonnelClients('from', 'to', ids);
    expect(mockApiPost).toHaveBeenCalledTimes(3);
    for (const call of mockApiPost.mock.calls) {
      expect((call[1] as { clientIds: string[] }).clientIds.length).toBeLessThanOrEqual(
        REASSIGN_BATCH_SIZE,
      );
    }
    expect(result.reassigned).toHaveLength(450);
  });

  it('says how many moved when a later batch fails', async () => {
    const ids = Array.from({ length: 250 }, (_, i) => `c${i}`);
    mockApiPost
      .mockResolvedValueOnce({ data: { reassigned: ids.slice(0, 200), skipped: [] } })
      .mockRejectedValueOnce(new Error('Server error'));
    await expect(reassignPersonnelClients('from', 'to', ids)).rejects.toThrow(
      'Moved 200 of 250 clients, then the rest failed: Server error',
    );
  });
});

it('keeps names, addresses and links out of the log when a request fails', async () => {
  for (const send of [mockApiPost, mockApiPut]) send.mockRejectedValue(new Error('No answer'));
  mockApiGet.mockResolvedValue({ data: [{ ...MOCK_PERSONNEL, role: 'super_admin' }] });
  const person = {
    firstName: 'Nomsa',
    lastName: 'Made-Up',
    email: 'nomsa@example.test',
    phone: '0821234567',
    name: 'nomsa-contract.pdf',
    url: 'https://files.example.test/nomsa',
    personnelId: 'per-001',
    role: 'adviser',
  } as never;
  for (const request of [
    invitePersonnel,
    createPersonnelAccount,
    addPersonnelDocument,
    updateSuperAdminProfile,
  ]) {
    await expect(request(person)).rejects.toThrow('No answer');
  }
  expect(logger.error).toHaveBeenCalledTimes(4);
  expect(JSON.stringify(vi.mocked(logger.error).mock.calls)).not.toMatch(
    /nomsa|Made-Up|0821234567/i,
  );
});
