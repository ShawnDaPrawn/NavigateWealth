import { expect, it } from 'vitest';
import { cleanHTML, postProcess } from '../publications-ai-postprocess.ts';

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
