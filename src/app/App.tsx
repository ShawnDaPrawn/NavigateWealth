import { useEffect } from 'react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { Analytics } from '@vercel/analytics/react';

import { scrubSensitiveUrl } from '../utils/analytics/scrubSensitiveUrl';
import { isArticleEscapeHost, removeManifestLinkOnEscapeHost } from '../utils/pwa/escapeHost';
import { logger } from '../utils/logger';
import { isNativeApp } from '../utils/platform/nativeApp';
import { validateEnv, logEnvironmentInfo } from '../config/env';
import { AppProviders } from './AppProviders';
import { SkipToContent } from '../components/shared/AccessibilityHelpers';
import { ErrorBoundary } from '../components/shared/ErrorBoundary';
import {
  markErrorReported,
  reportRuntimeClientIssue,
  runtimeIssueFromUnknown,
} from '../utils/quality/runtimeIssueReporter';
import { isInjectedScriptObjectNotFound, isWebLockStealAbort } from '../utils/errorUtils';
import {
  isDefinitiveStaleChunkLoadFailure,
  isStaleChunkLoadFailure,
  reloadOnceForStaleChunk,
} from '../utils/staleChunkRecovery';

export default function App() {
  // Validate environment variables on first render
  // v5.1: Submissions UI aligned to TaskManagementModule pattern
  useEffect(() => {
    try {
      validateEnv();
      logEnvironmentInfo();
    } catch (error) {
      console.error('Environment validation failed:', error);
    }

    // WCAG 2.1 AA §3.1.1: Set document language for screen readers
    document.documentElement.lang = 'en';
  }, []);

  // Initialize Google Analytics
  useEffect(() => {
    // Suppress TradingView iframe errors in sandboxed/preview environments
    // TradingView's external embedding scripts attempt to access contentWindow on
    // cross-origin iframes, which is unavailable in sandboxed contexts (e.g. preview iframes).
    // This is non-fatal — widgets may still render correctly in production.
    const handleWindowError = (event: ErrorEvent) => {
      // A script injected by an in-app browser, not ours: nothing to fix here.
      if (
        isInjectedScriptObjectNotFound(event.message) ||
        isInjectedScriptObjectNotFound(event.error)
      ) {
        event.preventDefault();
        return;
      }
      const isStaleChunk =
        isStaleChunkLoadFailure(event.message) || isStaleChunkLoadFailure(event.error);
      if (isStaleChunk) {
        event.preventDefault();
        reloadOnceForStaleChunk();
        // Definitive stale-chunk shapes stop here. The ambiguous React
        // #283/#306 case (see staleChunkRecovery.ts) still reloads but falls
        // through to report below, since it can also be a genuine
        // lazy-miswiring bug a reload will not fix.
        const isDefinitive =
          isDefinitiveStaleChunkLoadFailure(event.message) ||
          isDefinitiveStaleChunkLoadFailure(event.error);
        if (isDefinitive) {
          return;
        }
      } else if (
        event.message?.includes('contentWindow') ||
        event.message?.includes('Cannot listen to the event from the provided iframe')
      ) {
        event.preventDefault();
        logger.debug(
          '[TradingView] Suppressed non-fatal iframe access error in preview environment.',
        );
        return true;
      }

      markErrorReported(event.error);
      void reportRuntimeClientIssue({
        kind: 'window-error',
        title: event.error instanceof Error ? event.error.name : 'Window error',
        message: event.message || 'Unhandled window error',
        stack: event.error instanceof Error ? event.error.stack : undefined,
        filePath: event.filename,
        line: event.lineno,
        column: event.colno,
      });
    };
    window.addEventListener('error', handleWindowError);

    // Also suppress unhandled promise rejections from TradingView scripts
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      if (isWebLockStealAbort(event.reason)) {
        event.preventDefault();
        return;
      }

      if (isInjectedScriptObjectNotFound(event.reason)) {
        event.preventDefault();
        return;
      }

      const reason = String(event.reason ?? '');
      if (isStaleChunkLoadFailure(event.reason) || isStaleChunkLoadFailure(reason)) {
        event.preventDefault();
        reloadOnceForStaleChunk();
        // Definitive stale-chunk shapes stop here. The ambiguous React
        // #283/#306 case (see staleChunkRecovery.ts) still reloads but falls
        // through to report below, since it can also be a genuine
        // lazy-miswiring bug a reload will not fix.
        if (
          isDefinitiveStaleChunkLoadFailure(event.reason) ||
          isDefinitiveStaleChunkLoadFailure(reason)
        ) {
          return;
        }
      }

      if (
        reason.includes('contentWindow') ||
        reason.includes('Cannot listen to the event from the provided iframe')
      ) {
        event.preventDefault();
        logger.debug(
          '[TradingView] Suppressed non-fatal iframe promise rejection in preview environment.',
        );
      }

      void reportRuntimeClientIssue(runtimeIssueFromUnknown('unhandled-rejection', event.reason));
    };
    window.addEventListener('unhandledrejection', handleUnhandledRejection);
    const handleVitePreloadError = (event: Event) => {
      // Preventing the event makes Vite resolve the import to `undefined`. That
      // suits a stylesheet: the screen opens without it until the reload. A
      // missing script must fail with the browser's own error, which is what
      // staleChunkRecovery recognises in every browser.
      const cause = (event as Event & { payload?: Error }).payload;
      if (/preload css/i.test(cause?.message ?? '')) event.preventDefault();
      reloadOnceForStaleChunk();
    };
    window.addEventListener('vite:preloadError', handleVitePreloadError);

    // Create and append Google Analytics script
    const script1 = document.createElement('script');
    script1.src = 'https://www.googletagmanager.com/gtag/js?id=G-11PXRZJXB6';
    script1.async = true;
    document.head.appendChild(script1);

    // Add gtag configuration.
    //
    // SECURITY (SECURITY-AUDIT S8): `gtag('config', …)` sends an automatic
    // page_view whose `page_location` is the FULL current URL. Signer links are
    // `/sign?token=<uuid>`, and that token is the signer's credential, so the
    // default behaviour copied it to Google on the first paint of the page the
    // signer landed on. `page_location` is therefore pinned to a scrubbed URL
    // rather than left to default.
    //
    // CSP: this used to build a `<script>` element and assign `innerHTML`. That
    // made it an INLINE script whose text varied with the URL, so it could
    // neither be hashed nor covered by anything short of `'unsafe-inline'` —
    // one dynamic string holding the entire XSS mitigation open. The indirection
    // bought nothing: this code is already JavaScript running in the page, so it
    // can just call gtag directly. `window.gtag` stays a global because
    // src/utils/analytics.ts calls it.
    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag(...args: unknown[]) {
      window.dataLayer?.push(args as unknown as Record<string, unknown>);
    };
    window.gtag('js', new Date());
    window.gtag('config', 'G-11PXRZJXB6', {
      page_location: scrubSensitiveUrl(window.location.href),
    });

    // JSZip is no longer loaded globally — the ZipEncryptTool uses @zip.js/zip.js
    // via npm import, so the CDN script was dead weight on every page load.

    // Initialize PWA (Service Worker)
    // The web app manifest, theme-color, and apple-mobile-web-app-* meta tags are
    // declared statically in index.html (and served from /manifest.json) so the
    // browser can read them on first paint — required for reliable installability
    // and correct start_url/scope resolution. Here we only ensure the viewport and
    // register the service worker.
    const initPWA = () => {
      // 0. Ensure Viewport (Critical for mobile/PWA installability)
      // WCAG 2.1 AA §1.4.4: user-scalable must not be disabled — users must be able to zoom to 200%
      if (!document.querySelector('meta[name="viewport"]')) {
        const meta = document.createElement('meta');
        meta.name = 'viewport';
        meta.content = 'width=device-width, initial-scale=1';
        document.head.appendChild(meta);
      }

      // The apex host exists only so emailed article links open in a browser the
      // installed PWA can never capture. Making it installable in its own right
      // would hand those links straight back to an app — so no manifest and no
      // service worker there. See utils/pwa/escapeHost.ts.
      if (isArticleEscapeHost()) {
        removeManifestLinkOnEscapeHost();
        return;
      }

      // The store app is already installed, and its files ship inside the app
      // package. A service worker has nothing to add there, and iOS does not
      // offer one to the shell's `capacitor://` address at all.
      if (isNativeApp()) return;

      // 1. Register Service Worker (All environments to allow install testing).
      // The site needs none. Some browsers have nothing behind the name, or
      // refuse it, and an error out here leaves the whole page blank.
      const registerSW = async () => {
        try {
          const registration = await navigator.serviceWorker.register('/service-worker.js');
          logger.info('SW registered', { registration });
        } catch (error) {
          logger.info('SW registration failed', { error });
        }
      };

      if (document.readyState === 'complete') {
        void registerSW();
      } else {
        window.addEventListener('load', registerSW);
      }
    };

    initPWA();

    return () => {
      // Cleanup scripts if component unmounts (though this rarely happens for the main App component)
      window.removeEventListener('error', handleWindowError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
      window.removeEventListener('vite:preloadError', handleVitePreloadError);
      if (script1.parentNode) document.head.removeChild(script1);
      // script2 is gone — the gtag config is a direct call now, not an injected
      // element, so there is nothing to detach.
    };
  }, []);

  return (
    <ErrorBoundary
      fallbackTitle="Application Error"
      fallbackMessage="Navigate Wealth encountered an unexpected error. Please refresh the page to try again."
    >
      <SkipToContent targetId="main-content" />
      {/* beforeSend drops the signer token before it leaves the browser (S8). */}
      <SpeedInsights beforeSend={(event) => ({ ...event, url: scrubSensitiveUrl(event.url) })} />
      <Analytics beforeSend={(event) => ({ ...event, url: scrubSensitiveUrl(event.url) })} />
      <AppProviders />
    </ErrorBoundary>
  );
}
