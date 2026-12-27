import { it, expect, vi, afterEach, beforeEach } from 'vitest';
import { screen, render, fireEvent, within } from '@testing-library/react';
import * as M from '../menubar';
import * as C from '../context-menu';
import * as A from '../alert-dialog';
import * as D from '../drawer';
import * as O from '../dialog';
import * as H from '../hover-card';
import * as K from '../command';
import { Toaster } from '../sonner';
import { toast } from 'sonner';

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('offers context-specific actions on right click and runs the chosen action', () => {
  const pick = vi.fn();
  render(
    <C.ContextMenu>
      <C.ContextMenuTrigger>Client row</C.ContextMenuTrigger>
      <C.ContextMenuContent>
        <C.ContextMenuLabel>Actions</C.ContextMenuLabel>
        <C.ContextMenuSeparator />
        <C.ContextMenuItem onSelect={pick}>Review</C.ContextMenuItem>
      </C.ContextMenuContent>
    </C.ContextMenu>,
  );
  expect(screen.queryByText('Review')).toBeNull();
  fireEvent.contextMenu(screen.getByText('Client row'));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Review' }));
  expect(pick).toHaveBeenCalledOnce();
});

it('exposes menu setting state and passes the next value to its owner', () => {
  const change = vi.fn();
  render(
    <M.Menubar defaultValue="view">
      <M.MenubarMenu value="view">
        <M.MenubarTrigger>View</M.MenubarTrigger>
        <M.MenubarContent>
          <M.MenubarGroup>
            <M.MenubarLabel>Columns</M.MenubarLabel>
            <M.MenubarSeparator />
            <M.MenubarCheckboxItem checked onCheckedChange={change}>
              Balance
            </M.MenubarCheckboxItem>
          </M.MenubarGroup>
        </M.MenubarContent>
      </M.MenubarMenu>
    </M.Menubar>,
  );
  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Balance', checked: true }));
  expect(change).toHaveBeenCalledWith(false);
});

it('provides a labelled drawer with a dismiss action', () => {
  const change = vi.fn();
  render(
    <D.Drawer onOpenChange={change}>
      <D.DrawerTrigger>Show</D.DrawerTrigger>
      <D.DrawerContent>
        <D.DrawerHeader>
          <D.DrawerTitle>Details</D.DrawerTitle>
          <D.DrawerDescription>Allocation</D.DrawerDescription>
        </D.DrawerHeader>
        <D.DrawerFooter>
          <D.DrawerClose>Done</D.DrawerClose>
        </D.DrawerFooter>
      </D.DrawerContent>
    </D.Drawer>,
  );
  fireEvent.click(screen.getByText('Show'));
  expect(screen.getByRole('dialog', { name: 'Details' }).textContent).toContain('Allocation');
  fireEvent.click(screen.getByText('Done'));
  expect(change).toHaveBeenLastCalledWith(false);
});

it('calls a dialog by the title inside its header, and by nothing else', () => {
  render(
    <O.Dialog open>
      <O.DialogContent>
        <O.DialogHeader>
          <O.DialogTitle>Approve the application?</O.DialogTitle>
          <O.DialogDescription>The client is told by email.</O.DialogDescription>
        </O.DialogHeader>
        <O.DialogFooter>
          <button>Confirm approval</button>
        </O.DialogFooter>
      </O.DialogContent>
    </O.Dialog>,
  );
  const dialog = screen.getByRole('dialog', {
    name: 'Approve the application?',
    description: 'The client is told by email.',
  });
  expect(within(dialog).getAllByRole('heading')).toHaveLength(1);
});

it('calls a question that needs an answer by its title as well', () => {
  render(
    <A.AlertDialog open>
      <A.AlertDialogContent>
        <A.AlertDialogHeader>
          <A.AlertDialogTitle>Delete the draft?</A.AlertDialogTitle>
          <A.AlertDialogDescription>It cannot be brought back.</A.AlertDialogDescription>
        </A.AlertDialogHeader>
        <A.AlertDialogFooter>
          <A.AlertDialogCancel>Keep it</A.AlertDialogCancel>
        </A.AlertDialogFooter>
      </A.AlertDialogContent>
    </A.AlertDialog>,
  );
  const question = screen.getByRole('alertdialog', {
    name: 'Delete the draft?',
    description: 'It cannot be brought back.',
  });
  expect(within(question).getAllByRole('heading')).toHaveLength(1);
});

it('portals help text only while its controlled hover card is open', () => {
  function Help({ open }: { open: boolean }) {
    return (
      <H.HoverCard open={open}>
        <H.HoverCardTrigger>APR</H.HoverCardTrigger>
        <H.HoverCardContent>Annual percentage rate</H.HoverCardContent>
      </H.HoverCard>
    );
  }
  const { rerender } = render(<Help open={false} />);
  expect(screen.queryByText('Annual percentage rate')).toBeNull();
  rerender(<Help open />);
  expect(screen.getByText('Annual percentage rate')).toBeTruthy();
});

it('filters actions, exposes empty results and passes the selected command', () => {
  const scroll = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  try {
    const select = vi.fn();
    render(
      <K.Command>
        <K.CommandInput placeholder="Search" />
        <K.CommandList>
          <K.CommandEmpty>No actions</K.CommandEmpty>
          <K.CommandGroup heading="Clients">
            <K.CommandItem value="invite" onSelect={select}>
              Invite
            </K.CommandItem>
            <K.CommandItem>Archive</K.CommandItem>
          </K.CommandGroup>
        </K.CommandList>
      </K.Command>,
    );
    const input = screen.getByPlaceholderText('Search');
    fireEvent.change(input, { target: { value: 'zzzz' } });
    expect(screen.getByText('No actions')).toBeTruthy();
    fireEvent.change(input, { target: { value: 'inv' } });
    expect(screen.queryByText('Archive')).toBeNull();
    fireEvent.click(screen.getByText('Invite'));
    expect(select).toHaveBeenCalledWith('invite');
  } finally {
    HTMLElement.prototype.scrollIntoView = scroll;
  }
});

it('displays a live notification in the requested placement', async () => {
  render(<Toaster position="top-center" />);
  const id = toast.success('Report saved');
  try {
    const message = await screen.findByText('Report saved');
    expect(message.closest('li')?.getAttribute('data-type')).toBe('success');
    expect(message.closest('ol')?.getAttribute('data-y-position')).toBe('top');
  } finally {
    toast.dismiss(id);
  }
});
