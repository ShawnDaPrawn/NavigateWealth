/**
 * A form's page filling the boxes linked to the client record, saying which
 * details the record lacks, and keeping Download PDF off until every form has
 * drawn (a download before then would print the loading spinner).
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { FormDefinition } from '../../../types';
import { FormView } from '../FormView';

const gate = vi.hoisted(() => {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open: () => open() };
});

vi.mock('@/components/admin/modules/resources/components/DynamicFormRenderer', async () => {
  await gate.opened;
  return {
    default: ({ formName, data }: { formName: string; data: Record<string, unknown> }) => (
      <div>
        {formName}: {String(data.profile_full_name ?? '')} / {String(data.profile_id_number ?? '')}
      </div>
    ),
  };
});
vi.mock('@/components/admin/modules/resources/components/LetterRenderer', () => ({
  LetterRenderer: ({ formName }: { formName: string }) => <div>Letter: {formName}</div>,
}));
vi.mock('@/components/admin/modules/personnel/hooks/usePermissions', () => ({
  useCurrentUserPermissions: () => ({ canDo: () => true, isSuperAdmin: false, isLoading: false }),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('@/components/shared/pdf/pdfPrint', () => ({ printPdfPreview: vi.fn(() => true) }));
vi.mock('@/components/shared/ClientPicker', () => ({
  ClientPicker: ({ onSelect }: { onSelect: (c: unknown) => void }) => (
    <>
      <button
        onClick={() =>
          onSelect({
            id: 'c1',
            firstName: 'Thandi',
            lastName: 'Mokoena',
            email: 't@example.com',
            idNumber: '',
            profile: {
              personalInformation: {
                firstName: 'Thandi',
                lastName: 'Mokoena',
                cellphone: '0825550142',
                identityDocuments: [],
              },
            },
          })
        }
      >
        Pick Thandi
      </button>
      <button
        onClick={() =>
          onSelect({
            id: 'c2',
            firstName: 'Sipho',
            lastName: 'Dlamini',
            email: 's@example.com',
            profile: { phoneNumber: '0831234567', idNumber: '7502025009081' },
          })
        }
      >
        Pick Sipho
      </button>
    </>
  ),
}));

const form = (
  id: string,
  name: string,
  fields: Array<{ label: string; key?: string }>,
): FormDefinition =>
  ({
    id,
    name,
    category: 'Forms',
    description: '',
    version: '1',
    lastUpdated: '',
    downloads: 0,
    size: '',
    isPopular: false,
    fields: [],
    clientTypes: [],
    renderer: 'dynamic',
    blocks: [{ id: 'ccClient', type: 'field_grid', data: { fields } }],
  }) as unknown as FormDefinition;

const consent = form('f1', 'Client Consent Form', [
  { label: 'First name', key: 'profile_first_name' },
  { label: 'Surname', key: 'profile_last_name' },
  { label: 'Identity number', key: 'profile_id_number' },
  { label: 'Cellphone number', key: 'profile_phone_number' },
  { label: 'Email address', key: 'profile_email' },
  { label: 'Office landline (optional)' },
]);
const unlinked = form('f2', 'Meeting notes', [{ label: 'Notes' }]);

const view = (forms: FormDefinition[]) =>
  render(
    <FormView
      forms={forms}
      rootLabel="Forms"
      canEdit
      startFilling
      onBack={() => {}}
      onEdit={() => {}}
    />,
  );

describe('FormView: filling from the client record', () => {
  it('keeps Download PDF off until every form has drawn', async () => {
    view([consent]);
    const download = screen.getByRole('button', { name: 'Download PDF' }) as HTMLButtonElement;
    expect(download.disabled).toBe(true);
    expect(screen.getByLabelText('Loading the form')).toBeTruthy();

    await act(async () => {
      gate.open();
    });
    expect(await screen.findByText(/^Client Consent Form:/)).toBeTruthy();
    expect(download.disabled).toBe(false);
  });

  it('fills the linked boxes and names the details the record lacks', async () => {
    view([consent]);
    fireEvent.click(await screen.findByRole('button', { name: 'Pick Thandi' }));

    expect(await screen.findByText('Client Consent Form: Thandi Mokoena /')).toBeTruthy();
    // The base styles set every <p> at 18px, which a .ds-notice does not reach
    // inside it: the note's text sits straight in the notice (browser check).
    expect(screen.getByRole('status').querySelector('p')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe(
      'Filled 4 of 5 details from Thandi Mokoena’s record. Not on the record: Identity number. ' +
        'Add it to the client’s profile, or write it in on the printed form.',
    );
  });

  it('reads a flat record, and says so when every detail is there', async () => {
    view([consent]);
    fireEvent.click(await screen.findByRole('button', { name: 'Pick Sipho' }));

    expect(
      await screen.findByText('Client Consent Form: Sipho Dlamini / 7502025009081'),
    ).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(
      'Filled 5 of 5 details from Sipho Dlamini’s record.',
    );
  });

  it('says when nothing on the form is linked to the record', async () => {
    view([unlinked]);
    fireEvent.click(await screen.findByRole('button', { name: 'Pick Sipho' }));
    expect((await screen.findByRole('status')).textContent).toMatch(
      /^This form has no box linked to the client record, so nothing is filled in\./,
    );
  });
});
