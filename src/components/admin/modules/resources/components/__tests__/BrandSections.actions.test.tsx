import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { LogosSection } from '../LogosSection';
import { GuidelinesSection } from '../GuidelinesSection';
import { CollateralSection } from '../CollateralSection';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('@/utils/api/client', () => ({ api }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const update = vi.fn();
const png = new File(['sample'], 'mark.png', { type: 'image/png' });
const pdf = new File(['sample'], 'guide.pdf', { type: 'application/pdf' });
const scroll = HTMLElement.prototype.scrollIntoView;
afterEach(() => {
  HTMLElement.prototype.scrollIntoView = scroll;
  vi.resetAllMocks();
});

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const change = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } });
const attach = (input: HTMLElement, ...files: File[]) =>
  fireEvent.change(input, { target: { files } });
function choose(name: string) {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
  fireEvent.keyDown(screen.getByRole('option', { name }), { key: 'Enter' });
}

const mark = {
  id: 'm',
  variant: 'light_icon_only',
  label: 'Light mark',
  fileName: 'mark.png',
  fileSize: 2048,
  mimeType: 'image/png',
  signedUrl: 'data:image/png;base64,AA==',
  assets: [
    { format: 'png', signedUrl: '/png', fileName: 'mark.png' },
    { format: 'svg', signedUrl: null },
  ],
  usageNotes: 'Digital only',
  previousVersions: [{}, {}],
};

describe('logo library', () => {
  it('offers only signed downloads and retains a selected theme and notes when replacing', async () => {
    api.get.mockResolvedValue({ logos: [mark] });
    api.post.mockResolvedValue({ logos: [{ ...mark, usageNotes: 'Screen and print' }] });
    render(<LogosSection onUpdate={update} />);
    fireEvent.click(await screen.findByAltText('Light mark'));
    const preview = within(screen.getByRole('dialog'));
    expect(preview.getByText('Light Theme - Icon Only')).toBeTruthy();
    expect(preview.getByAltText('Light mark').getAttribute('src')).toBe(mark.signedUrl);
    expect(preview.getByRole('link', { name: 'png' }).getAttribute('download')).toBe('mark.png');
    expect(preview.queryByRole('link', { name: 'svg' })).toBeNull();
    click('Replace');
    expect(screen.getByText('Light - Icon Only')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    const fileInput = document.querySelector<HTMLInputElement>('input[accept="image/png"]')!;
    attach(fileInput, png);
    attach(fileInput);
    expect(button('Upload').hasAttribute('disabled')).toBe(true);
    attach(fileInput, png);
    attach(document.querySelector('input[accept="application/pdf"]')!, pdf);
    change(screen.getByDisplayValue('Digital only'), 'Screen and print');
    click('Upload');
    expect(await screen.findByText('Screen and print', { selector: 'p' })).toBeTruthy();
    expect(api.post).toHaveBeenCalledWith('/brand/logos/upload', expect.any(FormData));
    const data = api.post.mock.calls[0][1] as FormData;
    expect(data.get('pngFile')).toBe(png);
    expect(data.get('pdfFile')).toBe(pdf);
    expect(Object.fromEntries(data)).toMatchObject({
      variant: 'light_icon_only',
      label: 'Icon Only',
      usageNotes: 'Screen and print',
      uploadedBy: 'admin',
    });
    expect(update).toHaveBeenCalledOnce();
  });

  it('shows a PDF fallback, clears cancelled files and lets a generic upload switch themes', async () => {
    const documentLogo = {
      ...mark,
      variant: 'dark_logo_only',
      mimeType: 'application/pdf',
      fileName: 'print.pdf',
      signedUrl: null,
      assets: [],
      usageNotes: '',
      previousVersions: [{}],
    };
    api.get.mockResolvedValue({ logos: [documentLogo] });
    render(<LogosSection onUpdate={update} />);
    fireEvent.click(await screen.findByText('PDF Asset'));
    expect(screen.getByText('Dark Theme - Logo Only')).toBeTruthy();
    expect(screen.getByText(/does not render inline/)).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    click('Replace');
    expect(screen.getByText('Dark - Logo Only')).toBeTruthy();
    attach(document.querySelector('input[accept="application/pdf"]')!, pdf);
    click('Cancel');
    click('Upload Asset');
    choose('Dark - Icon Only');
    expect(screen.getByText(/Upload files for Icon Only/)).toBeTruthy();
    expect(button('Upload').hasAttribute('disabled')).toBe(true);
    click('Cancel');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('requires confirmation before removing a logo from the shared library', async () => {
    api.get.mockResolvedValue({ logos: [mark] });
    api.delete.mockResolvedValue({ logos: [] });
    render(<LogosSection onUpdate={update} />);
    expect(await screen.findByText('2 previous versions')).toBeTruthy();
    const remove = document.querySelector('.lucide-trash-2')!.closest('button')!;
    fireEvent.click(remove);
    click('Cancel');
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(remove);
    click('Delete logo');
    await waitFor(() => expect(update).toHaveBeenCalledOnce());
    expect(api.delete).toHaveBeenCalledWith('/brand/logos/light_icon_only');
    expect(screen.queryByAltText(mark.label)).toBeNull();
    fireEvent.click(screen.getAllByText('Upload Icon Only')[0]);
    expect(screen.getByText('Light - Icon Only')).toBeTruthy();
  });
});

describe('brand guidelines', () => {
  it('appends a rule in order, retries an unsuccessful save and confirms removal', async () => {
    const existing = { id: 'first', title: 'Spacing', description: '', order: 0 };
    api.get.mockResolvedValue({ guidelines: { rules: [existing] } });
    api.put.mockRejectedValueOnce(new Error('Offline')).mockResolvedValue({});
    render(<GuidelinesSection onUpdate={update} />);
    fireEvent.click(await screen.findByText('Add rule'));
    expect(button('Add Rule').hasAttribute('disabled')).toBe(true);
    const [title, description] = screen.getAllByRole('textbox');
    change(title, 'Clarity');
    change(description, 'Avoid jargon');
    click('Add Rule');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to add rule'));
    expect(update).not.toHaveBeenCalled();
    click('Add Rule');
    expect(await screen.findByText('Avoid jargon', { selector: 'span' })).toBeTruthy();
    expect(api.put).toHaveBeenLastCalledWith('/brand/guidelines/rules', {
      rules: [
        existing,
        { id: expect.any(String), title: 'Clarity', description: 'Avoid jargon', order: 1 },
      ],
      updatedBy: 'admin',
    });
    click('Delete rule Clarity');
    click('Cancel');
    expect(api.put).toHaveBeenCalledTimes(2);
    click('Delete rule Clarity');
    click('Remove rule');
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(api.put).toHaveBeenLastCalledWith('/brand/guidelines/rules', {
      rules: [existing],
      updatedBy: 'admin',
    });
    expect(screen.queryByText('Clarity')).toBeNull();
    expect(screen.getByText('Spacing')).toBeTruthy();
  });

  it('discards cancelled voice edits but keeps drafts after a failed save', async () => {
    const voice = { tone: 'Warm', terminology: 'Adviser', notes: '' };
    api.get.mockResolvedValue({ guidelines: { voice, rules: [] } });
    api.put.mockRejectedValueOnce(new Error('Offline')).mockResolvedValue({});
    render(<GuidelinesSection onUpdate={update} />);
    await screen.findByText('Warm');
    click('Edit');
    change(screen.getByDisplayValue('Warm'), 'Discard');
    click('Cancel');
    click('Edit');
    change(screen.getByDisplayValue('Warm'), 'Calm');
    change(screen.getByDisplayValue('Adviser'), 'Planner');
    change(screen.getByPlaceholderText(/Any other/), 'Plain words');
    click('Save');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to save brand voice'));
    expect(screen.getByDisplayValue('Calm')).toBeTruthy();
    expect(update).not.toHaveBeenCalled();
    click('Save');
    expect(await screen.findByText('Plain words', { selector: 'p' })).toBeTruthy();
    expect(api.put).toHaveBeenLastCalledWith('/brand/guidelines/voice', {
      voice: { tone: 'Calm', terminology: 'Planner', notes: 'Plain words' },
      updatedBy: 'admin',
    });
    expect(update).toHaveBeenCalledOnce();
  });

  it('refreshes the document link only after a successful upload', async () => {
    api.get
      .mockResolvedValueOnce({ guidelines: null, pdfUrl: null })
      .mockResolvedValue({ guidelines: { pdfFileName: 'guide.pdf' }, pdfUrl: '/guide' });
    api.post.mockRejectedValueOnce(new Error('Offline')).mockResolvedValue({});
    render(<GuidelinesSection onUpdate={update} />);
    const input = await screen.findByLabelText('Upload PDF');
    attach(input);
    expect(api.post).not.toHaveBeenCalled();
    attach(input, pdf);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to upload PDF'));
    expect(api.get).toHaveBeenCalledOnce();
    expect(update).not.toHaveBeenCalled();
    attach(input, pdf);
    expect(await screen.findByText('guide.pdf')).toBeTruthy();
    expect(api.post.mock.calls[1][1].get('file')).toBe(pdf);
    expect(screen.getByRole('link', { name: 'Download PDF' }).getAttribute('href')).toBe('/guide');
    expect(screen.getByLabelText('Replace')).toBe(input);
    expect(update).toHaveBeenCalledOnce();
  });
});

it('uploads collateral, searches by description, and deletes the selected asset', async () => {
  const banner = {
    ...mark,
    name: 'Banner',
    category: 'email_banner',
    description: 'Quarterly report',
  };
  const guide = {
    id: 'g',
    name: 'Guide',
    category: 'other',
    description: '',
    fileSize: 300,
    mimeType: 'application/pdf',
  };
  api.get.mockResolvedValue({ items: [] });
  api.post.mockResolvedValue({ items: [banner, guide] });
  api.delete.mockResolvedValue({ items: [guide] });
  render(<CollateralSection onUpdate={update} />);
  fireEvent.click(await screen.findByText('Upload collateral'));
  change(screen.getByPlaceholderText(/Email Header/), 'Banner');
  change(screen.getByPlaceholderText(/Brief description/), banner.description);
  choose('Email Banners');
  expect(button('Upload').hasAttribute('disabled')).toBe(true);
  attach(document.querySelector('input[type="file"]')!, png);
  click('Upload');
  expect(await screen.findByAltText('Banner')).toBeTruthy();
  expect(Object.fromEntries(api.post.mock.calls[0][1])).toMatchObject({
    name: 'Banner',
    category: 'email_banner',
    file: png,
    description: banner.description,
  });
  const search = screen.getByLabelText('Search assets');
  fireEvent.keyDown(button('+ Category'), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Email Banners' }));
  change(search, 'Guide');
  expect(screen.getByText('No matching assets')).toBeTruthy();
  change(search, '  QUARTERLY ');
  expect(screen.queryByText('Guide')).toBeNull();
  expect(screen.getByRole('link', { name: 'Download' }).getAttribute('download')).toBe('mark.png');
  click('Delete Banner');
  click('Delete file');
  await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
  expect(api.delete).toHaveBeenCalledWith('/brand/collateral/m');
  change(search, '');
  fireEvent.keyDown(button('Category: Email Banners'), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name: 'All categories' }));
  expect(screen.queryByText('Banner')).toBeNull();
  expect(screen.getByText('Guide')).toBeTruthy();
});
