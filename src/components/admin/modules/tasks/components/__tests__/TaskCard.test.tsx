import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DragDropContext, Droppable } from '@hello-pangea/dnd';
import { format, subDays } from 'date-fns';
import { TaskCard } from '../TaskCard';
import type { Task } from '../../types';

vi.mock('../../hooks', () => {
  const mutation = () => ({ mutate: vi.fn(), isPending: false });
  return { useUpdateTask: mutation, useDeleteTask: mutation, useDuplicateTask: mutation };
});

const owners = new Map([
  ['lerato', { name: 'Lerato Mokoena' }],
  ['shawn', { name: 'Shawn' }],
]);
const client = { id: 'aaaabbbb-cccc-4ddd-aeee-ffffffff0011', name: 'Pieter Venter' };
const base = {
  id: 't1',
  title: 'Confirm the appointment',
  description: 'Private detail that stays on the task page',
  status: 'new',
  priority: 'high',
  assignee_id: 'lerato',
  created_at: '2026-12-07T09:00:00',
  source: { kind: 'email' },
} as Task;
const open = vi.fn();

function card(task: Partial<Task>, extra: { client?: typeof client; selfId?: string } = {}) {
  const full = { ...base, ...task } as Task;
  render(
    <DragDropContext onDragEnd={() => {}}>
      <Droppable droppableId="todo">
        {(provided) => (
          <div ref={provided.innerRef} {...provided.droppableProps}>
            <TaskCard
              task={full}
              ownerName={full.assignee_id ? owners.get(full.assignee_id)?.name : undefined}
              owners={owners}
              selfId={extra.selfId}
              client={extra.client}
              canCreate
              canDrag={false}
              index={0}
              onEdit={vi.fn()}
              onViewDetails={open}
              onStart={vi.fn()}
            />
            {provided.placeholder}
          </div>
        )}
      </Droppable>
    </DragDropContext>,
  );
  return screen.getByText(full.title).closest('.ds-kcard') as HTMLElement;
}

afterEach(() => {
  cleanup();
  open.mockClear();
});

describe('a card on the board', () => {
  it('names the client, where the task came from, its owner, how late it is and the checklist', () => {
    const due = subDays(new Date(), 11);
    const el = card(
      { due_date: format(due, 'yyyy-MM-dd'), checklist_progress: { done: 1, total: 3 } },
      { client },
    );
    const link = within(el).getByRole('link', { name: 'Pieter Venter' });
    expect(link.getAttribute('href')).toContain('client=' + client.id);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(within(el).getByText('From an email, 7 Dec')).toBeTruthy();
    expect(within(el).getByTitle('Owner · Lerato Mokoena').textContent).toBe('LM');
    expect(within(el).getByText(`Due ${format(due, 'd MMM')} · 11 days overdue`)).toBeTruthy();
    expect(within(el).getByLabelText('Checklist: 1 of 3 ticked').textContent).toBe('1/3');
    expect(el.textContent).not.toContain('Private detail');
    expect(within(el).getByText('High')).toBeTruthy();
  });

  it('opens the client without opening the task', () => {
    const el = card({}, { client });
    fireEvent.click(within(el).getByRole('link', { name: 'Pieter Venter' }));
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(within(el).getByText('Confirm the appointment'));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('leaves out what it does not know', () => {
    const el = card({ assignee_id: null, source: { kind: 'manual' }, due_date: null });
    expect(within(el).queryByRole('link')).toBeNull();
    expect(el.textContent).not.toMatch(/From|Due|Checklist/);
    expect(within(el).getByText('Unassigned')).toBeTruthy();
  });

  it('shows who did the work and who is to review it, in Review', () => {
    const el = card(
      {
        status: 'awaiting_approval',
        reviewer_id: 'shawn',
        checklist_progress: { done: 3, total: 3 },
      },
      { client, selfId: 'shawn' },
    );
    expect(within(el).getByText('Waiting for you')).toBeTruthy();
    expect(within(el).queryByText('High')).toBeNull();
    expect(within(el).getByText('Done by Lerato Mokoena · From an email, 7 Dec')).toBeTruthy();
    expect(within(el).getByRole('button', { name: 'Review' })).toBeTruthy();
    expect(within(el).getByLabelText('Checklist: 3 of 3 ticked')).toBeTruthy();
  });

  const since = new Date();
  it.each([
    ['given', 'With Claude'],
    ['working', `Claude working · since ${format(since, 'HH:mm')}`],
    ['help', 'Claude needs help'],
  ] as const)('says when an agent has the card: %s', (state, label) => {
    const el = card({ agent: { name: 'Claude', state, since: since.toISOString() } });
    expect(within(el).getByText(label)).toBeTruthy();
    // The agent moves it to Review. A person can still do so from the menu.
    expect(within(el).queryByRole('button', { name: 'Start' })).toBeNull();
    expect(within(el).getByText('High')).toBeTruthy();
  });

  it('shows the day once the work runs past midnight, and the reason while on hold', () => {
    const agent = { name: 'Claude', state: 'working', since: '2026-12-07T09:05:00' } as const;
    expect(within(card({ agent })).getByText('Claude working · since 7 Dec')).toBeTruthy();
    cleanup();
    const el = card({ agent, status: 'waiting_client' });
    expect(within(el).queryByText(/working/)).toBeNull();
    expect(within(el).getByText('Waiting on client')).toBeTruthy();
  });

  it.each([
    ['awaiting_approval', 'review'],
    ['completed', 'done'],
  ] as const)('says the agent did it: %s', (status, state) => {
    const agent = { name: 'Claude', state, since: since.toISOString() };
    expect(card({ status, agent }).textContent).toContain('Done by Claude · From an email');
  });

  it('says who approved a completed task, and when', () => {
    const el = card({
      status: 'completed',
      approved_by: 'shawn',
      approved_at: '2026-12-17T10:00:00',
      completed_at: '2026-12-17T10:00:00',
    });
    expect(within(el).getByText('Approved by Shawn · 17 Dec')).toBeTruthy();
    expect(within(el).queryByText('High')).toBeNull();
    expect(within(el).getByText('Done by Lerato Mokoena · From an email, 7 Dec')).toBeTruthy();
  });
});
