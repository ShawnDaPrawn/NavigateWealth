/**
 * Cancel on an entry of a client's file puts it back as it was before the edit.
 *
 * Until 2026-12 it only closed the entry. A bank account number the adviser had
 * cancelled stayed on screen, and the next "Save" of any entry stored it; an
 * entry whose main fields had been cleared was taken off the list for good.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Client, ProfileData } from '../../types';
import { useClientProfile } from '../useClientProfile';

const { fetchQuery, fetchClientProfile, updateClientProfile, post } = vi.hoisted(() => ({
  fetchQuery: vi.fn(),
  fetchClientProfile: vi.fn(),
  updateClientProfile: vi.fn(),
  post: vi.fn(),
}));
const queryClient = { fetchQuery, setQueryData: vi.fn(), invalidateQueries: vi.fn() };

vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => queryClient }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/utils/api/client', () => ({ api: { post } }));
vi.mock('../../api', () => ({
  clientApi: { fetchClientProfile, updateClientProfile },
  getClientProfileQueryOptions: (id: string) => ({ queryKey: ['client-profile', id] }),
}));
vi.mock('../queryKeys', () => ({
  clientKeys: { lists: () => ['clients'], detail: (id: string) => ['clients', id] },
}));

const client = { id: 'client-1', firstName: 'Test', lastName: 'Client', email: 'a@example.test' };

const stored = {
  firstName: 'Test',
  lastName: 'Client',
  employmentStatus: 'self-employed',
  selfEmployedCompanyName: 'Test Traders',
  selfEmployedIndustry: 'Retail',
  selfEmployedDescription: 'A shop',
  assets: [{ id: 'a', type: 'Vehicle', name: 'Car', ownershipType: 'Sole', value: 120000 }],
  liabilities: [{ id: 'l', type: 'Vehicle Finance', name: 'Car loan', provider: 'Bank' }],
  familyMembers: [{ id: 'f', fullName: 'Test Child', relationship: 'Child' }],
  bankAccounts: [
    {
      id: 'b',
      accountHolderName: 'Test Client',
      bankName: 'FNB',
      accountNumber: '1111111111',
      accountType: 'checking',
      branchCode: '250655',
    },
  ],
  employers: [
    { id: 'e1', employerName: 'First', jobTitle: 'Clerk', industry: 'Mining' },
    { id: 'e2', employerName: 'Second', jobTitle: 'Cook', industry: 'Food' },
  ],
  hasChronicConditions: true,
  chronicConditions: [{ id: 'c', conditionName: 'Asthma', treatingDoctor: 'Dr Test' }],
  identityDocuments: [
    {
      id: 'd',
      type: 'passport',
      number: 'A0000001',
      countryOfIssue: 'South Africa',
      fileName: 'passport.pdf',
      fileUrl: 'client-1/passport.pdf',
      isVerified: true,
    },
  ],
};
type List =
  | 'assets'
  | 'liabilities'
  | 'familyMembers'
  | 'bankAccounts'
  | 'employers'
  | 'chronicConditions'
  | 'identityDocuments';

/** Every kind of entry: its list, its handlers' name, an edit, and its main fields cleared. */
const KINDS: Array<{ list: List; name: string; change: object; cleared: object }> = [
  {
    list: 'assets',
    name: 'Asset',
    change: { value: 1 },
    cleared: { type: '', name: '', ownershipType: '' },
  },
  {
    list: 'liabilities',
    name: 'Liability',
    change: { provider: 'Wrong' },
    cleared: { type: '', name: '', provider: '' },
  },
  {
    list: 'familyMembers',
    name: 'FamilyMember',
    change: { fullName: 'Wrong' },
    cleared: { fullName: '', relationship: '' },
  },
  {
    list: 'bankAccounts',
    name: 'BankAccount',
    change: { accountNumber: '2222222222' },
    cleared: { accountHolderName: '', bankName: '', accountNumber: '', accountType: '' },
  },
  {
    list: 'employers',
    name: 'Employer',
    change: { jobTitle: 'Wrong' },
    cleared: { employerName: '', jobTitle: '', industry: '' },
  },
  {
    list: 'chronicConditions',
    name: 'ChronicCondition',
    change: { treatingDoctor: 'Wrong' },
    cleared: { conditionName: '' },
  },
  {
    list: 'identityDocuments',
    name: 'IdentityDocument',
    change: { number: 'Wrong' },
    cleared: { number: '', fileName: undefined, fileUrl: undefined },
  },
];

type Handler = (...args: unknown[]) => unknown;

async function open(record: object = stored) {
  fetchQuery.mockResolvedValue(record);
  fetchClientProfile.mockResolvedValue({ success: true, data: record });
  const hook = renderHook((props: { client: Client }) => useClientProfile(props.client), {
    initialProps: { client: client as unknown as Client },
  });
  await waitFor(() => expect(hook.result.current.state.loading).toBe(false));
  const state = () => hook.result.current.state;
  const run = (handler: string, ...args: unknown[]) => {
    let answer: unknown;
    act(() => {
      answer = (hook.result.current.actions as unknown as Record<string, Handler>)[handler](
        ...args,
      );
    });
    return answer;
  };
  return { ...hook, state, run, entries: (list: List) => state().profileData[list] as unknown[] };
}
const idOf = (list: List) => stored[list][0].id;
const sent = () => updateClientProfile.mock.lastCall?.[1] as ProfileData;

beforeEach(() => {
  vi.clearAllMocks();
  updateClientProfile.mockReset().mockResolvedValue(undefined);
  post.mockReset();
});

describe.each(KINDS)('Cancel on an entry of $list', ({ list, name, change, cleared }) => {
  it('puts it back and leaves nothing to save', async () => {
    const { run, entries, state } = await open();
    run(`edit${name}`, idOf(list));
    run(`update${name}`, idOf(list), change);
    expect(state().hasChanges).toBe(true);
    run(`cancelEdit${name}`, idOf(list));

    expect(entries(list)).toEqual(stored[list]);
    expect(state().hasChanges).toBe(false);
    expect((state() as unknown as Record<string, Set<string>>)[editSet(list)].size).toBe(0);
  });

  it('does not take a stored one off the list because its fields were cleared', async () => {
    const { run, entries } = await open();
    run(`edit${name}`, idOf(list));
    run(`update${name}`, idOf(list), cleared);
    run(`cancelEdit${name}`, idOf(list));

    expect(entries(list)).toEqual(stored[list]);
  });

  it('takes a blank new one away again, and leaves nothing to save', async () => {
    const { run, entries, state } = await open({ firstName: 'Test', lastName: 'Client' });
    run(`add${name}`, 'national-id');
    const [added] = entries(list) as Array<{ id: string }>;
    run(`cancelEdit${name}`, added.id);

    expect(entries(list)).toEqual([]);
    expect(state().hasChanges).toBe(false);
  });

  it('keeps a new one that was partly filled in, so that it can be corrected', async () => {
    const { run, entries } = await open({ firstName: 'Test', lastName: 'Client' });
    run(`add${name}`, 'national-id');
    const [added] = entries(list) as Array<{ id: string }>;
    const [field] = Object.keys(cleared);
    run(`update${name}`, added.id, { [field]: 'Partly' });
    run(`cancelEdit${name}`, added.id);

    expect(entries(list)).toMatchObject([{ [field]: 'Partly' }]);
  });
});

function editSet(list: List): string {
  return list === 'identityDocuments' ? 'identityDocsInEditMode' : `${list}InEditMode`;
}

describe('what Cancel goes back to', () => {
  it('goes back to what "Save changes" stored while the entry was open', async () => {
    const { run, entries, result, state } = await open();
    run('editFamilyMember', 'f');
    run('updateFamilyMember', 'f', { fullName: 'Second Name' });
    await act(async () => {
      expect(await result.current.actions.handleSave()).toBe(true);
    });
    run('updateFamilyMember', 'f', { fullName: 'Third Name' });
    run('cancelEditFamilyMember', 'f');

    expect(entries('familyMembers')).toMatchObject([{ fullName: 'Second Name' }]);
    expect(state().hasChanges).toBe(false);
  });

  // Saving one entry stores the whole profile, so an open one goes along. It
  // was not finished: Cancel undoes it, and the page says so has to be stored.
  it("goes back to how it was before the edit after another entry's Save", async () => {
    const { run, entries, result, state } = await open();
    run('editBankAccount', 'b');
    run('updateBankAccount', 'b', { accountNumber: '2222222222' });
    run('editFamilyMember', 'f');
    run('updateFamilyMember', 'f', { fullName: 'Second Name' });
    await act(async () => {
      expect(await result.current.actions.saveFamilyMember('f')).toBe(true);
    });
    expect(state().hasChanges).toBe(false);
    run('cancelEditBankAccount', 'b');

    expect(entries('bankAccounts')).toEqual(stored.bankAccounts);
    expect(state().hasChanges).toBe(true);
    await act(async () => {
      await result.current.actions.handleSave();
    });
    expect(sent().bankAccounts).toEqual(stored.bankAccounts);
  });

  it('goes back to the last one saved, not to the first one loaded', async () => {
    const { run, entries, result } = await open();
    run('editAsset', 'a');
    run('updateAsset', 'a', { value: 90000 });
    await act(async () => {
      await result.current.actions.saveAsset('a');
    });
    run('editAsset', 'a');
    run('updateAsset', 'a', { value: 1 });
    run('cancelEditAsset', 'a');

    expect(entries('assets')).toMatchObject([{ value: 90000 }]);
  });

  it('does not bring back an older entry when the record was loaded again meanwhile', async () => {
    const { run, entries, rerender, state } = await open();
    run('editFamilyMember', 'f');
    const newer = [{ ...stored.familyMembers[0], fullName: 'Changed By The Client' }];
    fetchQuery.mockResolvedValue({ ...stored, familyMembers: newer });
    rerender({ client: { ...client } as unknown as Client });
    await waitFor(() => expect(entries('familyMembers')).toEqual(newer));
    run('cancelEditFamilyMember', 'f');

    expect(entries('familyMembers')).toEqual(newer);
    expect(state().hasChanges).toBe(false);
  });

  it('puts self-employment details back', async () => {
    const { run, state } = await open();
    run('editSelfEmployed');
    run('handleInputChange', 'selfEmployedCompanyName', 'Wrong name');
    run('handleInputChange', 'selfEmployedDescription', '');
    run('cancelEditSelfEmployed');

    expect(state().profileData).toMatchObject({
      selfEmployedCompanyName: 'Test Traders',
      selfEmployedDescription: 'A shop',
    });
    expect(state().hasChanges).toBe(false);
    expect(state().selfEmployedInEditMode).toBe(false);
  });

  it('leaves the primary employer as chosen while the entry was open', async () => {
    const { run, entries } = await open();
    run('editEmployer', 'e2');
    run('updateEmployer', 'e2', { jobTitle: 'Wrong' });
    run('setPrimaryEmployer', 'e2');
    run('cancelEditEmployer', 'e2');

    expect(entries('employers')).toMatchObject([
      { id: 'e2', jobTitle: 'Cook', isPrimary: true },
      { id: 'e1', isPrimary: false },
    ]);
  });
});

describe('a file that is still being stored', () => {
  const file = new File(['scan'], 'new.pdf', { type: 'application/pdf' });

  it.each([
    ['identity document', 'IdentityDocument', 'identityDocuments', 'd', 'handleDocumentUpload'],
    ['bank account', 'BankAccount', 'bankAccounts', 'b', 'handleProofOfBankUpload'],
  ] as const)('is not put on an %s after Cancel', async (_kind, name, list, id, upload) => {
    let finish = (_answer: object) => undefined as void;
    post.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    const { run, entries, state } = await open();
    run(`edit${name}`, id);
    run(upload, id, upload === 'handleDocumentUpload' ? { target: { files: [file] } } : file);
    expect(state().saving).toBe(true);
    run(`cancelEdit${name}`, id);
    expect(state().saving).toBe(false);
    await act(async () => finish({ success: true, path: 'client-1/1_new.pdf' }));

    expect(entries(list)).toEqual(stored[list]);
    expect(state().hasChanges).toBe(false);
  });

  it('goes on for another entry', async () => {
    let finish = (_answer: object) => undefined as void;
    post.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    const { run, entries } = await open();
    run('editBankAccount', 'b');
    run('handleProofOfBankUpload', 'b', file);
    run('editIdentityDocument', 'd');
    run('cancelEditIdentityDocument', 'd');
    await act(async () => finish({ success: true, path: 'client-1/1_new.pdf' }));

    expect(entries('bankAccounts')).toMatchObject([
      { proofOfBankDocument: 'client-1/1_new.pdf', proofOfBankFileName: 'new.pdf' },
    ]);
  });
});
