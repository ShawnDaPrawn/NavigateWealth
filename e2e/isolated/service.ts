import { APP, FUNCTIONS, SDK } from './origins';

export const API = '/functions/v1/make-server-91ed8379';

function seed() {
  return {
    cedar: { id: 'client-cedar', email: 'cedar@example.invalid', role: 'client' },
    maple: { id: 'client-maple', email: 'maple@example.invalid', role: 'client' },
    adviser: { id: 'staff-adviser', email: 'adviser@example.invalid', role: 'adviser' },
    admin: { id: 'staff-admin', email: 'admin@example.invalid', role: 'admin' },
  } as const;
}

export type Identity = keyof ReturnType<typeof seed>;
type Delivery = 'mail' | 'document' | 'provider' | 'ai';
type Call = { url: URL; origin: string | undefined; method: string; body?: unknown };
export type Reply = { status: number; json?: object };

// Store only the intent. No addresses, documents, prompts, keys or tokens go
// into the recording. The service has no transport for outbound requests.
function delivery(path: string): Delivery | undefined {
  if (path === '/auth/password-reset') return 'mail';
  if (/^\/esign\/envelopes\/[^/]+\/invites$/.test(path)) return 'document';
  if (path === '/integrations/portal-jobs') return 'provider';
  if (path === '/ai-intelligence/chat') return 'ai';
}

export class LocalService {
  readonly people = seed();
  readonly deliveries: Delivery[] = [];
  readonly blockedWrites: string[] = [];
  readonly sessions = new Map<string, Identity>();

  handle({ url, origin, method, body }: Call): Reply {
    // The browser can request a virtual Supabase URL. Only the local app may
    // call it and no URL supplied by a request is ever fetched.
    if (origin !== APP || ![FUNCTIONS, SDK].includes(url.origin)) return { status: 403 };
    if (method === 'OPTIONS') return { status: 204 };
    if (!url.pathname.startsWith(API + '/')) return { status: 404 };
    const path = url.pathname.slice(API.length);
    const kind = delivery(path);
    if (method !== 'POST' || !kind) return { status: 404 };
    if (kind === 'mail') {
      if (
        !body ||
        typeof body !== 'object' ||
        !('email' in body) ||
        !Object.values(this.people).some((person) => person.email === body.email)
      ) {
        return { status: 400 };
      }
    }
    this.deliveries.push(kind);
    return { status: 200, json: { success: true } };
  }
}
