import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { PortalProviderFlow } from '../../../types';
import { usePortalFieldSelectors } from '../usePortalFieldSelectors';

const saved = {
  sourceHeader: 'Premium',
  selector: '.original',
  labels: ['Monthly cost'],
  attribute: 'value',
};
const flow = { extraction: { fields: [saved] } } as PortalProviderFlow;

it('can start from a saved flow before bindings arrive and ignores blank columns', () => {
  const { result, rerender } = renderHook(
    (provider?: PortalProviderFlow) => usePortalFieldSelectors([], provider),
    { initialProps: undefined as PortalProviderFlow | undefined },
  );
  expect(result.current.buildProviderFallbackFields()).toEqual([]);
  rerender(flow);
  expect(result.current.fieldSelectors).toEqual([saved]);
  act(() =>
    result.current.setFieldSelectors([
      { ...saved, selector: '  ' },
      { sourceHeader: ' ', selector: '.skip' },
    ]),
  );
  rerender({ ...flow });
  expect(result.current.buildProviderFallbackFields()).toMatchObject([
    { columnName: 'Premium', selector: '' },
  ]);
});

it('preserves an edited selector when the same mapping is reloaded without a provider flow', () => {
  const mapping = [{ targetFieldId: 'plan', columnName: 'Plan' }];
  const { result, rerender } = renderHook((fields) => usePortalFieldSelectors(fields), {
    initialProps: mapping,
  });
  act(() => result.current.updateFieldSelector(0, '.new'));
  rerender([...mapping]);
  expect(result.current.buildProviderFallbackFields()).toMatchObject([
    { selector: '.new', targetFieldId: 'plan' },
  ]);
});
