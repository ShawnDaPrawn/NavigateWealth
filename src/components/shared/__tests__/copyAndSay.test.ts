import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { copyToClipboard } from '@/utils/clipboard';
import { copyAndSay } from '../copyAndSay';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/utils/clipboard', () => ({ copyToClipboard: vi.fn() }));

const copy = vi.mocked(copyToClipboard);

describe('copyAndSay', () => {
  beforeEach(() => vi.clearAllMocks());

  it('says that a text was copied', async () => {
    copy.mockResolvedValueOnce(undefined);
    expect(await copyAndSay('one')).toBe(true);
    expect(copy).toHaveBeenCalledWith('one');
    expect(toast.success).toHaveBeenCalledWith('Copied to clipboard');
    copy.mockResolvedValueOnce(undefined);
    await copyAndSay('two', 'Envelope ID copied');
    expect(toast.success).toHaveBeenLastCalledWith('Envelope ID copied');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('says that it was not, when the browser refuses', async () => {
    copy.mockRejectedValueOnce(new Error('Write permission denied.'));
    expect(await copyAndSay('one')).toBe(false);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Could not copy. Please try again.');
  });
});
