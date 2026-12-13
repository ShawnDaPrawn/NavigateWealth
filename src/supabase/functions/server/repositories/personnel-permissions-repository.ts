import { createKvRepository } from './kv-repository.ts';

interface ModuleAccess {
  access: boolean;
  capabilities?: string[];
}

export interface PermissionSet {
  personnelId: string;
  modules: Record<string, ModuleAccess>;
  updatedAt: string;
  updatedBy: string;
}

const records = createKvRepository<PermissionSet>('permissions:');

export const permissionRecords = {
  get: records.get,
  remove: records.remove,

  /** The read and the write can race. Enforce the revision in Postgres too. */
  save(next: PermissionSet, previous: PermissionSet | null) {
    return previous
      ? records.putIf(next.personnelId, next, 'updatedAt', previous.updatedAt)
      : records.putIfAbsent(next.personnelId, next);
  },

  /** The staff directory needs every record, including beyond one REST page. */
  async listAll(): Promise<PermissionSet[]> {
    const result: PermissionSet[] = [];
    let cursor: string | null = null;
    do {
      const page = await records.list({ startAfter: cursor ?? undefined });
      result.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    return result;
  },
};
