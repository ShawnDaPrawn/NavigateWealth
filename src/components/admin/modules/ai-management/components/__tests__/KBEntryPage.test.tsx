import { describe, expect, it, vi } from 'vitest';
import { fireEvent, renderInRouter as render, screen, waitFor } from '@/test/utils';
import type { KBEntry } from '../../types';

import { KBEntryPage } from '../KBEntryPage';

const existing: KBEntry = {
  id: 'kb-1',
  title: 'Office hours',
  type: 'snippet',
  status: 'draft',
  content: 'We are open 8 to 5.',
  category: 'Company Info',
  tags: ['hours'],
  agentScope: ['vasco-authenticated'],
  priority: 8,
  createdBy: 'admin',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('KBEntryPage', () => {
  it('is a page: a back link, the title as the heading, Cancel and Save in the header', () => {
    const onClose = vi.fn();
    render(<KBEntryPage onClose={onClose} entry={null} onSubmit={vi.fn()} isSubmitting={false} />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'New knowledge base entry' }),
    ).toBeDefined();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to knowledge' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['typed', () => fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'A' } })],
    ['chosen', () => fireEvent.click(screen.getByRole('radio', { name: /^Draft/ }))],
  ])('asks before it is left with something %s, and not while it is saved', (_what, fillIn) => {
    const onClose = vi.fn();
    const page = (isSubmitting: boolean) => (
      <KBEntryPage onClose={onClose} entry={null} onSubmit={vi.fn()} isSubmitting={isSubmitting} />
    );
    const { rerender } = render(page(false));
    const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    fillIn();
    press('Cancel');
    press('Stay on Page');
    press('Back to knowledge');
    expect(onClose).not.toHaveBeenCalled();
    press('Discard Changes');
    expect(onClose).toHaveBeenCalledOnce();

    rerender(page(true));
    press('Cancel');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('defaults a new entry to Live, Normal importance and "Save and make live"', async () => {
    const onSubmit = vi.fn();
    render(<KBEntryPage onClose={vi.fn()} entry={null} onSubmit={onSubmit} isSubmitting={false} />);

    expect(screen.getByRole('radio', { name: /^Live/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: /^Normal/ }).getAttribute('aria-checked')).toBe(
      'true',
    );

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: '  TFSA limit  ' } });
    fireEvent.change(screen.getByLabelText('Content'), { target: { value: 'R36,000 a year.' } });
    fireEvent.click(screen.getByRole('button', { name: /save and make live/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'TFSA limit',
        type: 'article',
        content: 'R36,000 a year.',
        status: 'active',
        priority: 5,
        agentScope: 'all',
        tags: [],
      }),
    );
  });

  it('validates the title and content in plain words instead of submitting', async () => {
    const onSubmit = vi.fn();
    render(<KBEntryPage onClose={vi.fn()} entry={null} onSubmit={onSubmit} isSubmitting={false} />);

    fireEvent.click(screen.getByRole('button', { name: /save and make live/i }));

    await waitFor(() => expect(screen.getByText('Add a title')).toBeDefined());
    expect(screen.getByText(/^Fix \d fields? to save the entry\.$/)).toBeDefined();
    expect(screen.getByText('Add the content Vasco should know')).toBeDefined();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('switching to Draft changes the button to "Save as draft"', () => {
    render(<KBEntryPage onClose={vi.fn()} entry={null} onSubmit={vi.fn()} isSubmitting={false} />);
    fireEvent.click(screen.getByRole('radio', { name: /^Draft/ }));
    expect(screen.getByRole('button', { name: /save as draft/i })).toBeDefined();
  });

  it('maps importance to the stored priority', async () => {
    const onSubmit = vi.fn();
    render(<KBEntryPage onClose={vi.fn()} entry={null} onSubmit={onSubmit} isSubmitting={false} />);

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Fees' } });
    fireEvent.change(screen.getByLabelText('Content'), { target: { value: 'Our fee is 1%.' } });
    fireEvent.click(screen.getByRole('radio', { name: /^Essential/ }));
    fireEvent.click(screen.getByRole('button', { name: /save and make live/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].priority).toBe(10);
  });

  it('loads an existing entry with its importance, tags and the library its scope puts it in', async () => {
    const onSubmit = vi.fn();
    render(
      <KBEntryPage
        onClose={vi.fn()}
        entry={{ ...existing, agentScope: ['vasco-authenticated', 'advice-engine'] }}
        onSubmit={onSubmit}
        isSubmitting={false}
      />,
    );

    await waitFor(() =>
      expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Office hours'),
    );
    expect(screen.getByRole('radio', { name: /^High/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: /^Draft/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: /^Advanced/ }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect((screen.getByLabelText('Tags') as HTMLInputElement).value).toBe('hours');

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      title: 'Office hours',
      status: 'draft',
      priority: 8,
      agentScope: ['vasco-authenticated', 'advice-engine'],
      tags: ['hours'],
    });
  });

  it('a new entry starts in General, and choosing a library sets who may be told it', async () => {
    const onSubmit = vi.fn();
    render(<KBEntryPage onClose={vi.fn()} entry={null} onSubmit={onSubmit} isSubmitting={false} />);
    expect(screen.getByRole('radio', { name: /^General/ }).getAttribute('aria-checked')).toBe(
      'true',
    );

    fireEvent.click(screen.getByRole('radio', { name: /^Team only/ }));
    expect(screen.getByRole('radio', { name: /^Team only/ }).getAttribute('aria-checked')).toBe(
      'true',
    );
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Onboarding steps' } });
    fireEvent.change(screen.getByLabelText('Content'), { target: { value: 'Step one, FICA.' } });
    fireEvent.click(screen.getByRole('button', { name: /save and make live/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ agentScope: ['advice-engine'] });
  });

  it('keeps an older custom scope until a library is chosen, and says so', async () => {
    const onSubmit = vi.fn();
    render(
      <KBEntryPage onClose={vi.fn()} entry={existing} onSubmit={onSubmit} isSubmitting={false} />,
    );
    // Portal only: the widest reader is a client, so it reads as Advanced.
    await waitFor(() =>
      expect(screen.getByRole('radio', { name: /^Advanced/ }).getAttribute('aria-checked')).toBe(
        'true',
      ),
    );
    expect(screen.getByText(/limited to a custom set of assistants/)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ agentScope: ['vasco-authenticated'] });

    fireEvent.click(screen.getByRole('radio', { name: /^General/ }));
    expect(screen.queryByText(/limited to a custom set of assistants/)).toBeNull();
  });

  it('shows a Q&A form with its own validation when the format is Q&A', async () => {
    const qa: KBEntry = { ...existing, type: 'qa', question: '', answer: '', content: '' };
    const onSubmit = vi.fn();
    render(<KBEntryPage onClose={vi.fn()} entry={qa} onSubmit={onSubmit} isSubmitting={false} />);

    await waitFor(() => screen.getByLabelText('Question'));
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => expect(screen.getByText('Add the question people ask')).toBeDefined());
    expect(screen.getByText('Add the answer Vasco should give')).toBeDefined();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('a linked web page asks for its address and schedule, not its text, and sends no content', async () => {
    const link: KBEntry = {
      ...existing,
      type: 'link',
      status: 'active',
      title: 'SARS income tax tables',
      content: 'Taxable income (R) | Rates of tax (R)\n1 – 237 100 | 18% of taxable income',
      agentScope: 'all',
      sourceUrl: 'https://www.sars.gov.za/tax-rates/income-tax/rates-of-tax-for-individuals/',
      refreshIntervalDays: 30,
      lastFetchedAt: '2026-12-01T08:00:00.000Z',
      fetchStatus: 'ok',
    };
    const onSubmit = vi.fn();
    render(<KBEntryPage onClose={vi.fn()} entry={link} onSubmit={onSubmit} isSubmitting={false} />);

    await waitFor(() =>
      expect((screen.getByLabelText('Web address') as HTMLInputElement).value).toBe(link.sourceUrl),
    );
    expect(screen.queryByLabelText('Content')).toBeNull();
    expect(screen.getByText(/^Last read/)).toBeDefined();
    expect(screen.getByText(/Text the assistants use/)).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const sent = onSubmit.mock.calls[0][0];
    expect(sent).toMatchObject({
      type: 'link',
      sourceUrl: link.sourceUrl,
      refreshIntervalDays: 30,
    });
    // The page text belongs to the server's fetch, never to the form.
    expect(sent).not.toHaveProperty('content');
  });

  it('will not save a linked page without a proper web address', async () => {
    const link: KBEntry = { ...existing, type: 'link', sourceUrl: 'https://example.com/page' };
    const onSubmit = vi.fn();
    render(<KBEntryPage onClose={vi.fn()} entry={link} onSubmit={onSubmit} isSubmitting={false} />);

    const address = await screen.findByLabelText('Web address');
    fireEvent.change(address, { target: { value: 'sars tax tables' } });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() =>
      expect(screen.getByText('Add the full web address, starting with https://')).toBeDefined(),
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('an adviser reference reads an uploaded text file into the entry and records its name', async () => {
    const ref: KBEntry = {
      ...existing,
      type: 'reference',
      content: 'Old text',
      agentScope: ['advice-engine'],
    };
    const onSubmit = vi.fn();
    render(<KBEntryPage onClose={vi.fn()} entry={ref} onSubmit={onSubmit} isSubmitting={false} />);

    await screen.findByLabelText('Document text');
    const handbook =
      'Chapter 1. Retirement funding.\n\n' +
      'Section 10C exempts non-deductible contributions. '.repeat(3);
    const file = new File([handbook], 'Tax Handbook 2026.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByLabelText('Upload a document'), { target: { files: [file] } });

    await waitFor(() =>
      expect((screen.getByLabelText('Document text') as HTMLTextAreaElement).value).toContain(
        'Section 10C exempts',
      ),
    );
    expect(screen.getByText('From Tax Handbook 2026.txt')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      type: 'reference',
      sourceFileName: 'Tax Handbook 2026.txt',
      agentScope: ['advice-engine'],
    });
  });
});
