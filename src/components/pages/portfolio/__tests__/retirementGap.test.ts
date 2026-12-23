import { expect, it } from 'vitest';
import { retirementGap } from '../retirementGap';
it.each([0, 29, 59, 70, 89, 99])('identifies a projected shortfall at %s percent', (progress) => {
  const insight = retirementGap(progress);
  expect(insight?.description).toContain('projects ' + progress + '%');
  expect(insight?.title).toContain('below target');
});
it.each([100, 110, null, undefined, NaN])(
  'omits the warning for a met or unknown target (%s)',
  (progress) => {
    expect(retirementGap(progress)).toBeNull();
  },
);
