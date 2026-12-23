import { isNativeApp } from '../platform/nativeApp';
import { isArticleRoute } from './articleRoute';

// Public marketing routes. When the app runs as an installed PWA we want it to
// keep the portal separate and offer a browser handoff for captured links.
// This is an explicit allowlist so that any
// unknown or portal route is never redirected by accident — the safe failure
// mode is "show the page", not "wrongly redirect a portal page".
const MARKETING_EXACT = new Set([
  '/',
  '/about',
  '/team',
  '/services',
  '/contact',
  '/schedule-consultation',
  '/contact/consultation',
  '/sitemap',
  '/design-system',
  '/ask-vasco',
  '/why-us',
  '/careers',
  '/press',
  '/links',
  '/og-preview',
  '/risk-management',
  '/retirement-planning',
  '/investment-management',
  '/employee-benefits',
  '/tax-planning',
  '/financial-planning',
  '/estate-planning',
  '/medical-aid',
]);

const MARKETING_PREFIXES = ['/resources', '/legal', '/get-quote', '/solutions'];

export function isMarketingRoute(pathname: string): boolean {
  // Article links are shared directly with clients and must open on the public
  // website, so they are handled by ArticleBrowserRedirect rather than bounced
  // into the portal here — even though they live under the /resources prefix.
  if (isArticleRoute(pathname)) return false;
  if (MARKETING_EXACT.has(pathname)) return true;
  return MARKETING_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function needsWebsiteHandoff(pathname: string) {
  return pathname !== '/' && isMarketingRoute(pathname) && !isNativeApp();
}
