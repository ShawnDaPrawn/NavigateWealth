/**
 * The client portal's navigation (design: `Main`, `HomePhone`). Five places on
 * a desktop's top bar; on a phone, the bottom bar puts Vasco in the middle and
 * Messages moves to the top bar. Every route the old eight-tab bar reached is
 * still reached: signatures and history sit under Documents, security and the
 * budget under Profile.
 *
 * Guidelines refs: §8.7 (navigation fits the device, same routes on both)
 */

/** The <html> class that turns the Navigator theme on in the portal; see admin-navigator.css. */
export const PORTAL_THEME_CLASS = 'nw-portal-theme';

export type PortalPlace = 'home' | 'policies' | 'documents' | 'messages' | 'profile' | 'vasco';

export interface PortalNavItem {
  place: PortalPlace;
  label: string;
  path: string;
}

export const DESKTOP_NAV: readonly PortalNavItem[] = [
  { place: 'home', label: 'Home', path: '/dashboard' },
  { place: 'policies', label: 'Policies', path: '/products-services-dashboard' },
  { place: 'documents', label: 'Documents', path: '/transactions-documents' },
  { place: 'messages', label: 'Messages', path: '/communication' },
  { place: 'profile', label: 'Profile', path: '/profile' },
];

export const PHONE_NAV: readonly PortalNavItem[] = [
  { place: 'home', label: 'Home', path: '/dashboard' },
  { place: 'policies', label: 'Policies', path: '/products-services-dashboard' },
  { place: 'vasco', label: 'Vasco', path: '/ai-advisor' },
  { place: 'documents', label: 'Documents', path: '/transactions-documents' },
  { place: 'profile', label: 'Profile', path: '/profile' },
];

/** Routes whose own sticky footer would sit under the phone's bottom bar. */
const NO_TAB_BAR = ['/dashboard/estate-planning/will'];

function under(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** Which of the portal's places a route belongs to, if any. */
export function placeFor(pathname: string): PortalPlace | null {
  if (pathname === '/dashboard' || pathname === '/dashboard/') return 'home';
  if (
    under(pathname, '/products-services-dashboard') ||
    under(pathname, '/products-services') ||
    under(pathname, '/dashboard')
  ) {
    return 'policies';
  }
  if (
    under(pathname, '/transactions-documents') ||
    under(pathname, '/e-signatures') ||
    under(pathname, '/history')
  ) {
    return 'documents';
  }
  if (under(pathname, '/communication')) return 'messages';
  if (under(pathname, '/profile') || under(pathname, '/security')) return 'profile';
  if (under(pathname, '/ai-advisor')) return 'vasco';
  return null;
}

export function showsTabBar(pathname: string): boolean {
  return !NO_TAB_BAR.some((p) => under(pathname, p));
}

/** "TM" from Thandi Mokoena; the first letter of the email without a name. */
export function initialsOf(user: {
  firstName?: string;
  lastName?: string;
  email?: string;
}): string {
  const first = user.firstName?.trim()?.[0] ?? '';
  const last = user.lastName?.trim()?.[0] ?? '';
  const both = `${first}${last}`.toUpperCase();
  if (both) return both;
  return user.email?.trim()?.[0]?.toUpperCase() || 'NW';
}

/** The count shown beside Messages: none at 0, "99+" past 99. */
export function unreadLabel(count: number): string | null {
  if (count <= 0) return null;
  return count > 99 ? '99+' : String(count);
}
