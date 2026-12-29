import { isNativeApp } from '../platform/nativeApp';
import { SITE_ORIGIN, SITE_ORIGIN_APEX } from '../siteOrigin';

/**
 * Where a page of the website opens in the browser and not in the installed app.
 *
 * A phone hands the installed app every link to `www`, also one pressed inside
 * the app. The address without `www` is not the app's, so it opens in the
 * browser, as long as it shows the page itself: a redirect to `www` is handed to
 * the app like the link was. So the two redirects in `vercel.json` let an address
 * with `in=browser` pass.
 *
 * Whether that address answers at all is a matter of the domain's DNS, not of
 * this repository (docs/runbooks/deployment.md). It is asked once, and nobody is
 * sent there before it has answered. The app may read that answer because Vercel
 * adds `access-control-allow-origin: *` to the pages it serves.
 */
function outsideTheApp(path: string): URL {
  const address = new URL(path, SITE_ORIGIN_APEX);
  address.searchParams.set('in', 'browser');
  return address;
}

let answers: Promise<boolean> | undefined;

export async function browserAddress(path: string): Promise<string | null> {
  // The store app owns no links, so `www` opens in the phone's browser.
  if (isNativeApp()) return SITE_ORIGIN + path;

  answers ??= fetch(outsideTheApp('/'), {
    method: 'HEAD',
    redirect: 'error',
    credentials: 'omit',
  }).then(
    (answer) => answer.ok,
    () => false,
  );
  return (await answers) ? outsideTheApp(path).href : null;
}
