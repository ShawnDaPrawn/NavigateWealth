import type { Page } from '@playwright/test';
import { APP, FUNCTIONS, SDK } from './origins';
import { API, type Reply } from './service';

// Answer just this endpoint. Unknown writes still go to the fixture's deny-by-default router.
export async function interceptPost(
  page: Page,
  path: string,
  respond: (body: Record<string, unknown>) => Reply,
  origin: typeof FUNCTIONS | typeof SDK = FUNCTIONS,
) {
  await page.route(origin + API + path, async (route) => {
    const request = route.request();
    const headers = {
      'access-control-allow-origin': APP,
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (request.method() !== 'POST' || request.headers().origin !== APP)
      return route.fulfill({ status: 403 });
    const body: unknown = request.postDataJSON();
    if (!body || typeof body !== 'object' || Array.isArray(body))
      return route.fulfill({ status: 400, headers });
    return route.fulfill({ ...respond(body as Record<string, unknown>), headers });
  });
}
