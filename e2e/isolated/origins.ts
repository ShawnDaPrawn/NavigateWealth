// These are addresses for Playwright's in-process router. No server listens on
// either port. Some clients use VITE_SUPABASE_URL, others build a project URL.
export const APP = 'http://127.0.0.1:4183';
export const SDK = 'http://127.0.0.1:4184';
export const PROJECT = 'nw-isolated-browser-tests';
export const FUNCTIONS = 'https://' + PROJECT + '.supabase.co';

export function assertLocal(baseURL: string | undefined) {
  if (baseURL !== APP) throw new Error('The isolated suite accepts only its fixed loopback origin');
}
