/**
 * The end of the will builder in the client portal: the review, sending the
 * answers to be drafted, and the drafted and issued will.
 *
 * Run: npx vitest run src/components/portal/will-builder/__tests__/ReviewAndWill.test.tsx
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { simpleWill } from '../../../../shared/wills/__tests__/fixtures';
import {
  workingFromAnswers,
  type WillWorking,
} from '../../../../shared/wills/questionnaire/working';
import type { WillView } from '../../../../utils/wills/willsApi';

const server = {
  savedAnswers: vi.fn(),
  saveAnswers: vi.fn(),
  list: vi.fn(),
  draft: vi.fn(),
  get: vi.fn(),
  issue: vi.fn(),
  previewPdf: vi.fn(),
  documentPdf: vi.fn(),
};
const saveFile = vi.fn();

vi.mock('../../../auth/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user-1', role: 'client' } }),
}));
vi.mock('../../../../utils/api/client', () => ({
  api: { get: () => Promise.resolve({ success: true, data: {} }) },
}));
vi.mock('../../../../utils/platform/saveFile', () => ({
  saveFile: (...args: unknown[]) => saveFile(...args),
}));
vi.mock('../../../../utils/wills/willsApi', async (original) => ({
  ...(await original<typeof import('../../../../utils/wills/willsApi')>()),
  willsApi: {
    savedAnswers: () => server.savedAnswers(),
    saveAnswers: (working: unknown) => server.saveAnswers(working),
    list: () => server.list(),
    draft: (answers: unknown) => server.draft(answers),
    get: (id: string) => server.get(id),
    issue: (id: string) => server.issue(id),
    previewPdf: (id: string) => server.previewPdf(id),
    documentPdf: (id: string) => server.documentPdf(id),
  },
}));

import { WillsApiError } from '../../../../utils/wills/willsApi';
import { HELD_POLL_EVERY_MS, POLL_EVERY_MS } from '../useWillRecord';
import { WillBuilderPage } from '../WillBuilderPage';

const WILL = '/dashboard/estate-planning/will';

function Where() {
  const location = useLocation();
  return <output data-testid="where">{location.search}</output>;
}
const where = () => screen.getByTestId('where').textContent;

async function open(at: string, working: WillWorking = workingFromAnswers(simpleWill())) {
  server.savedAnswers.mockResolvedValue({ answers: working, updatedAt: '2026-12-12T08:00:00Z' });
  render(
    <MemoryRouter initialEntries={[at]}>
      <WillBuilderPage />
      <Where />
    </MemoryRouter>,
  );
  await screen.findAllByRole('heading', { level: 2 });
}

const stepHeading = () => screen.getByRole('heading', { level: 2 }).textContent;
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

const TEXT = {
  title: 'Last will and testament',
  opening: 'This is the last will of Thandi Mokoena.',
  clauses: [
    { number: 1, heading: 'Earlier wills', paragraphs: ['I revoke every earlier will.'] },
    { number: 2, heading: 'My executor', paragraphs: ['I nominate Wealthfront (Pty) Ltd.'] },
  ],
  attestation: {
    testator: 'I sign this will in the presence of the two witnesses who sign after me.',
    witnesses: 'We sign as witnesses, in the presence of the testator and of each other.',
  },
};

function will(overrides: Partial<WillView> = {}): WillView {
  return {
    id: 'will-1',
    status: 'ready',
    assessment: { complexity: 'simple', canIssue: true, heldForReview: false, issues: [] },
    will: TEXT,
    createdAt: '2026-12-12T08:00:00Z',
    draftedAt: '2026-12-12T08:01:30Z',
    ...overrides,
  } as WillView;
}

const ISSUE = {
  code: 'NW-7K2M-9QXT-4HPD',
  issuedAt: '2026-12-12T08:05:00Z',
  sha256: 'a'.repeat(64),
  pages: 6,
  bytes: 48_211,
};

beforeEach(() => {
  server.saveAnswers.mockResolvedValue({ updatedAt: '2026-12-12T08:00:00Z' });
  server.list.mockResolvedValue({ wills: [] });
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  // Answers queued for one test are not left for the next.
  for (const call of Object.values(server)) call.mockReset();
});

describe('reaching the review', () => {
  it('is where Continue leads from the last question, once it is answered', async () => {
    const working = workingFromAnswers(simpleWill());
    working.circumstances.hasForeignWill = null;
    await open(`${WILL}?step=circumstances`, working);

    press('Continue');
    expect(stepHeading()).toBe('Your circumstances and wishes');
    expect(screen.getByText('One question on this step is still open.')).toBeTruthy();

    fireEvent.click(
      within(
        screen.getByRole('group', { name: 'Do you have a will in another country?' }),
      ).getByLabelText('No'),
    );
    press('Continue');
    expect(stepHeading()).toBe('Review and draft your will');
  });

  it('reads the answers back, step by step', async () => {
    await open(`${WILL}?step=review`);
    expect(screen.getByText('Thandi Mokoena')).toBeTruthy();
    expect(screen.getByText('Everything to Lerato Mokoena')).toBeTruthy();
    expect(screen.getByText('No particular gifts')).toBeTruthy();
    expect(screen.getByText('Wealthfront (Pty) Ltd, trading as Navigate Wealth')).toBeTruthy();

    press('Change: The rest of your estate');
    expect(stepHeading()).toBe('The rest of your estate');
  });

  it('names the steps with a question open, and offers no draft', async () => {
    const working = workingFromAnswers(simpleWill());
    working.testator.address = '';
    working.residue.ifHeirPredeceases = '';
    await open(`${WILL}?step=review`, working);

    const open_ = within(screen.getByRole('region', { name: 'Still to answer' }));
    expect(open_.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'About you',
      'The rest of your estate',
    ]);
    expect(screen.queryByRole('button', { name: 'Draft my will' })).toBeNull();

    fireEvent.click(open_.getByRole('button', { name: 'About you' }));
    expect(stepHeading()).toBe('About you');
  });

  it('offers no draft while the rules refuse an answer, and says so', async () => {
    const working = workingFromAnswers(simpleWill());
    // An identity number whose check digit is wrong.
    working.testator.idNumber = '8001015009080';
    await open(`${WILL}?step=review`, working);

    expect(screen.getByText('Your identity number is not valid')).toBeTruthy();
    expect(screen.getByText(/One answer above is marked “To fix”/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Draft my will' })).toBeNull();
  });

  it('says an adviser reads the will first when the answers call for it', async () => {
    const working = workingFromAnswers(simpleWill());
    working.circumstances.hasForeignAssets = true;
    await open(`${WILL}?step=review`, working);
    expect(screen.getByText(/an adviser reads your will before it is\s+given to you/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Draft my will' })).toBeTruthy();
  });

  it('finds a will drafted in an earlier sitting', async () => {
    server.list.mockResolvedValue({
      wills: [
        {
          id: 'will-9',
          status: 'issued',
          complexity: 'simple',
          issue: { code: ISSUE.code, issuedAt: ISSUE.issuedAt, pages: 6 },
          createdAt: '2026-12-01T08:00:00Z',
          draftedAt: '2026-12-01T08:01:00Z',
        },
      ],
    });
    server.get.mockResolvedValue(will({ id: 'will-9', status: 'issued', issue: ISSUE }));
    await open(`${WILL}?step=review`);

    expect(
      await screen.findByText(
        'Your will of 1 December 2026 was issued, with the code NW-7K2M-9QXT-4HPD.',
      ),
    ).toBeTruthy();
    press('Open it');
    expect(where()).toBe('?will=will-9');
    expect(await screen.findByRole('heading', { name: 'Your will is ready to sign' })).toBeTruthy();
  });
});

describe('sending the answers to be drafted', () => {
  it('keeps the answers, sends the finished ones, and opens the will', async () => {
    server.draft.mockResolvedValue(will({ status: 'drafting', will: undefined, draftedAt: null }));
    server.get.mockResolvedValue(will({ status: 'drafting', will: undefined, draftedAt: null }));
    await open(`${WILL}?step=review`);

    press('Draft my will');
    expect(await screen.findByRole('heading', { name: 'Your will is being drafted' })).toBeTruthy();
    expect(where()).toBe('?will=will-1');

    const [answers] = server.draft.mock.calls[0];
    expect(answers.testator.fullName).toBe('Thandi Mokoena');
    expect(answers.residue.heirs).toEqual([{ personId: 'sister', sharePercent: 100 }]);
    // The finished answers, not the working copy: an unanswered choice has no place in them.
    expect(answers).not.toHaveProperty('hasBequests');
  });

  it('sends nothing to be drafted while the latest answers are not saved', async () => {
    server.saveAnswers.mockRejectedValue(new WillsApiError('offline', 0, 'NETWORK'));
    await open(`${WILL}?step=you`);
    fireEvent.change(screen.getByLabelText('Your full name'), { target: { value: 'Thandi M' } });
    fireEvent.click(screen.getAllByRole('button', { name: /Review/ })[0]);
    expect(stepHeading()).toBe('Review and draft your will');

    press('Draft my will');
    expect(await screen.findByText(/Your latest answers could not be saved/)).toBeTruthy();
    expect(server.draft).not.toHaveBeenCalled();
    expect(stepHeading()).toBe('Review and draft your will');
    expect(screen.getByRole('button', { name: 'Draft my will' })).toBeTruthy();
  });

  it('opens the draft that is already running instead of starting another', async () => {
    server.draft.mockRejectedValue(
      new WillsApiError('A will is already being drafted', 409, 'WILL_DRAFT_IN_PROGRESS', {
        willId: 'will-7',
      }),
    );
    server.get.mockResolvedValue(will({ id: 'will-7', status: 'drafting', will: undefined }));
    await open(`${WILL}?step=review`);

    press('Draft my will');
    await screen.findByRole('heading', { name: 'Your will is being drafted' });
    expect(where()).toBe('?will=will-7');
  });

  it('says so when the day’s drafts are used up, and stays on the review', async () => {
    server.draft.mockRejectedValue(
      new WillsApiError(
        'You have asked for as many drafts as one day allows. Please try again later.',
        429,
        'TOO_MANY_DRAFTS',
      ),
    );
    await open(`${WILL}?step=review`);

    press('Draft my will');
    expect(
      await screen.findByText(
        'You have asked for as many drafts as one day allows. Please try again later.',
      ),
    ).toBeTruthy();
    expect(stepHeading()).toBe('Review and draft your will');
    expect(
      (screen.getByRole('button', { name: 'Draft my will' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('does not show the person a fault’s own words', async () => {
    server.draft.mockRejectedValue(
      new WillsApiError('relation "wills" is locked', 500, 'REQUEST_FAILED'),
    );
    await open(`${WILL}?step=review`);
    press('Draft my will');
    expect(await screen.findByText(/could not be sent for drafting/)).toBeTruthy();
    expect(screen.queryByText(/relation/)).toBeNull();
  });
});

describe('a will that was sent to be drafted', () => {
  it('waits, asks again, and shows the will when it is drafted', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server.get
      .mockResolvedValueOnce(will({ status: 'drafting', will: undefined, draftedAt: null }))
      .mockResolvedValueOnce(will({ status: 'drafting', will: undefined, draftedAt: null }))
      .mockResolvedValue(will());
    await open(`${WILL}?will=will-1`);
    await screen.findByRole('heading', { name: 'Your will is being drafted' });
    expect(server.get).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(POLL_EVERY_MS));
    expect(server.get).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(POLL_EVERY_MS));

    expect(screen.getByRole('heading', { name: 'Your will is drafted' })).toBeTruthy();
    const text = within(screen.getByRole('article', { name: 'The text of your will' }));
    expect(text.getByText('I revoke every earlier will.')).toBeTruthy();
    expect(text.getByText('2. My executor')).toBeTruthy();

    // A drafted will is not asked after again.
    await act(() => vi.advanceTimersByTimeAsync(POLL_EVERY_MS * 3));
    expect(server.get).toHaveBeenCalledTimes(3);
  });

  it('stops asking when the person leaves', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server.get.mockResolvedValue(will({ status: 'drafting', will: undefined, draftedAt: null }));
    await open(`${WILL}?will=will-1`);
    await screen.findByRole('heading', { name: 'Your will is being drafted' });
    cleanup();
    await vi.advanceTimersByTimeAsync(POLL_EVERY_MS * 3);
    expect(server.get).toHaveBeenCalledTimes(1);
  });

  it('downloads the draft through the shared helper', async () => {
    const file = new Blob(['%PDF']);
    server.get.mockResolvedValue(will());
    server.previewPdf.mockResolvedValue(file);
    await open(`${WILL}?will=will-1`);
    await screen.findByRole('heading', { name: 'Your will is drafted' });

    press('Download the draft');
    await screen.findByRole('button', { name: 'Download the draft' });
    await vi.waitFor(() => expect(saveFile).toHaveBeenCalledWith(file, 'will-draft.pdf'));
    expect(server.previewPdf).toHaveBeenCalledWith('will-1');
  });

  it('makes it the person’s will only after they confirm, and then shows the code', async () => {
    server.get.mockResolvedValue(will());
    server.issue.mockResolvedValue(will({ status: 'issued', issue: ISSUE }));
    await open(`${WILL}?will=will-1`);
    await screen.findByRole('heading', { name: 'Your will is drafted' });

    press('Make this my will');
    const dialog = within(screen.getByRole('dialog', { name: 'Make this your will?' }));
    expect(server.issue).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: 'Not yet' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.issue).not.toHaveBeenCalled();

    press('Make this my will');
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Yes, make it my will' }),
    );
    expect(await screen.findByRole('heading', { name: 'Your will is ready to sign' })).toBeTruthy();
    expect(server.issue).toHaveBeenCalledWith('will-1');
    expect(screen.getByText('NW-7K2M-9QXT-4HPD')).toBeTruthy();
    expect(screen.getByText('12 December 2026')).toBeTruthy();
    // How to sign is the will's own statement, word for word.
    expect(screen.getByText(TEXT.attestation.testator)).toBeTruthy();
    expect(screen.getByText(TEXT.attestation.witnesses)).toBeTruthy();
  });

  it('keeps the draft on screen and says so when it could not be issued', async () => {
    server.get.mockResolvedValue(will());
    server.issue.mockRejectedValue(new WillsApiError('boom', 500, 'REQUEST_FAILED'));
    await open(`${WILL}?will=will-1`);
    await screen.findByRole('heading', { name: 'Your will is drafted' });

    press('Make this my will');
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Yes, make it my will' }));
    expect(await dialog.findByText(/That did not work/)).toBeTruthy();
    expect(screen.queryByText(/boom/)).toBeNull();
  });

  it('downloads the issued will under its code', async () => {
    const file = new Blob(['%PDF']);
    server.get.mockResolvedValue(will({ status: 'issued', issue: ISSUE }));
    server.documentPdf.mockResolvedValue(file);
    await open(`${WILL}?will=will-1`);
    await screen.findByRole('heading', { name: 'Your will is ready to sign' });

    press('Download your will');
    await vi.waitFor(() =>
      expect(saveFile).toHaveBeenCalledWith(file, 'last-will-NW-7K2M-9QXT-4HPD.pdf'),
    );
    expect(server.documentPdf).toHaveBeenCalledWith('will-1');
  });

  it('shows no text of a will an adviser holds, and says why it is held', async () => {
    server.get.mockResolvedValue(
      will({
        status: 'held_for_review',
        will: undefined,
        assessment: {
          complexity: 'complex',
          canIssue: true,
          heldForReview: true,
          issues: [
            {
              code: 'FOREIGN_ASSETS',
              severity: 'review',
              section: 'circumstances',
              title: 'You own assets outside South Africa',
              detail: 'Another country’s law may apply to them.',
            },
            {
              code: 'NO_FINAL_FALLBACK',
              severity: 'info',
              section: 'residue',
              title: 'Nobody is named last',
              detail: 'A note.',
            },
          ],
        },
      }),
    );
    await open(`${WILL}?will=will-1`);
    expect(
      await screen.findByRole('heading', { name: 'An adviser is reading your will' }),
    ).toBeTruthy();
    expect(screen.getByText('You own assets outside South Africa')).toBeTruthy();
    expect(screen.queryByText('Nobody is named last')).toBeNull();
    expect(screen.queryByRole('article')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Make this my will' })).toBeNull();
  });

  it('shows the will once an adviser releases it, while the page is open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const held = will({
      status: 'held_for_review',
      will: undefined,
      assessment: { complexity: 'complex', canIssue: true, heldForReview: true, issues: [] },
    });
    server.get
      .mockResolvedValueOnce(held)
      .mockRejectedValueOnce(new WillsApiError('offline', 0, 'NETWORK'))
      .mockResolvedValueOnce(held)
      .mockResolvedValue(will({ status: 'issued', issue: ISSUE }));
    await open(`${WILL}?will=will-1`);
    await screen.findByRole('heading', { name: 'An adviser is reading your will' });

    // An adviser takes longer than a draft, so a held will is asked after less often.
    await act(() => vi.advanceTimersByTimeAsync(POLL_EVERY_MS));
    expect(server.get).toHaveBeenCalledTimes(1);

    // A dropped connection leaves the held will on screen, and it is asked after again.
    await act(() => vi.advanceTimersByTimeAsync(HELD_POLL_EVERY_MS));
    expect(server.get).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('heading', { name: 'An adviser is reading your will' })).toBeTruthy();

    await act(() => vi.advanceTimersByTimeAsync(HELD_POLL_EVERY_MS * 2));
    expect(server.get).toHaveBeenCalledTimes(4);
    expect(await screen.findByRole('heading', { name: 'Your will is ready to sign' })).toBeTruthy();
    expect(screen.getByText('NW-7K2M-9QXT-4HPD')).toBeTruthy();

    // An issued will is not asked after again.
    await act(() => vi.advanceTimersByTimeAsync(HELD_POLL_EVERY_MS * 3));
    expect(server.get).toHaveBeenCalledTimes(4);
  });

  it.each([
    ['needs_adviser', 'This will needs an adviser', 'Change my answers'],
    ['failed', 'Your will could not be drafted this time', 'Back to your answers'],
  ] as const)(
    'sends a will that ended as %s back to the answers',
    async (status, title, button) => {
      server.get.mockResolvedValue(will({ status, will: undefined, failure: 'AI_TOO_SLOW' }));
      await open(`${WILL}?will=will-1`);
      expect(await screen.findByRole('heading', { name: title })).toBeTruthy();
      expect(screen.queryByText(/AI_TOO_SLOW/)).toBeNull();

      press(button);
      expect(stepHeading()).toBe('Review and draft your will');
      expect(where()).toBe('?step=review');
    },
  );

  it('says a will was not found, and offers the way back', async () => {
    server.get.mockRejectedValue(new WillsApiError('Not found', 404, 'WILL_NOT_FOUND'));
    await open(`${WILL}?will=someone-elses`);
    expect(await screen.findByRole('heading', { name: 'This will was not found' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    press('Back to your answers');
    expect(stepHeading()).toBe('Review and draft your will');
  });

  it('offers to try again when a will could not be fetched', async () => {
    server.get.mockRejectedValueOnce(new WillsApiError('offline', 0, 'NETWORK'));
    server.get.mockResolvedValue(will());
    await open(`${WILL}?will=will-1`);
    await screen.findByRole('heading', { name: 'Your will could not be opened' });
    press('Try again');
    expect(await screen.findByRole('heading', { name: 'Your will is drafted' })).toBeTruthy();
  });
});
