/**
 * The second step (a code by email) once the app is open.
 *
 * The server takes a code for three hours. After that it refuses every request,
 * and a page that still stood open failed in each of its parts, could save
 * nothing, and signed the person out without a word when it was loaded again.
 * The code is now asked for on top of the page, and the work goes on from there.
 *
 * Nothing is sent before somebody asks for it: a page that refreshes its
 * figures is refused with nobody in front of it, and several tabs may be open.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router';
import { AlertTriangle } from 'lucide-react';
import { ACCOUNT_REFUSED_EVENT } from '../../utils/api/client';
import { SECOND_STEP_DUE } from '../../utils/auth/accountRefused';
import { isPasswordPage } from '../../utils/auth/emailedLink';
import { securityService } from '../../utils/auth/securityService';
import { Alert, AlertDescription } from '../ui/alert';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { useAuth } from './AuthContext';
import { TwoFactorModal } from './TwoFactorModal';

const NOT_SENT = 'We could not send your code. Please try again.';

export function SecondStep() {
  const { user, logout, passwordOnly } = useAuth();
  const { pathname } = useLocation();

  // The session of an emailed link is only good for choosing a password (see
  // AuthContext). Once that page is left it is over.
  const leftPasswordPage = passwordOnly === true && !isPasswordPage(pathname);
  useEffect(() => {
    if (leftPasswordPage) void logout({ onlyHere: true });
  }, [leftPasswordPage, logout]);

  return user ? (
    <CodeAgain key={user.id} userId={user.id} email={user.email} logout={logout} />
  ) : null;
}

interface CodeAgainProps {
  userId: string;
  email: string;
  logout: () => Promise<void>;
}

function CodeAgain({ userId, email, logout }: CodeAgainProps) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState<'none' | 'ask' | 'enter'>('none');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState('');
  const checking = useRef(false);

  /** Asked of the server: a part of the app may refuse with the same code for itself. */
  const isDue = useCallback(async () => {
    const status = await securityService.getSecurityStatus(userId);
    return status.twoFactorEnabled && !status.sessionTwoFactorVerified;
  }, [userId]);

  const goOn = useCallback(() => {
    setStep('none');
    void queryClient.invalidateQueries();
  }, [queryClient]);

  useEffect(() => {
    const onRefused = async (event: Event) => {
      if ((event as CustomEvent<string>).detail !== SECOND_STEP_DUE || checking.current) return;
      checking.current = true;
      try {
        if (await isDue()) setStep((now) => (now === 'none' ? 'ask' : now));
      } catch {
        // Not answered. The next request that is refused asks again.
      } finally {
        checking.current = false;
      }
    };
    window.addEventListener(ACCOUNT_REFUSED_EVENT, onRefused);
    return () => window.removeEventListener(ACCOUNT_REFUSED_EVENT, onRefused);
  }, [isDue]);

  // Entered in another tab meanwhile: nothing is left to ask here.
  useEffect(() => {
    if (step !== 'ask') return;
    const onFocus = () => {
      isDue().then(
        (due) => !due && goOn(),
        () => {},
      );
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [step, isDue, goOn]);

  const send = async () => {
    setSending(true);
    setProblem('');
    try {
      if (await isDue()) {
        await securityService.sendTwoFactorCode(userId);
        setStep('enter');
      } else {
        goOn();
      }
    } catch (error) {
      setProblem(error instanceof Error ? error.message : NOT_SENT);
    } finally {
      setSending(false);
    }
  };

  if (step === 'enter') {
    return (
      <TwoFactorModal
        email={email}
        onVerified={goOn}
        onCancel={() => setStep('ask')}
        verifyCode={(code) => securityService.verifyTwoFactorCode(userId, code)}
        resendCode={() => securityService.sendTwoFactorCode(userId)}
      />
    );
  }

  return (
    <Dialog open={step === 'ask'} onOpenChange={(open) => !open && setStep('none')}>
      <DialogContent className="sm:max-w-md" onInteractOutside={(event) => event.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Confirm that it is you</DialogTitle>
          <DialogDescription>
            Your account asks for an emailed code every three hours. Enter a new one to carry on.
            What is on this page stays as it is.
          </DialogDescription>
        </DialogHeader>
        {problem && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{problem}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => void logout()}>
            Log out
          </Button>
          <Button onClick={() => void send()} disabled={sending}>
            {sending ? 'Sending' : 'Email me a code'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
