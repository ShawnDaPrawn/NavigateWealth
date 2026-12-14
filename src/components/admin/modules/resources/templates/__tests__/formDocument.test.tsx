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

describe('paginateBlocks', () => {
  it('breaks only at page break blocks when nothing has been measured', () => {
    const blocks = [block('a'), block('b'), block('pb', 'page_break'), block('c')];
    expect(paginateBlocks(blocks, 0, 0)).toEqual([['a', 'b'], ['c']]);
  });

  it('keeps an empty page a leading break asked for, and adds none for a trailing break', () => {
    expect(paginateBlocks([block('pb', 'page_break'), block('a')], 0, 0)).toEqual([[], ['a']]);
    expect(paginateBlocks([block('a'), block('pb', 'page_break')], 0, 0)).toEqual([['a']]);
    expect(paginateBlocks([], 500, 500)).toEqual([]);
  });

  it('moves a block that does not fit to the next page whole', () => {
    const blocks = [block('a', 'text', 300), block('b', 'text', 300), block('c', 'text', 300)];
    // Page one has less room: the letterhead is on it.
    expect(paginateBlocks(blocks, 500, 700)).toEqual([['a'], ['b', 'c']]);
  });

  it('keeps a section heading with the block it introduces', () => {
    const blocks = [
      block('a', 'text', 400),
      block('h', 'section_header', 50),
      block('b', 'text', 200),
    ];
    expect(paginateBlocks(blocks, 500, 500)).toEqual([['a'], ['h', 'b']]);
  });

  it('does not leave a page empty to keep a heading with its block', () => {
    const blocks = [block('h', 'section_header', 50), block('b', 'text', 600)];
    expect(paginateBlocks(blocks, 500, 500)).toEqual([['h'], ['b']]);
  });

  it('gives a block taller than a page a page of its own', () => {
    const blocks = [block('a', 'text', 100), block('tall', 'table', 900), block('c', 'text', 100)];
    expect(paginateBlocks(blocks, 500, 500)).toEqual([['a'], ['tall'], ['c']]);
  });

  it('starts counting again after an explicit break', () => {
    const blocks = [
      block('a', 'text', 400),
      block('pb', 'page_break'),
      block('b', 'text', 400),
      block('c', 'text', 400),
    ];
    expect(paginateBlocks(blocks, 500, 900)).toEqual([['a'], ['b', 'c']]);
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
        issueDate="29/11/2026"
        pages={[<p key="1">First</p>, <p key="2">Second</p>]}
      />,
    );
    const pages = container.querySelectorAll('.pdf-page.nw-form-page');
    expect(pages).toHaveLength(2);
    expect(pages[0].querySelector('.nwf-firm')?.textContent).toContain('FSP 54606');
    expect(pages[0].querySelector('.nwf-titleband h1')?.textContent).toBe('Client consent');
    expect(pages[0].textContent).toContain('29/11/2026');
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

  it('dates the form today when no date is given', () => {
    const { container } = render(<FormPdfLayout pages={[<p key="1">Only</p>]} />);
    expect(container.querySelector('.nwf-meta strong')?.textContent).toMatch(
      /^\d{2} [A-Z][a-z]{2} \d{4}$/,
    );
    expect(container.querySelector('.nwf-titleband h1')?.textContent).toBe('Document');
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
});
