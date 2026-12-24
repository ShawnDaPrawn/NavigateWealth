import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { UploadDocumentDialog } from '../UploadDocumentDialog';

const post = vi.hoisted(() => vi.fn());
vi.mock('@/components/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 'adviser' } }) }));
vi.mock('@/utils/api', () => ({ api: { post } }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

// Radix scrolls the selected option into view when the menu opens.
beforeAll(() => {
  if (!('scrollIntoView' in HTMLElement.prototype)) {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      value: vi.fn(),
      configurable: true,
    });
    return () => {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    };
  }
});
beforeEach(() => {
  vi.resetAllMocks();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const first = { id: 'a', title: 'Schedule' };
const second = { id: 'b', title: 'Advice' };
const button = (name = 'Upload') => screen.getByRole<HTMLButtonElement>('button', { name });
const click = (name?: string) => fireEvent.click(button(name));
const tab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }));
const enter = (name: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
const submitPath = '/documents/client-1/upload';

function show(id = 'client-1') {
  const callbacks = { onOpenChange: vi.fn(), onUploaded: vi.fn(), onLinkAdded: vi.fn() };
  render(<UploadDocumentDialog open selectedClient={{ id }} {...callbacks} />);
  return callbacks;
}

async function select(name: string, index = 0) {
  fireEvent.keyDown(screen.getAllByRole('combobox')[index], { key: 'Enter' });
  fireEvent.keyDown(await screen.findByRole('option', { name }), { key: 'Enter' });
}

function attach(names: string[], index = 0) {
  const files = names.map((name) => new File(['sample'], name, { type: 'application/pdf' }));
  const input = screen.getByRole('dialog').querySelectorAll('input[type=file]')[index];
  fireEvent.change(input, { target: { files } });
}

function fields(index = 0): Record<string, FormDataEntryValue> {
  const [url, body] = post.mock.calls[index];
  expect(url).toBe(submitPath);
  expect(body).toBeInstanceOf(FormData);
  const { file, ...rest } = Object.fromEntries(body as FormData);
  return { ...rest, file: (file as File).name };
}

it('requires a category and title for a single file and reports the saved document once', async () => {
  const { onUploaded, onLinkAdded, onOpenChange } = show();
  post.mockResolvedValue({ document: first });
  expect(button().disabled).toBe(true);
  attach(['life.pdf']);
  expect(button().disabled).toBe(true);
  await select('Life Insurance');
  expect(button().disabled).toBe(true);
  enter(/Title/, 'Schedule');
  enter(/Policy number/, 'L-123');
  click();
  expect(button('Uploading').disabled).toBe(true);
  await waitFor(() => expect(onUploaded).toHaveBeenCalledWith([first], ['a']));
  expect(post).toHaveBeenCalledOnce();
  expect(fields()).toEqual({
    file: 'life.pdf',
    title: 'Schedule',
    productCategory: 'Life',
    policyNumber: 'L-123',
    uploadedBy: 'adviser',
  });
  expect(onLinkAdded).not.toHaveBeenCalled();
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(button().disabled).toBe(true);
});

it.each([
  ['Annual', 'Annual', 'Annual (1)', 'Annual (2)'],
  ['', '2026.01', '2026.01', 'quote'],
])(
  'groups files under a shared pack and applies title "%s"',
  async (title, packTitle, one, two) => {
    const { onUploaded } = show();
    post.mockResolvedValueOnce({ document: first }).mockResolvedValueOnce({ document: second });
    await select('General');
    attach(['2026.01.pdf', 'quote.pdf']);
    if (title) enter(/Title/, title);
    click();
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith([first, second], ['a', 'b']));
    expect(fields()).toMatchObject({
      packId: expect.stringMatching(/^pack_/),
      packTitle,
      title: one,
      file: '2026.01.pdf',
    });
    expect(fields(1)).toMatchObject({
      packId: fields().packId,
      packTitle,
      title: two,
      file: 'quote.pdf',
    });
  },
);

it('validates every subcategory before posting and keeps custom names on the right files', async () => {
  const { onUploaded } = show();
  tab('Subcategory group');
  await select('Investment');
  enter(/Pack name/, 'Onboarding');
  expect(button('Remove group').disabled).toBe(true);
  attach(['application.pdf']);
  click();
  expect(toast.error).toHaveBeenCalledWith('All subcategory groups must have a name');
  await select('Application Forms', 1);
  click('Add another subcategory group');
  await select('Other', 2);
  fireEvent.change(screen.getByPlaceholderText('Custom name'), {
    target: { value: 'Tax certificates' },
  });
  click();
  expect(toast.error).toHaveBeenCalledWith('Please add files to the "Tax certificates" group');
  expect(post).not.toHaveBeenCalled();
  attach(['tax.pdf'], 1);
  click('Add another subcategory group');
  fireEvent.click(screen.getAllByRole('button', { name: 'Remove group' })[2]);
  post.mockResolvedValueOnce({ document: first }).mockResolvedValueOnce({ document: second });
  click();
  await waitFor(() => expect(onUploaded).toHaveBeenCalledWith([first, second], ['a', 'b']));
  expect(fields()).toMatchObject({
    packTitle: 'Onboarding',
    subcategory: 'Application Forms',
    title: 'application',
  });
  expect(fields(1)).toMatchObject({
    packTitle: 'Onboarding',
    packId: fields().packId,
    subcategory: 'Tax certificates',
    title: 'tax',
  });
});

it('stops a failed pack without reporting completion or clearing the selection', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { onUploaded, onOpenChange } = show();
  post.mockResolvedValueOnce({ document: first }).mockRejectedValueOnce(new Error('File rejected'));
  await select('General');
  attach(['one.pdf', 'two.pdf', 'three.pdf']);
  click();
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('File rejected'));
  expect(post).toHaveBeenCalledTimes(2);
  expect(toast.success).not.toHaveBeenCalled();
  expect(onUploaded).not.toHaveBeenCalled();
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(screen.getByText('3 files selected')).toBeTruthy();
  expect(button().disabled).toBe(false);
  click('Cancel');
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(screen.queryByText('3 files selected')).toBeNull();
});

it('keeps link details for retry and saves them against the selected client', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { onLinkAdded, onUploaded, onOpenChange } = show();
  const url = 'https://client.example.test/';
  tab('Add link');
  enter(/Title/, 'Online statement');
  expect(button('Add link').disabled).toBe(true);
  enter(/URL/, url);
  expect(button('Add link').disabled).toBe(true);
  await select('Estate Planning');
  enter(/Policy number/, 'E-42');
  enter(/Description/, 'Client portal');
  post.mockRejectedValueOnce('offline').mockResolvedValueOnce({ document: second });
  click('Add link');
  expect(button('Adding').disabled).toBe(true);
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to add link'));
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(onLinkAdded).not.toHaveBeenCalled();
  click('Add link');
  await waitFor(() => expect(onLinkAdded).toHaveBeenCalledWith(second));
  expect(post).toHaveBeenLastCalledWith('/documents/client-1/link', {
    title: 'Online statement',
    url,
    description: 'Client portal',
    productCategory: 'Estate',
    policyNumber: 'E-42',
    uploadedBy: 'adviser',
  });
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(onUploaded).not.toHaveBeenCalled();
  expect(button('Add link').disabled).toBe(true);
});

it('does not submit a file or an external link without a client ID', async () => {
  const { onOpenChange } = show('');
  await select('General');
  attach(['policy.pdf']);
  enter(/Title/, 'Schedule');
  click();
  tab('Add link');
  enter(/Title/, 'Statement');
  enter(/URL/, 'https://example.test/');
  click('Add link');
  expect(toast.error).toHaveBeenCalledWith('Please fill in all required fields');
  expect(post).not.toHaveBeenCalled();
  expect(onOpenChange).not.toHaveBeenCalled();
});
