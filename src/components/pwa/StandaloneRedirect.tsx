import { isMarketingRoute, needsWebsiteHandoff } from '../../utils/pwa/marketingRoute';
import { SITE_ORIGIN } from '../../utils/siteOrigin';
import { WebsiteHandoff } from './WebsiteHandoff';
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { getAuthenticatedRedirectPath } from '../auth/RouteGuards';
import { isStandaloneDisplay } from '../../utils/pwa/displayMode';
/** Keep native navigation and the portal landing route intact. */
export function StandaloneRedirect() {
  const location = useLocation();
  const navigate = useNavigate();
  const { isAuthenticated, user } = useAuth();

  const handoff = isStandaloneDisplay() && needsWebsiteHandoff(location.pathname);
  useEffect(() => {
    if (handoff) return;
    if (!isStandaloneDisplay()) return;
    if (!isMarketingRoute(location.pathname)) return;

    const target = isAuthenticated ? getAuthenticatedRedirectPath(user) : '/login';
    if (location.pathname !== target) {
      navigate(target, { replace: true });
    }
  }, [location.pathname, isAuthenticated, user, navigate, handoff]);

  if (!handoff) return null;
  const url = SITE_ORIGIN + location.pathname + location.search + location.hash;
  return <WebsiteHandoff key={url} websiteUrl={url} article={false} />;
}
