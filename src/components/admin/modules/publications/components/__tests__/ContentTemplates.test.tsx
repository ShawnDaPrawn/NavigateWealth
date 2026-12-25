import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render as rtlRender, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactElement } from 'react';
import { ContentTemplates } from '../ContentTemplates';
import { PublicationsAPI } from '../../api';
import { toast } from 'sonner';

const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

vi.mock('../../api', () => ({
  PublicationsAPI: {
    Templates: {
      getTemplates: vi.fn().mockResolvedValue([]),
      createTemplate: vi.fn(),
      updateTemplate: vi.fn(),
      deleteTemplate: vi.fn(),
      seedDefaults: vi.fn(),
    },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  api.getTemplates.mockResolvedValue([]);
});

describe('ContentTemplates', () => {
  it('shows the empty state after the template query resolves', async () => {
    render(<ContentTemplates />);
    expect(await screen.findByText('No templates yet')).toBeDefined();
  });

  it('marks the template list as busy while the request is pending', () => {
    render(<ContentTemplates />);
    expect(screen.getByLabelText('Loading templates').getAttribute('aria-busy')).toBe('true');
  });
});

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const api = vi.mocked(PublicationsAPI.Templates);
const template = {
  id: 't1',
  name: 'Monthly note',
  description: 'For investors',
  body: '<h2>Funds</h2><script>example</script>',
  tags: ['market'],
  icon: '📰',
  is_system: true,
  sort_order: 1,
  is_active: true,
  created_at: '2026-01-01',
  updated_at: '2026-01-01',
};
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const type = (pattern: RegExp, value: string) =>
  fireEvent.change(screen.getByPlaceholderText(pattern), { target: { value } });
afterEach(() => vi.restoreAllMocks());

it('focuses the first missing field and retains the draft after a rejected creation', async () => {
  api.createTemplate.mockRejectedValueOnce(new Error('unavailable'));
  render(<ContentTemplates />);
  fireEvent.click(await screen.findByText('New Template'));
  click('Create template');
  expect(document.activeElement?.id).toBe('template-name');
  type(/Market commentary/, '  Monthly note  ');
  click('Create template');
  expect(document.activeElement?.id).toBe('template-description');
  expect(api.createTemplate).not.toHaveBeenCalled();
  type(/Brief description/, ' For investors ');
  type(/market, analysis/, ' market, , retirement,  ');
  type(/Section Title/, '<p>Draft</p>');
  click('Create template');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to create template'));
  expect(api.createTemplate).toHaveBeenCalledWith(
    expect.objectContaining({
      name: template.name,
      description: template.description,
      body: '<p>Draft</p>',
      tags: ['market', 'retirement'],
    }),
  );
  api.getTemplates.mockResolvedValue([template]);
  click('Create template');
  expect(await screen.findByText(template.name)).toBeTruthy();
  expect(api.createTemplate.mock.calls[1]).toEqual(api.createTemplate.mock.calls[0]);
});

it('sanitizes the preview and loads the edited template by id', async () => {
  api.getTemplates.mockResolvedValue([template]);
  api.updateTemplate.mockRejectedValueOnce(new Error('unavailable'));
  const { container } = render(<ContentTemplates />);
  await screen.findByText('System');
  click('Preview');
  expect(screen.getByText('Funds')).toBeTruthy();
  expect(container.querySelector('script')).toBeNull();
  click('Preview');
  expect(screen.queryByText('Funds')).toBeNull();
  click('Edit');
  expect(screen.getByDisplayValue('market')).toBeTruthy();
  type(/Market commentary/, 'Daily note');
  click('Save template');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to update template'));
  api.getTemplates.mockResolvedValue([{ ...template, name: 'Daily note' }]);
  click('Save template');
  expect(await screen.findByText('Daily note')).toBeTruthy();
  expect(api.updateTemplate).toHaveBeenCalledWith(
    template.id,
    expect.objectContaining({ name: 'Daily note', tags: ['market'] }),
  );
});

it('requires confirmation before deleting a template and refreshes the list', async () => {
  api.getTemplates.mockResolvedValue([template]);
  render(<ContentTemplates />);
  await screen.findByText(template.name);
  click('Delete');
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByText('Cancel'));
  expect(api.deleteTemplate).not.toHaveBeenCalled();
  api.getTemplates.mockResolvedValue([]);
  click('Delete');
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByText('Delete'));
  expect(await screen.findByText('No templates yet')).toBeTruthy();
  expect(api.deleteTemplate).toHaveBeenCalledExactlyOnceWith(template.id);
});

it('recovers from a failed read and an expired edit link, then loads defaults', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  api.getTemplates.mockRejectedValueOnce(new Error('Offline'));
  rtlRender(
    <MemoryRouter initialEntries={['/?page=template-missing']}>
      <ContentTemplates />
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByText('Try again'));
  fireEvent.click(await screen.findByText('Back to templates'));
  api.getTemplates.mockResolvedValue([{ ...template, body: '', tags: [] }]);
  fireEvent.click(screen.getAllByText('Load Defaults')[0]);
  expect(await screen.findByText(template.name)).toBeTruthy();
  expect(api.seedDefaults).toHaveBeenCalledOnce();
  click('Preview');
  expect(screen.getByText('Empty template')).toBeTruthy();
});
