import { expect, it, vi } from 'vitest';
vi.mock('../kv_store.tsx', async () =>
  (await import('./helpers/contract-harness.ts')).makeKvMock(),
);
vi.mock('../stderr-logger.ts', async () =>
  (await import('./helpers/contract-harness.ts')).makeLoggerMock(),
);
import { kvStore } from './helpers/contract-harness.ts';
import { ProductManagementService } from '../product-management-service.ts';
const service = new ProductManagementService();
it('gives long names with a common prefix distinct bounded codes', async () => {
  const name = 'Test provider '.repeat(5);
  const a = await service.createProvider({ name: name + 'A' });
  const b = await service.createProvider({ name: name + 'B' });
  expect(a.code).toBeTruthy();
  expect(a.code.length).toBeLessThanOrEqual(50);
  expect(a.code).not.toBe(b.code);
});
it('does not claim success or advance the sync time for unsupported legacy operations', async () => {
  kvStore.set('integration:test', { last_sync: 'previous' });
  await expect(service.syncIntegration('test')).rejects.toMatchObject({ statusCode: 501 });
  expect(kvStore.get('integration:test')).toEqual({ last_sync: 'previous' });
  await expect(
    service.uploadProducts(new File(['name\nExample'], 'test.csv')),
  ).rejects.toMatchObject({ statusCode: 501 });
});
