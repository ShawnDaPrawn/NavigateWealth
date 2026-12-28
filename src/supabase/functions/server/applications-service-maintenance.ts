/**
 * Maintenance of single applications: deleting one, and setting some aside and back.
 * One slice of the admin applications service — the AdminApplicationsService
 * facade in applications-service.ts binds these as its static methods.
 */
import * as kv from './kv_store.tsx';

import type { KvApplication } from './applications-types.ts';

/**
 * Delete a specific application
 */
export async function deleteApplication(key: string): Promise<void> {
  await kv.del(key);
}

/**
 * Deprecate applications
 */
export async function deprecateApplications(applicationIds: string[]): Promise<number> {
  let deprecatedCount = 0;

  for (const appId of applicationIds) {
    try {
      const application = await kv.get(`application:${appId}`);

      if (application) {
        const deprecatedApp = {
          ...application,
          deprecated: true,
          deprecated_at: new Date().toISOString(),
          deprecated_reason: 'Manual deprecation by admin',
        };

        await kv.set(`application:${appId}`, deprecatedApp);
        deprecatedCount++;
      }
    } catch (_error) {
      // Silent fail
    }
  }

  return deprecatedCount;
}

/**
 * Get deprecated applications
 */
export async function getDeprecatedApplications(): Promise<KvApplication[]> {
  const allApplications = (await kv.getByPrefix('application:')) as KvApplication[];
  return allApplications?.filter((app) => app.deprecated === true) || [];
}

/**
 * Un-deprecate applications
 */
export async function undeprecateApplications(applicationIds: string[]): Promise<number> {
  let undeprecatedCount = 0;

  for (const appId of applicationIds) {
    try {
      const application = await kv.get(`application:${appId}`);

      if (application) {
        const {
          deprecated: _deprecated,
          deprecated_at: _deprecated_at,
          deprecated_reason: _deprecated_reason,
          ...restoredApp
        } = application;
        await kv.set(`application:${appId}`, restoredApp);
        undeprecatedCount++;
      }
    } catch (_error) {
      // Silent fail
    }
  }

  return undeprecatedCount;
}
