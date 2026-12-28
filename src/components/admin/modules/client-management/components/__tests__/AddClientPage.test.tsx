/**
 * The page for a new client holds 27 fields and stores nothing before its last
 * button, so it asks before it is left with something filled in.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, renderInRouter, screen, waitFor } from '@/test/utils';
import { AddClientPage } from '../AddClientPage';

const post = vi.hoisted(() => vi.fn());
vi.mock('@/utils/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/api/client')>();
  return { ...actual, api: { post } };
});
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const onClose = vi.fn();
const onClientAdded = vi.fn();
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const question = () => screen.queryByRole('alertdialog');
const input = (label: string) =>
  screen.getByText(label, { selector: 'label' }).parentElement!.querySelector('input')!;
const enter = (label: string, value: string) =>
  fireEvent.change(input(label), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  post.mockResolvedValue({ success: true, applicationNumber: 'APP-41' });
  Element.prototype.scrollIntoView = vi.fn();
  renderInRouter(
    <AddClientPage
      view="single"
      onViewChange={vi.fn()}
      onClose={onClose}
      onClientAdded={onClientAdded}
    />,
  );
});

describe('the page for a new client', () => {
  it('is left at once while it is empty', () => {
    press('Cancel');
    expect(question()).toBeNull();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('asks once something was typed, and keeps that for whoever stays', () => {
    enter('First name', 'Lee');
    press('Cancel');
    expect(question()?.textContent).toContain('This client is not added yet.');
    expect(onClose).not.toHaveBeenCalled();
    press('Stay on Page');
    expect(input('First name').value).toBe('Lee');
    press('Cancel');
    press('Discard Changes');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('asks nothing once the client is added', async () => {
    enter('First name', 'Lee');
    enter('Last name', "O'Made-Up");
    enter('Email address', 'lee.made-up@example.test');
    enter('Cellphone number', '+27 82 123 4567');
    fireEvent.click(screen.getByRole('checkbox', { name: /obtained consent/ }));
    press('Create client');
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onClientAdded).toHaveBeenCalledOnce();
    expect(question()).toBeNull();
  });
});
