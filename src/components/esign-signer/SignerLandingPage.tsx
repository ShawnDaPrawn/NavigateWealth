/**
 * E-Signature Signer Landing Page
 * Standalone page for signers to view and sign documents.
 * Access via unique token link sent via email: /sign?token=...
 *
 * Flow: loading → otp → signing → complete
 *       loading → waiting (sequential signing)
 *       loading → already_signed (the link opened again after signing)
 *       loading → expired (invalid token)
 *       loading → unreachable (no answer from the server)
 *       signing → rejected (signer declines)
 */

import { lazy, Suspense, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { motion } from 'motion/react';
import { Loader2, AlertCircle, ShieldCheck, Clock, CheckCircle2, XCircle } from 'lucide-react';
import { Card } from '../ui/card';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { OtpVerificationStep } from './OtpVerificationStep';
import { KbaVerificationStep } from './KbaVerificationStep';
import { SigningWorkflow } from './SigningWorkflow';
import { SigningCompletePage } from './SigningCompletePage';
import { useSignerLandingFlow } from './hooks/useSignerLandingFlow';
import { useSignerBranding } from './hooks/useSignerBranding';
import { t, normaliseLang } from './i18n';
import type { SignerOrderSummary } from './types';
import { SITE_DESIGN } from '../../site/design';

const NavigatorSigningPage = lazy(() =>
  import('../../site/pages/NavigatorSigningPage').then((m) => ({
    default: m.NavigatorSigningPage,
  })),
);

/**
 * The page a signer opens from their email. The build's design switch picks
 * the layout; both run the same flow (hooks/useSignerLandingFlow.ts) — the
 * same token handling, the same calls and the same step decisions — and differ
 * only in how each step is drawn.
 */
export function SignerLandingPage() {
  if (SITE_DESIGN === 'navigator') {
    return (
      <Suspense fallback={<div className="min-h-screen" aria-busy="true" />}>
        <NavigatorSigningPage />
      </Suspense>
    );
  }
  return <LegacySignerLandingPage />;
}

const STATE_TONES = {
  danger: {
    page: 'to-red-50/20',
    strip: 'from-red-400 to-orange-400',
    badge: 'bg-red-100 text-red-600',
    Icon: AlertCircle,
    role: 'alert',
  },
  warning: {
    page: 'to-amber-50/20',
    strip: 'from-amber-400 to-yellow-400',
    badge: 'bg-amber-100 text-amber-600',
    Icon: AlertCircle,
    role: 'alert',
  },
  done: {
    page: 'to-green-50/20',
    strip: 'from-green-400 to-emerald-400',
    badge: 'bg-green-100 text-green-700',
    Icon: CheckCircle2,
    role: 'status',
  },
  declined: {
    page: 'to-orange-50/20',
    strip: 'from-orange-400 to-amber-400',
    badge: 'bg-orange-100 text-orange-600',
    Icon: XCircle,
    role: 'status',
  },
} as const;

/** The card of every state that is one message and one button. */
function StateCard({
  tone,
  title,
  action,
  onAction,
  children,
}: {
  tone: keyof typeof STATE_TONES;
  title: string;
  action: string;
  onAction: () => void;
  children: ReactNode;
}) {
  const { page, strip, badge, Icon, role } = STATE_TONES[tone];
  return (
    <main
      id="main-content"
      role="main"
      aria-label={title}
      className={`min-h-screen bg-gradient-to-br from-gray-50 via-white ${page} flex items-center justify-center p-4`}
    >
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md"
      >
        <Card className="overflow-hidden shadow-lg border-0">
          <div className={`bg-gradient-to-r ${strip} h-1.5`} />
          <div className="p-8 flex flex-col items-center text-center space-y-5">
            <div className={`h-16 w-16 rounded-full ${badge} flex items-center justify-center`}>
              <Icon className="h-8 w-8" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <h2 className="text-xl font-bold text-gray-900">{title}</h2>
              <p className="text-gray-500 text-sm leading-relaxed" role={role}>
                {children}
              </p>
            </div>
            <div className="w-full pt-2">
              <Button onClick={onAction} variant="outline" className="w-full">
                {action}
              </Button>
            </div>
          </div>
        </Card>
      </motion.div>
    </main>
  );
}

function LegacySignerLandingPage() {
  const navigate = useNavigate();
  const {
    token,
    currentStep,
    errorMessage,
    sessionData,
    verifyOtp,
    verifyKba,
    submitSignature,
    resendOtp,
    handleChallengeVerified,
    handleSigningComplete,
    handleReject,
    checkAgainIfLapsed,
    tryAgain,
  } = useSignerLandingFlow();

  // P8.6 / P8.7 — derive firm branding + signer-preferred language
  // once per render. Both fall back to platform defaults when nothing
  // is configured for this firm/signer.
  const branding = useSignerBranding(sessionData?.branding ?? null);
  const lang = normaliseLang(sessionData?.signer_language);

  // ==================== LOADING STATE ====================
  if (currentStep === 'loading') {
    return (
      <main
        id="main-content"
        role="main"
        aria-label={t('loading.title', lang)}
        className="min-h-screen bg-gradient-to-br from-gray-50 via-white to-indigo-50/30 flex items-center justify-center p-4"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="w-full max-w-md"
        >
          <Card className="overflow-hidden shadow-lg border-0">
            <div className="h-1.5" style={branding.stripStyle} />
            <div className="p-8 flex flex-col items-center text-center space-y-5">
              <div className="relative">
                <div
                  className="h-16 w-16 rounded-full flex items-center justify-center"
                  style={{ background: `${branding.accentHex}1a` }}
                >
                  <Loader2
                    className="h-8 w-8 animate-spin"
                    style={{ color: branding.accentHex }}
                    aria-hidden="true"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <h2 className="text-xl font-bold text-gray-900">{t('loading.title', lang)}</h2>
                <p className="text-gray-500 text-sm">{t('loading.subtitle', lang)}</p>
              </div>
              <div
                className="flex items-center gap-2 text-xs text-gray-400"
                role="status"
                aria-live="polite"
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('loading.secure', lang)}</span>
              </div>
            </div>
          </Card>
        </motion.div>
      </main>
    );
  }

  // ==================== PLAIN STATES: ONE CARD, ONE BUTTON ====================
  const goHome = () => navigate('/');
  const title = sessionData?.envelope_title || 'this document';

  if (currentStep === 'expired') {
    return (
      <StateCard
        tone="danger"
        title={t('expired.title', lang)}
        action={t('expired.return', lang)}
        onAction={goHome}
      >
        {errorMessage || `${t('expired.fallback', lang)} ${t('expired.newest', lang)}`}
      </StateCard>
    );
  }

  if (currentStep === 'unreachable') {
    return (
      <StateCard
        tone="warning"
        title={t('unreachable.title', lang)}
        action={t('unreachable.retry', lang)}
        onAction={tryAgain}
      >
        {errorMessage || t('unreachable.body', lang)}
      </StateCard>
    );
  }

  if (currentStep === 'already_signed') {
    return (
      <StateCard
        tone="done"
        title={t('signed.title', lang)}
        action={t('rejected.close', lang)}
        onAction={goHome}
      >
        {t('signed.body', lang, { title })}
      </StateCard>
    );
  }

  if (currentStep === 'rejected') {
    return (
      <StateCard
        tone="declined"
        title={t('rejected.title', lang)}
        action={t('rejected.close', lang)}
        onAction={goHome}
      >
        {t('rejected.body', lang, { title })}
      </StateCard>
    );
  }

  // ==================== OTP VERIFICATION ====================
  if (currentStep === 'otp') {
    return (
      <div className="min-h-screen bg-gray-50">
        <OtpVerificationStep
          token={token!}
          sessionData={sessionData}
          onVerified={handleChallengeVerified}
          verifyOtp={verifyOtp}
          resendOtp={resendOtp}
        />
      </div>
    );
  }

  // ==================== KBA VERIFICATION ====================
  if (currentStep === 'kba') {
    return (
      <div className="min-h-screen bg-gray-50">
        <KbaVerificationStep
          token={token!}
          sessionData={sessionData}
          onVerified={handleChallengeVerified}
          verifyKba={verifyKba}
        />
      </div>
    );
  }

  // ==================== SIGNING WORKFLOW ====================
  if (currentStep === 'signing') {
    return (
      <SigningWorkflow
        token={token!}
        sessionData={sessionData}
        onComplete={handleSigningComplete}
        onReject={handleReject}
        submitSignature={submitSignature}
        onCheckLapsed={checkAgainIfLapsed}
      />
    );
  }

  // ==================== WAITING STATE (Sequential Signing) ====================
  if (currentStep === 'waiting') {
    const allSigners: SignerOrderSummary[] = sessionData?.all_signers || [];

    return (
      <main
        id="main-content"
        role="main"
        aria-label={t('waiting.title', lang)}
        className="min-h-screen bg-gradient-to-br from-gray-50 via-white to-amber-50/20 flex items-center justify-center p-4"
      >
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-lg"
        >
          <Card className="overflow-hidden shadow-lg border-0">
            <div className="bg-gradient-to-r from-amber-400 to-yellow-400 h-1.5" />
            <div className="p-6 md:p-8 flex flex-col items-center text-center space-y-5">
              <div className="h-16 w-16 rounded-full bg-amber-100 flex items-center justify-center">
                <Clock className="h-8 w-8 text-amber-600" aria-hidden="true" />
              </div>
              <div className="space-y-2">
                <h2 className="text-xl font-bold text-gray-900">{t('waiting.title', lang)}</h2>
                <p className="text-gray-500 text-sm leading-relaxed">{t('waiting.body', lang)}</p>
              </div>

              {/* Signing order progress */}
              {allSigners.length > 0 && (
                <div className="w-full bg-white border border-gray-100 rounded-xl p-4 text-left space-y-3">
                  <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                    {t('waiting.order', lang)}
                  </h3>
                  <div className="space-y-2">
                    {allSigners.map((s) => {
                      const isSigned = s.status === 'signed';
                      const isCurrent = s.is_current;
                      return (
                        <div
                          key={s.order}
                          className={`flex items-center gap-3 p-2.5 rounded-lg border transition-colors ${
                            isCurrent
                              ? 'border-amber-300 bg-amber-50'
                              : isSigned
                                ? 'border-green-200 bg-green-50'
                                : 'border-gray-100 bg-gray-50'
                          }`}
                        >
                          <div
                            className={`flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold shrink-0 ${
                              isSigned
                                ? 'bg-green-100 text-green-700'
                                : isCurrent
                                  ? 'bg-amber-100 text-amber-700'
                                  : 'bg-gray-200 text-gray-500'
                            }`}
                          >
                            {isSigned ? <CheckCircle2 className="h-4 w-4" /> : s.order}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p
                              className={`text-sm font-medium truncate ${
                                isCurrent
                                  ? 'text-amber-900'
                                  : isSigned
                                    ? 'text-green-800'
                                    : 'text-gray-600'
                              }`}
                            >
                              {isCurrent ? `${s.name} (You)` : s.name}
                            </p>
                            {s.role && <p className="text-xs text-gray-500">{s.role}</p>}
                          </div>
                          <Badge
                            variant="outline"
                            className={`text-[11px] shrink-0 ${
                              isSigned
                                ? 'bg-green-100 text-green-700 border-green-200'
                                : isCurrent
                                  ? 'bg-amber-100 text-amber-700 border-amber-200'
                                  : 'bg-gray-100 text-gray-500 border-gray-200'
                            }`}
                          >
                            {isSigned ? 'Signed' : isCurrent ? 'Waiting' : 'Queued'}
                          </Badge>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 w-full">
                <p className="text-sm text-blue-800">
                  You will be notified by email at <strong>{sessionData?.signer_email}</strong> when
                  it is your turn to sign.
                </p>
              </div>

              <Button onClick={() => navigate('/')} variant="outline" className="w-full">
                Close
              </Button>
            </div>
          </Card>
        </motion.div>
      </main>
    );
  }

  // ==================== COMPLETE STATE ====================
  if (currentStep === 'complete') {
    return (
      <div className="min-h-screen bg-gray-50">
        <SigningCompletePage
          sessionData={sessionData}
          onClose={() => navigate('/')}
          token={token!}
        />
      </div>
    );
  }

  return null;
}

export default SignerLandingPage;
