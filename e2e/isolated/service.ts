import { LocalAuth } from './auth';
import { APP, FUNCTIONS, SDK } from './origins';

export const API = '/functions/v1/make-server-91ed8379';

type Delivery = 'mail' | 'document' | 'provider' | 'ai';
export type Call = {
  url: URL;
  origin: string | undefined;
  method: string;
  body?: unknown;
  authorization?: string;
};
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
  diagnostics = 0;
  readonly auth = new LocalAuth();
  readonly people = this.auth.people;
  readonly deliveries: Delivery[] = [];
  readonly blockedWrites: string[] = [];
  readonly sessions = this.auth.sessions;

  handle(call: Call): Reply {
    const { url, origin, method, body } = call;
    // The browser can request a virtual Supabase URL. Only the local app may
    // call it and no URL supplied by a request is ever fetched.
    if (origin !== APP || ![FUNCTIONS, SDK].includes(url.origin)) return { status: 403 };
    if (method === 'OPTIONS') return { status: 204 };
    const edge = url.pathname.startsWith(API + '/');
    if (!edge && !url.pathname.startsWith('/auth/v1/')) return { status: 404 };
    const path = edge ? url.pathname.slice(API.length) : url.pathname;
    if (
      method === 'POST' &&
      ['/quality-issues/runtime-client', '/quality-issues/runtime-client/public'].includes(path)
    ) {
      this.diagnostics++;
      return { status: 200, json: { success: true } };
    }
    const reply = this.auth.handle(path, call);
    if (reply) return reply;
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
