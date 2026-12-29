import { useEffect } from 'react';

/**
 * The title of the window while a page is shown. The portal, the admin and Log in
 * set none, so a page that has one takes it away again when it is left.
 */
export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title;
    return () => {
      document.title = 'Navigate Wealth';
    };
  }, [title]);
}
