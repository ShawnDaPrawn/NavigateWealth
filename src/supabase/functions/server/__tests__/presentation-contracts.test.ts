import { expect, it } from 'vitest';
import { genericHtml, genericPdfFields } from '../quote-verticals/generic.ts';
import { riskHtml, riskPdfFields } from '../quote-verticals/risk.ts';
import { cleanHTML, postProcess } from '../publications-ai-postprocess.ts';

it('labels fallback product details consistently in the email and the PDF', () => {
  const data = { policyTerm: '10 years', optionalField: '' };
  expect(genericPdfFields(data)).toEqual([{ label: 'Policy Term', value: '10 years' }]);
  expect(genericHtml(data)).toContain('Policy Term:</strong> 10 years');
  expect(genericHtml(data)).not.toContain('Optional Field');
  expect(genericHtml({ optional: '' })).toBe('');
});

it('renders selected cover only and distinguishes monthly income from adviser assistance', () => {
  const data = {
    risk_needs: {
      income_protection: { selected: true, amount_per_month: 750 },
      life_cover: { selected: true, adviser_assist: true },
      disability: { selected: false, amount: 50000 },
    },
    personal_details: {
      occupation: 'Surveyor',
      smoker_status: 'non-smoker',
      income_net_monthly: 20000,
    },
  };
  const fields = riskPdfFields(data);
  expect(fields).toEqual(
    expect.arrayContaining([
      { label: 'Cover: Income Protection', value: expect.stringMatching(/750.* \/month/) },
      { label: 'Cover: Life Cover', value: 'Adviser assistance requested' },
      { label: 'Smoker Status', value: 'Non Smoker' },
    ]),
  );
  expect(fields.some((f) => f.label.includes('Disability'))).toBe(false);
  const email = riskHtml(data);
  for (const text of [
    'Income Protection',
    '750',
    ' /month',
    'Life Cover',
    'Adviser assistance requested',
    'Surveyor',
  ])
    expect(email).toContain(text);
  expect(email).not.toContain('Disability');
});

it.each(['["Invest today","Plan ahead"]', '1. "Invest today"\n2. Plan ahead'])(
  'normalises structured and numbered headline suggestions from %s',
  (raw) => {
    expect(postProcess('headline', raw, 42)).toEqual({
      action: 'headline',
      result: 'Invest today',
      suggestions: ['Invest today', 'Plan ahead'],
      tokensUsed: 42,
    });
  },
);

it('strips model fences without nesting existing paragraphs and splits unformatted prose', () => {
  expect(cleanHTML('```html\n<p>Review</p>\n```')).toBe('<p>Review</p>');
  expect(cleanHTML('One\n\nTwo')).toBe('<p>One</p>\n<p>Two</p>');
});
