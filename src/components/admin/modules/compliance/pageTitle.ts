/**
 * Lets a page that opened inside Compliance (a report, a person, a list, a
 * register) name itself in the top-bar breadcrumb, which the module root owns.
 */
import { createContext, useContext, useEffect } from 'react';

export const PageTitleContext = createContext<((title: string) => void) | null>(null);

/** Name the open page in the breadcrumb: `usePageTitle(report.number)`. */
export function usePageTitle(title: string | undefined) {
  const setTitle = useContext(PageTitleContext);
  useEffect(() => {
    if (!setTitle || !title) return;
    setTitle(title);
    return () => setTitle('');
  }, [setTitle, title]);
}
