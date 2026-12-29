import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Alert, AlertDescription } from '../ui/alert';
import { CheckCircle2, XCircle, Loader2 } from 'lucide-react';
import { getSupabaseClient } from '../../utils/supabase/client';
import { logger } from '../../utils/logger';
import { visitorWillReturn } from '../../utils/wills/visitorWill';
import { BRAND_LOGO } from '@/shared/brand/brandLogo';

export default function AuthCallbackPage() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<'loading' | 'success' | 'error' | 'password-link-over'>(
    'loading',
  );
  const [message, setMessage] = useState('Verifying your email...');

  useEffect(() => {
    const handleCallback = async () => {
      const { hash, search } = window.location;

      // Check for PKCE code in query params
      const searchParams = new URLSearchParams(search);
      const code = searchParams.get('code');
      const type = searchParams.get('type');

      // Check for implicit flow tokens in hash
      const hashParams = new URLSearchParams(hash.substring(1));
      const accessToken = hashParams.get('access_token');
      const tokenHash = hashParams.get('token_hash');
      const hashType = hashParams.get('type');

      // Detect password setup: personnel invite, recovery link, or implicit recovery in hash
      const isInvite =
        type === 'invite' ||
        type === 'recovery' ||
        hashType === 'invite' ||
        hashType === 'recovery';

      try {
        const supabase = getSupabaseClient();

        logger.debug('AUTH CALLBACK - Auth data:', {
          hasCode: !!code,
          hasAccessToken: !!accessToken,
          hasTokenHash: !!tokenHash,
          type: type || hashType,
          isInvite,
        });

        /**
         * Determine where to send the user after a successful auth exchange.
         * Personnel invites go to /reset-password so the user can set their password.
         * Regular signups go to /application, unless they answered the will
         * questionnaire on this device before they had an account: then back to
         * it, where the answers are taken over.
         */
        const getSuccessRedirect = (
          session: { user: { user_metadata?: Record<string, unknown> } } | null,
        ) => {
          if (isInvite || session?.user?.user_metadata?.invited) {
            return '/reset-password';
          }
          return visitorWillReturn() || '/application';
        };

        if (code) {
          // PKCE flow - exchange code for session
          logger.info('AUTH CALLBACK - PKCE code found, exchanging for session...');
          const { data, error } = await supabase.auth.exchangeCodeForSession(code);

          if (error) throw error;

          if (data.session) {
            logger.info('AUTH CALLBACK - Session created from code!');
            logger.info(`AUTH CALLBACK - User: ${data.session.user.email}`);
            logger.info(`AUTH CALLBACK - Email confirmed: ${data.session.user.email_confirmed_at}`);

            const redirectPath = getSuccessRedirect(data.session);

            if (isInvite || data.session.user.user_metadata?.invited) {
              setStatus('success');
              setMessage('Welcome! Redirecting you to set up your account password...');
              setTimeout(() => {
                logger.info(`AUTH CALLBACK - Invited user, redirecting to ${redirectPath}`);
                navigate(redirectPath, { replace: true, state: { fromInvite: true } });
              }, 1500);
            } else {
              setStatus('success');
              setMessage('Email verified successfully! Redirecting to application...');
              setTimeout(() => {
                logger.info(`AUTH CALLBACK - Redirecting to ${redirectPath}`);
                window.location.href = redirectPath;
              }, 1500);
            }
          }
        } else if (accessToken) {
          // Implicit flow - tokens already in URL
          logger.info('AUTH CALLBACK - Access token found in hash!');
          const refreshToken = hashParams.get('refresh_token');

          if (refreshToken) {
            const { data, error } = await supabase.auth.setSession({
              access_token: accessToken,
              refresh_token: refreshToken,
            });

            if (error) throw error;

            if (data.session) {
              logger.info('AUTH CALLBACK - Session set from tokens!');
              logger.info(`AUTH CALLBACK - User: ${data.session.user.email}`);

              const redirectPath = getSuccessRedirect(data.session);

              if (isInvite || data.session.user.user_metadata?.invited) {
                setStatus('success');
                setMessage('Welcome! Redirecting you to set up your account password...');
                setTimeout(() => {
                  logger.info(`AUTH CALLBACK - Invited user, redirecting to ${redirectPath}`);
                  navigate(redirectPath, { replace: true, state: { fromInvite: true } });
                }, 1500);
              } else {
                setStatus('success');
                setMessage('Email verified successfully! Redirecting to application...');
                setTimeout(() => {
                  logger.info(`AUTH CALLBACK - Redirecting to ${redirectPath}`);
                  window.location.href = redirectPath;
                }, 1500);
              }
            }
          }
        } else if (tokenHash) {
          // Email verification with token_hash (newer Supabase flow)
          logger.info('AUTH CALLBACK - Token hash found, verifying...');

          const verifyType = hashType || type;
          if (verifyType === 'invite') {
            // Invite flow via token_hash — check for session and redirect to password setup
            const {
              data: { session },
            } = await supabase.auth.getSession();
            if (session) {
              logger.info('AUTH CALLBACK - Invite session found via token_hash!');
              setStatus('success');
              setMessage('Welcome! Redirecting you to set up your account password...');
              setTimeout(() => {
                navigate('/reset-password', { replace: true, state: { fromInvite: true } });
              }, 1500);
            } else {
              logger.info('AUTH CALLBACK - Invite token verified but no session');
              setStatus('success');
              setMessage('Invitation verified! Please set your password to continue.');
              setTimeout(() => {
                navigate('/reset-password', { replace: true, state: { fromInvite: true } });
              }, 2000);
            }
          } else if (verifyType === 'email' || verifyType === 'signup') {
            // The URL itself is the verification - Supabase will handle it
            // Just check if we now have a session
            const {
              data: { session },
            } = await supabase.auth.getSession();

            if (session) {
              logger.info('AUTH CALLBACK - Session found after token verification!');
              setStatus('success');
              setMessage('Email verified successfully! Redirecting...');

              setTimeout(() => {
                const next = visitorWillReturn() || '/verification-success';
                logger.info(`AUTH CALLBACK - Redirecting to ${next}`);
                window.location.href = next;
              }, 1500);
            } else {
              // Email verified but no session - user needs to login
              logger.info('AUTH CALLBACK - Email verified, no session. Redirecting to login...');
              setStatus('success');
              setMessage('Email verified successfully! Please sign in to continue.');

              setTimeout(() => {
                logger.info('AUTH CALLBACK - Redirecting to /login');
                navigate('/login', {
                  replace: true,
                  state: {
                    message: 'Your email has been verified! Please sign in to continue.',
                    verified: true,
                  },
                });
              }, 2000);
            }
          }
        } else {
          // No auth data in URL - check for errors
          logger.info('AUTH CALLBACK - No auth data in URL');

          const errorInHash = hashParams.get('error');
          const errorInSearch = searchParams.get('error');
          const errorDescription =
            hashParams.get('error_description') || searchParams.get('error_description');

          if (errorInHash || errorInSearch) {
            throw new Error(
              errorDescription || errorInHash || errorInSearch || 'Authentication failed',
            );
          }

          // Check if maybe there's already an active session
          const {
            data: { session },
          } = await supabase.auth.getSession();
          if (session) {
            logger.info('AUTH CALLBACK - Active session found!');
            const next = visitorWillReturn() || '/verification-success';
            logger.info(`AUTH CALLBACK - Redirecting to ${next}`);
            window.location.href = next;
          } else {
            // Email was verified but no session was created
            // This is normal for Supabase email verification flow
            logger.info('AUTH CALLBACK - Email verification completed (no session needed)');

            setStatus('success');
            setMessage('Email verified successfully! Please sign in to continue.');

            // Redirect to login page
            setTimeout(() => {
              logger.info('AUTH CALLBACK - Redirecting to /login');
              navigate('/login', {
                replace: true,
                state: {
                  message: 'Your email has been verified! Please sign in to continue.',
                  verified: true,
                },
              });
            }, 2000);
            return;
          }
        }
      } catch (err) {
        // A link that ran out or was used before is an everyday matter, not a
        // fault of the app: the console is read by the issue reporter.
        if (err instanceof Error && /expired|invalid/i.test(err.message)) {
          logger.info('AUTH CALLBACK - The link was refused', { reason: err.message });
        } else {
          console.error('❌ AUTH CALLBACK - Verification error:', err);
        }

        // Somebody who was invited has an account without a password. Confirming
        // an address, a client's step, does not help them. A new link does.
        if (isInvite) {
          setStatus('password-link-over');
          return;
        }
        setStatus('error');

        if (err instanceof Error) {
          if (err.message.includes('expired')) {
            setMessage(
              'This verification link has expired. Please request a new verification email.',
            );
          } else if (err.message.includes('invalid')) {
            setMessage(
              'This verification link is invalid. Please request a new verification email.',
            );
          } else {
            setMessage(err.message || 'Verification failed. Please try again.');
          }
        } else {
          setMessage('An unexpected error occurred. Please try again.');
        }

        // Redirect to verify-email page after 5 seconds
        setTimeout(() => {
          logger.info('AUTH CALLBACK - Redirecting to /verify-email after error');
          navigate('/verify-email', { replace: true });
        }, 5000);
      }
    };

    handleCallback();
  }, [navigate]);

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="text-center">
          <h1 className="m-0">
            <img
              src={BRAND_LOGO.svg.light}
              alt="Navigate Wealth"
              width={196}
              height={24}
              className="mx-auto h-6 w-auto"
            />
          </h1>
        </div>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white py-8 px-4 shadow sm:rounded-lg sm:px-10">
          {status === 'loading' && (
            <div className="text-center" role="status" aria-label="Verifying email">
              <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-purple-100">
                <Loader2 className="h-8 w-8 text-purple-700 animate-spin" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-gray-900">Verifying your email</h3>
              <p className="mt-2 text-gray-600">Please wait while we confirm your account...</p>
            </div>
          )}

          {status === 'success' && (
            <Alert className="border-green-200 bg-green-50">
              <CheckCircle2 className="h-4 w-4 text-green-600" />
              <AlertDescription className="text-green-800">{message}</AlertDescription>
            </Alert>
          )}

          {status === 'password-link-over' && (
            <div className="space-y-6">
              <Alert className="border-red-200 bg-red-50">
                <XCircle className="h-4 w-4 text-red-600" />
                <AlertDescription className="text-red-800">
                  This link could not be used. It works once, and only for a limited time.
                </AlertDescription>
              </Alert>
              <p className="text-sm text-gray-600">
                Enter the email address you were invited with, and choose your password with the
                link you receive.
              </p>
              <div className="space-y-3 text-center">
                <a
                  href="/forgot-password"
                  className="block rounded-md bg-purple-700 px-4 py-2 text-sm font-medium text-white hover:bg-purple-800"
                >
                  Send me a new link
                </a>
                <a
                  href="/login"
                  className="block text-sm text-purple-700 hover:text-purple-800 underline"
                >
                  I have a password already
                </a>
              </div>
            </div>
          )}

          {status === 'error' && (
            <div className="contents">
              <Alert className="mb-6 border-red-200 bg-red-50">
                <XCircle className="h-4 w-4 text-red-600" />
                <AlertDescription className="text-red-800">{message}</AlertDescription>
              </Alert>

              <div className="mt-6 space-y-3 text-center">
                <p className="text-sm text-gray-600">
                  You'll be redirected to the verification page in a moment...
                </p>
                <a
                  href="/verify-email"
                  className="text-sm text-purple-700 hover:text-purple-800 underline"
                >
                  Or click here to go now
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
