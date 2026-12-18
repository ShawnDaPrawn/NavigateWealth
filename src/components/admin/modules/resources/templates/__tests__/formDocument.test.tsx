/**
 * The printed form: logo, margins and page breaks.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import {
  DOCUMENT_LOGO_SRC,
  documentLogoUrl,
  FORM_DOC_CSS,
  FORM_PAGE_MM,
  paginateBlocks,
} from '../formDocument';
import { BlockMeasurer, FormPdfLayout } from '../FormPdfLayout';
import { LetterheadPdfLayout } from '../LetterheadPdfLayout';
import { DynamicFormRenderer } from '../../components/DynamicFormRenderer';
import type { FormBlock } from '../../builder/types';

const block = (id: string, type = 'text', height = 100) => ({ id, type, height });

/** Each page as ids, a block's rows on it as `id[from-to]`. */
const layout = (...args: Parameters<typeof paginateBlocks>) =>
  paginateBlocks(...args).map((page) =>
    page.map((piece) =>
      piece.rows ? `${piece.id}[${piece.rows.from}-${piece.rows.to}]` : piece.id,
    ),
  );

/** A table of `count` rows, each `row` tall, under a heading row `head` tall. */
const table = (id: string, count: number, row = 50, head = 30, keepWithNext?: boolean[]) => ({
  id,
  type: 'table',
  height: head + count * row,
  split: { head, rows: Array.from({ length: count }, () => row), keepWithNext },
});

describe('paginateBlocks', () => {
  it('breaks only at page break blocks when nothing has been measured', () => {
    const blocks = [block('a'), block('b'), block('pb', 'page_break'), block('c')];
    expect(layout(blocks, 0, 0)).toEqual([['a', 'b'], ['c']]);
  });

  it('keeps an empty page a leading break asked for, and adds none for a trailing break', () => {
    expect(layout([block('pb', 'page_break'), block('a')], 0, 0)).toEqual([[], ['a']]);
    expect(layout([block('a'), block('pb', 'page_break')], 0, 0)).toEqual([['a']]);
    expect(layout([], 500, 500)).toEqual([]);
  });

  it('moves a block that does not fit to the next page whole', () => {
    const blocks = [block('a', 'text', 300), block('b', 'text', 300), block('c', 'text', 300)];
    // Page one has less room: the letterhead is on it.
    expect(layout(blocks, 500, 700)).toEqual([['a'], ['b', 'c']]);
  });

  it('keeps a section heading with the block it introduces', () => {
    const blocks = [
      block('a', 'text', 400),
      block('h', 'section_header', 50),
      block('b', 'text', 200),
    ];
    expect(layout(blocks, 500, 500)).toEqual([['a'], ['h', 'b']]);
  });

  it('does not leave a page empty to keep a heading with its block', () => {
    const blocks = [block('h', 'section_header', 50), block('b', 'text', 600)];
    expect(layout(blocks, 500, 500)).toEqual([['h'], ['b']]);
  });

  it('gives a block taller than a page a page of its own', () => {
    const blocks = [block('a', 'text', 100), block('tall', 'table', 900), block('c', 'text', 100)];
    expect(layout(blocks, 500, 500)).toEqual([['a'], ['tall'], ['c']]);
  });

  it('runs a table over the page where it reaches the foot, its rows that fit staying', () => {
    // 200px left under "a": the heading row and three rows fit.
    expect(layout([block('a', 'text', 300), table('t', 10)], 500, 500)).toEqual([
      ['a', 't[0-3]'],
      ['t[3-10]'],
    ]);
  });

  it('carries a long table over as many pages as it needs', () => {
    expect(layout([table('t', 20)], 300, 300)).toEqual([
      ['t[0-5]'],
      ['t[5-10]'],
      ['t[10-15]'],
      ['t[15-20]'],
    ]);
  });

  it('never leaves one row to start a page alone', () => {
    // Five of six rows would fit; four stay so two go on.
    expect(layout([block('a', 'text', 220), table('t', 6)], 500, 500)).toEqual([
      ['a', 't[0-4]'],
      ['t[4-6]'],
    ]);
  });

  it('moves a three-row table on whole rather than leave its last row alone', () => {
    // Two of three rows would fit under "a": splitting would strand the third.
    expect(layout([block('a', 'text', 370), table('t', 3)], 500, 500)).toEqual([['a'], ['t']]);
  });

  it('moves a table on whole, with its heading, when fewer than two rows fit', () => {
    const blocks = [block('a', 'text', 350), block('h', 'section_header', 50), table('t', 3)];
    expect(layout(blocks, 500, 500)).toEqual([['a'], ['h', 't']]);
  });

  it('keeps a heading inside text with what follows it', () => {
    const text = table('x', 6, 50, 0, [false, false, true, false, false, false]);
    // Three units would fit, but the third heads the fourth.
    expect(layout([block('a', 'text', 350), { ...text, type: 'text' }], 500, 500)).toEqual([
      ['a', 'x[0-2]'],
      ['x[2-6]'],
    ]);
  });

  it('leaves a table whole when nothing has been measured', () => {
    expect(layout([table('t', 20)], 0, 0)).toEqual([['t']]);
  });

  it('starts counting again after an explicit break', () => {
    const blocks = [
      block('a', 'text', 400),
      block('pb', 'page_break'),
      block('b', 'text', 400),
      block('c', 'text', 400),
    ];
    expect(layout(blocks, 500, 900)).toEqual([['a'], ['b', 'c']]);
  });
});

describe('form document styles', () => {
  it('sets A4 margins on the page itself and keeps blocks whole', () => {
    expect(FORM_DOC_CSS).toContain(`--margin-left: ${FORM_PAGE_MM.side}mm`);
    expect(FORM_DOC_CSS).toContain(`--margin-right: ${FORM_PAGE_MM.side}mm`);
    expect(FORM_DOC_CSS).toContain('break-inside: avoid');
    expect(FORM_DOC_CSS).toContain('break-after: avoid');
    expect(FORM_PAGE_MM.contentBottom).toBe(FORM_PAGE_MM.bottom + FORM_PAGE_MM.footer + 2);
  });

  it('points at the primary logo with a full address', () => {
    expect(DOCUMENT_LOGO_SRC).toBe('/brand-assets/navigate-wealth-logo-light.svg');
    expect(documentLogoUrl()).toBe(window.location.origin + DOCUMENT_LOGO_SRC);
  });
});

describe('FormPdfLayout', () => {
  it('puts the masthead and logo on page one, a running head after, and numbers every page', () => {
    const { container } = render(
      <FormPdfLayout
        docTitle="Client consent"
        pages={[<p key="1">First</p>, <p key="2">Second</p>]}
      />,
    );
    const pages = container.querySelectorAll('.pdf-page.nw-form-page');
    expect(pages).toHaveLength(2);
    expect(pages[0].querySelector('.nwf-firm')?.textContent).toContain('FSP 54606');
    expect(pages[0].querySelector('.nwf-titleband h1')?.textContent).toBe('Client consent');
    expect(pages[0].querySelector('.nwf-titleband')?.textContent).toBe('Client consent');
    expect(pages[0].textContent).not.toMatch(/issue date/i);
    expect(pages[0].textContent).toContain('Page 1 of 2');
    expect(pages[0].querySelector('.nw-running-head')).toBeNull();
    expect(pages[1].querySelector('.nwf-masthead')).toBeNull();
    expect(pages[1].querySelector('.nw-running-title')?.textContent).toBe('Client consent');
    expect(pages[1].textContent).toContain('Page 2 of 2');
    const logos = screen.getAllByAltText('Navigate Wealth') as HTMLImageElement[];
    expect(logos).toHaveLength(2);
    expect(logos[0].getAttribute('data-logo')).toBe(DOCUMENT_LOGO_SRC);
    expect(logos[0].style.height).toBe(`${FORM_PAGE_MM.masthead}mm`);
    expect(logos[1].style.height).toBe(`${FORM_PAGE_MM.runningLogo}mm`);
    expect(container.querySelector('style')?.textContent).toContain('--a4-w');
    expect(pages[0].querySelector('.footer-text')?.textContent).toBe(
      'Wealthfront (Pty) Ltd, trading as Navigate Wealth, is an Authorised Financial Services Provider – FSP 54606. Registration Number: 2024/071953/07. Located at First Floor, Milestone Place Block A, 25 Sovereign Drive, Route 21 Business Park, Pretoria, 0157. For inquiries, please contact us at Tel: (012) 667 2505.',
    );
  });

  it('names an untitled form "Document" and dates it nowhere', () => {
    const { container } = render(<FormPdfLayout pages={[<p key="1">Only</p>]} />);
    expect(container.querySelector('.nwf-titleband')?.textContent).toBe('Document');
    expect(container.querySelector('.nwf-meta')).toBeNull();
  });
});

describe('the letterhead', () => {
  it('carries the logo on the first page and on later pages', () => {
    render(<LetterheadPdfLayout pages={[<p key="1">One</p>, <p key="2">Two</p>]} meta={{}} />);
    const logos = screen.getAllByAltText('Navigate Wealth');
    expect(logos).toHaveLength(2);
    expect(logos[0].getAttribute('data-logo')).toBe(DOCUMENT_LOGO_SRC);
  });
});

/** Give jsdom a layout: every measured element reports the size its test says it has. */
function fakeLayout(sizes: Record<string, number>) {
  const key = (el: HTMLElement) => el.dataset.measure ?? el.dataset.measureId ?? '';
  const rows = (el: HTMLElement) =>
    Array.from(
      el.closest('[data-measure="list"]')?.querySelectorAll<HTMLElement>('[data-measure-id]') ?? [],
    );
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.dataset.measure === 'list') {
      return rows(this.firstElementChild as HTMLElement).reduce(
        (sum, row) => sum + (sizes[key(row)] ?? 0),
        0,
      );
    }
    return sizes[key(this)] ?? 0;
  });
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    const all = rows(this);
    return all.slice(0, all.indexOf(this)).reduce((sum, row) => sum + (sizes[key(row)] ?? 0), 0);
  });
}

describe('BlockMeasurer', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reports nothing where there is no layout', () => {
    const onMeasured = vi.fn();
    render(
      <BlockMeasurer items={[{ id: 'a', node: <p>A</p> }]} docTitle="T" onMeasured={onMeasured} />,
    );
    expect(onMeasured).not.toHaveBeenCalled();
  });

  it('reports each block height and the room on a page', () => {
    // 100mm is 400px, so 1mm is 4px.
    fakeLayout({ mm: 400, letterhead: 200, running: 50, a: 120, b: 80 });
    const onMeasured = vi.fn();
    const { container } = render(
      <BlockMeasurer
        items={[
          { id: 'a', className: 'section', node: <p>A</p> },
          { id: 'b', node: <p>B</p> },
        ]}
        docTitle="T"
        onMeasured={onMeasured}
      />,
    );
    const body = (297 - FORM_PAGE_MM.top - FORM_PAGE_MM.contentBottom - 2) * 4;
    expect(onMeasured).toHaveBeenLastCalledWith({
      heights: { a: 120, b: 80 },
      splits: {},
      firstCapacity: body - 200,
      restCapacity: body - 50,
    });
    expect(container.querySelector('.nw-form-measure')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('[data-measure-id="a"]')?.className).toBe('section');
  });
});

describe('DynamicFormRenderer', () => {
  afterEach(() => vi.restoreAllMocks());

  const blocks = [
    { id: 'h1', type: 'section_header', data: { number: '1.', title: 'Your details' } },
    { id: 't1', type: 'text', data: { content: '<p>First paragraph</p>' } },
    { id: 'pb', type: 'page_break', data: {} },
    { id: 't2', type: 'text', data: { content: '<p>Second paragraph</p>' } },
    { id: 'h2', type: 'section_header', data: { number: '2.', title: 'Declaration' } },
    { id: 't3', type: 'text', data: { content: '<p>Third paragraph</p>' } },
  ] as unknown as FormBlock[];

  it('shows an empty state for a form with no blocks', () => {
    render(<DynamicFormRenderer blocks={[]} />);
    expect(screen.getByText('Dynamic Form Preview')).toBeTruthy();
  });

  it('breaks at the page break block and puts the form on the letterhead', () => {
    const { container } = render(<DynamicFormRenderer blocks={blocks} formName="Consent" />);
    const pages = container.querySelectorAll('.pdf-page');
    expect(pages).toHaveLength(2);
    expect(pages[0].textContent).toContain('First paragraph');
    expect(pages[1].textContent).toContain('Second paragraph');
    expect(pages[1].textContent).toContain('Third paragraph');
    expect(pages[0].querySelector('.nwf-titleband h1')?.textContent).toBe('Consent');
    expect(pages[0].querySelectorAll('.nw-form-block')).toHaveLength(2);
    expect(pages[0].querySelector('.nw-form-block.section')).toBeTruthy();
  });

  it('adds a page when the blocks are taller than the page, keeping a heading with its block', async () => {
    // A page body is (297 - 10 - 21 - 2) * 4 = 1056px; later pages lose 50px to the running head.
    fakeLayout({
      mm: 400,
      letterhead: 200,
      running: 50,
      h1: 60,
      t1: 300,
      t2: 700,
      h2: 60,
      t3: 400,
    });
    const { container } = render(<DynamicFormRenderer blocks={blocks} formName="Consent" />);
    await waitFor(() => expect(container.querySelectorAll('.pdf-page')).toHaveLength(3));
    const pages = container.querySelectorAll('.pdf-page');
    expect(pages[1].textContent).toContain('Second paragraph');
    expect(pages[1].textContent).not.toContain('Declaration');
    expect(pages[2].textContent).toContain('Declaration');
    expect(pages[2].textContent).toContain('Third paragraph');
    expect(pages[2].textContent).toContain('Page 3 of 3');
  });

  it('runs a long table over to the next page, its heading row on both', async () => {
    fakeLayout({ mm: 400, letterhead: 200, running: 50, h: 60, t: 30 + 30 * 40 });
    fakeTableRows('t', 30, 40);
    const table = {
      id: 't',
      type: 'table',
      data: {
        hasColumnHeaders: true,
        columnHeaders: ['Provider'],
        rows: Array.from({ length: 30 }, (_, i) => ({
          cells: [{ type: 'static', value: `Provider ${i + 1}` }],
        })),
      },
    };
    const heading = { id: 'h', type: 'section_header', data: { number: '4', title: 'Providers' } };
    const { container } = render(
      <DynamicFormRenderer
        blocks={[heading, table] as unknown as FormBlock[]}
        formName="Consent"
      />,
    );
    await waitFor(() => expect(container.querySelectorAll('.pdf-page')).toHaveLength(2));
    const pages = Array.from(container.querySelectorAll('.pdf-page'));
    // Page one has 856px under the letterhead: the heading, then the heading row and 19 rows.
    const bodyRows = (page: Element) => page.querySelectorAll('tbody tr');
    expect(bodyRows(pages[0])).toHaveLength(19);
    expect(bodyRows(pages[1])).toHaveLength(11);
    for (const page of pages) {
      expect(page.querySelector('thead th')?.textContent).toBe('Provider');
    }
    expect(bodyRows(pages[1])[0].textContent).toBe('Provider 20');
  });
});

/** Lay out the body rows of block `id`: each `row` tall, under a heading row `head` tall. */
function fakeTableRows(id: string, head: number, row: number) {
  const rect = (top: number, height: number) =>
    ({ top, height, bottom: top + height, left: 0, right: 0, width: 0, x: 0, y: top }) as DOMRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const wrapper = this.closest<HTMLElement>(`[data-measure-id="${id}"]`);
    if (!wrapper) return rect(0, 0);
    if (this === wrapper) return rect(wrapper.offsetTop, wrapper.offsetHeight);
    const body = this.parentElement;
    if (this.tagName === 'TR' && body?.tagName === 'TBODY') {
      return rect(wrapper.offsetTop + head + Array.from(body.children).indexOf(this) * row, row);
    }
    return rect(0, 0);
  });
}
