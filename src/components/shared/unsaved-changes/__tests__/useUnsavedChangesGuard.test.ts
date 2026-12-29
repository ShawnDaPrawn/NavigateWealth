import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useUnsavedChangesGuard } from '../useUnsavedChangesGuard';

const mockBlocker = {
  state: 'unblocked' as 'unblocked' | 'blocked' | 'proceeding',
  proceed: vi.fn(),
  reset: vi.fn(),
};

vi.mock('react-router', () => ({
  useBlocker: vi.fn(() => mockBlocker),
  useBeforeUnload: vi.fn(),
}));

describe('useUnsavedChangesGuard', () => {
  const onSave = vi.fn(async () => true);
  const onDiscard = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockBlocker.state = 'unblocked';
  });

  it('runs tryAction immediately when not dirty', () => {
    const action = vi.fn();
    const { result } = renderHook(() =>
      useUnsavedChangesGuard({
        isDirty: false,
        onSave,
        onDiscard,
      }),
    );

    act(() => {
      result.current.tryAction(action);
    });

    expect(action).toHaveBeenCalledTimes(1);
    expect(result.current.dialogProps.open).toBe(false);
  });

  it('opens dialog instead of running tryAction when dirty', () => {
    const action = vi.fn();
    const { result } = renderHook(() =>
      useUnsavedChangesGuard({
        isDirty: true,
        onSave,
        onDiscard,
      }),
    );

    act(() => {
      result.current.tryAction(action);
    });

    expect(action).not.toHaveBeenCalled();
    expect(result.current.dialogProps.open).toBe(true);
  });

  it('discards and runs pending action from dialog', () => {
    const action = vi.fn();
    const { result } = renderHook(() =>
      useUnsavedChangesGuard({
        isDirty: true,
        onSave,
        onDiscard,
      }),
    );

    act(() => {
      result.current.tryAction(action);
    });

    act(() => {
      result.current.dialogProps.onDiscard();
    });

    expect(onDiscard).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledTimes(1);
    expect(result.current.dialogProps.open).toBe(false);
  });

  it('stays on page without running pending action', () => {
    const action = vi.fn();
    const { result } = renderHook(() =>
      useUnsavedChangesGuard({
        isDirty: true,
        onSave,
        onDiscard,
      }),
    );

    act(() => {
      result.current.tryAction(action);
    });

    act(() => {
      result.current.dialogProps.onStay();
    });

    expect(action).not.toHaveBeenCalled();
    expect(result.current.dialogProps.open).toBe(false);
  });

  it('saves and runs pending action when save succeeds', async () => {
    const action = vi.fn();
    const { result } = renderHook(() =>
      useUnsavedChangesGuard({
        isDirty: true,
        onSave,
        onDiscard,
      }),
    );

    act(() => {
      result.current.tryAction(action);
    });

    await act(async () => {
      await result.current.dialogProps.onSaveAndLeave!();
    });

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('does not run pending action when save fails', async () => {
    onSave.mockResolvedValueOnce(false);
    const action = vi.fn();
    const { result } = renderHook(() =>
      useUnsavedChangesGuard({
        isDirty: true,
        onSave,
        onDiscard,
      }),
    );

    act(() => {
      result.current.tryAction(action);
    });

    await act(async () => {
      await result.current.dialogProps.onSaveAndLeave!();
    });

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(action).not.toHaveBeenCalled();
  });

  // The action a person was waiting for usually meets a second check on its
  // way: useUrlState asks the registry, which asks this guard again. `isDirty`
  // is still true at that moment (it changes on the next render), so until
  // 2026-12 the second check reopened the dialog: "Save & Leave" saved and
  // then asked again, and "Discard Changes" did not leave.
  describe('an action that is checked a second time on its way', () => {
    function guardWithNestedAction() {
      const leave = vi.fn();
      const hook = renderHook(() => useUnsavedChangesGuard({ isDirty: true, onSave, onDiscard }));
      act(() => {
        hook.result.current.tryAction(() => hook.result.current.tryAction(leave));
      });
      expect(hook.result.current.dialogProps.open).toBe(true);
      return { leave, result: hook.result };
    }

    it('leaves after Save & Leave, without asking again', async () => {
      const { leave, result } = guardWithNestedAction();

      await act(async () => {
        await result.current.dialogProps.onSaveAndLeave!();
      });

      expect(onSave).toHaveBeenCalledTimes(1);
      expect(leave).toHaveBeenCalledTimes(1);
      expect(result.current.dialogProps.open).toBe(false);
    });

    it('leaves after Discard Changes, without asking again', () => {
      const { leave, result } = guardWithNestedAction();

      act(() => {
        result.current.dialogProps.onDiscard();
      });

      expect(onDiscard).toHaveBeenCalledTimes(1);
      expect(leave).toHaveBeenCalledTimes(1);
      expect(result.current.dialogProps.open).toBe(false);
    });

    it('still asks when the save failed', async () => {
      onSave.mockResolvedValueOnce(false);
      const { leave, result } = guardWithNestedAction();

      await act(async () => {
        await result.current.dialogProps.onSaveAndLeave!();
      });
      expect(leave).not.toHaveBeenCalled();

      const next = vi.fn();
      act(() => {
        result.current.tryAction(next);
      });
      expect(next).not.toHaveBeenCalled();
      expect(result.current.dialogProps.open).toBe(true);
    });
  });

  describe('a navigation the router blocked', () => {
    it('closes the dialog and proceeds after Discard Changes', () => {
      const { result, rerender } = renderHook(() =>
        useUnsavedChangesGuard({ isDirty: true, onSave, onDiscard }),
      );
      mockBlocker.state = 'blocked';
      rerender();
      expect(result.current.dialogProps.open).toBe(true);

      act(() => {
        result.current.dialogProps.onDiscard();
      });

      expect(mockBlocker.proceed).toHaveBeenCalledTimes(1);
      expect(result.current.dialogProps.open).toBe(false);
    });

    it('closes the dialog and proceeds after Save & Leave', async () => {
      const { result, rerender } = renderHook(() =>
        useUnsavedChangesGuard({ isDirty: true, onSave, onDiscard }),
      );
      mockBlocker.state = 'blocked';
      rerender();

      await act(async () => {
        await result.current.dialogProps.onSaveAndLeave!();
      });

      expect(mockBlocker.proceed).toHaveBeenCalledTimes(1);
      expect(result.current.dialogProps.open).toBe(false);
    });
  });
});
