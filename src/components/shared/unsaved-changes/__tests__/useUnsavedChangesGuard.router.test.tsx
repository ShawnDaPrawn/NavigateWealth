import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { expect, it } from 'vitest';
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
