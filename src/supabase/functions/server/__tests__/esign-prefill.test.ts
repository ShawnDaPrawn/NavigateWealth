import { describe, expect, it, vi, beforeEach } from 'vitest';

const kvGet = vi.fn();

vi.mock('../kv_store.tsx', () => ({
  get: (...args: unknown[]) => kvGet(...args),
}));

const resolveCanonicalValueForClient = vi.fn();

vi.mock('../form-prefill-resolver.ts', () => ({
  resolveCanonicalValueForClient: (...args: unknown[]) => resolveCanonicalValueForClient(...args),
}));

import { resolvePrefilledFields } from '../esign-prefill.ts';
import type { EsignField, EsignSigner } from '../esign-types.ts';

const clientId = '11111111-1111-1111-1111-111111111111';

const envelope = { envelope_id: 'draft', created_at: '2026-01-01T00:00:00Z' };
const signerDefaults = {
  ...envelope,
  order: 1,
  role: 'Signer',
  status: 'pending',
  access_token: 'test',
  requires_otp: false,
  otp_verified: false,
} as const;
const fieldDefaults = {
  ...envelope,
  signer_id: 'primary',
  page: 1,
  x: 0,
  y: 0,
  width: 60,
  height: 20,
  required: false,
};

describe('esign-prefill', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    kvGet.mockResolvedValue({
      personalInformation: {
        firstName: 'Taylor',
        lastName: 'Example',
        profile_tax_number: '9876543210',
      },
    });
    resolveCanonicalValueForClient.mockImplementation(async (_id: string, key: string) => {
      if (key === 'profile_first_name') return { value: 'Taylor', source: 'profile' };
      if (key === 'derived:full_name') return { value: 'Taylor Example', source: 'derived' };
      return null;
    });
  });

  it('resolves key: tokens via unified resolver', async () => {
    const fields: EsignField[] = [
      {
        ...fieldDefaults,
        signer_id: 's1',
        id: 'f1',
        type: 'text',
        value: '',
        metadata: { prefill: { token: 'key:profile_first_name' } },
      },
    ];
    const signer: EsignSigner = {
      ...signerDefaults,
      id: 's1',
      client_id: clientId,
      email: 't@example.com',
      name: 'Taylor Example',
    };

    const resolved = await resolvePrefilledFields(fields, {
      signer,
      envelope: {},
    });

    expect(resolved).toBe(1);
    expect(fields[0].value).toBe('Taylor');
    expect(resolveCanonicalValueForClient).toHaveBeenCalledWith(clientId, 'profile_first_name');
  });
});

it('reads each referenced client once and keeps their fields separate from the assigned signer', async () => {
  kvGet.mockReset();
  const signer = {
    ...signerDefaults,
    id: 'primary',
    name: 'Kim',
    email: 'kim@example.org',
    client_id: 'standalone',
  };
  const other = {
    ...signerDefaults,
    order: 2,
    id: 'second',
    name: 'Lee',
    client_id: clientId,
    email: 'lee@example.org',
  };
  kvGet.mockResolvedValueOnce(null).mockResolvedValueOnce({
    full_name: 'Lee M',
    national_id: 'test-id',
    mobile: '555',
    physical_address: 'Main Road',
  });
  const names = [
    'name',
    'email',
    'phone',
    'id_number',
    'address',
    'tax_number',
    'date_of_birth',
    'marital_status',
  ];
  const fields: EsignField[] = [signer, other].flatMap((source) =>
    names.map((name) => ({
      ...fieldDefaults,
      id: source.id + name,
      type: 'text' as const,
      value: '',
      metadata: { prefill: { token: 'client.' + name, source_signer_id: source.id } },
    })),
  );
  const count = await resolvePrefilledFields(fields, {
    signer,
    signers: [other, signer],
    envelope: {},
  });
  expect(count).toBe(7);
  expect(fields.map((f) => f.value)).toEqual([
    'Kim',
    signer.email,
    '',
    '',
    '',
    '',
    '',
    '',
    'Lee M',
    other.email,
    '555',
    'test-id',
    'Main Road',
    '',
    '',
    '',
  ]);
  expect(kvGet).toHaveBeenCalledTimes(2);
  expect(kvGet).toHaveBeenLastCalledWith('client:' + clientId);
});

it('retains an answer without a binding and copies only available envelope identifiers', async () => {
  const signer = { ...signerDefaults, id: 'primary', name: 'Sam', email: 'sam@example.org' };
  const fields: EsignField[] = ['advice_case_id', 'product_id', 'request_id'].map((id) => ({
    ...fieldDefaults,
    id,
    type: 'text',
    metadata: { prefill: { token: 'envelope.' + id } },
  }));
  fields.push({ ...fieldDefaults, id: 'manual', type: 'text', value: 'keep' });
  expect(
    await resolvePrefilledFields(fields, { signer, envelope: { product_id: 'product' } }),
  ).toBe(1);
  expect(fields.map((f) => f.value)).toEqual(['', 'product', '', 'keep']);
});

it('prints a choice from the record in words, not as the code the profile stores', async () => {
  const signer = {
    ...signerDefaults,
    id: 'primary',
    name: 'Kim',
    email: 'kim@example.org',
    client_id: clientId,
  };
  kvGet.mockResolvedValue({
    maritalStatus: 'life-partner',
    residentialCity: 'Durban',
    residentialProvince: 'kwazulu-natal',
  });
  resolveCanonicalValueForClient.mockResolvedValue({ value: 'married', source: 'profile' });
  const fields: EsignField[] = (
    ['client.marital_status', 'client.address', 'key:profile_marital_status'] as const
  ).map((token) => ({
    ...fieldDefaults,
    id: token,
    type: 'text',
    value: '',
    metadata: { prefill: { token } },
  }));
  await resolvePrefilledFields(fields, { signer, signers: [signer], envelope: {} });
  expect(fields.map((field) => field.value)).toEqual([
    'Life Partner',
    'Durban, KwaZulu-Natal',
    'Married',
  ]);
});
