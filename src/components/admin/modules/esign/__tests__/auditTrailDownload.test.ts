// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

const get = vi.hoisted(() => vi.fn());
vi.mock('../../../../../utils/api/client', () => ({ api: { get } }));

import { esignApi } from '../api';

it('saves the activity log of a document as the server wrote it', async () => {
  const file = new Blob(['"Timestamp"'], { type: 'text/csv' });
  get.mockResolvedValue({ blob: async () => file });
  const create = vi.fn(() => 'blob:trail');
  Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await esignApi.downloadAuditTrailCsv('env-0012345');
  expect(get).toHaveBeenCalledWith('/esign/envelopes/env-0012345/audit/export');
  expect(create).toHaveBeenCalledWith(file);
  expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('audit-trail-env-0012.csv');
});
