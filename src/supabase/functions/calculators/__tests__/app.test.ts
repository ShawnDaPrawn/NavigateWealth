/**
 * The `calculators` function: "Email me my report". What it refuses before
 * anything is counted, stored or sent; what it keeps and emails when the
 * inputs give an answer; and that the email says only what the calculator
 * says.
 *
 * Run: npx vitest run src/supabase/functions/calculators
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';

beforeAll(() => {
  vi.stubGlobal('Deno', { env: { get: () => undefined } });
});

vi.mock('../../server/stderr-logger.ts', () => {
  const quiet = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), success: vi.fn(), debug: vi.fn() };
  return { logger: quiet, createModuleLogger: () => quiet };
});
vi.mock('../../server/quality-issues-runtime-server.ts', () => ({
  scheduleRuntimeServerIssue: vi.fn(async () => undefined),
  readErrorBody: vi.fn(async (response: Response) => response.text()),
}));
vi.mock('../../server/email-core.ts', () => ({
  sendEmail: vi.fn(async () => {
    throw new Error('the test must pass its own sender');
  }),
  getFooterSettings: vi.fn(async () => null),
}));
vi.mock('../../server/rateLimiter.ts', () => ({ checkRateLimit: vi.fn() }));
vi.mock('../../server/submissions-service.ts', () => ({ submissionsService: {} }));

import { createCalculatorsApp, CALCULATORS_VERSION } from '../app';
import { FIRM_INBOX, type ReportRouteOptions } from '../report-route';
import { retirementPlannerCalculator } from '../../../../shared/calculators/retirement/retirementPlanner';
import type { EmailParams } from '../../server/email-core.ts';
import { PUBLIC_CALCULATOR_DEFINITIONS } from '../../../../shared/calculators/publicDefinitions';

function harness(overrides: Partial<ReportRouteOptions> = {}) {
  const counted: string[] = [];
  const saved: Array<Record<string, unknown>> = [];
  const sent: EmailParams[] = [];
  const app = createCalculatorsApp({
    allow: async (bucket, key) => {
      counted.push(`${bucket}:${key}`);
      return { allowed: true, resetAt: new Date(0) };
    },
    saveSubmission: async (input) => {
      saved.push(input as unknown as Record<string, unknown>);
      return { id: 'sub_123' };
    },
    sendEmail: async (params) => {
      sent.push(params);
      return true;
    },
    footer: async () => null,
    ...overrides,
  });
  const post = (body: unknown) =>
    app.request('/calculators/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.7' },
      body: JSON.stringify(body),
    });
  return { app, post, counted, saved, sent };
}

const REQUEST = {
  calculatorId: 'retirement',
  values: retirementPlannerCalculator.defaults,
  unanswered: [],
  name: 'Thandi Mokoena',
  email: 'Thandi@Example.co.za',
  consent: true,
};

describe('the calculators function', () => {
  it('answers its health probe', async () => {
    const response = await harness().app.request('/calculators/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: 'healthy',
      service: 'calculators',
      version: CALCULATORS_VERSION,
    });
  });

  it.each([
    ['nothing at all', {}, 400],
    ['no agreement to be contacted', { ...REQUEST, consent: false }, 400],
    ['a name that holds a link', { ...REQUEST, name: 'Visit https://spam.example' }, 400],
    ['an email address that is not one', { ...REQUEST, email: 'thandi' }, 400],
    ['a calculator that is not public', { ...REQUEST, calculatorId: 'living-annuity' }, 404],
    ['an input the calculator does not have', { ...REQUEST, values: { note: 'Buy now' } }, 400],
    [
      'an amount past any household',
      { ...REQUEST, values: { ...REQUEST.values, currentRetirementSavings: 1e15 } },
      400,
    ],
    [
      'an amount that is not a number',
      { ...REQUEST, values: { ...REQUEST.values, currentAge: 'forty' } },
      400,
    ],
    ['inputs that give no answer yet', { ...REQUEST, unanswered: ['currentAge'] }, 422],
  ])('refuses %s before counting, keeping or sending anything', async (_, body, status) => {
    const { post, counted, saved, sent } = harness();
    const response = await post(body);
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ success: false });
    expect([counted, saved, sent]).toEqual([[], [], []]);
  });

  it('tells a bot that fills the hidden field it worked, and does nothing', async () => {
    const { post, counted, saved, sent } = harness();
    const response = await post({ ...REQUEST, website: 'https://bot.example' });
    expect(response.status).toBe(200);
    expect([counted, saved, sent]).toEqual([[], [], []]);
  });

  it('keeps the report as a lead and emails it to the visitor, then the firm', async () => {
    const { post, counted, saved, sent } = harness();
    const response = await post(REQUEST);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, emailed: true });
    expect(counted).toEqual(['caller:198.51.100.7', 'email:thandi@example.co.za']);

    const answer = retirementPlannerCalculator.compute(retirementPlannerCalculator.defaults);
    expect(saved).toEqual([
      expect.objectContaining({
        type: 'calculator',
        sourceChannel: 'website_form',
        submitterName: 'Thandi Mokoena',
        submitterEmail: 'thandi@example.co.za',
        payload: expect.objectContaining({
          calculator: retirementPlannerCalculator.title,
          calculatorId: 'retirement',
          answer: answer.headline,
        }),
      }),
    ]);

    const [visitor, firm] = sent;
    expect(visitor).toMatchObject({ kind: 'calculator_report', to: 'thandi@example.co.za' });
    expect(visitor.subject).toBe(
      `Your ${retirementPlannerCalculator.title} report — Navigate Wealth`,
    );
    expect(visitor.html).toContain('Hi Thandi,');
    expect(visitor.text).toContain(answer.headline);
    expect(visitor.text).toContain('General information only — not personal financial advice.');
    expect(firm).toMatchObject({ kind: 'calculator_report_alert', to: FIRM_INBOX });
    expect(firm.html).toContain('id=sub_123');
    expect(firm.text).toContain('It has been emailed to them.');
  });

  it.each([...PUBLIC_CALCULATOR_DEFINITIONS.values()].map((c) => [c.id, c] as const))(
    'works out and emails the %s report from its worked example',
    async (id, calculator) => {
      const { post, saved, sent } = harness();
      const response = await post({ ...REQUEST, calculatorId: id, values: calculator.defaults });
      expect(response.status).toBe(200);
      const answer = calculator.compute(calculator.defaults);
      expect(saved[0]).toMatchObject({ payload: { calculatorId: id, answer: answer.headline } });
      expect(sent.map((email) => email.kind)).toEqual([
        'calculator_report',
        'calculator_report_alert',
      ]);
      expect(sent[0].subject).toBe(`Your ${calculator.title} report — Navigate Wealth`);
    },
  );

  it('writes every word of the email from the calculator, escaped', async () => {
    const { post, sent } = harness();
    await post({ ...REQUEST, name: "Thandi O'Neil & Co" });
    expect(sent[0].html).toContain('Hi Thandi,');
    const { post: postAgain, sent: sentAgain } = harness();
    await postAgain({ ...REQUEST, name: 'Jo&amp; Smith' });
    expect(sentAgain[0].html).toContain('Hi Jo&amp;amp;,');
  });

  it('still keeps the lead, and tells the firm, when the visitor email does not send', async () => {
    const { post, saved, sent } = harness({
      sendEmail: async (params) => {
        sent.push(params);
        return params.kind !== 'calculator_report';
      },
    });
    const response = await post(REQUEST);
    expect(await response.json()).toEqual({ success: true, emailed: false });
    expect(saved).toHaveLength(1);
    expect(sent[1].text).toContain('The email to them did not send.');
  });

  it('refuses a caller over the limit, saying when to try again, and keeps nothing', async () => {
    const { post, saved, sent } = harness({
      allow: async (bucket) => ({
        allowed: bucket === 'caller',
        resetAt: new Date(Date.now() + 30 * 60 * 1000),
      }),
    });
    const response = await post(REQUEST);
    expect(response.status).toBe(429);
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect([saved, sent]).toEqual([[], []]);
  });
});
