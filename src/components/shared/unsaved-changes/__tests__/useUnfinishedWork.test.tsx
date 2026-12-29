import { createPortal } from 'react-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  UnsavedChangesRegistryProvider,
  useFilledIn,
  useOptionalUnsavedChangesRegistry,
  useUnfinishedWork,
} from '..';

const left = vi.fn();

function Page() {
  const { filledIn, watch } = useFilledIn();
  const { leave, finish, leaveDialog } = useUnfinishedWork({
    unfinished: filledIn,
    message: 'This is not stored yet.',
  });
  const registry = useOptionalUnsavedChangesRegistry();
  const store = () => {
    finish();
    leave(left);
  };
  return (
    <>
      <button onClick={() => leave(left)}>Back to the list</button>
      <button onClick={() => registry?.tryLeaveAny(left)}>Another tab</button>
      <button onClick={store}>Store it</button>
      <div {...watch}>
        <button role="tab">Position</button>
        <input aria-label="Age" />
        <button role="checkbox" aria-checked="false" aria-label="Smoker" />
        {createPortal(<div role="option">Married</div>, document.body)}
      </div>
      {leaveDialog}
    </>
  );
}

function open() {
  const router = createMemoryRouter(
    [
      { path: '/list', element: <p>The list</p> },
      { path: '/page', element: <Page /> },
    ],
    { initialEntries: ['/list', '/page'] },
  );
  render(
    <UnsavedChangesRegistryProvider>
      <RouterProvider router={router} />
    </UnsavedChangesRegistryProvider>,
  );
  return router;
}
const age = () => screen.getByLabelText('Age') as HTMLInputElement;
const type = () => fireEvent.change(age(), { target: { value: '41' } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const question = () => screen.queryByRole('alertdialog');
function closeWindow() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

beforeEach(() => left.mockClear());

describe('a page that only its last button stores', () => {
  it('is left without a question when nobody filled anything in', async () => {
    const router = open();
    fireEvent.click(screen.getByRole('tab', { name: 'Position' }));
    press('Back to the list');
    press('Another tab');
    expect(left).toHaveBeenCalledTimes(2);
    expect(closeWindow()).toBe(false);
    await act(() => router.navigate(-1));
    expect(screen.getByText('The list')).toBeTruthy();
  });

  it.each([
    ['typing', type],
    ['ticking', () => fireEvent.click(screen.getByRole('checkbox', { name: 'Smoker' }))],
    ['choosing from a list', () => fireEvent.click(screen.getByRole('option'))],
    ['choosing with Enter', () => fireEvent.keyDown(screen.getByRole('option'), { key: 'Enter' })],
  ])('asks after %s, whichever way it is left', async (_, fillIn) => {
    const router = open();
    fireEvent.keyDown(screen.getByRole('option'), { key: 'ArrowDown' });
    expect(closeWindow()).toBe(false);
    fillIn();
    expect(closeWindow()).toBe(true);
    for (const way of ['Back to the list', 'Another tab']) {
      press(way);
      expect(question()?.textContent).toContain('This is not stored yet.');
      press('Stay on Page');
      expect(question()).toBeNull();
    }
    await act(() => router.navigate(-1));
    expect(question()).toBeTruthy();
    expect(router.state.location.pathname).toBe('/page');
    expect(left).not.toHaveBeenCalled();
  });

  it('keeps what was typed for whoever stays, and goes for whoever does not', async () => {
    const router = open();
    type();
    press('Back to the list');
    // There is nothing to save half way.
    expect(screen.queryByRole('button', { name: /Save/ })).toBeNull();
    press('Stay on Page');
    expect(age().value).toBe('41');

    press('Back to the list');
    press('Discard Changes');
    expect(left).toHaveBeenCalledTimes(1);
    expect(question()).toBeNull();

    await act(() => router.navigate(-1));
    await act(async () => press('Discard Changes'));
    expect(screen.getByText('The list')).toBeTruthy();
  });

  it('asks nothing once it is stored', () => {
    open();
    type();
    press('Store it');
    expect(left).toHaveBeenCalledTimes(1);
    expect(question()).toBeNull();
  });
});
