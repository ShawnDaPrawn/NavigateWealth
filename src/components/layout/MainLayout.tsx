import React, { useState, useEffect, lazy, Suspense } from 'react';
import { SITE_DESIGN } from '../../site/design';
import { CAN_ENLARGE_PAGE } from '../../site/layout/pageScale';
import { useAuth } from '../auth/AuthContext';
import { TopBar } from './TopBar';
import { Navigation } from './Navigation';
import { PortalShell } from '../portal/shell/PortalShell';
import { ResumeApplicationBanner } from './ResumeApplicationBanner';
import { Footer } from './Footer';
import { DashboardFooter } from './DashboardFooter';
import { AccountSuspendedPage } from '../pages/AccountSuspendedPage';
import { ErrorBoundary } from '../shared/ErrorBoundary';
import { InstallAppPrompt } from '../pwa/InstallAppPrompt';
import { needsWebsiteHandoff } from '../../utils/pwa/marketingRoute';
import { StandaloneRedirect } from '../pwa/StandaloneRedirect';
import { ArticleBrowserRedirect } from '../pwa/ArticleBrowserRedirect';
import { useIsStandalone } from '../../hooks/useIsStandalone';
import { useIsArticleBrowserEscape } from '../../hooks/useIsArticleBrowserEscape';

// Housekeeping for a browser that has turned push notifications on. Lazy, so
// the website's first page carries none of it.
const WebPushRefresher = lazy(() =>
  import('../pwa/WebPushRefresher').then((m) => ({ default: m.WebPushRefresher })),
);

// Auth screens that should render as a clean, full-screen app view (no marketing
// TopBar / nav / footer) when running as an installed PWA. The website in a normal
// browser is unaffected — this only applies in standalone display mode.
const APP_AUTH_ROUTES = ['/login', '/signup', '/forgot-password'];

// The Navigator redesign's header and footer: one lazy chunk, fetched only when
// the design switch is on, so the legacy site's bundle does not grow.
const NavigatorHeader = lazy(() =>
  import('../../site/layout/NavigatorChrome').then((m) => ({ default: m.NavigatorHeader })),
);
const NavigatorFooter = lazy(() =>
  import('../../site/layout/NavigatorChrome').then((m) => ({ default: m.NavigatorFooter })),
);

interface MainLayoutProps {
  children: React.ReactNode;
  showNavAndFooter?: boolean;
  /**
   * When true, always render the public website layout (public nav, TopBar,
   * public footer) regardless of auth state. This prevents the dashboard
   * navigation from appearing on public website pages when a user happens
   * to be logged in from another tab.
   */
  forcePublicLayout?: boolean;
  /**
   * In the installed PWA, render the page full-screen without the website's
   * header and footer, as the auth screens are (the 404 uses this).
   */
  bareInInstalledApp?: boolean;
}

export function MainLayout({
  children,
  showNavAndFooter = true,
  forcePublicLayout = false,
  bareInInstalledApp = false,
}: MainLayoutProps) {
  const { isAuthenticated, user, logout } = useAuth();
  const [isScrolled, setIsScrolled] = useState(false);
  const isStandalone = useIsStandalone();
  // When an emailed article link opens in the installed PWA, hand it off to the
  // website rather than rendering the article (which would double-count views /
  // email engagement). Render the interstitial in place of the page content.
  const isArticleBrowserEscape = useIsArticleBrowserEscape();

  // In the installed PWA, render the auth screens (login / signup / forgot
  // password) as a focused, app-like view without the marketing chrome or footer.
  // The 404 asks for the same bare view through `bareInInstalledApp`.
  const isAppAuthScreen =
    isStandalone && (bareInInstalledApp || APP_AUTH_ROUTES.includes(window.location.pathname));

  // When forcePublicLayout is on, treat as unauthenticated for layout decisions
  const effectivelyAuthenticated = forcePublicLayout ? false : isAuthenticated;
  // Use accountStatus (primary) with applicationStatus fallback for backward compat
  const userStatus = user?.accountStatus || user?.applicationStatus;
  const isDashboardPage = effectivelyAuthenticated && userStatus === 'approved';
  const isApplicationInProgress =
    effectivelyAuthenticated && userStatus === 'application_in_progress';
  const isPendingReview = effectivelyAuthenticated && userStatus === 'submitted_for_review';
  const isDeclined = effectivelyAuthenticated && userStatus === 'declined';
  const isAccountTypeSelection = window.location.pathname === '/account-type';
  const isAdminDashboard = window.location.pathname === '/admin';
  const isApplicationPage = window.location.pathname.startsWith('/application');

  // Focused experience: hide footer for application-in-progress, pending review, and declined
  const isFocusedExperience = isApplicationInProgress || isPendingReview || isDeclined;

  // Scroll detection with debouncing to prevent flickering
  useEffect(() => {
    let ticking = false;

    const handleScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          const scrollTop = window.scrollY;
          // Hysteresis: hide at >60, only re-show at <20
          // Prevents flicker when TopBar removal shifts scroll position
          setIsScrolled((prev) => {
            if (prev && scrollTop < 20) return false;
            if (!prev && scrollTop > 60) return true;
            return prev;
          });
          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Display suspension page if user is suspended (informational only).
  // This check uses real auth state — suspension should always be enforced.
  // Placed after the hooks above so they always run in order (rules-of-hooks).
  if (isAuthenticated && !forcePublicLayout && user?.suspended) {
    return (
      <AccountSuspendedPage
        reason={user.suspendedReason}
        suspendedAt={user.suspendedAt}
        onLogout={logout}
      />
    );
  }

  // Keep the public page unmounted while the installed app offers the original link.
  if (isStandalone && needsWebsiteHandoff(window.location.pathname)) return <StandaloneRedirect />;

  if (!showNavAndFooter) {
    return (
      <div className="min-h-screen bg-white">
        <main id="main-content">
          <ErrorBoundary inline fallbackTitle="Page Error">
            {children}
          </ErrorBoundary>
        </main>
      </div>
    );
  }

  // Installed-PWA auth screens (and the app's 404): strip the marketing chrome
  // (no TopBar/nav/footer) and let each page render its own full-screen app
  // shell, which owns the full-height centring and device safe areas.
  if (isAppAuthScreen) {
    return (
      <div className="min-h-[100dvh] bg-[#f6f4ef]">
        <main id="main-content">
          <ErrorBoundary inline fallbackTitle="Page Error">
            {children}
          </ErrorBoundary>
        </main>
        <StandaloneRedirect />
      </div>
    );
  }

  // Logged-out public pages in the Navigator design. Everything a signed-in
  // user sees, and the legacy design, take the branch below unchanged.
  if (SITE_DESIGN === 'navigator' && !effectivelyAuthenticated) {
    return (
      <div
        className="nw-site nw-frame min-h-screen flex flex-col"
        data-scales={CAN_ENLARGE_PAGE ? '' : undefined}
      >
        <Suspense fallback={<div style={{ height: 113 }} aria-hidden="true" />}>
          <NavigatorHeader isScrolled={isScrolled} />
        </Suspense>
        <main id="main-content" className="flex-1">
          <ErrorBoundary inline fallbackTitle="Page Error">
            {isArticleBrowserEscape ? <ArticleBrowserRedirect /> : children}
          </ErrorBoundary>
        </main>
        {(!isFocusedExperience || isAccountTypeSelection) && !isAdminDashboard && (
          <Suspense fallback={null}>
            <NavigatorFooter />
          </Suspense>
        )}
        <StandaloneRedirect />
        <InstallAppPrompt />
      </div>
    );
  }

  // A signed-in, approved client: the portal's own frame (design: `Main`),
  // in place of the website's header, the old tab bar and the black footer.
  if (isDashboardPage && !isAdminDashboard) {
    return (
      <PortalShell>
        <Suspense fallback={null}>
          <WebPushRefresher />
        </Suspense>
        <ErrorBoundary inline fallbackTitle="Page Error">
          {isArticleBrowserEscape ? <ArticleBrowserRedirect /> : children}
        </ErrorBoundary>
        <StandaloneRedirect />
        <InstallAppPrompt />
      </PortalShell>
    );
  }

  return (
    <div className="min-h-screen bg-white flex flex-col">
      {/* TopBar - only show for logged out users (or forcePublicLayout), smoothly collapses on scroll */}
      {!effectivelyAuthenticated && (
        <div
          className={`transition-all duration-300 ease-in-out overflow-hidden ${
            isScrolled ? 'max-h-0 opacity-0' : 'max-h-12 opacity-100'
          }`}
        >
          <TopBar />
        </div>
      )}

      {/* Navigation - sticky positioned */}
      <div className={`sticky top-0 z-50 ${isScrolled ? 'shadow-lg' : ''}`}>
        <Navigation forcePublic={forcePublicLayout} />
      </div>

      {isApplicationInProgress && !isApplicationPage && <ResumeApplicationBanner />}
      <main id="main-content" className="flex-1">
        <ErrorBoundary inline fallbackTitle="Page Error">
          {isArticleBrowserEscape ? <ArticleBrowserRedirect /> : children}
        </ErrorBoundary>
      </main>
      {(!isFocusedExperience || isAccountTypeSelection) &&
        !isAdminDashboard &&
        (effectivelyAuthenticated ? <DashboardFooter /> : <Footer />)}
      <StandaloneRedirect />
      <InstallAppPrompt />
    </div>
  );
}
