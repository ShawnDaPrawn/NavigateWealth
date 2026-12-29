import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { act, fireEvent, render, renderHook, screen } from '@/test/utils';

const { resolveMock, auditMock, recalcMock } = vi.hoisted(() => ({
  resolveMock: vi.fn(),
  auditMock: vi.fn(),
  recalcMock: vi.fn(),
}));

vi.mock('@/services/form-prefill-api', () => ({
  resolveFormPrefill: resolveMock,
  logPrefillAudit: auditMock,
}));

vi.mock('@/components/admin/modules/client-keys', () => ({
  clientKeysApi: { recalculateClientKeys: recalcMock },
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { useFormPrefill } from '../useFormPrefill';

const match = (formField: string, proposedValue: unknown) => ({
  formField,
  label: formField,
  proposedValue,
  canonicalKey: 'k',
  source: 'profile' as const,
  confidence: 'exact' as const,
  conflict: false,
});

beforeEach(() => {
  vi.clearAllMocks();
  auditMock.mockResolvedValue(undefined);
  recalcMock.mockResolvedValue({ success: true });
});

describe('useFormPrefill', () => {
  it('sends what was answered, and not what a new form starts with', async () => {
    resolveMock.mockResolvedValue({ matches: [], resolverVersion: '1' });
    const familyInfo = { fullName: '', age: 0, maritalStatus: 'single' };
    const { result, rerender } = renderHook(
      ({ currentValues, isNew }: { currentValues: Record<string, unknown>; isNew: boolean }) =>
        useFormPrefill({
          clientId: 'c-1',
          formId: 'estate-fna-step1',
          currentValues,
          startingValues: isNew ? { familyInfo } : undefined,
          onApplyValues: vi.fn(),
        }),
      { initialProps: { currentValues: { familyInfo }, isNew: true } },
    );
    const sent = async () => {
      await act(async () => void (await result.current.startPrefill()));
      return resolveMock.mock.lastCall![0].currentFormValues.familyInfo;
    };
    expect(JSON.parse(JSON.stringify(await sent()))).toEqual({});

    // The adviser typed an age: that is an answer.
    rerender({ currentValues: { familyInfo: { ...familyInfo, age: 52 } }, isNew: true });
    expect(JSON.parse(JSON.stringify(await sent()))).toEqual({ age: 52 });

    // In a draft or an intake "single" may be the client's own answer.
    rerender({ currentValues: { familyInfo }, isNew: false });
    expect(await sent()).toEqual(familyInfo);
  });

  it('takes a value that was corrected back to the starting one as an answer', async () => {
    const start = { familyInfo: { fullName: '', age: 0, maritalStatus: 'single' } };
    const matches = [match('familyInfo.maritalStatus', 'married')];
    resolveMock.mockResolvedValue({ matches, resolverVersion: '1' });
    const { result } = renderHook(() => {
      const [currentValues, setValues] = useState<Record<string, unknown>>(start);
      const prefill = useFormPrefill({
        clientId: 'c-1',
        formId: 'estate-fna-step1',
        currentValues,
        startingValues: start,
        autoOpenReview: false,
        onApplyValues: setValues,
      });
      return { ...prefill, currentValues, setValues };
    });
    const compare = async () => {
      await act(async () => void (await result.current.runResolve()));
      return JSON.parse(JSON.stringify(resolveMock.mock.lastCall![0].currentFormValues.familyInfo));
    };
    expect(await compare()).toEqual({});
    // The record says "married", and the adviser knows better.
    await act(async () => void (await result.current.startPrefill()));
    expect(result.current.currentValues).toMatchObject({
      familyInfo: { maritalStatus: 'married' },
    });
    act(() => result.current.setValues(start));
    expect(await compare()).toEqual({ maritalStatus: 'single' });
  });

  it('recalculates the client keys from policies, then opens the review', async () => {
    resolveMock.mockResolvedValue({ matches: [match('currentAge', 40)], resolverVersion: '1' });
    const { result } = renderHook(() =>
      useFormPrefill({
        clientId: 'c-1',
        formId: 'risk-fna-step1',
        currentValues: {},
        onApplyValues: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.refreshFromPolicies();
    });

    expect(recalcMock).toHaveBeenCalledWith('c-1');
    expect(recalcMock.mock.invocationCallOrder[0]).toBeLessThan(
      resolveMock.mock.invocationCallOrder[0],
    );
    expect(result.current.reviewOpen).toBe(true);
    expect(result.current.refreshing).toBe(false);
  });

  it('applies nested fields without mutating the form state it was given', async () => {
    const familyInfo = { fullName: '', age: 0 };
    const currentValues = { familyInfo };
    const onApplyValues = vi.fn();
    resolveMock.mockResolvedValue({
      matches: [match('familyInfo.age', 52)],
      resolverVersion: '1',
    });
    const { result } = renderHook(() =>
      useFormPrefill({
        clientId: 'c-1',
        formId: 'estate-fna-step1',
        currentValues,
        onApplyValues,
        autoOpenReview: false,
      }),
    );

    await act(async () => {
      await result.current.startPrefill();
    });

    expect(onApplyValues).toHaveBeenCalledWith({ familyInfo: { fullName: '', age: 52 } });
    expect(familyInfo.age).toBe(0);
  });

  it('compares a reopened draft with the client record only when asked to', async () => {
    resolveMock.mockResolvedValue({
      formId: 'risk-fna-step1',
      matches: [],
      unmatchedFormFields: [],
      resolverVersion: '1',
    });
    function Form() {
      return useFormPrefill({
        clientId: 'c-1',
        formId: 'risk-fna-step1',
        currentValues: { currentAge: '40' },
        onApplyValues: vi.fn(),
      }).PrefillUI;
    }
    render(<Form />, { wrapper: MemoryRouter });
    expect(resolveMock).not.toHaveBeenCalled();
    expect(screen.queryByText(/Nothing in the client record matches/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Compare with client record' }));
    expect(await screen.findByText(/Nothing in the client record matches/)).toBeTruthy();
    expect(screen.queryByText(/add .*Tax number/)).toBeNull();
  });
});
