import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, renderInRouter, screen, waitFor } from '@/test/utils';
import { EmailTemplateEditor } from '../EmailTemplateEditor';
import { GlobalFooterEditor } from '../GlobalFooterEditor';

const api = vi.hoisted(() => ({
  getTemplate: vi.fn(),
  saveTemplate: vi.fn(),
  getFooterSettings: vi.fn(),
  saveFooterSettings: vi.fn(),
}));
vi.mock('../../api', () => ({ communicationApi: api }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
type ChangeBody = (html: string, change: unknown, by: string) => void;
const body = vi.hoisted(() => ({ change: (() => {}) as ChangeBody }));
vi.mock('../../../../components/FormattedTextBox', () => ({
  FormattedTextBox: ({ value, onChange }: { value: string; onChange: ChangeBody }) => {
    body.change = onChange;
    return <textarea aria-label="Email Body" value={value} readOnly />;
  },
}));

const template = {
  id: 'welcome',
  name: 'Welcome',
  enabled: true,
  subject: 'Welcome',
  title: 'Welcome',
  greeting: 'Hello',
  bodyHtml: 'Hi<p>there</p>',
  fields: [],
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const type = (shown: string, value: string) =>
  fireEvent.change(screen.getByDisplayValue(shown), { target: { value } });
const BACK = 'Back to transactional emails';

beforeEach(() => {
  vi.clearAllMocks();
  api.getTemplate.mockResolvedValue(template);
  api.saveTemplate.mockImplementation(async (sent: object) => ({ ...sent }));
  api.getFooterSettings.mockResolvedValue({
    companyName: 'Firm',
    address: 'Office<br />Durban',
    socialLinks: {},
  });
});

it('asks before a changed email is left, and not once it is saved', async () => {
  const onBack = vi.fn();
  renderInRouter(<EmailTemplateEditor templateId="welcome" onBack={onBack} />);
  await screen.findByDisplayValue('Hello');
  type('Hello', 'Good day');
  press(BACK);
  press('Stay on Page');
  expect(onBack).not.toHaveBeenCalled();
  press('Save changes');
  await waitFor(() => expect(api.saveTemplate).toHaveBeenCalledOnce());
  await waitFor(() =>
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save changes' }).disabled).toBe(
      false,
    ),
  );
  press(BACK);
  expect(onBack).toHaveBeenCalledOnce();
});

it('takes the text box writing the body its own way for no change, and typing in it for one', async () => {
  const onBack = vi.fn();
  renderInRouter(<EmailTemplateEditor templateId="welcome" onBack={onBack} />);
  await screen.findByDisplayValue('Hello');
  act(() => body.change('<p>Hi</p><p>there</p>', null, 'api'));
  press(BACK);
  expect(onBack).toHaveBeenCalledOnce();
  act(() => body.change('<p>Hi</p><p>all</p>', null, 'user'));
  act(() => body.change('<p>Hi</p><p>all</p>', null, 'api'));
  press(BACK);
  expect(onBack).toHaveBeenCalledOnce();
  press('Discard Changes');
  expect(onBack).toHaveBeenCalledTimes(2);
});

it('keeps what is typed while the email is being saved', async () => {
  let finish = () => {};
  api.saveTemplate.mockImplementation(
    (sent: object) => new Promise((resolve) => (finish = () => resolve({ ...sent }))),
  );
  renderInRouter(<EmailTemplateEditor templateId="welcome" onBack={vi.fn()} />);
  await screen.findByDisplayValue('Hello');
  type('Hello', 'Good day');
  press('Save changes');
  type('Good day', 'Good day, all');
  await act(async () => finish());
  expect(screen.getByDisplayValue('Good day, all')).toBeTruthy();
  press(BACK);
  expect(screen.getByRole('alertdialog')).toBeTruthy();
});

it('offers to load an email again when that failed', async () => {
  api.getTemplate.mockRejectedValueOnce(new Error('offline'));
  renderInRouter(<EmailTemplateEditor templateId="welcome" onBack={vi.fn()} />);
  expect(await screen.findByText('This email could not be loaded')).toBeTruthy();
  press('Try again');
  expect(await screen.findByDisplayValue('Hello')).toBeTruthy();
});

it('never offers an empty footer to save when the stored one could not be loaded', async () => {
  const onBack = vi.fn();
  api.getFooterSettings.mockRejectedValueOnce(new Error('offline'));
  renderInRouter(<GlobalFooterEditor onBack={onBack} />);
  expect(await screen.findByText('The footer could not be loaded')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  press('Try again');
  await screen.findByDisplayValue('Firm');
  press(BACK);
  expect(onBack).toHaveBeenCalledOnce();

  type('Firm', 'Our firm');
  press(BACK);
  press('Stay on Page');
  expect(onBack).toHaveBeenCalledOnce();
  press('Save changes');
  await waitFor(() =>
    expect(api.saveFooterSettings).toHaveBeenCalledWith(
      expect.objectContaining({ companyName: 'Our firm', address: 'Office<br />Durban' }),
    ),
  );
  await waitFor(() =>
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save changes' }).disabled).toBe(
      false,
    ),
  );
  press(BACK);
  expect(onBack).toHaveBeenCalledTimes(2);
});
