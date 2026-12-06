/**
 * The browser, operating system and kind of device behind a user-agent string.
 *
 * For the Issues screen's breakdowns ("mostly Safari on iPhone"), so the
 * answers are families, not exact builds: a major version is enough to tell
 * "an old browser" from "every browser". Shared so the server labels events
 * the same way wherever it reads an agent.
 *
 * Order matters in both lists: Edge and Opera carry "Chrome" in their agent,
 * and Chrome carries "Safari"; an iPad that asks for the desktop site says it
 * is a Mac.
 */

export interface UserAgentInfo {
  browser: string;
  /** Major version, e.g. "126". Empty when it cannot be read. */
  browserVersion: string;
  os: string;
  device: 'desktop' | 'mobile' | 'tablet' | 'unknown';
}

const BROWSERS: Array<[name: string, pattern: RegExp]> = [
  ['Edge', /\bEdg(?:e|A|iOS)?\/(\d+)/],
  ['Opera', /\b(?:OPR|Opera)\/(\d+)/],
  ['Samsung Internet', /\bSamsungBrowser\/(\d+)/],
  ['Firefox', /\b(?:Firefox|FxiOS)\/(\d+)/],
  ['Chrome', /\b(?:Chrome|CriOS)\/(\d+)/],
  ['Safari', /\bVersion\/(\d+)[\d.]*.*\bSafari\//],
];

const SYSTEMS: Array<[name: string, pattern: RegExp]> = [
  ['iOS', /\b(?:iPhone|iPad|iPod)\b/],
  ['Android', /\bAndroid\b/],
  ['Windows', /\bWindows\b/],
  ['ChromeOS', /\bCrOS\b/],
  ['macOS', /\bMac OS X\b|\bMacintosh\b/],
  ['Linux', /\bLinux\b/],
];

/** An in-app browser: the page opened inside another app's web view. */
const IN_APP_PATTERN = /\b(?:FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|Line\/|; wv\))/;

export function parseUserAgent(userAgent: string | undefined | null): UserAgentInfo {
  const agent = typeof userAgent === 'string' ? userAgent : '';
  if (!agent.trim())
    return { browser: 'Unknown', browserVersion: '', os: 'Unknown', device: 'unknown' };

  let browser = 'Other';
  let browserVersion = '';
  for (const [name, pattern] of BROWSERS) {
    const match = pattern.exec(agent);
    if (match) {
      browser = name;
      browserVersion = match[1] ?? '';
      break;
    }
  }
  if (IN_APP_PATTERN.test(agent)) browser = `${browser} (in-app)`;

  const os = SYSTEMS.find(([, pattern]) => pattern.test(agent))?.[0] ?? 'Other';

  const tablet =
    /\biPad\b|\bTablet\b/.test(agent) || (os === 'Android' && !/\bMobile\b/.test(agent));
  const mobile = /\bMobi(?:le)?\b|\biPhone\b|\biPod\b/.test(agent);
  const device = tablet ? 'tablet' : mobile ? 'mobile' : 'desktop';

  return { browser, browserVersion, os, device };
}
