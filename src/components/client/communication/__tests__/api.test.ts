/**
 * client/communication/api.ts — unit tests
 *
 * Mocks: utils/api (api.get / api.post).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mock api util ────────────────────────────────────────────────────────────
const mockApiGet = vi.fn();
const mockApiPost = vi.fn();

vi.mock('../../../../utils/api', () => ({
  api: {
    get: (...a: unknown[]) => mockApiGet(...a),
    post: (...a: unknown[]) => mockApiPost(...a),
  },
}));

// ── Import after mocks ───────────────────────────────────────────────────────
import { fetchInbox, markAsRead } from '../api';

beforeEach(() => {
  vi.clearAllMocks();
});

// ── fetchInbox ────────────────────────────────────────────────────────────────
describe('fetchInbox', () => {
  it('returns mapped Communication objects on success', async () => {
    const rawMessages = [
      {
        id: 'msg-1',
        sender_name: 'Jane Adviser',
        sender_role: 'Adviser',
        subject: 'Your FNA is ready',
        content: 'Please review',
        category: 'FNA Available',
        created_at: '2025-03-01T10:00:00Z',
        read: false,
        priority: 'high',
      },
    ];
    mockApiGet.mockResolvedValue({ messages: rawMessages });

    const result = await fetchInbox();
    expect(mockApiGet).toHaveBeenCalledWith('/communication/inbox');
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('msg-1');
    expect(result[0].from).toBe('Jane Adviser');
    expect(result[0].fromRole).toBe('Adviser');
    expect(result[0].subject).toBe('Your FNA is ready');
    expect(result[0].message).toBe('Please review');
    expect(result[0].category).toBe('FNA Available');
    expect(result[0].read).toBe(false);
    expect(result[0].priority).toBe('high');
    expect(result[0].timestamp).toBeInstanceOf(Date);
  });

  it('hands on the files of a message, and no address that is not a web address', async () => {
    mockApiGet.mockResolvedValue({
      messages: [
        {
          id: 'm1',
          subject: 'Quote',
          attachments: [
            { id: 'a1', name: 'quote.pdf', url: 'https://x.test/1_quote.pdf', size: 12, path: 'p' },
            { name: 'trap.pdf', url: 'javascript:alert(1)' },
            {},
          ],
        },
        { id: 'm2', subject: 'None', attachments: null },
      ],
    });
    const [quote, none] = await fetchInbox();
    expect(quote.files).toEqual([
      { name: 'quote.pdf', url: 'https://x.test/1_quote.pdf', size: 12 },
      { name: 'trap.pdf' },
      { name: 'File' },
    ]);
    expect(none.files).toEqual([]);
  });

  it('falls back to default values for missing DTO fields', async () => {
    const rawMessages = [
      {
        id: 'msg-2',
        subject: 'Hello',
      },
    ];
    mockApiGet.mockResolvedValue({ messages: rawMessages });

    const result = await fetchInbox();
    expect(result[0].from).toBe('Navigate Wealth');
    expect(result[0].fromRole).toBe('System');
    expect(result[0].message).toBe('');
    expect(result[0].category).toBe('General');
    expect(result[0].read).toBe(false);
    expect(result[0].priority).toBe('normal');
  });

  it('returns empty array when messages field is missing', async () => {
    mockApiGet.mockResolvedValue({});

    const result = await fetchInbox();
    expect(result).toEqual([]);
  });

  it('propagates errors from the api client', async () => {
    mockApiGet.mockRejectedValue(new Error('Network error'));
    await expect(fetchInbox()).rejects.toThrow('Network error');
  });

  it('uses from field when sender_name is missing', async () => {
    const rawMessages = [{ id: 'msg-3', from: 'Admin', subject: 'Hi' }];
    mockApiGet.mockResolvedValue({ messages: rawMessages });

    const result = await fetchInbox();
    expect(result[0].from).toBe('Admin');
  });

  it('uses message field when content is missing', async () => {
    const rawMessages = [{ id: 'msg-4', subject: 'Hi', message: 'Hello there' }];
    mockApiGet.mockResolvedValue({ messages: rawMessages });

    const result = await fetchInbox();
    expect(result[0].message).toBe('Hello there');
  });
});

// ── markAsRead ────────────────────────────────────────────────────────────────
describe('markAsRead', () => {
  it('calls api.post with the correct endpoint', async () => {
    mockApiPost.mockResolvedValue(undefined);
    await markAsRead('msg-999');
    expect(mockApiPost).toHaveBeenCalledWith('/communication/read/msg-999');
  });

  it('propagates errors from the api client', async () => {
    mockApiPost.mockRejectedValue(new Error('Post error'));
    await expect(markAsRead('msg-1')).rejects.toThrow('Post error');
  });
});
