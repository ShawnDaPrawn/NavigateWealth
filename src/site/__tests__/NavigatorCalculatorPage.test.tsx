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
  type CalculatorField,
  type CalculatorValues,
} from '../../shared/calculators/types';

vi.mock('../design', () => ({ SITE_DESIGN: 'navigator', resolveSiteDesign: () => 'navigator' }));

const { NavigatorCalculatorPage } = await import('../pages/NavigatorCalculatorPage');
const { NavigatorCalculatorsPage } = await import('../pages/NavigatorCalculatorsPage');
const { PUBLIC_CALCULATORS, findPublicCalculator, publicCalculatorPath, relatedPublicCalculators } =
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

/**
 * A field's input. Two groups can ask the same question ("Age when the fees
 * start", for school and for university), so a grouped field is looked for
 * inside its group's fieldset, the way a screen reader announces it.
 */
function inputFor(field: CalculatorField): HTMLInputElement | null {
  const fieldset = field.group
    ? screen
        .queryAllByRole('group')
        .find((group) => group.querySelector('legend')?.textContent === field.group)
    : undefined;
  return (fieldset ? within(fieldset) : screen).queryByLabelText(
    field.label,
  ) as HTMLInputElement | null;
}

/** Types the calculator's worked example into the inputs that open empty. */
function enterExample(calculator: CalculatorDefinition<CalculatorValues>): void {
  for (const field of calculator.fields) {
    if (!startsEmpty(field)) continue;
    const input = inputFor(field);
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
    expect([...hrefs].sort()).toEqual(PUBLIC_CALCULATORS.map(({ path }) => path).sort());
  });

  it('ends with the areas that hold one calculator, which share a row on wide screens', () => {
    renderAt('/calculators');
    const areas = screen
      .getAllByRole('region')
      .filter((region) => region.classList.contains('nwcl-group'))
      .map((region) => ({
        cards: within(region).getAllByRole('listitem').length,
        shares: region.classList.contains('nwcl-group--one'),
        pair: within(region).getByRole('list').classList.contains('nwcl-cards--two'),
      }));
    const singles = areas.filter(({ cards }) => cards === 1);
    expect(singles.length).toBeGreaterThan(1);
    expect(areas.slice(-singles.length)).toEqual(singles);
    for (const area of areas) {
      expect(area.shares).toBe(area.cards === 1);
      // Two calculators fill the row between them instead of leaving a gap.
      expect(area.pair).toBe(area.cards === 2);
    }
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
        const input = inputFor(field);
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
      expect(screen.getAllByText(first.label).length).toBeGreaterThan(0);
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
        const input = inputFor(field);
        if (input) expect(input.value).toBe('');
      }
    });

    it('suggests a few more calculators, and links to them all', () => {
      renderAt(publicCalculatorPath(calculator.id));
      const more = screen.getByRole('heading', { name: 'More calculators' }).closest('section')!;
      const hrefs = within(more)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href'));
      expect(hrefs).toEqual([
        ...relatedPublicCalculators(calculator.id).map((other) => other.path),
        '/calculators',
      ]);
      expect(hrefs).not.toContain(calculator.path);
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

describe('Email me my report', () => {
  const [first] = PUBLIC_CALCULATORS;
  let fetchMock: ReturnType<typeof vi.fn>;

  function answer(response: { status: number; body: unknown }) {
    fetchMock = vi.fn(async () => new Response(JSON.stringify(response.body), response));
    vi.stubGlobal('fetch', fetchMock);
  }

  beforeEach(() => {
    delete (window as { dataLayer?: unknown }).dataLayer;
    answer({ status: 200, body: { success: true, emailed: true } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function fillAndSend(name: string, email: string) {
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: name } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
    fireEvent.click(screen.getByRole('button', { name: 'Email Me My Report' }));
  }

  it('is offered with the answer, not before, and sends nothing until asked', () => {
    renderAt(publicCalculatorPath(first.id));
    expect(screen.queryByRole('button', { name: 'Email Me My Report' })).toBeNull();
    enterExample(first.definition);
    expect(screen.getByRole('button', { name: 'Email Me My Report' })).toBeDefined();
    expect(
      screen.getByText(/By submitting, you agree to be contacted by Navigate Wealth/),
    ).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says what is missing beside the field, and sends nothing', () => {
    renderAt(publicCalculatorPath(first.id));
    enterExample(first.definition);
    fillAndSend('', 'not-an-email');
    expect(screen.getByText('Enter your name')).toBeDefined();
    expect(screen.getByText('Enter a valid email address')).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("clears a field's message once the field is corrected", () => {
    renderAt(publicCalculatorPath(first.id));
    enterExample(first.definition);
    fillAndSend('', '');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Thandi' } });
    expect(screen.queryByText('Enter your name')).toBeNull();
    expect(screen.getByText('Enter your email address')).toBeDefined();
  });

  it('sends the inputs, never the answer, and reports it without a detail', async () => {
    renderAt(publicCalculatorPath(first.id));
    enterExample(first.definition);
    fillAndSend('Thandi Mokoena', 'thandi@example.co.za');

    expect(await screen.findByText('Your report is on its way')).toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/functions\/v1\/calculators\/report$/);
    const body = JSON.parse(String(init.body));
    expect(Object.keys(body).sort()).toEqual(
      ['calculatorId', 'consent', 'email', 'name', 'unanswered', 'values', 'website'].sort(),
    );
    expect(body).toMatchObject({
      calculatorId: first.id,
      name: 'Thandi Mokoena',
      email: 'thandi@example.co.za',
      consent: true,
      unanswered: [],
    });
    for (const field of first.definition.fields) {
      if (startsEmpty(field) && inputFor(field)) {
        expect(body.values[field.key]).toBe(first.definition.defaults[field.key]);
      }
    }

    const events = (window.dataLayer ?? []) as Array<Record<string, unknown>>;
    const sent = events.filter((entry) => entry.event === 'calculator_report_sent');
    expect(sent).toEqual([{ event: 'calculator_report_sent', calculator_id: first.id }]);
    expect(JSON.stringify(events)).not.toContain('thandi');
  });

  it('shows the reason in the form when the report is refused', async () => {
    answer({ status: 429, body: { success: false, error: 'Too many reports asked for.' } });
    renderAt(publicCalculatorPath(first.id));
    enterExample(first.definition);
    fillAndSend('Thandi', 'thandi@example.co.za');
    expect((await screen.findByRole('alert')).textContent).toContain('Too many reports asked for.');
    expect(screen.getByRole('button', { name: 'Email Me My Report' })).toBeDefined();
  });

  it('says an adviser will send it when the email did not go', async () => {
    answer({ status: 200, body: { success: true, emailed: false } });
    renderAt(publicCalculatorPath(first.id));
    enterExample(first.definition);
    fillAndSend('Thandi', 'thandi@example.co.za');
    expect(await screen.findByText('We have your request')).toBeDefined();
  });
});

describe('the visitor’s own report', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete (window as { dataLayer?: unknown }).dataLayer;
  });

  /** A print window that records what the page wrote into it. */
  function printWindow() {
    const written: string[] = [];
    const fake = {
      document: {
        open: vi.fn(),
        write: (html: string) => written.push(html),
        close: vi.fn(),
        fonts: { ready: Promise.resolve() },
      },
      focus: vi.fn(),
      print: vi.fn(),
    };
    return { fake, written };
  }

  it.each(PUBLIC_CALCULATORS.map((calculator) => [calculator.id, calculator] as const))(
    '%s offers the answer as a PDF, built in the page from the figures on screen',
    (_id, calculator) => {
      const { definition } = calculator;
      const { fake, written } = printWindow();
      const open = vi.spyOn(window, 'open').mockReturnValue(fake as unknown as Window);
      renderAt(publicCalculatorPath(calculator.id));
      expect(screen.queryByRole('button', { name: 'Download PDF' })).toBeNull();

      enterExample(definition);
      fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));

      expect(open).toHaveBeenCalledTimes(1);
      const html = written.join('');
      const expected = definition.compute(definition.defaults);
      expect(html).toContain(`<h1>${definition.title}</h1>`);
      expect(html).toContain(
        '<p class="notice">General information only — not personal financial advice.</p>',
      );
      expect(html).not.toContain('Prepared for');
      const first = expected.figures[0];
      expect(html).toContain(formatCalculatorNumber(first.value, first.format));
      expect(
        screen.getByText('Choose "Save as PDF" in the print window to keep a copy.'),
      ).toBeTruthy();

      const events = (window.dataLayer ?? []) as Array<Record<string, unknown>>;
      const report = events.filter((entry) => entry.event === 'calculator_pdf_opened');
      expect(report).toEqual([{ event: 'calculator_pdf_opened', calculator_id: calculator.id }]);
    },
  );

  it('says so when the browser blocks the report window', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    const calculator = PUBLIC_CALCULATORS[0];
    renderAt(publicCalculatorPath(calculator.id));
    enterExample(calculator.definition);
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(
      screen.getByText(
        'Your browser blocked the report window. Allow pop-ups for this site and try again.',
      ),
    ).toBeTruthy();
    const events = (window.dataLayer ?? []) as Array<Record<string, unknown>>;
    expect(events.some((entry) => entry.event === 'calculator_pdf_opened')).toBe(false);
  });
});

describe('the calculators’ photographs', () => {
  it('shows each calculator’s own photograph on its card', () => {
    renderAt('/calculators');
    const list = screen.getByRole('heading', { name: 'Choose a calculator' }).closest('section')!;
    for (const calculator of PUBLIC_CALCULATORS) {
      const card = within(list)
        .getAllByRole('link')
        .find((link) => link.getAttribute('href') === calculator.path)!;
      const img = card.querySelector('img')!;
      expect(img.getAttribute('alt')).toBe('');
      expect(img.getAttribute('src')).toContain(`calc-${calculator.id}-`);
    }
  });

  it.each(PUBLIC_CALCULATORS.map((calculator) => [calculator.id, calculator] as const))(
    '%s shows its photograph beside the heading, and phones never load it',
    (_id, calculator) => {
      renderAt(publicCalculatorPath(calculator.id));
      const hero = screen.getByRole('region', { name: 'Introduction' });
      const img = hero.querySelector('img')!;
      expect(img.getAttribute('src')).toContain(`calc-${calculator.id}-`);
      const blank = hero.querySelector('source[media]')!;
      expect(blank.getAttribute('media')).toBe('(max-width: 959px)');
    },
  );
});

describe('take this further', () => {
  beforeEach(() => {
    delete (window as { dataLayer?: unknown }).dataLayer;
  });

  it('opens the next calculator with the figures it needs, without them in the address', () => {
    const from = findPublicCalculator('bond-affordability')!.definition;
    renderAt('/calculators/bond-affordability');
    enterExample(from);
    const panel = screen.getByRole('heading', { name: 'Take this further' }).parentElement!;
    const link = within(panel).getByRole('link', {
      name: /See what this loan costs, and what paying extra saves/,
    });
    expect(link.getAttribute('href')).toBe('/calculators/bond-repayment');
    fireEvent.click(link);

    expect(location.pathname).toBe('/calculators/bond-repayment');
    expect(location.search).toBe('');
    expect(location.hash).toBe('');
    expect(screen.getByRole('status').textContent).toBe(
      'Brought from the bond affordability calculator: Loan amount, Interest rate and Term. Check them, and fill in the rest.',
    );
    const carried = from.handOffs!.find((h) => h.to === 'bond-repayment')!;
    const values = carried.carry(from.defaults, from.compute(from.defaults))!;
    const to = findPublicCalculator('bond-repayment')!.definition;
    const expected = to.compute({ ...to.defaults, ...values, extraMonthly: 0 });
    expect(screen.getByText(expected.headline)).toBeTruthy();

    const events = (window.dataLayer ?? []) as Array<Record<string, unknown>>;
    expect(events.filter((entry) => entry.event === 'calculator_next_step')).toEqual([
      {
        event: 'calculator_next_step',
        calculator_id: 'bond-affordability',
        next_step: 'calculator',
      },
    ]);
  });

  it('brings nothing to a calculator opened any other way, or started again', () => {
    const from = findPublicCalculator('bond-affordability')!.definition;
    renderAt('/calculators/bond-affordability');
    enterExample(from);
    fireEvent.click(screen.getByRole('link', { name: /See what this loan costs/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Start again' }));
    expect(screen.queryByText(/Brought from/)).toBeNull();
    expect(screen.getByRole('heading', { name: 'No figures yet' })).toBeTruthy();
    cleanup();

    renderAt('/calculators/bond-repayment');
    expect(screen.queryByText(/Brought from/)).toBeNull();
    expect(screen.getByRole('heading', { name: 'No figures yet' })).toBeTruthy();
  });

  it('is not offered where the answer leads to no public calculator', () => {
    // Cost of delay hands off nowhere.
    renderAt('/calculators/cost-of-delay');
    enterExample(findPublicCalculator('cost-of-delay')!.definition);
    expect(screen.queryByRole('heading', { name: 'Take this further' })).toBeNull();
  });
});
