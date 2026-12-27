/**
 * Dictation, from "Record audio" to the text waiting to be inserted.
 *
 * The recorder and the transcription hook are the real ones: the fault these
 * tests hold off lived between them, and mocking either half hid it.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const transcribe = vi.hoisted(() => vi.fn());
vi.mock('../../api', () => ({
  NotesAPI: { transcribe: (...args: unknown[]) => transcribe(...args) },
}));

import { VoiceRecorderButton } from '../VoiceRecorderButton';

class FakeRecorder {
  static last: FakeRecorder;
  static isTypeSupported = () => true;
  state = 'inactive';
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    FakeRecorder.last = this;
  }
  start() {
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['spoken words'], { type: 'audio/webm' }) });
    this.onstop?.();
  }
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));

async function dictate(onInsertText = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <VoiceRecorderButton onInsertText={onInsertText} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Voice to text options' }));
  fireEvent.click(await screen.findByText('Record audio'));
  fireEvent.click(await screen.findByRole('button', { name: 'Stop recording' }));
  return onInsertText;
}

beforeEach(() => {
  transcribe.mockReset();
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => {} }] }) },
  });
});
afterEach(() => vi.unstubAllGlobals());

it('sends a finished recording once and offers its text to insert', async () => {
  transcribe.mockResolvedValue({ text: 'Send the signed mandate back' });
  const onInsertText = await dictate();

  expect(await screen.findByText('Send the signed mandate back')).toBeTruthy();
  await settle();
  expect(transcribe).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByText('Insert'));
  expect(onInsertText).toHaveBeenCalledWith('Send the signed mandate back');
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Voice to text options' })).toBeTruthy(),
  );
});

it('stops after a failure, keeps the recording and sends it again when asked', async () => {
  transcribe.mockRejectedValueOnce(new Error('The transcription service is busy.'));
  transcribe.mockResolvedValue({ text: 'Book the annual review' });
  await dictate();

  expect(await screen.findByText('The transcription service is busy.')).toBeTruthy();
  await settle();
  expect(transcribe).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Book the annual review')).toBeTruthy();
  expect(transcribe).toHaveBeenCalledTimes(2);
  // The same audio, not an empty retry.
  expect(transcribe.mock.calls[1]).toEqual(transcribe.mock.calls[0]);
});
