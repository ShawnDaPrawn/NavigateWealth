/**
 * Fact sheets a visitor may open but this server may not read.
 *
 * A site can say so in two ways:
 * - its `robots.txt` asks automated readers to leave the file alone. Allan
 *   Gray's does, for the sheets it holds for other managers;
 * - its terms forbid copying what is on it (`TERMS_FORBID_COPYING`).
 *
 * The fund keeps its link and shows no figures from it
 * (docs/architecture/fund-library.md, "Sheets that are only linked").
 */
import { fetchLinkedBytes } from '../server/kb-link-fetcher.ts';

/** Sites whose terms of use forbid copying or displaying their content without consent. */
const TERMS_FORBID_COPYING = new Set([
  'bcis.co.za',
  'www.bcis.co.za',
  'wealth.momentum.co.za',
  'www.discovery.co.za',
  'www.oldmutualinvest.com', // allows it for personal, non-commercial use only
]);

export const TERMS_NOTE =
  'Linked, not read: this site’s terms do not allow its content to be copied, so the fund shows the link without figures from it.';
export const ROBOTS_NOTE =
  'Linked, not read: this site asks automated readers not to open the file. Add the figures by hand.';

/** The name this server's download gives itself (`kb-link-fetcher.ts`). */
const OUR_AGENT = 'knowledgeindexer';
/** A site's rules are asked for again after this long. */
const RULES_KEPT_MS = 60 * 60 * 1000;
/** As much of a robots.txt as is read (RFC 9309 asks for at least 500 KiB). */
const ROBOTS_MAX_CHARS = 512 * 1024;

export interface RobotsRule {
  allow: boolean;
  path: string;
}

/** Percent-escapes as the characters they stand for, so both spellings compare equal. */
function plain(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** The rules that apply to this server: those naming it, else those for everyone. */
export function robotsRules(text: string): RobotsRule[] {
  const everyone: RobotsRule[] = [];
  const ours: RobotsRule[] = [];
  let named = false;
  let agents: string[] = [];
  let inRules = true;
  for (const raw of text.slice(0, ROBOTS_MAX_CHARS).split(/\r\n|\r|\n/)) {
    const line = raw.split('#')[0];
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === 'user-agent') {
      if (inRules) agents = [];
      inRules = false;
      agents.push(value.toLowerCase());
      if (value.toLowerCase() === OUR_AGENT) named = true;
    } else if (field === 'allow' || field === 'disallow') {
      inRules = true;
      if (!value) continue; // "Disallow:" with nothing after it forbids nothing.
      const rule = { allow: field === 'allow', path: plain(value) };
      if (agents.includes('*')) everyone.push(rule);
      if (agents.includes(OUR_AGENT)) ours.push(rule);
    }
  }
  return named ? ours : everyone;
}

/** Whether a rule's path, with its `*` and closing `$`, covers `path`. */
function covers(rulePath: string, path: string): boolean {
  const toEnd = rulePath.endsWith('$');
  const [start, ...rest] = (toEnd ? rulePath.slice(0, -1) : rulePath).split('*');
  if (!path.startsWith(start)) return false;
  let at = start.length;
  const last = toEnd ? rest.pop() : undefined;
  for (const part of rest) {
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  if (!toEnd) return true;
  if (last === undefined) return at === path.length;
  return path.length - last.length >= at && path.endsWith(last);
}

/** The longest rule that covers the address decides; an allow wins a tie. */
export function robotsAllow(rules: readonly RobotsRule[], url: string): boolean {
  const { pathname, search } = new URL(url);
  const path = plain(pathname + search);
  let winner: RobotsRule | null = null;
  for (const rule of rules) {
    if (!covers(rule.path, path)) continue;
    const longer = rule.path.length - (winner?.path.length ?? -1);
    if (longer > 0 || (longer === 0 && rule.allow)) winner = rule;
  }
  return winner?.allow ?? true;
}

async function fetchRobots(origin: string): Promise<string> {
  const { bytes } = await fetchLinkedBytes(`${origin}/robots.txt`);
  return new TextDecoder().decode(bytes);
}

/**
 * Whether a site's `robots.txt` lets this server request an address. Each
 * site's rules are kept for an hour. A site with no robots.txt, or one that
 * cannot be fetched, sets no rules.
 */
export function createRobotsCheck(
  robots: (origin: string) => Promise<string> = fetchRobots,
  clock: () => number = Date.now,
): (url: string) => Promise<boolean> {
  const kept = new Map<string, { until: number; rules: Promise<RobotsRule[]> }>();
  return async (url) => {
    let address: URL;
    try {
      address = new URL(url);
    } catch {
      return true; // Not an address: the download says so in its own words.
    }
    let site = kept.get(address.origin);
    if (!site || site.until <= clock()) {
      const rules = robots(address.origin).then(robotsRules, () => []);
      site = { until: clock() + RULES_KEPT_MS, rules };
      kept.set(address.origin, site);
    }
    return robotsAllow(await site.rules, url);
  };
}

const termsForbidCopying = (url: string): boolean =>
  URL.canParse(url) && TERMS_FORBID_COPYING.has(new URL(url).hostname);

/** Why the sheet at a link may not be read, or null if it may. */
export function createLinkOnlyCheck(
  robots?: (origin: string) => Promise<string>,
  clock?: () => number,
): (url: string) => Promise<string | null> {
  const allowed = createRobotsCheck(robots, clock);
  return async (url) => {
    if (termsForbidCopying(url)) return TERMS_NOTE;
    return (await allowed(url)) ? null : ROBOTS_NOTE;
  };
}
