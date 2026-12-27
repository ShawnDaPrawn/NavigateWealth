interface GroupMembers {
  clientIds?: string[];
  manualClientIds?: string[];
  filterConfig?: object;
}

/**
 * The clients an admin chose for a group. When the group has rules as well, its
 * `clientIds` also hold everyone the rules match, so the choice is kept apart.
 */
export function handPickedClientIds(group: GroupMembers | null | undefined): string[] {
  const hasRules = Object.values(group?.filterConfig ?? {}).some((rule) =>
    Array.isArray(rule) ? rule.length > 0 : rule === true,
  );
  return (hasRules ? group?.manualClientIds : group?.clientIds) ?? [];
}
