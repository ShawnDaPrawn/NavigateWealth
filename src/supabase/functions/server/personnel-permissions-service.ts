/**
 * Personnel Permissions Service
 *
 * Manages module-level access permissions and granular capabilities
 * for personnel members.
 *
 * Permissions are stored separately from personnel profiles in the KV store
 * to allow independent evolution without touching profile records.
 *
 * Key pattern: permissions:{personnelId}
 *
 * Data shape:
 *   {
 *     personnelId: string,
 *     modules: {
 *       [moduleName]: {
 *         access: boolean,
 *         capabilities?: string[]   // Phase 2 — granular actions
 *       }
 *     },
 *     updatedAt: string,
 *     updatedBy: string
 *   }
 *
 * Security:
 *  - Super admin (shawn@navigatewealth.co) bypasses all checks (hardcoded, never stored)
 *  - Only super_admin and admin roles can read/write permissions
 *  - Default for new personnel: no module access (secure by default)
 */

import {
  permissionRecords,
  type PermissionSet,
} from './repositories/personnel-permissions-repository.ts';
import { createModuleLogger } from './stderr-logger.ts';
import { isSuperAdminEmail } from './constants.ts';

const log = createModuleLogger('permissions');

export class PermissionConflict extends Error {}

export const PermissionsService = {
  /**
   * Check if an email is a super admin (permission bypass).
   *
   * SECURITY-AUDIT A10: authorises against the full allowlist (plus the
   * SUPER_ADMIN_EMAILS env override) rather than the single deprecated const,
   * so a recovery super-admin is not silently denied the bypass.
   */
  isSuperAdmin(email: string): boolean {
    return isSuperAdminEmail(email);
  },

  /**
   * Get permissions for a personnel member
   * Returns null if no permissions have been set (implies no access)
   */
  async getPermissions(personnelId: string): Promise<PermissionSet | null> {
    return permissionRecords.get(personnelId);
  },

  /**
   * Set permissions for a personnel member.
   * Merges with existing permissions (partial update supported).
   * Capabilities arrays are replaced per-module, not merged.
   */
  async setPermissions(
    personnelId: string,
    modules: PermissionSet['modules'],
    updatedBy: string,
  ): Promise<PermissionSet> {
    return (await this.saveChanges(personnelId, modules, updatedBy)).updated;
  },

  async saveChanges(
    personnelId: string,
    modules: PermissionSet['modules'],
    updatedBy: string,
    expectedUpdatedAt?: string | null,
  ) {
    const previous = await permissionRecords.get(personnelId);
    if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== (previous?.updatedAt ?? null)) {
      throw new PermissionConflict();
    }
    const mergedModules = { ...previous?.modules };
    for (const [mod, grant] of Object.entries(modules)) {
      mergedModules[mod] = { access: grant.access, capabilities: grant.capabilities ?? [] };
    }

    // Advance even for two writes within a millisecond or a slow server clock.
    const revision = previous
      ? Math.max(Date.now(), Date.parse(previous.updatedAt) + 1)
      : Date.now();
    const updated: PermissionSet = {
      personnelId,
      modules: mergedModules,
      updatedAt: new Date(revision).toISOString(),
      updatedBy,
    };
    if (!(await permissionRecords.save(updated, previous))) throw new PermissionConflict();

    // Count total capabilities for logging
    const totalCaps = Object.values(mergedModules).reduce(
      (sum, m) => sum + (m.capabilities?.length || 0),
      0,
    );

    log.info('Permissions updated', {
      personnelId,
      updatedBy,
      moduleCount: Object.keys(mergedModules).length,
      enabledModules: Object.values(mergedModules).filter((m) => m.access).length,
      totalCapabilities: totalCaps,
    });

    return { previous, updated };
  },

  /**
   * Delete permissions for a personnel member (used on personnel deletion)
   */
  async deletePermissions(personnelId: string): Promise<void> {
    try {
      await permissionRecords.remove(personnelId);
      log.info('Permissions deleted', { personnelId });
    } catch (error) {
      log.error('Failed to delete permissions', { personnelId, error });
    }
  },

  /**
   * Get permissions for multiple personnel members
   */
  async getAllPermissions(): Promise<PermissionSet[]> {
    return permissionRecords.listAll();
  },

  /**
   * Check if a personnel member has access to a specific module
   */
  async hasModuleAccess(personnelId: string, module: string): Promise<boolean> {
    const permissions = await this.getPermissions(personnelId);
    if (!permissions) return false;
    return permissions.modules[module]?.access === true;
  },

  /**
   * Check if a personnel member has a specific capability in a module.
   * Returns true if:
   *  - Module has access: true AND
   *  - capabilities array includes the capability, OR
   *  - capabilities array is empty/undefined (backwards-compatible full access)
   */
  async hasCapability(personnelId: string, module: string, capability: string): Promise<boolean> {
    const permissions = await this.getPermissions(personnelId);
    if (!permissions) return false;

    const modulePerms = permissions.modules[module];
    if (!modulePerms?.access) return false;

    // View is always granted when module is accessible
    if (capability === 'view') return true;

    if (module === 'compliance' && capability === 'approve') {
      return modulePerms.capabilities?.includes('approve') === true;
    }
    // Backwards compat: no capabilities = full access
    if (!modulePerms.capabilities || modulePerms.capabilities.length === 0) {
      return true;
    }

    return modulePerms.capabilities.includes(capability);
  },
};
