// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sampleRecord } from '../../../../../../shared/advice-records/__tests__/sampleRecord';
import {
  adviceRecordsApi,
  AdviceRecordsApiError,
} from '../../../../../../utils/advice-records/adviceRecordsApi';
import { useRecordDraft, type ContentChange } from '../useRecordDraft';

const save = vi.spyOn(adviceRecordsApi, 'save');
const notes =
  (text: string): ContentChange =>
  (content) => ({ ...content, notes: text });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  save.mockReset().mockImplementation(async (_id, revision) => ({
    ...{ revision: revision + 1, updatedAt: '' },
  }));
});
afterEach(() => vi.useRealTimers());

const opened = () =>
  renderHook(() => useRecordDraft(sampleRecord({ status: 'draft', revision: 4 }))).result;

it('saves what was typed once the typing stops, on the revision before it', async () => {
  const draft = opened();
  act(() => draft.current.change(notes('a')));
  await wait(500);
  act(() => draft.current.change(notes('ab')));
  expect(draft.current.unsaved).toBe(true);
  await wait(500);
  expect(save).not.toHaveBeenCalled();
  await wait(500);
  expect(save).toHaveBeenCalledTimes(1);
  expect(save.mock.calls[0][1]).toBe(4);
  expect(save.mock.calls[0][2].notes).toBe('ab');
  expect(draft.current).toMatchObject({ state: 'saved', revision: 5, unsaved: false });
});

it('sends one save at a time, and the newest text after it', async () => {
  let answer = (_: { revision: number; updatedAt: string }) => {};
  save.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  const draft = opened();
  act(() => draft.current.change(notes('first')));
  await wait(1000);
  act(() => draft.current.change(notes('second')));
  await wait(1000);
  expect(save).toHaveBeenCalledTimes(1);
  await act(async () => answer({ revision: 5, updatedAt: '' }));
  expect(save.mock.calls.map(([, revision, content]) => [revision, content.notes])).toEqual([
    [4, 'first'],
    [5, 'second'],
  ]);
  expect(draft.current.state).toBe('saved');
});

it('says that a change is not saved, and saves it on the next try', async () => {
  save.mockRejectedValueOnce(new Error('There is no connection right now.'));
  const draft = opened();
  act(() => draft.current.change(notes('kept')));
  await wait(1000);
  expect(draft.current).toMatchObject({ state: 'failed', unsaved: true });
  expect(draft.current.problem).toBe('There is no connection right now.');
  await act(async () => expect(await draft.current.save()).toBe(true));
  expect(draft.current.state).toBe('saved');
});

it('stops when somebody else changed the record, until the newest is taken', async () => {
  save.mockRejectedValueOnce(new AdviceRecordsApiError('Changed', 409, 'RECORD_CHANGED'));
  const draft = opened();
  act(() => draft.current.change(notes('mine')));
  await wait(1000);
  act(() => draft.current.change(notes('mine again')));
  await wait(5000);
  expect(save).toHaveBeenCalledTimes(1);
  expect(draft.current.state).toBe('changed');
  act(() => draft.current.take(sampleRecord({ status: 'draft', revision: 9 })));
  act(() => draft.current.change(notes('on top')));
  await wait(1000);
  expect(save.mock.calls[1][1]).toBe(9);
});

it('does not save what was discarded, when a save was still on its way', async () => {
  let answer = (_: { revision: number; updatedAt: string }) => {};
  save.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  const { result, unmount } = renderHook(() =>
    useRecordDraft(sampleRecord({ status: 'draft', revision: 4 })),
  );
  act(() => result.current.change(notes('first')));
  await wait(1000);
  act(() => result.current.change(notes('discarded')));
  await wait(1000);
  unmount();
  await act(async () => answer({ revision: 5, updatedAt: '' }));
  await wait(5000);
  expect(save).toHaveBeenCalledTimes(1);
});
