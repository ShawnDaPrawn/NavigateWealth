/** The page can move on before the address has caught up with it. */
import { useEffect, useState } from 'react';
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { useRecordInUrl } from '../useRecordInUrl';

const openFromUrl = vi.fn();

/** Opens record a, then goes to `next` while the address still says the list. */
function Page({ next }: { next: string | null }) {
  const [open, setOpen] = useState<string | null>(null);
  const [hurried, setHurried] = useState(false);
  const navigate = useNavigate();
  useRecordInUrl('record', open, {
    ready: true,
    openFromUrl: (id) => {
      openFromUrl(id);
      setOpen(id);
      return 'opened';
    },
    closeFromUrl: () => setOpen(null),
  });
  useEffect(() => {
    if (open !== 'a' || hurried) return;
    setHurried(true);
    setOpen(next);
  }, [open, hurried, next]);
  return (
    <>
      <button onClick={() => setOpen('a')}>Open</button>
      <button onClick={() => navigate(-1)}>Back</button>
      <p>{open ?? 'list'}</p>
      <output>{useLocation().search}</output>
    </>
  );
}
const show = (next: string | null) => {
  openFromUrl.mockClear();
  const { container } = render(
    <MemoryRouter initialEntries={['/?tab=all']}>
      <Page next={next} />
    </MemoryRouter>,
  );
  return () =>
    [container.querySelector('p')!, container.querySelector('output')!].map((el) => el.textContent);
};
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

it('stays closed when a record is closed as soon as it opens', () => {
  const state = show(null);
  click('Open');
  expect(state()).toEqual(['list', '?tab=all']);
  expect(openFromUrl).not.toHaveBeenCalled();

  // And the two are still in step afterwards.
  click('Open');
  expect(state()).toEqual(['a', '?tab=all&record=a']);
  click('Back');
  expect(state()).toEqual(['list', '?tab=all']);
});

it('ends on the second record when one follows another at once', () => {
  const state = show('b');
  click('Open');
  expect(state()).toEqual(['b', '?tab=all&record=b']);
  expect(openFromUrl).not.toHaveBeenCalled();
});
