import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AIBrandTemplates } from '../AIBrandTemplates';

const template = {
  id: 't1',
  name: 'Savings guide',
  description: 'Family finances',
  icon: 'BookOpen',
  color: 'text-teal-700',
  bgColor: 'bg-teal-50',
  platforms: ['linkedin'],
  tone: 'friendly',
  goal: 'education',
  topicPrompt: 'Savings',
  includeHashtags: true,
  includeCTA: true,
  additionalInstructions: 'Use clear terms',
};
const library = {
  templates: [template],
  createTemplate: vi.fn(),
  updateTemplate: vi.fn(),
  deleteTemplate: vi.fn(),
};
const ai = { isConfigured: true, generatePostText: vi.fn(), refetchStatus: vi.fn() };
const service = vi.fn();
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('../../hooks/useCustomTemplates', () => ({ useCustomTemplates: () => library }));
vi.mock('../../hooks/useSocialMediaAI', () => ({ useSocialMediaAI: () => service() ?? ai }));

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// The edit and delete controls on the single custom card have icons only.
const templateActions = () => screen.getAllByRole('button', { name: '' });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const fill = (placeholder: RegExp, value: string) =>
  fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });

it('distinguishes setup problems from a failed service check and offers retry only for the latter', () => {
  service.mockReturnValueOnce({ statusLoading: true });
  const view = render(<AIBrandTemplates />);
  expect(screen.getByLabelText('Checking the AI service').getAttribute('aria-busy')).toBe('true');
  service.mockReturnValueOnce({ ...ai, statusError: 'Offline' });
  view.rerender(<AIBrandTemplates />);
  click('Try again');
  expect(ai.refetchStatus).toHaveBeenCalledOnce();
  service.mockReturnValueOnce({ isConfigured: false });
  view.rerender(<AIBrandTemplates />);
  expect(screen.getByRole('alert').textContent).toContain('not set up');
  expect(screen.queryByText('Try again')).toBeNull();
});

it('validates required fields and saves the chosen platform and branding', async () => {
  render(<AIBrandTemplates />);
  click('New Template');
  fill(/Weekly Newsletter/, '  Market notes ');
  fill(/AI should focus/, ' Explain risk ');
  click('Create Template');
  expect(toast.error).toHaveBeenCalledWith('Please fill in all required fields');
  expect(library.createTemplate).not.toHaveBeenCalled();
  fill(/Short description/, ' Investor news ');
  fill(/Weekly market update/, ' Weekly ');
  click('LinkedIn');
  click('Instagram');
  fireEvent.click(screen.getByTitle('Emerald'));
  fireEvent.click(screen.getByLabelText('Hashtags'));
  fireEvent.click(screen.getByLabelText('CTA'));
  click('Create Template');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(library.createTemplate).toHaveBeenCalledWith(
    expect.objectContaining({
      name: 'Market notes',
      description: 'Investor news',
      additionalInstructions: 'Explain risk',
      topicPrompt: 'Weekly',
      platforms: ['instagram'],
      includeHashtags: false,
      includeCTA: false,
      color: 'text-emerald-700',
      bgColor: 'bg-emerald-50',
    }),
  );
});

it('keeps unsaved changes after a failed update and retries against the same template', async () => {
  library.updateTemplate.mockRejectedValueOnce(new Error('offline'));
  render(<AIBrandTemplates />);
  fireEvent.click(templateActions()[0]);
  expect(screen.getByDisplayValue(template.topicPrompt)).toBeTruthy();
  fill(/Short description/, 'Updated advice');
  await act(async () => {
    click('Save Changes');
  });
  expect(screen.getByDisplayValue('Updated advice')).toBeTruthy();
  click('Save Changes');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(library.updateTemplate).toHaveBeenLastCalledWith({
    id: template.id,
    updates: expect.objectContaining({ description: 'Updated advice', tone: 'friendly' }),
  });
  expect(library.createTemplate).not.toHaveBeenCalled();
});

it('cancels deletion, then clears the selected template only on confirmation', async () => {
  render(<AIBrandTemplates />);
  fireEvent.click(screen.getByText(template.name));
  const remove = templateActions()[1];
  fireEvent.click(remove);
  click('Cancel');
  expect(library.deleteTemplate).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue('Savings')).toBeTruthy();
  fireEvent.click(remove);
  click('Delete');
  await waitFor(() => expect(screen.queryByDisplayValue('Savings')).toBeNull());
  expect(library.deleteTemplate).toHaveBeenCalledWith(template.id);
});

it('formats generated tags for copying and keeps them separate for the composer', async () => {
  const use = vi.fn();
  const writeText = vi.fn().mockResolvedValue(undefined);
  const post = {
    platform: 'linkedin',
    content: 'Save regularly',
    hashtags: ['plan', 'save'],
    callToAction: 'Learn more',
    characterCount: 14,
    characterLimit: 3000,
  };
  ai.generatePostText.mockResolvedValue({ success: true, data: { posts: [post] } });
  render(<AIBrandTemplates onUseContent={use} />);
  fireEvent.click(screen.getByText(template.name));
  fill(/savings guide topic/, '  Education funds ');
  click('Generate from Template');
  expect(await screen.findByText('Learn more')).toBeTruthy();
  expect(ai.generatePostText).toHaveBeenCalledWith(
    expect.objectContaining({
      topic: 'Education funds',
      platforms: ['linkedin'],
      additionalInstructions: template.additionalInstructions,
    }),
  );
  click('Use in Post');
  expect(use).toHaveBeenCalledWith('linkedin', post.content, post.hashtags);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  vi.useFakeTimers();
  await act(async () => {
    click('Copy');
  });
  expect(writeText).toHaveBeenCalledWith('Save regularly\n\n#plan #save');
  expect(screen.getByText('Copied')).toBeTruthy();
  act(() => {
    vi.advanceTimersByTime(2000);
  });
  expect(screen.getByText('Copy')).toBeTruthy();
  fill(/savings guide topic/, ' ');
  click('Regenerate');
  expect(toast.error).toHaveBeenCalledWith('Please enter the topic details');
  expect(ai.generatePostText).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByText('Financial Tip'));
  expect(screen.queryByText(post.content)).toBeNull();
});
