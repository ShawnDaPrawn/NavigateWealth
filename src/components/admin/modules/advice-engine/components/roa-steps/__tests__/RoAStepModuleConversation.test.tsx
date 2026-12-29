/** Going from one module of a Record of Advice to the next: conversations and forms in one draft. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { fireEvent, renderWithQueryClient, screen, waitFor } from '@/test/utils';
import { RoAStepModuleConversation } from '../RoAStepModuleConversation';
import type { RoADraft, RoAModule } from '../../../types';

const { roaApi, toast } = vi.hoisted(() => ({
  roaApi: { getModuleConversation: vi.fn(), completeModule: vi.fn() },
  toast: { error: vi.fn(), success: vi.fn() },
}));
vi.mock('../../../api', () => ({ roaApi }));
vi.mock('sonner', () => ({ toast }));

const module = (id: string, authoringMode: 'form' | 'conversation') =>
  ({
    id,
    title: `Module ${id}`,
    description: '',
    category: 'Risk',
    authoringMode,
    conversation: { uploads: [], completion: { mode: 'manual' } },
    fields: [{ key: 'cover', label: 'Cover', type: 'text', required: true }],
    disclosures: [],
    compileOrder: [],
  }) as unknown as RoAModule;
const modules = [
  module('talk', 'conversation'),
  module('form', 'form'),
  module('more', 'conversation'),
];

/** The step inside a wizard that keeps the draft. */
function Wizard({ start, onAllComplete }: { start: Partial<RoADraft>; onAllComplete: () => void }) {
  const [draft, setDraft] = useState({ id: 'd1', moduleData: {}, ...start } as RoADraft);
  return (
    <RoAStepModuleConversation
      draft={draft}
      onUpdate={(updates) =>
        setDraft((now) => ({ ...now, ...(typeof updates === 'function' ? updates(now) : updates) }))
      }
      modules={modules}
      onAllComplete={onAllComplete}
    />
  );
}
const show = (start: Partial<RoADraft>) => {
  const onAllComplete = vi.fn();
  renderWithQueryClient(<Wizard start={start} onAllComplete={onAllComplete} />);
  return onAllComplete;
};
const goOn = async () => {
  const button = screen.getByRole('button', { name: /Complete & continue/ }) as HTMLButtonElement;
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
};
const current = () => screen.getByRole('heading', { level: 3 }).textContent;
const filledIn = { form: { cover: 'Life' } } as RoADraft['moduleData'];

beforeEach(() => {
  vi.clearAllMocks();
  roaApi.getModuleConversation.mockResolvedValue({ conversation: { status: 'pending' } });
  roaApi.completeModule.mockResolvedValue({ conversation: { status: 'complete', messages: [] } });
  // Never taken away again: a page just opened may still scroll as its test ends.
  Element.prototype.scrollIntoView = vi.fn();
});

describe('Complete & continue', () => {
  it('finishes the module and goes on in one press, to the form that is not filled in', async () => {
    show({ selectedModules: ['talk', 'form'] });
    await goOn();
    await waitFor(() => expect(current()).toBe('Module form'));
    expect(roaApi.completeModule).toHaveBeenCalledWith('d1', 'talk');
    expect(screen.getAllByLabelText('Complete')).toHaveLength(1);
  });

  it('passes over a form that is filled in', async () => {
    show({ selectedModules: ['talk', 'form', 'more'], moduleData: filledIn });
    await goOn();
    await waitFor(() => expect(current()).toBe('Module more'));
    expect(screen.getAllByLabelText('Complete')).toHaveLength(2);
  });

  it('goes back to a module that was left open', async () => {
    show({ selectedModules: ['form', 'talk'] });
    fireEvent.click(screen.getByRole('button', { name: 'Module talk' }));
    await goOn();
    await waitFor(() => expect(current()).toBe('Module form'));
  });

  it('moves on to the review after the last one', async () => {
    const onAllComplete = show({ selectedModules: ['talk', 'form'], moduleData: filledIn });
    await goOn();
    await waitFor(() => expect(onAllComplete).toHaveBeenCalledOnce());
  });

  it('stays, and says why, when the server refuses', async () => {
    roaApi.completeModule.mockRejectedValue(new Error('Attach the quote first'));
    const onAllComplete = show({ selectedModules: ['talk'] });
    await goOn();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Attach the quote first'));
    expect(onAllComplete).not.toHaveBeenCalled();
    expect(current()).toBe('Module talk');
  });

  it('stays, and says so, when the server leaves the module open', async () => {
    const conversation = { status: 'in_progress', messages: [] };
    roaApi.completeModule.mockResolvedValue({ conversation });
    const onAllComplete = show({ selectedModules: ['talk'] });
    await goOn();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "This module is not finished yet. Read the assistant's last message, then try again.",
      ),
    );
    expect(onAllComplete).not.toHaveBeenCalled();
    expect(screen.queryAllByLabelText('Complete')).toHaveLength(0);
  });
});

describe('a conversation that is read', () => {
  const finished = { moduleConversationStatus: { talk: 'complete' } } as const;

  it('does not count a finished module as open while the server has not answered', async () => {
    let answer: (value: unknown) => void = () => {};
    roaApi.getModuleConversation.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    show({ selectedModules: ['talk'], ...finished });
    await waitFor(() => expect(roaApi.getModuleConversation).toHaveBeenCalled());
    expect(screen.getAllByLabelText('Complete')).toHaveLength(1);
    answer({ conversation: { status: 'in_progress', messages: [] } });
    await waitFor(() => expect(screen.queryAllByLabelText('Complete')).toHaveLength(0));
  });

  it('says that it could not be read, never that nothing was said, and reads it again', async () => {
    roaApi.getModuleConversation.mockRejectedValue(new Error('Request failed (500)'));
    show({ selectedModules: ['talk'], ...finished });
    expect(await screen.findByText('Unable to load this conversation')).toBeTruthy();
    expect(screen.queryByText(/Start the conversation/)).toBeNull();
    expect(screen.getAllByLabelText('Complete')).toHaveLength(1);
    const messages = [{ id: 'm1', role: 'user', content: 'Growth over ten years' }];
    roaApi.getModuleConversation.mockResolvedValue({
      conversation: { status: 'complete', messages },
    });
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(await screen.findByText('Growth over ten years')).toBeTruthy();
  });
});
