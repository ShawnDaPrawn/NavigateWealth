/**
 * The calculators the service pages link to: each a public calculator, on a
 * service page that exists, with the cards' words from the same file as the
 * calculator pages.
 */
import { describe, expect, it } from 'vitest';
import { PUBLIC_CALCULATORS, findPublicCalculator } from '../../shared/calculators/publicCatalogue';
import { SERVICE_BOARDS } from '../pages/serviceBoards';
import { SERVICE_CALCULATORS, serviceCalculators } from '../sections/serviceCalculators';

describe('service page calculators', () => {
  it('names only service pages that exist and calculators that are public, each once', () => {
    for (const [seoKey, ids] of Object.entries(SERVICE_CALCULATORS)) {
      expect(SERVICE_BOARDS[seoKey], seoKey).toBeDefined();
      expect(new Set(ids).size, seoKey).toBe(ids.length);
      for (const id of ids) expect(findPublicCalculator(id), `${seoKey}: ${id}`).toBeDefined();
    }
  });

  it('gives each card the calculator page and words the calculators index uses', () => {
    for (const seoKey of Object.keys(SERVICE_CALCULATORS)) {
      for (const card of serviceCalculators(seoKey)) {
        const calculator = PUBLIC_CALCULATORS.find((candidate) => candidate.id === card.id)!;
        expect(card).toEqual({ id: calculator.id, path: calculator.path, card: calculator.card });
      }
    }
  });

  it('links Medical Aid, and a page it does not know, to none', () => {
    expect(serviceCalculators('medical-aid')).toEqual([]);
    expect(serviceCalculators('no-such-page')).toEqual([]);
  });
});
