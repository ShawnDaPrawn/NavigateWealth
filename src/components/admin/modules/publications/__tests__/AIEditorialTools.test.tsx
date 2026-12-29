import { Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { AIArticleGenerator } from '../components/AIArticleGenerator';
import { AIWritingPanel } from '../editor/AIWritingPanel';

const AI = vi.hoisted(() => ({ generate: vi.fn(), generateArticle: vi.fn() }));
const getTemplates = vi.hoisted(() => vi.fn());
vi.mock('../api', () => ({ PublicationsAPI: { AI, Templates: { getTemplates } } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

const onGenerated = vi.fn();
const onClose = vi.fn();
const writeText = vi.fn();
const scroll = HTMLElement.prototype.scrollIntoView;
const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
beforeEach(() => {
  vi.resetAllMocks();
  getTemplates.mockResolvedValue([]);
  HTMLElement.prototype.scrollIntoView = vi.fn();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  HTMLElement.prototype.scrollIntoView = scroll;
  if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
  else Reflect.deleteProperty(navigator, 'clipboard');
});

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const change = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } });
const topic = () => screen.getByPlaceholderText(/Understanding Retirement/);
const generator = (isOpen = true) => {
  const base = {
    is_active: true,
    created_at: '2025-01-01',
    updated_at: '2025-01-01',
    sort_order: 0,
  };
  const categories = [
    { ...base, id: 'a', slug: 'tax', name: 'Tax', icon: 'A' },
    { ...base, id: 'b', slug: 'risk', name: 'Risk' },
    { ...base, id: 'c', slug: 'old', name: 'Archive', is_active: false },
  ];
  return <AIArticleGenerator {...{ categories, isOpen, onClose, onGenerated }} />;
};
const article = { title: 'Insurance', body: '<p>Guide</p>', suggestedCategoryName: 'rISK' };
const generate = 'Generate article';

it('builds a structured brief and preserves an explicit category over the suggested one', async () => {
  const body = '<h2>Guide</h2>';
  getTemplates.mockResolvedValue([
    { id: 'template', name: 'Checklist', body },
    { id: 'other', name: 'News', icon: 'N' },
  ]);
  const pending = Promise.withResolvers<typeof article>();
  AI.generateArticle.mockReturnValueOnce(pending.promise);
  render(generator());
  await screen.findByText('Checklist');
  expect(screen.queryByText('Archive')).toBeNull();
  change(topic(), '  ab  ');
  expect(button(generate).hasAttribute('disabled')).toBe(true);
  change(topic(), '  Insurance  ');
  change(screen.getByDisplayValue('Auto-detect from topic'), 'a');
  change(screen.getByDisplayValue('No template'), 'template');
  click(/Clients/);
  click(/Educational/);
  click(/Short/);
  change(screen.getByPlaceholderText(/Paste as much/), '  Use plain language  ');
  const point = /Add a key point/;
  const field = screen.getByPlaceholderText(point);
  const add = (value: string) => {
    change(field, value);
    fireEvent.keyDown(field, { key: 'Enter' });
  };
  change(field, 'Keep editing');
  fireEvent.keyDown(field, { key: 'Tab' });
  expect(screen.queryByText('Keep editing')).toBeNull();
  add('   ');
  const points = Array.from({ length: 8 }, (_, i) => 'Note ' + i);
  points.forEach((value) => add(' ' + value + ' '));
  expect(screen.queryByPlaceholderText(point)).toBeNull();
  fireEvent.click(within(screen.getByText('Note 0').parentElement!).getByRole('button'));
  const replacement = screen.getByPlaceholderText(point);
  change(replacement, 'Final');
  fireEvent.click(within(replacement.parentElement!).getByRole('button'));
  click(generate);
  expect(screen.getByRole('status').textContent).toContain('Generating article');
  expect(button('Cancel').hasAttribute('disabled')).toBe(true);
  expect(onGenerated).not.toHaveBeenCalled();
  expect(AI.generateArticle).toHaveBeenCalledExactlyOnceWith({
    topic: 'Insurance',
    audience: 'clients',
    tone: 'educational',
    targetLength: 'short',
    categoryName: 'Tax',
    keyPoints: [...points.slice(1), 'Final'],
    templateBody: body,
    additionalInstructions: 'Use plain language',
    availableCategories: undefined,
  });
  pending.resolve(article);
  await waitFor(() => expect(onGenerated).toHaveBeenCalledWith({ ...article, categoryId: 'a' }));
  expect(screen.queryByRole('status')).toBeNull();
});

it('recovers from optional template and generation failures and matches active category names', async () => {
  getTemplates.mockRejectedValue(new Error('No templates'));
  AI.generateArticle.mockRejectedValueOnce(new Error('Try later')).mockResolvedValueOnce(article);
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const view = render(generator(false));
  expect(getTemplates).not.toHaveBeenCalled();
  view.rerender(generator());
  change(topic(), 'Cover');
  click(generate);
  await screen.findByText('Try later');
  expect(log).toHaveBeenCalledWith('Article generation error:', expect.any(Error));
  expect(onGenerated).not.toHaveBeenCalled();
  click('Dismiss');
  expect(screen.queryByText('Try later')).toBeNull();
  expect(screen.getByDisplayValue('Cover')).toBeTruthy();
  click(generate);
  await waitFor(() => expect(onGenerated).toHaveBeenCalledWith({ ...article, categoryId: 'b' }));
  expect(AI.generateArticle).toHaveBeenLastCalledWith({
    topic: 'Cover',
    audience: 'both',
    tone: 'professional',
    targetLength: 'medium',
    availableCategories: ['Tax', 'Risk'],
  });
  click('Cancel');
  expect(onClose).toHaveBeenCalledOnce();
  view.rerender(generator(false));
  expect(screen.queryByTestId('ai-article-generator-page')).toBeNull();
  view.rerender(generator());
  expect((topic() as HTMLInputElement).value).toBe('');
  await waitFor(() =>
    expect(screen.getByDisplayValue('No template').hasAttribute('disabled')).toBe(false),
  );
});

it('ignores templates from a previous session and leaves unmatched categories unset', async () => {
  const stale = Promise.withResolvers<unknown[]>();
  getTemplates
    .mockReturnValueOnce(stale.promise)
    .mockResolvedValue([{ id: 'fresh', name: 'Current' }]);
  const view = render(generator());
  view.rerender(generator(false));
  view.rerender(generator());
  await screen.findByText('Current');
  await act(async () => {
    stale.resolve([{ id: 'old', name: 'Obsolete' }]);
  });
  expect(screen.queryByText('Obsolete')).toBeNull();
  expect(screen.getByText('Current')).toBeTruthy();
  change(topic(), 'Savings');
  AI.generateArticle.mockResolvedValue({ ...article, suggestedCategoryName: 'Unknown' });
  click(generate);
  await waitFor(() => expect(onGenerated).toHaveBeenCalledOnce());
  expect(onGenerated.mock.calls[0][0].categoryId).toBeUndefined();
});

const metadata = { articleTitle: 'Budget', articleExcerpt: 'A guide', articleCategory: 'Advice' };
function panel(text: string) {
  const editor = new Editor({ extensions: [StarterKit], content: '<p>' + text + '</p>' });
  onTestFinished(() => editor.destroy());
  const props = { editor, onClose, ...metadata };
  const view = render(<AIWritingPanel {...props} isOpen />);
  const select = (from: number, to = from) =>
    act(() => {
      editor.commands.setTextSelection({ from, to });
    });
  return {
    editor,
    select,
    close: () => view.rerender(<AIWritingPanel {...props} isOpen={false} />),
  };
}
const ask = (action?: string) =>
  fireEvent(window, new CustomEvent('tiptap:ai-execute', { detail: { action } }));

it('limits transformations to the selection and lets the writer restore and apply an earlier suggestion', async () => {
  const { editor, select } = panel('Reduce fees');
  expect(button('Improve Writing').hasAttribute('disabled')).toBe(true);
  expect(button('Generate Callout').hasAttribute('disabled')).toBe(true);
  select(1, 7);
  expect(screen.getByText('6 chars selected')).toBeTruthy();
  AI.generate
    .mockResolvedValueOnce({ action: 'improve', result: '<strong>Lower</strong>', tokensUsed: 12 })
    .mockResolvedValueOnce({ action: 'tone', result: 'Cut' });
  click('Improve Writing');
  await screen.findByText('12 tokens');
  expect(AI.generate).toHaveBeenCalledWith(
    expect.objectContaining({
      ...metadata,
      action: 'improve',
      content: 'Reduce',
      context: 'Reduce fees',
    }),
  );
  click('Copy');
  expect(writeText).toHaveBeenCalledWith('Lower');
  click('Change Tone');
  click(/Friendly/);
  await screen.findByText('Cut');
  expect(AI.generate).toHaveBeenLastCalledWith(
    expect.objectContaining({ action: 'tone', tone: 'friendly', content: 'Reduce' }),
  );
  expect(editor.getText()).toBe('Reduce fees');
  click('Clear');
  click('Recent (2)');
  click(/Improve Writing Reduce/);
  expect(screen.getByText('Lower')).toBeTruthy();
  click('Replace');
  expect(editor.getHTML()).toBe('<p><strong>Lower</strong> fees</p>');
  expect(screen.queryByText('AI Result')).toBeNull();
  expect(AI.generate).toHaveBeenCalledTimes(2);
});

it('continues from the last 2,000 characters before the cursor and inserts without removing following words', async () => {
  const before = 'Start' + 'a'.repeat(2000);
  const { editor, select } = panel(before + 'End');
  click('Continue Writing');
  expect(screen.getByText(/Place your cursor/)).toBeTruthy();
  expect(AI.generate).not.toHaveBeenCalled();
  click('Dismiss');
  select(1 + before.length);
  AI.generate.mockResolvedValue({ action: 'continue', result: 'Next' });
  click('Continue Writing');
  await screen.findByText('Next');
  expect(AI.generate.mock.calls[0][0]).toMatchObject({
    content: 'a'.repeat(2000),
    context: before.slice(0, 500),
  });
  click('Insert');
  expect(editor.getText()).toBe(before + 'NextEnd');
});

it('keeps analysis read-only, shows warnings and reads the whole article for a check', async () => {
  const content = 'b'.repeat(8000);
  const { editor } = panel(content + 'Tail');
  AI.generate
    .mockResolvedValueOnce({
      action: 'compliance_check',
      result: 'Review',
      warnings: ['Include risks'],
    })
    .mockResolvedValueOnce({
      action: 'seo_optimize',
      result: 'SEO',
      suggestions: ['Shorten title'],
    })
    .mockResolvedValueOnce({
      action: 'headline',
      result: 'Choices',
      suggestions: ['Saving now', 'Starting small'],
    });
  click('Compliance Check');
  expect(screen.getByText(/Reviewing content/)).toBeTruthy();
  await screen.findByText('Include risks');
  expect(screen.queryByText('Insert')).toBeNull();
  click('SEO Analysis');
  expect(screen.getByText(/Analysing SEO/)).toBeTruthy();
  await screen.findByText('Shorten title');
  expect(screen.queryByText('Insert')).toBeNull();
  click('Generate Headlines');
  await screen.findByText('Suggestions');
  click('2. Starting small');
  expect(writeText).toHaveBeenCalledWith('Starting small');
  expect(screen.queryByText('Insert')).toBeNull();
  expect(AI.generate.mock.calls.map(([request]) => request.action)).toEqual([
    'compliance_check',
    'seo_optimize',
    'headline',
  ]);
  // A headline needs only the opening; a check that stops half way would mislead.
  expect(AI.generate.mock.calls.map(([request]) => request.content)).toEqual([
    content + 'Tail',
    content + 'Tail',
    content,
  ]);
  expect(editor.getText()).toBe(content + 'Tail');
});

it('submits a custom prompt only on the shortcut or button and recovers after a provider error', async () => {
  const content = 'c'.repeat(4000);
  panel(content + 'Tail');
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  AI.generate
    .mockRejectedValueOnce(new Error('Assistant unavailable'))
    .mockResolvedValueOnce({ action: 'custom', result: 'New draft' });
  click('Custom Prompt');
  const prompt = screen.getByPlaceholderText(/Rewrite this section/);
  await waitFor(() => expect(document.activeElement).toBe(prompt));
  const key = 'Enter';
  fireEvent.keyDown(prompt, { key, ctrlKey: true });
  expect(button('Generate').hasAttribute('disabled')).toBe(true);
  change(prompt, 'Write an intro');
  fireEvent.keyDown(prompt, { key });
  expect(AI.generate).not.toHaveBeenCalled();
  fireEvent.keyDown(prompt, { key, metaKey: true });
  expect(button('Generate').hasAttribute('disabled')).toBe(true);
  await screen.findByText('Assistant unavailable');
  expect(log).toHaveBeenCalledWith('AI writing error:', expect.any(Error));
  click('Dismiss');
  click('Generate');
  await screen.findByText('New draft');
  expect(AI.generate).toHaveBeenLastCalledWith(
    expect.objectContaining({
      action: 'custom',
      prompt: 'Write an intro',
      content,
    }),
  );
  click('Recent (1)');
  expect(screen.getByText('c'.repeat(100) + '...')).toBeTruthy();
  click('Custom Prompt');
  expect(screen.queryByPlaceholderText(/Rewrite this section/)).toBeNull();
});

it('ignores empty drafts and handles editor commands only while the assistant is open', async () => {
  const { editor, close } = panel('');
  ask();
  ask('excerpt');
  expect(screen.getByText(/Select text in the editor/)).toBeTruthy();
  expect(AI.generate).not.toHaveBeenCalled();
  act(() => {
    editor.commands.setContent('Investment guide');
  });
  AI.generate.mockResolvedValue({
    action: 'excerpt',
    result: '<strong>Summary</strong>',
  });
  ask('excerpt');
  await screen.findByText('Summary');
  expect(AI.generate).toHaveBeenCalledWith(
    expect.objectContaining({ action: 'excerpt', content: 'Investment guide' }),
  );
  close();
  expect(screen.queryByText('AI Writing Assistant')).toBeNull();
  ask('excerpt');
  expect(AI.generate).toHaveBeenCalledOnce();
});
