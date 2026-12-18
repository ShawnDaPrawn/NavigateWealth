/**
 * The client portal's frame (design: `Main` on a desktop, `HomePhone` on a
 * phone). A white top bar with five places, Ask Vasco and the client's
 * initials; on a phone, a slim top bar with Messages and the initials, and a
 * bottom bar with Vasco in the middle. The page sits on paper, and the footer
 * keeps the firm's licence line and legal documents.
 *
 * Guidelines refs: §8.7 (two layouts, same routes), §8.8 (safe areas, dvh,
 * 44px targets)
 */
import { useEffect, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { Compass, FileText, Home, Mail, ShieldCheck, User } from 'lucide-react';
import { BRAND_ICON, BRAND_LOGO, BRAND_LOGO_ALT } from '@/shared/brand/brandLogo';
import { useCommunications } from '../../client/communication/hooks/useCommunications';
import { deriveInboxStats } from '../../client/communication/utils';
import { DashboardFooter } from '../../layout/DashboardFooter';
import { AskVascoBar } from '../vasco/AskVascoBar';
import { PortalAccountMenu } from './PortalAccountMenu';
import {
  DESKTOP_NAV,
  PHONE_NAV,
  PORTAL_THEME_CLASS,
  placeFor,
  showsTabBar,
  unreadLabel,
  type PortalPlace,
} from './portalNav';

const PHONE_ICON: Record<PortalPlace, typeof Home> = {
  home: Home,
  policies: ShieldCheck,
  vasco: Compass,
  documents: FileText,
  messages: Mail,
  profile: User,
};

/** Room for the phone's bottom bar under the last thing on the page. */
const CLEAR_TAB_BAR = 'pb-[calc(72px+env(safe-area-inset-bottom))] lg:pb-0';

function useUnread(): number {
  const { data: communications = [] } = useCommunications();
  return deriveInboxStats(communications).unread;
}

function DesktopBar({ here, unread }: { here: PortalPlace | null; unread: number }) {
  const count = unreadLabel(unread);
  return (
    <header className="hidden border-b border-[#e2ddd3] bg-white lg:block">
      <div className="mx-auto flex min-h-16 max-w-[1264px] items-center gap-8 px-8">
        <Link to="/dashboard" className="inline-flex shrink-0 items-center">
          <img
            src={BRAND_LOGO.svg.light}
            alt={BRAND_LOGO_ALT}
            width={Math.round(22 * BRAND_LOGO.aspect)}
            height={22}
            className="h-[22px] w-auto"
          />
        </Link>
        <nav aria-label="Portal" className="flex flex-auto gap-7 self-stretch overflow-x-auto">
          {DESKTOP_NAV.map((item) => {
            const on = here === item.place;
            return (
              <Link
                key={item.place}
                to={item.path}
                aria-current={on ? 'page' : undefined}
                className={`inline-flex min-h-[62px] items-center gap-2 border-y-2 border-t-transparent text-[14px] whitespace-nowrap ${
                  on
                    ? 'border-b-[#6d28d9] font-semibold text-[#0d1626]'
                    : 'border-b-transparent font-medium text-[#3d4556] hover:text-[#0d1626]'
                }`}
              >
                {item.label}
                {item.place === 'messages' && count && (
                  <span
                    aria-label={`${count} unread`}
                    className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-[#fde68a] bg-[#fffbeb] px-1.5 text-[12px] font-semibold text-[#92400e]"
                  >
                    {count}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
        <div className="flex items-center gap-3">
          {/* Mounted at every width, so "/" opens Vasco on a keyboard; the
              field itself shows only here, and a phone has the middle tab. */}
          <AskVascoBar />
          <PortalAccountMenu />
        </div>
      </div>
    </header>
  );
}

function PhoneTopBar({ unread }: { unread: number }) {
  const count = unreadLabel(unread);
  return (
    <header className="sticky top-0 z-40 border-b border-[#e2ddd3] bg-white pt-[env(safe-area-inset-top)] lg:hidden">
      <div className="flex min-h-14 items-center justify-between gap-3 px-4">
        <Link to="/dashboard" aria-label="Home" className="inline-flex size-[44px] items-center">
          <img src={BRAND_ICON.svg.light} alt="" width={25} height={28} className="h-7 w-auto" />
        </Link>
        <div className="flex items-center gap-1">
          <Link
            to="/communication"
            aria-label={count ? `Messages, ${count} unread` : 'Messages'}
            className="relative inline-flex size-[44px] items-center justify-center rounded text-[#0d1626] hover:bg-[#f6f4ef]"
          >
            <Mail aria-hidden="true" className="h-5 w-5" />
            {count && (
              <span
                aria-hidden="true"
                className="absolute top-[9px] right-[9px] box-content size-2 rounded-full border-2 border-white bg-[#b45309]"
              />
            )}
          </Link>
          <PortalAccountMenu />
        </div>
      </div>
    </header>
  );
}

function PhoneTabBar({ here }: { here: PortalPlace | null }) {
  return (
    <nav
      aria-label="Portal"
      className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[#e2ddd3] bg-white px-1 pt-1.5 pb-[max(10px,env(safe-area-inset-bottom))] lg:hidden"
    >
      {PHONE_NAV.map((item) => {
        const on = here === item.place;
        const Icon = PHONE_ICON[item.place];
        return (
          <Link
            key={item.place}
            to={item.path}
            aria-current={on ? 'page' : undefined}
            className={`flex min-h-12 flex-col items-center justify-center gap-[3px] text-[11px] leading-[14px] ${
              on ? 'font-semibold text-[#6d28d9]' : 'font-medium text-[#5e6676]'
            }`}
          >
            {item.place === 'vasco' ? (
              // A 20px slot like the other icons, so every label sits on one
              // line; the orb rises out of it.
              <span aria-hidden="true" className="flex h-5 w-5 items-end justify-center">
                <span
                  className={`box-content inline-flex size-11 shrink-0 items-center justify-center rounded-full border-[3px] border-white ${
                    on ? 'bg-[#6d28d9] text-white' : 'bg-[#0d1626] text-[#e3d9c3]'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                </span>
              </span>
            ) : (
              <Icon aria-hidden="true" className="h-5 w-5" />
            )}
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function PortalShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const unread = useUnread();
  const here = placeFor(pathname);
  const tabBar = showsTabBar(pathname);

  // The design's faces (Inter and Newsreader). Loaded with the portal, so the
  // public site's first page carries none of them.
  useEffect(() => {
    import('../../../site/styles/fonts.css').catch(() => undefined);
  }, []);

  // The Navigator theme the admin wears (admin-navigator.css) re-colours the
  // shared components and Tailwind's neutrals, so the profile's forms, the
  // will builder and every other inner screen match the design without each
  // being restyled. On <html>, so dialogs and menus are themed too; it comes
  // off when the portal unmounts, so the public site never carries it.
  // Loaded with the portal, like the fonts: MainLayout is in the entry chunk,
  // and the public site needs none of it.
  useEffect(() => {
    import('../../../styles/admin-navigator.css').catch(() => undefined);
    const root = document.documentElement;
    root.classList.add(PORTAL_THEME_CLASS);
    return () => root.classList.remove(PORTAL_THEME_CLASS);
  }, []);

  return (
    <div className="nw-portal flex min-h-[100dvh] flex-col bg-[#f6f4ef] text-[#3d4556]">
      <DesktopBar here={here} unread={unread} />
      <PhoneTopBar unread={unread} />
      <main id="main-content" className="flex-1">
        {children}
      </main>
      <div className={tabBar ? CLEAR_TAB_BAR : ''}>
        <DashboardFooter />
      </div>
      {tabBar && <PhoneTabBar here={here} />}
    </div>
  );
}
