/**
 * Uploading the practice's own Markdown into a library: one entry per file,
 * one request at a time, and a file that fails does not take the rest with it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const mockUseMutation = vi.fn();
const mockInvalidateQueries = vi.fn();
vi.mock('@tanstack/react-query', () => ({
  useQuery: vi.fn(),
  useMutation: (...args: unknown[]) => mockUseMutation(...args),
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
}));

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const mockCreate = vi.fn();
vi.mock('../../api', () => ({
  kbApi: { create: (...args: unknown[]) => mockCreate(...args) },
}));

import { useUploadToLibrary, type LibraryUploadResult } from '../useKnowledgeBase';

type Options = {
  mutationFn: (input: {
    files: File[];
    library: 'general' | 'advanced' | 'team';
    status: 'active' | 'draft';
  }) => Promise<LibraryUploadResult>;
  onSuccess: (result: LibraryUploadResult) => void;
  onError: (error: Error) => void;
  onSettled: () => void;
};

function capture(): Options {
  let options!: Options;
  mockUseMutation.mockImplementationOnce((given: Options) => {
    options = given;
    return {};
  });
  renderHook(() => useUploadToLibrary());
  return options;
}

const md = (name: string, text: string) => new File([text], name, { type: 'text/markdown' });
const saved = (indexed = true) =>
  mockCreate.mockImplementation(async (input: { title: string; status: string }) => ({
    entry: { ...input, id: 'kb-x' },
    index: { indexed, chunkCount: 1 },
  }));

beforeEach(() => {
  vi.clearAllMocks();
  mockUseMutation.mockReturnValue({});
});

describe('useUploadToLibrary', () => {
  it('keeps the letters of a file saved in the Windows alphabet', async () => {
    const options = capture();
    saved();
    const text = '# R\u00e9sum\u00e9s\n\nWhat a r\u00e9sum\u00e9 for the team must hold.';
    const file = new File([Uint8Array.from(text, (c) => c.charCodeAt(0))], 'cv.md');
    await options.mutationFn({ files: [file], library: 'team', status: 'active' });
    expect(mockCreate.mock.calls[0][0]).toMatchObject({ title: 'R\u00e9sum\u00e9s' });
  });

  it('saves each file as one entry in the chosen library, in order', async () => {
    const options = capture();
    saved();
    const result = await options.mutationFn({
      files: [
        md('ra.md', '# Retirement annuities\n\nOur house view on RAs.'),
        md('tfsa.md', '# Tax-free savings\n\nOur house view on TFSAs.'),
      ],
      library: 'advanced',
      status: 'active',
    });

    expect(mockCreate.mock.calls.map(([input]) => input)).toEqual([
      expect.objectContaining({
        title: 'Retirement annuities',
        type: 'article',
        agentScope: ['vasco-authenticated', 'advice-engine'],
        status: 'active',
        sourceFileName: 'ra.md',
      }),
      expect.objectContaining({ title: 'Tax-free savings', sourceFileName: 'tfsa.md' }),
    ]);
    expect(result.saved).toEqual(['Retirement annuities', 'Tax-free savings']);
    expect(result.failed).toEqual([]);
    expect(result.notIndexed).toBe(0);
  });

  it('carries on past a file that fails, and reports which and why', async () => {
    const options = capture();
    mockCreate
      .mockRejectedValueOnce(new Error('Content is too long'))
      .mockResolvedValueOnce({ entry: { status: 'active' }, index: { indexed: true } });

    const result = await options.mutationFn({
      files: [
        md('first.md', '# First\n\nSome material here.'),
        md('second.md', '# Second\n\nMore material here.'),
      ],
      library: 'general',
      status: 'active',
    });

    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(result.saved).toEqual(['Second']);
    expect(result.failed).toEqual([{ fileName: 'first.md', reason: 'Content is too long' }]);
  });

  it('does not send a file with nothing in it', async () => {
    const options = capture();
    saved();
    const result = await options.mutationFn({
      files: [md('empty.md', '   \n')],
      library: 'team',
      status: 'draft',
    });
    expect(mockCreate).not.toHaveBeenCalled();
    expect(result.failed).toEqual([{ fileName: 'empty.md', reason: 'The file has no text in it' }]);
  });

  it('counts live entries that were saved but not added to the index', async () => {
    const options = capture();
    saved(false);
    const result = await options.mutationFn({
      files: [md('a.md', '# A\n\nSomething worth knowing.')],
      library: 'general',
      status: 'active',
    });
    expect(result.saved).toEqual(['A']);
    expect(result.notIndexed).toBe(1);
  });

  it('says what reached Vasco, and where', () => {
    const options = capture();
    options.onSuccess({
      library: 'advanced',
      status: 'active',
      saved: ['A', 'B'],
      failed: [],
      notIndexed: 0,
    });
    expect(toast.success).toHaveBeenCalledWith(
      '2 documents added to the Advanced library — Vasco can use them now',
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('says drafts are drafts', () => {
    const options = capture();
    options.onSuccess({
      library: 'team',
      status: 'draft',
      saved: ['A'],
      failed: [],
      notIndexed: 0,
    });
    expect(toast.success).toHaveBeenCalledWith(
      '1 document saved to the Team only library as a draft',
    );
  });

  it('names each file that was not added and any that missed the index', () => {
    const options = capture();
    options.onSuccess({
      library: 'general',
      status: 'active',
      saved: [],
      failed: [{ fileName: 'bad.md', reason: 'The file has no text in it' }],
      notIndexed: 2,
    });
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('"bad.md" was not added: The file has no text in it');
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('2 saved entries could not'));
  });

  it('refreshes the entries, the index and the overview once it settles', () => {
    const options = capture();
    options.onSettled();
    const keys = mockInvalidateQueries.mock.calls.map(([arg]) => arg.queryKey.at(-1));
    expect(keys).toEqual(['kb-entries', 'kb-stats', 'rag-index', 'surfaces']);
  });

  it('reports an upload that stopped outright', () => {
    const options = capture();
    options.onError(new Error('Network down'));
    expect(toast.error).toHaveBeenCalledWith('The upload stopped: Network down');
  });
});
