/**
 * A short, plain name for this browser, shown next to a device in the
 * notification settings and to an adviser: "Chrome on Android", "Safari on
 * iPhone". It is a label for a person to recognise, never a decision: nothing
 * behaves differently because of it (to ask "is this the store app?", use
 * `isNativeApp()`, GUIDELINES §8.8). It carries no name or number.
 */
export function describeThisBrowser(
  userAgent: string = globalThis.navigator?.userAgent ?? '',
): string {
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /SamsungBrowser\//.test(userAgent)
      ? 'Samsung Internet'
      : /Firefox\/|FxiOS\//.test(userAgent)
        ? 'Firefox'
        : /Chrome\/|CriOS\//.test(userAgent)
          ? 'Chrome'
          : /Safari\//.test(userAgent)
            ? 'Safari'
            : 'Browser';
  const system = /iPhone/.test(userAgent)
    ? 'iPhone'
    : /iPad/.test(userAgent)
      ? 'iPad'
      : /Android/.test(userAgent)
        ? 'Android'
        : /Windows/.test(userAgent)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(userAgent)
            ? 'Mac'
            : /Linux/.test(userAgent)
              ? 'Linux'
              : null;
  return system ? `${browser} on ${system}` : browser;
}
