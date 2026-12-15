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
import type { CalculatorArea, CalculatorDefinition, CalculatorValues } from './types';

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

/**
 * The headings the public pages group the calculators under. The admin's
 * area names (CALCULATOR_AREAS) are an adviser's filing; these are the
 * question a visitor arrives with.
 */
const PUBLIC_AREA_LABELS: Record<CalculatorArea, string> = {
  retirement: 'Retirement',
  debt: 'Your home and cash flow',
  tax: 'Tax',
  investment: 'Saving and investing',
  risk: 'Protecting your family',
  estate: 'Your estate',
  utilities: 'Everyday tools',
};

export interface PublicCalculatorGroup {
  area: CalculatorArea;
  label: string;
  calculators: PublicCalculator[];
}

/**
 * The calculators by planning area, the areas in the order their first
 * calculator appears in public-calculators.json, so the file orders both.
 */
export function groupPublicCalculators(
  calculators: ReadonlyArray<PublicCalculator>,
): PublicCalculatorGroup[] {
  const groups: PublicCalculatorGroup[] = [];
  for (const calculator of calculators) {
    const area = calculator.definition.area;
    const group = groups.find((candidate) => candidate.area === area);
    if (group) group.calculators.push(calculator);
    else groups.push({ area, label: PUBLIC_AREA_LABELS[area], calculators: [calculator] });
  }
  return groups;
}

/**
 * The few calculators a calculator's page suggests next: those in its own
 * planning area first, then the rest, in the order of public-calculators.json.
 */
export function relatedPublicCalculators(id: string, count = 3): PublicCalculator[] {
  const self = findPublicCalculator(id);
  const others = PUBLIC_CALCULATORS.filter((calculator) => calculator.id !== id);
  const near = others.filter((calculator) => calculator.definition.area === self?.definition.area);
  const far = others.filter((calculator) => !near.includes(calculator));
  return [...near, ...far].slice(0, count);
}
