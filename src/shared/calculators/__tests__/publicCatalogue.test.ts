/**
 * The public calculators list (public-calculators.json) against the
 * calculators that exist and the pages the build prerenders.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import data from '../public-calculators.json';
import { CALCULATORS, findCalculator } from '../catalogue';
import { PUBLIC_CALCULATOR_DEFINITIONS } from '../publicDefinitions';
import { openingInputs } from '../types';
import { readScreen } from '../screen';
import {
  PUBLIC_CALCULATORS,
  PUBLIC_CALCULATORS_PATH,
  findPublicCalculator,
  isPublicCalculator,
  publicCalculatorPath,
} from '../publicCatalogue';
// Plain-JS build script module (no type declarations).
import * as seoStaticData from '../../../../scripts/seo/seo-static-data.mjs';

const { publicSeoRoutes } = seoStaticData as unknown as {
  publicSeoRoutes: Array<{ path: string; title: string; ogImage?: string }>;
};

describe('public calculators', () => {
  it('lists only calculators that exist, each once', () => {
    const ids = data.calculators.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(CALCULATORS.some((calculator) => calculator.id === id)).toBe(true);
    }
    expect(PUBLIC_CALCULATORS.map((calculator) => calculator.id)).toEqual(ids);
  });

  it('gives the server the same definitions, by the same ids', () => {
    expect([...PUBLIC_CALCULATOR_DEFINITIONS.keys()]).toEqual(data.calculators.map((c) => c.id));
    for (const [id, definition] of PUBLIC_CALCULATOR_DEFINITIONS) {
      expect(definition).toBe(findCalculator(id));
    }
  });

  it('is told apart from the calculators that stay in the admin', () => {
    for (const calculator of CALCULATORS) {
      const listed = data.calculators.some((entry) => entry.id === calculator.id);
      expect(isPublicCalculator(calculator.id)).toBe(listed);
      expect(findPublicCalculator(calculator.id) !== undefined).toBe(listed);
    }
    expect(findPublicCalculator(undefined)).toBeUndefined();
  });

  it('prerenders the index and every calculator, with its own share picture', () => {
    const paths = [PUBLIC_CALCULATORS_PATH, ...PUBLIC_CALCULATORS.map((c) => c.path)];
    for (const path of paths) {
      const route = publicSeoRoutes.find((candidate) => candidate.path === path);
      expect(route, path).toBeDefined();
      expect(route!.ogImage, path).toBeDefined();
      expect(existsSync(join(process.cwd(), 'public', route!.ogImage!)), path).toBe(true);
    }
    expect(publicCalculatorPath('retirement')).toBe('/calculators/retirement');
  });

  it.each(PUBLIC_CALCULATORS.map((calculator) => [calculator.id, calculator] as const))(
    '%s opens with no figures and answers its worked example',
    (_id, calculator) => {
      const { definition } = calculator;
      expect(readScreen(definition, openingInputs(definition)).noFigures).toBe(true);
      const worked = readScreen(definition, { values: definition.defaults, unanswered: [] });
      expect(worked.problem).toBeNull();
      expect(worked.result?.headline).toBeTruthy();
    },
  );
});
