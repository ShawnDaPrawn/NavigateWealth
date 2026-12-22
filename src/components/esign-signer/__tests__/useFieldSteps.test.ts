/**
 * The signer's way through the form: Start and "Next field" take the signer to
 * each required field in reading order and open it; saving one moves on. On a
 * phone nothing is typed in place, and the field sheet adds Back.
 */
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { nextEmptyStep, useFieldSteps } from '../hooks/useFieldSteps';

type Step = { id: string; type: string; metadata?: Record<string, unknown> };

const STEPS: Step[] = [
  { id: 'name', type: 'text' },
  { id: 'sig', type: 'signature' },
  { id: 'agree', type: 'checkbox' },
  { id: 'id', type: 'text', metadata: { format: 'sa_id' } },
];

describe('nextEmptyStep', () => {
  const done =
    (...ids: string[]) =>
    (f: Step) =>
      ids.includes(f.id);

  it('starts at the first empty field', () => {
    expect(nextEmptyStep(STEPS, null, done())?.id).toBe('name');
    expect(nextEmptyStep(STEPS, null, done('name'))?.id).toBe('sig');
  });

  it('moves past the field in hand, wrapping round to one left empty', () => {
    expect(nextEmptyStep(STEPS, 'sig', done('agree'))?.id).toBe('id');
    expect(nextEmptyStep(STEPS, 'id', done('sig'))?.id).toBe('name');
  });

  it('does not stay on the field in hand, and stops when every field is done', () => {
    expect(nextEmptyStep(STEPS, 'name', done('sig', 'agree', 'id'))).toBeUndefined();
    expect(nextEmptyStep(STEPS, null, done('name', 'sig', 'agree', 'id'))).toBeUndefined();
  });
});

describe('useFieldSteps', () => {
  function setup(filled: string[] = []) {
    const open = vi.fn();
    const isDone = (f: Step) => filled.includes(f.id);
    const hook = renderHook(() => useFieldSteps({ steps: STEPS, isDone, open }));
    return { open, hook };
  }

  it('opens a free-text field in place, and a signature in its dialog', () => {
    const { open, hook } = setup();
    act(() => hook.result.current.next());
    expect(hook.result.current.openFieldId).toBe('name');
    expect(open).not.toHaveBeenCalled();

    act(() => hook.result.current.next());
    expect(hook.result.current.openFieldId).toBeNull();
    expect(open).toHaveBeenCalledWith(STEPS[1]);
    expect(hook.result.current.guideFieldId).toBe('sig');
  });

  it('marks a tick box for the signer without opening anything', () => {
    const { open, hook } = setup(['name', 'sig']);
    act(() => hook.result.current.next());
    expect(open).not.toHaveBeenCalled();
    expect(hook.result.current.openFieldId).toBeNull();
    expect(hook.result.current.guideFieldId).toBe('agree');
  });

  it('moves on when a required field is saved, but not for any other field', () => {
    const { open, hook } = setup();
    act(() => hook.result.current.advanceFrom('optional-note'));
    expect(hook.result.current.openFieldId).toBeNull();
    expect(open).not.toHaveBeenCalled();

    act(() => hook.result.current.advanceFrom('agree'));
    expect(open).toHaveBeenCalledWith(STEPS[3]);
  });

  it('carries on from the field the signer tapped', () => {
    const { open, hook } = setup();
    act(() => hook.result.current.markActive('agree'));
    expect(hook.result.current.guideFieldId).toBe('agree');
    act(() => hook.result.current.next());
    expect(open).toHaveBeenCalledWith(STEPS[3]);
  });

  it('on a phone opens a free-text field in the sheet, not in place', () => {
    const open = vi.fn();
    const hook = renderHook(() =>
      useFieldSteps({ steps: STEPS, isDone: () => false, open, inPlace: () => false }),
    );
    act(() => hook.result.current.next());
    expect(hook.result.current.openFieldId).toBeNull();
    expect(open).toHaveBeenCalledWith(STEPS[0]);
  });

  it('on a phone opens a date in the sheet too, not only focuses it', () => {
    const open = vi.fn();
    const date: Step = { id: 'when', type: 'date' };
    const hook = renderHook(() =>
      useFieldSteps({ steps: [date], isDone: () => false, open, inPlace: () => false }),
    );
    act(() => hook.result.current.next());
    expect(open).toHaveBeenCalledWith(date);
  });

  it("the sheet's Back goes to the required field before, filled or not", () => {
    const { open, hook } = setup(['name']);
    expect(hook.result.current.previousOf('name')).toBeUndefined();
    expect(hook.result.current.previousOf('id')).toBe(STEPS[2]);
    act(() => hook.result.current.backFrom('sig'));
    expect(hook.result.current.openFieldId).toBe('name');
    act(() => hook.result.current.backFrom('id'));
    expect(hook.result.current.guideFieldId).toBe('agree');
    expect(open).not.toHaveBeenCalled();
  });

  it("the sheet's Next moves on from an optional field too", () => {
    const { open, hook } = setup(['name']);
    act(() => hook.result.current.nextFrom('optional-note'));
    expect(open).toHaveBeenCalledWith(STEPS[1]);
  });
});
