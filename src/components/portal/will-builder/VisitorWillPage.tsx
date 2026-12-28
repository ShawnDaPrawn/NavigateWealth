/**
 * The will questionnaire on the Get a Quote page
 * (`/get-quote/estate-planning/will`), for someone who may not have an
 * account yet.
 *
 * - A visitor answers the same steps as a client. The answers are kept on
 *   their device only (`useVisitorQuestionnaire`), and the last step asks
 *   them to create an account or log in to have the will drafted. The
 *   answers come with them (`useWillQuestionnaire` takes them over).
 * - Someone signed in who can open the client portal is sent to the portal's
 *   questionnaire, at the same step.
 * - Someone signed in who cannot open the portal yet, such as a person who
 *   has just created an account, answers and drafts here, kept on their
 *   account as in the portal.
 *
 * It opens only while the will builder is switched on for clients.
 */
import { useCallback, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { LogIn, UserPlus } from 'lucide-react';

import { emptyWorking } from '../../../shared/wills/questionnaire/working';
import { SITE_ORIGIN } from '../../../utils/siteOrigin';
import { VISITOR_WILL_DAYS, VISITOR_WILL_PATH } from '../../../utils/wills/visitorWill';
import { useAuth } from '../../auth/AuthContext';
import { getAuthenticatedRedirectPath } from '../../auth/RouteGuards';
import { SEO } from '../../seo/SEO';
import { loadGatewaySession } from '../../pages/quote/gatewaySession';
import { Button } from '../../ui/button';
import { PageLoader } from '../../ui/page-loader';
import { useVisitorQuestionnaire } from './useVisitorQuestionnaire';
import { useWillQuestionnaire } from './useWillQuestionnaire';
import { WillQuestionnaireScreen, type BackTo } from './WillBuilderPage';

export const PORTAL_WILL_PATH = '/dashboard/estate-planning/will';

const TO_QUOTE: BackTo = { href: '/get-quote/estate-planning/contact', label: 'Estate planning' };
const TO_HOME: BackTo = { href: '/', label: 'Home' };

/** Where the log-in page sends the visitor back to: the review. */
export const LOG_IN_HREF = `/login?returnUrl=${encodeURIComponent(`${VISITOR_WILL_PATH}?step=review`)}`;
export const SIGN_UP_HREF = '/signup';

/** The visitor's questionnaire opens on the name they gave on the quote page. */
function startFromQuote() {
  const working = emptyWorking();
  // What the quote page kept may be anything, `null` included.
  const contact = loadGatewaySession() || {};
  working.testator.fullName = [contact.firstName, contact.lastName]
    .map((part) => part?.trim() ?? '')
    .filter(Boolean)
    .join(' ');
  return working;
}

interface VisitorFinishProps {
  onForget: () => Promise<void>;
  /** Set while this device has not kept the latest answers: keeps them again. */
  keepAgain?: () => Promise<boolean>;
}

function VisitorFinish({ onForget, keepAgain }: VisitorFinishProps) {
  const [asking, setAsking] = useState(false);

  return (
    <section aria-labelledby="will-sign-in-heading" className="space-y-3">
      <h3 id="will-sign-in-heading" className="text-base font-semibold text-gray-900">
        Have your will drafted
      </h3>
      {keepAgain ? (
        <>
          <p role="alert" className="text-sm text-red-700">
            Your latest answers could not be kept on this device, so they cannot come with you yet.
            Stay on this page and try again. Private browsing or a full device can cause this.
          </p>
          <Button type="button" className="h-[48px] sm:h-10" onClick={() => void keepAgain()}>
            Try again
          </Button>
        </>
      ) : (
        <>
          <p className="text-sm text-gray-600">
            Create an account, or log in if you have one, and your will is drafted from these
            answers. Your answers come with you. Until then they are kept on this device only, for{' '}
            {VISITOR_WILL_DAYS} days.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button asChild className="h-[48px] sm:h-10">
              <Link to={SIGN_UP_HREF}>
                <UserPlus aria-hidden="true" />
                Create an account
              </Link>
            </Button>
            <Button asChild variant="outline" className="h-[48px] sm:h-10">
              <Link to={LOG_IN_HREF}>
                <LogIn aria-hidden="true" />
                Log in
              </Link>
            </Button>
          </div>
        </>
      )}
      <div className="border-t border-gray-200 pt-3">
        {asking ? (
          <div className="space-y-2">
            <p className="text-sm text-gray-700">
              Every answer is removed from this device. This cannot be undone.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                type="button"
                variant="outline"
                className="h-[44px] sm:h-10"
                onClick={() => {
                  setAsking(false);
                  void onForget();
                }}
              >
                Remove my answers
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="h-[44px] sm:h-10"
                onClick={() => setAsking(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button
            type="button"
            variant="ghost"
            className="h-[44px] sm:h-10"
            onClick={() => setAsking(true)}
          >
            Forget my answers on this device
          </Button>
        )}
      </div>
    </section>
  );
}

function VisitorWill() {
  const start = useCallback(startFromQuote, []);
  const questionnaire = useVisitorQuestionnaire(start);
  return (
    <WillQuestionnaireScreen
      questionnaire={questionnaire}
      backTo={TO_QUOTE}
      visitorFinish={
        <VisitorFinish
          onForget={questionnaire.startAgain}
          keepAgain={questionnaire.saveState === 'failed' ? questionnaire.saveNow : undefined}
        />
      }
    />
  );
}

function AccountWill({ userId }: { userId: string }) {
  const questionnaire = useWillQuestionnaire(userId);
  return <WillQuestionnaireScreen questionnaire={questionnaire} backTo={TO_HOME} />;
}

export function VisitorWillPage() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) return <PageLoader />;
  if (isAuthenticated && user) {
    const home = getAuthenticatedRedirectPath(user);
    if (home === '/admin' || home === '/dashboard') {
      return <Navigate to={`${PORTAL_WILL_PATH}${location.search}`} replace />;
    }
  }
  return (
    <>
      {/* A step of the quote, kept out of search as the others are (vercel.json). */}
      <SEO
        title="Draft Your Will | Navigate Wealth"
        description="Answer the questions for your will, one step at a time."
        canonicalUrl={`${SITE_ORIGIN}${VISITOR_WILL_PATH}`}
        robotsContent="noindex, follow"
      />
      {isAuthenticated && user ? <AccountWill userId={user.id} /> : <VisitorWill />}
    </>
  );
}

export default VisitorWillPage;
