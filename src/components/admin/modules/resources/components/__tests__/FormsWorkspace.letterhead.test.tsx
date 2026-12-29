/**
 * The letterhead's page (?letterhead=everyday or legal): opened from the forms
 * page, either version shown blank and downloaded as a PDF or a Word file, and
 * a letter composed from it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, waitFor, within, renderWithQueryClient } from '@/test/utils';
import { useLocation } from 'react-router';
import { DataRouter } from '@/test/DataRouter';
import { toast } from 'sonner';
import { printPdfPreview } from '@/components/shared/pdf/pdfPrint';
import { downloadBlankLetterhead } from '@/components/admin/modules/resources/templates/letterheadDocx';
import { LETTER_CSS } from '@/components/admin/modules/resources/templates/LetterheadPdfLayout';
import { COMPANY } from '@/config/companyFacts';
import { resetState, state } from './formsWorkspaceStubs';

type Stubs = typeof import('./formsWorkspaceStubs');
const stub = vi.hoisted(
  () => (name: keyof Stubs) => async () => (await import('./formsWorkspaceStubs'))[name],
);
vi.mock('@/components/admin/modules/resources/hooks/useUploadedForms', stub('uploadedFormsModule'));
vi.mock('@/components/admin/modules/resources/hooks/useFormPacks', stub('formPacksModule'));
vi.mock('@/components/admin/modules/resources/hooks/useResources', stub('resourcesModule'));
vi.mock('@/components/admin/modules/personnel/hooks/usePermissions', stub('permissionsModule'));
vi.mock('sonner', stub('sonnerModule'));
vi.mock('@/components/shared/pdf/pdfPrint', stub('pdfPrintModule'));
vi.mock(
  '@/components/admin/modules/resources/templates/letterheadDocx',
  stub('letterheadDocxModule'),
);
vi.mock('@/components/admin/modules/resources/builder/FormBuilder', stub('builderModule'));
// The trail goes to the top bar; here it is drawn in place, so the test can read it.
vi.mock('@/components/admin/modules/resources/components/BreadcrumbTrail', () => ({
  BreadcrumbTrail: ({ trail }: { trail: Array<{ label: string; onClick?: () => void }> }) => (
    <nav aria-label="Breadcrumb">
      {trail.map((crumb) =>
        crumb.onClick ? (
          <button key={crumb.label} onClick={crumb.onClick}>
            {crumb.label}
          </button>
        ) : (
          <span key={crumb.label}>{crumb.label}</span>
        ),
      )}
    </nav>
  ),
}));

import { FormsWorkspace } from '../FormsWorkspace';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.search}</div>;
}

function renderWorkspace(initial = '/') {
  return renderWithQueryClient(
    <DataRouter initialEntries={[initial]}>
      <FormsWorkspace />
      <LocationProbe />
    </DataRouter>,
  );
}

const where = () => screen.getByTestId('location').textContent ?? '';
const sheet = (name: string) => within(screen.getByLabelText(name));
const version = (name: string) =>
  within(screen.getByRole('group', { name: 'Version' })).getByRole('button', { name });

beforeEach(resetState);

describe('FormsWorkspace: the letterhead', () => {
  it('opens from the forms page on the everyday letterhead, page one and the pages after', async () => {
    renderWorkspace();
    fireEvent.click(screen.getByRole('button', { name: 'Letterhead' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Letterhead' })).toBeTruthy();
    expect(where()).toBe('?letterhead=everyday');
    expect(version('Everyday').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/For day-to-day letters/)).toBeTruthy();
    // On a phone the choice is as easy to tap as the buttons beside it.
    expect(screen.getByRole('group', { name: 'Version' }).className).toContain(
      'max-sm:[&>button]:min-h-[44px]',
    );

    const first = sheet('Page 1');
    expect(first.getByText(COMPANY.phone.display)).toBeTruthy();
    expect(first.getByText(COMPANY.email)).toBeTruthy();
    expect(
      first.getByText(
        `${COMPANY.legalName} t/a ${COMPANY.tradingName} · Authorised Financial Services Provider · FSP ${COMPANY.fspNumber} · Reg. ${COMPANY.registrationNumber}`,
      ),
    ).toBeTruthy();
    expect(first.getByText(COMPANY.addressOneLine)).toBeTruthy();
    // The pages after it: the logo and the particulars, not the contact block again.
    const after = sheet('Page 2 onwards');
    expect(after.getByAltText('Navigate Wealth')).toBeTruthy();
    expect(after.queryByText(COMPANY.phone.display)).toBeNull();
    expect(after.getByText(COMPANY.addressOneLine)).toBeTruthy();
    // A blank letterhead prints any number of times: no page numbers on it.
    expect(screen.queryByText(/Page \d+\/\d+/)).toBeNull();
  });

  it('shows the legal letterhead: the letter’s own block and footer, and lines for the references', async () => {
    renderWorkspace('/?letterhead=everyday');
    fireEvent.click(await screen.findByRole('button', { name: 'Legal' }));
    expect(where()).toBe('?letterhead=legal');
    expect(version('Legal').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/Letters composed here print on it/)).toBeTruthy();

    const first = sheet('Page 1');
    expect(first.getByText('Wealthfront (Pty) Ltd', { selector: 'strong' })).toBeTruthy();
    expect(first.getByText(/Authorised Financial Services Provider — FSP 54606/)).toBeTruthy();
    expect(['Date', 'Our ref', 'Your ref'].map((label) => first.getByText(label).tagName)).toEqual([
      'DT',
      'DT',
      'DT',
    ]);
    expect(first.getByText(/Registration Number: 2024\/071953\/07/)).toBeTruthy();
    const after = sheet('Page 2 onwards');
    expect(after.queryByText('Our ref')).toBeNull();
    expect(after.getByText(/Registration Number: 2024\/071953\/07/)).toBeTruthy();
  });

  it('opens on the everyday letterhead from an address naming no version it knows', async () => {
    renderWorkspace('/?letterhead=fancy');
    expect(await screen.findByRole('heading', { level: 1, name: 'Letterhead' })).toBeTruthy();
    expect(version('Everyday').getAttribute('aria-pressed')).toBe('true');
  });

  it('downloads the chosen version as a PDF of both sheets, and says when the window is blocked', async () => {
    renderWorkspace('/?letterhead=legal');
    fireEvent.click(await screen.findByRole('button', { name: 'Download PDF' }));
    expect(printPdfPreview).toHaveBeenCalledTimes(1);
    const call = vi.mocked(printPdfPreview).mock.calls[0][0];
    // The print window puts "Navigate Wealth - " before it: the title does not say it twice.
    expect(call).toMatchObject({
      title: 'Letterhead (legal)',
      pageSize: 'A4',
      orientation: 'portrait',
      layoutCss: LETTER_CSS,
      isLetter: true,
    });
    expect(call.root?.querySelectorAll('[data-pdf-export-root] .letter-page')).toHaveLength(2);

    vi.mocked(printPdfPreview).mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(toast.error).toHaveBeenCalledWith('The PDF could not open', {
      description: 'Allow pop-ups for this site, then try again.',
    });
  });

  it('downloads the chosen version as a Word file, and says when it could not be made', async () => {
    renderWorkspace('/?letterhead=everyday');
    fireEvent.click(await screen.findByRole('button', { name: 'Download Word' }));
    await waitFor(() => expect(downloadBlankLetterhead).toHaveBeenCalledWith('everyday'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Download Word' }).hasAttribute('disabled')).toBe(
        false,
      ),
    );

    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(downloadBlankLetterhead).mockRejectedValueOnce(new Error('No canvas'));
    fireEvent.click(version('Legal'));
    fireEvent.click(screen.getByRole('button', { name: 'Download Word' }));
    await waitFor(() => expect(downloadBlankLetterhead).toHaveBeenLastCalledWith('legal'));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('The Word document could not be made'),
    );
  });

  it('composes a letter from here, and a letter left unsaved comes back to the letterhead', async () => {
    renderWorkspace('/?letterhead=everyday');
    fireEvent.click(await screen.findByRole('button', { name: 'Compose letter' }));
    expect(await screen.findByText('Builder stub: letter')).toBeTruthy();
    expect(where()).toBe('?build=letter');
    const trail = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
    expect(trail.getByRole('button', { name: 'Letterhead' })).toBeTruthy();
    expect(trail.getByText('Compose letter')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Leave builder' }));
    await waitFor(() => expect(where()).toBe('?letterhead=legal'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Letterhead' })).toBeTruthy();

    // The trail's Letterhead step goes back the same way.
    fireEvent.click(screen.getByRole('button', { name: 'Compose letter' }));
    expect(await screen.findByText('Builder stub: letter')).toBeTruthy();
    fireEvent.click(
      within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('button', {
        name: 'Letterhead',
      }),
    );
    await waitFor(() => expect(where()).toBe('?letterhead=legal'));
  });

  it('leaves a saved letter for its own page, as any form', async () => {
    renderWorkspace('/?build=letter');
    fireEvent.click(await screen.findByRole('button', { name: 'Leave with a new form' }));
    await waitFor(() => expect(where()).toBe('?form=form-new'));
  });

  it('offers Compose letter only to someone who may create, and the downloads to everyone', async () => {
    state.can = false;
    renderWorkspace('/?letterhead=everyday');
    expect(await screen.findByRole('heading', { level: 1, name: 'Letterhead' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Compose letter' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download Word' })).toBeTruthy();
  });

  it('goes back to the forms page from its breadcrumb', async () => {
    renderWorkspace('/?letterhead=legal');
    fireEvent.click(await screen.findByRole('button', { name: /Back to forms/ }));
    await waitFor(() => expect(where()).toBe(''));
    expect(screen.getByRole('heading', { name: 'Forms' })).toBeTruthy();
  });
});
