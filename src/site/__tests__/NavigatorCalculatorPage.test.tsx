/**
 * The public calculators, logged out: /calculators and /calculators/:id,
 * reached through the routes the app declares.
 *
 * Covers what a visitor relies on: every public calculator opens empty and
 * waits for their figures, gives the same answer as the calculator itself
 * once they are in, starts again empty, and never puts a figure in the
 * address; and an id the site does not publish is a page not found.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import {
  startsEmpty,
  type CalculatorDefinition,
  type CalculatorValues,
} from '../../shared/calculators/types';

vi.mock('../design', () => ({ SITE_DESIGN: 'navigator', resolveSiteDesign: () => 'navigator' }));

const { NavigatorCalculatorPage } = await import('../pages/NavigatorCalculatorPage');
const { NavigatorCalculatorsPage } = await import('../pages/NavigatorCalculatorsPage');
const { PUBLIC_CALCULATORS, publicCalculatorPath } =
  await import('../../shared/calculators/publicCatalogue');
const { formatCalculatorNumber } = await import('../../shared/calculators/format');

/** Every route path declared in src/app/AppRoutes.tsx. */
const SERVED_ROUTES = new Set(
  [
    ...readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '../../app/AppRoutes.tsx'),
      'utf8',
    ).matchAll(/path="([^"]+)"/g),
  ].map((m) => m[1]),
);

let location = { pathname: '', search: '', hash: '' };
function WhereAmI() {
  location = useLocation();
  return null;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <WhereAmI />
      <Routes>
        <Route path="/calculators" element={<NavigatorCalculatorsPage />} />
        <Route path="/calculators/:id" element={<NavigatorCalculatorPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

/** Types the calculator's worked example into the inputs that open empty. */
function enterExample(calculator: CalculatorDefinition<CalculatorValues>): void {
  for (const field of calculator.fields) {
    if (!startsEmpty(field)) continue;
    const input = screen.queryByLabelText(field.label);
    if (!input) continue;
    fireEvent.change(input, { target: { value: String(calculator.defaults[field.key]) } });
  }
}

afterEach(() => {
  cleanup();
  document.getElementById('seo-structured-data')?.remove();
});

describe('public calculator routes', () => {
  it('the app serves /calculators and /calculators/:id', () => {
    expect(SERVED_ROUTES.has('/calculators')).toBe(true);
    expect(SERVED_ROUTES.has('/calculators/:id')).toBe(true);
  });
});

describe('/calculators', () => {
  it('links to every public calculator, and only those', () => {
    renderAt('/calculators');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Calculators');
    const list = screen.getByRole('heading', { name: 'Choose a calculator' }).closest('section')!;
    const hrefs = within(list)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));
    expect(hrefs).toEqual(PUBLIC_CALCULATORS.map((calculator) => calculator.path));
  });

  it('offers a consultation', () => {
    renderAt('/calculators');
    expect(
      screen.getByRole('link', { name: 'Schedule a Free Consultation' }).getAttribute('href'),
    ).toBe('/schedule-consultation');
  });
});

describe.each(PUBLIC_CALCULATORS.map((calculator) => [calculator.id, calculator] as const))(
  '/calculators/%s',
  (_id, calculator) => {
    const { definition } = calculator;

    it('opens empty, says it is general information, and works nothing out', () => {
      renderAt(publicCalculatorPath(calculator.id));
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
        `${calculator.card.title} ${calculator.card.accent}`,
      );
      expect(
        screen.getByText('General information only — not personal financial advice.'),
      ).toBeTruthy();
      expect(screen.getByRole('heading', { name: 'No figures yet' })).toBeTruthy();
      for (const field of definition.fields.filter(startsEmpty)) {
        const input = screen.queryByLabelText(field.label) as HTMLInputElement | null;
        if (input) expect(input.value).toBe('');
      }
    });

    it('gives the calculator’s own answer once the figures are in, without them in the address', () => {
      renderAt(publicCalculatorPath(calculator.id));
      enterExample(definition);
      const expected = definition.compute(definition.defaults);
      expect(screen.getByText(expected.headline)).toBeTruthy();
      const first = expected.figures[0];
      expect(
        screen.getAllByText(formatCalculatorNumber(first.value, first.format)).length,
      ).toBeGreaterThan(0);
      expect(screen.getByText(first.label)).toBeTruthy();
      expect(location.pathname).toBe(publicCalculatorPath(calculator.id));
      expect(location.search).toBe('');
      expect(location.hash).toBe('');
    });

    it('starts again empty', () => {
      renderAt(publicCalculatorPath(calculator.id));
      enterExample(definition);
      fireEvent.click(screen.getByRole('button', { name: 'Start again' }));
      expect(screen.getByRole('heading', { name: 'No figures yet' })).toBeTruthy();
      for (const field of definition.fields.filter(startsEmpty)) {
        const input = screen.queryByLabelText(field.label) as HTMLInputElement | null;
        if (input) expect(input.value).toBe('');
      }
    });

    it('links to the other public calculators', () => {
      renderAt(publicCalculatorPath(calculator.id));
      const more = screen.getByRole('heading', { name: 'More calculators' }).closest('section')!;
      const hrefs = within(more)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href'));
      expect(hrefs).toEqual(
        PUBLIC_CALCULATORS.filter((other) => other.id !== calculator.id).map((other) => other.path),
      );
    });
  },
);

describe('a calculator the site does not publish', () => {
  it('is a page not found, not an admin calculator opened logged out', async () => {
    renderAt('/calculators/estate-liquidity');
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toContain(
      'find this page',
    );
    expect(screen.queryByRole('button', { name: 'Start again' })).toBeNull();
  });
});

describe('the next step and the funnel', () => {
  beforeEach(() => {
    delete (window as { dataLayer?: unknown }).dataLayer;
  });

  /** Every value the page reported to analytics, events and parameters alike. */
  function reported(): Array<Record<string, unknown>> {
    return (window.dataLayer ?? []) as Array<Record<string, unknown>>;
  }

  it.each(PUBLIC_CALCULATORS.map((calculator) => [calculator.id, calculator] as const))(
    '%s offers its next step with the answer, and reports the funnel without a figure',
    (_id, calculator) => {
      const { definition } = calculator;
      renderAt(publicCalculatorPath(calculator.id));
      expect(screen.queryByRole('link', { name: 'Schedule a Free Consultation' })).toBeNull();

      enterExample(definition);
      const consultation = screen.getByRole('link', { name: 'Schedule a Free Consultation' });
      expect(consultation.getAttribute('href')).toBe('/schedule-consultation');
      fireEvent.click(consultation);

      expect(reported().map((entry) => entry.event)).toEqual([
        'calculator_view',
        'calculator_started',
        'calculator_answered',
        'calculator_next_step',
      ]);
      for (const entry of reported()) {
        expect(entry.calculator_id).toBe(calculator.id);
        expect(Object.keys(entry).sort()).toEqual(
          entry.event === 'calculator_next_step'
            ? ['calculator_id', 'event', 'next_step']
            : ['calculator_id', 'event'],
        );
      }
      // None of the figures typed reaches analytics, whatever key it might travel under.
      const sent = JSON.stringify(reported());
      for (const field of definition.fields) {
        const value = definition.defaults[field.key];
        if (typeof value === 'number' && value >= 100) expect(sent).not.toContain(String(value));
      }
    },
  );
});
