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

/** What each staff role is called on screen. */
export const staffRoleLabels = {
  super_admin: 'Super Admin',
  admin: 'Administrator',
  adviser: 'Financial Adviser',
  paraplanner: 'Paraplanner',
  compliance: 'Compliance Officer',
  viewer: 'Viewer',
} as const;

export type StaffRole = keyof typeof staffRoleLabels;

export function isStaffRole(role: string | undefined): role is StaffRole {
  return role !== undefined && Object.hasOwn(staffRoleLabels, role);
}

/**
 * Whether a role can work in the admin. The server answers administrators only
 * on nearly every admin route, so a colleague with another role would open a
 * page of refusals. What they are granted is kept for when that changes.
 */
export function canOpenAdmin(role: string | undefined): boolean {
  return role === 'admin' || role === 'super_admin';
}
