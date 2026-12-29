/** Why there is no article to show, and what the reader is told. For both designs of the page. */
import { useEffect } from 'react';

/** Nobody has an article at this address, or it could not be read just now. */
export type NoArticle = 'missing' | 'failed';

export const NO_ARTICLE: Record<NoArticle, { heading: string; text: string }> = {
  missing: {
    heading: 'Not Found',
    text: 'This article is no longer on our website, or its address has changed.',
  },
  failed: {
    heading: 'Not Loaded',
    text: 'The article could not be loaded. Please try again.',
  },
};

/**
 * Keeps an address without an article out of search results. Not one that could not be
 * read: the article is there, and a search engine that calls at that moment would drop it.
 */
export function useKeepOutOfSearch(problem: NoArticle) {
  useEffect(() => {
    if (problem !== 'missing') return;
    let el = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute('name', 'robots');
      document.head.appendChild(el);
    }
    el.setAttribute('content', 'noindex, nofollow');
  }, [problem]);
}
