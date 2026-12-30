import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { LogosSection } from '../LogosSection';
import { GuidelinesSection } from '../GuidelinesSection';
import { CollateralSection } from '../CollateralSection';
import { ColoursSection } from '../ColoursSection';
import { TypographySection } from '../TypographySection';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('@/utils/api/client', () => ({ api }));
const copyToClipboard = vi.hoisted(() => vi.fn());
vi.mock('@/utils/clipboard', () => ({ copyToClipboard }));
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
  signedUrl: '/mark?token=t',
  assets: [
    { format: 'png', signedUrl: '/png?token=t', fileName: 'mark (final).png' },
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
    // Storage sends the file as a download when the link names it; without that the browser shows it.
    expect(preview.getByRole('link', { name: 'png' }).getAttribute('href')).toBe(
      '/png?token=t&download=mark%20(final).png',
    );
    expect(preview.getByRole('link', { name: 'Download' }).getAttribute('href')).toBe(
      '/mark?token=t&download=mark.png',
    );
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
    });
    expect(update).toHaveBeenCalledOnce();
  });

  it("shows the chosen slot's own notes, and keeps the ones typed for it", async () => {
    const dark = { ...mark, id: 'd', variant: 'dark_icon_only', usageNotes: 'On navy' };
    const first = { ...mark, id: 'f', variant: 'light_combined_1', usageNotes: 'Letterhead' };
    api.get.mockResolvedValue({ logos: [first, dark] });
    render(<LogosSection onUpdate={update} />);
    fireEvent.click(await screen.findByText('Upload Asset'));
    const notes = () => screen.getByPlaceholderText<HTMLTextAreaElement>(/Minimum width/);
    expect(notes().value).toBe('Letterhead');
    choose('Dark - Icon Only');
    expect(notes().value).toBe('On navy');
    choose('Dark - Logo Only');
    expect(notes().value).toBe('');
    change(notes(), 'Typed here');
    choose('Dark - Icon Only');
    expect(notes().value).toBe('Typed here');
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
  it('shows the first rule at once and keeps it when the second is added', async () => {
    api.get.mockResolvedValue({ guidelines: null, pdfUrl: null });
    api.put.mockResolvedValue({});
    render(<GuidelinesSection onUpdate={update} />);
    for (const title of ['Clear space', 'One colour']) {
      fireEvent.click(await screen.findByText('Add rule'));
      change(screen.getAllByRole('textbox')[0], title);
      click('Add Rule');
      expect(await screen.findByText(title)).toBeTruthy();
    }
    expect(api.put.mock.lastCall![1].rules).toMatchObject([
      { title: 'Clear space', order: 0 },
      { title: 'One colour', order: 1 },
    ]);
  });

  it('shows the first brand voice at once', async () => {
    api.get.mockResolvedValue({ guidelines: null, pdfUrl: null });
    api.put.mockResolvedValue({});
    render(<GuidelinesSection onUpdate={update} />);
    fireEvent.click(await screen.findByText('Edit'));
    change(screen.getAllByRole('textbox')[0], 'Plain and warm');
    click('Save');
    expect(await screen.findByText('Plain and warm', { selector: 'p' })).toBeTruthy();
  });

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
    });
    click('Delete rule Clarity');
    click('Cancel');
    expect(api.put).toHaveBeenCalledTimes(2);
    click('Delete rule Clarity');
    click('Remove rule');
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(api.put).toHaveBeenLastCalledWith('/brand/guidelines/rules', {
      rules: [existing],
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
    const emptied = vi.spyOn(input as HTMLInputElement, 'value', 'set');
    attach(input, pdf);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to upload PDF'));
    // Otherwise choosing the same file again would do nothing.
    expect(emptied).toHaveBeenCalledWith('');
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
  expect(screen.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe('/mark?token=t');
  expect(screen.getByRole('link', { name: 'Download' }).getAttribute('href')).toBe(
    '/mark?token=t&download=mark.png',
  );
  expect(screen.getByText('Email Banners · 2 KB')).toBeTruthy();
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

describe('brand colours', () => {
  const field = () => screen.getByLabelText<HTMLInputElement>('Colour code');
  async function open(swatches: unknown[] = []) {
    api.get.mockResolvedValue({ palette: { swatches } });
    api.put.mockImplementation(async (_path, palette) => ({ palette }));
    render(<ColoursSection onUpdate={update} />);
    fireEvent.click(await screen.findByText('Add colour'));
    change(screen.getByPlaceholderText(/Navigate Purple/), 'Navy');
  }

  it.each([
    ['281E5A', '#281e5a', { r: 40, g: 30, b: 90 }],
    [' #281e5a ', '#281e5a', { r: 40, g: 30, b: 90 }],
    ['#abc', '#aabbcc', { r: 170, g: 187, b: 204 }],
  ])('reads the code %s', async (typed, hex, rgb) => {
    await open();
    change(field(), typed);
    expect(screen.queryByRole('alert')).toBeNull();
    click('Add Colour');
    expect(await screen.findByText(`rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`)).toBeTruthy();
    expect(api.put.mock.lastCall![1].swatches).toMatchObject([{ name: 'Navy', hex, rgb }]);
  });

  it.each(['red', '#12345', '#ggg', ''])('takes "%s" for no colour, and says so', async (typed) => {
    await open();
    change(field(), typed);
    expect(screen.getByRole('alert').textContent).toMatch(/six digits or letters/);
    expect(button('Add Colour').hasAttribute('disabled')).toBe(true);
    change(field(), '#000000');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(button('Add Colour').hasAttribute('disabled')).toBe(false);
  });

  it('says that a code was copied only when it was', async () => {
    const navy = { id: 'n', name: 'Navy', hex: '#281e5a', rgb: { r: 40, g: 30, b: 90 } };
    await open([{ ...navy, group: 'primary', order: 0 }]);
    click('Cancel');
    const copied = () => button('Copy #281E5A').querySelector('.lucide-check');
    copyToClipboard.mockRejectedValueOnce(new Error('refused'));
    click('Copy #281E5A');
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
    expect(copied()).toBeNull();
    copyToClipboard.mockResolvedValueOnce(undefined);
    click('Copy #281E5A');
    await waitFor(() => expect(copied()).not.toBeNull());
    expect(copyToClipboard).toHaveBeenLastCalledWith('#281e5a');
  });
});

it('saves the usage notes only when they were changed', async () => {
  const config = { fonts: [], scale: [], notes: 'Headings in one weight' };
  api.get.mockResolvedValue({ config });
  api.put.mockRejectedValueOnce(new Error('Offline')).mockImplementation(async (_path, saved) => ({
    config: saved,
  }));
  render(<TypographySection onUpdate={update} />);
  const notes = await screen.findByLabelText('Usage notes');
  fireEvent.blur(notes);
  expect(api.put).not.toHaveBeenCalled();
  change(notes, 'Headings in two weights');
  fireEvent.blur(notes);
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to save notes'));
  fireEvent.blur(notes);
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Notes saved'));
  fireEvent.blur(notes);
  expect(api.put).toHaveBeenCalledTimes(2);
  expect(api.put.mock.lastCall![1]).toMatchObject({ notes: 'Headings in two weights' });
});
