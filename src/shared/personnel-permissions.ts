/** The editor, API and audit trail use the same grant vocabulary. */
export const moduleActions = {
  clients: ['create', 'edit', 'delete', 'export'],
  esign: ['create', 'edit', 'send', 'delete'],
  personnel: ['create', 'edit', 'delete', 'manage_permissions'],
  'advice-engine': ['create', 'edit', 'export'],
  'product-management': ['create', 'edit', 'delete'],
  resources: ['create', 'edit', 'delete', 'publish'],
  publications: ['create', 'edit', 'delete', 'publish'],
  compliance: ['create', 'edit', 'approve', 'export'],
  tasks: ['create', 'edit', 'delete'],
  applications: ['create', 'edit', 'approve', 'export'],
  submissions: ['create', 'edit', 'approve'],
  communication: ['create', 'edit', 'send', 'delete'],
  newsletter: ['create', 'send', 'delete'],
  marketing: ['create', 'edit', 'publish', 'delete'],
  reporting: ['create', 'edit', 'export'],
  calendar: ['create', 'edit', 'delete', 'export'],
  issues: ['edit', 'approve', 'export'],
  'ai-management': ['edit', 'create', 'export'],
} as const;

export type AssignableModule = keyof typeof moduleActions;
export type StaffAction = (typeof moduleActions)[AssignableModule][number];

export function isAssignableModule(name: string): name is AssignableModule {
  return Object.hasOwn(moduleActions, name);
}

/** Older records grant all listed actions except explicit Compliance approval.
 * New read-only grants store ['view']. View is implicit and never a chip. */
export function enabledActions(
  name: string,
  grant?: { access: boolean; capabilities?: string[] },
): StaffAction[] {
  if (!grant?.access || !isAssignableModule(name)) return [];
  const caps = grant.capabilities;
  return moduleActions[name].filter((action) =>
    caps?.length ? caps.includes(action) : !(name === 'compliance' && action === 'approve'),
  );
}
