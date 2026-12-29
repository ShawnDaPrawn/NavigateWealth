import React, { useState, useRef, useEffect } from 'react';
import { Mail, AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import { Alert, AlertDescription } from '../ui/alert';

interface TwoFactorModalProps {
  email: string;
  onVerified: () => void;
  onCancel: () => void;
  verifyCode: (code: string) => Promise<{ success: boolean; error?: string }>;
  resendCode: () => Promise<{ success: boolean; error?: string }>;
  /** Controls the header copy. Defaults to 'login' (login-time verification). */
  context?: 'login' | 'settings';
}

export function TwoFactorModal({
  email,
  onVerified,
  onCancel,
  verifyCode,
  resendCode,
  context = 'login',
}: TwoFactorModalProps) {
  const [code, setCode] = useState(['', '', '', '', '', '']);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [error, setError] = useState('');
  const [resendCountdown, setResendCountdown] = useState(0);
  const [refusals, setRefusals] = useState(0);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Start countdown timer for resend
  useEffect(() => {
    if (resendCountdown > 0) {
      const timer = setTimeout(() => setResendCountdown(resendCountdown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [resendCountdown]);

  // Back to the first box after a refused code. Only once the boxes can be used
  // again: while a code is being checked they are off, and take no focus.
  useEffect(() => {
    if (refusals) inputRefs.current[0]?.focus();
  }, [refusals]);

  /** One digit typed, or a whole code pasted or filled in by the phone. */
  const enter = (index: number, value: string) => {
    let digits = value.replace(/\D/g, '');
    if (value && !digits) return;
    // Typed beside the digit that the box holds already: it takes its place.
    if (code[index] && digits.length === 2) digits = digits.replace(code[index], '');
    digits = digits.slice(0, code.length - index);

    const newCode = [...code];
    if (digits) newCode.splice(index, digits.length, ...digits);
    else newCode[index] = '';
    setCode(newCode);
    setError('');
    inputRefs.current[Math.min(index + digits.length, code.length - 1)]?.focus();

    if (digits && newCode.every(Boolean)) handleVerify(newCode.join(''));
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !code[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    enter(0, e.clipboardData.getData('text'));
  };

  const handleVerify = async (codeToVerify?: string) => {
    const finalCode = codeToVerify || code.join('');

    if (finalCode.length !== 6) {
      setError('Please enter all 6 digits');
      return;
    }

    setIsVerifying(true);
    setError('');

    try {
      const result = await verifyCode(finalCode);
      if (result.success) {
        // Success!
        onVerified();
      } else {
        throw new Error(result.error || 'Verification failed');
      }
    } catch (err) {
      console.error('❌ 2FA verification error:', err);
      setError(err instanceof Error ? err.message : 'Verification failed');
      setCode(['', '', '', '', '', '']);
      setRefusals((count) => count + 1);
    } finally {
      setIsVerifying(false);
    }
  };

  const handleResendCode = async () => {
    if (resendCountdown > 0) return;

    setIsResending(true);
    setError('');

    try {
      const result = await resendCode();
      if (result.success) {
        // Start countdown (60 seconds)
        setResendCountdown(60);
        setCode(['', '', '', '', '', '']);
        inputRefs.current[0]?.focus();
      } else {
        throw new Error(result.error || 'Failed to resend code');
      }
    } catch (err) {
      console.error('❌ Error resending code:', err);
      setError(err instanceof Error ? err.message : 'Failed to resend code');
    } finally {
      setIsResending(false);
    }
  };

  // Mask email (show first 2 chars and domain)
  const maskedEmail = email.replace(/(.{2})(.*)(@.*)/, '$1***$3');

  return (
    <Dialog open onOpenChange={() => !isVerifying && onCancel()}>
      <DialogContent
        className="block max-w-md rounded-xl bg-white"
        onInteractOutside={(event) => event.preventDefault()}
      >
        {/* Header */}
        <div className="text-center mb-6">
          <div className="mx-auto w-12 h-12 bg-purple-100 rounded-full flex items-center justify-center mb-4">
            <Mail className="h-6 w-6 text-purple-700" />
          </div>
          <DialogTitle className="text-gray-900 mb-2">
            {context === 'login' ? 'Two-Factor Authentication' : 'Verify Your Email'}
          </DialogTitle>
          <DialogDescription className="text-sm text-gray-600">
            {context === 'login' ? (
              <>
                We've sent a 6-digit verification code to your email to confirm your identity:
                <br />
                <span className="font-medium text-gray-900">{maskedEmail}</span>
              </>
            ) : (
              <>
                To activate two-factor authentication, we've sent a 6-digit verification code to
                your email address:
                <br />
                <span className="font-medium text-gray-900">{maskedEmail}</span>
              </>
            )}
          </DialogDescription>
          <p className="text-xs text-gray-500 mt-2">We currently only support 2FA via email.</p>
        </div>

        {/* Error alert */}
        {error && (
          <Alert variant="destructive" className="mb-4">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {/* Code input */}
        <div className="mb-6">
          <p id="two-factor-code" className="text-sm text-gray-700 mb-3 text-center">
            Enter 6-digit code
          </p>
          <div
            role="group"
            aria-labelledby="two-factor-code"
            className="flex gap-2 justify-center"
            onPaste={handlePaste}
          >
            {code.map((digit, index) => (
              <input
                key={index}
                ref={(el) => (inputRefs.current[index] = el)}
                type="text"
                inputMode="numeric"
                autoComplete={index === 0 ? 'one-time-code' : 'off'}
                aria-label={`Digit ${index + 1} of 6`}
                value={digit}
                onChange={(e) => enter(index, e.target.value)}
                onKeyDown={(e) => handleKeyDown(index, e)}
                disabled={isVerifying}
                className={`
                  w-12 h-14 text-center text-xl font-semibold
                  border-2 rounded-lg
                  transition-all duration-200
                  ${digit ? 'border-purple-700 bg-purple-50' : 'border-gray-300 bg-white'}
                  ${isVerifying ? 'opacity-50 cursor-not-allowed' : 'hover:border-purple-400'}
                  focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent
                `}
              />
            ))}
          </div>
        </div>

        {/* Verify button */}
        <Button
          onClick={() => handleVerify()}
          disabled={isVerifying || code.some((digit) => !digit)}
          className="w-full bg-gradient-to-r from-purple-700 to-purple-800 hover:from-purple-800 hover:to-purple-900 mb-4"
        >
          {isVerifying ? (
            <div className="contents">
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Verifying
            </div>
          ) : (
            'Verify Code'
          )}
        </Button>

        {/* Resend code */}
        <div className="text-center text-sm">
          <span className="text-gray-600">Didn't receive the code? </span>
          {resendCountdown > 0 ? (
            <span className="text-gray-500">Resend in {resendCountdown}s</span>
          ) : (
            <button
              onClick={handleResendCode}
              disabled={isResending}
              className="text-purple-700 hover:text-purple-800 font-medium inline-flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isResending ? (
                <div className="contents">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Sending
                </div>
              ) : (
                <div className="contents">
                  <RefreshCw className="h-3 w-3" />
                  Resend code
                </div>
              )}
            </button>
          )}
        </div>

        {/* Help text */}
        <p className="text-xs text-gray-500 text-center mt-4">
          The code expires in 5 minutes. Check your inbox and spam folder.
        </p>
      </DialogContent>
    </Dialog>
  );
}
