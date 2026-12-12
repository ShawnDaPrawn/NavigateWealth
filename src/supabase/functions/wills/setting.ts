/**
 * Whether clients may use the will builder.
 *
 * The builder ships switched off (docs/ROADMAP.md §9d): an attorney reads the
 * fixed clauses first, and the owner switches it on. Until then only an admin
 * passes the gate (`client-gate.ts`). The setting is one value in the
 * key-value table, next to the other platform switches.
 *
 * It reads as off when it has never been saved or is not in the shape this
 * file writes. A read that fails is thrown, so a caller is told the service
 * failed and is never let in on a guess.
 */
import * as kv from '../server/kv_store.tsx';

export const WILL_BUILDER_SETTING_KEY = 'platform:feature_flags:will_builder';

export interface WillBuilderSetting {
  /** Whether a client may use the will builder. */
  enabled: boolean;
  /** When it was last changed, as an ISO timestamp. Null until it has been. */
  updatedAt: string | null;
  /** The admin who last changed it. Null until one has. */
  updatedBy: string | null;
}

export interface WillBuilderSettingStore {
  read(): Promise<WillBuilderSetting>;
  write(enabled: boolean, by: string, at: string): Promise<WillBuilderSetting>;
}

export const WILL_BUILDER_OFF: WillBuilderSetting = {
  enabled: false,
  updatedAt: null,
  updatedBy: null,
};

/** What was stored, as a setting. Anything else is off. */
export function readSetting(stored: unknown): WillBuilderSetting {
  if (!stored || typeof stored !== 'object') return WILL_BUILDER_OFF;
  const { enabled, updatedAt, updatedBy } = stored as Record<string, unknown>;
  if (typeof enabled !== 'boolean') return WILL_BUILDER_OFF;
  return {
    enabled,
    updatedAt: typeof updatedAt === 'string' ? updatedAt : null,
    updatedBy: typeof updatedBy === 'string' ? updatedBy : null,
  };
}

export function createKvWillBuilderSetting(): WillBuilderSettingStore {
  return {
    async read() {
      return readSetting(await kv.get(WILL_BUILDER_SETTING_KEY));
    },
    async write(enabled, by, at) {
      const setting: WillBuilderSetting = { enabled, updatedAt: at, updatedBy: by };
      await kv.set(WILL_BUILDER_SETTING_KEY, setting);
      return setting;
    },
  };
}
