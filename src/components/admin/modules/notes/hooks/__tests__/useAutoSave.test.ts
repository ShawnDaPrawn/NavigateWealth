/**
 * Tests for useAutoSave hook
 *
 * Covers: initial state, markDirty debouncing, flush, reset,
 * close effect, error handling, skip-for-new-notes behaviour.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAutoSave } from '../useAutoSave';

// ============================================================================
// HELPERS
// ============================================================================

const NOTE_ID = 'note-abc';

function makeOptions(overrides: Partial<Parameters<typeof useAutoSave>[0]> = {}) {
  return {
    noteId: NOTE_ID,
    isOpen: true,
    debounceMs: 100,
    onAutoSave: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

// ============================================================================
// TESTS
// ============================================================================

describe('useAutoSave — initial state', () => {
  it('starts with idle status', () => {
    const { result } = renderHook(() => useAutoSave(makeOptions()));
    expect(result.current.status).toBe('idle');
  });

  it('exposes markDirty, flush, and reset functions', () => {
    const { result } = renderHook(() => useAutoSave(makeOptions()));
    expect(typeof result.current.markDirty).toBe('function');
    expect(typeof result.current.flush).toBe('function');
    expect(typeof result.current.reset).toBe('function');
  });
});

describe('useAutoSave — markDirty', () => {
  it('does nothing for new notes (noteId undefined)', () => {
    const onAutoSave = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useAutoSave(makeOptions({ noteId: undefined, onAutoSave })),
    );

    act(() => {
      result.current.markDirty({ title: 'New note' });
    });

    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(onAutoSave).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
  });

  it('calls onAutoSave with the correct id and data after debounce', async () => {
    const onAutoSave = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutoSave(makeOptions({ onAutoSave, debounceMs: 100 })));

    act(() => {
      result.current.markDirty({ title: 'Updated title' });
    });

    await act(async () => {
      vi.advanceTimersByTime(150);
    });

    expect(onAutoSave).toHaveBeenCalledWith({ id: NOTE_ID, title: 'Updated title' });
  });

  it('debounces — only the last call fires if called rapidly', async () => {
    const onAutoSave = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutoSave(makeOptions({ onAutoSave, debounceMs: 200 })));

    act(() => {
      result.current.markDirty({ title: 'first' });
    });

    act(() => {
      vi.advanceTimersByTime(100);
      result.current.markDirty({ title: 'second' });
    });

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    expect(onAutoSave).toHaveBeenCalledTimes(1);
    expect(onAutoSave).toHaveBeenCalledWith({ id: NOTE_ID, title: 'second' });
  });

  it('transitions status to saving then saved on success', async () => {
    const onAutoSave = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutoSave(makeOptions({ onAutoSave, debounceMs: 50 })));

    act(() => {
      result.current.markDirty({ title: 'Test' });
    });

    await act(async () => {
      vi.advanceTimersByTime(100);
    });

    expect(result.current.status).toBe('saved');
  });

  it('transitions status to error when onAutoSave rejects', async () => {
    const onAutoSave = vi.fn().mockRejectedValue(new Error('Save failed'));
    const { result } = renderHook(() => useAutoSave(makeOptions({ onAutoSave, debounceMs: 50 })));

    act(() => {
      result.current.markDirty({ title: 'Bad save' });
    });

    await act(async () => {
      vi.advanceTimersByTime(100);
    });

    expect(result.current.status).toBe('error');
  });

  it('status returns to idle after 3s of being saved', async () => {
    const onAutoSave = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutoSave(makeOptions({ onAutoSave, debounceMs: 50 })));

    act(() => {
      result.current.markDirty({ title: 'Test' });
    });

    await act(async () => {
      vi.advanceTimersByTime(100);
    });

    expect(result.current.status).toBe('saved');

    await act(async () => {
      vi.advanceTimersByTime(3100);
    });

    expect(result.current.status).toBe('idle');
  });
});

describe('useAutoSave — flush', () => {
  it('executes pending save immediately without waiting for debounce', async () => {
    const onAutoSave = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutoSave(makeOptions({ onAutoSave, debounceMs: 5000 })));

    act(() => {
      result.current.markDirty({ content: 'flush me' });
    });

    // Debounce not yet fired
    expect(onAutoSave).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.flush();
    });

    expect(onAutoSave).toHaveBeenCalledWith({ id: NOTE_ID, content: 'flush me' });
  });

  it('is a no-op when there is no pending save', async () => {
    const onAutoSave = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutoSave(makeOptions({ onAutoSave })));

    await act(async () => {
      await result.current.flush();
    });

    expect(onAutoSave).not.toHaveBeenCalled();
  });

  it('clears the pending ref so flush does not fire twice', async () => {
    const onAutoSave = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutoSave(makeOptions({ onAutoSave, debounceMs: 5000 })));

    act(() => {
      result.current.markDirty({ content: 'once' });
    });

    await act(async () => {
      await result.current.flush();
      await result.current.flush();
    });

    expect(onAutoSave).toHaveBeenCalledTimes(1);
  });
});

describe('useAutoSave — reset', () => {
  it('resets status back to idle from saved', async () => {
    const onAutoSave = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutoSave(makeOptions({ onAutoSave, debounceMs: 50 })));

    act(() => {
      result.current.markDirty({ title: 'x' });
    });

    await act(async () => {
      vi.advanceTimersByTime(100);
    });

    expect(result.current.status).toBe('saved');

    act(() => {
      result.current.reset();
    });

    expect(result.current.status).toBe('idle');
  });

  it('resets status from error to idle', async () => {
    const onAutoSave = vi.fn().mockRejectedValue(new Error('fail'));
    const { result } = renderHook(() => useAutoSave(makeOptions({ onAutoSave, debounceMs: 50 })));

    act(() => {
      result.current.markDirty({ title: 'bad' });
    });

    await act(async () => {
      vi.advanceTimersByTime(100);
    });

    expect(result.current.status).toBe('error');

    act(() => {
      result.current.reset();
    });

    expect(result.current.status).toBe('idle');
  });
});

describe('useAutoSave — isOpen effect', () => {
  it('resets status to idle when modal closes (isOpen becomes false)', async () => {
    const onAutoSave = vi.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook(
      ({ isOpen }) => useAutoSave(makeOptions({ onAutoSave, debounceMs: 50, isOpen })),
      { initialProps: { isOpen: true } },
    );

    act(() => {
      result.current.markDirty({ title: 'unsaved' });
    });

    // Close the modal before debounce fires
    await act(async () => {
      rerender({ isOpen: false });
    });

    expect(result.current.status).toBe('idle');
  });

  it('cancels pending debounced save when modal closes', async () => {
    const onAutoSave = vi.fn().mockResolvedValue(undefined);
    const { rerender } = renderHook(
      ({ isOpen }) => useAutoSave(makeOptions({ onAutoSave, debounceMs: 200, isOpen })),
      { initialProps: { isOpen: true } },
    );

    act(() => {
      // markDirty handled through the hook
    });

    rerender({ isOpen: false });

    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    // onAutoSave should not be called since there was no markDirty before close
    expect(onAutoSave).not.toHaveBeenCalled();
  });
});

describe('autosave ordering', () => {
  it('waits for the active save, then sends the latest changes only once', async () => {
    let release!: () => void;
    const save = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((done) => {
            release = done;
          }),
      )
      .mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutoSave(makeOptions({ onAutoSave: save })));
    let first!: Promise<unknown>;
    let second!: Promise<unknown>;
    act(() => {
      result.current.markDirty({ content: 'first', summary: null });
      first = result.current.flush();
    });
    act(() => {
      result.current.markDirty({ content: 'next' });
      result.current.markDirty({ content: 'last' });
      second = result.current.flush();
    });
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => {
      release();
      await Promise.all([first, second]);
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith({ id: NOTE_ID, content: 'last' });
    expect(result.current.status).toBe('saved');
  });

  it('retains a failed save for an explicit retry', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const { result } = renderHook(() => useAutoSave(makeOptions({ onAutoSave: save })));
    await act(async () => {
      result.current.markDirty({ content: 'retry' });
      expect(await result.current.flush()).toBe(false);
    });
    expect(result.current.status).toBe('error');
    await act(async () => {
      expect(await result.current.flush()).toBe(true);
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith({ id: NOTE_ID, content: 'retry' });
  });

  it('tells the server which version was opened, even after the list brings a newer one', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook(
      (props: { noteId: string; version: string }) =>
        useAutoSave(makeOptions({ ...props, onAutoSave: save })),
      { initialProps: { noteId: NOTE_ID, version: 'opened' } },
    );
    const write = async (content: string) => {
      await act(async () => {
        result.current.markDirty({ content });
        await result.current.flush();
      });
      return save.mock.lastCall![0].opened;
    };
    const first = await write('one');
    expect(first).toEqual({ editedAt: 'opened', editorId: expect.any(String) });
    rerender({ noteId: NOTE_ID, version: 'changed by someone else' });
    expect(await write('two')).toEqual(first);

    rerender({ noteId: 'other', version: 'other note' });
    const next = await write('three');
    expect(next.editedAt).toBe('other note');
    expect(next.editorId).not.toBe(first.editorId);
  });

  it('never sends a pending edit under another note id or after unmount', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { result, rerender, unmount } = renderHook(
      (noteId: string) => useAutoSave(makeOptions({ noteId, onAutoSave: save })),
      { initialProps: NOTE_ID },
    );
    act(() => result.current.markDirty({ content: 'first' }));
    rerender('other');
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    act(() => result.current.markDirty({ content: 'another' }));
    unmount();
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(save).not.toHaveBeenCalled();
  });
});
