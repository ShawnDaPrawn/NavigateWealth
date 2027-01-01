// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import { asksBeforeClosing } from '@/test/utils';
import { followLaunchedLinks } from '../launchedLinks';

type Launch = { targetURL?: string | null };

/** The browser's queue: what came before anybody listens is handed over at once. */
function launchQueue(...waiting: Launch[]) {
  let consumer: ((launch: Launch) => void) | undefined;
  vi.stubGlobal('launchQueue', {
    setConsumer: (next: (launch: Launch) => void) => {
      consumer = next;
      waiting.splice(0).forEach(next);
    },
  });
  return (address: string) => consumer?.({ targetURL: new URL(address, location.origin).href });
}

const go = vi.fn();
const reload = vi.fn();
const page = { assign: go, reload };
const at = (address: string) => window.history.replaceState(null, '', address);

beforeEach(() => at('/login'));
afterEach(() => {
  vi.unstubAllGlobals();
  go.mockReset();
  reload.mockReset();
  document.body.innerHTML = '';
  at('/');
});

describe('a link tapped while the installed app is open', () => {
  it.each([
    '/sign?token=abc',
    '/reset-password?code=1#type=recovery',
    '/resources/article/tax-year-end?nt=1',
    '/login?returnUrl=%2Fe-signatures',
  ])('is followed to %s', (address) => {
    const tap = launchQueue();
    followLaunchedLinks(page);
    tap(address);
    expect(go.mock.calls).toEqual([[location.origin + address]]);
  });

  it('loads the page at that address when nothing else is asked for', () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, origin: location.origin, assign });
    const tap = launchQueue();
    followLaunchedLinks();
    tap('/contact');
    expect(assign.mock.calls).toEqual([[`${location.origin}/contact`]]);
  });
});

describe('a second link to the page that is open', () => {
  // The page reads the key when it starts, and the browser loads nothing for a new `#`.
  it('is loaded again when it brings a new key', () => {
    at('/reset-password#error=access_denied');
    const tap = launchQueue();
    followLaunchedLinks(page);
    tap('/reset-password#access_token=new&type=recovery');
    expect(go).toHaveBeenCalledOnce();
    expect(reload).toHaveBeenCalledOnce();
    expect(go.mock.invocationCallOrder[0]).toBeLessThan(reload.mock.invocationCallOrder[0]);
  });

  it.each([
    ['/reset-password', '/reset-password#error=access_denied'],
    ['/resources/article/tax', '/resources/article/tax#who-pays'],
    ['/login', '/reset-password#access_token=new'],
  ])('is not loaded twice from %s to %s', (open, address) => {
    at(open);
    const tap = launchQueue();
    followLaunchedLinks(page);
    tap(address);
    expect(go).toHaveBeenCalledOnce();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('work that is not saved', () => {
  const confirm = vi.fn();
  const guard = (event: Event) => event.preventDefault();
  let tap: ReturnType<typeof launchQueue>;
  beforeEach(() => {
    vi.stubGlobal('confirm', confirm);
    confirm.mockReset().mockReturnValue(false);
    tap = launchQueue();
    followLaunchedLinks(page);
  });
  afterEach(() => window.removeEventListener('beforeunload', guard));

  function typeIn(html: string, text: string) {
    document.body.innerHTML = html;
    const field = document.body.firstElementChild!;
    if (!('value' in field)) field.textContent = text;
    fireEvent.input(field, 'value' in field ? { target: { value: text } } : {});
    return field;
  }

  it.each(['<textarea></textarea>', '<input />', '<div contenteditable="true"></div>'])(
    'is asked about where text was typed: %s',
    (html) => {
      typeIn(html, 'Call the insurer');
      tap('/contact');
      expect(confirm).toHaveBeenCalledOnce();
      expect(go).not.toHaveBeenCalled();
    },
  );

  it('is asked about once where the page itself would ask', () => {
    window.addEventListener('beforeunload', guard);
    tap('/contact');
    expect(go).not.toHaveBeenCalled();

    let asksToo: boolean | undefined;
    go.mockImplementationOnce(() => (asksToo = asksBeforeClosing()));
    confirm.mockReturnValue(true);
    tap('/contact');
    expect(go.mock.calls).toEqual([[`${location.origin}/contact`]]);
    expect(asksToo).toBe(false);
    // For this link only: closing the window later is a question of its own.
    expect(asksBeforeClosing()).toBe(true);
  });

  it('is not asked about once the text is gone, nor for what the page filled in', () => {
    fireEvent.input(typeIn('<textarea></textarea>', 'Call'), { target: { value: '' } });
    tap('/contact');
    typeIn('<textarea></textarea>', 'Call the insurer').remove();
    tap('/contact');
    document.body.innerHTML = '<input value="Thandi" />';
    tap('/contact');
    expect(confirm).not.toHaveBeenCalled();
    expect(go).toHaveBeenCalledTimes(3);
  });

  it('is kept by a link to a heading of the open page, which loads nothing', () => {
    at('/contact');
    typeIn('<textarea></textarea>', 'Call the insurer');
    tap('/contact#offices');
    expect(confirm).not.toHaveBeenCalled();
    expect(go).toHaveBeenCalledOnce();
  });
});

describe('what leaves the open page alone', () => {
  it('the icon', () => {
    at('/profile');
    const tap = launchQueue();
    followLaunchedLinks(page);
    tap('/login');
    expect(go).not.toHaveBeenCalled();
  });

  it('a link to the page that is already shown', () => {
    at('/contact?via=mail');
    const tap = launchQueue();
    followLaunchedLinks(page);
    tap('/contact?via=mail');
    expect(go).not.toHaveBeenCalled();
  });

  it('the launch that opened the app, whose address may have moved on since', () => {
    launchQueue({ targetURL: `${location.origin}/dashboard` });
    followLaunchedLinks(page);
    expect(go).not.toHaveBeenCalled();
  });

  it('a launch without an address, and an address of another site', () => {
    const tap = launchQueue({ targetURL: null });
    followLaunchedLinks(page);
    tap('https://example.com/contact');
    expect(go).not.toHaveBeenCalled();
  });

  it('a browser that hands over no launches', () => {
    vi.stubGlobal('launchQueue', undefined);
    expect(() => followLaunchedLinks(page)).not.toThrow();
  });
});
