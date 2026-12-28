import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { ColourLabelsDialog } from '../components/ColourLabelsDialog';
import { VoiceRecorderButton } from '../components/VoiceRecorderButton';
import { toast } from 'sonner';
import { MAX_AUDIO_BYTES } from '../../../../../shared/transcription';

const { recorder, transcriber } = vi.hoisted(() => ({
  recorder: { status: 'idle', reset: vi.fn(), startRecording: vi.fn() },
  transcriber: {
    transcribe: vi.fn(),
    resetTranscription: vi.fn(),
    transcriptionResult: null as { text: string } | null,
  },
}));
vi.mock('../hooks/useVoiceRecorder', () => ({ useVoiceRecorder: () => recorder }));
vi.mock('../hooks/useTranscribe', () => ({ useTranscribe: () => transcriber }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

it('previews trimmed note labels and commits only nonblank names on save', () => {
  const onClose = vi.fn(),
    setAllLabels = vi.fn();
  render(
    <ColourLabelsDialog
      personnelId="staff-1"
      isOpen
      onClose={onClose}
      labels={{ customLabels: { yellow: 'Urgent', blue: 'Waiting' }, setAllLabels }}
    />,
  );
  fireEvent.change(screen.getByLabelText('Yellow label'), { target: { value: '   ' } });
  fireEvent.change(screen.getByLabelText('Blue label'), { target: { value: '  Follow up   ' } });
  expect(screen.getByText('Follow up')).toBeTruthy();
  expect(setAllLabels).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Save labels'));
  expect(setAllLabels).toHaveBeenCalledWith({ blue: 'Follow up' });
  expect(onClose).toHaveBeenCalledOnce();
});

it('clears a label draft without losing saved labels on cancel', () => {
  const labels = { customLabels: { green: 'Complete' }, setAllLabels: vi.fn() };
  const props = { personnelId: 'staff-1', onClose: vi.fn(), labels };
  const view = render(<ColourLabelsDialog {...props} isOpen />);
  fireEvent.click(screen.getByText('Clear all'));
  expect(screen.queryByText('Preview')).toBeNull();
  fireEvent.click(screen.getByText('Cancel'));
  expect(labels.setAllLabels).not.toHaveBeenCalled();
  view.rerender(<ColourLabelsDialog {...props} isOpen={false} />);
  view.rerender(<ColourLabelsDialog {...props} isOpen />);
  expect(screen.getByDisplayValue('Complete')).toBeTruthy();
});

it('rejects oversized files before requesting transcription', () => {
  transcriber.transcriptionResult = null;
  transcriber.transcribe.mockClear();
  const { container } = render(<VoiceRecorderButton onInsertText={vi.fn()} />);
  const file = new File([], 'note.mp3');
  // The server takes no more than this; the page once offered 25 MB.
  Object.defineProperty(file, 'size', { value: MAX_AUDIO_BYTES + 1 });
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } });
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('maximum is 7.5 MB'));
  expect(transcriber.transcribe).not.toHaveBeenCalled();
});

it('sends the selected format to transcription and waits for confirmation to insert the result', () => {
  transcriber.transcriptionResult = null;
  const onInsertText = vi.fn();
  const view = render(<VoiceRecorderButton onInsertText={onInsertText} />);
  const file = new File([], 'note.M4A', { type: 'audio/mp4' });
  fireEvent.change(view.container.querySelector('input[type=file]')!, {
    target: { files: [file] },
  });
  expect(transcriber.transcribe).toHaveBeenCalledWith({ audioBlob: file, format: 'm4a' });
  transcriber.transcriptionResult = { text: 'Check the portfolio review date' };
  view.rerender(<VoiceRecorderButton onInsertText={onInsertText} />);
  expect(onInsertText).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Insert'));
  expect(onInsertText).toHaveBeenCalledWith('Check the portfolio review date');
  expect(recorder.reset).toHaveBeenCalled();
  expect(transcriber.resetTranscription).toHaveBeenCalled();
});
