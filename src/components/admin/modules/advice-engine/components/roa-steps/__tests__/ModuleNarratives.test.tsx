/**
 * The narratives of a Record of Advice: each section is stored when it is left,
 * and nothing that was typed meanwhile may be lost, on the page or in the
 * document that is made of it.
 */
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { RoADraft, RoAModule, RoAModuleNarrative } from '../../../types';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
vi.mock('../../../hooks/useClient', () => ({ useClient: () => ({ data: undefined }) }));

const roaApi = vi.hoisted(() => ({
  saveModuleNarrative: vi.fn(),
  validateDraft: vi.fn(),
  compileDraft: vi.fn(),
}));
vi.mock('../../../api', () => ({ roaApi }));

import { RoAStepReview } from '../RoAStepReview';
import { useNarrativeEdits } from '../useNarrativeEdits';
import type { RoADraftUpdate } from '../../DraftRoAInterface';

const modules = ['cover', 'invest'].map(
  (id) => ({ id, title: id, authoringMode: 'conversation', fields: [] }) as unknown as RoAModule,
);
const narrative = (moduleId: string, words: Record<string, string>): RoAModuleNarrative => ({
  moduleId,
  generatedAt: '2026-02-02',
  sections: Object.entries(words).map(([id, markdown]) => ({ id, title: id, markdown })),
});
const record = {
  id: 'draft-1',
  status: 'draft',
  version: 1,
  selectedModules: ['cover', 'invest'],
  moduleData: {},
  moduleConversationStatus: { cover: 'complete', invest: 'complete' },
  moduleNarratives: {
    cover: narrative('cover', { need: 'Need', advice: 'Advice' }),
    invest: narrative('invest', { goal: 'Goal' }),
  },
} as unknown as RoADraft;

/** The wizard around the step: it keeps the draft that the step works on. */
function Wizard() {
  const [draft, setDraft] = useState(record);
  const update = (updates: RoADraftUpdate) =>
    setDraft((now) => ({ ...now, ...(typeof updates === 'function' ? updates(now) : updates) }));
  const narratives = useNarrativeEdits(draft, update);
  return (
    <>
      <RoAStepReview draft={draft} narratives={narratives} modules={modules} onUpdate={update} />
      <p>{narratives.unsaved ? 'Something is not stored' : 'Everything is stored'}</p>
      <button
        onClick={() =>
          update({ moduleNarratives: { cover: narrative('cover', { need: 'A', advice: 'B' }) } })
        }
      >
        The conversation writes another
      </button>
    </>
  );
}

const box = (section: string) =>
  screen.getByRole('textbox', { name: section }) as HTMLTextAreaElement;
const type = (section: string, value: string) =>
  fireEvent.change(box(section), { target: { value } });
const typeAndLeave = (section: string, value: string) => {
  type(section, value);
  fireEvent.blur(box(section));
};

/** The server: answers a save only once it is told to, and stores what it was sent. */
let waiting: (() => void)[];
const answerNext = () => act(async () => waiting.shift()!());

beforeEach(() => {
  vi.resetAllMocks();
  waiting = [];
  roaApi.saveModuleNarrative.mockImplementation(
    (_draft: string, moduleId: string, sections: { id: string; markdown: string }[]) =>
      new Promise((resolve) =>
        waiting.push(() =>
          resolve({
            narrative: narrative(
              moduleId,
              Object.fromEntries(sections.map(({ id, markdown }) => [id, markdown])),
            ),
          }),
        ),
      ),
  );
  roaApi.validateDraft.mockResolvedValue({ draft: {}, validation: { valid: true } });
  roaApi.compileDraft.mockResolvedValue({ draft: {} });
});

describe('the narratives of a Record of Advice', () => {
  it('keep what is typed in one section while the one before is stored', async () => {
    render(<Wizard />);
    typeAndLeave('need', 'More need');
    await waitFor(() => expect(waiting).toHaveLength(1));
    type('advice', 'Better advice');
    await answerNext();
    expect(box('need').value).toBe('More need');
    expect(box('advice').value).toBe('Better advice');
    expect(screen.getByText('Something is not stored')).toBeTruthy();
    fireEvent.blur(box('advice'));
    await waitFor(() => expect(waiting).toHaveLength(1));
    await answerNext();
    expect(screen.getByText('Everything is stored')).toBeTruthy();
  });

  it('are stored one after the other, each time with the newest words', async () => {
    render(<Wizard />);
    typeAndLeave('need', 'More need');
    await waitFor(() => expect(waiting).toHaveLength(1));
    typeAndLeave('advice', 'Better advice');
    typeAndLeave('goal', 'Higher goal');
    await act(async () => {});
    expect(waiting).toHaveLength(1);
    await answerNext();
    await answerNext();
    await answerNext();
    expect(roaApi.saveModuleNarrative.mock.calls.slice(1)).toEqual([
      [
        'draft-1',
        'cover',
        [
          { id: 'need', markdown: 'More need' },
          { id: 'advice', markdown: 'Better advice' },
        ],
      ],
      ['draft-1', 'invest', [{ id: 'goal', markdown: 'Higher goal' }]],
    ]);
    expect([box('need').value, box('advice').value, box('goal').value]).toEqual([
      'More need',
      'Better advice',
      'Higher goal',
    ]);
  });

  it('are stored before the Record of Advice is compiled', async () => {
    render(<Wizard />);
    typeAndLeave('goal', 'Higher goal');
    fireEvent.click(screen.getByRole('button', { name: /Validate & Compile/ }));
    await waitFor(() => expect(waiting).toHaveLength(1));
    expect(roaApi.validateDraft).not.toHaveBeenCalled();
    await answerNext();
    await waitFor(() => expect(roaApi.compileDraft).toHaveBeenCalledWith('draft-1'));
    expect(roaApi.saveModuleNarrative).toHaveBeenCalledTimes(1);
  });

  it('stop the compile when they cannot be stored, and stay on the page', async () => {
    roaApi.saveModuleNarrative.mockRejectedValue(new Error('No connection'));
    render(<Wizard />);
    typeAndLeave('goal', 'Higher goal');
    fireEvent.click(screen.getByRole('button', { name: /Validate & Compile/ }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenLastCalledWith('No connection', expect.anything()),
    );
    await waitFor(() => expect(box('goal').disabled).toBe(false));
    expect(box('goal').value).toBe('Higher goal');
    expect(roaApi.validateDraft).not.toHaveBeenCalled();
  });

  it('give way to what the conversation writes later', async () => {
    render(<Wizard />);
    typeAndLeave('need', 'More need');
    await waitFor(() => expect(waiting).toHaveLength(1));
    await answerNext();
    type('advice', 'Other advice');
    type('advice', 'Advice');
    fireEvent.click(screen.getByRole('button', { name: 'The conversation writes another' }));
    expect([box('need').value, box('advice').value]).toEqual(['A', 'B']);
    expect(screen.getByText('Everything is stored')).toBeTruthy();
  });

  it('can be typed back while the change is on its way', async () => {
    render(<Wizard />);
    typeAndLeave('need', 'More need');
    await waitFor(() => expect(waiting).toHaveLength(1));
    type('need', 'Need');
    await answerNext();
    expect(box('need').value).toBe('Need');
    expect(screen.getByText('Something is not stored')).toBeTruthy();
  });

  it('are not sent when nothing was changed, or it was changed back', async () => {
    render(<Wizard />);
    fireEvent.blur(box('need'));
    typeAndLeave('advice', 'Advice');
    await act(async () => {});
    expect(roaApi.saveModuleNarrative).not.toHaveBeenCalled();
  });
});
