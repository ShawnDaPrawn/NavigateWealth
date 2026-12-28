import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FieldHighlight } from '../FieldHighlight';
import { OtpVerificationStep } from '../OtpVerificationStep';
import type { SignerSessionData } from '../types';

function verification(overrides: Partial<SignerSessionData> = {}) {
  const sessionData: SignerSessionData = {
    envelope_id: 'e1',
    envelope_title: 'Mandate',
    signer_id: 's1',
    signer_name: 'Ann',
    signer_email: 'ann@example.com',
    signer_status: 'viewed',
    otp_required: true,
    document_url: '',
    page_count: 1,
    fields: [],
    ...overrides,
  };
  const verifyOtp = vi.fn().mockResolvedValue({ success: true });
  const resendOtp = vi.fn();
  const onVerified = vi.fn();
  const props = { token: 'session', sessionData, verifyOtp, resendOtp, onVerified };
  const view = render(<OtpVerificationStep {...props} />);
  return { ...props, ...view };
}

describe('Signing with a verification code', () => {
  it('waits for both factors and submits the trimmed access code with the pasted digits', async () => {
    const { container, verifyOtp, onVerified } = verification({ access_code_required: true });
    const [first, second] = screen.getAllByRole('textbox');
    fireEvent.change(first, { target: { value: 'x' } });
    expect((first as HTMLInputElement).value).toBe('');
    fireEvent.change(first, { target: { value: '0' } });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second, { key: 'Backspace' });
    expect(document.activeElement).toBe(first);
    fireEvent.paste(first, { clipboardData: { getData: () => 'nothing' } });
    expect((first as HTMLInputElement).value).toBe('0');
    fireEvent.paste(first, { clipboardData: { getData: () => 'code 012-345 9' } });
    const submit = screen.getByRole('button', { name: /Verify & Continue/ });
    const password = container.querySelector('input[type=password]')!;
    fireEvent.change(password, { target: { value: '  ' } });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(password, { target: { value: '  mandate ' } });
    expect(verifyOtp).not.toHaveBeenCalled();
    fireEvent.click(submit);
    await waitFor(() => expect(onVerified).toHaveBeenCalledTimes(1));
    expect(verifyOtp).toHaveBeenCalledWith('session', '012345', 'mandate');
  });

  it('clears a rejected code and accepts a second attempt', async () => {
    const { verifyOtp, onVerified } = verification({ signer_email: 'ab@example.com' });
    expect(screen.getByText('ab@example.com')).toBeTruthy();
    verifyOtp.mockResolvedValueOnce({ success: false });
    const boxes = screen.getAllByRole('textbox');
    const paste = (value: string) =>
      fireEvent.paste(boxes[0], { clipboardData: { getData: () => value } });
    paste('123456');
    expect(await screen.findByText(/Invalid verification code/)).toBeTruthy();
    for (const box of boxes) expect((box as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Digit 1 of 6' }));
    expect(onVerified).not.toHaveBeenCalled();
    paste('654321');
    await waitFor(() => expect(onVerified).toHaveBeenCalledOnce());
    expect(verifyOtp).toHaveBeenLastCalledWith('session', '654321', undefined);
  });

  it('allows a retry after a refused or interrupted resend', async () => {
    const { resendOtp } = verification();
    resendOtp
      .mockResolvedValueOnce({ success: false, error: 'Wait a minute' })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ success: true });
    const resend = screen.getByRole('button', { name: 'Resend Code' });
    fireEvent.click(resend);
    expect(await screen.findByText('Wait a minute')).toBeTruthy();
    fireEvent.click(resend);
    expect(await screen.findByText(/error occurred while resending/)).toBeTruthy();
    fireEvent.click(resend);
    expect(await screen.findByText(/A new code has been sent/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Resend Code' })).toBeNull();
    expect(resendOtp).toHaveBeenCalledWith('session');
  });
});

describe('Read-only fields in the document', () => {
  const box = { id: 'f', page: 1, x: 5, y: 10, width: 90, height: 20, required: false };
  it('renders the sender note as information without opening an editor', () => {
    const onClick = vi.fn();
    render(
      <FieldHighlight
        field={{ ...box, type: 'note' }}
        isFilled
        zoom={1}
        filledValue="Read first"
        onClick={onClick}
      />,
    );
    const note = screen.getByRole('note', { name: 'Note from the sender' });
    expect(note.textContent).toBe('Read first');
    fireEvent.click(note);
    expect(onClick).not.toHaveBeenCalled();
    expect(screen.queryByRole('button')).toBeNull();
  });
  it.each([true, false])('prevents interaction with a locked field (filled %s)', (isFilled) => {
    const onClick = vi.fn();
    render(
      <FieldHighlight
        field={{ ...box, type: 'checkbox' }}
        locked
        isFilled={isFilled}
        zoom={1}
        onClick={onClick}
      />,
    );
    const field = screen.getByRole('button', {
      name: isFilled ? 'Checkbox field, completed' : 'Checkbox field',
    });
    expect((field as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(field);
    expect(onClick).not.toHaveBeenCalled();
  });
});
