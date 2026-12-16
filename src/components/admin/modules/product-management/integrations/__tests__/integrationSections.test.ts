/**
 * The product an integration page opens on: the one a provider page's
 * "Policy book" link asks for, when the provider offers it.
 */
import { describe, expect, it } from 'vitest';
import { openingCategory } from '../integrationSections';

describe('openingCategory', () => {
  const options = ['retirement_pre', 'investments_voluntary'];

  it('opens on the product the link asked for', () => {
    expect(openingCategory(options, 'investments_voluntary')).toBe('investments_voluntary');
  });

  it('opens on the first product otherwise', () => {
    expect(openingCategory(options, null)).toBe('retirement_pre');
    expect(openingCategory(options, 'medical_aid')).toBe('retirement_pre');
    expect(openingCategory([], 'medical_aid')).toBe('');
  });
});
