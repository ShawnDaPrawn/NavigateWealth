/**
 * Following a link that the installed app is handed while it is open.
 *
 * The manifest asks for `focus-existing`: the icon brings the open window to the
 * front with everything that was typed in it. A link tapped in an email arrives
 * the same way, and the browser then leaves it to the page to go there. Nothing
 * did, so the window came up and the link was lost: to sign a document, to set a
 * password, to read an article.
 *
 * The page is loaded at the link's address, as after a tapped notification
 * (public/service-worker.js): links to sign in or to sign are read when a page
 * starts. The person is asked first where that would lose something they typed.
 */
interface LaunchQueue {
  setConsumer(consumer: (launch: { targetURL?: string | null }) => void): void;
}

/** The manifest's `start_url`: what the icon opens. */
const ICON = '/login';

function isIcon(target: URL): boolean {
  return target.pathname === ICON && !target.search && !target.hash;
}

/** Notes where somebody types, and says whether the page has something to lose. */
function watchForWork(): () => boolean {
  const typedIn = new WeakSet<EventTarget>();
  document.addEventListener('input', ({ target }) => target && typedIn.add(target), true);
  const hasText = (field: Element) =>
    ('value' in field ? String(field.value) : (field.textContent ?? '')).trim() !== '';
  const fields = 'input, textarea, [contenteditable]';

  return () => {
    // What the page answers when its window is closed. The browser puts that question
    // only right after a click or a key, and a link arrives without one.
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    return (
      leaving.defaultPrevented ||
      [...document.querySelectorAll(fields)].some((field) => typedIn.has(field) && hasText(field))
    );
  };
}

export function followLaunchedLinks(
  page: Pick<Location, 'assign' | 'reload'> = window.location,
): void {
  const queue = (window as Window & { launchQueue?: LaunchQueue }).launchQueue;
  if (!queue) return;

  const hasUnsavedWork = watchForWork();
  // What waits in the queue when the page starts is the launch that opened it.
  let starting = true;
  queue.setConsumer(({ targetURL }) => {
    if (starting || !targetURL) return;
    const target = new URL(targetURL);
    if (target.origin !== window.location.origin || isIcon(target)) return;
    const { href, pathname, search } = window.location;
    if (target.href === href) return;

    // The browser loads nothing for an address that is new after the `#` only: right for
    // a heading, but a key to sign in with is read when a page starts.
    const samePage = target.pathname === pathname && target.search === search;
    const loads = !samePage || target.hash.includes('access_token=');
    if (loads && hasUnsavedWork()) {
      if (!window.confirm('Open the link? What you have not saved on this page is lost.')) return;
      // Answered: the page does not ask the same again.
      window.addEventListener('beforeunload', (event) => event.stopImmediatePropagation(), {
        capture: true,
        once: true,
      });
    }
    page.assign(target.href);
    if (loads && samePage) page.reload();
  });
  starting = false;
}
