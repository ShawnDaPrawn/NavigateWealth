import { describe, it, expect, vi, beforeEach } from 'vitest';
import { personnelApi, aiIntelligenceApi } from '../api';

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

vi.mock('../../../../../utils/errorUtils', () => ({
  getErrorMessage: (err: unknown) => (err instanceof Error ? err.message : 'Unknown error'),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('personnelApi', () => {
  it('getPersonnel returns data array from API', async () => {
    const personnel = [{ id: 'p1', name: 'Alice Adviser' }];
    mockApiGet.mockResolvedValue({ data: personnel });
    const result = await personnelApi.getPersonnel();
    expect(result).toEqual(personnel);
  });

  it('getPersonnel lets a failed read fail, so the form can say so', async () => {
    mockApiGet.mockRejectedValue(new Error('Network error'));
    await expect(personnelApi.getPersonnel()).rejects.toThrow('Network error');
  });

  it('getPersonnel returns empty array when data is absent', async () => {
    mockApiGet.mockResolvedValue({});
    const result = await personnelApi.getPersonnel();
    expect(result).toEqual([]);
  });
});

describe('aiIntelligenceApi.getStatus', () => {
  it('returns API key status from server', async () => {
    mockApiGet.mockResolvedValue({ configured: true, valid: true });
    const status = await aiIntelligenceApi.getStatus();
    expect(status.configured).toBe(true);
    expect(status.valid).toBe(true);
  });

  it('rethrows a failed request (a failed load is not "key missing")', async () => {
    mockApiGet.mockRejectedValue(new Error('Server error'));
    await expect(aiIntelligenceApi.getStatus()).rejects.toThrow('Server error');
  });
});

describe('aiIntelligenceApi.sendMessage', () => {
  it('returns AI chat response on success', async () => {
    const mockResponse = { reply: 'Here is my response', tokenCount: 50 };
    mockApiPost.mockResolvedValue(mockResponse);
    const result = await aiIntelligenceApi.sendMessage({ message: 'Hello AI' });
    expect(result.reply).toBe('Here is my response');
  });

  it('passes clientId and conversationHistory to the API', async () => {
    mockApiPost.mockResolvedValue({ reply: 'ok' });
    await aiIntelligenceApi.sendMessage({
      message: 'Analyse client',
      clientId: 'client-123',
      conversationHistory: [{ role: 'user', content: 'Hello' }],
    });
    expect(mockApiPost).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ clientId: 'client-123' }),
    );
  });

  it('throws API key error when error message includes "API key"', async () => {
    mockApiPost.mockRejectedValue(new Error('Invalid API key provided'));
    await expect(aiIntelligenceApi.sendMessage({ message: 'Hello' })).rejects.toThrow(
      'OpenAI API Key Issue',
    );
  });

  it('throws API key error when error message includes "401"', async () => {
    mockApiPost.mockRejectedValue(new Error('401 Unauthorized'));
    await expect(aiIntelligenceApi.sendMessage({ message: 'Hello' })).rejects.toThrow(
      'OpenAI API Key Issue',
    );
  });

  it('throws access denied error on 403', async () => {
    mockApiPost.mockRejectedValue(new Error('403 Forbidden'));
    await expect(aiIntelligenceApi.sendMessage({ message: 'Hello' })).rejects.toThrow(
      'Access denied',
    );
  });

  it('rethrows other errors as-is', async () => {
    mockApiPost.mockRejectedValue(new Error('Some other error'));
    await expect(aiIntelligenceApi.sendMessage({ message: 'Hello' })).rejects.toThrow(
      'Some other error',
    );
  });
});

describe('aiIntelligenceApi.getHistory', () => {
  it('returns chat history on success', async () => {
    const history = { messages: [{ query: 'Hello', reply: 'Hi' }] };
    mockApiGet.mockResolvedValue(history);
    const result = await aiIntelligenceApi.getHistory();
    expect(result.messages.length).toBe(1);
  });

  it('lets a failed read fail, so the chat can offer to try again', async () => {
    mockApiGet.mockRejectedValue(new Error('Network error'));
    await expect(aiIntelligenceApi.getHistory()).rejects.toThrow('Network error');
  });
});

describe('aiIntelligenceApi.clearHistory', () => {
  it('calls delete on the history endpoint', async () => {
    mockApiDelete.mockResolvedValue(undefined);
    await expect(aiIntelligenceApi.clearHistory()).resolves.toBeUndefined();
    expect(mockApiDelete).toHaveBeenCalled();
  });

  it('throws on failure', async () => {
    mockApiDelete.mockRejectedValue(new Error('Delete failed'));
    await expect(aiIntelligenceApi.clearHistory()).rejects.toThrow('Delete failed');
  });
});

describe('aiIntelligenceApi.searchClients', () => {
  it('returns search results for valid query', async () => {
    const results = { clients: [{ user_id: 'u1', first_name: 'Alice' }], totalCount: 1 };
    mockApiPost.mockResolvedValue(results);
    const result = await aiIntelligenceApi.searchClients('Alice');
    expect(result.clients.length).toBe(1);
  });

  it('returns empty results for query shorter than 2 chars', async () => {
    const result = await aiIntelligenceApi.searchClients('A');
    expect(result.clients).toEqual([]);
    expect(result.totalCount).toBe(0);
    expect(mockApiPost).not.toHaveBeenCalled();
  });

  it('returns empty results for empty query', async () => {
    const result = await aiIntelligenceApi.searchClients('');
    expect(result.clients).toEqual([]);
  });

  it('lets a failed search fail, rather than say that no client matches', async () => {
    mockApiPost.mockRejectedValue(new Error('Network error'));
    await expect(aiIntelligenceApi.searchClients('Alice')).rejects.toThrow('Network error');
  });

  it('passes limit parameter to API', async () => {
    mockApiPost.mockResolvedValue({ clients: [], totalCount: 0 });
    await aiIntelligenceApi.searchClients('Alice', 5);
    expect(mockApiPost).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ limit: 5 }),
    );
  });
});
