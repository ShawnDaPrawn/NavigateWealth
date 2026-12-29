import { beforeEach, describe, expect, it, vi } from 'vitest';
import { asksBeforeClosing, fireEvent, renderInRouter, screen } from '@/test/utils';
import { SubPageForm } from '../SubPageForm';

const onClose = vi.fn();
const onSave = vi.fn();
const form = (over: { saving?: boolean; formId?: string } = {}) => (
  <SubPageForm
    list="Team"
    title="Add team member"
    saveLabel="Add member"
    saving={false}
    onSave={over.formId ? undefined : onSave}
    onClose={onClose}
    errors={<p>Fix 1 field</p>}
    {...over}
  >
    <input aria-label="Name" />
  </SubPageForm>
);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const type = () => fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Naledi' } });

beforeEach(() => vi.clearAllMocks());

describe('SubPageForm', () => {
  it('goes back to its list, and saves, with the errors above the form', () => {
    renderInRouter(form());
    expect(screen.getByRole('heading', { level: 1, name: 'Add team member' })).toBeTruthy();
    expect(screen.getByText('Fix 1 field')).toBeTruthy();
    press('Team');
    press('Cancel');
    expect(onClose).toHaveBeenCalledTimes(2);
    press('Add member');
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('asks before anything filled in is left, but not while it is being saved', () => {
    const page = renderInRouter(form());
    type();
    for (const way of ['Team', 'Cancel']) {
      press(way);
      expect(screen.getByRole('alertdialog').textContent).toContain(
        'What you filled in is not saved',
      );
      press('Stay on Page');
    }
    expect(onClose).not.toHaveBeenCalled();
    expect(asksBeforeClosing()).toBe(true);
    // The page closes itself once the server has it.
    page.rerender(form({ saving: true }));
    expect(asksBeforeClosing()).toBe(false);
    // A save that failed leaves the form open, with what was typed.
    page.rerender(form());
    press('Cancel');
    press('Discard Changes');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('submits the form it names', () => {
    renderInRouter(form({ formId: 'template-form' }));
    const save = screen.getByRole('button', { name: 'Add member' }) as HTMLButtonElement;
    expect(save.type).toBe('submit');
    expect(save.getAttribute('form')).toBe('template-form');
  });
});
