import { describe, expect, it } from 'vitest';
import { enabledActions, moduleActions } from '../../../../../shared/personnel-permissions';
import type { AdminModule } from '../../../layout/types';
import { alwaysShowCounterModules, moduleGroups, operationsModules } from '../../../layout/config';
import {
  ALWAYS_ACCESSIBLE_MODULES,
  MODULE_CAPABILITIES,
  PERMISSIONED_MODULES,
  ROLE_MODULE_PRESETS,
  SELF_GATED_MODULES,
} from '../constants';

const groupedModules = moduleGroups.flatMap((group) => group.modules);

describe('personnel permission registry', () => {
  it('keeps navigable modules assignable or explicitly always accessible', () => {
    const coveredModules = new Set<AdminModule>([
      ...PERMISSIONED_MODULES,
      ...ALWAYS_ACCESSIBLE_MODULES,
      ...SELF_GATED_MODULES,
    ]);

    for (const module of groupedModules) {
      expect(coveredModules.has(module), `${module} is not covered by permission rules`).toBe(true);
    }
  });

  it('keeps badge-bearing modules in admin role presets', () => {
    const adminVisibleModules = new Set<AdminModule>([
      ...ROLE_MODULE_PRESETS.admin,
      ...ALWAYS_ACCESSIBLE_MODULES,
    ]);

    for (const module of operationsModules) {
      expect(
        adminVisibleModules.has(module),
        `${module} is missing from admin-visible modules`,
      ).toBe(true);
    }
  });

  it('keeps Issue Manager visible as a zero-state counter', () => {
    expect(alwaysShowCounterModules).toContain('issues');
    expect(operationsModules).toContain('issues');
  });

  it('keeps every editor action aligned with server validation', () => {
    for (const [module, actions] of Object.entries(moduleActions)) {
      expect(MODULE_CAPABILITIES[module as AdminModule].map((c) => c.key)).toEqual(actions);
    }
    expect(enabledActions('compliance', { access: true, capabilities: [] })).not.toContain(
      'approve',
    );
    expect(enabledActions('personnel', { access: true })).toContain('manage_permissions');
    expect(enabledActions('personnel', { access: true, capabilities: ['view'] })).toEqual([]);
  });

  it('keeps permissioned modules represented in the capabilities registry', () => {
    for (const module of PERMISSIONED_MODULES) {
      expect(module in MODULE_CAPABILITIES, `${module} is missing capability metadata`).toBe(true);
    }
  });
});
