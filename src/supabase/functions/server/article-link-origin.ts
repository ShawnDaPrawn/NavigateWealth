/**
 * Which of the site's two addresses an emailed link to an article starts with.
 *
 * The one without www keeps the link out of the installed app (SITE_ORIGIN_APEX).
 * But that address is kept up outside this repository, at the domain's registrar
 * and in Vercel (docs/runbooks/deployment.md), and in December 2026 nothing
 * answered there: every article emailed until then led to an error page. So it
 * is used only after it has shown the article itself, and www otherwise.
 */
import { SITE_ORIGIN, SITE_ORIGIN_APEX } from '../../../utils/siteOrigin.ts';
import { createModuleLogger } from './stderr-logger.ts';

const log = createModuleLogger('article-link-origin');

const WAIT_MS = 3_000;
const ASK_AGAIN_AFTER_MS = 10 * 60_000;

async function choose(articlePath: string): Promise<string> {
  let answered: string;
  try {
    const answer = await fetch(`${SITE_ORIGIN_APEX}${articlePath}`, {
      // Sending people on to www would hand the link to the app after all.
      redirect: 'manual',
      signal: AbortSignal.timeout(WAIT_MS),
    });
    const page = await answer.text();
    // A registrar's own page is a 200 as well.
    if (answer.status === 200 && page.includes('Navigate Wealth')) return SITE_ORIGIN_APEX;
    answered = `status ${answer.status}`;
  } catch (error) {
    answered = error instanceof Error ? error.name : 'no answer';
  }
  log.warn('The address without www does not show the website, so article links use www', {
    answered,
  });
  return SITE_ORIGIN;
}

let known: { origin: Promise<string>; until: number } | null = null;

/** One look serves a whole mailing. */
export function articleLinkOrigin(articlePath: string): Promise<string> {
  if (!known || known.until <= Date.now()) {
    known = { origin: choose(articlePath), until: Date.now() + ASK_AGAIN_AFTER_MS };
  }
  return known.origin;
}
