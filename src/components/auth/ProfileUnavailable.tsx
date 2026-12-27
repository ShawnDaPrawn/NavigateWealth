/**
 * Shown when a signed-in client's profile did not load. The profile says which
 * page they belong on. A guess once sent approved clients to "Choose your
 * account type", where one click would have started a new application.
 */
import { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { useAuth } from './AuthContext';
import { Button } from '../ui/button';

export function ProfileUnavailable() {
  const { refreshUser, logout } = useAuth();
  const [retrying, setRetrying] = useState(false);

  const retry = () => {
    setRetrying(true);
    // A failure leaves this message up; a success brings the page in its place.
    refreshUser()
      .catch(() => undefined)
      .finally(() => setRetrying(false));
  };

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <section
        role="alert"
        className="flex w-full max-w-md flex-col items-center gap-3 rounded-lg border bg-white p-6 text-center"
      >
        <AlertCircle aria-hidden="true" className="h-10 w-10 text-gray-500" />
        <h1 className="text-lg font-semibold text-gray-900">Your account could not be loaded</h1>
        <p className="text-sm text-gray-600">
          You are signed in, but we could not reach your details just now. Nothing on your account
          has changed. Try again in a moment.
        </p>
        <div className="flex flex-wrap justify-center gap-2 pt-1">
          <Button onClick={retry} disabled={retrying}>
            {retrying ? 'Trying again' : 'Try again'}
          </Button>
          <Button variant="outline" onClick={() => void logout()}>
            Sign out
          </Button>
        </div>
      </section>
    </div>
  );
}
