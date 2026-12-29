import { useState } from 'react';
import { useOptionalUnsavedChangesRegistry } from '../../../../../shared/unsaved-changes';

/** The open section of a record. One that holds something unsaved asks before another opens. */
export function useRecordSection<T extends string>(first: T) {
  const [section, setSection] = useState<T>(first);
  const registry = useOptionalUnsavedChangesRegistry();

  const openSection = (next: T) => {
    if (next === section) return;
    const open = () => setSection(next);
    if (registry) registry.tryLeaveAny(open);
    else open();
  };

  return [section, openSection] as const;
}
