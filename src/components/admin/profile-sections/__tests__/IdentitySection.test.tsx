/**
 * A client's KYC documents as staff see them: which have expired, and that each
 * button acts on the document it stands next to.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { IdentitySection } from '../IdentitySection';

const passport = {
  id: 'passport',
  type: 'passport',
  number: 'A0000001',
  countryOfIssue: 'South Africa',
  expiryDate: '',
};
const licence = { ...passport, id: 'licence', type: 'drivers-license', number: 'DL0000001' };

function show(documents: object[], open: { editing?: string; deleting?: string } = {}) {
  const actions = {
    hasDocumentType: vi.fn(() => false),
    addIdentityDocument: vi.fn(),
    handleDocumentUpload: vi.fn(),
    updateIdentityDocument: vi.fn(),
    confirmDeleteIdentityDocument: vi.fn(),
    removeIdentityDocument: vi.fn(),
    saveIdentityDocument: vi.fn(),
    cancelEditIdentityDocument: vi.fn(),
    editIdentityDocument: vi.fn(),
    getDocumentTypeLabel: vi.fn(),
    getDocumentTypeIcon: vi.fn(),
    setIdentityDocToDelete: vi.fn(),
  };
  render(
    <IdentitySection
      {...actions}
      profileData={{ identityDocuments: documents }}
      identityDocsInEditMode={new Set(open.editing ? [open.editing] : [])}
      identityDocToDelete={open.deleting ?? null}
      userId="client-1"
    />,
  );
  return actions;
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('the expiry date, on 15 June 2026 in South Africa', () => {
  beforeEach(() => {
    vi.stubEnv('TZ', 'Africa/Johannesburg');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-15T10:00:00+02:00'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it.each([
    ['the day before', '2026-06-14', ['Expired']],
    ['today, its last valid day', '2026-06-15', ['Expiring Soon']],
    ['in 90 days', '2026-09-13', ['Expiring Soon']],
    ['in 91 days', '2026-09-14', []],
    ['not filled in', '', []],
  ])('%s', (_when, expiryDate, marks) => {
    show([{ ...passport, expiryDate }]);
    expect(['Expired', 'Expiring Soon'].filter((mark) => screen.queryByText(mark))).toEqual(marks);
  });
});

it('adds the kind of document that was chosen', () => {
  const actions = show([]);
  expect(screen.getByText('No documents yet')).toBeTruthy();
  press('Add Document');
  press('Utility Bill');
  expect(actions.addIdentityDocument).toHaveBeenCalledExactlyOnceWith('utility-bill');
  expect(screen.queryByRole('button', { name: 'Utility Bill' })).toBeNull();
});

it('opens the document whose Edit was pressed', () => {
  const actions = show([passport, licence]);
  fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[1]);
  expect(actions.editIdentityDocument).toHaveBeenCalledExactlyOnceWith('licence');
});

it('writes what is typed on the open document, and saves or cancels that one', () => {
  const actions = show([passport, licence], { editing: 'licence' });
  const type = (label: RegExp, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  type(/^License Number/, 'DL0000002');
  type(/^Country of Issue/, 'Namibia');
  type(/^Expiry Date/, '2031-02-28');
  expect(actions.updateIdentityDocument.mock.calls).toEqual([
    ['licence', { number: 'DL0000002' }],
    ['licence', { countryOfIssue: 'Namibia' }],
    ['licence', { expiryDate: '2031-02-28' }],
  ]);
  const file = new File(['copy'], 'licence.pdf', { type: 'application/pdf' });
  fireEvent.change(screen.getByLabelText('Upload Document'), { target: { files: [file] } });
  expect(actions.handleDocumentUpload).toHaveBeenCalledExactlyOnceWith(
    'licence',
    expect.anything(),
  );
  press('Save Changes');
  expect(actions.saveIdentityDocument).toHaveBeenCalledExactlyOnceWith('licence');
  press('Cancel');
  expect(actions.cancelEditIdentityDocument).toHaveBeenCalledExactlyOnceWith('licence');
});

it('deletes a document only once that is confirmed', () => {
  const actions = show([passport, licence], { deleting: 'licence' });
  const question = within(screen.getByRole('alertdialog'));
  fireEvent.click(question.getByRole('button', { name: 'Cancel' }));
  expect(actions.setIdentityDocToDelete).toHaveBeenCalledWith(null);
  expect(actions.removeIdentityDocument).not.toHaveBeenCalled();
  fireEvent.click(question.getByRole('button', { name: 'Delete Document' }));
  expect(actions.removeIdentityDocument).toHaveBeenCalledExactlyOnceWith('licence');
});
