// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kvStore } from './helpers/contract-harness.ts';
import * as kv from '../kv_store.tsx';
import {
  RefundClustersService as refunds,
  type EntityInput,
} from '../locked/refund-clusters-service.ts';

vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);

const actor = 'staff-1';
const company: EntityInput = {
  entityType: 'company',
  businessDetails: { companyName: '  Acacia  ', registrationNumber: '123' },
};
const owner: EntityInput = {
  entityType: 'sole_proprietor',
  personalDetails: { name: '  Sam ', surname: 'Dube' },
};
const invoice = {
  fileName: 'invoice.pdf',
  storagePath: 'receipts/invoice.pdf',
  contentType: 'application/pdf',
  sizeBytes: 1234,
  uploadedBy: actor,
};
function cluster(name = 'North') {
  return refunds.createCluster({
    name,
    description: ' VAT clients ',
    createdBy: actor,
    vatPeriod: 'D',
    vatYearEndMonth: 6,
  });
}

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-04-01T10:00:00Z'));
  // Exercise the real vault using only synthetic data.
  vi.stubGlobal('Deno', {
    env: {
      get: (key: string) =>
        key === 'NW_REFUND_VAULT_KEY' ? 'fixture-only-material-for-refund-tests' : undefined,
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('refund cluster ownership', () => {
  it('counts entities per cluster, orders newer clusters first and preserves fields on archive', async () => {
    const first = await cluster(' West ');
    await refunds.createEntity(first.id, owner, actor);
    vi.setSystemTime(new Date('2026-04-02T10:00:00Z'));
    const newest = await cluster('East');
    const second = await refunds.createEntity(first.id, company, actor);
    const updated = await refunds.updateCluster(first.id, {
      archived: true,
      name: ' ',
      vatYearEndMonth: 13,
    });
    expect(updated).toMatchObject({
      name: 'West',
      description: 'VAT clients',
      vatPeriod: 'D',
      vatYearEndMonth: 2,
      archived: true,
      createdBy: actor,
    });
    expect(await refunds.listClusters()).toEqual([
      { ...newest, entityCount: 0 },
      { ...updated, entityCount: 2 },
    ]);
    expect((await refunds.listEntities(first.id))[0]).toEqual(second);
  });

  it('migrates the legacy VAT period from the same cluster once, ignoring invalid values', async () => {
    kvStore.set('refund-clusters:cluster:old', { id: 'old', name: 'Legacy' });
    kvStore.set('refund-clusters:entity:other:1', { taxDetails: { vatPeriod: 'A' } });
    kvStore.set('refund-clusters:entity:old:2', { taxDetails: { vatPeriod: '?' } });
    expect(await refunds.getCluster('old')).not.toHaveProperty('vatPeriod');
    expect(kv.set).not.toHaveBeenCalled();
    kvStore.set('refund-clusters:entity:old:3', { taxDetails: { vatPeriod: ' b ' } });
    expect(await refunds.getCluster('old')).toMatchObject({ vatPeriod: 'B' });
    kvStore.delete('refund-clusters:entity:old:3');
    expect(await refunds.getCluster('old')).toMatchObject({ vatPeriod: 'B' });
    expect(kv.set).toHaveBeenCalledOnce();
  });

  it('refuses unnamed records and writes to missing clusters', async () => {
    await expect(cluster('  ')).rejects.toThrow(/name is required/);
    await expect(refunds.createEntity('missing', company, actor)).rejects.toMatchObject({
      status: 404,
    });
    await expect(refunds.createManager('missing', { name: 'Ann' }, actor)).rejects.toMatchObject({
      status: 404,
    });
    const { id } = await cluster();
    await expect(
      refunds.createEntity(id, { entityType: 'sole_proprietor' }, actor),
    ).rejects.toMatchObject({ status: 400 });
    await expect(refunds.createEntity(id, { entityType: 'company' }, actor)).rejects.toMatchObject({
      status: 400,
    });
    await expect(refunds.createManager(id, { name: ' ' }, actor)).rejects.toMatchObject({
      status: 400,
    });
    expect(kvStore.size).toBe(1);
  });

  it('only assigns local managers and clears affected assignments on deletion', async () => {
    const { id } = await cluster();
    const { id: other } = await cluster('South');
    const zed = await refunds.createManager(id, { name: ' Zed ', phone: '101' }, actor);
    const anna = await refunds.createManager(id, { name: 'Anna' }, actor);
    const edited = await refunds.updateManager(id, zed.id, { role: ' Accountant ' });
    expect(edited).toMatchObject({ name: 'Zed', phone: '101', role: 'Accountant' });
    await expect(refunds.updateManager(id, anna.id, { name: '' })).rejects.toMatchObject({
      status: 400,
    });
    expect(await refunds.listManagers(id)).toEqual([anna, edited]);
    const remote = await refunds.createEntity(other, { ...owner, managerId: zed.id }, actor);
    expect(remote.managerId).toBeUndefined();
    const sam = await refunds.createEntity(id, { ...owner, managerId: anna.id }, actor);
    const business = await refunds.createEntity(id, { ...company, managerId: zed.id }, actor);
    const changed = await refunds.updateEntity(id, sam.id, {
      entityType: 'sole_proprietor',
      personalDetails: { surname: 'Dlamini' },
    });
    expect(changed.personalDetails).toMatchObject({ name: 'Sam', surname: 'Dlamini' });
    await refunds.deleteManager(id, anna.id);
    expect(await refunds.getManager(id, anna.id)).toBeNull();
    expect(await refunds.getEntityRaw(id, sam.id)).not.toHaveProperty('managerId');
    expect(await refunds.getEntityRaw(id, business.id)).toMatchObject({ managerId: zed.id });
    const cleared = await refunds.updateEntity(id, business.id, {
      entityType: 'company',
      managerId: null,
    });
    expect(cleared.managerId).toBeUndefined();
  });

  it('keeps passwords out of client records, preserves blank edits and replaces only supplied values', async () => {
    const { id } = await cluster();
    const created = await refunds.createEntity(
      id,
      {
        ...company,
        bankingDetails: {
          primary: { bankName: 'Bank A', onlinePassword: 'test-primary' },
          secondary: { bankName: 'Bank B' },
        },
        taxDetails: { efilingUsername: ' tax-user ', efilingPassword: 'test-tax' },
      },
      actor,
    );
    expect(created).toMatchObject({
      bankingDetails: {
        primary: { hasOnlinePassword: true },
        secondary: { hasOnlinePassword: false },
      },
      taxDetails: { efilingUsername: 'tax-user', hasEfilingPassword: true },
    });
    const stored = await refunds.getEntityRaw(id, created.id);
    expect(stored?.taxDetails.efilingPasswordEnc?.ct).toBeTruthy();
    expect(stored?.bankingDetails.primary.onlinePasswordEnc?.ct).toBeTruthy();
    expect(JSON.stringify(stored)).not.toMatch(/test-tax|test-primary/);
    await expect(refunds.revealBankPassword(id, created.id, 'secondary')).rejects.toMatchObject({
      status: 404,
    });
    const edited = await refunds.updateEntity(id, created.id, {
      entityType: 'company',
      businessDetails: { tradingName: ' Acacia Trading ' },
      bankingDetails: {
        primary: { branchCode: '001', onlinePassword: '' },
        secondary: { onlinePassword: 'test-secondary' },
      },
      taxDetails: { efilingPassword: '', currentPeriodVat: '500' },
    });
    expect(edited.businessDetails).toMatchObject({
      companyName: 'Acacia',
      registrationNumber: '123',
      tradingName: 'Acacia Trading',
    });
    expect(edited.bankingDetails.primary).toMatchObject({ bankName: 'Bank A', branchCode: '001' });
    expect(await refunds.revealEfilingPassword(id, created.id)).toBe('test-tax');
    expect(await refunds.revealBankPassword(id, created.id, 'primary')).toBe('test-primary');
    expect(await refunds.revealBankPassword(id, created.id, 'secondary')).toBe('test-secondary');
    await refunds.updateEntity(id, created.id, {
      entityType: 'company',
      taxDetails: { efilingPassword: 'test-replacement' },
    });
    expect(await refunds.revealEfilingPassword(id, created.id)).toBe('test-replacement');
    const listed = await refunds.listEntities(id);
    expect(listed).toEqual([edited]);
    expect(JSON.stringify([created, edited, listed])).not.toMatch(
      /PasswordEnc|test-primary|test-tax|test-secondary|test-replacement/,
    );
  });

  it('deletes a cluster and its related metadata without removing another cluster’s records', async () => {
    const { id } = await cluster();
    const one = await refunds.createEntity(id, owner, actor);
    const two = await refunds.createEntity(id, company, actor);
    await refunds.createManager(id, { name: 'Kim' }, actor);
    const other = await cluster('Other');
    const separate = await refunds.createEntity(other.id, owner, actor);
    const doc = await refunds.saveDocument({
      ...invoice,
      documentType: 'receipt',
      entityId: one.id,
      clusterId: id,
    });
    const otherDoc = await refunds.saveDocument({
      ...invoice,
      documentType: 'receipt',
      entityId: separate.id,
      clusterId: other.id,
    });
    const txn = await refunds.createTransaction(
      id,
      two.id,
      { amount: 100, direction: 'expense' },
      actor,
    );
    expect(await refunds.listClusterDocuments(id)).toEqual([doc]);
    expect(await refunds.listClusterTransactions(id)).toEqual([txn]);
    expect(await refunds.deleteCluster(id)).toEqual({ entitiesDeleted: 2 });
    expect(await refunds.getCluster(id)).toBeNull();
    expect(await refunds.listManagers(id)).toEqual([]);
    expect(await refunds.listEntities(id)).toEqual([]);
    expect(await refunds.getDocument(one.id, doc.id)).toBeNull();
    expect(await refunds.getTransaction(two.id, txn.id)).toBeNull();
    expect(await refunds.listClusterDocuments(other.id)).toEqual([otherDoc]);
    await refunds.deleteDocument(separate.id, otherDoc.id);
    expect(await refunds.listDocuments(separate.id)).toEqual([]);
    expect(await refunds.listEntities(other.id)).toEqual([separate]);
  });
});

describe('VAT-inclusive transactions', () => {
  it.each([
    ['standard', undefined, 15, false],
    ['zero_rated', undefined, 0, false],
    ['exempt', undefined, 0, false],
    ['standard', 15, 15, false],
    ['standard', 12.346, 12.35, true],
    ['standard', -10, 0, true],
    ['standard', 140, 115, true],
  ] as const)(
    'applies %s treatment with override %s',
    async (vatTreatment, vatAmount, expected, overridden) => {
      const { id } = await cluster();
      const entity = await refunds.createEntity(id, owner, actor);
      const txn = await refunds.createTransaction(
        id,
        entity.id,
        { amount: 115, direction: 'income', vatTreatment, vatAmount },
        actor,
      );
      expect(await refunds.getTransaction(entity.id, txn.id)).toMatchObject({
        amount: 115,
        vatAmount: expected,
        vatOverridden: overridden,
        vatTreatment,
        date: '2026-04-01',
      });
    },
  );

  it('recalculates VAT after an amount change while retaining the linked invoice until removal', async () => {
    const { id } = await cluster();
    const entity = await refunds.createEntity(id, company, actor);
    const older = await refunds.createTransaction(
      id,
      entity.id,
      { amount: 100, direction: 'expense', date: '2026-03-15' },
      actor,
    );
    const recent = await refunds.createTransaction(
      id,
      entity.id,
      { amount: 230, direction: 'income' },
      actor,
    );
    expect(older.vatAmount).toBe(13.04);
    expect(await refunds.listTransactions(entity.id)).toEqual([recent, older]);
    const file = { ...invoice, uploadedAt: older.createdAt };
    await refunds.attachTransactionInvoice(entity.id, older.id, file);
    const edited = await refunds.updateTransaction(entity.id, older.id, {
      amount: 345,
      description: '  Office  ',
      vatTreatment: 'standard',
    });
    expect(edited).toMatchObject({
      invoice: file,
      amount: 345,
      vatAmount: 45,
      description: 'Office',
      direction: 'expense',
      date: '2026-03-15',
    });
    const detached = await refunds.removeTransactionInvoice(entity.id, older.id);
    expect(detached).not.toHaveProperty('invoice');
    expect(await refunds.deleteTransaction(entity.id, older.id)).toEqual(detached);
    expect(await refunds.deleteTransaction(entity.id, older.id)).toBeNull();
    expect(await refunds.listTransactions(entity.id)).toEqual([recent]);
  });

  it('rejects missing entities, invalid directions and nonpositive amounts without persisting partial changes', async () => {
    const { id } = await cluster();
    const { id: entityId } = await refunds.createEntity(id, owner, actor);
    const input = { amount: 50, direction: 'income' } as const;
    await expect(refunds.createTransaction('other', entityId, input, actor)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      refunds.createTransaction(id, entityId, { amount: 50 }, actor),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      refunds.createTransaction(id, entityId, { ...input, amount: -2 }, actor),
    ).rejects.toMatchObject({ status: 400 });
    const txn = await refunds.createTransaction(id, entityId, input, actor);
    await expect(refunds.updateTransaction(entityId, txn.id, { amount: 0 })).rejects.toMatchObject({
      status: 400,
    });
    expect(await refunds.listTransactions(entityId)).toEqual([txn]);
  });
});
