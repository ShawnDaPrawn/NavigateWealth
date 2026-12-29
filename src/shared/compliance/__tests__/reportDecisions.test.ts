import { describe, expect, it } from 'vitest';
import { SENT_BACK, ratingChange, sentBack } from '../reportDecisions';
import type { ReportEvent, RiskReport } from '../riskReport';
import { defaultRmcpConfig } from '../rmcpDefaults';
import { scoreAnswers, type RmcpAnswers } from '../rmcp';

const framework = defaultRmcpConfig().frameworks.individual;
const questions = framework.factors.flatMap((f) => f.questions);

/** Every question answered with its lowest-risk answer. */
const lowest: RmcpAnswers = Object.fromEntries(
  questions.map((q) => [
    q.id,
    q.answers.findIndex(
      (a) => a.points === Math.min(...q.answers.map((x) => x.points)) && !a.alwaysHigh,
    ),
  ]),
);

const finished = (over: Partial<RiskReport> = {}) => ({
  answers: lowest,
  manualBand: '' as const,
  adverseMedia: {
    status: 'not_run' as const,
    skipReason: '',
    ranAt: '',
    ranBy: '',
    findings: [],
    error: '',
  },
  screening: null,
  band: 'low' as const,
  note: 'The adviser’s note',
  finalisedBy: 'The Adviser',
  approvedBy: 'The Approver',
  approvalNote: 'The approver’s note',
  ...over,
});

describe('who changed a rating, and why', () => {
  it('starts from answers that rate low', () => {
    expect(scoreAnswers(framework, lowest).band).toBe('low');
  });

  it('is nobody while the rating is the one the RMCP gives', () => {
    expect(ratingChange(finished(), framework)).toBeNull();
  });

  it('is the adviser who raised it, also when somebody else approved the report', () => {
    expect(ratingChange(finished({ manualBand: 'high', band: 'high' }), framework)).toEqual({
      from: 'low',
      to: 'high',
      how: 'raised',
      by: 'The Adviser',
      reason: 'The adviser’s note',
    });
  });

  it('is the approver who changed what the adviser signed, with the approver’s reason', () => {
    expect(ratingChange(finished({ manualBand: 'high', band: 'medium' }), framework)).toEqual({
      from: 'low',
      to: 'medium',
      how: 'raised',
      by: 'The Approver',
      reason: 'The approver’s note',
    });
    expect(ratingChange(finished({ band: 'medium' }), framework)).toMatchObject({
      by: 'The Approver',
      reason: 'The approver’s note',
    });
  });

  it('is nobody again when the approver went back to the rating the RMCP gives', () => {
    expect(ratingChange(finished({ manualBand: 'high', band: 'low' }), framework)).toBeNull();
  });

  it('is nobody when a rule of the RMCP lifted the rating, not a person', () => {
    const media = {
      ...finished().adverseMedia,
      status: 'done' as const,
      findings: [
        {
          id: 'f1',
          title: 'Convicted',
          source: '',
          date: '',
          url: '',
          summary: '',
          aiView: 'relevant' as const,
          decision: 'relevant' as const,
          decidedBy: 'The Adviser',
        },
      ],
    };
    expect(ratingChange(finished({ adverseMedia: media, band: 'high' }), framework)).toBeNull();
    // An approver who lowers it has changed it.
    expect(
      ratingChange(finished({ adverseMedia: media, band: 'medium' }), framework),
    ).toMatchObject({ from: 'high', how: 'lowered', by: 'The Approver' });
  });
});

describe('a report that came back from the approver', () => {
  const event = (what: string, by = 'The Approver', at = '2026-11-21T10:00:00Z'): ReportEvent => ({
    at,
    by,
    what,
  });

  it('says who sent it back, when, and what they asked for', () => {
    const history = [
      event('Report started', 'The Adviser'),
      event('Sent for approval', 'The Adviser'),
      event(`${SENT_BACK}The proof of address is missing`),
      event('Risk questions answered', 'The Adviser'),
    ];
    expect(sentBack({ status: 'draft', history })).toEqual({
      by: 'The Approver',
      at: '2026-11-21T10:00:00Z',
      note: 'The proof of address is missing',
    });
  });

  it('gives the latest reason when it came back twice', () => {
    const history = [
      event(`${SENT_BACK}First reason`),
      event('Sent for approval', 'The Adviser'),
      event(`${SENT_BACK}Second reason`, 'Another Approver', '2026-11-22T10:00:00Z'),
    ];
    expect(sentBack({ status: 'draft', history })).toMatchObject({
      by: 'Another Approver',
      note: 'Second reason',
    });
  });

  it('is over once it has been sent for approval again, and never was for a new draft', () => {
    const history = [
      event(`${SENT_BACK}First reason`),
      event('Sent for approval', 'The Adviser'),
      event('Approved: all in order'),
    ];
    expect(sentBack({ status: 'awaiting_approval', history: history.slice(0, 2) })).toBeNull();
    expect(sentBack({ status: 'finalised', history })).toBeNull();
    expect(sentBack({ status: 'draft', history: [event('Report started')] })).toBeNull();
  });
});
