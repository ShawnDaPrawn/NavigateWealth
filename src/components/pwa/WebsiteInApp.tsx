import { lazy, Suspense, useEffect, useRef } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { getAuthenticatedRedirectPath } from '../auth/RouteGuards';
import { useIsStandalone } from '../../hooks/useIsStandalone';
import { startsOnlyFromItsIcon } from '../../utils/pwa/displayMode';
import { isWebsiteRoute } from '../../utils/pwa/websiteRoute';

// A page that can be read must not fail because this small part did not load.
const WebsiteBar = lazy(() => import('./WebsiteBar').catch(() => ({ default: () => null })));

/**
 * The public website inside the installed app.
 *
 * The installed app is the client portal. Its icon opens Log in, and whoever
 * leaves one of its screens for "home" comes back to the portal, not to the
 * website's first page.
 *
 * A phone also hands the app every link to the website, and the app's own screens
 * name public pages: the terms, an article that Ask Vasco quotes. All of those
 * used to end at Log in, and the page was lost (issue 671). They are shown, with
 * a bar that leads to the portal and out to the browser. In a browser this does
 * nothing.
 */
export function WebsiteInApp() {
  const installed = useIsStandalone();
  const { pathname } = useLocation();
  const arrival = useNavigationType();
  const navigate = useNavigate();
  const { isAuthenticated, isLoading, user } = useAuth();
  const portal = isAuthenticated ? getAuthenticatedRedirectPath(user) : '/login';
  const before = useRef<string | null>(null);

  useEffect(() => {
    const cameFrom = before.current;
    before.current = pathname;
    if (!installed || pathname !== '/') return;
    // The first page was asked for by a link that opened the app, by somebody
    // reading the website already, or with Back.
    const askedFor =
      cameFrom === null ? !startsOnlyFromItsIcon() : isWebsiteRoute(cameFrom) || arrival === 'POP';
    if (!askedFor) navigate(portal, { replace: true });
  }, [installed, pathname, arrival, navigate, portal]);

  if (!installed || isLoading || !isWebsiteRoute(pathname)) return null;
  return (
    <Suspense fallback={null}>
      <WebsiteBar portal={portal} signedIn={isAuthenticated} />
    </Suspense>
  );
}
