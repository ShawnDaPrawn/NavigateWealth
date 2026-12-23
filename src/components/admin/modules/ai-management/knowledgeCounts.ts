import { libraryOfScope, type VascoLibrary } from '../../../../shared/vasco-libraries';
import type { KBEntry, KBEntryStatus } from './types';

export function knowledgeCounts(entries: KBEntry[]) {
  const counts: Record<KBEntryStatus | 'all', number> = {
    all: entries.length,
    active: 0,
    draft: 0,
    archived: 0,
  };
  const libraryCounts: Record<VascoLibrary, { total: number; live: number }> = {
    general: { total: 0, live: 0 },
    advanced: { total: 0, live: 0 },
    team: { total: 0, live: 0 },
  };
  for (const e of entries) {
    counts[e.status]++;
    const library = libraryCounts[libraryOfScope(e.agentScope)];
    library.total++;
    if (e.status === 'active') library.live++;
  }
  return { counts, libraryCounts };
}
