/**
 * Which addresses are pages of the public website, for the installed app: the app
 * is the client portal, and shows these with a way back to it (WebsiteInApp).
 *
 * A list of what they are, not of what they are not: an address nobody thought of
 * is shown as it is. The test holds the list against the router.
 */
const PAGES = new Set([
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
  '/our-funds',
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

/** Pages with pages of their own below them. */
const SECTIONS = ['/resources', '/legal', '/get-quote', '/solutions', '/calculators'];

export function isWebsiteRoute(pathname: string): boolean {
  const path = pathname.replace(/(?!^)\/+$/, '');
  return (
    PAGES.has(path) ||
    SECTIONS.some((section) => path === section || path.startsWith(`${section}/`))
  );
}
