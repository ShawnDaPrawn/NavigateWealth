import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { UnsavedChangesDialog } from '../UnsavedChangesDialog';
import { useUnsavedChangesGuard } from '../useUnsavedChangesGuard';

/**
 * With the real router. After a save that was refused, a new attempt to leave
 * can come before the page has redrawn. The guard then saw "blocked" both
 * times and did not ask again: every link stayed blocked, with no question on
 * the screen. It failed the required check on GitHub at random.
 */
it('asks again when the next attempt to leave comes before the page has redrawn', async () => {
  let refuseSave = () => {};
  function Page() {
    const guard = useUnsavedChangesGuard({
      isDirty: true,
      onSave: () => new Promise<boolean>((resolve) => (refuseSave = () => resolve(false))),
      onDiscard: () => {},
    });
    return <UnsavedChangesDialog {...guard.dialogProps} />;
  }
  const router = createMemoryRouter([{ path: '*', element: <Page /> }]);
  const leave = () => router.navigate('/elsewhere');
  render(<RouterProvider router={router} />);

  await act(leave);
  fireEvent.click(screen.getByRole('button', { name: 'Save & Leave' }));
  // One act: nothing is drawn between the refusal and the next attempt.
  await act(async () => {
    refuseSave();
    await new Promise((done) => setTimeout(done, 0));
    await leave();
  });

  expect(router.state.location.pathname).toBe('/');
  fireEvent.click(screen.getByRole('button', { name: 'Stay on Page' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

/**
 * The router asks only the guard that came last. Communication keeps a half-written
 * message while an email's wording is open in front of it, and both have a guard: the
 * wording that nobody had touched let the message go without a question.
 */
describe('several guards on one page', () => {
  const START = '/admin';

  function open(...parts: { name: string; dirty: boolean; save?: boolean }[]) {
    const router = createMemoryRouter([{ path: '*', element: <Page /> }], {
      initialEntries: ['/before', START],
      initialIndex: 1,
    });
    function Part({ name, dirty, save }: { name: string; dirty: boolean; save?: boolean }) {
      const { dialogProps, tryAction } = useUnsavedChangesGuard({
        isDirty: dirty,
        message: `${name} is not stored.`,
        onSave: save === undefined ? undefined : async () => save,
      });
      return (
        <>
          <button onClick={() => tryAction(() => void router.navigate('/elsewhere'))}>
            Leave {name}
          </button>
          <UnsavedChangesDialog {...dialogProps} />
        </>
      );
    }
    function Page() {
      return parts.map((part) => <Part key={part.name} {...part} />);
    }
    render(<RouterProvider router={router} />);
    return { leave: () => act(() => router.navigate('/elsewhere')), router };
  }

  const press = (name: string) =>
    act(async () => fireEvent.click(screen.getByRole('button', { name })));
  /** What is asked right now. More than one question at a time would throw. */
  const asked = () =>
    screen.queryByRole('alertdialog')?.textContent?.match(/(Message|Note|Wording) is not/)?.[1];

  it.each([
    ['in front of', { name: 'Message', dirty: true }, { name: 'Wording', dirty: false }],
    ['behind', { name: 'Wording', dirty: false }, { name: 'Message', dirty: true }],
  ])('asks when an untouched one stands %s the one with something to lose', async (_, a, b) => {
    const { leave, router } = open(a, b);
    await leave();
    expect(asked()).toBe('Message');
    await press('Stay on Page');
    expect(asked()).toBeUndefined();

    await act(() => router.navigate(-1));
    expect(asked()).toBe('Message');
    expect(router.state.location.pathname).toBe(START);
    await press('Discard Changes');
    expect(router.state.location.pathname).toBe('/before');
  });

  it.each(['Discard Changes', 'Save & Leave'])('closes the question after %s', async (answer) => {
    // The page may stay after the navigation, as it does here and with a change of ?tab=.
    const { leave, router } = open({ name: 'Message', dirty: true, save: true });
    await leave();
    await press(answer);
    expect(asked()).toBeUndefined();
    expect(router.state.location.pathname).toBe('/elsewhere');
  });

  it('lets each of them ask, one after the other', async () => {
    const { leave, router } = open(
      { name: 'Message', dirty: true },
      { name: 'Note', dirty: false },
      { name: 'Wording', dirty: true, save: true },
    );
    await leave();
    expect(asked()).toBe('Wording');
    await press('Discard Changes');
    expect(asked()).toBe('Message');
    // Whoever stays has given nothing up: both ask again the next time.
    await press('Stay on Page');
    expect(router.state.location.pathname).toBe(START);

    await leave();
    expect(asked()).toBe('Wording');
    await press('Save & Leave');
    expect(asked()).toBe('Message');
    await press('Discard Changes');
    expect(asked()).toBeUndefined();
    expect(router.state.location.pathname).toBe('/elsewhere');
  });

  it('asks nobody twice when a link of the page itself was the way out', async () => {
    const { router } = open({ name: 'Message', dirty: true }, { name: 'Wording', dirty: true });
    await press('Leave Message');
    expect(asked()).toBe('Message');
    await press('Discard Changes');
    expect(asked()).toBe('Wording');
    await press('Discard Changes');
    expect(asked()).toBeUndefined();
    expect(router.state.location.pathname).toBe('/elsewhere');
  });

  it('stays when the save of one of them is refused, and asks again', async () => {
    const { leave, router } = open(
      { name: 'Message', dirty: true, save: false },
      { name: 'Wording', dirty: false },
    );
    await leave();
    await press('Save & Leave');
    expect(asked()).toBeUndefined();
    expect(router.state.location.pathname).toBe(START);
    await leave();
    expect(asked()).toBe('Message');
  });
});
