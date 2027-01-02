/**
 * Which module of the admin a route belongs to.
 *
 * A super admin decides per colleague which modules they may open (Personnel, Module
 * access). The browser hides the others, and that stops nobody who sends the request by
 * hand. So the sign-in check asks the same question (`roleHere` in `auth-mw.ts`): without
 * one of the modules named here for the route they call, a colleague has no role there, and
 * opens only what is their own. A super admin needs none.
 *
 * HOW TO READ IT. An address stands for itself and for everything under it, and the
 * longest one that fits counts. An entry that starts with a method is that one route.
 * Where more than one module is named, any of them will do: their screens all use it.
 *
 * WHAT IS NOT HERE is answered to a super admin only, so a new router is closed until it
 * is entered. `every-route-module.contract.test.ts` says so, and names it.
 */
import {
  enabledActions,
  moduleActions,
  type AssignableModule,
  type StaffAction,
} from '../../../shared/personnel-permissions.ts';

/** The dashboard and the notes, which every admin has, and the frame around the modules. */
export const EVERY_ADMIN = 'every admin';

type Needs = typeof EVERY_ADMIN | readonly AssignableModule[];

const MARKETING = ['marketing'] as const;
const ROUTES: Record<string, Needs> = {
  '/admin': ['applications'],
  '/admin-audit': EVERY_ADMIN,
  '/admin/onboarding': ['clients'],
  '/admin/stats': EVERY_ADMIN,
  '/advice-engine': ['advice-engine'],
  '/ai-advisor': ['clients'],
  '/ai-intelligence': ['advice-engine'],
  '/ai-management': ['ai-management'],
  '/applications': ['applications'],
  '/auto-content': ['publications'],
  '/brand': ['resources'],
  '/calendar': ['calendar'],
  '/client-document-summaries': ['clients'],
  '/client-portal': ['clients'],
  '/client-totals-refresh': ['clients'],
  '/clients': ['clients'],
  'GET /clients/:id': ['clients', 'advice-engine'],
  '/communication': ['communication'],
  'GET /communication/clients': ['communication', 'clients', 'esign'],
  '/communication/groups': ['communication', 'clients'],
  'GET /communication/groups': ['communication', 'clients', 'esign'],
  'DELETE /communication/logs/:id': ['communication', 'clients'],
  'POST /communication/send': ['communication', 'clients', 'applications'],
  'POST /communication/upload': ['communication', 'clients'],
  '/compliance': ['compliance'],
  '/documents': ['clients'],
  '/esign': ['esign', 'clients'],
  // A finished Record of Advice is sent, and its signed copy fetched, from its own page.
  'GET /esign/envelopes/:envelopeId/download': ['esign', 'clients', 'advice-engine'],
  'POST /esign/envelopes/:envelopeId/invites': ['esign', 'clients', 'advice-engine'],
  'POST /esign/envelopes/upload': ['esign', 'clients', 'advice-engine'],
  '/estate-planning-fna': ['clients'],
  '/fna': ['clients'],
  '/fna-intake': ['clients'],
  '/form-packs': ['compliance'],
  '/form-requests': ['compliance'],
  '/form-templates': ['compliance', 'resources'],
  '/ina': ['clients'],
  '/integrations': ['product-management'],
  'GET /integrations/dashboard-stats': EVERY_ADMIN,
  'GET /integrations/policy-renewals': ['calendar'],
  '/integrations/policies': ['clients'],
  '/integrations/policy-documents': ['clients'],
  'GET /integrations/policy-documents/download': ['clients', 'product-management'],
  '/integrations/policy-extraction': ['product-management', 'clients'],
  'POST /integrations/portal-jobs': ['product-management', 'clients'],
  '/integrations/recalculate-totals': ['clients'],
  '/kv-cleanup': EVERY_ADMIN,
  '/linkedin': MARKETING,
  '/linktree': MARKETING,
  '/medical-fna': ['clients'],
  '/net-worth-snapshots': ['clients'],
  '/newsletter': ['publications', 'newsletter'],
  '/newsletter-studio': ['newsletter'],
  '/notes': EVERY_ADMIN,
  'GET /notes/client/:clientId': ['clients'],
  '/personnel': ['personnel'],
  'GET /personnel/list': ['personnel', 'compliance', 'advice-engine'],
  'GET /personnel/permissions/me': EVERY_ADMIN,
  '/policy-document-intake': ['clients'],
  '/prefill': ['clients'],
  '/product-management': ['product-management'],
  '/profile': ['clients'],
  // Every module that lets somebody pick a client. What it says of them depends on the
  // caller's modules (`client-directory-fields.ts`).
  'GET /profile/all-users': EVERY_ADMIN,
  '/publications': ['publications'],
  'POST /publications/upload-image': ['publications', 'compliance'],
  '/publications-ai': ['publications'],
  'POST /publications-ai/generate': ['publications', 'compliance'],
  '/quality-issues': ['issues'],
  '/reporting': ['reporting'],
  'POST /reporting/client-overview-pdf': ['reporting', 'clients'],
  '/resources': ['compliance', 'resources'],
  '/retirement-fna': ['clients'],
  'GET /retirement-fna/client/:clientId/auto-populate': ['clients', 'resources'],
  '/risk-planning-fna': ['clients'],
  '/security': ['clients', 'personnel'],
  '/social-artwork': MARKETING,
  '/social-assets': MARKETING,
  '/social-library': MARKETING,
  '/social-marketing': MARKETING,
  '/social-media-ai': MARKETING,
  '/social-partners': MARKETING,
  '/submissions': ['submissions'],
  '/task-checklists': ['tasks'],
  '/task-comments': ['tasks'],
  '/tasks': ['tasks'],
  '/tasks-digest': ['tasks'],
  '/tax-agent': ['clients'],
  '/tax-planning-fna': ['clients'],
  'POST /tax-planning-fna/client/:clientId/auto-populate': ['clients', 'resources'],
  '/todo': ['tasks'],
  '/transcription': EVERY_ADMIN,
  '/vasco': ['ai-management'],
  '/will-chat': ['clients'],
};

/** The functions beside the main one, by their own name. Nothing else of theirs is for staff. */
const SMALL_FUNCTIONS: Record<string, Needs> = {
  '/advice-records': ['advice-engine'],
  '/funds': ['product-management'],
  '/notifications': ['clients'],
  '/operating-manual': ['tasks'],
  '/reports': ['clients'],
  '/wills': ['ai-management'],
};

/**
 * What a colleague must be allowed to do in the module, beyond opening it.
 *
 * `open`: nothing more. `change`: anything but export, so that somebody with view-only
 * access changes nothing.
 */
export type Needed = StaffAction | 'open' | 'change';

/**
 * Where the method does not say it. Without an entry a GET needs `open`, a DELETE `delete`
 * and every other method `change`. A module that has no such action goes by `change`.
 */
const ACTIONS: Record<string, Needed> = {
  // They read, or work something out. What they are asked with does not fit in an address.
  'POST /brand/guidelines/pdf': 'open',
  'POST /communication/groups/preview': 'open',
  'POST /quality-issues/events/search': 'open',
  'POST /reporting/client-overview-pdf': 'open',
  'POST /reports/policy-summary/:clientId': 'open',
  'POST /tax-planning-fna/client/:clientId/auto-populate': 'open',

  // They take a part out of something, or put a setting back: a change like any other.
  'DELETE /esign/branding': 'change',
  'DELETE /esign/envelopes/:envelopeId/documents/:documentId': 'change',
  'DELETE /esign/envelopes/:envelopeId/fields/:fieldId': 'change',
  'DELETE /esign/envelopes/:envelopeId/manifest': 'change',
  'DELETE /profile/avatar/:userId': 'change',
  'DELETE /publications/articles/:articleId/tags/:tagId': 'change',
  'DELETE /todo/attachments/:taskId/:fileId': 'change',

  'POST /admin/applications/:applicationId/approve': 'approve',
  'POST /admin/applications/:applicationId/decline': 'approve',
  'POST /clients/:id/close': 'delete',
  'POST /clients/retention/purge': 'delete',
  'POST /communication/campaigns': 'send',
  'POST /communication/campaigns/:id/cancel': 'send',
  'POST /communication/campaigns/:id/send': 'send',
  'POST /communication/send': 'send',
  'POST /communication/upload': 'send',
  'POST /esign/campaigns': 'send',
  'POST /esign/envelopes/:envelopeId/invites': 'send',
  'POST /esign/envelopes/:envelopeId/recall': 'send',
  'POST /esign/envelopes/:envelopeId/remind': 'send',
  'POST /esign/maintenance/bulk-remind': 'send',
  'POST /esign/maintenance/bulk-void': 'send',
  'POST /esign/maintenance/recovery-sweep': 'delete',
  'POST /esign/maintenance/retention-sweep': 'delete',
  'POST /esign/packet-runs': 'send',
  'POST /esign/packets': 'send',
  'DELETE /esign/packets/:id': 'send',
  // How long envelopes are kept: a short time deletes them.
  'PUT /esign/retention': 'delete',
  // They tell another system what happens to every envelope.
  '/esign/webhooks': 'send',
  '/linkedin/share': 'publish',
  'DELETE /newsletter-studio/campaigns/:id/publish': 'send',
  'POST /publications/articles/:id/publish': 'publish',
  'POST /publications/articles/:id/reshare': 'publish',
  'POST /publications/articles/:id/retry-undelivered': 'publish',
  'POST /publications/articles/:id/schedule': 'publish',
  'POST /publications/articles/:id/unpublish': 'publish',
  'POST /publications/articles/bulk-delete': 'delete',
};

const MAIN = '/make-server-91ed8379';

const parts = (address: string) => address.split('/').filter(Boolean);

const FUNCTIONS = [
  ...['make-server-91ed8379', 'advice-records', 'agent-hub', 'calculators', 'funds'],
  ...['notifications', 'operating-manual', 'reports', 'wills'],
];

/** Every request names its function first. Only a test asks a router by itself. */
export const namesAFunction = (address: string) => FUNCTIONS.includes(parts(address)[0]);

/** Reads a table by the whole address of a route: the longest entry that fits, and one
 * route before everything under the same address. */
function lookUp<T>(table: Record<string, T>) {
  const entries = Object.entries(table)
    .map(([entry, value]) => {
      const [address, method] = entry.split(' ').reverse();
      const small = `/${parts(address)[0]}` in SMALL_FUNCTIONS;
      return { method, address: parts(small ? address : MAIN + address), value };
    })
    .sort((a, b) => b.address.length - a.address.length || (b.method ? 1 : 0) - (a.method ? 1 : 0));
  return (method: string, address: string): T | undefined => {
    const asked = parts(address);
    const verb = method === 'HEAD' ? 'GET' : method;
    return entries.find(
      (entry) =>
        (entry.method
          ? entry.method === verb && entry.address.length === asked.length
          : entry.address.length <= asked.length) &&
        entry.address.every((part, at) => part.startsWith(':') || part === asked[at]),
    )?.value;
  };
}

/** What a colleague needs for this route, by its whole address. Nothing: a super admin. */
export const modulesFor = lookUp<Needs>({ ...ROUTES, ...SMALL_FUNCTIONS });

const named = lookUp(ACTIONS);

/** What they must be allowed to do in the module for this request. */
export function actionFor(method: string, address: string): Needed {
  const byMethod = { GET: 'open', HEAD: 'open', DELETE: 'delete' } as const;
  return named(method, address) ?? byMethod[method as keyof typeof byMethod] ?? 'change';
}

/** What reaches a client or the public. */
const OUTWARD: readonly Needed[] = ['send', 'publish', 'approve'];

/**
 * Whether a colleague may do it, going by the modules of the route that they have.
 *
 * Any of them will do, by its own list of actions. One that does not know the action goes by
 * `change`: who works in Clients sends an envelope from a client's page without E-Sign. But
 * who has E-Sign and was not given `send` there does not send from that page either.
 */
export function allows(
  modules: readonly AssignableModule[],
  granted: Record<string, { access: boolean; capabilities?: string[] }>,
  needed: Needed,
): boolean {
  if (needed === 'open') return true;
  const knows = (module: AssignableModule) =>
    (moduleActions[module] as readonly string[]).includes(needed);
  const deciding = OUTWARD.includes(needed) ? modules.filter(knows) : [];
  return (deciding.length > 0 ? deciding : modules).some((module) => {
    const given: readonly string[] = enabledActions(module, granted[module]);
    return knows(module) ? given.includes(needed) : given.some((action) => action !== 'export');
  });
}
