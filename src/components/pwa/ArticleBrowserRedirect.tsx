import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { WebsiteHandoff } from './WebsiteHandoff';
import { useIsArticleBrowserEscape } from '../../hooks/useIsArticleBrowserEscape';
import { claimEscapeAttempt } from '../../utils/pwa/articleEscapeAttempt';
import { SITE_ORIGIN_APEX } from '../../utils/siteOrigin';

/**
 * Builds the article URL on the APEX origin — never the canonical www host.
 *
 * The www origin is INSIDE the installed PWA's scope, so opening a www URL from
 * here gets captured straight back into the app on Android and the client never
 * reaches the article. The apex is outside that scope, and it *serves* article
 * pages rather than redirecting them to www (see the `/resources/article/`
 * exclusion on the apex redirect in `vercel.json`) — which matters, because
 * Android applies link capture to server redirects too, so an apex link that
 * 301s into www would be handed back to the app exactly as a www link is.
 *
 * The query string is preserved so the `nt` engagement token still reaches the
 * website article page.
 */
function buildWebsiteArticleUrl(pathname: string, search: string, hash: string): string {
  return `${SITE_ORIGIN_APEX}${pathname}${search}${hash}`;
}

/**
 * Sends a client to the public website when they open an article link from the
 * installed PWA.
 *
 * Clients receive article links by email. On some devices (notably Android with
 * "open supported links" enabled) tapping that link launches the installed PWA
 * instead of the browser. The PWA is a portal-only app, so the client would
 * otherwise be bounced to the sign-in screen and never reach the article.
 *
 * When we detect that situation — standalone display mode on an article route —
 * we surface a focused interstitial that opens the article on the website. We
 * also fire a single best-effort `window.open` so capable browsers jump straight
 * there. That attempt is claimed through `claimEscapeAttempt`, which survives a
 * relaunch of the app: if the hand-off bounces back into the PWA the second
 * mount will not fire again, so the client sees one calm screen rather than the
 * browser and the app trading the link back and forth. From there the button
 * (or, if the device insists on capturing the link, the copied URL) opens the
 * article.
 *
 * In a normal browser tab this renders nothing, so the website is unaffected and
 * the article page renders as usual.
 */
export function ArticleBrowserRedirect() {
  const location = useLocation();
  const active = useIsArticleBrowserEscape();
  const websiteUrl = buildWebsiteArticleUrl(location.pathname, location.search, location.hash);

  useEffect(() => {
    if (!active) return;
    // Claiming records the attempt where a relaunch can still see it, so a
    // hand-off that bounces back into the app does not fire a second time.
    if (!claimEscapeAttempt(websiteUrl)) return;

    // Best-effort: capable browsers open the website immediately. With noopener
    // this returns null even on success, so we never rely on the result — the
    // interstitial button below is the guaranteed path.
    try {
      window.open(websiteUrl, '_blank', 'noopener,noreferrer');
    } catch {
      // Ignore — the user can still tap the button to open the article.
    }
  }, [active, websiteUrl]);

  return active ? <WebsiteHandoff key={websiteUrl} websiteUrl={websiteUrl} article /> : null;
}
