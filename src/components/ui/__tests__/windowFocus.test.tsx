import { useRef, useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useConfirm } from '@/components/shared/useConfirm';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../sheet';
import { Tabs, TabsList, TabsTrigger } from '../tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '../tooltip';

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => {
  act(() => button(name).focus());
  fireEvent.click(button(name));
};
const escape = () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
const focused = (name: string) => waitFor(() => expect(document.activeElement).toBe(button(name)));

function Note({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogTitle>Note</DialogTitle>
        <DialogDescription>About the client</DialogDescription>
      </DialogContent>
    </Dialog>
  );
}

describe('closing a window that a state opened', () => {
  it('puts the keyboard back on the button that opened the dialog, each time', async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button>Before</button>
          <button onClick={() => setOpen(true)}>Open the note</button>
          <button onClick={() => setOpen(true)}>Open it from here</button>
          <Note open={open} onClose={() => setOpen(false)} />
        </>
      );
    }
    render(<Page />);
    for (const name of ['Open the note', 'Open it from here']) {
      press(name);
      expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
      escape();
      await focused(name);
    }
  });

  it('does the same for a question and for a panel at the side', async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      const { confirm, confirmDialog } = useConfirm();
      return (
        <>
          <button onClick={() => void confirm({ title: 'Delete it?' })}>Delete</button>
          <button onClick={() => setOpen(true)}>Details</button>
          {confirmDialog}
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetContent>
              <SheetTitle>Details</SheetTitle>
              <SheetDescription>Of the client</SheetDescription>
            </SheetContent>
          </Sheet>
        </>
      );
    }
    render(<Page />);
    press('Delete');
    fireEvent.click(button('Cancel'));
    await focused('Delete');
    press('Details');
    escape();
    await focused('Details');
  });

  it('does so when a field of the window takes the keyboard by itself', async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Rename</button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent>
              <DialogTitle>Rename it</DialogTitle>
              <DialogDescription>Give it a new name</DialogDescription>
              <input aria-label="New name" autoFocus />
            </DialogContent>
          </Dialog>
        </>
      );
    }
    render(<Page />);
    press('Rename');
    expect(document.activeElement).toBe(screen.getByLabelText('New name'));
    escape();
    await focused('Rename');
  });

  it('does so for a button that is switched off while it fetches', async () => {
    let arrive = () => {};
    function Page() {
      const [state, setState] = useState<'closed' | 'fetching' | 'open'>('closed');
      const open = async () => {
        setState('fetching');
        await new Promise<void>((done) => (arrive = done));
        setState('open');
      };
      return (
        <>
          <button onClick={open} disabled={state === 'fetching'}>
            Privacy Policy
          </button>
          <Note open={state === 'open'} onClose={() => setState('closed')} />
        </>
      );
    }
    render(<Page />);
    press('Privacy Policy');
    // A browser takes the keyboard from a button that is switched off. jsdom does not.
    fireEvent.focusOut(button('Privacy Policy'));
    const nobody = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(document.body);
    await act(async () => arrive());
    nobody.mockRestore();
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    escape();
    await focused('Privacy Policy');
  });

  it('leaves the keyboard where the closing window sent it', async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      const answer = useRef<HTMLInputElement>(null);
      const close = () => {
        setOpen(false);
        setTimeout(() => answer.current?.focus());
      };
      return (
        <>
          <button onClick={() => setOpen(true)}>Open the note</button>
          <input ref={answer} aria-label="Answer" />
          <Note open={open} onClose={close} />
        </>
      );
    }
    render(<Page />);
    press('Open the note');
    escape();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Answer')));
    await act(() => new Promise((done) => setTimeout(done, 20)));
    expect(document.activeElement).toBe(screen.getByLabelText('Answer'));
  });

  it('goes back to the button of the menu that opened it', async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger>More</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => setOpen(true)}>Add a note</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Note open={open} onClose={() => setOpen(false)} />
        </>
      );
    }
    render(<Page />);
    act(() => button('More').focus());
    fireEvent.keyDown(button('More'), { key: 'Enter' });
    const item = await screen.findByRole('menuitem', { name: 'Add a note' });
    act(() => item.focus());
    fireEvent.click(item);
    // The menu, closing behind the window, tries to take the keyboard back first.
    await act(() => new Promise((done) => setTimeout(done, 20)));
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    escape();
    await focused('More');
  });

  it('stays closed when a tab opened it: the tab that is open now gets the keyboard', async () => {
    function Page() {
      const [tab, setTab] = useState('text');
      return (
        <>
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList>
              <TabsTrigger value="text">Text</TabsTrigger>
              <TabsTrigger value="preview">Preview</TabsTrigger>
            </TabsList>
          </Tabs>
          {tab === 'preview' && <Note open onClose={() => setTab('text')} />}
        </>
      );
    }
    render(<Page />);
    // A tab opens as soon as the arrow keys reach it.
    const text = screen.getByRole('tab', { name: 'Text' });
    act(() => text.focus());
    fireEvent.keyDown(text, { key: 'ArrowRight' });
    expect(await screen.findByRole('dialog')).toBeTruthy();
    escape();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Text' })),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

it('shows no help text on a button that only gets the keyboard back', () => {
  render(
    <Tooltip>
      <TooltipTrigger>Delete</TooltipTrigger>
      <TooltipContent>Delete this will</TooltipContent>
    </Tooltip>,
  );
  const trigger = button('Delete');
  const visible = vi.spyOn(trigger, 'matches').mockReturnValue(false);
  fireEvent.focus(trigger);
  expect(screen.queryByRole('tooltip')).toBeNull();
  visible.mockReturnValue(true);
  fireEvent.focus(trigger);
  expect(screen.getByRole('tooltip').textContent).toBe('Delete this will');
});
