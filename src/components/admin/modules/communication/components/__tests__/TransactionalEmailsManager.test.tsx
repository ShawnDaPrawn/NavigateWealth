import { beforeEach, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { fireEvent, renderInRouter, screen, waitFor } from '@/test/utils';
import { TransactionalEmailsManager } from '../TransactionalEmailsManager';

const api = vi.hoisted(() => ({
  getAllTemplates: vi.fn(),
  toggleTemplate: vi.fn(),
  getTemplate: vi.fn(),
  getFooterSettings: vi.fn(),
}));
vi.mock('../../api', () => ({ communicationApi: api }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../../../../components/FormattedTextBox', () => ({
  FormattedTextBox: () => <textarea aria-label="Email Body" readOnly />,
}));

const templates = [
  { id: 'welcome', name: 'Welcome', subject: 'Welcome to the practice', enabled: true },
  { id: 'signature_request', name: 'Signature request', subject: 'Please sign', enabled: true },
];
const onEditorPageChange = vi.fn();
const open = () =>
  renderInRouter(<TransactionalEmailsManager onEditorPageChange={onEditorPageChange} />);
const theSwitch = (name: string) => screen.getByRole('switch', { name: `Send ${name}` });
const isOn = (name: string) => theSwitch(name).getAttribute('aria-checked') === 'true';

beforeEach(() => {
  vi.clearAllMocks();
  api.getAllTemplates.mockResolvedValue(templates);
  api.toggleTemplate.mockResolvedValue(undefined);
  api.getTemplate.mockResolvedValue({ ...templates[0], title: 'Welcome', fields: [] });
  api.getFooterSettings.mockResolvedValue({ companyName: 'Firm', address: '', socialLinks: {} });
});

it('switches an email off and on again', async () => {
  open();
  await screen.findByText('Welcome to the practice');
  fireEvent.click(theSwitch('Welcome'));
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Email type disabled'));
  expect(api.toggleTemplate).toHaveBeenLastCalledWith('welcome', false);
  expect(isOn('Welcome')).toBe(false);
  expect(isOn('Signature request')).toBe(true);

  fireEvent.click(theSwitch('Welcome'));
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Email type enabled'));
  expect(isOn('Welcome')).toBe(true);
});

it('puts the switch back and says why when the server refuses', async () => {
  const reason = 'This email cannot be switched off: it carries the link a signer needs to sign.';
  api.toggleTemplate.mockRejectedValue(new Error(reason));
  open();
  await screen.findByText('Please sign');
  fireEvent.click(theSwitch('Signature request'));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith('The setting was not changed', {
      description: reason,
    }),
  );
  expect(isOn('Signature request')).toBe(true);
  expect(toast.success).not.toHaveBeenCalled();
});

it('says when the list could not be loaded, and loads it again', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  api.getAllTemplates.mockRejectedValueOnce(new Error('offline'));
  open();
  await screen.findByText("Couldn't load the automatic emails");
  expect(screen.queryByRole('switch')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('Welcome to the practice');
});

it('opens a template and the footer as pages of their own, and comes back', async () => {
  open();
  await screen.findByText('Welcome to the practice');
  fireEvent.click(screen.getByRole('button', { name: 'Edit Welcome' }));
  await waitFor(() => expect(api.getTemplate).toHaveBeenCalledWith('welcome'));
  expect(onEditorPageChange).toHaveBeenLastCalledWith(true);
  fireEvent.click(await screen.findByRole('button', { name: 'Back to transactional emails' }));
  await screen.findByText('Welcome to the practice');
  expect(onEditorPageChange).toHaveBeenLastCalledWith(false);
  // What the editor saved is on the list.
  expect(api.getAllTemplates).toHaveBeenCalledTimes(2);

  fireEvent.click(screen.getByRole('button', { name: 'Global footer settings' }));
  await waitFor(() => expect(api.getFooterSettings).toHaveBeenCalled());
  fireEvent.click(await screen.findByRole('button', { name: 'Back to transactional emails' }));
  await screen.findByText('Welcome to the practice');
});
