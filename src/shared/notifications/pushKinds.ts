/**
 * Every kind of push notification the platform sends, and the only words it
 * may say.
 *
 * WHY THE TEXT LIVES HERE
 * -----------------------
 * A notification shows on a lock screen, where anyone holding the phone can
 * read it. GUIDELINES §23.4 keeps personal information out of push text, and
 * the surest way to do that is to give a sender no way to put any in: the
 * sender names a kind, and the title and body come from this list. No name,
 * amount, policy number or document title can reach a notification, because
 * no caller supplies text.
 *
 * The `link` is a path inside the portal the notification opens. The service
 * worker and the app only ever open a path on the portal's own origin.
 *
 * Adding a kind: add it here first, with generic text, then send it. The
 * `notifications` Edge Function refuses a kind that is not in this list.
 *
 * This module imports nothing, so the browser and the Edge Function share it.
 */

export type PushAudience = 'client' | 'staff' | 'any';

export interface PushKindInfo {
  /** What the admin sees in delivery history. */
  label: string;
  /** The notification's title. Generic: never a name or a figure. */
  title: string;
  /** The notification's body. Generic: never a name or a figure. */
  body: string;
  /** The portal path a tap opens. Must start with `/`. */
  link: string;
  audience: PushAudience;
}

export const PUSH_KINDS = {
  test: {
    label: 'Test notification',
    title: 'Navigate Wealth',
    body: 'Notifications are working on this device.',
    link: '/dashboard',
    audience: 'any',
  },
  esign_request: {
    label: 'Document to sign',
    title: 'Navigate Wealth',
    body: 'You have a document waiting for your signature.',
    link: '/e-signatures',
    audience: 'client',
  },
  esign_reminder: {
    label: 'Signature reminder',
    title: 'Navigate Wealth',
    body: 'A document is still waiting for your signature.',
    link: '/e-signatures',
    audience: 'client',
  },
  adviser_message: {
    label: 'Message from the adviser',
    title: 'Navigate Wealth',
    body: 'You have a new message from your adviser.',
    link: '/communication',
    audience: 'client',
  },
  documents_sent: {
    label: 'Documents sent',
    title: 'Navigate Wealth',
    body: 'Your adviser has sent you documents. They are in your email.',
    link: '/dashboard',
    audience: 'client',
  },
  form_request: {
    label: 'Form to complete',
    title: 'Navigate Wealth',
    body: 'You have been asked to complete a form. The link is in your email.',
    link: '/dashboard',
    audience: 'client',
  },
} as const satisfies Record<string, PushKindInfo>;

export type PushKind = keyof typeof PUSH_KINDS;

export function isPushKind(value: unknown): value is PushKind {
  return typeof value === 'string' && Object.hasOwn(PUSH_KINDS, value);
}

/** Label for a stored kind; an unknown key (an older deploy's) reads as itself. */
export function pushKindLabel(kind: string): string {
  return isPushKind(kind) ? PUSH_KINDS[kind].label : kind;
}

/** The platforms a device can register from. One Firebase token each. */
export const PUSH_PLATFORMS = ['web', 'android', 'ios'] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

export function isPushPlatform(value: unknown): value is PushPlatform {
  return typeof value === 'string' && (PUSH_PLATFORMS as readonly string[]).includes(value);
}

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) < 0x20 || value.charCodeAt(i) === 0x7f) return true;
  }
  return false;
}

/**
 * True when `link` is a path on the portal's own origin: it starts with one
 * `/`, not `//` (another host), and has no backslash or scheme a browser
 * could read as one.
 */
export function isSafePortalLink(link: unknown): link is string {
  return (
    typeof link === 'string' &&
    link.length <= 300 &&
    link.startsWith('/') &&
    !link.startsWith('//') &&
    !link.includes('\\') &&
    !hasControlCharacter(link)
  );
}
