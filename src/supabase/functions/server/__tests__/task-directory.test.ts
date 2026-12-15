import { expect, it, vi } from 'vitest';
import { getTaskDirectory } from '../task-directory.ts';

vi.mock('../constants.ts', () => ({
  isSuperAdminEmail: (email: string) => email === 'root@example.test',
}));
vi.mock('../repositories/kv-repository.ts', () => ({
  createKvRepository: () => ({
    listAll: async () => [
      {
        id: 'root',
        firstName: 'Test',
        lastName: 'Admin',
        email: 'root@example.test',
        status: 'active',
      },
      {
        id: 'staff',
        firstName: ' Alex ',
        lastName: 'Jones',
        idNumber: 'private',
        status: 'active',
      },
      { id: 'pending', firstName: 'Invited', status: 'pending' },
      { id: 'former', firstName: 'Former', status: 'suspended' },
      { id: 'denied', firstName: 'No access', status: 'active' },
    ],
  }),
}));
vi.mock('../repositories/personnel-permissions-repository.ts', () => ({
  permissionRecords: {
    listAll: async () =>
      ['staff', 'pending', 'former', 'denied'].map((personnelId) => ({
        personnelId,
        modules: { tasks: { access: personnelId !== 'denied', capabilities: ['view'] } },
      })),
  },
}));

it('limits the task picker to active staff with access and returns display fields only', async () => {
  expect(await getTaskDirectory('staff')).toEqual({
    selfId: 'staff',
    people: [
      { id: 'staff', name: 'Alex Jones', initials: 'AJ', canReview: false },
      { id: 'root', name: 'Test Admin', initials: 'TA', canReview: true },
    ],
  });
});
