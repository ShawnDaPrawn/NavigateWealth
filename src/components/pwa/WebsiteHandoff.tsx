import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { getAuthenticatedRedirectPath } from '../auth/RouteGuards';
export function WebsiteHandoff({ websiteUrl, article }: { websiteUrl: string; article: boolean }) {
  const navigate = useNavigate();
  const { isAuthenticated, user } = useAuth();
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const handleCopy = useCallback(() => {
    if (!navigator.clipboard?.writeText) {
      setManual(true);
      return;
    }
    void navigator.clipboard
      .writeText(websiteUrl)
      .then(() => setCopied(true))
      .catch(() => {
        setManual(true);
      });
  }, [websiteUrl]);

  const portalTarget = isAuthenticated ? getAuthenticatedRedirectPath(user) : '/login';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={article ? 'Open article on the web' : 'Open page on the web'}
      className="fixed inset-0 z-[1000] overflow-y-auto bg-gradient-to-b from-purple-50 via-white to-white"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <div className="mx-auto flex min-h-[100dvh] w-full max-w-md flex-col items-center justify-center px-5 py-10 text-center">
        <img
          src="/maskable-icon-512x512.png?v=20261212"
          alt="Navigate Wealth"
          width={64}
          height={64}
          className="h-16 w-16 rounded-2xl shadow-md ring-1 ring-black/5"
        />
        <h1 className="mt-5 text-xl font-semibold tracking-tight text-gray-900">
          {article ? 'Opening this article on the web' : 'Open this page on the web'}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-gray-500">
          {article
            ? "Articles open on the Navigate Wealth website. If it doesn't open automatically, tap the button below."
            : 'Open this link in your browser. If your device brings you back here, copy the link and paste it in your browser.'}
        </p>

        <a
          href={websiteUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-7 inline-flex w-full items-center justify-center rounded-2xl bg-purple-700 px-6 py-3 text-base font-semibold text-white shadow-lg shadow-purple-900/10 transition-colors hover:bg-purple-800"
        >
          {article ? 'Read article in browser' : 'Open in browser'}
        </a>

        <button
          type="button"
          onClick={handleCopy}
          className="mt-3 inline-flex w-full items-center justify-center rounded-2xl border border-gray-200 bg-white px-6 py-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
        >
          {copied
            ? 'Link copied — paste it in your browser'
            : article
              ? 'Copy article link'
              : 'Copy link'}
        </button>

        {manual && (
          <input
            className="w-full p-2"
            aria-label="Website link"
            readOnly
            value={websiteUrl}
            onFocus={(e) => e.currentTarget.select()}
          />
        )}
        <button
          type="button"
          onClick={() => navigate(portalTarget, { replace: true })}
          className="mt-4 text-sm font-medium text-gray-500 underline-offset-4 hover:text-gray-700 hover:underline"
        >
          Continue to the app instead
        </button>
      </div>
    </div>
  );
}
