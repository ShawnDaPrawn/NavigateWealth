import { useCallback } from 'react';
import { useSearchParams } from 'react-router';
import { useOptionalUnsavedChangesRegistry } from '../../../shared/unsaved-changes/UnsavedChangesRegistry';

/**
 * One piece of page state kept in the address bar, so reload, Back and a
 * pasted link land where you were (design system: "The address bar").
 *
 * Values outside `allowed` fall back to `fallback`; the fallback itself is
 * left out of the URL to keep addresses short. Other parameters, including
 * `module`, are preserved. Changes replace the history entry so switching
 * tabs does not fill the Back button.
 *
 * When a form on the page has unsaved changes, a change asks first (the same
 * guard as switching module), since the content it leaves unmounts. A form that
 * lasts through the change says so (`ownParams`).
 *
 * `clears` names the parameters that belong to this one's value (the view open
 * inside a category, say). They are dropped in the same change, so the next
 * value opens on its default instead of inheriting the last one's.
 */
export function useUrlState<T extends string>(
  key: string,
  fallback: T,
  allowed: readonly T[],
  options?: { clears?: readonly string[] },
): [T, (next: T) => void] {
  const [searchParams, setSearchParams] = useSearchParams();
  const unsavedChanges = useOptionalUnsavedChangesRegistry();
  const clears = options?.clears?.join(',') ?? '';
  const raw = searchParams.get(key);
  const value =
    raw !== null && (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;

  const setValue = useCallback(
    (next: T) => {
      const apply = () =>
        setSearchParams(
          (current) => {
            const params = new URLSearchParams(current);
            if (next === fallback) params.delete(key);
            else params.set(key, next);
            if (clears) clears.split(',').forEach((k) => params.delete(k));
            return params;
          },
          { replace: true },
        );
      const atRisk = unsavedChanges
        ?.getDirtyEntries()
        .find((entry) => !entry.ownParams?.includes(key));
      if (atRisk) atRisk.tryAction(apply);
      else apply();
    },
    [key, fallback, clears, setSearchParams, unsavedChanges],
  );

  return [value, setValue];
}
