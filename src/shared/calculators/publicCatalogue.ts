/**
 * The calculators the public website offers, logged out, at /calculators.
 *
 * The list and each page's search and share copy live in
 * public-calculators.json, which the build's prerender
 * (scripts/seo/seo-static-data.mjs) reads too, so the pages crawlers see and
 * the pages the app draws are the same pages. Every id must be a calculator
 * in CALCULATORS; publicCalculators.test.ts checks it.
 *
 * Which calculators are public is a choice: those a visitor searches for,
 * whose answer leads naturally to a conversation with an adviser, and which
 * read least like personal advice. The rest stay in the admin.
 */
import data from './public-calculators.json';
import { findCalculator } from './catalogue';
import type { CalculatorDefinition, CalculatorValues } from './types';

export interface PublicShareCard {
  kicker: string;
  title: string;
  accent: string;
  lead: string;
}

export interface PublicCalculatorPage {
  path: string;
  title: string;
  description: string;
  keywords: string;
  shareTitle: string;
  shareDescription: string;
  ogImage: string;
  card: PublicShareCard;
}

export interface PublicCalculator extends PublicCalculatorPage {
  id: string;
  definition: CalculatorDefinition<CalculatorValues>;
}

export const PUBLIC_CALCULATORS_PATH = data.index.path;

/** The index page, /calculators. */
export const PUBLIC_CALCULATORS_INDEX: PublicCalculatorPage = data.index;

/** The page of one public calculator. */
export function publicCalculatorPath(id: string): string {
  return `${PUBLIC_CALCULATORS_PATH}/${id}`;
}

/** Its share picture, drawn by scripts/seo/generate-share-images.mjs. */
export function publicCalculatorShareImage(id: string): string {
  return `/brand-assets/share/calculator-${id}.png`;
}

export const PUBLIC_CALCULATORS: ReadonlyArray<PublicCalculator> = data.calculators.flatMap(
  (entry) => {
    const definition = findCalculator(entry.id);
    if (!definition) return [];
    return [
      {
        ...entry,
        path: publicCalculatorPath(entry.id),
        ogImage: publicCalculatorShareImage(entry.id),
        definition,
      },
    ];
  },
);

export function findPublicCalculator(id: string | undefined): PublicCalculator | undefined {
  return PUBLIC_CALCULATORS.find((calculator) => calculator.id === id);
}

export function isPublicCalculator(id: string): boolean {
  return PUBLIC_CALCULATORS.some((calculator) => calculator.id === id);
}
