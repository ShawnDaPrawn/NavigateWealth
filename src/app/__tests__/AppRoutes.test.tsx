import type { ReactNode } from 'react';
import { MemoryRouter, useLocation, useNavigationType, useParams } from 'react-router';
import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../AppRoutes';

// Render the real route tree. Expose each wrapper so a page accidentally moved
// out of a guard, layout or error boundary fails even when the URL still works.
type Children = { children: ReactNode };
function wrapper(label: string) {
  return ({ children }: Children) => <div data-layer={label}>{children}</div>;
}
vi.mock('@/components/auth/RouteGuards', () => ({
  FlexibleRoute: wrapper('flexible'),
  DashboardRoute: wrapper('dashboard'),
  AdminRoute: wrapper('admin'),
  ProtectedRoute: wrapper('protected'),
  PublicRoute: wrapper('public'),
  ApplicationRoute: wrapper('application'),
  OnboardingRoute: wrapper('onboarding'),
  PendingRoute: wrapper('pending'),
  DeclinedRoute: wrapper('declined'),
}));
vi.mock('@/components/portal/FirstLoginTermsGate', () => ({
  FirstLoginTermsGate: wrapper('terms'),
}));
vi.mock('@/components/portal/ApplicationStatusGuard', () => ({
  ApplicationStatusGuard: ({
    requireApproved,
    children,
  }: Children & { requireApproved: boolean }) => (
    <div data-layer={requireApproved ? 'approved' : 'any'}>{children}</div>
  ),
}));
vi.mock('@/components/layout/MainLayout', () => ({
  MainLayout: ({
    children,
    forcePublicLayout,
    bareInInstalledApp,
    showNavAndFooter,
  }: Children & {
    forcePublicLayout?: boolean;
    bareInInstalledApp?: boolean;
    showNavAndFooter?: boolean;
  }) => {
    const layout = forcePublicLayout ? 'site' : 'layout';
    const nav = showNavAndFooter === undefined ? '' : showNavAndFooter ? ' nav' : ' minimal';
    return <div data-layer={layout + nav + (bareInInstalledApp ? ' bare' : '')}>{children}</div>;
  },
}));
vi.mock('@/components/shared/ErrorBoundary', () => ({
  ErrorBoundary: ({ fallbackTitle, children }: Children & { fallbackTitle: string }) => (
    <div data-layer={fallbackTitle}>{children}</div>
  ),
}));
vi.mock('@/components/ui/brand-loader', () => ({
  BrandPageLoader: () => <div role="status">Loading page</div>,
}));
const display = vi.hoisted(() => ({ standalone: false, design: 'navigator' }));
vi.mock('@/utils/pwa/displayMode', () => ({ isStandaloneDisplay: () => display.standalone }));
vi.mock('@/site/design', () => ({
  get SITE_DESIGN() {
    return display.design;
  },
}));

type Destination = [path: string, page: string, layers: string, params?: Record<string, string>];
const site = 'flexible site';
const dashboard = 'dashboard layout';
// Use distinct modules to exercise the initial Suspense fallback even when shuffled.
const authRoutes = [
  ['/login', 'Login', 'flexible site nav', 'navigator', 'bg-[#f6f4ef]'],
  ['/signup', 'Signup', 'public layout nav', 'legacy', 'from-purple-50'],
  ['/forgot-password', 'ForgotPassword', 'public layout nav', 'browser', ''],
] as const;
const routes: Destination[] = [
  ['/', 'Home', site],
  ['/services', 'Services', site],
  ['/about', 'About', site],
  ['/team', 'Team', site],
  ['/contact', 'Contact', site],
  ['/schedule-consultation', 'ScheduleConsultation', site],
  ['/contact/consultation', 'ScheduleConsultation', site],
  ['/resources', 'Resources', site],
  ['/resources/article/retirement', 'ArticleDetail', site, { slug: 'retirement' }],
  ['/resources/newsletter/june', 'NewsletterDetail', site, { slug: 'june' }],
  ['/design-system', 'DesignSystem', site],
  ['/ask-vasco', 'AskVasco', site],
  ['/our-funds', 'NavigatorFunds', site],
  ['/calculators', 'NavigatorCalculators', site],
  ['/calculators/budget', 'NavigatorCalculator', site, { id: 'budget' }],
  ['/legal', 'Legal', site],
  ['/legal/privacy', 'LegalDocument', site, { slug: 'privacy' }],
  ['/sitemap', 'Sitemap', site],
  ['/get-quote', 'GetQuote', site],
  ['/get-quote/medical-aid/contact', 'QuoteServiceContact', site, { service: 'medical-aid' }],
  ['/get-quote/estate-planning/will', 'VisitorWill', site],
  ['/get-quote/tax-planning', 'ProductQuote', site, { service: 'tax-planning' }],
  ['/risk-management', 'RiskManagement', site],
  ['/retirement-planning', 'RetirementPlanning', site],
  ['/investment-management', 'InvestmentManagement', site],
  ['/employee-benefits', 'EmployeeBenefits', site],
  ['/tax-planning', 'TaxPlanning', site],
  ['/financial-planning', 'FinancialPlanning', site],
  ['/estate-planning', 'EstatePlanning', site],
  ['/medical-aid', 'MedicalAid', site],
  ['/solutions/individuals', 'ForIndividuals', site],
  ['/solutions/businesses', 'ForBusinesses', site],
  ['/solutions/advisers', 'ForAdvisers', site],
  ['/why-us', 'WhyUs', site],
  ['/careers', 'Careers', site],
  ['/press', 'Press', site],
  ['/missing/path', 'NotFound', site + ' bare', { '*': 'missing/path' }],

  ['/reset-password', 'ResetPassword', 'flexible layout minimal'],
  ['/verify-email', 'VerifyEmail', 'public layout minimal'],
  ['/auth/callback', 'AuthCallback', 'flexible layout minimal'],
  ['/verification-success', 'VerificationSuccess', 'flexible layout minimal'],
  ['/account-type', 'AccountTypeSelection', 'onboarding layout'],
  ['/onboarding/choose-account', 'AccountTypeSelection', 'onboarding layout'],
  ['/get-started', 'GetStarted', 'protected layout'],
  ['/application', 'Application', 'application layout'],
  ['/application/personal-client', 'Application', 'application layout'],
  ['/dashboard/pending', 'PendingDashboard', 'pending layout'],
  ['/application/declined', 'DeclinedApplication', 'declined layout'],

  ['/dashboard', 'HomeDashboard', dashboard + ' terms approved'],
  ['/products-services-dashboard', 'ProductsServicesDashboard', dashboard],
  ['/dashboard/risk-management', 'RiskManagementDashboard', dashboard],
  ['/dashboard/medical-aid', 'MedicalAidDashboard', dashboard],
  ['/dashboard/retirement-planning', 'RetirementPlanningDashboard', dashboard],
  ['/dashboard/investment-management', 'InvestmentManagementDashboard', dashboard],
  ['/dashboard/employee-benefits', 'EmployeeBenefitsDashboard', dashboard],
  ['/dashboard/tax-planning', 'TaxPlanningDashboard', dashboard],
  ['/dashboard/estate-planning', 'EstatePlanningDashboard', dashboard],
  ['/dashboard/estate-planning/will', 'WillBuilder', dashboard],
  ['/ai-advisor', 'AIAdvisor', dashboard],
  ['/history', 'History', dashboard],
  ['/products-services', 'ProductsServices', dashboard],
  ['/communication', 'Communication', dashboard],
  ['/e-signatures', 'ClientEsignHistory', dashboard],
  ['/transactions-documents', 'TransactionsDocuments', dashboard],
  ['/profile', 'Profile', dashboard],
  ['/security', 'SecuritySettings', dashboard],
  ['/my-adviser', 'MyAdviser', dashboard],
  ['/admin', 'AdminDashboard', 'admin'],
  ['/admin/legal-pdf-qa', 'LegalPdfQa', 'admin'],

  ['/requests/req%201', 'RequestCompletion', 'flexible Request Error', { id: 'req 1' }],
  ['/newsletter/confirm', 'NewsletterConfirm', 'flexible Newsletter Confirmation Error'],
  ['/newsletter/unsubscribe', 'NewsletterUnsubscribe', 'flexible Newsletter Unsubscribe Error'],
  ['/newsletter/click', 'NewsletterClickThrough', 'flexible Newsletter Link Error'],
  ['/sign?token=sample', 'SignerLanding', 'flexible Document Signing Error'],
  ['/verify', 'VerifyDocument', 'flexible Document Verification Error'],
  ['/verify-document', 'VerifyDocument', 'flexible Document Verification Error'],
  ['/og-preview', 'OGImageGenerator', ''],
  ['/links', 'Linktree', ''],
  ['/auth/linkedin/callback', 'LinkedInCallback', ''],
  ['/robots.txt', 'RobotsTxt', ''],
];

// Stub each page at its module boundary. React.lazy still has to resolve the correct
// module and choose the right export for each matched route.
const folders: Record<string, string> = {
  NavigatorCalculator: 'site/pages',
  NavigatorFunds: 'site/pages',
  NavigatorCalculators: 'site/pages',
  VisitorWill: 'components/portal/will-builder',
  WillBuilder: 'components/portal/will-builder',
  Communication: 'components/client/communication',
  ClientEsignHistory: 'components/client/e-sign',
  SignerLanding: 'components/esign-signer',
};
const named = new Set(['NotFound', 'RiskManagement', 'AdminDashboard']);
for (const name of new Set([...routes, ...authRoutes].map(([, name]) => name))) {
  const page = name + 'Page';
  const folder = folders[name] ?? 'components/pages';
  vi.doMock('@/' + folder + '/' + page, () => {
    function Page() {
      const { pathname, search, hash } = useLocation();
      return (
        <main
          data-url={pathname + search + hash}
          data-action={useNavigationType()}
          data-params={JSON.stringify(useParams())}
        >
          {name}
        </main>
      );
    }
    return { [named.has(name) ? page : 'default']: Page };
  });
}

beforeEach(() => {
  display.standalone = false;
  display.design = 'navigator';
});

function visit(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

async function destination() {
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  return screen.findByRole('main');
}

function layers() {
  return Array.from(document.querySelectorAll('[data-layer]'), (el) =>
    el.getAttribute('data-layer'),
  ).join(' ');
}

it.each(authRoutes)(
  'shows the right loading screen before opening %s',
  async (path, page, expected, mode, background) => {
    display.standalone = mode !== 'browser';
    if (display.standalone) display.design = mode;
    const { container } = visit(path);
    expect(screen.queryByRole('main')).toBeNull();
    if (display.standalone) {
      expect(screen.queryByRole('status')).toBeNull();
      const splash = container.firstElementChild;
      expect(splash?.getAttribute('aria-hidden')).toBe('true');
      expect(splash?.classList.contains(background)).toBe(true);
    } else {
      expect(screen.getByRole('status').textContent).toBe('Loading page');
    }
    const target = await destination();
    expect(target.textContent).toBe(page);
    expect(target.dataset.url).toBe(path);
    expect(layers()).toBe(expected);
    expect(screen.queryByRole('status')).toBeNull();
  },
);

it.each(routes)(
  'opens %s on %s with the intended layout and access gates',
  async (path, page, expected, params = {}) => {
    visit(path);
    const target = await destination();
    expect(target.textContent).toBe(page);
    expect(target.dataset.url).toBe(path);
    expect(JSON.parse(target.dataset.params!)).toEqual(params);
    expect(layers()).toBe(expected);
  },
);

it.each([
  ['/preview_page.html', '/', 'Home', site],
  ['/admin/issues', '/admin?module=issues', 'AdminDashboard', 'admin'],
  [
    '/admin/esign?envelope=sample#details',
    '/admin?envelope=sample&module=esign#details',
    'AdminDashboard',
    'admin',
  ],
  ['/admin/tasks?module=calendar', '/admin?module=tasks', 'AdminDashboard', 'admin'],
])('replaces the legacy link %s with %s', async (from, to, page, expected) => {
  visit(from);
  const target = await destination();
  expect(target.dataset.action).toBe('REPLACE');
  expect(target.dataset.url).toBe(to);
  expect(target.textContent).toBe(page);
  expect(layers()).toBe(expected);
});
