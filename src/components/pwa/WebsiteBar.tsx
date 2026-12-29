import { useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { Copy, ExternalLink } from 'lucide-react';
import { copyAndSay } from '../shared/copyAndSay';
import { browserAddress } from '../../utils/pwa/browserAddress';
import { SITE_ORIGIN } from '../../utils/siteOrigin';

const QUIET =
  'inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-[4px] px-3 text-sm font-medium text-nw-ink hover:bg-nw-paper';

/** Clear of the strip at the bottom of a phone that has no home button. */
const ABOVE_THE_EDGE = { paddingBottom: 'env(safe-area-inset-bottom)' };

/** Below a page of the website that is open in the installed app (WebsiteInApp). */
export default function WebsiteBar({
  portal,
  signedIn,
}: {
  portal: string;
  signedIn: boolean;
}): ReactNode {
  const navigate = useNavigate();
  const { pathname, search, hash } = useLocation();
  const page = pathname + search + hash;
  const [inBrowser, setInBrowser] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void browserAddress(page).then((address) => {
      if (current) setInBrowser(address);
    });
    return () => {
      current = false;
    };
  }, [page]);

  return (
    <>
      {/* Room below the last line of the page. */}
      <div className="print:hidden" style={ABOVE_THE_EDGE} aria-hidden="true">
        <div className="h-16" />
      </div>
      <aside
        aria-label="Navigate Wealth app"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-nw-line bg-white font-sans print:hidden"
        style={ABOVE_THE_EDGE}
      >
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-1 px-4">
          <p className="mr-auto hidden text-sm text-nw-ink sm:block">You are on our website</p>
          {inBrowser ? (
            <a className={QUIET} href={inBrowser} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="size-4" aria-hidden="true" />
              Open in browser
            </a>
          ) : (
            <button
              type="button"
              className={QUIET}
              onClick={() =>
                void copyAndSay(SITE_ORIGIN + page, 'Link copied. Paste it in your browser.')
              }
            >
              <Copy className="size-4" aria-hidden="true" />
              Copy link
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate(portal)}
            className="ml-auto inline-flex h-10 items-center whitespace-nowrap rounded-[4px] bg-nw-violet px-4 text-sm font-semibold text-white hover:bg-nw-violet-hover sm:ml-0"
          >
            {signedIn ? 'Go to my portal' : 'Go to Log in'}
          </button>
        </div>
      </aside>
    </>
  );
}
