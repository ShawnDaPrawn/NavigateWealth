import type { ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { act, makeTestQueryClient, renderHook, waitFor } from '@/test/utils';
import * as refunds from '../hooks/useRefundClusters';
import { refundClusterKeys as keys } from '../queryKeys';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('@/utils/logger', () => ({ logger: { error: vi.fn() } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function mount<T>(useHook: () => T) {
  const client = makeTestQueryClient();
  const { result } = renderHook(useHook, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return { client, result };
}

beforeEach(() => vi.resetAllMocks());

const address = { clusterId: 'north', entityId: 'shop' };
const shop = '/refund-clusters/north/entities/shop';

describe('refund queries', () => {
  it('waits for a selection before requesting a cluster, its managers or entity records', () => {
    const { result } = mount(() => [
      refunds.useRefundClusterDetail(null),
      refunds.useClusterManagers(null),
      refunds.useEntityDocuments('north', null),
      refunds.useEntityTransactions('north', null),
      ...refunds.useClusterDetails(['']),
      ...refunds.useEntitiesTransactions('', ['a']),
      ...refunds.useManyEntityTransactions([{ clusterId: 'north', entityId: '' }]),
    ]);
    expect(result.current.every((q) => q.fetchStatus === 'idle')).toBe(true);
    expect(api.get).not.toHaveBeenCalled();
  });

  it('shares a cluster between its overview and detail and refreshes both when its manager is removed', async () => {
    const cluster = { id: 'north' };
    let manager: string | undefined = 'm1';
    api.get.mockImplementation(async (url: string) => {
      switch (url) {
        case '/refund-clusters':
          return { clusters: [cluster] };
        case '/refund-clusters/north':
          return { cluster, entities: [{ id: 'shop', managerId: manager }] };
        case '/refund-clusters/north/managers':
          return { managers: manager ? [{ id: manager }] : [] };
        default:
          throw new Error('Unexpected URL ' + url);
      }
    });
    api.delete.mockImplementation(async () => {
      manager = undefined;
    });
    const { result } = mount(() => ({
      list: refunds.useRefundClusters(),
      overview: refunds.useClusterDetails(['north'])[0],
      detail: refunds.useRefundClusterDetail('north'),
      managers: refunds.useClusterManagers('north'),
      remove: refunds.useDeleteManager(),
    }));
    await waitFor(() => expect(result.current.detail.data?.entities[0].managerId).toBe('m1'));
    expect(result.current.managers.data).toEqual([{ id: 'm1' }]);
    expect(result.current.list.data).toEqual([cluster]);
    expect(api.get).toHaveBeenCalledTimes(3);
    await act(async () => {
      await result.current.remove.mutateAsync({ clusterId: 'north', managerId: 'm1' });
    });
    await waitFor(() => expect(result.current.managers.data).toEqual([]));
    expect(result.current.overview.data?.entities[0].managerId).toBeUndefined();
    expect(result.current.detail.data).toBe(result.current.overview.data);
    expect(api.get).toHaveBeenCalledTimes(5);
  });

  it('keeps transactions in requested order across views and refetches only the edited entity', async () => {
    let shopRows = [{ id: 'sale', amount: 115 }];
    const cafeRows = [{ id: 'lunch', amount: 45 }];
    api.get.mockImplementation(async (path: string) => ({
      transactions: path === shop + '/transactions' ? shopRows : cafeRows,
    }));
    api.delete.mockImplementation(async () => {
      shopRows = [];
    });
    const { result } = mount(() => ({
      one: refunds.useEntityTransactions('north', 'shop'),
      group: refunds.useEntitiesTransactions('north', ['shop', 'cafe']),
      many: refunds.useManyEntityTransactions([{ clusterId: 'north', entityId: 'cafe' }, address]),
      remove: refunds.useDeleteTransaction(),
    }));
    await waitFor(() =>
      expect(result.current.many.map((q) => q.data)).toEqual([cafeRows, shopRows]),
    );
    expect(result.current.group.map((q) => q.data)).toEqual([shopRows, cafeRows]);
    expect(api.get).toHaveBeenCalledTimes(2);
    await act(async () => {
      await result.current.remove.mutateAsync({ ...address, txnId: 'sale' });
    });
    await waitFor(() => expect(result.current.one.data).toEqual([]));
    expect(result.current.group.map((q) => q.data)).toEqual([[], cafeRows]);
    expect(result.current.many.map((q) => q.data)).toEqual([cafeRows, []]);
    expect(api.get).toHaveBeenCalledTimes(3);
    expect(api.get).toHaveBeenLastCalledWith(shop + '/transactions');
  });

  it('refreshes the document list after an upload and keeps the signed URL out of the list cache', async () => {
    const file = new File(['example'], 'proof.pdf');
    const document = { id: 'doc', fileName: file.name };
    const location = shop + '/documents';
    api.get
      .mockResolvedValueOnce({ documents: [] })
      .mockResolvedValueOnce({ documents: [document] })
      .mockResolvedValueOnce({ url: '/signed/proof' });
    api.post.mockResolvedValueOnce({ document });
    const { result } = mount(() => ({
      list: refunds.useEntityDocuments('north', 'shop'),
      upload: refunds.useUploadDocument(),
      open: refunds.useViewDocument(),
    }));
    await waitFor(() => expect(result.current.list.data).toEqual([]));
    await act(async () => {
      await result.current.upload.mutateAsync({ ...address, documentType: 'proof', file });
    });
    expect(api.post).toHaveBeenCalledWith(location, expect.any(FormData));
    expect(api.post.mock.calls[0][1].get('file')).toBe(file);
    await waitFor(() => expect(result.current.list.data).toEqual([document]));
    await act(async () => {
      await expect(result.current.open.mutateAsync({ ...address, docId: 'doc' })).resolves.toBe(
        '/signed/proof',
      );
    });
    expect(api.get).toHaveBeenLastCalledWith(location + '/doc/url');
    expect(result.current.list.data).toEqual([document]);
  });
});

// Seed inactive views so we can distinguish invalidated data from unrelated
// cached results, even when the user has closed the editor before a save.
const views = {
  list: keys.lists(),
  detail: keys.detail('north'),
  managers: keys.managers('north'),
  transactions: keys.transactions('shop'),
  documents: keys.documents('shop'),
  otherCluster: keys.detail('south'),
};
type View = keyof typeof views;
function change<T>(
  useAction: () => { mutateAsync: (input: T) => Promise<unknown> },
  input: NoInfer<T>,
  message: string,
  affected: View[],
) {
  return {
    message,
    affected,
    useRun() {
      const action = useAction();
      return () => action.mutateAsync(input);
    },
  };
}

const manager = { name: 'Sam', email: 'sam@example.com', phone: '', notes: '', role: 'Admin' };
const entity = {
  entityType: 'sole_proprietor',
  personalDetails: { name: 'Sam', surname: 'Lee', physicalAddress: '' },
} as const;
const txn = {
  date: '2026-04-01',
  description: 'Sale',
  amount: 115,
  direction: 'income',
  vatTreatment: 'standard',
} as const;
const transaction = { ...address, txnId: 'sale' };
const pdf = new File(['test'], 'invoice.pdf');

describe('refund changes', () => {
  it.each([
    change(
      refunds.useCreateCluster,
      { name: 'North', description: '', vatPeriod: 'A' },
      'Refund cluster created',
      ['list'],
    ),
    change(
      refunds.useUpdateCluster,
      { clusterId: 'north', patch: { archived: true } },
      'Cluster updated',
      ['list', 'detail'],
    ),
    change(refunds.useDeleteCluster, 'north', 'Cluster deleted', Object.keys(views) as View[]),
    change(refunds.useCreateEntity, { clusterId: 'north', entity }, 'Entity added', [
      'list',
      'detail',
    ]),
    change(refunds.useUpdateEntity, { ...address, entity }, 'Entity updated', ['detail']),
    change(refunds.useDeleteEntity, address, 'Entity deleted', ['list', 'detail']),
    change(refunds.useCreateManager, { clusterId: 'north', manager }, 'Manager added', [
      'managers',
    ]),
    change(
      refunds.useUpdateManager,
      { clusterId: 'north', managerId: 'm1', manager },
      'Manager updated',
      ['managers'],
    ),
    change(refunds.useDeleteDocument, { ...address, docId: 'doc' }, 'Document deleted', [
      'documents',
    ]),
    change(refunds.useCreateTransaction, { ...address, txn }, 'Transaction added', [
      'transactions',
    ]),
    change(refunds.useUpdateTransaction, { ...transaction, txn }, 'Transaction updated', [
      'transactions',
    ]),
    change(refunds.useUploadTransactionInvoice, { ...transaction, file: pdf }, 'Invoice uploaded', [
      'transactions',
    ]),
    change(refunds.useDeleteTransactionInvoice, transaction, 'Invoice deleted', ['transactions']),
  ])(
    'refreshes only affected views after “$message” and leaves the cache intact on failure',
    async ({ useRun, affected, message }) => {
      const { client, result } = mount(useRun);
      const stale = () =>
        Object.entries(views)
          .filter(([, key]) => client.getQueryState(key)?.isInvalidated)
          .map(([view]) => view);
      for (const key of Object.values(views)) client.setQueryData(key, []);
      const failure = new Error('Request declined');
      for (const method of [api.post, api.put, api.delete]) {
        method
          .mockRejectedValueOnce(failure)
          .mockResolvedValue({ cluster: { id: 'north' }, entity, manager, transaction: txn });
      }
      await act(async () => {
        await expect(result.current()).rejects.toThrow(failure);
      });
      expect(toast.error).toHaveBeenCalledWith(expect.any(String), {
        description: failure.message,
      });
      expect(toast.success).not.toHaveBeenCalled();
      expect(stale()).toEqual([]);
      await act(async () => {
        await result.current();
      });
      expect(stale()).toEqual(affected);
      expect(toast.success).toHaveBeenCalledExactlyOnceWith(message);
    },
  );

  it('returns a short-lived invoice link and surfaces an expired link without replacing transaction data', async () => {
    const { client, result } = mount(refunds.useViewTransactionInvoice);
    client.setQueryData(views.transactions, [txn]);
    api.get
      .mockResolvedValueOnce({ url: '/signed/invoice' })
      .mockRejectedValueOnce(new Error('Expired'));
    await act(async () => {
      await expect(result.current.mutateAsync(transaction)).resolves.toBe('/signed/invoice');
    });
    expect(api.get).toHaveBeenCalledWith(shop + '/transactions/sale/invoice/url');
    await act(async () => {
      await expect(result.current.mutateAsync(transaction)).rejects.toThrow('Expired');
    });
    expect(toast.error).toHaveBeenCalledWith('Failed to open invoice', { description: 'Expired' });
    expect(client.getQueryData(views.transactions)).toEqual([txn]);
  });

  it('requires an explicit action for each sensitive read and never adds the result to the entity query', async () => {
    const { client, result } = mount(() => ({
      bank: refunds.useRevealBankPassword(),
      tax: refunds.useRevealEfilingPassword(),
    }));
    client.setQueryData(views.detail, { entities: [entity] });
    expect(api.post).not.toHaveBeenCalled();
    api.post
      .mockResolvedValueOnce({ password: 'fixture-bank' })
      .mockResolvedValueOnce({ password: 'fixture-tax' });
    await act(async () => {
      await expect(
        result.current.bank.mutateAsync({ ...address, account: 'secondary' }),
      ).resolves.toBe('fixture-bank');
      await expect(result.current.tax.mutateAsync(address)).resolves.toBe('fixture-tax');
    });
    expect(api.post.mock.calls).toEqual([
      [shop + '/bank-password/reveal', { account: 'secondary' }],
      [shop + '/efiling-password/reveal'],
    ]);
    expect(client.getQueryData(views.detail)).toEqual({ entities: [entity] });
  });
});
