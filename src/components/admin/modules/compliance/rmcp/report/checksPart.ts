/**
 * What screening and the adverse media check came to, as the finished report
 * words it. Part of `buildReportModel`, so the pages on screen and the PDF say
 * the same.
 */
import {
  LIST_TYPE_LABELS,
  comparedWith,
  handSearch,
  listInWords,
  mediaOutcome,
  pepConfirmed,
  sanctionsChecked,
  sanctionsConfirmed,
  scoreAnswers,
  type AdverseMedia,
  type MediaFinding,
  type RiskReport,
  type RmcpFramework,
} from '../../../../../../shared/compliance';
import { formatDate, formatDateTime } from '../../format';
import type { ReportModel } from './reportModel';

type Tile = ReportModel['tiles'][number];

const sum = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function sanctionsTile(report: RiskReport): Tile {
  const label = 'Sanctions';
  if (sanctionsConfirmed(report)) return { label, value: 'Match confirmed', tone: 'bad' };
  if (report.screening?.hits.some((h) => h.decision === 'open')) {
    return { label, value: 'Decision pending', tone: 'warn' };
  }
  return sanctionsChecked(report)
    ? { label, value: 'Clear', tone: 'ok' }
    : { label, value: 'Not screened', tone: 'warn' };
}

/**
 * A colleague's own answer needs no approval and sets no rating, so nothing
 * else on the report carries it.
 */
const colleagueIsExposed = (report: RiskReport, framework: RmcpFramework) =>
  report.subjectKind === 'staff' &&
  framework.factors
    .flatMap((f) => f.questions)
    .some(
      (q) =>
        /politically exposed/i.test(q.text) && (q.answers[report.answers[q.id]]?.points ?? 0) > 0,
    );

export function exposureTile(report: RiskReport, framework: RmcpFramework): Tile {
  const label = 'Politically exposed';
  if (pepConfirmed(report) || colleagueIsExposed(report, framework)) {
    return { label, value: ['Yes', report.pepCategory].filter(Boolean).join(': '), tone: 'warn' };
  }
  const { answered, questions } = scoreAnswers(framework, report.answers);
  // Only a report that was stopped can leave the question open.
  return report.status === 'stopped' && answered < questions
    ? { label, value: 'Not answered', tone: 'na' }
    : { label, value: 'No', tone: 'ok' };
}

export function mediaTile(media: AdverseMedia): Tile {
  const label = 'Adverse media';
  if (media.status !== 'done') {
    return { label, value: media.status === 'skipped' ? 'Skipped' : 'Not run', tone: 'na' };
  }
  switch (mediaOutcome(media)) {
    case 'relevant': {
      const relevant = media.findings.filter((f) => f.decision === 'relevant').length;
      return { label, value: `${relevant} relevant`, tone: 'warn' };
    }
    case 'waiting':
      return { label, value: 'Decision pending', tone: 'warn' };
    case 'not_said':
      return { label, value: 'Searched by hand', tone: 'na' };
    default:
      return { label, value: 'Nothing adverse', tone: 'ok' };
  }
}

/** The lists, the decisions on what they returned, and the sentence under them. */
export function screeningPart(
  report: RiskReport,
  entityKind: ReportModel['entityKind'],
): Pick<ReportModel, 'lists' | 'decisions' | 'screeningNote'> {
  const run = report.screening;
  if (!run) {
    return { lists: [], decisions: [], screeningNote: 'Screening was not run on this report.' };
  }
  const listName = new Map(run.lists.map((l) => [l.listId, l.name]));
  const parties = run.screened ?? [];
  const open = run.hits.filter((h) => h.decision === 'open').length;
  const who =
    entityKind && parties.length
      ? `The ${entityKind} and ${sum(parties.length - 1, 'related person', 'related people')} were screened`
      : 'Screened';
  const outcome = open
    ? ` ${sum(open, 'possible match is', 'possible matches are')} still waiting for a decision.`
    : run.hits.length
      ? ' Every possible match was decided by a person.'
      : run.lists.some((l) => l.entries > 0)
        ? ' No possible matches came back.'
        : '';
  return {
    lists: run.lists.map((list) => {
      const { text, tone } = listInWords(list, run.hits);
      return {
        name: list.name,
        type: LIST_TYPE_LABELS[list.type] ?? list.type,
        version: formatDate(list.versionDate),
        entries: list.entries.toLocaleString('en-ZA').replace(/[,\u00A0\u202F]/g, ' '),
        result: text,
        tone,
      };
    }),
    decisions: run.hits.map((hit) => ({
      entry:
        hit.entryName +
        (hit.matchedName && hit.matchedName !== hit.entryName
          ? ` (listed as ${hit.matchedName})`
          : '') +
        // A company or trust report says whom each match is about.
        (hit.concerns ? ` · about ${hit.concerns.name} (${hit.concerns.role.toLowerCase()})` : ''),
      list: listName.get(hit.listId) ?? LIST_TYPE_LABELS[hit.listType] ?? '',
      similarity: `${Math.round(hit.score)}%`,
      decision:
        hit.decision === 'confirmed'
          ? 'Same person: match confirmed'
          : hit.decision === 'cleared'
            ? 'Not the same person: ruled out'
            : 'Waiting for a decision',
      reason: hit.reason || '–',
      by: hit.decidedBy
        ? `${hit.decidedBy}${hit.decidedAt ? ', ' + formatDate(hit.decidedAt) : ''}`
        : '–',
      tone:
        hit.decision === 'cleared'
          ? 'ok'
          : hit.decision === 'confirmed' && hit.listType === 'sanctions'
            ? 'bad'
            : 'warn',
    })),
    screeningNote: `${who} on ${formatDateTime(run.ranAt)} by ${run.ranBy || 'unknown'} ${comparedWith(run.lists)}.${outcome}`,
  };
}

const VIEW: Record<MediaFinding['aiView'], string> = {
  relevant: 'May be relevant',
  possibly: 'Possibly relevant',
  not_adverse: 'Not adverse',
  by_hand: 'Found by hand',
};

const HAND_STATUS: Record<ReturnType<typeof mediaOutcome>, string> = {
  relevant: 'Searched by hand, something relevant found',
  waiting: 'Searched by hand, waiting for a decision',
  clear: 'Searched by hand, nothing adverse found',
  not_said: 'Searched by hand',
};

/** Which check was done, by whom, and what a person decided on its results. */
export function mediaPart(
  media: AdverseMedia,
  /** What a skipped check is called, and who signed when nobody is named on it. */
  { skipped, signedBy }: { skipped: string; signedBy: string },
): ReportModel['media'] {
  const by = media.ranBy || 'unknown';
  const said = handSearch(media);
  const count = media.findings.length;
  const [status, note] = said
    ? [
        HAND_STATUS[mediaOutcome(media)],
        // A result found by hand carries the words itself, in the table above.
        `By ${by} on ${formatDate(media.ranAt)}${count ? '.' : `: ${said}`}`,
      ]
    : media.status === 'done'
      ? [
          count ? `${sum(count, 'result', 'results')} reviewed` : 'Nothing found',
          `Searched on ${formatDate(media.ranAt)} by ${by}. The search is AI-assisted: it sorts what it finds on the web, and a person made each decision shown here.`,
        ]
      : media.status === 'skipped'
        ? [
            'Skipped',
            `${skipped} Skipped by ${media.ranBy || signedBy}${media.skipReason ? ': ' + media.skipReason : '.'}`,
          ]
        : media.status === 'unavailable'
          ? ['Could not run', `The check could not run${media.error ? ': ' + media.error : '.'}`]
          : ['Not run', 'No adverse media check was run on this report.'];
  return {
    status,
    note,
    findings: media.findings.map((f) => ({
      source: [f.source, formatDate(f.date)].filter((s) => s && s !== '–').join(', '),
      what: f.title + (f.summary ? '. ' + f.summary : ''),
      aiView: VIEW[f.aiView] ?? VIEW.possibly,
      decision:
        f.decision === 'relevant'
          ? `Relevant${f.decidedBy ? ' · ' + f.decidedBy : ''}`
          : f.decision === 'dismissed'
            ? `Not relevant${f.decidedBy ? ' · ' + f.decidedBy : ''}`
            : f.aiView === 'not_adverse'
              ? 'No decision needed'
              : 'Waiting for a decision',
    })),
  };
}
