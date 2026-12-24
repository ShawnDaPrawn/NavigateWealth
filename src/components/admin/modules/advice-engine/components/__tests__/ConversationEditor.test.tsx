import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils';
import type { RoAModuleContract } from '../../types';
import { ConversationEditor } from '../roa-contract-editors/ConversationEditor';
import { EMPTY_CONTRACT } from '../roaContractHelpers';

function openEditor() {
  let draft: RoAModuleContract = { ...EMPTY_CONTRACT, authoringMode: 'conversation' };
  function updateDraft(update: (current: RoAModuleContract) => RoAModuleContract) {
    draft = update(draft);
    view.rerender(<ConversationEditor draft={draft} updateDraft={updateDraft} />);
  }
  const view = render(<ConversationEditor draft={draft} updateDraft={updateDraft} />);
  return () => draft.conversation!;
}

function change(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

describe('record of advice conversation configuration', () => {
  it('edits a section independently, normalises the id and keeps it after deleting the original section', () => {
    const config = openEditor();
    change(screen.getByLabelText('Assistant Instructions'), 'Check all cover amounts.');
    change(screen.getByLabelText('Opening Message'), 'What is the monthly shortfall?');
    fireEvent.click(screen.getByRole('button', { name: 'Section' }));
    change(screen.getByDisplayValue('section_2'), '  Life Cover / Costs ');
    change(screen.getByDisplayValue('New Section'), 'Life cover costs');
    change(screen.getByDisplayValue('20'), '5');
    change(
      screen.getAllByPlaceholderText(/Describe what this section/)[1],
      'Include monthly premiums.',
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Required' })[1]);
    expect(config().narrativeSections[0]).toMatchObject({
      id: 'recommendation',
      order: 10,
      required: true,
    });
    // The icon-only delete buttons have no accessible names.
    fireEvent.click(screen.getAllByRole('button', { name: '' })[0]);
    expect(config()).toMatchObject({
      instructions: 'Check all cover amounts.',
      openingMessage: 'What is the monthly shortfall?',
      narrativeSections: [
        {
          id: 'life_cover_costs',
          title: 'Life cover costs',
          description: 'Include monthly premiums.',
          order: 5,
          required: false,
        },
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: '' }));
    expect(config().narrativeSections).toEqual([]);
    expect(screen.getByText(/Add at least one narrative section/)).toBeTruthy();
  });

  it('keeps evidence requirements and vision eligibility separate, and carries completion guards across mode changes', async () => {
    const config = openEditor();
    const addUpload = screen.getByRole('button', { name: 'Upload' });
    fireEvent.click(addUpload);
    expect(config().uploads[0]).toMatchObject({ required: false, visionEligible: false });
    change(screen.getByDisplayValue('upload_1'), 'Provider - Quote');
    change(screen.getByPlaceholderText('Label'), 'Provider quote');
    change(screen.getByPlaceholderText(/Accepted MIME types/), ' application/pdf, , image/png, ');
    change(screen.getByPlaceholderText('Guidance'), 'Attach the latest offer.');
    fireEvent.click(screen.getAllByRole('button', { name: 'Required' })[1]);
    expect(config().uploads[0].visionEligible).toBe(false);
    fireEvent.click(screen.getByLabelText(/Vision eligible/));
    fireEvent.click(addUpload);
    fireEvent.click(screen.getAllByRole('button', { name: '' })[2]);
    expect(config().uploads).toEqual([
      {
        id: 'provider_quote',
        label: 'Provider quote',
        required: true,
        acceptedMimeTypes: ['application/pdf', 'image/png'],
        guidance: 'Attach the latest offer.',
        visionEligible: true,
      },
    ]);
    change(screen.getByLabelText('Minimum turns'), '4');
    fireEvent.click(screen.getByLabelText(/Require all uploads/));
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = vi.fn();
    try {
      fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
      fireEvent.keyDown(await screen.findByRole('option', { name: 'Manual' }), { key: 'Enter' });
    } finally {
      Element.prototype.scrollIntoView = scroll;
    }
    expect(config().completion).toEqual({ mode: 'manual', minTurns: 4, requireAllUploads: true });
    expect(config().uploads[0].id).toBe('provider_quote');
  });
});
