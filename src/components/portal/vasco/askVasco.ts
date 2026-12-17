/**
 * Ask Vasco from any portal page (design: `VascoAsk`): a question goes to
 * Vasco's page, ready to send; a few words find the portal page they name.
 *
 * Nothing here answers anything: the questions are prompts the client can
 * pick, and the destinations are the portal's own pages.
 */

export interface PortalDestination {
  label: string;
  path: string;
  /** Words a client might type for it, beyond its label. */
  words: string;
}

export const PORTAL_DESTINATIONS: PortalDestination[] = [
  { label: 'Home', path: '/dashboard', words: 'home plan overview summary report' },
  {
    label: 'Policies',
    path: '/products-services-dashboard',
    words:
      'policies policy cover life disability retirement investment schedule premium quote instruction',
  },
  {
    label: 'Documents',
    path: '/transactions-documents',
    words: 'documents tax certificate statement schedule download',
  },
  { label: 'Messages', path: '/communication', words: 'messages inbox adviser email meeting' },
  { label: 'Signatures', path: '/e-signatures', words: 'sign signature signing form' },
  { label: 'Profile', path: '/profile', words: 'profile personal details contact address' },
  {
    label: 'Family',
    path: '/profile?tab=family',
    words: 'family spouse children child dependants dependents',
  },
  {
    label: 'Budget',
    path: '/profile?tab=budgeting',
    words: 'budget spending expenses income needs wants savings',
  },
  { label: 'Bank accounts', path: '/profile?tab=banking', words: 'bank account debit order' },
  {
    label: 'What you own and owe',
    path: '/profile?tab=assets',
    words: 'assets liabilities debt loan bond property net worth',
  },
  { label: 'Risk profile', path: '/profile?tab=risk', words: 'risk profile appetite' },
  {
    label: 'Sign-in and security',
    path: '/security',
    words: 'password security two-step 2fa sign-in login email',
  },
];

const tokens = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .filter((t) => t.length >= 3);

/** The portal pages a client's words name, best first. */
export function matchDestinations(query: string, limit = 4): PortalDestination[] {
  const asked = tokens(query);
  if (asked.length === 0) return [];
  return PORTAL_DESTINATIONS.map((d) => {
    const known = tokens(`${d.label} ${d.words}`);
    const hits = asked.filter((a) => known.some((k) => k.startsWith(a) || a.startsWith(k))).length;
    return { d, hits };
  })
    .filter(({ hits }) => hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, limit)
    .map(({ d }) => d);
}

const QUESTIONS: Array<[prefix: string, questions: string[]]> = [
  [
    '/products-services',
    [
      'Which policy pays if I cannot work?',
      'Who gets paid if I die?',
      'Am I paying too much for cover?',
    ],
  ],
  [
    '/transactions-documents',
    ['Which documents do I need for my tax return?', 'What is waiting for my signature?'],
  ],
  ['/profile', ['Is my budget on track?', 'How does my family change what cover I need?']],
  [
    '/dashboard',
    [
      'Am I saving enough to retire?',
      'What happens to my family if I die tomorrow?',
      'What am I paying in fees?',
    ],
  ],
];

const GENERAL = ['Am I saving enough to retire?', 'What happens to my family if I die tomorrow?'];

/** Questions worth asking from the page the client is on. */
export function questionsFor(pathname: string): string[] {
  return QUESTIONS.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? GENERAL;
}

/** The longest question Vasco's page takes from a link. */
export const ASK_LIMIT = 500;

export function askVascoPath(question: string): string {
  return `/ai-advisor?ask=${encodeURIComponent(question.trim().slice(0, ASK_LIMIT))}`;
}

/** True when "/" should open the bar: not while the client is typing. */
export function opensAskVasco(event: {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  target: EventTarget | null;
}): boolean {
  if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return false;
  const el = event.target as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return true;
  return !el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
}
